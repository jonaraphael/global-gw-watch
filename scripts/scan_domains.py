#!/usr/bin/env python3
"""Check certificate transparency and DNS for Global Watch domains."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from html.parser import HTMLParser
import http.client
import ipaddress
import json
from pathlib import Path
import re
import socket
import ssl
import subprocess
from threading import Lock
import time
from urllib.parse import urlencode
from urllib.request import Request, urlopen

import tldextract

ROOT = Path(__file__).resolve().parents[1]
STATE = ROOT / "data" / "scan"
CT_URL = "https://crt.sh/?q=global%25watch.%25&output=json"
DNS_URL = "https://dns.google/resolve"
TLDS = "org earth io com net global world eco info app".split()
USER_AGENT = "Global-Watch-Registry/1.0"
DOMAIN = re.compile(r"global[a-z0-9-]*watch\.[a-z0-9.-]+")
PUBLIC_SUFFIX = tldextract.TLDExtract(suffix_list_urls=(), cache_dir=None)
DNS_LOCK = Lock()
next_dns_request = 0.0


def read_json(path, default):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(value, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    temp.replace(path)


def fetch_json(url, timeout, limit):
    request = Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urlopen(request, timeout=timeout) as response:
        body = response.read(limit + 1)
    if len(body) > limit:
        raise ValueError("Response exceeds size limit")
    return json.loads(body)


def registrable(host):
    host = host.strip().lower().removeprefix("*.").rstrip(".")
    result = PUBLIC_SUFFIX(host).top_domain_under_public_suffix
    return result if DOMAIN.fullmatch(result) else None


def from_ct():
    records = fetch_json(CT_URL, timeout=25, limit=20_000_000)
    if not isinstance(records, list):
        raise ValueError("Expected certificate rows")
    domains = set()
    for record in records:
        for field in ("name_value", "common_name"):
            for host in record.get(field, "").splitlines():
                if name := registrable(host):
                    domains.add(name)
    print(f"CT {CT_URL}: {len(records)} certificate rows, {len(domains)} registrable domains", flush=True)
    return domains


def dns_query(name, record_type):
    global next_dns_request
    with DNS_LOCK:
        time.sleep(max(0, next_dns_request - time.monotonic()))
        next_dns_request = time.monotonic() + 0.2
    query = urlencode({"name": name, "type": record_type})
    return fetch_json(f"{DNS_URL}?{query}", timeout=6, limit=64_000)


def resolve(name):
    first = resolve_once(name)
    return resolve_once(name) if first is None else first


def resolve_once(name):
    try:
        for record_type in ("A", "AAAA"):
            response = dns_query(name, record_type)
            if response["Status"] == 3:
                return False
            if response["Status"] != 0:
                return None
            if any(answer["type"] in (1, 28) for answer in response.get("Answer", [])):
                return True
        return False
    except (OSError, ValueError, KeyError, TypeError):
        return None


def from_dns():
    nouns = {
        re.sub(r"[^a-z0-9]", "", noun.lower())
        for noun in (ROOT / "data" / "nouns.txt").read_text().splitlines()
        if noun.strip()
    }
    names = [f"global{noun}watch.{tld}" for noun in sorted(nouns) for tld in TLDS]
    domains = set()
    errors = 0
    print(f"DoH {DNS_URL}: {len(names)} names", flush=True)
    with ThreadPoolExecutor(max_workers=12) as workers:
        for offset in range(0, len(names), 25):
            batch = names[offset:offset + 25]
            for name, found in zip(batch, workers.map(resolve, batch)):
                if found:
                    domains.add(name)
                elif found is None:
                    errors += 1
            if errors == len(batch) == offset + len(batch):
                raise OSError(f"First {errors} DoH lookups failed")
    print(f"DoH: {len(names)} names, {len(domains)} resolved, {errors} failed", flush=True)
    return domains, errors


class TitleParser(HTMLParser):
    title = ""

    def __init__(self):
        super().__init__()
        self.in_title = False

    def handle_starttag(self, tag, attrs):
        if tag == "title":
            self.in_title = True

    def handle_endtag(self, tag):
        if tag == "title":
            self.in_title = False

    def handle_data(self, data):
        if self.in_title:
            self.title += data


def page_info(domain):
    """Pin the request to a public address and verify TLS for the discovered host."""
    status = "unavailable"
    try:
        addresses = socket.getaddrinfo(domain, 443, type=socket.SOCK_STREAM)
    except OSError:
        return status, ""
    for _family, _type, _protocol, _name, address in addresses[:8]:
        ip = address[0]
        if not ipaddress.ip_address(ip).is_global:
            continue
        try:
            with socket.create_connection((ip, 443), timeout=5) as raw:
                with ssl.create_default_context().wrap_socket(raw, server_hostname=domain) as tls:
                    tls.sendall(f"GET / HTTP/1.1\r\nHost: {domain}\r\nUser-Agent: {USER_AGENT}\r\nConnection: close\r\n\r\n".encode("ascii"))
                    response = http.client.HTTPResponse(tls)
                    response.begin()
                    status = str(response.status)
                    parser = TitleParser()
                    parser.feed(response.read(80_000).decode("utf-8", errors="replace"))
                    return status, " ".join(parser.title.split())[:180]
        except (OSError, ValueError, http.client.HTTPException):
            continue
    return status, ""


def gh(*args, input_text=None):
    result = subprocess.run(
        ["gh", *args], input=input_text, text=True, capture_output=True, check=False
    )
    if result.returncode:
        raise RuntimeError(result.stderr.strip())
    return result.stdout


def github_issues(label=None, state="open"):
    args = ["issue", "list", "--state", state, "--limit", "1000", "--json", "title,state"]
    if label:
        args.extend(("--label", label))
    return json.loads(gh(*args))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true", help="Print sightings without writing issues or scan state")
    args = parser.parse_args()
    now = datetime.now(timezone.utc)
    seen_path = STATE / "seen.json"
    status_path = STATE / "status.json"
    seen = read_json(seen_path, {})
    num_open = read_json(status_path, {}).get("open_sightings", 0)
    num_new = 0
    ok = False
    dns_errors = 0
    try:
        try:
            domains = from_ct()
        except (OSError, ValueError, AttributeError, TypeError) as error:
            print(f"CT failed: {error}", flush=True)
            domains, dns_errors = from_dns()
        pending = sorted(domains.difference(seen))
        issues = [] if args.dry_run else github_issues("sighting", state="all")
        existing = {issue["title"] for issue in issues}
        if not args.dry_run:
            num_open = sum(issue["state"] == "OPEN" for issue in issues)
            if pending and not issues:
                labels = gh("label", "list", "--search", "sighting", "--json", "name")
                if not any(label["name"] == "sighting" for label in json.loads(labels)):
                    gh("label", "create", "sighting", "--description", "Domain awaiting registry review")
        with ThreadPoolExecutor(max_workers=8) as workers:
            for domain, (status, title) in zip(pending, workers.map(page_info, pending)):
                issue_title = f"Sighting: {domain}"
                body = (
                    f"Domain: `{domain}`\n"
                    f"First seen (UTC): {now.date()}\n"
                    f"HTTP status: {status}\n"
                    f"Page title\n\n    {title or 'unavailable'}\n"
                )
                if args.dry_run:
                    print(f"Would file {issue_title}\n{body}", flush=True)
                elif issue_title not in existing:
                    gh("issue", "create", "--title", issue_title, "--label", "sighting", "--body-file", "-", input_text=body)
                    num_open += 1
                seen[domain] = now.date().isoformat()
                num_new += 1
        ok = dns_errors == 0
    except (OSError, ValueError, RuntimeError, KeyError, TypeError) as error:
        print(f"Scan failed: {error}", flush=True)
    if args.dry_run:
        print(f"Dry run: ok={ok}, new_count={num_new}, open_sightings={num_open}", flush=True)
    else:
        write_json(seen_path, seen)
        write_json(status_path, {
            "last_run": now.isoformat(timespec="seconds"),
            "ok": ok,
            "new_count": num_new,
            "open_sightings": num_open,
        })


if __name__ == "__main__":
    main()
