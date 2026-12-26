# Digital Crate Digger

A web app for keeping up with music: what to hear, which tracks to name, and which unreleased ones to watch for.
It works on a laptop and installs on an Android phone.

- **Listen:** DJ sets, albums, songs, playlists and more. Filter by type, where to listen and genre. Each entry is
  Not started, In progress or Finished ✓, and a set remembers the time you stopped at.
- **To Shazam:** sets with tracks to name. Each time is a button that opens the set at that moment.
- **Unreleased:** tracks to watch for, with one-tap searches on Spotify, Beatport, SoundCloud and YouTube.

## How it fits together

```
app (GitHub Pages, this repo)  <-->  Google Apps Script (inside the sheet)  <-->  "App data" tab of the sheet
                                            |
                                            +--> looks up titles and covers from each link
```

The sheet is the database. This public repo holds code only: no list, no key, no sheet address.
Every request to the script needs a key that is kept in the script and on the owner's devices.

## Where things are

| What | Where |
|---|---|
| Setup steps | [docs/setup.md](docs/setup.md) |
| The app | `index.html`, `app.css`, `app.js` |
| Drawn sleeves for entries without a cover | `art.js` |
| Finding an artist's Spotify page from a name, through [MusicBrainz](https://musicbrainz.org) | `artists.js` |
| Rules for links, times, titles and genres, used by the app and the script | `core.js` |
| Google script | `apps-script/main.gs`, built with `core.js` into `apps-script/Code.gs` |
| One-time conversion of the old three tabs | `scripts/import-sheet.cjs` |

## Working on it

```bash
npm run build   # after changing core.js or apps-script/main.gs
npm test
```

After `Code.gs` changes, paste it into Apps Script again and choose **Deploy > Manage deployments > Edit > New version**,
which keeps the same link. Tests use made-up data only.

Uses [Archivo](https://github.com/Omnibus-Type/Archivo) (Open Font License) and
[qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT).
