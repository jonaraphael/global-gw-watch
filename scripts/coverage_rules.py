"""Operating years and the default Unwatched masks for both data builds."""

COVERAGE_RULE = "A cell counts for a Watch when it contains a source point or overlaps a source polygon or a qualifying native pixel."


def is_alive(watch, year):
    launched = watch["launched"]
    if watch.get("meta") or launched is None or year < launched:
        return False
    service = watch.get("service") or {}
    if service.get("state") == "planned":
        return False
    if service.get("state") == "paused" and year >= int(service["since"][:4]):
        return False
    ended = watch["ended"]
    if ended is not None:
        return year <= ended - bool(watch.get("successor"))
    last_verified = watch.get("last_verified")
    return last_verified is None or year <= last_verified["year"]


def unwatched_masks(watches, year):
    masks = {"all": 0, "data_only": 0}
    for watch in watches:
        footprint = watch["footprint"]
        if footprint["kind"] in {"none", "global"} or not is_alive(watch, year):
            continue
        share = watch["audit"]["planet_share"]
        if share and share["value"] >= 0.99:
            continue
        bit = 1 << footprint["bit"]
        masks["all"] |= bit
        if footprint.get("fidelity", "data") == "data":
            masks["data_only"] |= bit
    return masks


def summarize_coverage(watches, grid, land, year):
    """Recompute the published fractions and sole-cover attribution from grid cells."""
    from math import cos, radians

    width, height = 1440, 720
    if len(grid) != width * height or len(land) != width * height:
        raise ValueError("expected two 1440 × 720 coverage grids")
    masks = unwatched_masks(watches, year)
    ids = {1 << w["footprint"]["bit"]: w["id"] for w in watches if w["footprint"]["bit"] is not None}
    totals = [0.0, 0.0, 0.0]
    accumulators = {kind: {"unwatched": [0.0, 0.0, 0.0], "covered": 0, "once": 0, "sole": {}}
                    for kind in masks}
    mask_accumulators = [(mask, accumulators[kind]) for kind, mask in masks.items()]
    weights = [cos(radians(90 - (row + 0.5) * 0.25)) for row in range(height)]
    for row, weight in enumerate(weights):
        start = row * width
        grid_row = grid[start:start + width]
        land_row = land[start:start + width]
        land_weight = weight * (sum(map(int, land_row)) / 255)
        totals[0] += width * weight
        totals[1] += land_weight
        totals[2] += width * weight - land_weight
        for mask, counts in mask_accumulators:
            empty = empty_land = 0
            for cell, land_byte in zip(grid_row, land_row):
                present = int(cell) & mask
                if not present:
                    empty += 1
                    empty_land += int(land_byte)
                elif present & (present - 1) == 0:
                    counts["once"] += 1
                    sole = counts["sole"]
                    sole[present] = sole.get(present, 0.0) + weight
            counts["covered"] += width - empty
            counts["unwatched"][0] += empty * weight
            counts["unwatched"][1] += empty_land / 255 * weight
            counts["unwatched"][2] += (empty - empty_land / 255) * weight

    result = {}
    unmapped = no_footprint_operating(watches, year)
    for kind, counts in accumulators.items():
        sole = counts["sole"]
        largest = min(sole, key=lambda bit: (-sole[bit], ids[bit])) if sole else None
        result[kind] = {
            "mask": masks[kind],
            **{realm: area / total if total else 0.0
               for realm, area, total in zip(("earth", "land", "ocean"), counts["unwatched"], totals)},
            "count_one_share": counts["once"] / counts["covered"] if counts["covered"] else 0.0,
            "no_footprint_operating": unmapped,
            "largest_sole_contributor": ({"id": ids[largest], "share_of_earth": sole[largest] / totals[0]}
                                         if largest is not None else None),
        }
    return result


def no_footprint_operating(watches, year):
    return sum(watch["footprint"]["kind"] == "none" and is_alive(watch, year) for watch in watches)
