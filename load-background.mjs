// Loads docs/background.json and heroes/ into CRF Admin: hero_image, short_description, description and composer links.
// Dry run by default (reads only). --apply writes; --check compares live records with the plan. The token is never printed.
// Progress and every previous value go in docs/background-load.json, so a rerun resumes and a rollback is possible.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
const { DIRECTUS_ADMIN_TOKEN: TOKEN, DIRECTUS_URL } = process.env;
if (!TOKEN) { console.error('DIRECTUS_ADMIN_TOKEN is missing'); process.exit(1); }
const BASE = (DIRECTUS_URL || 'https://admin.creativeranges.org').replace(/\/$/, '');
const mode = process.argv.includes('--apply') ? 'apply' : process.argv.includes('--check') ? 'check' : 'plan';
// --only=44,45 limits --apply to those sort numbers and skips the series.
const filters = process.argv.slice(2).filter((a) => a.startsWith('--only'));
if (filters.length && (filters.length !== 1 || !/^--only=\d+(,\d+)*$/.test(filters[0]))) {
  throw new Error('Use --only=44 or --only=44,45');
}
const only = filters[0]?.slice(7).split(',').map(Number);
const LEDGER = 'docs/background-load.json', FOLDER = 'c0d0ea4d-2501-409f-bd55-406e2c9674b0', TRAD_US = '9545fdd2-97f7-42e6-8674-a6097d3c9bc6';
const songs = JSON.parse(readFileSync('docs/background.json'));
if (only?.some((n) => !songs.some((s) => s.sort === n))) throw new Error('Unknown song number in --only');

const WORDS = {
  3: 'Sarah Josepha Hale (1830)', 6: "Franz Wiedemann (the German song 'Hänschen klein')", 9: 'Jane Taylor (1806)', 24: 'Friedrich Schiller (1785)',
  29: 'Harold Boulton (1884)', 38: 'Sarah Flower Adams (1841)', 39: 'Brewster Higley', 40: 'John Ceiriog Hughes (Welsh); Harold Boulton (English, 1884)',
  42: 'John Newton', 43: 'Robert Burns, based on older verses', 48: 'Frederic Weatherly (1910)', 50: 'Phillips Brooks (1868)',
  54: 'traditional Latin; John Mason Neale (English, 1851)', 61: 'Joseph Mohr (German, 1816); John Freeman Young (English, 1859)', 62: 'Isaac Watts (1719)',
  64: 'Talhaiarn (Welsh, 1862); Thomas Oliphant (English, 1862)', 66: 'Ernst Anschütz (German, 1824)', 69: 'John Mason Neale (1853)',
  73: 'Placide Cappeau (French); John Sullivan Dwight (English, 1855)', 77: 'traditional French; James Chadwick (English, 1862)', 79: 'Katharine Lee Bates',
  80: 'Francis Scott Key (1814)', 82: 'Charles Wesley (1739), revised by George Whitefield', 83: 'Nikolay Nekrasov (1861)', 88: "William Arms Fisher ('Goin' Home', 1922)", 96: 'Georges Bizet',
};
// Composers of the tune where the source credit is firm. `drop` is a link the new one replaces.
const TUNE = {
  39: { add: ['Daniel E. Kelley', 'Daniel E.', 'Kelley'], drop: TRAD_US }, 50: { add: ['Lewis Redner', 'Lewis', 'Redner'] }, 73: { add: ['Adolphe Adam', 'Adolphe', 'Adam'] },
  78: { add: ['Claude Joseph Rouget de Lisle', 'Claude Joseph', 'Rouget de Lisle'] }, 79: { add: ['Samuel A. Ward', 'Samuel A.', 'Ward'] },
  80: { add: ['John Stafford Smith', 'John Stafford', 'Smith'] }, 82: { add: ['Felix Mendelssohn'] }, 96: { add: ['Sebastián Iradier', 'Sebastián', 'Iradier'] },
};
const SERIES = {
  id: '0a4a81af-302b-431f-b5d5-b1512da5ee5d', cover: 'heroes/cover.png',
  short_description: '100 well-known tunes for beginners, starting with three-note melodies and building up to themes by Bach, Mozart and Beethoven.',
  description: ['First Songs is a set of 100 tunes for people starting to read and play music. It begins with nursery rhymes and simple melodies such as \'Hot Cross Buns\', then moves through folk songs, carols and anthems to short themes from classical music.',
    'You can work through the songs in order or pick one you already know. Each has a free score, with a short history of where the song came from and who wrote it, if anyone knows.'].map((p) => `<p>${p}</p>`).join('\n'),
};
const slugify = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function source(url) {
  const u = new URL(url);
  const label = u.hostname === 'en.wikipedia.org' ? `Wikipedia, “${decodeURIComponent(u.pathname.replace('/wiki/', '')).replace(/_/g, ' ')}”` : u.hostname.replace(/^www\./, '');
  return `<a href="${esc(url)}">${esc(label)}</a>`;
}
function html(s) {
  const urls = [...new Set([...s.claims, ...s.screen].map((c) => c.url))];
  const wiki = urls.some((u) => u.includes('wikipedia.org'));
  return [...s.description.map((p) => `<p>${esc(p)}</p>`),
    ...(WORDS[s.sort] ? [`<p><strong>Words:</strong> ${esc(WORDS[s.sort])}</p>`] : []),
    `<p><em>Sources: ${urls.map(source).join(', ')}.${wiki ? ' Wikipedia text is available under <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>; adapted and rewritten for a young audience.' : ''}</em></p>`].join('\n');
}
const marker = (s) => `first-songs-hero:${s.sourceKey}`;
async function api(method, path, body) {
  const form = body instanceof FormData;
  const res = await fetch(BASE + path, { method, headers: { Authorization: 'Bearer ' + TOKEN, ...(form || !body ? {} : { 'Content-Type': 'application/json' }) }, body: form || !body ? body : JSON.stringify(body), signal: AbortSignal.timeout(90000) });
  if (!res.ok) throw new Error(`${method} ${path.split('?')[0]} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.status === 204 ? null : (await res.json()).data;
}
async function pool(items, n, fn) { const q = [...items]; await Promise.all(Array.from({ length: n }, async () => { for (let x; (x = q.shift());) await fn(x); })); }
const FIELDS = 'id,title,status,hero_image,short_description,description,composers.id,composers.composer_id.id,composers.composer_id.full_name';
const ids = songs.map((s) => s.songId);
const readSongs = async () => new Map((await api('GET', `/items/Song?limit=-1&fields=${FIELDS}&deep[composers][_limit]=-1&filter[id][_in]=${ids.join(',')}`)).map((r) => [r.id, r]));
const live = await readSongs();
if (live.size !== 100) throw new Error(`expected 100 Songs, found ${live.size}`);
for (const s of songs) if (live.get(s.songId).title !== s.title) throw new Error(`title changed at ${s.sort}`);
const composers = new Map((await api('GET', '/items/composer?limit=-1&fields=id,full_name,slug')).map((c) => [c.full_name, c]));
const ledger = existsSync(LEDGER) ? JSON.parse(readFileSync(LEDGER)) : { started: new Date().toISOString(), songs: {}, composersCreated: {} };
const save = () => writeFileSync(LEDGER, JSON.stringify(ledger, null, 1) + '\n');

function verify(map) {
  const bad = [];
  for (const s of songs) {
    const r = map.get(s.songId), e = ledger.songs[s.sort], names = r.composers.map((c) => c.composer_id?.full_name), t = TUNE[s.sort];
    if (r.hero_image !== e?.file) bad.push([s.sort, 'hero']);
    if (r.short_description !== s.short_description) bad.push([s.sort, 'short']);
    if (r.description !== html(s)) bad.push([s.sort, 'description']);
    if (r.status !== e?.previous.status) bad.push([s.sort, 'status']);
    const was = (e?.previous.composers ?? []).filter((c) => c.composer !== t?.drop).map((c) => c.name);
    if (JSON.stringify([...names].sort()) !== JSON.stringify([...new Set([...was, ...(t ? [t.add[0]] : [])])].sort())) bad.push([s.sort, 'composers', names]);
  }
  return bad;
}
async function verifySeries() {
  const r = await api('GET', `/items/series/${SERIES.id}?fields=status,title,cover_image,short_description,description`), e = ledger.series;
  return ['status', 'title'].filter((k) => r[k] !== e?.previous[k]).concat(r.cover_image !== e?.file ? ['cover'] : [], ['short_description', 'description'].filter((k) => r[k] !== SERIES[k])).map((k) => ['series', k]);
}
if (mode === 'check') { const b = [...verify(live), ...(await verifySeries())]; console.log('mismatches', b.length, b); process.exit(b.length ? 1 : 0); }

const long = songs.filter((s) => s.short_description.length > 255);
console.log({ songs: songs.length, withHero: [...live.values()].filter((r) => r.hero_image).length, withText: [...live.values()].filter((r) => r.description).length,
  statuses: [...live.values()].reduce((a, r) => ({ ...a, [r.status]: (a[r.status] || 0) + 1 }), {}), tooLong: long.map((s) => s.sort), words: Object.keys(WORDS).length,
  tune: Object.entries(TUNE).map(([n, t]) => `${n} +${t.add[0]}${composers.has(t.add[0]) ? ' (exists)' : ' (new)'}${t.drop ? ' -Traditional (American)' : ''}`) });
if (mode === 'plan') { for (const n of [9, 39, 96]) console.log(html(songs[n - 1]), '\n'); process.exit(0); }
if (long.length) throw new Error('short_description too long');

for (const [sort, t] of Object.entries(TUNE)) {
  if (only && !only.includes(Number(sort))) continue;
  const [full_name, first_name, last_name] = t.add;
  if (composers.has(full_name)) continue;
  const c = await api('POST', '/items/composer', { full_name, first_name, last_name, slug: slugify(full_name), status: 'published' });
  composers.set(full_name, c); ledger.composersCreated[full_name] = c.id; save();
}
const uploaded = new Map((await api('GET', `/files?limit=-1&fields=id,description&filter[description][_contains]=first-songs-hero:`)).map((f) => [f.description.match(/first-songs-hero:\S+/)[0], f.id]));
await pool(only ? songs.filter((s) => only.includes(s.sort)) : songs, 4, async (s) => {
  const r = live.get(s.songId);
  const e = ledger.songs[s.sort] ??= { id: s.songId, title: s.title, previous: { status: r.status, hero_image: r.hero_image, short_description: r.short_description, description: r.description, composers: r.composers.map((c) => ({ link: c.id, composer: c.composer_id?.id, name: c.composer_id?.full_name })) } };
  save();
  if (!e.file) {
    e.file = uploaded.get(marker(s));
    if (!e.file) {
      const f = new FormData();
      f.append('folder', FOLDER); f.append('title', `${s.title}: opening notes`);
      f.append('description', `Opening notes of ${s.title}, engraved with PepperScore | ${marker(s)}`);
      f.append('file', new Blob([readFileSync(s.hero)], { type: 'image/png' }), s.hero.split('/').pop());
      e.file = (await api('POST', '/files', f)).id;
    }
    save();
  }
  const patch = { hero_image: e.file, short_description: s.short_description, description: html(s) };
  const t = TUNE[s.sort];
  if (t) {
    const want = composers.get(t.add[0]).id;
    const del = r.composers.filter((c) => c.composer_id?.id === t.drop).map((c) => c.id);
    const create = r.composers.some((c) => c.composer_id?.id === want) ? [] : [{ composer_id: want }];
    if (del.length || create.length) patch.composers = { create, update: [], delete: del };
  }
  await api('PATCH', `/items/Song/${s.songId}`, patch);
  e.done = new Date().toISOString(); save();
});
if (only) { const bad = verify(await readSongs()); console.log('written', only, 'mismatches', bad.length, bad); process.exit(bad.length ? 1 : 0); }
const before = await api('GET', `/items/series/${SERIES.id}?fields=id,status,title,cover_image,short_description,description`);
const sl = ledger.series ??= { id: SERIES.id, previous: before };
if (!sl.file) {
  const f = new FormData();
  f.append('folder', FOLDER); f.append('title', 'First Songs: series cover');
  f.append('description', 'A C major scale with coloured notes, engraved with PepperScore | first-songs-hero:cover');
  f.append('file', new Blob([readFileSync(SERIES.cover)], { type: 'image/png' }), 'first-songs-cover.png');
  sl.file = (await api('POST', '/files', f)).id; save();
}
await api('PATCH', `/items/series/${SERIES.id}`, { cover_image: sl.file, short_description: SERIES.short_description, description: SERIES.description });
const bad = [...verify(await readSongs()), ...(await verifySeries())];
ledger.finished = new Date().toISOString(); ledger.mismatches = bad; save();
console.log('written', Object.values(ledger.songs).filter((e) => e.done).length, 'mismatches', bad.length, bad);
process.exit(bad.length ? 1 : 0);
