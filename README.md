# FileSure Company Search

[Open the live demo](https://filesure-company-finder-rk27.leapingmaple64.chatgpt.site)

Find a company even if you remember only part of its name, know it by an older name or make a spelling mistake. The demo uses 600 fictional Indian company records from the FileSure assignment.

## Try it

| Search | Filters | Expected result |
| --- | --- | --- |
| `Manthn Logistics` | Telangana, Active | Two companies named Manthan Logistics Private Limited, despite the missing “a” |
| `Everline Foods Pvt Ltd` | None | Quillon Agro India Private Limited in West Bengal, with its former name shown |
| `U91543WB1991PTC100411` | None | One company with that exact registration number |
| Leave the search box empty | Tamil Nadu, Active | 35 companies |

The two Telangana companies are a good example of why the results show a Corporate Identification Number (CIN) and an incorporation date. One was registered in 1997 and has a CIN ending in `100685`. The other was registered in 2000 and its CIN ends in `157129`.

Select a company name to see the full record, including paid-up capital. You can copy the CIN or bookmark the company for later. Bookmarks stay in the same browser.

## How the search works

The 600 records have only 424 distinct current names, and 90 records include a former name. The app uses each company’s CIN as its unique key so records with identical names stay separate.

1. When the page opens, JavaScript prepares searchable versions of each name. It handles capitalisation, punctuation, spaces and abbreviations such as `Pvt Ltd`.
2. Each search checks both current and former names. By default, exact matches appear first, followed by partial matches and close spellings. A missing, extra, replaced or swapped letter can still lead to the right record.
3. The app checks CINs separately. It labels a close number as a possible match so the user can verify it.
4. State and status filters apply together. If a filter hides a match, **Clear filters** brings it back without deleting the search text.

## Run locally

Open `index.html` from the full project folder in a browser. The page uses HTML, CSS and plain JavaScript. All 600 records fit comfortably in memory, so searches run offline without a server or API key.

- `search.js` handles matching and ranking.
- `app.js` displays results and manages filters, sorting, pagination and bookmarks.
- `companies.csv` contains the original data. If you edit it, run `python tools/prepare_data.py` with Python 3.10 or later to rebuild `companies.js`.

## Tests

From the project folder, run the following command with Node.js 18 or later.

```sh
node --test tests/search.test.cjs
```

The 14 tests cover all 600 CINs, current and former names, spelling mistakes, duplicate names, filters and empty results.

One early version found `Everline Foods Pvt Ltd` but missed `everlinefoodspvtltd`. The code expected spaces around the abbreviation. The search now recognises both spellings, and a test checks that they return the same company.
