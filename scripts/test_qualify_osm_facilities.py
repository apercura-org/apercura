# /// script
# requires-python = ">=3.11"
# dependencies = ["osmium==4.3.2"]
# ///
"""Synthetic checks: uv run scripts/test_qualify_osm_facilities.py."""
import importlib.util
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
import sys

sys.dont_write_bytecode = True

spec = importlib.util.spec_from_file_location("qualify", Path(__file__).with_name("qualify-osm-facilities.py"))
qualify = importlib.util.module_from_spec(spec)
spec.loader.exec_module(qualify)

FIXTURE = """<osm version="0.6" generator="synthetic test">
  <node id="1" lat="35.9" lon="14.5">
    <tag k="amenity" v="clinic"/><tag k="name" v="Example Health Centre"/>
    <tag k="phone" v="+35620000000"/><tag k="addr:street" v="Example Street"/>
    <tag k="email" v="example@invalid.test"/><tag k="note" v="never retain"/>
  </node>
  <node id="2" lat="35.9" lon="14.5"><tag k="healthcare" v="clinic"/></node>
  <node id="3" lat="35.9001" lon="14.5">
    <tag k="healthcare" v="clinic"/><tag k="name" v="example health centre"/>
  </node>
  <node id="4" lat="35.9" lon="14.5">
    <tag k="amenity" v="clinic"/><tag k="name" v="Closed Example"/><tag k="disused" v="yes"/>
  </node>
  <node id="5" lat="35.9" lon="14.5">
    <tag k="amenity" v="pharmacy"/><tag k="healthcare" v="clinic"/><tag k="name" v="Conflicting Example"/>
  </node>
  <node id="6" lat="35.91" lon="14.51"/>
  <node id="7" lat="35.93" lon="14.53"/>
  <way id="1"><nd ref="6"/><nd ref="7"/><tag k="name" v="Example Hospital"/><tag k="amenity" v="hospital"/></way>
  <relation id="1"><member type="way" ref="1" role="outer"/><tag k="name" v="Example Relation"/>
    <tag k="amenity" v="hospital"/><tag k="type" v="multipolygon"/>
  </relation>
</osm>"""


class QualificationTest(unittest.TestCase):
    def test_inventory_filters_and_preserves_typed_ids(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "synthetic.osm"
            path.write_text(FIXTURE)
            inventory = qualify.Inventory()
            inventory.apply_file(str(path), locations=True, idx="flex_mem")
        records = list(inventory.records.values())
        self.assertEqual(set(inventory.records), {("node", 1), ("node", 3), ("way", 1)})
        self.assertEqual(inventory.records[("way", 1)]["positionKind"], "way-bounds-centre")
        self.assertAlmostEqual(inventory.records[("way", 1)]["lat"], 35.92)
        self.assertNotIn("email", inventory.records[("node", 1)]["tags"])
        self.assertNotIn("note", inventory.records[("node", 1)]["tags"])
        stats = qualify.summarize(records, inventory.excluded)
        self.assertEqual(stats["nearExactNameDuplicatePairs"], 1)
        self.assertEqual(stats["withStreet"], 1)
        self.assertEqual(stats["withPhone"], 1)
        self.assertEqual(stats["excluded"], {
            "unnamed": 1, "closed-or-construction": 1, "conflicting-pharmacy": 1,
            "relation-needs-geometry-review": 1,
        })

    def test_checksums_and_coordinate_bounds(self):
        self.assertFalse(qualify.valid_point(float("nan"), 1))
        self.assertFalse(qualify.valid_point(91, 0))
        self.assertTrue(qualify.valid_point(64.1, -21.9))
        with TemporaryDirectory() as directory:
            path = Path(directory) / "synthetic.txt"
            path.write_bytes(b"abc")
            self.assertEqual(qualify.file_digest(path), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")


if __name__ == "__main__":
    unittest.main()
