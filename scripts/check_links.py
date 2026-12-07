#!/usr/bin/env python3
"""Check registry destinations and report two consecutive failures for a URL."""

import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urldefrag, urlsplit
from urllib.request import Request, urlopen

import yaml

from scan_domains import ROOT, USER_AGENT, gh, github_issues, read_json, write_json

BOT_BLOCKS = {"inaturalist.org", "unep.org", "globalrenewableswatch.org", "seagrasswatch.org"}


def check(url):
    try:
        request = Request(url, headers={"User-Agent": USER_AGENT})
        with urlopen(request, timeout=15) as response:
            return ("ok" if response.status == 200 else "failed"), f"HTTP {response.status}"
    except HTTPError as error:
        host = urlsplit(error.geturl()).hostname or ""
        if error.code == 403 and any(host == domain or host.endswith("." + domain) for domain in BOT_BLOCKS):
            return "blocked", "HTTP 403 (bot-blocked)"
        return "failed", f"HTTP {error.code}"
    except (OSError, ValueError) as error:
        return "failed", str(error)


def destinations(watch):
    links = watch.get("links", {})
    urls = [watch.get("url"), *(links.get(key) for key in ("site", "map", "data"))]
    urls.extend(source["url"] for source in watch["sources"])
    urls.extend(source["url"] for source in watch.get("footprint", {}).get("sources", []))
    urls.append(watch.get("audit", {}).get("last_release_source"))
    urls.append(watch.get("last_verified", {}).get("source"))
    urls.append((watch.get("evidence") or {}).get("source"))
    urls.append((watch.get("name_evidence") or {}).get("url"))
    return list(dict.fromkeys(urldefrag(url).url for url in urls if url))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--previous", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--dry-run", action="store_true", help="Print status review issues")
    args = parser.parse_args()
    previous = read_json(args.previous, {}) if args.previous else {}
    rows = []
    for filename in ("watches.yaml", "candidates.yaml"):
        rows.extend(yaml.safe_load((ROOT / "data" / filename).read_text()))
    watches = [(watch, destinations(watch)) for watch in rows if not watch.get("meta")]
    unique_urls = list(dict.fromkeys(url for _, urls in watches for url in urls))
    with ThreadPoolExecutor(max_workers=12) as workers:
        results = dict(zip(unique_urls, workers.map(check, unique_urls)))
    for url, (status, detail) in results.items():
        print(f"{status}: {url} — {detail}", flush=True)

    open_titles = None
    failures = {}
    for watch, urls in watches:
        prior = previous.get(watch["id"], {})
        if isinstance(prior.get("url"), str):
            prior = {prior["url"]: prior.get("count", 0)}
        failed = {url: prior.get(url, 0) + 1 for url in urls if results[url][0] == "failed"}
        if failed:
            failures[watch["id"]] = failed
        repeated = [f"{url} — {count} consecutive checks, latest {results[url][1]}"
                    for url, count in failed.items() if count >= 2]
        if not repeated:
            continue
        name = watch['name']
        if sum(other['name'] == name for other, _ in watches) > 1:
            name = f"{name} ({watch['operators'][0]['name']})"
        title = f"Status check: {name}"
        body = "The following registry URLs failed consecutive link checks.\n\n" + "\n".join(repeated)
        if args.dry_run:
            print(f"Would file {title}\n{body}", flush=True)
            continue
        if open_titles is None:
            open_titles = {issue["title"] for issue in github_issues()}
        if title not in open_titles:
            gh("issue", "create", "--title", title, "--body-file", "-", input_text=body)
            open_titles.add(title)
    write_json(args.output, failures)
    counts = Counter(status for status, _ in results.values())
    print(f"Link check: {len(unique_urls)} URLs, {counts['ok']} ok, {counts['blocked']} blocked, "
          f"{counts['failed']} failed", flush=True)


if __name__ == "__main__":
    main()
