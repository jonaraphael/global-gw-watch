"""Regenerate the synthetic test census and coverage using NumPy, Pillow and Shapely."""
import gzip
import json
from pathlib import Path

import numpy as np
from PIL import Image
from shapely import intersects_xy, make_valid, union_all
from shapely.geometry import Polygon
import yaml

ROOT = Path(__file__).resolve().parent
DOMAIN = "https://fixture.test"
STAMP = "2026-12-07"

specs = [
    ("fixture-current", "Current", "ocean", "platform", "extant", 2007, None, None, None, 0, "realm", "proxy", "ais", "weekly", "no ocean"),
    ("fixture-tidal", "Tidal", "coast", "dataset", "extant", 2015, None, None, None, 1, "polygons", "data", "sar", "annual", "outside the tidal footprint"),
    ("fixture-canopy", "Canopy", "land", "platform", "renamed", 1997, 2021, None, "fixture-grove", 2, "raster", "data", "optical", "annual", "outside the forest footprint"),
    ("fixture-grove", "Grove", "land", "platform", "extant", 2021, None, "fixture-canopy", None, 3, "raster", "data", "optical", "annual", "outside the grove footprint"),
    ("fixture-basin", "Basin", "freshwater", "dataset", "extant", 2026, None, None, None, 4, "points", "data", "in-situ", "monthly", "no station in this cell"),
    ("fixture-sky", "Sky", "air", "program", "extant", 1989, None, None, None, 31, "global", "data", "in-situ", "near-real-time", "outside the operating period"),
    ("fixture-frost", "Frost", "ice", "program", "dormant", 2013, None, None, None, 5, "polygons", "proxy", "thermal", "irregular", "no ice in this cell"),
    ("fixture-briefing", "Briefing", "land", "report", "extant", 2022, None, None, None, None, "none", None, "reports", "one-off", "no mapped footprint"),
]

topology = json.loads((ROOT.parents[1] / "node_modules/world-atlas/land-110m.json").read_text())
scale, translate = (topology["transform"][key] for key in ("scale", "translate"))
arcs = [np.cumsum(np.array(arc), axis=0) * scale + translate for arc in topology["arcs"]]
polygons = []
for shape in topology["objects"]["land"]["geometries"]:
    recipes = [shape["arcs"]] if shape["type"] == "Polygon" else shape["arcs"]
    for rings in recipes:
        expanded = [np.concatenate([arcs[index] if index >= 0 else arcs[~index][::-1] for index in ring]) for ring in rings]
        polygons.append(make_valid(Polygon(expanded[0], expanded[1:])))
lons, lats = np.meshgrid(np.linspace(-179.875, 179.875, 1440), np.linspace(89.875, -89.875, 720))
land = intersects_xy(union_all(polygons), lons, lats)
weights = np.cos(np.radians(lats))

def ellipse(lon, lat, width, height):
    return ((lons - lon) / width) ** 2 + ((lats - lat) / height) ** 2 <= 1

grid_data = {
    0: ~land,
    1: ellipse(112, 12, 32, 14) | ellipse(-68, -8, 18, 24) | ellipse(20, -2, 9, 16),
    2: land & (abs(lats) < 57),
    3: land & (abs(lats) < 77),
    4: ellipse(105, 13, 3, 3) | ellipse(121, 28, 2, 3) | ellipse(20, 55, 3, 2),
    5: lats > 65,
    31: np.ones_like(land),
}
pub = ROOT / "public/data"
(pub / "thumbs").mkdir(parents=True, exist_ok=True)
(pub / "sites").mkdir(exist_ok=True)
grid = np.zeros(land.shape, dtype="<u4")
for bit, mask in grid_data.items():
    grid[mask] |= np.uint32(1 << bit)
(pub / "coverage.u32.gz").write_bytes(gzip.compress(grid.tobytes(), mtime=0))
(pub / "land.u8.gz").write_bytes(gzip.compress((land.astype("u1") * 255).tobytes(), mtime=0))

def operator(name, city, country, lon, lat):
    return {"name": name, "url": DOMAIN, "role": "lead",
            "hq": {"city": city, "country": country, "lon": lon, "lat": lat}}

operators = [operator("Fixture Institute", "Singapore", "SG", 103.82, 1.35),
             operator("Fixture Observatory", "Geneva", "CH", 6.14, 46.20),
             operator("Fixture Survey", "Wellington", "NZ", 174.78, -41.29)]
sources = "name, realm, form, status, launched, ended, operators, problem, summary, sensors, cadence, not_here, access, lineage, audit"
rows = []
for i, (slug, noun, realm, form, status, launch, end, predecessor, successor, bit, kind, fidelity, sensor, cadence, reason) in enumerate(specs):
    url = f"{DOMAIN}/{slug}"
    if bit is not None:
        image = np.where(grid_data[bit][..., None], [79, 134, 240], np.where(land[..., None], [28, 45, 72], [12, 20, 36]))
        Image.fromarray(image.astype("uint8")).resize((360, 180), Image.Resampling.BOX).save(pub / f"thumbs/{slug}.png")
    rows.append(dict(id=slug, name=f"Global {noun} Watch", noun=noun, realm=realm, form=form, status=status,
                     status_checked=STAMP, launched=launch, ended=end, predecessor=predecessor, successor=successor,
                     name_evidence=dict(url=url, quote=f"Global {noun} Watch", kind="title"),
                     operators=[operators[i % len(operators)]],
                     links=dict(site=url, map=url if bit is not None else None, data=url, api=None, wayback=None),
                     problem=f"{noun} observations need a common reference.",
                     summary=f"The fixture records {noun.lower()} observations and groups them in a public inventory.",
                     tagline=None, sensors=[sensor], cadence=cadence,
                     audit=dict(planet_share=dict(value=float((weights * grid_data[bit]).sum()/weights.sum()),
                                                  method="computed", source=url) if bit is not None else None,
                                domain_share=None, resolution="0.25°" if bit is not None else None,
                                latest_data="2026-12", checked=STAMP),
                     access=dict(open=True, license="CC BY 4.0", api=False, account_required=False),
                     footprint=dict(kind=kind, bit=bit, fidelity=fidelity, source=url if bit is not None else None,
                                    license="CC BY 4.0" if bit is not None else None, retrieved=STAMP if bit is not None else None,
                                    note="Synthetic proxy used for development." if fidelity == "proxy" else None),
                     sites=f"sites/{slug}.json" if kind == "points" else None,
                     deeplink=dict(template=f"{url}?lat={{lat}}&lon={{lon}}&z={{zoom}}", zoom=8) if bit == 1 else None,
                     not_here=reason, sources=[dict(url=url, supports=sources)]))
    if end is None:
        rows[-1]["evidence"] = dict(date=STAMP, source=url, note="Dated fixture release.")
meta = dict(rows[-1], id="global-watch", name="Global * Watch", noun="*", meta=True,
            name_evidence=dict(url=rows[-1]["links"]["site"], quote="Global * Watch", kind="title"))
del meta["evidence"]
rows.append(meta)
(pub / "sites/fixture-basin.json").write_text(json.dumps([[105,13],[121,28],[20,55]]))
candidates = [dict(id="fixture-seed", name="Fixture Seed Atlas", operators=[operators[1]], url=DOMAIN,
                   realm="land", scope="global", rule="a", proposed_name="Global Seed Watch",
                   summary="The fixture catalogs seed distribution.", why="Global scope with an atlas name.",
                   sources=[dict(url=DOMAIN, supports="name, operators, realm, scope, summary, why")])]
files = {
    "watches.yaml": rows,
    "candidates.yaml": candidates,
    "excluded.yaml": [dict(name="Global Ledger Watch", operator="Fixture Survey", url=DOMAIN, reason="Financial records.")],
    "changelog.yaml": [dict(date=STAMP, type="added", id="fixture-basin", text="A station series covering water & sediment.")],
}
data = ROOT / "data"
(data / "census.json").write_text(json.dumps(dict(census_year=2026, census_checked=STAMP), indent=2) + "\n")
for filename, content in files.items():
    (data / filename).write_text(yaml.safe_dump(content, sort_keys=False, allow_unicode=True))
(data / "nouns.txt").write_text("Bog\nCurrent\nEstuary\nPollen\nSeed\nTidepool\n")
(data / "scan/status.json").write_text(json.dumps(dict(
    last_run=STAMP, last_success=STAMP, method="fixed-noun-doh", ok=True, new_count=0, open_sightings=0,
)) + "\n")
(data / "scan/seen.json").write_text("{}\n")
