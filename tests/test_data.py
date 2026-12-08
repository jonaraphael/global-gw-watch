from array import array
from contextlib import redirect_stderr, redirect_stdout
from functools import reduce
import gzip
from hashlib import sha256
from datetime import date
import importlib.machinery
import importlib.util
from io import StringIO
import math
import operator
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import json

import yaml

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "tests/fixtures/data"
REAL_ASSETS = ROOT / "public/data"
REAL_CENSUS = (ROOT / "data/watches.yaml").exists() and os.environ.get("GLOBALWATCH_FIXTURES") != "1"
sys.path.insert(0, str(ROOT / "scripts"))
from coverage_rules import COVERAGE_RULE, is_alive, unwatched_masks

loader = importlib.machinery.SourceFileLoader("build_data", str(ROOT / "scripts/build-data"))
spec = importlib.util.spec_from_loader(loader.name, loader)
build_data = importlib.util.module_from_spec(spec)
loader.exec_module(build_data)
scan_spec = importlib.util.spec_from_file_location("scan_domains", ROOT / "scripts/scan_domains.py")
scan_domains = importlib.util.module_from_spec(scan_spec)
scan_spec.loader.exec_module(scan_domains)


class CensusTests(unittest.TestCase):
    def fixture_watch(self):
        return yaml.safe_load((FIXTURES / "watches.yaml").read_text())[0]

    def test_fixture_schema_and_output(self):
        registry, changes, errors = build_data.census(FIXTURES)
        self.assertEqual(errors, [])
        self.assertEqual(len(registry["watches"]), 9)
        self.assertTrue(registry["watches"][-1]["meta"])
        self.assertTrue(changes)
        with tempfile.TemporaryDirectory() as output:
            build_data.write_output(registry, Path(output))
            written = json.loads((Path(output) / "data/registry.json").read_text(encoding="utf-8"))
            self.assertEqual(len(written["watches"]), 9)
            self.assertFalse((Path(output) / "feed.xml").exists())

    def test_invalid_fields_bits_ids_and_lineage(self):
        with tempfile.TemporaryDirectory() as output:
            trial = Path(output)
            shutil.copytree(FIXTURES, trial, dirs_exist_ok=True)
            path = trial / "watches.yaml"
            watches = yaml.safe_load(path.read_text())
            watches[0]["sources"] = []
            watches[0]["footprint"]["bit"] = watches[1]["footprint"]["bit"]
            watches[1]["id"] = watches[0]["id"]
            watches[2]["successor"] = "unknown"
            watches[3]["form"] = "catalog"
            watches[4]["made-up"] = True
            path.write_text(yaml.safe_dump(watches))
            registry, _, reasons = build_data.census(trial)
            messages = "\n".join(reasons)
            self.assertIsNone(registry)
            for expression in ("missing source", "duplicate bit", "duplicate id", "unresolved Watch id", ".form:", "unknown key"):
                self.assertIn(expression, messages)

    def test_duplicate_yaml_fields(self):
        with self.assertRaises(yaml.YAMLError):
            yaml.load("name: Current\nname: Current", Loader=build_data.CensusLoader)

    def test_name_evidence_preserves_publisher_separators(self):
        row = self.fixture_watch()
        row["name_evidence"].update(quote=row["name"].replace(" ", "-"), kind="title")
        validator = build_data.Validator()
        validator.watch(row, "Watch")
        self.assertEqual(validator.errors, [])
        row["name_evidence"]["quote"] = row["name"].replace(" ", "/")
        validator.watch(row, "Watch")
        self.assertIn("name_evidence.quote: must contain the recorded name", "\n".join(validator.errors))

    def test_proposed_names_are_unique_across_candidates_and_strict_watches(self):
        with tempfile.TemporaryDirectory() as output:
            trial = Path(output)
            shutil.copytree(FIXTURES, trial, dirs_exist_ok=True)
            path = trial / "candidates.yaml"
            candidate = yaml.safe_load(path.read_text())[0]
            path.write_text(yaml.safe_dump([
                dict(candidate, proposed_name="Global Current Watch"),
                dict(candidate, id="second", proposed_name="global current watch"),
            ]))
            registry, _, errors = build_data.census(trial)
            self.assertIsNone(registry)
            self.assertIn("proposed name belongs to a strict Watch", "\n".join(errors))
            self.assertIn("duplicate proposed name", "\n".join(errors))

    def test_data_deficiency_matches_missing_or_unsourced_displayed_facts(self):
        watch = self.fixture_watch()
        for status, unknown_cadence, missing_source, expected in [
            ("extant", True, False, "unverified displayed fields require data-deficient: cadence"),
            ("extant", False, True, "unverified displayed fields require data-deficient: problem"),
            ("data-deficient", False, False, "data-deficient requires at least one"),
            ("data-deficient", True, False, None),
        ]:
            with self.subTest(status=status, unknown_cadence=unknown_cadence, missing_source=missing_source):
                row = dict(watch, status=status, cadence=None if unknown_cadence else watch["cadence"])
                if missing_source:
                    row["sources"] = [dict(source, supports=source["supports"].replace("problem, ", ""))
                                      for source in row["sources"]]
                validator = build_data.Validator()
                validator.watch(row, "Watch")
                if expected:
                    self.assertIn(expected, "\n".join(validator.errors))
                else:
                    self.assertEqual(validator.errors, [])

    def test_newly_described_uses_a_12_month_window(self):
        watch = self.fixture_watch()
        for launched, launched_on, recent in [
            (2026, None, True),
            (2025, None, False),
            (2025, "2025-12-07", True),
            (2025, "2025-12-06", False),
            (2026, "2026-12-08", False),
        ]:
            with self.subTest(launched=launched, launched_on=launched_on):
                row = dict(watch, status="newly-described", status_checked="2026-12-07", launched=launched)
                if launched_on:
                    row["launched_on"] = launched_on
                validator = build_data.Validator(date(2026, 12, 7))
                validator.watch(row, "Watch")
                self.assertEqual(not validator.errors, recent, validator.errors)

    @unittest.skipUnless(REAL_CENSUS, "real census is absent or fixture mode is active")
    def test_real_census_builds_after_newly_described_badges_age(self):
        registry, _, errors = build_data.census(ROOT / "data", build_date=date(2027, 6, 1))
        self.assertEqual(errors, [])
        statuses = {watch["id"]: watch["status"] for watch in registry["watches"]}
        self.assertEqual(statuses["sand"], "newly-described")
        self.assertEqual(statuses["glacier"], "newly-described")
        self.assertEqual(registry["census_year"], 2026)

    def test_site_count_requires_a_sourced_positive_integer(self):
        row = self.fixture_watch()
        row["audit"]["site_count"] = {"value": 41_145, "unit": "barriers", "source": "https://fixture.test/count"}
        row["operators"][0]["short"] = "FI"
        validator = build_data.Validator()
        validator.watch(row, "Watch")
        self.assertEqual(validator.errors, [])
        row["audit"]["site_count"].update(value=0, source=None)
        validator.watch(row, "Watch")
        self.assertIn("audit.site_count.value", "\n".join(validator.errors))
        self.assertIn("audit.site_count.source", "\n".join(validator.errors))

    def test_service_and_audit_defaults_are_emitted_for_older_censuses(self):
        row = self.fixture_watch()
        row["footprint"].pop("fidelity")
        validator = build_data.Validator()
        result = validator.watch(row, "Watch")
        self.assertEqual(validator.errors, [])
        self.assertEqual(result["service"], dict(state="operating", since=None, note=None, source=None))
        self.assertEqual(result["footprint"]["fidelity"], "data")
        self.assertIsNone(result["footprint"]["vintage"])
        self.assertIsNone(result["audit"]["planet_share"]["basis"])

    def test_service_and_share_validation(self):
        row = self.fixture_watch()
        row["status"] = "data-deficient"
        row["service"] = {"state": "paused", "since": "2026-13"}
        row["footprint"]["vintage"] = 2024
        row["audit"]["planet_share"]["basis"] = "Native pixel area\nEarth's total area"
        validator = build_data.Validator()
        validator.watch(row, "Watch")
        self.assertEqual(len(validator.errors), 4, validator.errors)
        for field in ("service.source", "service.since", "footprint.vintage", "planet_share.basis"):
            self.assertIn(field, "\n".join(validator.errors))

    def test_planned_services_have_neither_a_mask_nor_a_share(self):
        row = self.fixture_watch()
        source = "https://fixture.test/programme"
        row["service"] = {"state": "planned", "source": source}
        row["footprint"]["fidelity"] = "planned"
        validator = build_data.Validator()
        validator.watch(row, "Watch")
        self.assertIn("planned fidelity and no map, sites or planet share", "\n".join(validator.errors))
        row["footprint"].update(kind="none", bit=None, source=source)
        row["audit"]["planet_share"] = None
        row["audit"]["latest_data"] = None
        row["status"] = "data-deficient"
        row["sites"] = None
        validator = build_data.Validator()
        validator.watch(row, "Watch")
        self.assertEqual(validator.errors, [])

    def test_unwatched_requires_fractions(self):
        validator = build_data.Validator(date(2026, 12, 7))
        figures = {"mask": 0, "earth": 0.4, "land": 0.3, "ocean": 1.2,
                   "count_one_share": 0.0, "largest_sole_contributor": None, "no_footprint_operating": 0}
        validator.unwatched({"year": 2026, "rule": COVERAGE_RULE, "grid_sha256": "a" * 64, "land_sha256": "b" * 64,
                             "grid_raw_sha256": "c" * 64, "land_raw_sha256": "d" * 64,
                             "no_footprint_operating": 0,
                             "unwatched": {"all": figures, "data_only": dict(figures, ocean=0.5)}}, [], 2026)
        self.assertEqual(len(validator.errors), 1, validator.errors)
        self.assertIn("all.ocean: expected a number from 0 to 1", "\n".join(validator.errors))

    def test_census_rejects_missing_and_stale_operating_evidence(self):
        with tempfile.TemporaryDirectory() as output:
            trial = Path(output)
            shutil.copytree(FIXTURES, trial, dirs_exist_ok=True)
            path = trial / "watches.yaml"
            watches = yaml.safe_load(path.read_text())
            watch = next(row for row in watches if is_alive(row, 2026))
            original = watch.pop("evidence")
            path.write_text(yaml.safe_dump(watches))
            registry, _, errors = build_data.census(trial)
            self.assertIsNone(registry)
            self.assertTrue(any(f"{watch['id']}.evidence" in error for error in errors), errors)
            watch["evidence"] = dict(original, date="2024-12-31")
            path.write_text(yaml.safe_dump(watches))
            registry, _, errors = build_data.census(trial)
            self.assertIsNone(registry)
            self.assertIn("operating evidence must be dated 2025-01-01 or later", "\n".join(errors))
            watch["evidence"]["date"] = "2025-01-01"
            path.write_text(yaml.safe_dump(watches))
            registry, _, errors = build_data.census(trial, build_date=date(2028, 1, 1))
            self.assertEqual(errors, [])
            self.assertEqual(registry["census_year"], 2026)

    def test_ledger_rejects_missing_and_dangling_dispositions(self):
        with tempfile.TemporaryDirectory() as output:
            trial = Path(output)
            shutil.copytree(FIXTURES, trial, dirs_exist_ok=True)
            scan = trial / "scan/seen.json"
            scan.write_text(json.dumps({
                "globalfixturewatch.org": {"first_seen": "2026-12-07", "disposition": "watch:fixture-current"},
                "globalaliaswatch.org": {"first_seen": "2026-12-07", "disposition": "alias:missing"},
                "globalmissingwatch.org": {"first_seen": "2026-12-07"},
            }))
            registry, _, errors = build_data.census(trial)
            self.assertIsNone(registry)
            self.assertIn("dangling disposition 'alias:missing'", "\n".join(errors))
            self.assertIn("globalmissingwatch.org.disposition: required key", "\n".join(errors))

    def test_no_name_operator_pair_appears_in_two_tiers(self):
        with tempfile.TemporaryDirectory() as output:
            trial = Path(output)
            shutil.copytree(FIXTURES, trial, dirs_exist_ok=True)
            watch = self.fixture_watch()
            (trial / "excluded.yaml").write_text(yaml.safe_dump([{"name": watch["name"].lower(),
                "operator": watch["operators"][0]["name"], "url": watch["links"]["site"], "reason": "Fixture."}]))
            registry, _, errors = build_data.census(trial)
            self.assertIsNone(registry)
            self.assertIn("duplicate name and operator in watches.yaml", "\n".join(errors))

    def test_last_verified_stops_operating_after_the_evidence_year(self):
        row = self.fixture_watch()
        source = row["sources"][0]["url"]
        row.update(status="dormant", launched=2017, ended=None)
        row["footprint"].update(kind="polygons", fidelity="data")
        row["links"]["wayback"] = source
        row["last_verified"] = {"year": 2020, "source": source, "note": "The 2020 archive records the platform."}
        validator = build_data.Validator(date(2026, 12, 7))
        row = validator.watch(row, "Watch")
        self.assertEqual(validator.errors, [])
        self.assertFalse(is_alive(row, 2016))
        self.assertTrue(is_alive(row, 2017))
        self.assertTrue(is_alive(row, 2020))
        self.assertFalse(is_alive(row, 2021))
        bit = 1 << row["footprint"]["bit"]
        self.assertEqual(unwatched_masks([row], 2020), {"all": bit, "data_only": bit})
        self.assertEqual(unwatched_masks([row], 2021), {"all": 0, "data_only": 0})
        row["ended"] = 2021
        validator.watch(row, "Watch")
        self.assertIn("requires no sourced end", "\n".join(validator.errors))

    def test_unwatched_includes_whole_realm_proxy_in_all_footprints(self):
        row = self.fixture_watch()
        row["footprint"].update(kind="realm", fidelity="proxy")
        bit = 1 << row["footprint"]["bit"]
        self.assertEqual(unwatched_masks([row], 2026), {"all": bit, "data_only": 0})
        row["audit"]["planet_share"]["value"] = 0.99
        self.assertEqual(unwatched_masks([row], 2026), {"all": 0, "data_only": 0})

    def test_registry_build_rejects_either_changed_coverage_input(self):
        with tempfile.TemporaryDirectory() as output:
            assets = Path(output)
            files = {"coverage.u32.gz": "grid", "land.u8.gz": "land"}
            fingerprints = {}
            for filename, prefix in files.items():
                raw = filename.encode()
                compressed = gzip.compress(raw)
                (assets / filename).write_bytes(compressed)
                fingerprints[f"{prefix}_sha256"] = sha256(compressed).hexdigest()
                fingerprints[f"{prefix}_raw_sha256"] = sha256(raw).hexdigest()
            for filename in files:
                with self.subTest(filename=filename):
                    grid = assets / filename
                    original = grid.read_bytes()
                    grid.write_bytes(b"changed")
                    validator = build_data.Validator()
                    validator.coverage_grids(fingerprints, [], assets)
                    self.assertIn(f"{grid}: fingerprint does not match", "\n".join(validator.errors))
                    grid.write_bytes(original)

            for filename, prefix in files.items():
                with self.subTest(raw_fingerprint=prefix):
                    validator = build_data.Validator()
                    tampered = {**fingerprints, f"{prefix}_raw_sha256": "0" * 64}
                    validator.coverage_grids(tampered, [], assets)
                    self.assertIn(f"{assets / filename}: raw fingerprint does not match",
                                  "\n".join(validator.errors))

    @unittest.skipUnless(REAL_CENSUS and (REAL_ASSETS / "coverage.u32.gz").exists(),
                         "real coverage grid is absent or fixture mode is active")
    def test_build_rejects_tampered_unwatched_and_count_one_shares(self):
        with tempfile.TemporaryDirectory() as output:
            trial = Path(output)
            shutil.copytree(ROOT / "data", trial, dirs_exist_ok=True)
            path = trial / "coverage.json"
            summary = json.loads(path.read_text())
            summary["unwatched"]["all"].update(earth=0.25, count_one_share=0.25)
            summary["unwatched"]["data_only"]["largest_sole_contributor"]["share_of_earth"] = 0.25
            path.write_text(json.dumps(summary))
            registry, _, errors = build_data.census(trial)
            self.assertIsNone(registry)
            for field in ("all.earth", "all.count_one_share", "data_only.largest_sole_contributor.share_of_earth"):
                self.assertIn(f"coverage.json.unwatched.{field}: does not match", "\n".join(errors))

    def test_last_public_release_requires_a_month_and_source(self):
        row = self.fixture_watch()
        row["audit"].update(latest_data="2024-06", last_release="2025-03", last_release_source="https://fixture.test/release")
        validator = build_data.Validator(date(2026, 12, 7))
        validator.watch(row, "Watch")
        self.assertEqual(validator.errors, [])
        row["audit"].update(last_release="2024-05", last_release_source=None)
        validator.watch(row, "Watch")
        self.assertIn("audit.last_release: cannot precede the observation period", "\n".join(validator.errors))
        self.assertIn("audit.last_release_source: expected an absolute HTTP(S) URL", "\n".join(validator.errors))

    def test_unwatched_rejects_a_stale_operating_mask(self):
        row = self.fixture_watch()
        row.update(status="extinct", launched=2017, ended=None, last_verified={"year": 2020})
        row["footprint"].update(kind="polygons", fidelity="data")
        figures = {"mask": 1 << row["footprint"]["bit"], "earth": 0.4, "land": 0.3, "ocean": 0.5,
                   "count_one_share": 0, "largest_sole_contributor": None, "no_footprint_operating": 0}
        summary = {"year": 2020, "rule": COVERAGE_RULE, "grid_sha256": "a" * 64, "land_sha256": "b" * 64,
                   "grid_raw_sha256": "c" * 64, "land_raw_sha256": "d" * 64,
                   "no_footprint_operating": 0, "unwatched": {"all": figures, "data_only": figures}}
        validator = build_data.Validator(date(2026, 12, 7))
        validator.unwatched(summary, [row], summary["year"])
        self.assertEqual(validator.errors, [])
        summary["year"] = 2021
        validator.unwatched(summary, [row], summary["year"])
        self.assertEqual(len(validator.errors), 2, validator.errors)
        self.assertIn("all.mask: must match the operating mask for 2021 (0)", "\n".join(validator.errors))
        self.assertIn("data_only.mask: must match the operating mask for 2021 (0)", "\n".join(validator.errors))

    def test_a_public_preview_can_precede_a_rename_handoff(self):
        with tempfile.TemporaryDirectory() as output:
            trial = Path(output)
            shutil.copytree(FIXTURES, trial, dirs_exist_ok=True)
            path = trial / "watches.yaml"
            watches = yaml.safe_load(path.read_text())
            successor = next(row for row in watches if row["id"] == "fixture-grove")
            successor["preview_on"] = "2020-03"
            successor["sources"][0]["supports"] += ", preview_on"
            path.write_text(yaml.safe_dump(watches))
            registry, _, errors = build_data.census(trial)
            self.assertEqual(errors, [])
            row = next(row for row in registry["watches"] if row["id"] == "fixture-grove")
            self.assertEqual((row["preview_on"], row["launched"]), ("2020-03", 2021))
            successor["launched"] = 2020
            path.write_text(yaml.safe_dump(watches))
            self.assertIn("successor must launch in the rename year", "\n".join(build_data.census(trial)[2]))

    def test_unclaimed_omits_names_and_seen_domains(self):
        claimed = build_data.claimed_nouns(
            [{"noun": "Forest", "links": {"site": "https://fixture.test"}}],
            [{"name": "PeatlandWatch", "proposed_name": "Global Fen Watch", "url": "https://fixture.test"}],
            [{"name": "Global Fuel Watch (tracker)", "url": "https://globalfuelwatch.org"}],
            {"globalbarrier-islandwatch.net": "2026-12-07"},
        )
        self.assertEqual(claimed, {"forest", "peatland", "fen", "fuel", "barrierisland"})

    def test_certificate_completeness_is_validated_and_emitted(self):
        with tempfile.TemporaryDirectory() as output:
            trial = Path(output)
            shutil.copytree(FIXTURES, trial, dirs_exist_ok=True)
            path = trial / "scan/status.json"
            status = json.loads(path.read_text())
            for suffixes in ([], [".com"], [".org", ".earth"]):
                with self.subTest(suffixes=suffixes):
                    scan_domains.write_json(path, {**status, "ct_incomplete": suffixes})
                    registry, _, errors = build_data.census(trial)
                    self.assertEqual(errors, [])
                    self.assertEqual(registry["scan"]["ct_incomplete"], suffixes)
            for suffixes in (None, ".com", ["com"], [".COM"], [".com", ".com"], [{}]):
                with self.subTest(suffixes=suffixes):
                    scan_domains.write_json(path, {**status, "ct_incomplete": suffixes})
                    registry, _, errors = build_data.census(trial)
                    self.assertIsNone(registry)
                    self.assertIn("scan/status.json.ct_incomplete", "\n".join(errors))

    @unittest.skipUnless(REAL_CENSUS, "real census is absent or fixture mode is active")
    def test_real_census(self):
        self.assertEqual(build_data.census(ROOT / "data")[2], [])

    @unittest.skipUnless(REAL_CENSUS and (REAL_ASSETS / "coverage.u32.gz").exists(),
                         "real coverage grid is absent or fixture mode is active")
    def test_real_coverage_has_one_populated_bit_per_mapped_watch(self):
        grid = array("I")
        grid.frombytes(gzip.decompress((REAL_ASSETS / "coverage.u32.gz").read_bytes()))
        if sys.byteorder != "little":
            grid.byteswap()
        self.assertEqual(len(grid), 1440 * 720)
        self.assertEqual(len(gzip.decompress((REAL_ASSETS / "land.u8.gz").read_bytes())), 1440 * 720)
        watches = yaml.safe_load((ROOT / "data/watches.yaml").read_text())
        expected = sum(1 << watch["footprint"]["bit"] for watch in watches if watch["footprint"]["bit"] is not None)
        self.assertEqual(reduce(operator.or_, grid, 0), expected)

    @unittest.skipUnless(REAL_CENSUS and (REAL_ASSETS / "coverage.u32.gz").exists(),
                         "real coverage grid is absent or fixture mode is active")
    def test_sparse_raster_presence_and_cryonet_station(self):
        grid = gzip.decompress((REAL_ASSETS / "coverage.u32.gz").read_bytes())
        watches = yaml.safe_load((ROOT / "data/watches.yaml").read_text())
        bits = {watch["id"]: watch["footprint"]["bit"] for watch in watches}
        for slug, latitude, longitude, expected in (
            ("pasture", 39.375, -95.375, True),
            ("pasture", 39.53, -95.47, True),
            ("pasture", 46.875, 1.125, True),
            ("pasture", 47.09, 1.03, True),
            ("pasture", 53.375, -167.875, True),
            ("pasture", 53.5134439886, -167.9402240141, True),
            ("pasture", 21.3933784913, -158.0471634654, True),
            ("pasture", -30, -140, False),
            ("mangrove", 25.125, -81.125, True),  # Everglades coast
            ("cryosphere", 67.36663, 26.62901, True),
        ):
            with self.subTest(slug=slug, latitude=latitude, longitude=longitude):
                row = int((90 - latitude) * 4)
                col = int((longitude + 180) * 4)
                offset = 4 * (row * 1440 + col)
                actual = int.from_bytes(grid[offset:offset + 4], "little") & (1 << bits[slug])
                self.assertEqual(bool(actual), expected)

    @unittest.skipUnless(REAL_CENSUS and (REAL_ASSETS / "coverage.u32.gz").exists(),
                         "real coverage grid is absent or fixture mode is active")
    def test_registry_unwatched_matches_rebuilt_grid(self):
        registry, _, errors = build_data.census(ROOT / "data")
        self.assertEqual(errors, [])
        summary = registry["coverage"]
        self.assertEqual(summary["rule"], COVERAGE_RULE)
        year = summary["year"]
        weights = [math.cos(math.radians(90 - (row + 0.5) / 4)) for row in range(720)]
        grid = array("I")
        compressed = (REAL_ASSETS / "coverage.u32.gz").read_bytes()
        self.assertEqual(summary["grid_sha256"], sha256(compressed).hexdigest())
        raw_grid = gzip.decompress(compressed)
        self.assertEqual(summary["grid_raw_sha256"], sha256(raw_grid).hexdigest())
        grid.frombytes(raw_grid)
        if sys.byteorder != "little":
            grid.byteswap()
        compressed_land = (REAL_ASSETS / "land.u8.gz").read_bytes()
        self.assertEqual(summary["land_sha256"], sha256(compressed_land).hexdigest())
        land = gzip.decompress(compressed_land)
        self.assertEqual(summary["land_raw_sha256"], sha256(land).hexdigest())
        totals = [0.0, 0.0, 0.0]
        uncovered = [[0.0, 0.0, 0.0] for _ in range(2)]
        masks = [0, 0]
        for row in registry["watches"]:
            fp, service, share = row["footprint"], row["service"], row["audit"]["planet_share"]
            if row.get("meta") or fp["bit"] is None or fp["kind"] == "global" or (
                share and share["value"] >= 0.99
            ):
                continue
            launch = row["launched"]
            if launch is None or launch > year or service["state"] == "planned":
                continue
            if row["ended"] is not None and (row["ended"] < year or row["ended"] == year and row["successor"]):
                continue
            if row.get("last_verified") and year > row["last_verified"]["year"]:
                continue
            if service["state"] == "paused" and int(service["since"][:4]) <= year:
                continue
            masks[0] |= 1 << fp["bit"]
            if fp["fidelity"] == "data":
                masks[1] |= 1 << fp["bit"]
        water = next(watch for watch in registry["watches"] if watch["id"] == "water")
        self.assertEqual(water["service"]["state"], "paused")
        self.assertFalse(any(mask & (1 << water["footprint"]["bit"]) for mask in masks))
        self.assertIsNone(next(w for w in registry["watches"] if w["id"] == "greenhouse-gas")["footprint"]["bit"])
        forest = next(watch for watch in registry["watches"] if watch["id"] == "forest")
        nature = next(watch for watch in registry["watches"] if watch["id"] == "nature")
        self.assertFalse(masks[0] & (1 << forest["footprint"]["bit"]))
        self.assertTrue(masks[0] & (1 << nature["footprint"]["bit"]))
        for y, weight in enumerate(weights):
            start = y * 1440
            row_land = land[start:start + 1440]
            row_grid = grid[start:start + 1440]
            total_land = sum(row_land) / 255
            totals[0] += 1440 * weight
            totals[1] += total_land * weight
            totals[2] += (1440 - total_land) * weight
            for idx, mask in enumerate(masks):
                empty = [fraction for bits, fraction in zip(row_grid, row_land) if not bits & mask]
                empty_land = sum(empty) / 255
                uncovered[idx][0] += len(empty) * weight
                uncovered[idx][1] += empty_land * weight
                uncovered[idx][2] += (len(empty) - empty_land) * weight
        for idx, key in enumerate(("all", "data_only")):
            self.assertEqual(summary["unwatched"][key]["mask"], masks[idx])
            for realm, num, den in zip(("earth", "land", "ocean"), uncovered[idx], totals):
                self.assertAlmostEqual(summary["unwatched"][key][realm], num / den, places=12)


class SightingTests(unittest.TestCase):
    def test_ct_queries_the_reverse_index_for_each_suffix(self):
        response = subprocess.CompletedProcess(["psql"], 0, "globalfixturewatch.org\n", "")
        with patch.object(scan_domains.subprocess, "run", return_value=response) as query:
            domains, size = scan_domains.ct_suffix(date(2026, 12, 7), "org")
        self.assertEqual(domains, {"globalfixturewatch.org"})
        self.assertEqual(size, len(response.stdout))
        sql = query.call_args.args[0][-1]
        self.assertIn("'gro.hctaw:*'", sql)
        self.assertIn("DATE '2026-12-07'", sql)

    def test_failed_suffixes_preserve_certificate_matches(self):
        def lookup(_today, tld):
            if tld == "com":
                raise subprocess.TimeoutExpired("psql", 55)
            if tld == "net":
                raise OSError("stub query failed")
            return (scan_domains.CT_CONTROLS if tld == "org" else set()), 0

        with patch.object(scan_domains, "ct_suffix", side_effect=lookup), redirect_stdout(StringIO()):
            domains, incomplete, error = scan_domains.from_ct(date(2026, 12, 7))
        self.assertEqual(domains, scan_domains.CT_CONTROLS)
        self.assertEqual(incomplete, [".com", ".net"])
        self.assertIn(".com: query reached the 55-second limit", error)
        self.assertIn(".net: stub query failed", error)

    def test_scan_files_sighting_once_with_ct_or_dns(self):
        new_domain = "globalfixturewatch.org"
        seen_domain = "globalexistingwatch.org"
        for dns_fallback in (False, True):
            with self.subTest(dns_fallback=dns_fallback), tempfile.TemporaryDirectory() as output:
                state = Path(output)
                seen_path = state / "seen.json"
                status_path = state / "status.json"
                previous = {"first_seen": "2026-12-01", "disposition": "parked"}
                scan_domains.write_json(seen_path, {seen_domain: previous})
                ct_result = (set(), [".com"], "stub timed out") if dns_fallback else (
                    {new_domain, seen_domain, *scan_domains.CT_CONTROLS}, [], None
                )
                with (
                    patch.object(scan_domains, "STATE", state),
                    patch.object(scan_domains, "fixed_names", return_value=[new_domain, seen_domain]),
                    patch.object(scan_domains, "from_ct", return_value=ct_result),
                    patch.object(scan_domains, "dns_query", return_value={"Status": 0, "Answer": [{"type": 1}]}) as dns,
                    patch.object(scan_domains, "github_issues", return_value=[]) as issues,
                    patch.object(scan_domains, "page_info", return_value=("200", "Fixture Watch")) as page_info,
                    patch.object(scan_domains, "gh", side_effect=['[{"name":"sighting"}]', "https://github.com/test/repo/issues/42\n"]) as github,
                    redirect_stdout(StringIO()) as output_log,
                ):
                    # The known CT controls were seen before this run.
                    seen = scan_domains.read_json(seen_path, {})
                    seen.update({domain: previous for domain in scan_domains.CT_CONTROLS})
                    scan_domains.write_json(seen_path, seen)
                    scan_domains.main([])
                    status = scan_domains.read_json(status_path, {})
                    self.assertTrue(status["ok"])
                    self.assertEqual(status["new_count"], 1)
                    self.assertEqual(status["open_sightings"], 1)
                    self.assertIsNotNone(status["last_success"])
                    self.assertEqual(status["method"], "fixed-noun-doh" if dns_fallback else "crtsh-postgres")
                    self.assertEqual(status["ct_error"], "stub timed out" if dns_fallback else None)
                    self.assertEqual(status["ct_incomplete"], [".com"] if dns_fallback else [])
                    self.assertEqual(dns.called, dns_fallback)
                    updated = scan_domains.read_json(seen_path, {})
                    self.assertEqual(updated[seen_domain], seen[seen_domain])
                    self.assertEqual(updated[new_domain]["disposition"], "pending:42")
                    first_seen = updated[new_domain]["first_seen"]
                    expected_title = f"Sighting: {new_domain}"
                    expected_body = (f"Domain: `{new_domain}`\nFirst seen (UTC): {first_seen}\n"
                                     "HTTP status: 200\nPage title\n\n    Fixture Watch\n")
                    github.assert_called_with(
                        "issue", "create", "--title", expected_title, "--label", "sighting",
                        "--body-file", "-", input_text=expected_body,
                    )
                    github.reset_mock()
                    issues.return_value = [{"title": expected_title, "state": "OPEN", "number": 42}]
                    scan_domains.main([])
                    github.assert_not_called()
                    page_info.assert_called_once_with(new_domain)
                    self.assertEqual(scan_domains.read_json(seen_path, {}), updated)
                    self.assertEqual(scan_domains.read_json(status_path, {})["new_count"], 0)
                    self.assertIn("CT:", output_log.getvalue())

    def test_apex_without_a_certificate_appears_only_through_fixed_noun_dns(self):
        apex = "globalfixturewatch.org"
        with tempfile.TemporaryDirectory() as output:
            state = Path(output)
            (state / "data").mkdir()
            (state / "data/nouns.txt").write_text("Fixture\n")
            with (
                patch.object(scan_domains, "ROOT", state),
                patch.object(scan_domains, "STATE", state),
                patch.object(scan_domains, "from_ct", return_value=(set(), [".org"], "stub timeout")),
                patch.object(scan_domains, "resolve", side_effect=lambda host: host == apex),
                patch.object(scan_domains, "page_info", return_value=("200", "Fixture Watch")),
                patch.object(scan_domains, "gh") as github,
                redirect_stdout(StringIO()) as log,
            ):
                scan_domains.main(["--dry-run"])
            self.assertIn(f"Would file Sighting: {apex}", log.getvalue())
            self.assertFalse((state / "seen.json").exists())
            self.assertFalse((state / "status.json").exists())
            github.assert_not_called()

    def test_existing_sighting_recovers_issue_number_after_interrupted_write(self):
        domain = "globalfixturewatch.org"
        with tempfile.TemporaryDirectory() as output:
            state = Path(output)
            issue = {"title": f"Sighting: {domain}", "state": "OPEN", "number": 42,
                     "createdAt": "2026-12-01T01:00:00Z"}
            with (
                patch.object(scan_domains, "STATE", state),
                patch.object(scan_domains, "from_ct", return_value=({domain}, [], None)),
                patch.object(scan_domains, "github_issues", return_value=[issue]),
                patch.object(scan_domains, "page_info", return_value=("200", "Fixture Watch")),
                patch.object(scan_domains, "gh") as github,
                redirect_stdout(StringIO()),
            ):
                scan_domains.main([])
            github.assert_not_called()
            self.assertEqual(scan_domains.read_json(state / "seen.json", {})[domain],
                             {"first_seen": "2026-12-01", "disposition": "pending:42"})

    def test_failed_scan_records_error_and_preserves_last_success(self):
        with tempfile.TemporaryDirectory() as output:
            state = Path(output)
            status_path = state / "status.json"
            last_success = "2026-12-01T09:00:00+00:00"
            scan_domains.write_json(status_path, {"last_success": last_success})
            with (
                patch.object(scan_domains, "STATE", state),
                patch.object(scan_domains, "from_ct", return_value=(set(), [".com"], "stub timed out")),
                patch.object(scan_domains, "from_dns", side_effect=OSError("stub DoH failure")),
                patch.object(scan_domains, "gh") as github,
                redirect_stdout(StringIO()),
            ):
                self.assertIsNone(scan_domains.main([]))
                github.assert_not_called()
            status = scan_domains.read_json(status_path, {})
            self.assertFalse(status["ok"])
            self.assertEqual(status["last_success"], last_success)
            self.assertEqual(status["ct_error"], "stub timed out")
            self.assertEqual(status["ct_incomplete"], [".com"])
            self.assertEqual(status["error"], "stub DoH failure")

    def test_workflow_timeout_preserves_current_certificate_results(self):
        with tempfile.TemporaryDirectory() as output:
            state = Path(output)
            status_path = state / "status.json"
            progress_path = state / "ct.json"
            last_success = "2026-12-01T09:00:00+00:00"
            scan_domains.write_json(status_path, {"last_success": last_success})
            scan_domains.write_json(progress_path, {"ct_incomplete": [".com"], "ct_domains": 3, "ct_error": "timeout"})
            with patch.object(scan_domains, "STATE", state):
                scan_domains.main(["--record-timeout", "--ct-progress", str(progress_path)])
            status = scan_domains.read_json(status_path, {})
            self.assertFalse(status["ok"])
            self.assertEqual(status["last_success"], last_success)
            self.assertEqual(status["ct_incomplete"], [".com"])
            self.assertEqual(status["ct_domains"], 3)


if __name__ == "__main__":
    unittest.main()
