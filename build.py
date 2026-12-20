"""Build MusicXML 4 scores from tunes.txt with Python 3.10+."""
from copy import deepcopy
import csv
import re
import unicodedata
import xml.etree.ElementTree as ET
from fractions import Fraction
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from expression import apply_expression, read_plans
from catalog_payload import write_payload
from harmony import apply_chords, read_chords

PLANS = read_plans()
CHORDS = read_chords()
ROOT = Path(__file__).resolve().parent
OUT = ROOT / 'musicxml'
TYPES = {1:'16th', 2:'eighth', 3:'eighth', 4:'quarter', 6:'quarter',
         8:'half', 12:'half', 16:'whole'}
KEYS = dict(zip('Db Ab Eb Bb F C G D A E'.split(), range(-5, 5)))
KEYS.update(Cm=-3, Gm=-2, Dm=-1, Am=0, Em=1, Bm=2, Ddor=0)
TOKEN = re.compile(r"(\(3)?([=^_]?)([A-Ga-gz])([,']?)(\d*/?\d*)(-?)")
LEVELS = ['First tunes', 'Familiar songs', 'Folk melodies', 'Carols and anthems', 'Classical and international themes']

def add(parent, tag, value=None, **attrs):
    child = ET.SubElement(parent, tag, attrs)
    if value is not None:
        child.text = str(value)
    return child

def parse(bar):
    """Return written lengths in sixteenths. (3 starts a three-note triplet."""
    bar = bar.replace(' ', '')
    matches = list(TOKEN.finditer(bar))
    assert matches and ''.join(m[0] for m in matches) == bar, bar
    remaining = 0
    for match in matches:
        triplet, sign, letter, octave, length, tie = match.groups()
        if triplet:
            assert not remaining, bar
            remaining = 3
        length = '1/2' if length == '/' else length or '1'
        ticks = Fraction(length) * 2
        assert ticks in TYPES, match[0]
        yield sign, letter, 4 + letter.islower() + octave.count("'") - octave.count(','), int(ticks), tie, remaining
        if remaining:
            remaining -= 1
    assert not remaining, bar

def triplet_version(part):
    """Rebar pairs of 6/8 measures, keeping each performed duration unchanged."""
    bars = part.findall('measure')
    assert len(bars) % 2 == 0
    # Six ticks per quarter at 80 BPM equals four ticks per quarter at 120.
    part.find('.//divisions').text = '6'
    part.find('.//beats').text = '4'
    part.find('.//beat-type').text = '4'
    part.find('.//per-minute').text = '80'
    part.find('.//sound[@tempo]').set('tempo', '80')
    for number, (bar, second) in enumerate(zip(bars[::2], bars[1::2]), 1):
        bar.set('number', str(number))
        bar.extend(second)
        part.remove(second)
        pos = 0
        for note in bar.findall('note'):
            ticks = int(note.findtext('duration'))
            note.find('type').text = {2:'eighth', 4:'quarter', 6:'quarter', 12:'half'}[ticks]
            if ticks >= 6:
                assert pos % 6 == 0
                note.remove(note.find('dot'))
            else:
                assert pos % 6 + ticks <= 6
                ratio = ET.Element('time-modification')
                note.insert(list(note).index(note.find('type'))+1, ratio)
                add(ratio,'actual-notes',3)
                add(ratio,'normal-notes',2)
                add(ratio,'normal-type','eighth')
                if pos % 6 == 0 or (pos+ticks) % 6 == 0:
                    marks = note.find('notations')
                    if marks is None:
                        marks = add(note, 'notations')
                    if pos % 6 == 0:
                        add(marks,'tuplet',type='start',number='1',
                            bracket='no' if note.find('beam') is not None else 'yes')
                    else:
                        add(marks,'tuplet',type='stop',number='1')
            pos += ticks
        assert pos == 24


def clarify_midpoint(part):
    """Expose beat three when a syncopation obscures the middle of a 4/4 bar."""
    half = 2 * int(part.findtext('.//divisions'))
    for bar in part.findall('measure'):
        notes = bar.findall('note')
        pos = 0
        if bar.get('number') == '0':
            pos = 2 * half - sum(int(n.findtext('duration')) for n in notes)
        for note in notes:
            end = pos + int(note.findtext('duration'))
            if 0 < pos < half < end:
                assert note.find('tie') is None and note.find('beam') is None
                tail = deepcopy(note)
                bar.insert(list(bar).index(note)+1, tail)
                for item, length, kind in [(note,half-pos,'start'),(tail,end-half,'stop')]:
                    item.find('duration').text = str(length)
                    written = Fraction(length * 8, half)
                    item.find('type').text = TYPES[written]
                    for tag in ['dot','accidental','notations']:
                        if item.find(tag) is not None and (tag=='dot' or kind=='stop'):
                            item.remove(item.find(tag))
                    if written in (3,6,12):
                        item.insert(list(item).index(item.find('type'))+1, ET.Element('dot'))
                    if item.find('pitch') is not None:
                        item.insert(list(item).index(item.find('duration'))+1, ET.Element('tie',type=kind))
                        marks = item.find('notations')
                        if marks is None:
                            marks = add(item,'notations')
                        marks.insert(0, ET.Element('tied',type=kind))
            pos = end


def repeat_section(first, last):
    left = ET.Element('barline',location='left')
    first.insert(1 if first.find('attributes') is not None else 0,left)
    add(left,'bar-style','heavy-light')
    add(left,'repeat',direction='forward')
    right = last.find('barline[@location="right"]')
    if right is None:
        right = add(last,'barline',location='right')
        add(right,'bar-style','light-heavy')
    add(right,'repeat',direction='backward',times='2')


def piano(part, index, pitches):
    # Mozart and Bach use two treble staves. Beethoven uses a bass clef.
    attrs = part.find('measure/attributes')
    clef = attrs.find('clef')
    attrs.insert(list(attrs).index(clef), ET.Element('staves'))
    attrs.find('staves').text = '2'
    clef.set('number','1')
    lower = deepcopy(clef)
    lower.set('number','2')
    if index == 100:
        lower.find('sign').text = 'F'
        lower.find('line').text = '4'
        # Leave the chromatic melody exposed. Play open fifths and octaves
        # in quarters under the answering phrases.
        tonic = [('A',2,4), ('E',3,4), ('A',3,4)]
        dominant = [('E',2,4), ('B',2,4), ('E',3,4)]
        quiet = [('z',0,12)]
        bass = [[('z',0,4)], quiet, tonic, dominant, tonic, quiet,
                tonic, dominant, [('A',2,8)]]
    elif index == 82:
        bass = [[(step, octave, ticks) for _,step,octave,ticks,*_ in parse(pattern)]
                for pattern in ['CGEGCGEG','DGFGCGEG','CAFACGEG','B,GDGCGEG']]
    attrs.append(lower)
    for i,bar in enumerate(part.findall('measure')):
        for j,note in enumerate(bar.findall('note')):
            staff = 2 if index == 84 and j % 8 < 4 else 1
            note.insert(list(note).index(note.find('type')), ET.Element('voice'))
            note.find('voice').text = '1'
            at = next((k for k,e in enumerate(note) if e.tag in ('beam','notations')),len(note))
            tag = ET.Element('staff')
            tag.text = str(staff)
            note.insert(at, tag)
        if index == 84:
            continue
        end = bar.find('barline')
        if end is not None:
            bar.remove(end)
        length = sum(int(n.findtext('duration')) for n in bar.findall('note'))
        assert sum(ticks for _,_,ticks in bass[i]) == length
        add(add(bar,'backup'),'duration',length)
        for j,(step,octave,ticks) in enumerate(bass[i]):
            note = add(bar,'note')
            if step == 'z':
                add(note,'rest')
            else:
                pitch = add(note,'pitch')
                add(pitch,'step',step)
                add(pitch,'octave',octave)
                pitches[(octave+1)*12+'C D EF G A B'.index(step)] = step+str(octave)
            add(note,'duration',ticks)
            add(note,'voice',2)
            add(note,'type',TYPES[ticks])
            if ticks == 12:
                add(note,'dot')
            add(note,'staff',2)
            if index == 82:
                add(note,'beam',('begin','continue','continue','end')[j%4],number='1')
        if end is not None:
            bar.append(end)


def score(index, row, *, alternate=False):
    title, credit, params, body = row.split('|', 3)
    # A double separator in the note data marks a section boundary.
    bars, double_bars = [], set()
    for section in body.split('||'):
        if bars:
            double_bars.add(len(bars)-1)
        bars.extend(section.split('|'))
    key, meter, bpm = params.split()
    fifths = KEYS[key]
    mode = 'minor' if key.endswith('m') else 'dorian' if key.endswith('dor') else 'major'
    key_name = key.removesuffix('m').removesuffix('dor') + ' ' + mode.capitalize()
    defaults = {s:1 for s in 'FCGDAEB'[:max(fifths,0)]}
    defaults.update({s:-1 for s in 'BEADGCF'[:max(-fifths,0)]})
    # Triplets need a third of a sixteenth as the smallest duration unit.
    scale = 3 if '(3' in body else 1
    full = int(Fraction(meter)*16) * scale
    beats, unit = meter.split('/')
    root = ET.Element('score-partwise', version='4.0')
    add(add(root,'work'),'work-title',title)
    add(root,'movement-title',title)
    add(add(root,'identification'),'creator',credit or 'Traditional',type='composer')
    instrument = add(add(root,'part-list'),'score-part',id='P1')
    add(instrument,'part-name','Melody')
    part = add(root,'part',id='P1')
    pending = None
    pitches = {}
    pickup = False
    for j, bar in enumerate(bars):
        notes = list(parse(bar))
        durations = [ticks * (2 if triplet else scale) for _, _, _, ticks, _, triplet in notes]
        total = sum(durations)
        assert total == full or (total < full and (j in (0,len(bars)-1) or (index == 78 and j in (8,9)))), (title, bar)
        if not j:
            pickup = total < full
        measure = add(part,'measure',number=str(j+1-int(pickup)))
        if total < full:
            measure.set('implicit','yes')
        if not j:
            attrs = add(measure,'attributes')
            add(attrs,'divisions',4 * scale)
            sig = add(attrs,'key')
            add(sig,'fifths',fifths)
            add(sig,'mode',mode)
            time = add(attrs,'time')
            add(time,'beats',beats)
            add(time,'beat-type',unit)
            clef = add(attrs,'clef')
            add(clef,'sign','G')
            add(clef,'line',2)
            direction = add(measure,'direction',placement='above')
            mark = add(add(direction,'direction-type'),'metronome')
            add(mark,'beat-unit','quarter')
            add(mark,'per-minute',bpm)
            add(direction,'sound',tempo=bpm)
        active = {}
        pos = full-total if j==0 or (index == 78 and j == 9) else 0
        group = (6 if meter in ('6/8','3/8') else 4) * scale
        beams = []
        for (sign, letter, octave, ticks, tie, triplet), duration in zip(notes, durations):
            note = add(measure,'note')
            step = letter.upper()
            accidental = None
            if letter == 'z':
                add(note,'rest')
            else:
                pitch = add(note,'pitch')
                add(pitch,'step',step)
                default = defaults.get(step,0)
                alter = {'^':1,'_':-1,'=':0,'':default}[sign]
                if alter:
                    add(pitch,'alter',alter)
                add(pitch,'octave',octave)
                if active.get((step,octave),default) != alter:
                    accidental = {-1:'flat',0:'natural',1:'sharp'}[alter]
                active[step,octave] = alter
                midi = (octave+1)*12 + 'C D EF G A B'.index(step) + alter
                pitches[midi] = step+{-1:'b',0:'',1:'#'}[alter]+str(octave)
            add(note,'duration',duration)
            ties = []
            if pending:
                assert (step,octave,sign) == pending
                ties.append('stop')
            pending = (step,octave,sign) if tie else None
            if tie:
                ties.append('start')
            for kind in ties:
                add(note,'tie',type=kind)
            add(note,'type',TYPES[ticks])
            if ticks in (3,6,12):
                add(note,'dot')
            if accidental:
                add(note,'accidental',accidental)
            if triplet:
                ratio = add(note,'time-modification')
                add(ratio,'actual-notes',3)
                add(ratio,'normal-notes',2)
                add(ratio,'normal-type',TYPES[ticks])
            fermata = index == 87 and ticks == 8 and not tie
            if ties or triplet in (3,1) or fermata:
                notations = add(note,'notations')
                for kind in ties:
                    add(notations,'tied',type=kind)
                if triplet in (3,1):
                    add(notations,'tuplet',type='start' if triplet==3 else 'stop',number='1')
                if fermata:
                    add(notations,'fermata')
            beams.append((note,pos//group,0 if letter=='z' or ticks>=4 else 2 if ticks==1 else 1))
            pos += duration
        for k,(note,beat,depth) in enumerate(beams):
            left = beams[k-1][2] if k and beams[k-1][1]==beat else 0
            right = beams[k+1][2] if k+1<len(beams) and beams[k+1][1]==beat else 0
            if not (left or right):
                continue
            for level in range(1,depth+1):
                if left>=level:
                    value = 'continue' if right>=level else 'end'
                elif right>=level:
                    value = 'begin'
                else:
                    value = 'backward hook' if left else 'forward hook'
                add(note,'beam',value,number=str(level))
            # MusicXML requires beams before tie and slur notations.
            notations = note.find('notations')
            if notations is not None:
                note.remove(notations)
                note.append(notations)
        if (pickup and j == 0) or j in double_bars:
            add(add(measure,'barline',location='right'),'bar-style','light-light')
        if j==len(bars)-1:
            add(add(measure,'barline',location='right'),'bar-style','light-heavy')
    assert not pending
    apply_expression(part, PLANS[index])
    apply_chords(part, CHORDS[index], index, full)
    if index == 3 and not alternate:
        triplet_version(part)
        meter, bpm = '4/4', '80'
    if meter == '4/4':
        clarify_midpoint(part)
    measures = part.findall('measure')
    if index == 12:
        repeat_section(measures[0], measures[-1])
    elif index == 78:
        repeat_section(measures[0], measures[8])
    elif index == 80:
        repeat_section(measures[0], measures[3])
        repeat_section(measures[4], measures[7])
    elif index == 86:
        repeat_section(measures[0], measures[3])
    elif index == 89:
        for i in (5,7):
            add(add(measures[i].find('note/notations'), 'ornaments'), 'trill-mark')
    elif index in (82,84,100):
        instrument.find('part-name').text = 'Piano'
        piano(part, index, pitches)
    ET.indent(root)
    slug = unicodedata.normalize('NFKD',title).encode('ascii','ignore').decode()
    if index in (25, 29, 45, 46, 52, 53, 76, 77, 78, 80):  # Keep saved comments and existing download links attached.
        slug += '-opening'
    if index == 85:
        slug = slug.replace("gallop","motif")
    if alternate:
        slug += '-6-8'
    path = OUT / (f'{index:03}-'+re.sub('[^a-z0-9]+','-',slug.lower()).strip('-')+'.musicxml')
    path.write_bytes(b'<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n'+ET.tostring(root,encoding='utf-8')+b'\n')
    return [f'{index}b' if alternate else index, LEVELS[(index-1)//20],title,credit or 'Traditional',key_name,meter,bpm,
            pitches[min(pitches)],pitches[max(pitches)],len(part.findall("measure")),path.relative_to(ROOT).as_posix()]

def main():
    OUT.mkdir(exist_ok=True)
    rows = [s for s in (ROOT/'tunes.txt').read_text(encoding='utf8').splitlines() if s and not s.startswith('#')]
    assert len(rows)==100
    catalog = [score(i,s) for i,s in enumerate(rows,1)]
    catalog.insert(3, score(3, rows[2], alternate=True))
    with (ROOT/'catalog.csv').open('w',encoding='utf-8-sig',newline='') as f:
        writer = csv.writer(f)
        writer.writerow(['No.','Group','Title','Credit','Key','Meter','Quarter BPM','Low','High','Bars incl. pickup','File'])
        writer.writerows(catalog)
    write_payload(ROOT, catalog)
    with ZipFile(ROOT/'100-melodies.zip','w',ZIP_DEFLATED) as archive:
        for path in ['catalog.csv','catalog.json','README.md','sources.md']+[row[-1] for row in catalog]:
            archive.write(ROOT/path,path)

if __name__ == '__main__':
    main()
