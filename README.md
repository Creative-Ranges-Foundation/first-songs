# 100 recognizable melodies

Start with [Hot Cross Buns](musicxml/001-hot-cross-buns.musicxml), [Mary Had a Little Lamb](musicxml/002-mary-had-a-little-lamb.musicxml) and [Three Blind Mice](musicxml/003-three-blind-mice.musicxml). Jump to [Twinkle, Twinkle, Little Star](musicxml/009-twinkle-twinkle-little-star.musicxml) for a tune spanning a sixth, or try the opening of [Für Elise](musicxml/100-fur-elise-opening.musicxml) for accidentals and a simplified left hand in 3/4.

Three Blind Mice has two readings. [4/4 with triplets](musicxml/003-three-blind-mice.musicxml) combines two bars of the [original 6/8 challenge](musicxml/003-three-blind-mice-6-8.musicxml) into one. Count four beats per bar, with “one-trip-let” for each group of three. Both versions have the same 80-beat pulse and last 24 seconds. Choose the version above the sheet music in Melody Book. The catalog lists the alternate as 3b.

[Browse the catalog](catalog.csv) by number, title, key, meter, practice tempo or pitch range. Open any file in the musicxml folder in a MusicXML reader. Most scores have one concert-pitch melody. Mozart K. 545 includes a left-hand accompaniment. Bach BWV 846 divides the arpeggios between hands on two staves.

| Numbers | Group |
| --- | --- |
| 001–020 | First tunes and rounds |
| 021–040 | Familiar songs and lullabies |
| 041–060 | Folk songs, dances and hymns |
| 061–080 | Carols, anthems and international songs |
| 081–100 | International melodies and classical themes |

The order is a broad learning progression. Recognition varies by place and generation, and this selection leans toward English-language songs and European classics. Traditional tunes often have several versions. These settings use accessible keys and simplified rhythms, with familiar concert keys retained for classical themes where practical. Register and tempo are chosen for practice.

Titles indicate openings, themes, verses and refrains. Longer works are represented by short excerpts. Repeated lyrics use a single pass through the tune. Bar counts include pickups and short closing measures. A double barline separates each pickup from the first full bar. Tempos are in quarter notes per minute, including in compound meters. Middle C is C4.

## Chord symbols

The chord symbols above the staff suggest an accompaniment. Hold each chord until the next symbol. Pickups lead into the first chord on the downbeat. A slash indicates a bass note, so **G7/B** means G7 with B in the bass. For unison themes and classical excerpts these are simplified harmonic suggestions.

Use **Chords** beside **Note names** to show or hide the symbols. PepperScore renders the MusicXML harmony markings directly. Playback follows the written notes, including both piano hands where present. Chord symbols are silent and remain in downloads even when hidden.

## Playing the phrases

Each score starts with a suggested dynamic. **mf** means moderately loud. Softer openings include Brahms’ Lullaby (**p**) and Für Elise (**pp**). Follow a widening hairpin with a gradual crescendo and a narrowing one with a gradual diminuendo, arriving at the next written dynamic. A slur groups notes into one connected gesture. Repeated pitches under a phrase slur still have separate attacks.

These markings are editorial suggestions for the arrangements. Dynamics and slurs can look and sound slightly different across MusicXML players.

See [sources and editorial notes](sources.md) for the editions consulted.

## Local PepperScore player

Run `npm ci` once, then `npm run dev` and open the local address printed by Vite. Use the search box or collection menu to narrow the list. Autoplay follows the filtered list from the current melody. Left and right arrow keys change songs, and the space bar plays or stops when focus is on the page. Changing the tempo or note labels restarts the current score. The player serves the PepperScore sound pack locally.

To exercise playback with the development server running, install Chromium with `npx playwright install chromium` and run `node audio.test.mjs http://127.0.0.1:5173` with `CHROMIUM` set to the Chromium executable if Playwright does not find it.

## Hero images

`node hero.mjs heroes` draws a 1600 × 1200 PNG of each song's opening bars with PepperScore. Add positions to redraw a few, such as `node hero.mjs heroes 24 100`. Set `CHROMIUM` if Playwright does not find its browser. The background takes the colour of the home note. The notes stay inside a 16:9 crop. `node hero.mjs heroes cover` draws the series cover.

## Team review site

Run `npm run build` with Node.js 22.23.4 or newer and Python 3.10+ to create the static Astro site in `dist/` and the ready-to-host `melody-book-review.zip`. Use `npm run preview` to try it locally. Serve the extracted files over HTTP or HTTPS, keeping the directory structure. Opening the HTML directly from disk will block module loading in most browsers.

The build includes all 101 scores, the current library order, the score download archive and the local sound pack. Workspace comments and queues stay private. Anyone with access to the hosted files can read and download the scores. Use a team-restricted static host for private reviews.

1. Enter an optional name and type suggestions in **Changes** below playback. Mention the bar and beat. Each edition has its own notes.
2. Drag the handles in the unfiltered library to suggest a sequence. Keyboard users can focus a handle and use the arrow keys, Home or End. **Undo move** reverses the most recent move.
3. Choose **Download JSON** and email the downloaded file as an attachment. Order-only feedback works too. Nothing is submitted automatically. Drafts stay in the current browser on this device. Download before clearing browser data or switching devices.

Each JSON file includes the reviewer, UTC export time and a `changes` array with stable IDs, titles, meters, MusicXML paths and text. When the sequence changes, `reordering` contains the original and suggested arrays of song IDs plus the moves in sequence with one-based positions. Otherwise it is null.

Run `node review.test.mjs` after building to check the static site at desktop and mobile sizes.

### Workspace amendment comments

Use the Comments box below playback to record changes for each score. The local Vite server saves plain text in `.comments/` using the matching MusicXML filename with a `.txt` extension. This folder is ignored by Git. A speech bubble in the library marks a melody with comments. Autoplay stays on the current song when it ends while you are typing.

**All comments** downloads a single text file with the score paths and notes.

Press **Queue edit** under a melody to queue its current comment in `.comments/requests/`. You can queue several songs, then send “Go” in chat to ask for the amendments. Editing a queued note leaves the previous request in place until you press **Queue edit** again. **Undo queue** removes that request and keeps your comment.

A queued request is stored locally and needs a chat message to start work. After implementing and checking an edit, move its matching text file from `.comments/requests/` to `.comments/applied/` to mark that version **Applied**. The comment remains editable.

## Playback expression

Melody Book uses PepperScore’s external clock and local piano samples. Its playback code reads the catalog format with one tempo, one divisions value, written or playback-only dynamic targets, a second piano voice and non-nested section repeats. It interpolates velocity in musical time, connects different pitches under slurs, rearticulates repeated notes, and holds ties through a single attack. Run `node audio.test.mjs` against the local development server to check the score data and scheduled audio.

## Library order and JSON

Drag a handle in the unfiltered library, or focus it and use ↑, ↓, Home or End. The displayed numbers, numeric search, previous and next buttons, and autoplay follow the saved order. A song’s original ID stays fixed for bookmarks, MusicXML filenames and feedback. Both readings of Three Blind Mice travel together.

The workspace server saves the order in `.comments/order.json`. A static build saves it in the browser. The workspace library's **JSON** button exports the current order. On the workspace server `GET /api/catalog.json` returns the shared order. The generated `catalog.json` and ZIP use the original order. Each of the 100 entries has a stable one-based `id`, a one-based `position` and one or more `editions`. The CSV continues to list each score separately.

Open **About & listen** under the song title for references and examples. The offline snapshot in `metadata.json` joins [MusicBrainz works and recordings](https://musicbrainz.org/doc/MusicBrainz_API) to [Wikidata](https://www.wikidata.org/) and English Wikipedia. A work may identify a movement while the encyclopedia article covers the whole composition. Composer records include source links and dates at the available precision. An empty composer list preserves the catalog credit without inventing an author. Traditional melodies can have several settings.

The `examples` array contains MusicBrainz recording IDs and direct service links from those recordings. Results are illustrative, may differ in arrangement or key, and availability varies by region. `searches` contains separately generated service searches only where an example is unavailable. Missing IDs are null. For Bee, Bee, Bumblebee the recording is identified separately from the missing work. MusicBrainz and Wikidata are not queried when you open the reader or regenerate scores.

Run `node order.test.mjs` with the development server running to test sorting, persistence, export and navigation against an isolated order file.

## Licence

- **Code:** [MIT](LICENSE).
- **Song histories** (`docs/background.json` and `docs/background.md`): [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Credit Creative Ranges Foundation and the sources listed with each song. Parts are adapted from Wikipedia.
- **Scores and images** (`musicxml/`, `heroes/` and the matching melody data): 94 of the 101 scores, 93 song images and the series cover are [CC0 1.0](LICENSES/CC0-1.0.txt), free to use without credit. The other 7 scores and their images have no licence yet. [LICENCES.md](LICENCES.md) lists both groups, and [sources.md](sources.md) lists the editions used for reference.
- **Test scores** (`test-scores/`): not licensed yet.
