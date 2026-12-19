/**
 * Notion 整合マニフェスト（docs/notion-alignment.json）と docs/PROGRESS.md を検証する CLI。
 *
 *   pnpm exec tsx scripts/check-notion-alignment.mts
 *   pnpm exec tsx scripts/check-notion-alignment.mts --require-active
 *   NOTION_TOKEN=... pnpm exec tsx scripts/check-notion-alignment.mts --live
 *   pnpm exec tsx scripts/check-notion-alignment.mts --json
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  validateRepositoryAlignment,
  verifyLiveNotionAccess,
  type NotionAlignmentManifest,
} from './notion-alignment';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = new Set(process.argv.slice(2));
const live = args.has('--live');
const requireActive = args.has('--require-active') || live;
const asJson = args.has('--json');

async function main(): Promise<void> {
  const offline = validateRepositoryAlignment(ROOT, { requireActive });

  if (!live) {
    if (asJson) {
      console.log(JSON.stringify(offline, null, 2));
    } else {
      for (const w of offline.warnings) {
        console.warn(`WARN  [${w.code}] ${w.path}: ${w.message}`);
        if (w.remediation) console.warn(`      Remediation: ${w.remediation}`);
      }
      for (const e of offline.errors) {
        console.error(`ERROR [${e.code}] ${e.path}: ${e.message}`);
        if (e.remediation) console.error(`      Remediation: ${e.remediation}`);
      }
      if (offline.valid) {
        console.log(`OK: docs/notion-alignment.json and docs/PROGRESS.md passed (${offline.warnings.length} warning(s)).`);
      }
    }
    process.exit(offline.valid ? 0 : 1);
  }

  const token = process.env.NOTION_TOKEN?.trim();
  if (!token) {
    const message = 'NOTION_TOKEN environment variable is required when running with --live.';
    if (asJson) {
      console.log(JSON.stringify({ ok: false, error: message, offline }, null, 2));
    } else {
      console.error(`ERROR: ${message}`);
    }
    process.exit(1);
  }

  const manifest = JSON.parse(
    readFileSync(join(ROOT, 'docs', 'notion-alignment.json'), 'utf8'),
  ) as NotionAlignmentManifest;
  const liveResult = await verifyLiveNotionAccess(manifest, { token });
  const ok = offline.valid && liveResult.ok;

  if (asJson) {
    console.log(JSON.stringify({ ok, offline, live: liveResult }, null, 2));
  } else {
    for (const item of liveResult.items) {
      console.log(`${item.status.toUpperCase().padEnd(13)} ${item.id} (${item.title}): ${item.message}`);
      if (item.remediation) console.log(`              Remediation: ${item.remediation}`);
    }
    for (const w of [...offline.warnings, ...liveResult.warnings]) {
      console.warn(`WARN  [${w.code}] ${w.path}: ${w.message}`);
      if (w.remediation) console.warn(`      Remediation: ${w.remediation}`);
    }
    for (const e of offline.errors) {
      console.error(`ERROR [${e.code}] ${e.path}: ${e.message}`);
      if (e.remediation) console.error(`      Remediation: ${e.remediation}`);
    }
  }

  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});
