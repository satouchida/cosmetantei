# コスメ探偵 (CosmeTantei)

A web app that finds which cosmetic ingredients may be behind a skin reaction. You list the
products that irritated your skin and the ones you use without problems. The app compares their
full ingredient lists, points out the likely causes, and suggests products without them.

- Production: https://cosmetantei.app (the URL is set in `src/lib/site.ts`).
- There is no login. Paid calls are protected by a Turnstile check and spend limits (see
  [Security and abuse limits](#security-and-abuse-limits)).
- It is not a medical diagnosis tool and gives no personal medical advice. Questions about your
  own skin, symptoms or treatment get a fixed reply that suggests seeing a dermatologist.
- The app UI is in Japanese. The code comments are mostly Japanese; the docs are in English.

## How it works

- **Next.js 16** (App Router), built with
  [`@opennextjs/cloudflare`](https://opennext.js.org/cloudflare) and run as a **Cloudflare
  Worker**. `worker.ts` (the `main` in `wrangler.toml`) re-exports the OpenNext worker and adds
  the app's Durable Object.
- **Ingredient data:** [Open Beauty Facts](https://world.openbeautyfacts.org/) first, then web
  research: Cloudflare Web Search (the `AI` binding's `websearch`, with the `exa` and `linkup`
  providers) finds brand or shop pages and Gemini reads them (URL context). A product keeps its
  ingredients only if they come from a page that loaded, and the page is kept as its source. You
  can also paste an ingredient label or photograph it (Gemini transcribes, you check it).
- **Ingredient analysis** (`src/lib/analyzer/`): rule-based and runs without a model. It
  classifies ingredients against `src/lib/data/ingredients-db.ts` and compares the irritating and
  safe products.
- **Chat replies** (`src/lib/services/chat-replies.ts`): templates for search and analysis
  results. Short Gemini replies, with no tools, only explain the likely cause and answer
  ingredient questions with general facts.
- **Chat gate** (`src/lib/services/chat-gate.ts`): Cloudflare's **Clef** model (Workers AI) stops
  free conversation, prompt injection and personal medical questions before any Gemini call.
- **Gemini** runs through **Cloudflare AI Gateway**. The Gemini API key is stored in the
  gateway's Provider Keys, so the app only holds a gateway token, `CF_AIG_TOKEN`.
- **Shop prices and brand lineups:** Rakuten Ichiba and Yahoo! Shopping item search APIs when
  their keys are set, otherwise the shops' product pages.
- **Ingredients from the shops first** (`src/lib/services/shop-ingredients.ts`): before paid web
  research, Yahoo! JAN codes are matched to saved products and Rakuten captions are read (cut
  out and cleaned by fixed rules, with no AI call). Rakuten lists are used for that reply only, under Rakuten's
  terms. [Plan](docs/plans/shop-ingredients.md).
- **Turnstile** checks the browser once and starts a signed session (`src/lib/server/session.ts`).
- **Daily seeding** (`src/lib/services/seeding.ts`): a Cron Trigger at 18:00 UTC (03:00 JST) saves the
  products in `src/lib/data/seed-products.ts` to the verified-products index, so common first
  searches cost nothing.
  - `worker.ts`'s `scheduled` calls `POST /api/internal/seed` once per product through the `SELF`
    service binding. Each product gets its own invocation, so it fits the Free plan's CPU limit.
  - The route answers 404 unless `x-seed-secret` matches `SEED_SECRET`.
  - For each product it stops at the first hit: already saved → Open Beauty Facts by name →
    Rakuten and Yahoo! JAN codes → Open Beauty Facts by barcode → the ingredient list in a
    Yahoo! item description (saved as `shop_yahoo`) → paid web research.
  - A newly saved product is linked to up to 3 Yahoo! JAN codes (other sizes), so a barcode scan
    finds it for free.
  - `shop_yahoo` products are seller text: the card says 「販売ページの成分表示」 with the Yahoo!
    credit, and they are suggested as alternatives only where shop listings are allowed. Storing
    them was the owner's decision (2026-10-26); the Yahoo! Shopping API terms on storing results
    weren't verified.
  - Paid research runs at most 3 times a UTC day; a product it can't find isn't researched again
    for 14 days.
  - Rakuten descriptions are only read for a JAN code, never stored.
  - The job does nothing until `SEED_SECRET` is set.
- **Routine image** (`src/lib/routine-share.ts`, `src/lib/client/routine-image.ts`): マイルーティン
  can be saved or shared as one PNG, entirely in the browser.
  - The PNG holds the lists (with ingredients) in its file data.
  - A QR code holds a `https://cosmetantei.app/#r=...` link with product ids and names. It still
    works after a social network strips the file data, and the `#` part never reaches the server.
  - Labels the user typed or photographed are never exported.
  - Design: [plan](docs/plans/routine-image.md).
- **Cloudflare bindings** (`wrangler.toml`):

  | Binding | Kind | Purpose |
  | --- | --- | --- |
  | `ASSETS` | Static Assets | `.open-next/assets` |
  | `APP_CACHE` | KV | Caching (Gemini replies, brand verdicts, barcode matches, search results, verified products) |
  | `AI` | Workers AI | Clef and Web Search |
  | `AI_RATE_LIMITER`, `SEARCH_RATE_LIMITER`, `PRICE_RATE_LIMITER`, `SESSION_RATE_LIMITER`, `SHOP_RATE_LIMITER` | Rate limiting | Per-IP limits (20, 60, 10, 10 and 6 a minute) |
  | `SPEND_CAP` | Durable Object `SpendCapObject` | Counts paid calls across all users |
  | `USAGE` | Analytics Engine, dataset `cosmetantei_usage` | Usage records (counts, tokens, time; no text) |

Without these bindings (`next dev`, tests) the code falls back to in-memory versions
(`src/lib/server/cache.ts`, `src/lib/server/rate-limit.ts`).

## Configuration

### `[vars]` in `wrangler.toml`

These are public settings, committed to the repo. For local runs, `.dev.vars` can override them.

| Name | Purpose |
| --- | --- |
| `GEMINI_MODEL` | Gemini model name |
| `NEXT_PUBLIC_AMAZON_AFFILIATE_TAG` | Amazon Associates tag |
| `CLOUDFLARE_ACCOUNT_ID` | Account for the AI Gateway |
| `AI_GATEWAY_ID` | AI Gateway name (`cosmetantei-prod`; local runs use `cosmetantei-dev`) |
| `CHAT_GATE_MODE` | Clef chat gate: `enforce`, `shadow` or `off` |
| `SEARCH_FILTER_MODE` | Clef search-result filter: `off`, `shadow` or `enforce` (default `off`) |
| `TRUSTED_SITES_MODE` | Share web results only from trusted sites (`src/lib/data/site-groups.ts`, checked in `site-registry.json`; see [Trusted sites registry](#trusted-sites-registry)): `enforce` (default and production: untrusted pages stay with the requester and are read in their own batch), `shadow` (log hosts only) or `off`. Unset, empty or unknown values mean `enforce`; set `shadow` or `off` only for local checks or an emergency rollback |
| `INGREDIENT_AUDIT_PER_DAY` | Ingredient names of saved products that Gemini checks each day (`0` = off, at most 100; see [Ingredient review](#ingredient-review)) |
| `INGREDIENT_LOOKUP_CHECKS_PER_DAY` | Ingredient names a day that Gemini may check when someone looks up a product (`0` = off, at most 500; see [Check on a lookup](#check-on-a-lookup)) |
| `SPEND_BUDGET_USD` | Global budget in USD as `day/month` (UTC), for Gemini, Workers AI and web search together |
| `SPEND_PER_CLIENT_USD` | Daily budget per IP (IPv6 per /48) and per session |
| `SPEND_PER_NEW_SESSION_USD`, `SPEND_NEW_SESSION_MINUTES` | Smaller daily budget for a Turnstile session until it is this many minutes old |
| `SPEND_PER_NETWORK_USD` | Daily budget per IPv4 /24 |
| `SPEND_PER_HOSTING_NETWORK_USD` | Daily budget per cloud or hosting network |
| `SPEND_TIGHTEN_AFTER_SHARE` | Share of the day budget after which the per-client limits tighten |
| `SPEND_TIGHTENED_PERCENT` | The percentage the per-client limits drop to after that |
| `SPEND_PER_MINUTE_WEB_SEARCH`, `SPEND_PER_MINUTE_GEMINI`, `SPEND_PER_MINUTE_WORKERS_AI` | Calls per minute, site-wide |
| `SPEND_PER_MINUTE_RAKUTEN_API`, `SPEND_PER_MINUTE_YAHOO_API` | Shop API calls per minute, site-wide |
| `SPEND_BACKGROUND_SHARE` | Share of the per-minute limits that non-urgent work (ingredient ratings, label translation) may use |
| `SPEND_PER_REQUEST_USD` | Estimated paid calls one request may reserve |
| `TURNSTILE_SITE_KEY` | Public site key of the Turnstile widget. Empty turns the session check off (per-IP budgets only) |
| `RAKUTEN_API_ORIGIN` | `Origin` sent to Rakuten; it must be the site registered in the Rakuten app, or Rakuten returns 403 |
| `RAKUTEN_AFFILIATE_ID` | Rakuten affiliate ID |
| `YAHOO_AFFILIATE_LINK_TEMPLATE` | ValueCommerce MyLink template (`{url}` is the product page) |

Optional settings read by the code but not set in `wrangler.toml`: `GEMINI_THINKING_LEVEL`,
`CLEF_MODEL_GATE`, `CLEF_MODEL_FILTER`, `CLEF_MODEL_BRAND`, `SPEND_PER_MINUTE_OPEN_BEAUTY_FACTS`,
`SPEND_CAP_ALLOW_MEMORY` and `AI_GATEWAY_LOG_PAYLOAD`. @cosme SHOPPING links go through LinkShare;
its public IDs live in `src/lib/services/cosme-affiliate.ts`.
`.dev.vars.example` and `.env.local.example` list the ones meant for local use.

### Secrets

Secrets are stored with `pnpm exec wrangler secret put <NAME>`:

| Name | Purpose |
| --- | --- |
| `CF_AIG_TOKEN` | AI Gateway authentication token (Gemini and Clef) |
| `TURNSTILE_SECRET_KEY` | Secret key of the Turnstile widget |
| `SESSION_SECRET` | Signs the session cookie. At least 32 characters |
| `SEED_SECRET` | Lets the daily seeding job call `/api/internal/seed`. At least 32 characters; without it the job does nothing |
| `RAKUTEN_APPLICATION_ID` | Rakuten Web Service application ID |
| `RAKUTEN_ACCESS_KEY` | Rakuten Web Service access key |
| `YAHOO_CLIENT_ID` | Yahoo! Developer Network client ID |

If `TURNSTILE_SITE_KEY` is set but `TURNSTILE_SECRET_KEY` or `SESSION_SECRET` is missing, the
paid routes return 503. Set both secrets before deploying the site key. Without the Rakuten or
Yahoo! keys, prices come from the shops' product pages.

**Never put secrets in `[vars]` or in an `.env*` file.** `opennextjs-cloudflare build` embeds
every `.env*` file, for all modes, into the Worker. For local runs, secrets go in `.dev.vars`
(copy `.dev.vars.example`; the file is git-ignored). Workers AI calls (Clef) always go to
Cloudflare, even in local development, so they are billed.

## Local setup

Requirements: Node.js 22.9 or later, and pnpm (`corepack enable`; `packageManager` in
`package.json` pins `pnpm@12.10.1`).

```sh
pnpm install
cp .dev.vars.example .dev.vars        # then fill in the values
cp .env.local.example .env.local      # optional, non-secret settings only
pnpm dev
```

`pnpm dev` runs `scripts/dev.mjs`. It loads `.dev.vars` into the environment, then starts
`next dev` on http://localhost:3001. Without `CF_AIG_TOKEN` the AI features can't call Gemini.

To build the Worker (`pnpm build:cloudflare`), fetch the reading dictionary once:

```sh
pnpm fetch:sudachi                    # SudachiDict CSVs into data/sudachi/csv/ (about 35 MB download)
pnpm build:cloudflare                 # runs build:readings, then the OpenNext build
```

The reading dictionary turns kanji words into katakana so searches match in any script. It is
built from SudachiDict (Apache License 2.0), pinned with SHA-256 digests in
`scripts/sudachi-pins.mts`. The CSVs (`data/sudachi/`) and the generated files
(`public/readings/v1/*.json`) stay out of Git. The licence texts
(`public/readings/v1/SudachiDict-LEGAL.txt` and `SudachiDict-LICENSE-2.0.txt`) are committed, so
the link in Terms Art. 11(5) works in `pnpm dev` and `pnpm build` too. `pnpm dev`, `pnpm build`,
`pnpm test` and `pnpm gate` don't need the dictionary; without it, searches just skip kanji readings.

| Command | What it does |
| --- | --- |
| `pnpm dev` | Next dev server on http://localhost:3001; loads `.dev.vars` |
| `pnpm test` | Test suite, offline: `fetch` and Cloudflare bindings are stubbed (`tsx --conditions=react-server --test "tests/suite/*.test.ts"`). The files run side by side, each in its own process. To run one: `node_modules/.bin/tsx --conditions=react-server --test tests/suite/from-166.test.ts` |
| `pnpm gate` | Quality gate: one pass/fail verdict for the app (see [Quality gate](#quality-gate)) |
| `pnpm gate:update` | Rewrite the gate's saved outputs (`tests/gate/golden.jsonl`) after an intended change, then run the gate |
| `pnpm review:ingredients` | Asks Gemini (paid) to check ingredient ratings and texts (see [Ingredient review](#ingredient-review)) |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm lint` | ESLint |
| `pnpm check:responsive` | Layout check at 7 screen sizes, with `pnpm dev` running (see [Responsive check](#responsive-check)) |
| `pnpm build` | Next production build |
| `pnpm fetch:sudachi` | Download the pinned SudachiDict files into `data/sudachi/csv/` and check their SHA-256; files already there and verified are not downloaded again |
| `pnpm build:readings` | Build the reading dictionary (`public/readings/v1/*.json`) from `data/sudachi/csv/`; fails with a hint to run `pnpm fetch:sudachi` if it is missing |
| `pnpm build:cloudflare` | `build:readings`, then build the Worker into `.open-next/` |
| `pnpm preview` | Build output run locally in `workerd` |
| `pnpm deploy` | Deploy the existing `.open-next/` build to Cloudflare (`opennextjs-cloudflare deploy`). It doesn't build: run `pnpm build:cloudflare` first, or the previous build goes live |

### Quality gate

`pnpm gate` (`tests/gate/gate.ts`) runs six checks, offline and without secrets, and writes
`gate-report.json` (gitignored; logs in `gate-report/`). Each check reports one number, and it
passes only at 0:

| Check | Number |
| --- | --- |
| `integrity` | Ways the gate was weakened since `origin/main`: fewer tests, an invariant removed, fewer cases, a lower exercised share, a new seed, a saved case removed, tests in a file that isn't run, a test file that doesn't import `./helpers`. In CI, having no `origin/main` to compare with also counts |
| `typecheck` | `tsc` errors |
| `lint` | ESLint errors (warnings are not counted) |
| `tests` | Tests in `tests/suite/*.test.ts` that didn't pass (failed, cancelled, skipped or todo), plus 1 if fewer tests ran than `test(` lines at `origin/main` or a file ran no tests. Put new tests in the last file, or in a new `*.test.ts` directly in `tests/suite/` that imports `./helpers` (it blocks the network) |
| `invariants` | Broken rules in `tests/gate/invariants.ts`, each tried on hundreds of seeded inputs (comparison, alternatives, single-product analysis, label parsing, the routine file and link, search keys). A rule that its inputs rarely exercise also counts as broken |
| `golden` | Cases in `tests/gate/golden-cases.ts` whose output differs from `tests/gate/golden.jsonl`, or differs between two runs (analyses, comparisons, labels, search, sharing, every ingredient-database name, chat API requests) |

Exit codes:

- **0** pass.
- **1** fail.
- **2** the gate couldn't run (including a command that ran over 10 minutes).
- **3** pass, but files that decide how strict the gate is changed since `origin/main`. They are
  `tests/gate/`, `tests/search-cases.ts`, `tsconfig.json`, `eslint.config.mjs`, `package.json`,
  `ci.yml` and `src/lib/data/ingredient-decisions.json`; fewer `assert` calls in `tests/suite/` also count. A person should review that
  diff: CI fails until the PR has the `gate-reviewed` label.
- **4** what ran passed, but not the whole gate: `-- --only=invariants,golden` runs some checks,
  `-- --base=<ref>` compares with another commit, and outside CI there may be no `origin/main`.

- **Seeds, case counts and the rule list** are in `tests/gate/manifest.json`. Time is fixed at
  2026-12-01 UTC and `Math.random` is seeded, so the same commit always gives the same result.
- **When a behaviour change is intended,** run `pnpm gate:update`, read the `golden.jsonl` diff
  (each line keeps a shortened `view` of the output) and commit it with the change.
  `node_modules/.bin/tsx --conditions=react-server tests/gate/golden.ts --dump=<dir>` writes
  every full output to compare.
- **A broken rule** is listed in `gate-report/invariants.json` with its first 5 failing inputs.

### Ingredient review

Gemini checks the ratings and texts the site gives to ingredients and lists what it disagrees with. **It never changes
a rating.** A person decides, because Gemini can be wrong too. It is told the ingredient name and the text, not the
rating, and the code does the comparing (`src/lib/services/ingredient-audit.ts`). It lists four things: a text about
another ingredient, a risk the site hides, a warning that is two steps too strong, and one substance with two ratings.

It works at the two moments a mistake can enter. Both are **off** until switched on, because the calls are paid:

| | Pull request | Live site |
| --- | --- | --- |
| Checks | Names in the review list whose rating or text the pull request changes | Ingredients of saved products that have no exact entry in the database: matched by part of the name, rated by a naming rule, rated by AI, or unrated |
| Runs | `ingredient-review.yml`, on each push that touches the rules or data | Daily at 03:30 JST, with the refresh job. Each name once, again only when its label changes |
| Result | The job is red and its summary lists the disagreements | `/owner`, for the owner's browser only |
| Switch | Repository variable `INGREDIENT_REVIEW` = `on` and repository secret `CF_AIG_TOKEN` | `INGREDIENT_AUDIT_PER_DAY` in `wrangler.toml` (names a day, at most 100), then a deploy |
| Spend limit | $1.50 a run | That number of names, and the site's own budget |

```sh
pnpm review:ingredients known --dry-run   # count the calls and estimate the cost; calls nothing
pnpm review:ingredients known             # PAID: how well it finds the 44 mistakes of 2026-12-28
pnpm review:ingredients changed           # PAID: names that differ from origin/main
pnpm review:ingredients all --max-usd=10  # PAID: the whole review list
```

These read `CF_AIG_TOKEN` from `.dev.vars` and write `.ingredient-review/report.md`. Exit code 1 means there are
disagreements to review, 2 means some names were not checked.

- **Trial of 2026-12-28:** it found 43 of the 44 known mistakes and flagged 2 of 70 labels recorded as correct, for $0.085.
- **When Gemini is right,** fix the rule or entry. **When the site is right,** add the finding to
  `src/lib/data/ingredient-decisions.json` (`name`, `kind`, `label`, `reason`, `on`; the first three are in the
  report). It stays hidden until that label changes. A change to that file needs the `gate-reviewed` label.

#### Check on a lookup

When someone looks up a product, Gemini already rates the ingredients that neither the database nor the naming rules
know. An ingredient rated from part of its name never reached Gemini, so a wrong guess stayed
(ピロ亜硫酸Na explained as a cleanser). With `INGREDIENT_LOOKUP_CHECKS_PER_DAY` above `0` and a deploy, Gemini checks those
guessed ingredients too (`src/lib/services/ingredient-lookup-check.ts`). It is **off** as committed.

- **After the reply:** the visitor waits for nothing and sees the same ratings. Disagreements go to `/owner`.
- **Each name once,** and again only when its rating or text changes. At most 30 names for one product at a time.
- **Not checked:** typed or photographed labels, which the privacy policy says are not stored, and comparisons.
- **Cost:** an estimate from the trial, not measured: about $0.02 the first time a product with 30 guessed
  ingredients is looked up, and nothing after that. The site pays, not the visitor's daily allowance. The day limit
  can be passed slightly when lookups overlap; `SPEND_BUDGET_USD` is the strict limit.
- **Names** come from the ingredient data and `tests/evals/ingredient-names.txt`. Add a name there when a wrong label turns up.
- **What it can't catch:** names nobody listed or saved, labels that visitors type or photograph (they aren't stored),
  mistakes Gemini shares, and one-step differences between mild ratings, which are left out on purpose.
  Ratings made by Gemini itself are checked by the same Gemini, so that check is weaker.

### Responsive check

`/dev/gallery` (only under `pnpm dev`; 404 in any other environment) shows every screen with
sample data from `src/lib/dev/gallery-fixtures.ts`, without calling any API. With `pnpm dev`
running, `pnpm check:responsive` opens each gallery screen plus `/`, `/terms`, `/privacy`,
`/about`, `/ingredients` and two ingredient pages
at 320, 360, iPhone (WebKit), phone landscape, tablet, desktop and 200% text. It reports
sideways scrolling, content that spills out or is cut off, overlapping text, and tap targets
under 44px. Screenshots and `report.json` go to `responsive-report/`, which is gitignored.
Exit codes: 0 means no problems, 1 means layout problems, 2 means the check couldn't run.
Filter with `-- --only=<screen>` or `-- --size=<size>`. `-- --self-test` checks the checker
itself against a page with planted defects; run it after changing the detection rules.

- **A new screen or card** goes into `src/app/dev/gallery/Gallery.tsx` with fixtures that
  include long names. Test 114 fails when a component under `src/components` is missing.
- **Run it before deploying**, and after any layout change.
- **Long words:** `body` sets `overflow-wrap: anywhere`, so long English names and URLs wrap
  everywhere. Don't add `whitespace-nowrap` to text that can be long.
- **Japanese button labels** break at `<wbr />` points (`肌荒れ<wbr />した`), not mid-word.
- **The three routine buttons** stack when their card is narrower than 16rem. This is a
  container query, so the parent element needs `@container`.

The plan and history are in [docs/plans/responsive-design.md](docs/plans/responsive-design.md).

### Trusted sites registry

Only brands' official sites and vetted retailers feed the shared caches and the alternatives.
The plan is [docs/plans/site-trust-from-scratch.md](docs/plans/site-trust-from-scratch.md).

- **The lists** are in `src/lib/data/site-groups.ts`:
  - `SITE_GROUPS` holds each company group's official domains and brands. An official page is
    trusted only for its own group's listed brands.
  - `SITE_RETAILERS` holds shops whose product pages show 全成分. Only `vetted: true` shops are
    trusted.
  - Marketplaces and C2C flea markets and auctions (メルカリ, ラクマ, PayPayフリマ,
    Yahoo!オークション, ジモティー) are in `NEVER_TRUSTED_DOMAINS`. Their pages are never read.
- **Monthly check** (run it also after adding a domain). It reads JPRS WHOIS, gBizINFO and
  each site's top page, and calls no AI or search API:

  ```bash
  GBIZINFO_API_TOKEN="$(op read 'op://VAULT/ITEM/FIELD')" npx tsx --conditions=react-server scripts/build-site-registry.mts
  ```

  - It writes `src/lib/data/site-registry.json`. Review it with `git diff` before committing.
  - A domain marked `failed` is not trusted until someone re-checks it and fixes the entry.
    A domain fails when its WHOIS organization or 法人番号 changes, when it has no
    registration, or when it redirects to an unlisted domain.
  - Pass the token only on the command line as shown. Never put it in a `.env` file, because
    the Cloudflare build embeds `.env` files into the Worker. `--dry-run` prints the results
    without writing.
  - The `op://` reference above is a placeholder. Use the token item's own reference: in
    1Password, open the item, then choose Copy Secret Reference on the key field.
  - gBizINFO's API terms (API・データダウンロード利用規約) limit use to the purpose declared in the
    API application. They also forbid heavy or rapid access and the use of more than one token.
    The script pauses 1.5 s between requests and makes up to two per `.jp` domain: a name search,
    then a read by 法人番号, because search results carry no website or closure date.
  - Credit gBizINFO wherever its data is shown, in the format its 利用規約 asks for:
    出典：「Gビズインフォ」（経済産業省）（https://info.gbiz.go.jp/）. The registry stores only 法人番号,
    which are public numbers.
- **Retailer agreement:** the Worker logs one `[source-agreement]` line each time a shop's
  ingredient list is compared with a trusted copy. The line has only the host, whether the lists
  agreed, and what they were compared with. Run
  `npx tsx --conditions=react-server scripts/retailer-agreement.mts <workers-logs export>…` to
  get each shop's agreement rate.
  - A shop that meets the bar (50 comparisons, 95%) can be added to `SITE_RETAILERS`.
  - The counts are comparisons, not distinct products: the log holds no product, so the same
    product searched twice counts twice. Open a few of the shop's product pages before vetting it.
  - A domain the registry marks `failed` stays failed on later runs until someone fixes its entry.
    If WHOIS gives no readable answer, the run keeps the previous entry.
  - The owner decides whether it becomes `vetted: true`.

### Version pins

`next` is pinned to **16.3.8**. With Next 16.4, the Worker returns 500 on every page because
OpenNext doesn't inline the new `preview-props.json` manifest
([opennextjs-cloudflare#1355](https://github.com/opennextjs/opennextjs-cloudflare/issues/1355)).
Upgrade once that issue is fixed, then check that `pnpm preview` serves pages.

`eslint-config-next` stays on 16.4, because 16.3.8 doesn't work with ESLint 10. It doesn't
depend on the Next runtime.

## Security and abuse limits

There is no login, so the app limits what one visitor can spend. Details are in
`docs/walkthroughs/2026-10-14-cost-tracking.md` (in the private docs repo, see [Docs](#docs))
and `docs/plans/ai-call-limits.md`.

- **Same-origin only** (`src/lib/server/api-route.ts`): API routes refuse cross-site calls
  (`Sec-Fetch-Site`, `Origin`) and POSTs that aren't `application/json`. Each route caps its body
  size.
- **Turnstile session** (`src/lib/server/session.ts`): paid routes need a signed `__Host-session`
  cookie that lasts 24 hours. The browser gets it by passing Turnstile once (`POST /api/session`).
  Rule-based features work for people who refuse cookies: `GET /api/products/search`,
  `POST /api/analyze` without `aiEvaluate`, and the chat's typed-label and single-product
  buttons. The chat's differential needs a session for its AI explanation, unless the browser
  sends `ruleBased: true` (it does when cookies are disabled, or when the check fails); then the
  explanation is the cached text or the rule-based summary. These routes opt out with
  `apiRoute(..., { requireSession: false })` and call `requirePaidSession` before any paid work
  (chat does it for everything else). Until they do, the spend cap refuses paid and shop calls,
  so a missed check fails closed.
- **Per-IP rate limits:** the five rate-limiter bindings above.
- **Global spend cap** (`SpendCapObject`): one Durable Object counts every paid call. It enforces
  daily and monthly USD budgets and per-minute counts. A call over a limit is skipped and logged
  as `capped`.
- **Per-client daily budgets:** per IP, per IPv4 /24, per cloud network and per session. After
  half of the day's budget is spent, they drop to a smaller percentage.
- **Per-request cap:** one request reserves at most $0.60 of paid calls (`SPEND_PER_REQUEST_USD`)
  and starts no new paid call after 60 seconds. That fits one web research with each page re-read
  alone, including at the 2027-01-12 Gemini price (about $0.47).
- **Telling the user:** when a paid call the user is waiting for is refused by a limit, the
  route adds `X-Spend-Limit: month | day | client | minute | unavailable`
  (`src/lib/server/api-route.ts`). `apiFetch` reads it and the chat shows one calm notice above the
  input until the limit resets (`src/lib/spend-limit.ts`, `src/lib/client/spend-limit-store.ts`).
  Background work, free shop APIs and the per-request cap don't trigger it.
- **Shop and Open Beauty Facts quotas:** brand lineups and the automatic search on cards without
  alternatives are limited per IP and per session. The automatic search also stops at
  `SPEND_BACKGROUND_SHARE` of the per-minute shop quota, and makes no AI or paid call.
  Rakuten and Yahoo! API calls and Open Beauty Facts searches are counted site-wide per minute.
- **Prompt hardening and output checks:** system instructions treat page and user text as
  untrusted data, and outputs are checked before they are shown.
- **No user text in logs:** usage records hold counts, hashes, status codes, tokens and time.
  Workers invocation logs are off (`[observability.logs]` in `wrangler.toml`), because they would
  keep request URLs, including the typeahead's `?q=`.
- **Headers:** security headers come from `next.config.mjs` and `public/_headers`.

## Deployment

Deploys are manual. Set the secrets first (see above), then:

```sh
pnpm run fetch:sudachi        # once per clone, and after the pinned version in scripts/sudachi-pins.mts changes
pnpm run build:cloudflare
pnpm run deploy
```

- **Reading dictionary:** `build:cloudflare` stops if `data/sudachi/csv/` is missing; run
  `pnpm fetch:sudachi`. To move to a new SudachiDict version, update the URLs and SHA-256 digests
  in `scripts/sudachi-pins.mts`, replace the two committed licence texts in `public/readings/v1/`
  with the new version's `LEGAL` and `LICENSE-2.0.txt` (the build checks they match), and run
  `pnpm fetch:sudachi` again. CI caches `data/sudachi/csv/` by the hash of that file.

- **Custom domain:** the `routes` entry for `cosmetantei.app` in `wrangler.toml` is **commented
  out**. Enable it once the domain's zone is in the Cloudflare account; deploying with it enabled
  before then fails. Then add `cosmetantei.app` to the Turnstile widget's hostnames. The widget
  also needs the `workers.dev` hostname if that address is used.
- **Gemini key:** the Gemini API key used through AI Gateway must belong to a Google project with
  billing turned on (paid tier). The privacy policy says the data sent to Gemini isn't used for
  training, which is true only on the paid tier. Check this whenever the key is replaced.
- **Terms changes:** each legal page shows its own revision date (`最終改定日`) from
  `src/lib/site.ts`: `TERMS_REVISED` on `/terms` and `PRIVACY_REVISED` on `/privacy`.
  `LEGAL_ENACTED` (the `制定日`) never changes. Update `TERMS_REVISED` whenever `/terms` changes,
  and also bump `LEGAL_VERSION` so every user sees the consent dialog again (Terms Art. 12(2)).
  Update `PRIVACY_REVISED` whenever `/privacy` changes, and also bump `LEGAL_VERSION` for material
  changes such as new purposes or external data recipients (Privacy Policy Art. 10); non-material
  privacy edits update `PRIVACY_REVISED` only.
- **Rollback:** use Wrangler's `rollback` command (`pnpm exec wrangler rollback --help`).
- **CI** (`.github/workflows/ci.yml`) runs on pushes to `main` and on pull requests:
  `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm build`.
  It needs no secrets. It doesn't deploy.

## Docs

The project docs live in a separate private repo, `satouchida/cosmetantei-docs`, with the same
`docs/` layout. Paths like `docs/walkthroughs/...` in code comments refer to that repo.

- [`docs/notion-alignment.md`](docs/notion-alignment.md) and [`docs/notion-alignment.json`](docs/notion-alignment.json): canonical Notion project hub layout, `Composio` sharing checklist, and alignment manifest (validated offline in `pnpm test` and via `pnpm exec tsx scripts/check-notion-alignment.mts`).
- `docs/PROGRESS.md`: the status page: what's done and what's next.
- `docs/review/`: the original review findings.
- `docs/plans/`: implementation plans (kept locally, not in either repo).
- `docs/walkthroughs/`: notes on finished changes.
