#!/usr/bin/env python3
"""Cache public inputs for the pinned footprint snapshots."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import time

import requests
import yaml

PIPELINE = Path(__file__).resolve().parent
CACHE = PIPELINE / "cache"
USER_AGENT = "Global-Watch-Registry/1.0"
DAM_URL = "https://services8.arcgis.com/oTalEaSXAuyNT7xf/ArcGIS/rest/services/GDW_v1_epsilon_gdb/FeatureServer"
MAX_BYTES = 2_000_000_000
INAT = {
    "bat": ("global-bat-watch", None),
    "barn-swallow": ("global-barn-swallow-nest-watch", None),
    "pollinator": ("global-pollinator-watch", "2026-10-01"),
}


def fetch(name, entry):
    target = CACHE / name
    if target.exists() and not entry.get("refresh"):
        return
    url = entry["url"]
    print(f"Download {name} from {url}", flush=True)
    temp = target.with_suffix(target.suffix + ".part")
    with requests.get(url, headers={"User-Agent": USER_AGENT}, stream=True, timeout=(15, 60)) as response:
        response.raise_for_status()
        digest = hashlib.md5(usedforsecurity=False)
        size = 0
        with temp.open("wb") as out:
            for chunk in response.iter_content(1024 * 1024):
                size += len(chunk)
                if size > MAX_BYTES:
                    raise ValueError(f"{name} exceeds the source download limit")
                digest.update(chunk)
                out.write(chunk)
        if entry.get("md5") and digest.hexdigest() != entry["md5"]:
            raise ValueError(f"{name} does not match its published MD5")
    temp.replace(target)


def dam_request(layer, params):
    response = requests.get(f"{DAM_URL}/{layer}/query", params=params,
                            headers={"User-Agent": USER_AGENT}, timeout=(15, 90))
    response.raise_for_status()
    result = response.json()
    if "error" in result:
        raise ValueError(result["error"])
    return result


def fetch_dam():
    for layer, filename in enumerate(("dam-points.geojson", "dam-reservoirs.geojson")):
        target = CACHE / filename
        if target.exists():
            continue
        ids = dam_request(layer, {"f": "json", "where": "1=1", "returnIdsOnly": "true"})["objectIds"]
        batch_size = 1000 if layer == 0 else 400
        batches = [sorted(ids)[i:i + batch_size] for i in range(0, len(ids), batch_size)]

        def batch_features(batch):
            result = dam_request(layer, {
                "f": "geojson", "where": f"OBJECTID >= {batch[0]} AND OBJECTID <= {batch[-1]}",
                "outFields": "OBJECTID", "outSR": "4326", "orderByFields": "OBJECTID",
            })
            return result["features"]

        print(f"Download {len(ids):,} features for {filename}", flush=True)
        with ThreadPoolExecutor(max_workers=5) as executor:
            features = [feature for batch in executor.map(batch_features, batches) for feature in batch]
        if sorted(feature["properties"]["OBJECTID"] for feature in features) != sorted(ids):
            raise ValueError(f"ArcGIS query omitted or repeated features in {filename}")
        temp = target.with_suffix(".part")
        temp.write_text(json.dumps({"type": "FeatureCollection", "features": features},
                                   separators=(",", ":")), encoding="utf-8")
        temp.replace(target)


def fetch_inaturalist(name):
    project, since = INAT[name]
    target = CACHE / f"{name}-points.geojson"
    if target.exists():
        return
    params = {
        "project_id": project, "license": "cc0", "fields": "id,location,license_code",
        "created_d2": "2026-12-07", "d2": "2026-12-07", "per_page": 200,
        "order_by": "id", "order": "asc",
    }
    if since:
        params["d1"] = since
    features = []
    received = set()
    with requests.Session() as session:
        for page in range(1, 101):
            start = time.monotonic()
            response = session.get("https://api.inaturalist.org/v2/observations",
                                   params=params | {"page": page}, timeout=(15, 35),
                                   headers={"User-Agent": USER_AGENT})
            response.raise_for_status()
            payload = response.json()
            size = payload["total_results"]
            for row in payload["results"]:
                if row["id"] in received:
                    raise ValueError(f"Duplicate iNaturalist observation in {project}")
                received.add(row["id"])
                location = row.get("location")
                if location and row["license_code"] == "cc0":
                    lat, lon = map(float, location.split(","))
                    features.append({"type": "Feature", "geometry": {"type": "Point",
                                     "coordinates": [lon, lat]}, "properties": {}})
            if len(received) >= size:
                break
            time.sleep(max(0, 2.1 - (time.monotonic() - start)))
        else:
            raise ValueError(f"Observation query exceeds 20,000 records for {project}")
    print(f"Downloaded {len(features):,} {name} locations from {len(received):,} CC0 records", flush=True)
    temp = target.with_suffix(".part")
    temp.write_text(json.dumps({"type": "FeatureCollection", "features": features},
                               separators=(",", ":")), encoding="utf-8")
    temp.replace(target)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("names", nargs="*", help="Optional cache filenames to fetch")
    args = parser.parse_args()
    CACHE.mkdir(exist_ok=True)
    sources = yaml.safe_load((PIPELINE / "downloads.yaml").read_text(encoding="utf-8"))
    names = args.names or [*sources, "dam", *INAT]
    with ThreadPoolExecutor(max_workers=5) as executor:
        futures = []
        for name in names:
            if name == "dam":
                futures.append(executor.submit(fetch_dam))
            elif name in INAT:
                futures.append(executor.submit(fetch_inaturalist, name))
            else:
                futures.append(executor.submit(fetch, name, sources[name]))
        for future in futures:
            future.result()


if __name__ == "__main__":
    main()
