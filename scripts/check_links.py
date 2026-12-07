#!/usr/bin/env python3
"""Open a status review issue after two weekly failures for the same site URL."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import yaml

from scan_domains import ROOT, USER_AGENT, gh, github_issues, read_json, write_json


def check(watch):
    url = watch["links"]["site"]
    try:
        request = Request(url, headers={"User-Agent": USER_AGENT})
        with urlopen(request, timeout=15) as response:
            return watch, 200 <= response.status < 400, f"HTTP {response.status}"
    except HTTPError as error:
        return watch, False, f"HTTP {error.code}"
    except (OSError, ValueError) as error:
        return watch, False, str(error)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--previous", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--dry-run", action="store_true", help="Print status review issues")
    args = parser.parse_args()
    previous = read_json(args.previous, {}) if args.previous else {}
    watches = yaml.safe_load((ROOT / "data" / "watches.yaml").read_text())
    sites = [watch for watch in watches if watch["links"]["site"]]
    open_titles = None
    failures = {}
    with ThreadPoolExecutor(max_workers=8) as workers:
        for watch, ok, result in workers.map(check, sites):
            site = watch["links"]["site"]
            print(f"{watch['name']}: {result}", flush=True)
            if ok:
                continue
            last = previous.get(watch["id"], {})
            count = last.get("count", 0) + 1 if last.get("url") == site else 1
            failures[watch["id"]] = {"url": site, "count": count}
            if count < 2:
                continue
            title = f"Status check: {watch['name']}"
            body = (
                f"The site URL failed {count} consecutive link checks.\n\n"
                f"URL: {site}\nLatest result: {result}\n\n"
                "Review the site and registry status."
            )
            if args.dry_run:
                print(f"Would file {title}\n{body}", flush=True)
                continue
            if open_titles is None:
                open_titles = {issue["title"] for issue in github_issues()}
            if title not in open_titles:
                gh("issue", "create", "--title", title, "--body-file", "-", input_text=body)
                open_titles.add(title)
    write_json(args.output, failures)


if __name__ == "__main__":
    main()
