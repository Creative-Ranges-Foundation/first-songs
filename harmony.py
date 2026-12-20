"""Lead-sheet symbols for the melody catalog. Times use the source bars."""
from pathlib import Path
import re
import xml.etree.ElementTree as ET

KINDS = {
    '': 'major', 'm': 'minor', '7': 'dominant', 'm7': 'minor-seventh',
    '6': 'major-sixth', 'm6': 'minor-sixth', 'maj7': 'major-seventh', 'dim': 'diminished', 'sus4': 'suspended-fourth',
}


def read_chords():
    charts = {}
    for line in Path(__file__).with_name('chords.txt').read_text().splitlines():
        if not line.strip() or line.startswith('#'):
            continue
        number, *bars = line.split()
        key = int(number)
        assert key not in charts and bars and bars[0] != '-', line
        charts[key] = bars
    assert set(charts) == set(range(1, 101))
    return charts


def symbol(label):
    match = re.fullmatch(r'([A-G][b#]?)(m7|maj7|dim|sus4|m6|m|7|6)?(?:/([A-G][b#]?))?', label)
    if not match:
        raise ValueError(f'Invalid chord {label}')
    root, suffix, bass = match.groups()
    harmony = ET.Element('harmony', placement='above')

    def pitch(tag, spelling):
        parent = ET.SubElement(harmony, tag)
        ET.SubElement(parent, tag + '-step').text = spelling[0]
        if len(spelling) > 1:
            ET.SubElement(parent, tag + '-alter').text = '-1' if spelling[1] == 'b' else '1'

    pitch('root', root)
    ET.SubElement(harmony, 'kind', text=suffix or '').text = KINDS[suffix or '']
    if bass:
        pitch('bass', bass)
    return harmony


def apply_chords(part, chart, number, full):
    bars = [m for m in part.findall('measure') if m.get('number') != '0']
    assert len(bars) == len(chart), (number, len(bars), len(chart))
    divisions = int(part.findtext('.//divisions'))
    for bar, entry in zip(bars, chart):
        if entry == '-':
            continue
        starts = {}
        tick = 0
        for note in bar.findall('note'):
            starts[tick] = note
            tick += int(note.findtext('duration'))
        last = -1
        for i, change in enumerate(entry.split(',')):
            name, _, offset = change.partition('@')
            onset = int(offset) * divisions // 2 if offset else i * full // 2
            assert onset in starts and onset > last, (number, bar.get('number'), entry, onset, starts.keys())
            last = onset
            if name != '-':
                bar.insert(list(bar).index(starts[onset]), symbol(name))
