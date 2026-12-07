#!/usr/bin/env python3
"""Build the registry's coverage grid, Natural Earth basemap and range images."""

import argparse
from copy import deepcopy
import csv
from datetime import datetime, timezone
import gzip
import io
import json
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory
import zipfile

import h5py
import numpy as np
from PIL import Image
from pyogrio.raw import read
from pyproj import CRS, Transformer
import rasterio
from rasterio.features import rasterize
from rasterio.transform import Affine, from_origin
from rasterio.warp import Resampling, reproject
from rasterio.windows import Window
import shapely
from shapely.geometry import mapping, shape
import tifffile
import yaml

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / "pipeline" / "cache"
PUBLIC = ROOT / "public" / "data"
AREAS = ROOT / "pipeline" / "out" / "areas.json"
COVERAGE_SUMMARY = ROOT / "data" / "coverage.json"
WIDTH, HEIGHT, STEP = 1440, 720, 0.25
GRID = from_origin(-180, 90, STEP, STEP)
EARTH_KM2 = 510_072_000
SITE_RENDER_LIMIT = 10_000
WGS84 = CRS.from_epsg(4326)
EQUAL_AREA = Transformer.from_crs(WGS84, "+proj=cea +lat_ts=30 +datum=WGS84", always_xy=True)
NATURAL_EARTH = CACHE / "ne_50m_land.geojson"


def load_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path, payload, indent=None):
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(payload, ensure_ascii=False, indent=indent, separators=None if indent else (",", ":"))
    path.write_text(text + "\n", encoding="utf-8")


def dump_gzip(path, array):
    path.write_bytes(gzip.compress(array.tobytes(order="C"), mtime=0))


def rasterize_geometries(geometries, *, factor=1, touched=True):
    if not len(geometries):
        return np.zeros((HEIGHT * factor, WIDTH * factor), dtype=np.uint8)
    return rasterize(
        geometries,
        out_shape=(HEIGHT * factor, WIDTH * factor),
        transform=GRID * Affine.scale(1 / factor),
        dtype="uint8",
        all_touched=touched,
    )


def land_mask(geometries):
    factor = 8
    sampled = rasterize_geometries(geometries, factor=factor, touched=False)
    counts = sampled.reshape(HEIGHT, factor, WIDTH, factor).sum(axis=(1, 3))
    return np.rint(counts * (255 / factor**2)).astype(np.uint8)


def pixel_indices(lon, lat):
    col = np.floor((lon + 180) / STEP).astype(np.int32).clip(0, WIDTH - 1)
    row = np.floor((90 - lat) / STEP).astype(np.int32).clip(0, HEIGHT - 1)
    return row, col


def grid_cell_areas(step=STEP):
    lat = np.arange(90, -90 - step / 2, -step)
    _, y = EQUAL_AREA.transform(np.zeros_like(lat), lat)
    x, _ = EQUAL_AREA.transform(np.array([0, step]), np.zeros(2))
    return (-np.diff(y) * (x[1] - x[0]) / 1_000_000)[:, None]


def fishing_effort(source):
    # Zenodo v3 monthly fleet coordinates are the lower-left corners of 0.1° bins.
    step = 0.1
    occupied = np.zeros((1800, 3600), dtype=bool)
    with zipfile.ZipFile(CACHE / source["path"]) as archive:
        members = [name for name in archive.namelist() if Path(name).name.startswith("fleet-monthly-csvs-10")
                   and name.endswith(".csv")]
        if len(members) != 12:
            raise ValueError("Expected twelve monthly fishing-effort files")
        for name in sorted(members):
            with io.TextIOWrapper(archive.open(name), encoding="utf-8-sig", newline="") as raw:
                records = csv.reader(raw)
                columns = next(records)
                lat, lon, hours = (columns.index(field) for field in ("cell_ll_lat", "cell_ll_lon", "fishing_hours"))
                for record in records:
                    if not record[hours] or float(record[hours]) <= 0:
                        continue
                    row = round((90 - float(record[lat])) / step) - 1
                    col = round((180 + float(record[lon])) / step)
                    if not (0 <= row < 1800 and 0 <= col < 3600):
                        raise ValueError(f"Fishing-effort coordinate outside grid in {name}")
                    occupied[row, col] = True
    rows, cols = np.nonzero(occupied)
    west = cols * step - 180
    north = 90 - rows * step
    top, left = pixel_indices(west + 1e-9, north - 1e-9)
    bottom, right = pixel_indices(west + step - 1e-9, north - step + 1e-9)
    footprint = np.zeros((HEIGHT, WIDTH), dtype=bool)
    for y in (top, bottom):
        for x in (left, right):
            footprint[y, x] = True
    return footprint, float(np.sum(occupied * grid_cell_areas(step)))


def cell_fraction(data, source):
    if not CRS.from_user_input(data.crs).equals(WGS84, ignore_axis_order=True):
        if not source.get("equal_area"):
            raise ValueError(f"Projected raster requires an equal-area source CRS: {data.name}")
        averaged = np.zeros((HEIGHT, WIDTH), dtype=np.float32)
        # Zero scores are part of the coarse-cell denominator.
        reproject(data.read(1), averaged, src_transform=data.transform, src_crs=data.crs,
                  dst_transform=GRID, dst_crs=WGS84, dst_nodata=0, resampling=Resampling.average, num_threads=4)
        total = 0
        threshold = source["min_cell_fraction"] * source["fraction_divisor"]
        for _, window in data.block_windows(1):
            scores = data.read(1, window=window, masked=True)
            total += np.count_nonzero((scores.data >= threshold) & (scores.data <= source["fraction_divisor"])
                                      & ~np.ma.getmaskarray(scores))
        area = total * abs(data.transform.a * data.transform.e - data.transform.b * data.transform.d) / 1_000_000
        return averaged / source["fraction_divisor"], area

    transform = data.transform
    size = round(STEP / transform.a)
    top = round((90 - transform.f) / STEP)
    left = round((180 + transform.c) / STEP)
    if (transform.b or transform.d or not np.isclose(transform.e, -transform.a)
            or not np.isclose(STEP, size * transform.a) or data.height % size or data.width % size
            or not np.isclose(transform.c, -180 + left * STEP)
            or not np.isclose(transform.f, 90 - top * STEP)):
        raise ValueError(f"Expected raster pixels aligned to the coverage grid in {data.name}")
    rows, cols = data.height // size, data.width // size
    fractions = np.zeros((HEIGHT, WIDTH), dtype=np.float32)
    row_start, row_end = source.get("row_range", [0, HEIGHT])
    row_start = max(row_start, top)
    row_end = min(row_end, top + rows)
    divisor = source.get("fraction_divisor", 1)
    classes = None
    if "values" in source:
        classes = np.zeros(256, dtype=bool)
        classes[source["values"]] = True
    # Each native pixel is equally wide in this rectilinear grid. Weight rows by
    # their equal-area latitude edges, accounting for the actual grid's width.
    lat = transform.f + np.arange(data.height + 1) * transform.e
    _, y = EQUAL_AREA.transform(np.zeros_like(lat), lat)
    x, _ = EQUAL_AREA.transform(np.array([0, transform.a]), np.zeros(2))
    row_area = -np.diff(y) * (x[1] - x[0]) / 1_000_000
    area = 0.0
    for row in range(row_start, row_end, 6):
        height = min(6, row_end - row)
        offset = (row - top) * size
        window = Window(0, offset, data.width, height * size)
        pixels = data.read(1, window=window)
        if classes is not None:
            selected = classes[pixels]
            native = selected.sum(axis=1)
        else:
            if data.nodata is not None:
                pixels[pixels == data.nodata] = 0
            selected = pixels
            native = np.sum(pixels, axis=1, where=pixels >= source["min_cell_fraction"] * divisor) / divisor
        means = selected.reshape(height, size, cols, size).mean(axis=(1, 3))
        fractions[row:row + height, left:left + cols] = means / divisor
        area += float(row_area[offset:offset + height * size] @ native)
    return fractions, area


def burn_fractional_raster(source, result):
    area = 0.0
    for member, _ in raster_inputs(source):
        with rasterio.open(member) as data:
            fraction, native_area = cell_fraction(data, source)
        result |= fraction >= source["min_cell_fraction"]
        area += native_area
    return area


def point_mask(points, buffer_km=0):
    if buffer_km:
        world = shapely.points(points)
        # Each circle uses its own azimuthal-equidistant projection in metres.
        buffered = []
        for point in world:
            local = CRS.from_proj4(f"+proj=aeqd +lat_0={point.y} +lon_0={point.x} +datum=WGS84")
            to_wgs84 = Transformer.from_crs(local, WGS84, always_xy=True)
            circle = shapely.transform(shapely.Point(0, 0).buffer(1000 * buffer_km),
                                       to_wgs84.transform, interleaved=False)
            buffered.append(split_dateline(circle, point.x))
        return rasterize_geometries(buffered).astype(bool), area_km2(buffered, dissolve=True)
    row, col = pixel_indices(points[:, 0], points[:, 1])
    mask = np.zeros((HEIGHT, WIDTH), dtype=bool)
    mask[row, col] = True
    return mask, 0.0


def split_dateline(geometry, center):
    if geometry.bounds[2] - geometry.bounds[0] < 180:
        return geometry
    direction = 360 if center >= 0 else -360
    unwrapped = shapely.transform(
        geometry, lambda x, y: (np.where(x * center < 0, x + direction, x), y), interleaved=False
    )
    inside = shapely.clip_by_rect(unwrapped, -180, -90, 180, 90)
    shifted = shapely.transform(unwrapped, lambda x, y: (x - direction, y), interleaved=False)
    outside = shapely.clip_by_rect(shifted, -180, -90, 180, 90)
    return shapely.union(inside, outside)


def load_features(source):
    path = CACHE / source["path"]
    if path.suffix == ".json" or path.suffix == ".geojson":
        features = load_json(path)["features"]
        if "iso3" in source:
            selected = set(source["iso3"])
            features = [f for f in features if f["properties"]["ADM0_A3"] in selected]
        return [shape(f["geometry"]) for f in features if f["geometry"]]
    metadata, _ids, geometry, _attributes = read(path, layer=source.get("layer"), columns=[])
    geometries = shapely.from_wkb(geometry)
    if metadata["crs"] and not CRS.from_user_input(metadata["crs"]).equals(WGS84, ignore_axis_order=True):
        transformer = Transformer.from_crs(metadata["crs"], WGS84, always_xy=True)
        geometries = shapely.transform(geometries, transformer.transform, interleaved=False)
    return geometries[~shapely.is_missing(geometries) & ~shapely.is_empty(geometries)]


def area_km2(geometries, *, dissolve=False):
    projected = shapely.transform(geometries, EQUAL_AREA.transform, interleaved=False)
    if dissolve:
        projected = shapely.union_all(shapely.make_valid(projected))
    return float(np.sum(shapely.area(projected))) / 1_000_000


def tabular_points(source):
    path = CACHE / source["path"]
    if path.suffix == ".nc":
        with h5py.File(path, "r") as data:
            return np.column_stack([data["longitude"][:], data["latitude"][:]])
    if path.suffix == ".csv":
        data = np.genfromtxt(path, delimiter=",", names=True)
        return np.column_stack([data[source["lon"]], data[source["lat"]]])
    geometries = load_features(source)
    return np.column_stack([shapely.get_x(geometries), shapely.get_y(geometries)])


def raster_inputs(source):
    path = CACHE / source["path"]
    if path.suffix != ".zip":
        yield path, None
        return
    with zipfile.ZipFile(path) as archive:
        names = [m.filename for m in archive.infolist()
                 if m.filename.lower().endswith(".tif") and source.get("member_contains", "") in m.filename]
        if not names:
            raise ValueError(f"No input TIFF in {path}")
        for name in sorted(names):
            if source.get("sparse_tiles"):
                member = archive.read(name)
                with rasterio.MemoryFile(member) as memory:
                    yield memory.name, member
            else:
                target = CACHE / f"{path.stem}-{Path(name).name}"
                if not target.exists():
                    temp = target.with_suffix(".part")
                    with archive.open(name) as compressed, temp.open("wb") as out:
                        shutil.copyfileobj(compressed, out, length=1024 * 1024)
                    temp.replace(target)
                yield target, None


def raster_windows(data, member, band):
    windows = list(data.block_windows(band))
    if member is None:
        yield from (window for _index, window in windows)
        return
    with tifffile.TiffFile(io.BytesIO(member)) as image:
        offsets, counts = image.pages[0].dataoffsets, image.pages[0].databytecounts
    if len(offsets) != len(windows):
        raise ValueError(f"TIFF blocks do not match GDAL windows in {data.name}")
    shortest = min(range(len(counts)), key=lambda i: counts[i])
    probe = data.read(band, window=windows[shortest][1])
    empty = member[offsets[shortest]:offsets[shortest] + counts[shortest]] if not probe.any() else None
    for (_index, window), offset, count in zip(windows, offsets, counts):
        if count and (empty is None or count != len(empty) or member[offset:offset + count] != empty):
            yield window


def raster_presence(pixels, source):
    if "values" in source:
        selected = np.isin(pixels.data, source["values"])
    elif "range" in source:
        lower, upper = source["range"]
        selected = (pixels.data >= lower) & (pixels.data < upper)
    else:
        selected = pixels.data > source["above"]
    return selected & ~np.ma.getmaskarray(pixels)


def projected_raster(data, source, result):
    if not source.get("equal_area"):
        raise ValueError(f"Projected raster requires an equal-area source CRS: {data.name}")
    pixels = data.read(source.get("band", 1), masked=True)
    presence = raster_presence(pixels, source)
    fraction = (np.sum(pixels.data, where=presence, dtype=np.float64) / source["fraction_divisor"]
                if "fraction_divisor" in source else np.count_nonzero(presence))
    selected = presence.astype(np.uint8)
    grid = np.zeros(result.shape, dtype=np.uint8)
    reproject(selected, grid, src_transform=data.transform, src_crs=data.crs, src_nodata=0,
              dst_transform=GRID, dst_crs=WGS84, dst_nodata=0, resampling=Resampling.max,
              num_threads=4)
    result |= grid.astype(bool)
    return fraction * abs(data.transform.a * data.transform.e)


def burn_raster(source, result):
    if "min_cell_fraction" in source:
        return burn_fractional_raster(source, result)
    total_m2 = 0.0
    for member, raw in raster_inputs(source):
        with rasterio.open(member) as data:
            transform = data.transform
            if transform.b != 0 or transform.d != 0 or transform.a <= 0 or transform.e >= 0:
                raise ValueError(f"Expected north-up raster pixels in {member}")
            if not data.crs:
                raise ValueError(f"Missing raster CRS in {member}")
            if not CRS.from_user_input(data.crs).to_2d().equals(WGS84, ignore_axis_order=True):
                total_m2 += projected_raster(data, source, result)
                continue
            x_edges = transform.c + np.arange(data.width + 1) * transform.a
            y_edges = transform.f + np.arange(data.height + 1) * transform.e
            x_edges = np.clip(x_edges, -180, 180)
            y_edges = np.clip(y_edges, -90, 90)
            x_metres, _ = EQUAL_AREA.transform(x_edges, np.zeros(data.width + 1))
            _, y_metres = EQUAL_AREA.transform(np.zeros(data.height + 1), y_edges)
            width_m, height_m = np.diff(x_metres), -np.diff(y_metres)
            _, left = pixel_indices(x_edges[:-1], np.zeros(data.width))
            _, right = pixel_indices(x_edges[1:] - 1e-10, np.zeros(data.width))
            top, _ = pixel_indices(np.zeros(data.height), y_edges[:-1])
            bottom, _ = pixel_indices(np.zeros(data.height), y_edges[1:] + 1e-10)
            band = source.get("band", 1)
            for window in raster_windows(data, raw, band):
                pixels = data.read(band, window=window, masked=True)
                row, col = np.nonzero(raster_presence(pixels, source))
                coverage_fraction = pixels.data[row, col] / source["fraction_divisor"] if "fraction_divisor" in source else 1
                row += int(window.row_off)
                col += int(window.col_off)
                total_m2 += np.sum(coverage_fraction * height_m[row] * width_m[col])
                result[top[row], left[col]] = True
                across_cols = right[col] > left[col]
                across_rows = bottom[row] > top[row]
                if np.any(right[col] - left[col] > 1) or np.any(bottom[row] - top[row] > 1):
                    for r, c in zip(row[across_cols | across_rows], col[across_cols | across_rows]):
                        result[top[r]:bottom[r] + 1, left[c]:right[c] + 1] = True
                else:
                    result[top[row[across_cols]], right[col[across_cols]]] = True
                    result[bottom[row[across_rows]], left[col[across_rows]]] = True
                    result[bottom[row[across_rows & across_cols]], right[col[across_rows & across_cols]]] = True
    return float(total_m2) / 1_000_000


def source_coverage(recipe, kind, land_cells, ocean_cells, land_area):
    if kind == "global":
        return np.ones((HEIGHT, WIDTH), dtype=bool), EARTH_KM2, None
    if kind == "realm":
        if recipe["realm"] == "ocean":
            return ocean_cells, EARTH_KM2 - land_area, None
        return land_cells, land_area, None
    footprint = np.zeros((HEIGHT, WIDTH), dtype=bool)
    area = 0.0
    all_points = []
    for source in recipe["inputs"]:
        input_kind = source.get("kind", kind)
        if input_kind == "points":
            points = tabular_points(source)
            keep = np.isfinite(points).all(axis=1) & (np.abs(points[:, 0]) <= 180) & (np.abs(points[:, 1]) <= 90)
            points = points[keep]
            mask, input_area = point_mask(points, source.get("buffer_km", 0))
            footprint |= mask
            area += input_area
            all_points.append(points)
        elif input_kind == "raster":
            if source.get("fishing_effort"):
                effort, effort_area = fishing_effort(source)
                footprint |= effort
                area += effort_area
            else:
                area += burn_raster(source, footprint)
        elif input_kind in {"polygons", "countries"}:
            geometries = load_features(source)
            if "coastal_buffer_degrees" in source:
                land = shapely.union_all(shapely.make_valid(geometries))
                coast = shapely.difference(shapely.buffer(land, source["coastal_buffer_degrees"]), land)
                # all_touched burns the outside edge of a polygon at exactly −90°.
                latitude = source.get("max_latitude", 89.75)
                geometries = [shapely.clip_by_rect(coast, -180, -latitude, 180, latitude)]
            footprint |= rasterize_geometries(list(geometries)).astype(bool)
            area += area_km2(geometries, dissolve=source.get("dissolve", False))
        else:
            raise ValueError(f"Unsupported footprint input {input_kind}")
    return footprint, area, np.concatenate(all_points) if all_points else None


def thumbnail(path, mask, land):
    # Keep single-cell occurrences visible at the four-times-smaller preview size.
    layer = mask.reshape(180, 4, 360, 4).any(axis=(1, 3))
    background = land.reshape(180, 4, 360, 4).mean(axis=(1, 3)) / 255
    ocean, earth = np.array([12, 20, 36]), np.array([26, 39, 64])
    canvas = (ocean + background[:, :, None] * (earth - ocean)).astype(np.uint8)
    canvas[layer] = [91, 140, 255]
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(canvas).save(path, optimize=True)


def topology():
    scale_factor = 100_000
    def quantize(x, y):
        return round(x * scale_factor), round(y * scale_factor)

    def deltas(points):
        x_prev = y_prev = 0
        arc = []
        for x, y in points:
            arc.append([x - x_prev, y - y_prev])
            x_prev, y_prev = x, y
        return arc

    def shift_nested(arcs, offset):
        if isinstance(arcs, int):
            return arcs + offset if arcs >= 0 else arcs - offset
        return [shift_nested(arc, offset) for arc in arcs]

    result = {
        "type": "Topology", "transform": {"scale": [1e-5, 1e-5], "translate": [0, 0]},
        "objects": {}, "arcs": [],
    }
    for filename, source_key, key in (("land-110m", "land", "land110"), ("land-50m", "land", "land50"),
                                      ("countries-110m", "countries", "countries")):
        source = load_json(CACHE / f"{filename}.json")
        scale = source["transform"]["scale"]
        translate = source["transform"]["translate"]
        collection = deepcopy(source["objects"][source_key])
        for geometry in collection["geometries"]:
            geometry["arcs"] = shift_nested(geometry["arcs"], len(result["arcs"]))
        result["objects"][key] = collection
        for arc in source["arcs"]:
            x = y = 0
            absolute = []
            for dx, dy in arc:
                x += dx
                y += dy
                absolute.append(quantize(x * scale[0] + translate[0], y * scale[1] + translate[1]))
            result["arcs"].append(deltas(absolute))

    seas = []
    features = load_json(CACHE / "ne_110m_geography_marine_polys.geojson")["features"]
    for feature in features:
        marine = shapely.simplify(shape(feature["geometry"]), tolerance=0.05, preserve_topology=True)
        geometry = mapping(marine)
        polygons = geometry["coordinates"] if geometry["type"] == "MultiPolygon" else [geometry["coordinates"]]
        arcs = []
        for rings in polygons:
            polygon = []
            for ring in rings:
                polygon.append([len(result["arcs"])])
                result["arcs"].append(deltas(quantize(*point) for point in ring))
            arcs.append(polygon)
        seas.append({"type": "MultiPolygon", "arcs": arcs, "properties": {
            "name": feature["properties"]["name_en"] or feature["properties"]["name"],
        }})
    result["objects"]["seas"] = {"type": "GeometryCollection", "geometries": seas}
    return result


def build_outputs(watches, recipes, output, update_shares):
    land_geometries = load_features({"path": NATURAL_EARTH.name})
    land = land_mask(land_geometries)
    land_cells = rasterize_geometries(land_geometries).astype(bool)
    ocean_cells = land < 255
    land_area = area_km2(land_geometries)
    coverage = np.zeros((HEIGHT, WIDTH), dtype="<u4")
    areas = {}
    mapped = set()
    bits = set()
    for watch in watches:
        slug = watch["id"]
        footprint = watch["footprint"]
        kind, bit = footprint["kind"], footprint["bit"]
        share = watch["audit"]["planet_share"]
        if kind == "none":
            print(f"{slug:16s} {0:9,d} cells  —", flush=True)
            areas[slug] = {"cells": 0, "area_km2": None}
            continue
        if type(bit) is not int or not 0 <= bit < 32 or bit in bits:
            raise ValueError(f"Invalid or duplicate coverage bit for {slug}: {bit}")
        bits.add(bit)
        mapped.add(slug)
        recipe = recipes[slug]
        mask, area, points = source_coverage(recipe, kind, land_cells, ocean_cells, land_area)
        if recipe.get("ocean_only"):
            mask &= ocean_cells
            mask[-1] = False
            polar_cells = np.count_nonzero(mask[-1])
            inland_cells = np.count_nonzero(mask & ~ocean_cells)
            print(f"{slug} ocean mask: {polar_cells} south-pole cells, {inland_cells} fully land cells", flush=True)
        cells = int(np.count_nonzero(mask))
        if not cells:
            raise ValueError(f"Mapped Watch {slug} has no coverage cells")
        if share and share["method"] == "published":
            if footprint.get("fidelity") != "proxy":
                area = share["value"] * EARTH_KM2
        else:
            expected = {"value": area / EARTH_KM2, "method": "computed", "source": footprint["source"]}
            if share and "basis" in share:
                expected["basis"] = share["basis"]
            if update_shares:
                watch["audit"]["planet_share"] = expected
            elif not share or share["method"] != "computed" or abs(share["value"] - expected["value"]) > 1e-10:
                raise ValueError(f"{slug}: run with --update-shares after reviewing area changes")
        areas[slug] = {"cells": cells, "area_km2": round(area, 6)}
        print(f"{slug:16s} {cells:9,d} cells  {area:14,.3f} km²", flush=True)
        coverage[mask] |= np.uint32(1 << bit)
        thumbnail(output / "thumbs" / f"{slug}.png", mask, land)
        if watch["sites"]:
            if points is None or not len(points):
                raise ValueError(f"No points for {slug}'s site layer")
            sampled = np.unique(np.round(points, 4), axis=0)
            if len(sampled) > SITE_RENDER_LIMIT:
                sampled = sampled[np.linspace(0, len(sampled), num=SITE_RENDER_LIMIT, endpoint=False, dtype=int)]
            write_json(output / "sites" / f"{slug}.json", sampled.tolist())
    if set(recipes) != mapped:
        raise ValueError(f"Pipeline recipes without a mapped Watch: {sorted(set(recipes) - mapped)}")
    year = datetime.now(timezone.utc).year
    shares, counts = unwatched_coverage(watches, coverage, land, year)
    check_coverage(watches, coverage, share_groups=shares, counts=counts, year=year)
    dump_gzip(output / "coverage.u32.gz", coverage)
    dump_gzip(output / "land.u8.gz", land)
    write_json(output / "land.topo.json", topology())
    return areas, {"year": year, "unwatched": shares}


def is_alive(watch, year):
    launched = watch["launched"]
    ended = watch["ended"]
    service = watch.get("service", {})
    within_end = (ended is not None and year < ended) if watch.get("successor") else ended is None or year <= ended
    return (not watch.get("meta")
            and launched is not None and launched <= year
            and within_end
            and service.get("state") != "planned"
            and (service.get("state") != "paused" or year < int(service["since"][:4])))


def unwatched_coverage(watches, coverage, land, year):
    masks = {"all": 0, "data_only": 0}
    counts = np.zeros(coverage.shape, dtype=np.uint8)
    for watch in watches:
        footprint = watch["footprint"]
        if footprint["kind"] in {"none", "global", "realm"} or not is_alive(watch, year):
            continue
        share = watch["audit"]["planet_share"]
        if share and share["value"] >= 0.99:
            continue
        bit = 1 << footprint["bit"]
        masks["all"] |= bit
        if footprint.get("fidelity", "data") == "data":
            masks["data_only"] |= bit
        counts += (coverage & bit) != 0
    # Match the spherical cell weights used by the browser's Unwatched legend.
    weights = np.cos(np.deg2rad(90 - (np.arange(HEIGHT) + 0.5) * STEP))[:, None]
    land_fraction = land / 255
    total = np.broadcast_to(weights, land.shape)
    realms = {"earth": total, "land": weights * land_fraction, "ocean": weights * (1 - land_fraction)}
    shares = {}
    for key, mask in masks.items():
        unwatched = (coverage & mask) == 0
        shares[key] = {realm: float(np.sum(area * unwatched) / np.sum(area)) for realm, area in realms.items()}
    return shares, counts


def check_coverage(watches, coverage, *, share_groups, counts, year):
    for name, shares in share_groups.items():
        print(f"{year} Unwatched ({name}, excluding blanket and realm masks): Earth {shares['earth']:.2%}, "
              f"land {shares['land']:.2%}, ocean {shares['ocean']:.2%}", flush=True)
    covered = int(np.count_nonzero(counts))
    once = int(np.count_nonzero(counts == 1))
    target = "passes" if 2 * once < covered else "exceeds"
    print(f"{year} covered cells at count 1: {once / covered:.2%} ({once:,}/{covered:,}); "
          f"{target} the under-50% target", flush=True)
    wetland_bit = next(w["footprint"]["bit"] for w in watches if w["id"] == "wetland")
    for label, lat, lon, expected in (
        ("Rub al Khali", 20, 50, False), ("central Sahara", 23, 10, False), ("Gobi", 43, 105, False),
        ("Okavango Delta", -19.3, 22.9, True), ("Pantanal", -17, -57, True),
    ):
        row, col = pixel_indices(np.array([lon]), np.array([lat]))
        present = bool(coverage[row[0], col[0]] & (1 << wetland_bit))
        print(f"Wetland {label} ({lat}, {lon}): {'yes' if present else 'no'}", flush=True)
        if present != expected:
            raise ValueError(f"Wetland regression at {label}")
    if not all(share_groups["all"].values()):
        raise ValueError("Unwatched coverage must be nonzero on land and ocean")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--update-shares", action="store_true", help="Write computed planet shares into watches.yaml")
    args = parser.parse_args()
    registry = ROOT / "data" / "watches.yaml"
    original = registry.read_text(encoding="utf-8")
    watches = yaml.safe_load(original)
    recipes = yaml.safe_load((ROOT / "pipeline" / "recipes.yaml").read_text(encoding="utf-8"))
    with TemporaryDirectory(dir=CACHE, prefix="coverage-") as staged:
        source = Path(staged) / "public"
        source.mkdir()
        areas, coverage = build_outputs(watches, recipes, source, args.update_shares)
        files = [path for path in source.rglob("*") if path.is_file()]
        size = sum(path.stat().st_size for path in files)
        if size > 3_000_000:
            raise ValueError(f"Public data is {size:,} bytes, above the 3 MB total budget")
        if args.update_shares and registry.read_text(encoding="utf-8") != original:
            raise ValueError("watches.yaml changed during the build. Rebuild against the updated registry.")
        for path in files:
            target = PUBLIC / path.relative_to(source)
            target.parent.mkdir(parents=True, exist_ok=True)
            path.replace(target)
        write_json(AREAS, areas, indent=2)
        write_json(COVERAGE_SUMMARY, coverage, indent=2)
        if args.update_shares:
            updated = Path(staged) / "watches.yaml"
            updated.write_text(yaml.safe_dump(watches, sort_keys=False, allow_unicode=True, width=110),
                               encoding="utf-8")
            updated.replace(registry)
    print(f"Public data: {size:,} bytes")


if __name__ == "__main__":
    main()
