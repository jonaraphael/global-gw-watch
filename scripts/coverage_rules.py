"""Operating years and the default Unwatched masks for both data builds."""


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
        if footprint["kind"] in {"none", "global", "realm"} or not is_alive(watch, year):
            continue
        share = watch["audit"]["planet_share"]
        if share and share["value"] >= 0.99:
            continue
        bit = 1 << footprint["bit"]
        masks["all"] |= bit
        if footprint.get("fidelity", "data") == "data":
            masks["data_only"] |= bit
    return masks
