# nuvio-ui

A personal add-on for the official [Nuvio](https://github.com/NuvioMedia/NuvioTV) TV app: Netflix-style home rows whose
cards show the English title with the Arabic title under it, set in Tajawal.

A GitHub Action, run every two hours, builds static files (row lists, details, images) and publishes them to GitHub Pages. Nuvio reads
them as an ordinary add-on, so your Nuvio account, sync and updates keep working.

## Setup

1. Get a free key from themoviedb.org (Settings > API) and create `.env` in this folder:

   ```
   TMDB_API_KEY=your-key
   ```
2. `npm run connect` links your TMDB account (you approve it once in the browser), saves the key and session as GitHub
   secrets and starts a build. From then on, titles you add to your watchlist or rate on themoviedb.org reach the rows
   within about two hours.
3. Optional: export your ratings and watchlist from IMDb as `imdb-data/ratings.csv` and `imdb-data/watchlist.csv`.
   Git ignores that folder and every other `.csv`.
4. `npm install`, then `npm run build`. `npm run serve` serves the result at `http://localhost:7000/manifest.json`.

The IMDb export supplies the original dates, which a TMDB import loses, and any rating the import missed. GitHub gets it as
the `PRIVATE_DATA` secret, the output of `npm run pack-private` (ids, types, ratings and dates only).

**What is public:** the titles in your rows, including your watchlist and followed shows. Your ratings are not published.

## Nuvio settings

Add the published `manifest.json` URL as an add-on, then set:

| Setting | Value | Why |
|---|---|---|
| Home layout | Modern View | Large banner on top, rows below |
| Landscape Poster Mode | On | Uses the wide cards made here |
| Always Backdrop with Logo for Landscape Posters | Off | On ignores these cards |
| Show Poster Labels, Show Addon Name, Show Catalog Type | Off | The title is already on the card |
| Hide Unreleased Content | Off | On can hide Coming Soon to Digital |
| Prefer meta from external addon | Off | On replaces the title art on details pages |
| TMDB Enrichment: Enable on Modern Home | Off | On replaces the title art in the banner |
| TMDB Enrichment: Artwork, Basic Info | Off | On replaces the title art and names on details pages |

Then hide the old Kaptain rows, or both sets appear.

## Rows

On the TV the row names and badges are in Arabic (`src/rows.js`). Descriptions are Arabic where TMDB has one, otherwise English.

| # | Row | Source |
|---|---|---|
| 1 | Continue Watching | Built into Nuvio |
| 2 | Tonight's Pick | One pick a day, then up to 99 alternatives: press right for another |
| 3 | New on Digital | TMDB digital dates in the last 60 days, IMDb 6.5+ |
| 4 | My Watchlist | TMDB watchlist, newest addition first |
| 5 | New Episodes | Followed shows with an episode in the last 60 days |
| 6 | Returning Soon | Followed shows with a dated new season |
| 7 | Short Series | 4 to 8 episodes, IMDb 7.5+ |
| 8, 9, 10, 12 | Hooks, Masterminds, True Stories, Twists | `lists/*.json`, which you edit, then similar films with IMDb 7+ |
| 11 | Hindi Thrillers | Original Hindi audio, highest IMDb rating first, down to 7 |
| 13 | Because You Liked... | TMDB recommendations for your latest films rated 7+ |
| 14 | Under 100 Minutes | IMDb 7+ |
| 15 | Hidden Gems | IMDb 7+, under 50,000 votes |
| 16 | Coming Soon to Digital | Dated digital releases in the next 60 days |
| 17 | Egyptian Comedy | IMDb 7+ |
| 18 | Top of My Watchlist | TMDB watchlist, highest IMDb rating first |

"Followed" means a series you rated 7+ or put on your watchlist, plus anything in `lists/following.json`.

### Limits of an add-on

- **HD:** add-ons can't see stream quality. A film counts as available once it has a digital, disc or TV release, or 180
  days after cinemas.
- **Watched:** titles are hidden once you rate them on TMDB, not from what you play in Nuvio. New Episodes can't tell
  which episodes you have seen; Continue Watching does.
- **Buttons:** an add-on can't add one, hence "press right" for Tonight's Pick.
- **Menus and descriptions** keep Nuvio's own font.
- Hand-picked lists skip the genre rules: if you put a title there, it shows (unless you have rated it). The films added
  after them follow every rule.

## Editing

- `lists/*.json`: `{"title": "Heat", "year": 1995}`, with `"type": "series"` for shows.
- Arabic names come from TMDB, then Wikidata. `lists/arabic-titles.json`: `{"tt0113277": "حرارة"}` adds or corrects one. `npm run build -- --list-missing`
  prints titles without one.
- `lists/hidden.json`: `{"id": "tt0113277", "title": "Heat"}` hides a title from every row.
- `config.json`: row size (`rowSize`, loaded `pageSize` at a time as you scroll), rating limits, date windows.

## Credits

This product uses the TMDB API but is not endorsed or certified by TMDB. Ratings come from
[IMDb's non-commercial datasets](https://developer.imdb.com/non-commercial-datasets/). Tajawal and Poppins are under the
SIL Open Font License (`fonts/OFL-*.txt`).
