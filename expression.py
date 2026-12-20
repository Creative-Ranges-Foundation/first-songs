"""Apply the editorial marks in expression.txt to a single MusicXML part."""
from pathlib import Path
import xml.etree.ElementTree as ET

# MusicXML sound dynamics are percentages of MIDI velocity 90.
LEVELS = {'pp': 41, 'p': 55, 'mp': 70, 'mf': 86, 'f': 104, 'ff': 122}


def read_plans():
    plans = {}
    for line in Path(__file__).with_name('expression.txt').read_text().splitlines():
        if not line.strip() or line.startswith('#'):
            continue
        number, changes, phrases = line.split('|')
        assert int(number) not in plans
        plans[int(number)] = changes.split(), phrases.split()
    assert set(plans) == set(range(1, 101))
    return plans


def apply_expression(part, plan):
    changes, phrases = plan
    events = []
    bars = {}
    for bar in part.findall('measure'):
        indices = []
        for note in bar.findall('note'):
            indices.append(len(events))
            events.append((bar, note))
        bars[bar.get('number')] = indices

    def pitched(i):
        return events[i][1].find('pitch') is not None

    def attack(i):
        return pitched(i) and events[i][1].find('tie[@type="stop"]') is None

    def locate(position, end=False):
        bar, _, number = position.partition('.')
        indices = bars[bar]
        if number:
            return indices[int(number)-1]
        if end:
            return next(i for i in reversed(indices) if pitched(i))
        return next(i for i in indices if attack(i))

    def direction(i):
        bar, note = events[i]
        mark = ET.Element('direction', placement='below')
        bar.insert(list(bar).index(note), mark)
        return mark

    def dynamic(i, level, hidden=False):
        assert attack(i)
        if hidden:
            bar, note = events[i]
            bar.insert(list(bar).index(note), ET.Element('sound', dynamics=str(LEVELS[level])))
            return
        mark = direction(i)
        ET.SubElement(ET.SubElement(ET.SubElement(mark, 'direction-type'), 'dynamics'), level)
        ET.SubElement(mark, 'sound', dynamics=str(LEVELS[level]))

    def wedge(i, kind):
        mark = ET.SubElement(direction(i), 'direction-type')
        ET.SubElement(mark, 'wedge', type=kind, number='1')

    last = next(i for i in range(len(events)) if attack(i))
    level = changes[0]
    dynamic(last, level)
    for change in changes[1:]:
        span, target = change.split(':')
        hidden = target.startswith('~')
        words = target.endswith('*')
        target = target.strip('~*')
        start, _, finish = span.rpartition('-')
        stop = locate(finish)
        assert last < stop and target != level, change
        if start:
            first = locate(start)
            assert last <= first < stop and attack(first), change
            assert all(pitched(i) for i in range(first, stop+1)), change
            rising = LEVELS[target] > LEVELS[level]
            if words:
                label = ET.SubElement(direction(first), 'direction-type')
                ET.SubElement(label, 'words', {'font-style':'italic'}).text = 'cresc.' if rising else 'dim.'
            else:
                wedge(first, 'crescendo' if rising else 'diminuendo')
                wedge(stop, 'stop')
        dynamic(stop, target, hidden)
        last, level = stop, target

    last = -1
    for phrase in phrases:
        start, _, finish = phrase.partition('-')
        first, stop = locate(start), locate(finish or start, end=True)
        assert last < first < stop and attack(first), phrase
        assert all(pitched(i) for i in range(first, stop+1)), phrase
        for i, kind in [(first, 'start'), (stop, 'stop')]:
            note = events[i][1]
            notations = note.find('notations')
            if notations is None:
                notations = ET.SubElement(note, 'notations')
            ET.SubElement(notations, 'slur', type=kind, number='1')
        last = stop
