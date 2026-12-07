#!/usr/bin/env python3
"""Find Global Watch domains in public certificates, with a fixed-noun DNS fallback."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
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

ROOT = Path(__file__).resolve().parents[1]
STATE = ROOT / "data" / "scan"
DNS_URL = "https://dns.google/resolve"
# crt.sh answers TLS and GSS connections with "no username supplied" (tested 2026-12-07);
# the public guest database accepts plain connections. Queries are read-only.
CT_DATABASE = "host=crt.sh dbname=certwatch user=guest sslmode=disable gssencmode=disable connect_timeout=10"
CERTSPOTTER = "https://api.certspotter.com/v1/issuances"
CT_CONTROLS = frozenset({"globalfishingwatch.org", "globalmangrovewatch.org", "globalwetlandwatch.org"})
TLDS = "org earth io com net global world eco info app".split()
USER_AGENT = "Global-Watch-Registry/1.0"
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


def fixed_names():
    nouns = {
        re.sub(r"[^a-z0-9]", "", noun.lower())
        for noun in (ROOT / "data" / "nouns.txt").read_text().splitlines()
        if noun.strip()
    }
    return [f"global{noun}watch.{tld}" for noun in sorted(nouns) if noun and len(noun) <= 52 for tld in TLDS]


def ct_suffix(today, tld):
    """Search crt.sh's indexed reverse-name lexemes for a public suffix."""
    pattern = rf"(?:^|\.)(global[a-z0-9-]{{0,52}}watch\.{tld})$"
    term = ("watch." + tld)[::-1] + ":*"
    end = today + timedelta(days=400)
    # The COALESCE expression matches crt.sh's certificate-expiry partition key.
    sql = f"""
        SELECT DISTINCT substring(lower(name_value) FROM '{pattern}') AS domain
        FROM certificate_and_identities
        WHERE identities(certificate) @@ to_tsquery('certwatch', '{term}')
          AND COALESCE(x509_notAfter(certificate), 'infinity'::timestamp) >= DATE '{today}'
          AND COALESCE(x509_notAfter(certificate), 'infinity'::timestamp) < DATE '{end}'
          AND name_type IN ('san:dNSName', '2.5.4.3')
          AND lower(name_value) ~ '{pattern}'
        ORDER BY domain
    """
    result = subprocess.run(
        ["psql", CT_DATABASE, "-w", "-qAtX", "-v", "ON_ERROR_STOP=1", "-c", sql],
        capture_output=True, text=True, timeout=55, check=False,
    )
    if result.returncode:
        raise OSError(result.stderr.strip() or f"crt.sh query exited {result.returncode}")
    domains = set(result.stdout.splitlines())
    if any(not re.fullmatch(pattern, domain) for domain in domains):
        raise ValueError("crt.sh query returned an invalid domain")
    return domains, len(result.stdout.encode("utf-8"))


def ct_control(domain):
    query = urlencode({"domain": domain, "include_subdomains": "true", "expand": "dns_names"})
    rows = fetch_json(f"{CERTSPOTTER}?{query}", timeout=8, limit=256_000)
    return any(name == domain or name.endswith("." + domain)
               for row in rows for name in row["dns_names"])


def from_ct(today):
    domains = set()
    errors = []
    incomplete = set()
    for tld in TLDS:
        started = time.monotonic()
        try:
            found, size = ct_suffix(today, tld)
            domains.update(found)
            result = f"{len(found)} domains, {size} bytes"
        except subprocess.TimeoutExpired:
            result = "query reached the 55-second limit"
            errors.append(f".{tld}: {result}")
            incomplete.add(tld)
        except (OSError, ValueError) as error:
            result = str(error)
            errors.append(f".{tld}: {result}")
            incomplete.add(tld)
        print(f"CT .{tld}: {result} ({time.monotonic() - started:.2f}s)", flush=True)
    if "org" in TLDS and any(domain.endswith(".org") for domain in domains):
        for domain in sorted(CT_CONTROLS - domains):
            started = time.monotonic()
            try:
                if ct_control(domain):
                    domains.add(domain)
                    print(f"CT exact control {domain}: matched ({time.monotonic() - started:.2f}s)", flush=True)
            except (OSError, ValueError, KeyError, TypeError) as error:
                print(f"CT exact control {domain}: {error}", flush=True)
    missing = CT_CONTROLS - domains
    if missing:
        errors.append("Missing certificate controls: " + ", ".join(sorted(missing)))
        incomplete.add("org")
    return domains, ["." + tld for tld in TLDS if tld in incomplete], " | ".join(errors) or None


def from_dns(names):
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
    return domains, errors, len(names)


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
        ["gh", *args], input=input_text, text=True, capture_output=True, timeout=30, check=False
    )
    if result.returncode:
        raise RuntimeError(result.stderr.strip())
    return result.stdout


def github_issues(label=None, state="open"):
    args = ["issue", "list", "--state", state, "--limit", "1000", "--json", "title,state,number,createdAt"]
    if label:
        args.extend(("--label", label))
    return json.loads(gh(*args))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--dry-run", action="store_true", help="Print sightings without writing issues or scan state")
    modes.add_argument("--ct-only", action="store_true", help="Measure certificate discovery without writing state")
    modes.add_argument("--record-timeout", action="store_true", help="Write failed status after the workflow time limit")
    parser.add_argument("--ct-progress", type=Path, help="Temporary file for certificate results if the scan times out")
    args = parser.parse_args(argv)
    now = datetime.now(timezone.utc)
    seen_path = STATE / "seen.json"
    status_path = STATE / "status.json"
    previous = {}
    status_error = None
    try:
        previous = read_json(status_path, {})
        if not isinstance(previous, dict):
            raise ValueError("expected an object")
    except (OSError, ValueError) as error:
        previous = {}
        status_error = f"Could not read status.json: {error}"
    if args.record_timeout:
        ct_progress = {"ct_incomplete": ["." + tld for tld in TLDS]}
        if args.ct_progress:
            ct_progress = read_json(args.ct_progress, ct_progress)
        write_json(status_path, {
            "last_run": now.isoformat(timespec="seconds"),
            "last_success": previous.get("last_success"),
            "method": "timeout",
            "ok": False,
            "new_count": 0,
            "open_sightings": previous.get("open_sightings", 0),
            "error": "The scan exceeded the workflow's 21-minute command limit.",
            **ct_progress,
        })
        return
    seen = None
    num_open = previous.get("open_sightings", 0)
    num_new = 0
    ok = False
    dns_errors = dns_names = 0
    ct_domains = set()
    ct_incomplete = ["." + tld for tld in TLDS]
    method = "crtsh-postgres"
    ct_error = error_message = None
    try:
        if status_error:
            raise ValueError(status_error)
        current_seen = read_json(seen_path, {})
        if not isinstance(current_seen, dict):
            raise ValueError("seen.json must be an object")
        if any(not isinstance(item, dict) or set(item) != {"first_seen", "disposition"}
               for item in current_seen.values()):
            raise ValueError("seen.json entries must carry first_seen and disposition")
        seen = current_seen
        names = fixed_names()
        ct_started = time.monotonic()
        ct_domains, ct_incomplete, ct_error = from_ct(now.date())
        if args.ct_progress:
            write_json(args.ct_progress, {
                "ct_domains": len(ct_domains), "ct_incomplete": ct_incomplete, "ct_error": ct_error,
            })
        print(f"CT: {len(ct_domains)} domains in {time.monotonic() - ct_started:.2f} seconds"
              f"{f' ({ct_error})' if ct_error else ''}", flush=True)
        if args.ct_only:
            print("\n".join(sorted(ct_domains)), flush=True)
            return
        domains = ct_domains
        if ct_error:
            method = "crtsh-postgres+fixed-noun-doh" if ct_domains else "fixed-noun-doh"
            dns_domains, dns_errors, dns_names = from_dns(names)
            domains = ct_domains | dns_domains
            if not dns_names or dns_errors * 100 > dns_names:
                error_message = f"DoH failed for {dns_errors} of {dns_names} names"
        pending = sorted(domains.difference(seen))
        issues = [] if args.dry_run else github_issues("sighting", state="all")
        existing = {issue["title"]: issue for issue in issues}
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
                    num_new += 1
                    continue
                issue = existing.get(issue_title)
                if issue:
                    number = issue["number"]
                    first_seen = issue["createdAt"][:10]
                else:
                    result = gh("issue", "create", "--title", issue_title, "--label", "sighting", "--body-file", "-",
                                input_text=body)
                    match = re.search(r"/issues/([1-9][0-9]*)\s*$", result)
                    if not match:
                        raise ValueError("GitHub did not return a sighting issue number")
                    number = int(match[1])
                    first_seen = now.date().isoformat()
                    num_open += 1
                seen[domain] = {"first_seen": first_seen, "disposition": f"pending:{number}"}
                num_new += 1
                write_json(seen_path, seen)
        ok = error_message is None
    except subprocess.TimeoutExpired:
        error_message = "A GitHub command exceeded 30 seconds."
    except (OSError, ValueError, RuntimeError, KeyError, TypeError) as error:
        error_message = str(error)
    if error_message:
        print(f"Scan failed: {error_message}", flush=True)
    if args.dry_run:
        print(f"Dry run: ok={ok}, new_count={num_new}, open_sightings={num_open}, "
              f"dns_errors={dns_errors}/{dns_names}", flush=True)
    else:
        completed_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
        if seen is not None:
            write_json(seen_path, seen)
        write_json(status_path, {
            "last_run": completed_at,
            "last_success": completed_at if ok else previous.get("last_success"),
            "method": method,
            "ok": ok,
            "new_count": num_new,
            "open_sightings": num_open,
            "dns_names": dns_names,
            "dns_errors": dns_errors,
            "ct_domains": len(ct_domains),
            "ct_incomplete": ct_incomplete,
            "ct_error": ct_error,
            "error": error_message,
        })


if __name__ == "__main__":
    main()
