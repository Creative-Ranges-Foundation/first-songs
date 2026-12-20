"""Join offline, curated authority records to the generated scores."""
import json
from urllib.parse import quote


def write_payload(root, rows):
    metadata = json.loads((root / "metadata.json").read_text())
    songs = []
    for number, group, title, credit, key, meter, bpm, low, high, bars, path in rows:
        edition = dict(file=path, key=key, meter=meter, quarterBpm=int(bpm),
                       low=low, high=high, measures=bars)
        if isinstance(number, str) and number.endswith("b"):
            songs[int(number[:-1])-1]["editions"].append(edition)
            continue
        assert number == len(songs) + 1
        record = metadata[str(number)]
        query = title.split(" (")[0]
        if not credit.startswith("Traditional"):
            query += " " + credit.split(",")[0]
        if number == 94:
            query = "Vivaldi Four Seasons Spring Allegro"
        available = {x["service"] for x in record["examples"]}
        searches = {service: prefix + quote(query, safe="") for service, prefix in {
            "YouTube": "https://www.youtube.com/results?search_query=",
            "Spotify": "https://open.spotify.com/search/",
            "Apple Music": "https://music.apple.com/us/search?term=",
        }.items() if service not in available}
        songs.append(dict(id=number, position=number, title=title, group=group,
                          credit=credit, editions=[edition], **record, searches=searches))
    assert len(songs) == 100
    data = dict(schemaVersion=1, songs=songs)
    (root / "catalog.json").write_text(json.dumps(data, ensure_ascii=False, indent=2)+"\n", encoding="utf8")
