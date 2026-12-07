from array import array
from functools import reduce
import gzip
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
