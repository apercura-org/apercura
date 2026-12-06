#!/usr/bin/env python3
# /// script
# requires-python = ">=3.11"
# dependencies = ["osmium==4.3.2"]
# ///
"""Inventory an ODbL Geofabrik country extract locally, without importing it.

The result is a source-candidate review file, not a register of licensed doctors.
Run using uv run scripts/qualify-osm-facilities.py --help.
"""
import argparse
from collections import Counter
from hashlib import sha256
import json
import math
import os
from pathlib import Path
import re
from urllib.parse import urlsplit
import unicodedata

import osmium

MARKETS = {"MT": "malta", "IS": "iceland"}
CLINICAL = {"hospital", "clinic", "doctor", "doctors", "dentist"}
KEPT_TAGS = {
    "name", "amenity", "healthcare", "healthcare:speciality",
    "addr:street", "addr:housenumber", "addr:postcode", "addr:city",
    "phone", "contact:phone", "website", "contact:website",
}


def named_clinical(tags):
    return (tags.get("amenity") in CLINICAL or tags.get("healthcare") in CLINICAL)


def is_closed(tags):
    return any(tags.get(key) not in (None, "", "no") for key in ("disused", "abandoned", "demolished", "construction"))


def valid_point(lat, lon):
    return math.isfinite(lat) and math.isfinite(lon) and -90 <= lat <= 90 and -180 <= lon <= 180


def name_key(name):
    return " ".join(unicodedata.normalize("NFKC", name).casefold().split())


def distance(a, b):
    dy = (a["lat"] - b["lat"]) * 111_195
    dx = (a["lon"] - b["lon"]) * 111_195 * math.cos(math.radians((a["lat"] + b["lat"]) / 2))
    return math.hypot(dx, dy)


class Inventory(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.records = {}
        self.excluded = Counter()

    def inspect(self, obj):
        tags = obj.tags
        if not named_clinical(tags):
            return False
        if not (tags.get("name") or "").strip():
            self.excluded["unnamed"] += 1
        elif is_closed(tags):
            self.excluded["closed-or-construction"] += 1
        elif tags.get("amenity") == "pharmacy" or tags.get("healthcare") == "pharmacy":
            self.excluded["conflicting-pharmacy"] += 1
        else:
            return True
        return False

    def retain(self, kind, obj, lat, lon, position):
        if not valid_point(lat, lon):
            self.excluded["invalid-point"] += 1
            return
        key = (kind, obj.id)
        if key in self.records:
            raise ValueError("Duplicate typed OSM identifier")
        self.records[key] = {
            "type": kind, "id": obj.id, "lat": lat, "lon": lon,
            "positionKind": position,
            "tags": {tag.k: tag.v for tag in obj.tags if tag.k in KEPT_TAGS},
        }

    def node(self, node):
        if self.inspect(node):
            if node.location.valid():
                self.retain("node", node, node.location.lat, node.location.lon, "mapped-node")
            else:
                self.excluded["invalid-point"] += 1

    def way(self, way):
        if not self.inspect(way):
            return
        points = []
        for node in way.nodes:
            if not node.location.valid():
                self.excluded["incomplete-way"] += 1
                return
            points.append((node.location.lat, node.location.lon))
        if not points:
            self.excluded["incomplete-way"] += 1
            return
        # A bounding-box centre is a review hint, not a verified entrance.
        self.retain(
            "way", way, (min(p[0] for p in points) + max(p[0] for p in points)) / 2,
            (min(p[1] for p in points) + max(p[1] for p in points)) / 2, "way-bounds-centre",
        )

    def relation(self, relation):
        if self.inspect(relation):
            self.excluded["relation-needs-geometry-review"] += 1


def summarize(records, excluded):
    # Duplicate candidates are reported rather than merged: a shared name is not proof of identity.
    groups = {}
    for record in records:
        groups.setdefault(name_key(record["tags"]["name"]), []).append(record)
    duplicate_pairs = sum(
        distance(a, b) <= 150
        for group in groups.values()
        for i, a in enumerate(group)
        for b in group[i + 1 :]
    )
    return {
        "candidates": len(records),
        "kindsAsMapped": dict(Counter(r["tags"].get("amenity") or r["tags"].get("healthcare") for r in records)),
        "withStreet": sum(bool(r["tags"].get("addr:street")) for r in records),
        "withPostcode": sum(bool(r["tags"].get("addr:postcode")) for r in records),
        "withPhone": sum(bool(r["tags"].get("phone") or r["tags"].get("contact:phone")) for r in records),
        "nearExactNameDuplicatePairs": duplicate_pairs,
        "excluded": dict(excluded),
    }


def file_digest(path):
    digest = sha256()
    with path.open("rb") as source:
        while chunk := source.read(1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--market", required=True, choices=MARKETS)
    parser.add_argument("--pbf", required=True, type=Path)
    parser.add_argument("--source-url", required=True, help="Exact dated public Geofabrik PBF URL")
    parser.add_argument("--sha256", required=True, help="Expected SHA-256 of the already retrieved file")
    parser.add_argument("--output", required=True, type=Path, help="New local JSON file outside the public checkout")
    args = parser.parse_args()
    country = MARKETS[args.market]
    url = urlsplit(args.source_url)
    if (url.scheme != "https" or url.netloc != "download.geofabrik.de" or url.query or url.fragment
            or not re.fullmatch(rf"/europe/(?:{country}/)?{country}-\d{{6}}\.osm\.pbf", url.path)):
        parser.error("Use the exact public, dated Geofabrik country extract URL")
    repo = Path(__file__).resolve().parents[1]
    output = args.output.expanduser().resolve()
    if output.is_relative_to(repo) or output.exists():
        parser.error("Output must be a new file outside the repository")
    if not args.pbf.name.endswith(".pbf") or file_digest(args.pbf) != args.sha256.lower():
        parser.error("PBF or SHA-256 does not match the captured source")
    with osmium.io.Reader(str(args.pbf)) as reader:
        timestamp = reader.header().get("osmosis_replication_timestamp")
    if not timestamp:
        parser.error("The PBF has no replication timestamp")
    inventory = Inventory()
    inventory.apply_file(str(args.pbf), locations=True, idx="flex_mem")
    records = sorted(inventory.records.values(), key=lambda row: (row["type"], row["id"]))
    stats = summarize(records, inventory.excluded)
    if not records:
        parser.error("No clinical candidates found; do not treat this as an empty licensed register")
    result = {
        "market": args.market, "state": "requires-review-not-imported",
        "provenance": {
            "source": args.source_url, "timestamp": timestamp, "sha256": args.sha256.lower(),
            "license": "ODbL-1.0", "attribution": "© OpenStreetMap contributors",
            "licenseUrl": "https://www.openstreetmap.org/copyright",
            "method": "Named non-pharmacy clinical nodes and complete ways; approximate way centres; no relation geometries or contributor metadata",
        },
        "stats": stats, "elements": records,
    }
    os.umask(0o077)
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("x", encoding="utf-8") as target:
        json.dump(result, target, ensure_ascii=False, indent=2, sort_keys=True)
        target.write("\n")
    print(json.dumps({"market": args.market, **stats}, ensure_ascii=False, sort_keys=True))


if __name__ == "__main__":
    main()
