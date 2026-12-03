# Plan: the same phrase matches whether it's written in kanji, katakana, hiragana or romaji

Written 2026-12-03, revised the same day: the owner chose a reading dictionary served as static files (no AI call for searches). Status: approved by the owner 2026-12-03 (plan committed first, d497de9); deployed 2026-12-03 (a60a67c, version 524c776e). Checked live:
- `/readings/v1/7c98.json` is served in the browser (粘膜 → ネンマク); a scripted request got 403, which looks like the site's bot protection.
- 「ヴィセ　粘膜フェイクリッププランパー」 → 「1件の商品が見つかりました」, ネンマクフェイク リッププランパー as an answer, with no paid call (its earlier research was also cached).
- 「ヴィセ nenmaku」 → the ネンマクフェイク products (リッププランパー, リキッド, ルージュ II), but only after a paid research (a web search and a page read): the check that decides whether a saved product already names the search (`namesProduct`) didn't use readings.

Fixed in 5c7e730 (version 4dd32a57): `namesProduct` also compares readings (test 260). Checked live after the fix: 「ヴィセ nenmaku」 → 2 ネンマクフェイク products, no paid call; 「and us 2イン1カラーリップアンドグロス」 (not saved before) → one paid research, then and us 「2in1カラーリップ&グロス」 (palcloset.jp) as an answer; 「and us 2in1カラーリップ&グロス」 afterwards → the saved product, no paid call. No errors in the logs or the console. Test 260 (test 215 updated); gates green (260/260). Changed from the plan while implementing:

- **Step 0, the dictionary:** SudachiDict `small_lex.csv` and `core_lex.csv`, version 20261015 (`sudachidict-raw/20261015/` on S3; 13.6 MB and 21.7 MB zipped, 1.63 million rows). Columns used: 0 headword, 3 cost, 6–7 part of speech, 11 katakana reading.
- **Smaller than planned.** Place names and person names (about half the rows) are left out: they almost never appear in a product search. That leaves 365,190 words, 11.9 MB.
- **Split by the second character too.** One file per first kanji would make files up to 147 KB, and parsing them costs CPU. First characters over 24 KB are split by the second character (63 characters; `index.json` lists them). That gives 5,082 files; the largest is 87 KB and parses in about 0.3 ms.
- **The loader** reads `index.json`, then one file per kanji position in the search (it can't know where words begin until it reads them), at most 6 per request. A missing file means no words; a failed read is tried again on the next request. At most 300 files are kept per isolate.
- **Romaji from 5 letters**, not 4: short English words are often valid romaji (「base」→ バセ, 「rose」→ ロセ).
- **Product names aren't read with the dictionary.** Their reading key is the name with romaji turned into katakana, plus the saved `nameReading`. A dictionary reading would change as files are loaded and break the per-product key cache. So 「ねんまく」 finds a product written 粘膜 only once it has a `nameReading`; 「粘膜」 finds a product written ネンマク at once.
- **The credit** is on the terms page (第10条第1項 and a 第11条 credit with the licence link), not the privacy page: the privacy page lists data sent out, and nothing is sent to SudachiDict. `LEGAL_REVISED` is 2026-12-03; the consent version is unchanged.
- **CPU** (2,000 products): a kanji search takes 1.41 ms instead of 1.03 ms; building the product keys, once per isolate, takes 17.4 ms instead of 15.0 ms.
- **After code review** (code-improver):
  - 「nn」 before a vowel keeps the second n (konnichiwa → コンニチワ, kannen → カンネン), and before a consonant it is one ン (konnbanwa → コンバンワ);
  - up to 16 files are read per request (6 left later words of a long search unread, so the same search could match on one request and not the next);
  - a missing `index.json` counts as a failed read and is tried again;
  - the build logs the largest file and warns over 100 KB.
- **Not changed:**
  - romaji long vowels (「tokyo」 → トキョ doesn't match トーキョー): a missed match, not a wrong one;
  - clearing the loaded words after 300 files can briefly affect another request in the same isolate.
From the live check of [first-reply-after-research.md](first-reply-after-research.md) (2026-12-03). The owner asked for a general rule instead of a ヴィセ-only alias.

## What the live check showed

「ヴィセ　粘膜フェイクリッププランパー」 paid for research. The research found ヴィセ 「ネンマクフェイク リッププランパー」 with its full list (maison.kose.co.jp), but the reply showed it only as a close match: 「お探しの商品にぴったり合う製品は見つかりませんでした」. `[search-miss]` listed it as `notNamed`. The search wrote 粘膜 in kanji; the product's name writes ネンマク in katakana.

## What matches today

| Written as | Example | Matches today? |
|---|---|---|
| Hiragana ↔ katakana | ねんまく ↔ ネンマク | **Yes**: `searchKey` turns hiragana into katakana |
| Half-width ↔ full-width | ﾈﾝﾏｸ ↔ ネンマク | **Yes**: NFKC |
| Romaji ↔ kana | nenmaku ↔ ネンマク | **Only in one case**: the consonant-sound rule, which needs a katakana search, a latin-only product name and the product's brand in the search (`soundsLikeName`) |
| Kanji ↔ kana | 粘膜 ↔ ネンマク | **No** |

## Approach

- **Kanji readings come from a dictionary, not the AI.** The dictionary is SudachiDict (Apache License 2.0; Works Applications).
- **It isn't bundled.** The Worker is already 2.0 MB compressed of the free plan's 3 MB. Instead, it's split into small JSON files, one per first kanji, served as the Worker's static assets:
  - free plan limits: 20,000 files per version and 25 MiB per file;
  - requests to static assets are free;
  - the site has 44 assets today.
- **At search time** the Worker loads only the files for the kanji in the query, through the `ASSETS` binding.
- **Brand-made words** that no dictionary has (潤浸保湿) get their reading from the page read that research already runs, for product names. A kanji word that no file can read is left as it is, and matching works as it does today.
- **No new paid call.**

## Step 0. Get the dictionary and measure it

**Check first** (needs the owner's OK to download; confirm the exact file and size before downloading).

- **The source:**
  - SudachiDict's source lexicon (CSV) for the `core` edition: the `small` and `core` lexicon files, which the SudachiDict README says are hosted on AWS S3 (the GitHub releases carry only the built `.dic` files);
  - it has a katakana reading column for each entry;
  - the exact file names, URL and size are read from the official README first and given to the owner before downloading (downloads need the owner's OK with file, source and size).
- **Measure** after filtering (step 1):
  - the number of entries;
  - the number of files;
  - the total size.
- **Licence:**
  - Record the exact licence text and NOTICE.
  - The licence file goes with the generated files.
  - The privacy page's list of external data gets a line crediting SudachiDict.
- **Where the files live:**
  - The source CSV stays outside git (`data/sudachi/`, in `.gitignore`).
  - The generated files go to `public/readings/v1/`, also ignored by git and made by the build.

## Step 1. Build the reading files

**Change** (new `scripts/build-readings.mts`; `package.json` `build:cloudflare` runs it first).

From the CSV, keep entries that:

- contain at least one kanji and are 2–8 characters long. Single kanji are too ambiguous (潤 = ジュン or ウルオ);
- have a reading that is katakana only.

Where a word has several readings, keep the most common one (the entry with the lowest cost).

Write one file per first character:

- `public/readings/v1/<code point in hex>.json`;
- each file maps word → reading, for example `{"粘膜":"ネンマク","粘着":"ネンチャク",…}`.

If the CSV is missing, the build stops with a message that says where to put it.

## Step 2. Read a phrase

**Change** (new `src/lib/search/reading-key.ts`, new `src/lib/server/readings.ts`).

`readingKey(text, dict)` turns a phrase into katakana:

- **hiragana and half-width kana** → katakana, as `searchKey` does now;
- **latin words that are valid romaji** → katakana:
  - Hepburn and the common variants (shi/si, tsu/tu, chi/ti, fu/hu, ji/zi);
  - long vowels;
  - a doubled consonant for ッ;
  - n or nn for ン.
  - English words with no valid romaji split (「serum」「base」) stay as they are;
- **kanji runs** → longest match against the loaded words, from the left:
  - 粘膜フェイク → ネンマク + フェイク;
  - a kanji that starts no known word stays as it is.

`loadReadings(text)` fetches the files for the kanji in the text through `ASSETS`:

- at most 4 files per request;
- kept in memory for the isolate's life;
- a missing or failed file means no readings from it.

In tests, a small in-memory dictionary stands in for the files.

## Step 3. Match by reading as well

**Change** (`product-match.ts` `prepareQuery` and `productKeys`; `searched-name.ts`).

- A word matches when it's in the product's search key (as now) **or** its reading key is in the product's reading key.
- The product's reading key comes from:
  - its `nameReading` (step 4) when it has one;
  - otherwise its name read with the dictionary.
- Product reading keys are cached per product, like `productKeyCache`.
- Before matching, the live search and the typeahead load the readings for the kanji in the query and in the candidate products' names. Only kanji that appear are loaded.
- The research's name check (`namesSearchedProduct`) uses the same keys. So a researched product isn't dropped as `notNamed` because of the script.

## Step 4. Readings of product names from the page read

**Change** (`page-reader.ts` prompt and schema, `toProduct` in `web-research.ts`, `types/index.ts`, `isValidProduct`, the KV save).

- The page read (Gemini; it already runs for every researched product) returns one more field: `nameReading`, the name in katakana.
- This covers brand-made words the dictionary lacks (「潤浸保湿」 → ジュンシンホシツ).
- It's saved as `Product.nameReading`: katakana, spaces and latin only, at most 100 characters; anything else is dropped.
- No extra call.
- Older products get it when the daily refresh reads them again. Until then the dictionary reads their names.

## Not changing

- **Brand names.** They already have their spellings in `brands-jp.ts` (ヴィセ, Visée).
- **Ingredient names.** They have their own alias lists and the near-name rule.
- **The consonant-sound rule** for English names (「Ultra Fit Base」 is English, not romaji).
- **Meaning.** Only the writing is compared: 粘膜 = ネンマク = ねんまく = nenmaku. 粘膜 isn't matched with 「リップ」 or any synonym.
- **No AI call for search readings.** A brand-made kanji word typed in a search, that no product reading covers, still doesn't match by reading.

## Cost

- **Static asset requests:** free. A search with kanji loads 1–4 small files.
- **CPU:** reading keys add work per product. The products' keys are cached per isolate. Measure before deploying, as in [ingredient-match-cpu.md](ingredient-match-cpu.md).
- **Step 4:** a few more output tokens per page read; no new call.

## Tests

Use the next free test number. A fixture dictionary stands in for the files.

- **Step 1:**
  - the build script, given a small fixture CSV, writes the expected files;
  - it skips single kanji and non-katakana readings;
  - it keeps the lowest-cost reading.
- **Step 2:**
  - 「粘膜フェイク」 → ネンマクフェイク; 「ねんまく」「ﾈﾝﾏｸ」「nenmaku」「NENMAKU」 → ネンマク;
  - 「shiseido」 → シセイド; 「tsubaki」 → ツバキ; 「serum」 stays latin;
  - an unknown kanji stays as it is;
  - a failed file load leaves the text as it is.
- **Step 3:**
  - 「ヴィセ　粘膜フェイクリッププランパー」 matches ヴィセ 「ネンマクフェイク リッププランパー」 as an answer;
  - 「nenmaku」 vs ネンマツ doesn't match;
  - a researched product written in katakana isn't dropped by `namesSearchedProduct` for a kanji search.
- **Step 4:**
  - a page-read fixture with `nameReading` saves it;
  - a reading with kanji, or one over 100 characters, is dropped;
  - 「じゅんしんほしつ」 matches a product whose `nameReading` is ジュンシンホシツ.
- **Regression:** `tests/search-cases.ts` and the name-search tests.
- **Checks:**
  - a mutation check per step;
  - the full gates;
  - the CPU measurement.
- **Live check:**
  - 「ヴィセ　粘膜フェイクリッププランパー」 → the product as an answer, no web research;
  - 「visee nenmaku fake」 → the same;
  - `/readings/v1/7c98.json` (粘) is served;
  - no `[usage]` line for readings.

## Not checked

- **The filtered size and file count.** Step 0 measures them; if they exceed the limits, keep only entries from the `small` edition, or only nouns.
- **Wrong readings for words with several readings** (生 is ナマ, セイ, ショウ…). Single kanji are left out; for longer words the most common reading is kept. A wrong reading only makes a match missed, because the other words of the search must match too.
- **Whether OpenNext serves `public/readings/` as assets unchanged.** Check after the first build.

## Sources

- [SudachiDict-core (licence, editions)](https://pypi.org/project/SudachiDict-core/)
- [Sudachi README](https://github.com/WorksApplications/Sudachi/blob/develop/README.md)
- [Cloudflare: static asset limits](https://developers.cloudflare.com/changelog/2025-09-02-increased-static-asset-limits/)
- [Cloudflare: static assets billing and limitations](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations)
