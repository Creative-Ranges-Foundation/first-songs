"""Build a local First Songs import manifest without contacting Directus."""
import hashlib
import json
from pathlib import Path
import sys
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / "docs/plans/first-songs.json"
# Explicit assignments survive reordering of editions in the catalogue.
SPECIAL = {
    "003-three-blind-mice.musicxml": ("primary", "4/4 · Triplets"),
    "003-three-blind-mice-6-8.musicxml": ("compound", "6/8 · Alternate challenge"),
}


def manifest():
    catalog = json.loads((ROOT / "catalog.json").read_text())["songs"]
    order = json.loads((ROOT / ".comments/order.json").read_text())
    songs = {s["id"]: s for s in catalog}
    if len(songs) != len(catalog) or sorted(order) != sorted(songs) or len(order) != 100:
        raise ValueError("Expected the 100 catalogue IDs exactly once in review order")
    items = []
    files = set()
    for sort, song_id in enumerate(order, 1):
        song = songs[song_id]
        key = f"first-songs-{song_id:03d}"
        sheets = {}
        for edition in song["editions"]:
            path = ROOT / edition["file"]
            if path.parent != ROOT / "musicxml" or path in files:
                raise ValueError(f"Unexpected or duplicate score {path}")
            files.add(path)
            version, label = SPECIAL.get(path.name, ("primary", edition["meter"]))
            if version in sheets or (len(song["editions"]) > 1 and path.name not in SPECIAL):
                raise ValueError(f"Assign a unique edition key and label for {path}")
            raw = path.read_bytes()
            xml = ET.fromstring(raw)
            measures = xml.findall("./part/measure")
            meter = xml.find("./part/measure/attributes/time")
            signature = f"{meter.findtext('beats')}/{meter.findtext('beat-type')}"
            if signature != edition["meter"] or len(measures) != edition["measures"]:
                raise ValueError(f"Stale catalogue for {path}")
            sheets[version] = dict(edition, label=label, sha256=hashlib.sha256(raw).hexdigest())
        if "primary" not in sheets:
            raise ValueError(f"Missing default for {key}")
        items.append(dict(sort=sort, sourceKey=key, title=song["title"], credit=song["credit"],
                          match=song["work"], defaultEdition="primary", editions=sheets))
    if files != set((ROOT / "musicxml").glob("*.musicxml")):
        raise ValueError("Uncatalogued MusicXML files")
    return dict(schemaVersion=1, series=dict(title="First Songs", slug="first-songs",
                ordered=True, status="draft"), items=items)


if __name__ == "__main__":
    result = json.dumps(manifest(), ensure_ascii=False, indent=2) + "\n"
    if sys.argv[1:] == ["--check"]:
        if OUTPUT.read_text() != result:
            sys.exit("Stale series plan. Regenerate with python3 series_plan.py")
    elif len(sys.argv) == 1:
        OUTPUT.write_text(result)
    else:
        sys.exit("Usage: python3 series_plan.py [--check]")
