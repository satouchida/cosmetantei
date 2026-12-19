# Notion Project Docs & Alignment Manifest

CosmeTantei keeps living product plans, feature specifications, legal/compliance summaries, and launch checklists in Notion (`cosmetantei's Space`) while keeping raw legal drafts and private working notes out of git (`.gitignore` lines 52–68).

This document defines the canonical Notion hub, the sharing checklist for the `Composio` integration, and how `docs/notion-alignment.json` is validated.

## Guardrails

- **Notion is the single authoring surface** for living plans. Do not duplicate Notion documents into git, and do not build two-way sync.
- **Keep `.gitignore` exclusions intact.** Never commit files under `/docs/legal/`, `/docs/plans/`, `/docs/terms-and-privacy-drafts.md`, `/docs/review/legal-review-by-gemini.md`, or `/docs/launch-todo.md`.
- **Metadata only in git.** `docs/notion-alignment.json` stores only non-sensitive metadata (document titles, Notion IDs, categories, owner handles, review dates, and repository paths). Never commit Notion API tokens (`secret_...` / `ntn_...`), personal email addresses, or raw legal advice.

## Canonical Notion Hub Structure

Create a single parent hub page in `cosmetantei's Space` so all child pages and databases inherit integration read access automatically:

- **Parent Hub:** `CosmeTantei Project Hub`
  1. **Roadmap (`roadmap`)** — `CosmeTantei Roadmap`: prioritized milestones, shipped summaries, and upcoming work mapped to `docs/PROGRESS.md`, `README.md`, `src/app/`, and `src/components/`.
  2. **Feature Specs (`specs`)** — `CosmeTantei Feature Specs`: canonical design specs replacing local `docs/plans/*.md` notes, mapped to `src/lib/analyzer/`, `src/lib/services/`, `src/lib/data/`, `src/lib/server/`, and routine sharing.
  3. **Legal & Compliance Summaries (`legal-summary`)** — `CosmeTantei Legal & Compliance Summary`: non-privileged compliance checklist and wording commitments (not raw legal advice), mapped to `src/app/terms/`, `src/app/privacy/`, `src/lib/consent.ts`, `src/lib/site.ts`, and `src/lib/wording.ts`.
  4. **Launch Checklists (`launch`)** — `CosmeTantei Launch Checklist`: release readiness and operational tasks replacing local `docs/launch-todo.md`, mapped to `wrangler.toml`, `public/_headers`, `src/app/robots.ts`, `src/app/sitemap.ts`, and `docs/walkthroughs/2026-10-19-prelaunch-audit.md`.

## One-Time Owner Setup in Notion

1. Open `cosmetantei's Space` in Notion and create the parent page **`CosmeTantei Project Hub`**.
2. Create the four top-level child pages (or databases) listed above inside **`CosmeTantei Project Hub`**.
3. On **`CosmeTantei Project Hub`**, open the **`...` (More)** menu → **Connections** → add **`Composio`** (integration ID `43935edc-fa9e-81ad-83cb-0027b632736d`). Grant read access.
   - Because Notion propagates integration connections downward, all child pages and databases created under the hub inherit read access automatically.
4. Copy the 32-character page/database ID from each Notion URL and update `docs/notion-alignment.json`:
   - Set `hub.notionId` and change `hub.status` from `"pending_setup"` to `"active"`.
   - Set each document's `notionId`, `status: "active"`, and `lastReviewed` (`YYYY-MM-DD`).
5. Run the validation checks below to confirm every ID is valid and accessible.

## Standard Sharing Checklist (For Future Pages)

Whenever you create a new canonical roadmap, spec, legal-summary, or launch page in Notion:

- [ ] Create the page **inside `CosmeTantei Project Hub`** (or one of its four section pages) so it inherits `Composio` read access automatically.
- [ ] Verify under the page's **`...` → Connections** that **`Composio`** is listed.
- [ ] Confirm the page contains only shareable project documentation (keep raw legal counsel drafts and secrets out of shared pages and out of git).
- [ ] If the page is a new canonical entry (or replaces a gitignored file referenced in `docs/PROGRESS.md`), register its title, Notion ID, category, owner handle, and `repoPaths` in `docs/notion-alignment.json`.
- [ ] Run `pnpm exec tsx scripts/check-notion-alignment.mts` before committing.

## Validation & Remediation

### Offline check (runs in CI without secrets)

```sh
pnpm exec tsx scripts/check-notion-alignment.mts
```

This check also runs automatically inside `pnpm test` and `pnpm gate` (no secrets required, safe for pull requests from forks). It verifies:

- `docs/notion-alignment.json` has a valid schema, covers all four required categories, and contains no duplicate IDs, email addresses, Notion API tokens, or gitignored paths in `repoPaths`.
- Every path in `repoPaths` exists in the repository.
- Every relative link in `docs/PROGRESS.md` either resolves to a tracked file under `docs/` or is explicitly mapped in `docs/notion-alignment.json` (`legacyLocalRefs`).

### Live Notion access check (maintainer / scheduled audit)

With a Notion integration token in the environment (never committed to git):

```sh
NOTION_TOKEN=<token> pnpm exec tsx scripts/check-notion-alignment.mts --live
```

Use `--require-active` in either mode to fail if any hub or document entry is still in `pending_setup`.

### Common failure modes and remediation

| Finding | Cause | Remediation |
| --- | --- | --- |
| `404 object_not_found` | Page was moved outside the hub, deleted, or `Composio` access was revoked. | Open the page in Notion → `...` → **Connections** → add `Composio` (`43935edc-fa9e-81ad-83cb-0027b632736d`), or update `notionId` in `docs/notion-alignment.json`. |
| `401` / `403` | Integration token is invalid or lacks read permission. | Verify `NOTION_TOKEN` belongs to the connected integration and re-share `CosmeTantei Project Hub`. |
| `archived` / `in_trash` | Canonical page was archived or trashed in Notion. | Restore the page in Notion, or mark the entry `"status": "archived"` and register its replacement in `docs/notion-alignment.json`. |
| Stale `lastReviewed` | Document has not been reviewed within `reviewIntervalDays`. | Review the Notion page against shipped code and update `lastReviewed` in `docs/notion-alignment.json`. |
| Unmapped link in `docs/PROGRESS.md` | A relative link points to a missing or gitignored file not listed in `legacyLocalRefs`. | Either fix the broken file path or add the relative path to the matching document's `legacyLocalRefs` in `docs/notion-alignment.json`. |
