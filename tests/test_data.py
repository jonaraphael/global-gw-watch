from array import array
from functools import reduce
import gzip
from datetime import date
import importlib.machinery
import importlib.util
import operator
import os
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from xml.etree import ElementTree as ET

import yaml

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "tests/fixtures/data"
ATOM = {"a": "http://www.w3.org/2005/Atom"}
REAL_ASSETS = ROOT / "public/data"
REAL_CENSUS = (ROOT / "data/watches.yaml").exists() and os.environ.get("GLOBALWATCH_FIXTURES") != "1"
loader = importlib.machinery.SourceFileLoader("build_data", str(ROOT / "scripts/build-data"))
spec = importlib.util.spec_from_loader(loader.name, loader)
build_data = importlib.util.module_from_spec(spec)
loader.exec_module(build_data)


class CensusTests(unittest.TestCase):
    def fixture_watch(self):
        return yaml.safe_load((FIXTURES / "watches.yaml").read_text())[0]

    def test_fixture_schema_and_feed(self):
        registry, changes, errors = build_data.census(FIXTURES)
        self.assertEqual(errors, [])
        self.assertEqual(len(registry["watches"]), 9)
        self.assertTrue(registry["watches"][-1]["meta"])
        with tempfile.TemporaryDirectory() as output:
            build_data.write_output(registry, changes, Path(output))
            feed = ET.parse(Path(output) / "feed.xml")
            self.assertEqual(feed.findtext("a:title", namespaces=ATOM), "Global * Watch")
            entry = feed.find("a:entry", ATOM)
            self.assertEqual(entry.findtext("a:summary", namespaces=ATOM), "A station series covering water & sediment.")
            self.assertTrue(entry.find("a:link", ATOM).get("href").endswith("#/watch/fixture-basin"))
            self.assertEqual(entry.findtext("a:updated", namespaces=ATOM), "2026-12-07T00:00:00Z")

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
                row = dict(watch, status="newly-described", launched=launched)
                if launched_on:
                    row["launched_on"] = launched_on
                validator = build_data.Validator(date(2026, 12, 7))
                validator.watch(row, "Watch")
                self.assertEqual(not validator.errors, recent, validator.errors)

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

    def test_a_public_preview_can_precede_a_rename_handoff(self):
        with tempfile.TemporaryDirectory() as output:
            trial = Path(output)
            shutil.copytree(FIXTURES, trial, dirs_exist_ok=True)
            path = trial / "watches.yaml"
            watches = yaml.safe_load(path.read_text())
            successor = next(row for row in watches if row["id"] == "fixture-grove")
            successor["launched"] = 2020
            path.write_text(yaml.safe_dump(watches))
            registry, _, errors = build_data.census(trial)
            self.assertEqual(errors, [])
            row = next(row for row in registry["watches"] if row["id"] == "fixture-grove")
            self.assertEqual((row["launched"], row["observed_from"]), (2020, 2021))

    def test_unclaimed_omits_names_and_seen_domains(self):
        claimed = build_data.claimed_nouns(
            [{"noun": "Forest", "links": {"site": "https://fixture.test"}}],
            [{"name": "PeatlandWatch", "proposed_name": "Global Fen Watch", "url": "https://fixture.test"}],
            [{"name": "Global Fuel Watch (tracker)", "url": "https://globalfuelwatch.org"}],
            {"globalbarrier-islandwatch.net": "2026-12-07"},
        )
        self.assertEqual(claimed, {"forest", "peatland", "fen", "fuel", "barrierisland"})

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


if __name__ == "__main__":
    unittest.main()
