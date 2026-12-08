#!/usr/bin/env python3
"""Build the registry's coverage grid, Natural Earth basemap and range images."""

import argparse
from copy import deepcopy
import csv
import gzip
from hashlib import sha256
import io
import json
from pathlib import Path
import shutil
import sys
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
from rasterio.windows import Window
import shapely
from shapely.geometry import mapping, shape
import tifffile
import yaml

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from scripts.coverage_rules import COVERAGE_RULE, no_footprint_operating, summarize_coverage

CACHE = ROOT / "pipeline" / "cache"
PUBLIC = ROOT / "public" / "data"
AREAS = ROOT / "pipeline" / "out" / "areas.json"
COVERAGE_SUMMARY = ROOT / "data" / "coverage.json"
WIDTH, HEIGHT, STEP = 1440, 720, 0.25
GRID = from_origin(-180, 90, STEP, STEP)
GRID_LON = np.linspace(-180, 180, WIDTH + 1)
GRID_LAT = np.linspace(90, -90, HEIGHT + 1)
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
    footprint = np.zeros((HEIGHT, WIDTH), dtype=bool)
    x = np.linspace(-180, 180, occupied.shape[1] + 1)
    y = np.linspace(90, -90, occupied.shape[0] + 1)
    total = burn_rectilinear(footprint, geographic_edges(x, y), *np.nonzero(occupied), 1)
    return footprint, total


def aligned_raster(data, source, result):
    """Reduce qualifying native pixels within each aligned display cell."""
    transform = data.transform
    size = round(STEP / transform.a)
    top = round((90 - transform.f) / STEP)
    left = round((180 + transform.c) / STEP)
    if (not size or not np.isclose(transform.e, -transform.a)
            or not np.isclose(STEP, size * transform.a) or data.height % size or data.width % size
            or not np.isclose(transform.c, -180 + left * STEP)
            or not np.isclose(transform.f, 90 - top * STEP)):
        raise ValueError(f"Expected raster pixels aligned to the coverage grid in {data.name}")
    rows, cols = data.height // size, data.width // size
    row_start, row_end = source.get("row_range", [0, HEIGHT])
    row_start = max(row_start, top)
    row_end = min(row_end, top + rows)
    divisor = source.get("fraction_divisor")
    classes = None
    if "values" in source:
        classes = np.zeros(256, dtype=bool)
        classes[source["values"]] = True
    lat = np.clip(transform.f + np.arange(data.height + 1) * transform.e, -90, 90)
    _, y = EQUAL_AREA.transform(np.zeros_like(lat), lat)
    x, _ = EQUAL_AREA.transform(np.array([0, transform.a]), np.zeros(2))
    row_area = -np.diff(y) * (x[1] - x[0]) / 1_000_000
    band = source.get("band", 1)
    total = 0.0
    for row in range(row_start, row_end, 6):
        height = min(6, row_end - row)
        offset = (row - top) * size
        window = Window(0, offset, data.width, height * size)
        pixels = data.read(band, window=window, masked=True)
        if classes is not None:
            selected = classes[pixels.data] & ~np.ma.getmaskarray(pixels)
        else:
            selected = raster_presence(pixels, source)
        result[row:row + height, left:left + cols] |= selected.reshape(height, size, cols, size).any(axis=(1, 3))
        native = (np.sum(pixels.data, axis=1, where=selected) / divisor if divisor else selected.sum(axis=1))
        total += float(row_area[offset:offset + height * size] @ native)
    return total


def geographic_edges(x, y):
    x_metres, _ = EQUAL_AREA.transform(x, np.zeros_like(x))
    _, y_metres = EQUAL_AREA.transform(np.zeros_like(y), y)
    return x, y, x_metres, y_metres


def burn_rectilinear(result, edges, row, col, pixel_fraction):
    """Mark every intersected cell and sum the qualifying native pixel areas."""
    if not len(row):
        return 0.0
    x, y, x_metres, y_metres = edges
    # The small inward offsets give each edge a single owner when grids align.
    top, left = pixel_indices(x[col] + 1e-10, y[row] - 1e-10)
    bottom, right = pixel_indices(x[col + 1] - 1e-10, y[row + 1] + 1e-10)
    for dy in range(int(np.max(bottom - top)) + 1):
        for dx in range(int(np.max(right - left)) + 1):
            iy, ix = top + dy, left + dx
            keep = (iy <= bottom) & (ix <= right)
            result[iy[keep], ix[keep]] = True
    widths = x_metres[col + 1] - x_metres[col]
    heights = y_metres[row] - y_metres[row + 1]
    return float(np.sum(widths * heights * pixel_fraction)) / 1_000_000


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
            if missing := selected - {f["properties"]["ADM0_A3"] for f in features if f["geometry"]}:
                raise ValueError(f"Country geometries missing from {path}: {sorted(missing)}")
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
    directory = ROOT / "pipeline" / "inputs" if source.get("snapshot") else CACHE
    path = directory / source["path"]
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
    crs = CRS.from_user_input(data.crs)
    goode = CRS.from_proj4("+proj=igh +datum=WGS84")
    if not source.get("equal_area") or not crs.equals(goode, ignore_axis_order=True):
        raise ValueError(f"Expected an interrupted Goode Homolosine raster centered at 0°: {data.name}")
    band = source.get("band", 1)
    selected = np.zeros(data.shape, dtype=bool)
    divisor = source.get("fraction_divisor")
    native = 0.0
    for _, window in data.block_windows(band):
        pixels = data.read(band, window=window, masked=True)
        presence = raster_presence(pixels, source)
        selected[window.toslices()] = presence
        native += np.sum(pixels.data, where=presence, dtype=np.float64) / divisor if divisor else presence.sum()

    # Each lobe preserves parallels as horizontal lines. Within each display
    # latitude band a meridian's projected x is monotone, so the endpoints of
    # each intersected native row give the full x interval the cell overlaps.
    project = Transformer.from_crs(WGS84, crs, always_xy=True)
    unproject = Transformer.from_crs(crs, WGS84, always_xy=True)
    transform = data.transform
    native_y = transform.f + np.arange(data.height + 1) * transform.e
    _, grid_y = project.transform(np.zeros_like(GRID_LAT), GRID_LAT)
    starts = np.searchsorted(-native_y, -grid_y[:-1], side="right") - 1
    stops = np.searchsorted(-native_y, -grid_y[1:], side="left")
    # Grid edges coincide with the lobe cuts. Project just inside each edge
    # so PROJ chooses the same lobe as the cell interior.
    west = GRID_LON[:-1] + 1e-9
    east = GRID_LON[1:] - 1e-9
    for row, (start, stop) in enumerate(zip(starts.clip(0), stops.clip(0, data.height))):
        rows = selected[start:stop]
        if not rows.any():
            continue
        top = np.minimum(native_y[start:stop], grid_y[row])
        bottom = np.maximum(native_y[start + 1:stop + 1], grid_y[row + 1])
        # Longitude zero is inside a lobe in both hemispheres. Use a point
        # within that lobe to invert y without crossing a gap between lobes.
        reference_x, _ = project.transform(0, (GRID_LAT[row] + GRID_LAT[row + 1]) / 2)
        _, lat = unproject.transform(np.full(2 * len(top), reference_x), np.concatenate([top, bottom]))
        lat = np.clip(lat, GRID_LAT[row + 1], GRID_LAT[row])
        lon, lat = np.broadcast_arrays(np.concatenate([west, east]), lat[:, None])
        x, _ = project.transform(lon, lat)
        x = (x.reshape(2, stop - start, 2, WIDTH) - transform.c) / transform.a
        left = np.floor(x[:, :, 0, :].min(axis=0)).clip(0, data.width).astype(np.intp)
        right = np.ceil(x[:, :, 1, :].max(axis=0)).clip(0, data.width).astype(np.intp)
        # Prefix sums test all overlapping column intervals without resampling the native pixels.
        counts = np.pad(rows.cumsum(axis=1, dtype=np.int32), ((0, 0), (1, 0)))
        result[row] |= (np.take_along_axis(counts, right, axis=1) > np.take_along_axis(counts, left, axis=1)).any(axis=0)
    return float(native) * abs(transform.a * transform.e) / 1_000_000


def burn_raster(source, result):
    total = 0.0
    band = source.get("band", 1)
    for member, raw in raster_inputs(source):
        with rasterio.open(member) as data:
            transform = data.transform
            if transform.b != 0 or transform.d != 0 or transform.a <= 0 or transform.e >= 0:
                raise ValueError(f"Expected north-up raster pixels in {member}")
            if not data.crs:
                raise ValueError(f"Missing raster CRS in {member}")
            if not CRS.from_user_input(data.crs).to_2d().equals(WGS84, ignore_axis_order=True):
                total += projected_raster(data, source, result)
                continue
            if source.get("aligned"):
                total += aligned_raster(data, source, result)
                continue
            x = np.clip(transform.c + np.arange(data.width + 1) * transform.a, -180, 180)
            y = np.clip(transform.f + np.arange(data.height + 1) * transform.e, -90, 90)
            edges = geographic_edges(x, y)
            for window in raster_windows(data, raw, band):
                pixels = data.read(band, window=window, masked=True)
                row, col = np.nonzero(raster_presence(pixels, source))
                fraction = pixels.data[row, col] / source["fraction_divisor"] if "fraction_divisor" in source else 1
                row += int(window.row_off)
                col += int(window.col_off)
                total += burn_rectilinear(result, edges, row, col, fraction)
    return float(total)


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


def build_outputs(watches, recipes, output, update_shares, year):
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
    shares = summarize_coverage(watches, coverage.ravel(), land.ravel(), year)
    check_coverage(watches, coverage, share_groups=shares, year=year)
    grid_path = output / "coverage.u32.gz"
    land_path = output / "land.u8.gz"
    grid_bytes = coverage.tobytes(order="C")
    land_bytes = land.tobytes(order="C")
    grid_path.write_bytes(gzip.compress(grid_bytes, mtime=0))
    land_path.write_bytes(gzip.compress(land_bytes, mtime=0))
    write_json(output / "land.topo.json", topology())
    return areas, {
        "year": year,
        "rule": COVERAGE_RULE,
        "grid_sha256": sha256(grid_path.read_bytes()).hexdigest(),
        "land_sha256": sha256(land_path.read_bytes()).hexdigest(),
        "grid_raw_sha256": sha256(grid_bytes).hexdigest(),
        "land_raw_sha256": sha256(land_bytes).hexdigest(),
        "unwatched": shares,
        "no_footprint_operating": no_footprint_operating(watches, year),
    }


def check_coverage(watches, coverage, *, share_groups, year):
    for name, shares in share_groups.items():
        print(f"{year} Unwatched ({name}, excluding blanket Watches): Earth {shares['earth']:.2%}, "
              f"land {shares['land']:.2%}, ocean {shares['ocean']:.2%}", flush=True)
        print(f"{year} covered cells at count 1 ({name}): {shares['count_one_share']:.2%}", flush=True)
    wetland_bit = next(w["footprint"]["bit"] for w in watches if w["id"] == "wetland")
    for label, lat, lon, expected in (
        # The GLWD proxy includes sparse qualifying pixels in the Arabian and Gobi desert test cells.
        ("Rub al Khali", 20, 50, True), ("central Sahara", 23, 10, False), ("Gobi", 43, 105, True),
        ("Okavango Delta", -19.3, 22.9, True), ("Pantanal", -17, -57, True),
    ):
        row, col = pixel_indices(np.array([lon]), np.array([lat]))
        present = bool(coverage[row[0], col[0]] & (1 << wetland_bit))
        print(f"Wetland {label} ({lat}, {lon}): {'yes' if present else 'no'}", flush=True)
        if present != expected:
            raise ValueError(f"Wetland regression at {label}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--update-shares", action="store_true", help="Write computed planet shares into watches.yaml")
    args = parser.parse_args()
    registry = ROOT / "data" / "watches.yaml"
    original = registry.read_text(encoding="utf-8")
    watches = yaml.safe_load(original)
    census_metadata = ROOT / "data" / "census.json"
    census_original = census_metadata.read_text(encoding="utf-8")
    year = json.loads(census_original)["census_year"]
    recipes = yaml.safe_load((ROOT / "pipeline" / "recipes.yaml").read_text(encoding="utf-8"))
    with TemporaryDirectory(dir=CACHE, prefix="coverage-") as staged:
        source = Path(staged) / "public"
        source.mkdir()
        areas, coverage = build_outputs(watches, recipes, source, args.update_shares, year)
        files = [path for path in source.rglob("*") if path.is_file()]
        size = sum(path.stat().st_size for path in files)
        if size > 3_000_000:
            raise ValueError(f"Public data is {size:,} bytes, above the 3 MB total budget")
        if (registry.read_text(encoding="utf-8") != original
                or census_metadata.read_text(encoding="utf-8") != census_original):
            raise ValueError("Census inputs changed during the build. Rebuild against the updated census.")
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
