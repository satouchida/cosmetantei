/**
 * お店ごとの、全成分表示がほかの出典と同じだった率（docs/plans/site-trust-from-scratch.md「Plan B」）。
 *
 *   npx tsx --conditions=react-server scripts/retailer-agreement.mts path/to/workers-logs.json [more exports…] [--min 50] [--rate 0.95]
 *
 * - 読むもの：Workers Logs を書き出したファイル（JSON の配列・1行に1件の JSON・テキスト）の [source-agreement] の行。
 *   いくつかのファイルを渡せる（重なったイベントは1回だけ数える）。ネットワークは使わない
 * - 出すもの：お店（SITE_RETAILERS のドメイン、一覧に無いホストはホスト名）ごとの比べた回数と一致率。基準を満たしたお店に印。
 *   ログには製品が入らない（検索した製品を後から知られないように）ので、数えるのは「比べた回数」で、製品の数ではない。
 *   同じ製品が何度も調べられると多く数える。基準を満たしたお店は、オーナーが製品ページをいくつか開いて確かめてから決める
 *   一覧に無いお店は、製品ページの決まり（productPath）と運営の会社を確かめてから SITE_RETAILERS に vetted: false で足す。
 *   vetted: true にするかはオーナーが決める。一覧のドメインに似せたホストには印を付け、足さない
 */
import { readFileSync } from 'node:fs';
import { SITE_GROUPS, SITE_RETAILERS } from '../src/lib/data/site-groups';
import { NEVER_TRUSTED_DOMAINS } from '../src/lib/data/trusted-sites';
import { DEFAULT_BAR, rateByHost, readAgreementLines } from './site-trust/agreement';
import { hostIsDomain } from './site-trust/records';

const args = process.argv.slice(2);
const option = (name: string, fallback: number) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? Number(args[i + 1]) : fallback;
};
const bar = { minProducts: option('--min', DEFAULT_BAR.minProducts), minRate: option('--rate', DEFAULT_BAR.minRate) };
const files = args.filter((a, i) => !a.startsWith('--') && !['--min', '--rate'].includes(args[i - 1]));
if (files.length === 0) {
  console.error('Usage: npx tsx --conditions=react-server scripts/retailer-agreement.mts <workers-logs export> [...]');
  process.exit(2);
}

const lines = files.flatMap((f) => readAgreementLines(readFileSync(f, 'utf8')));
const retailers = SITE_RETAILERS.map((r) => r.domain);
const official = SITE_GROUPS.flatMap((g) => g.domains);
const rates = rateByHost(
  lines.filter((l) => !NEVER_TRUSTED_DOMAINS.some((d) => hostIsDomain(l.host, d))),
  retailers,
  official,
  bar
);

console.log(`${lines.length} [source-agreement] lines. Bar: ${bar.minProducts} comparisons, ${Math.round(bar.minRate * 100)}% agreement`);
console.log('Counts are comparisons, not distinct products (the log holds no product): open a few product pages before vetting.\n');
console.log('site\tlisted\tcomparisons\tagreed\trate\tnote');
for (const r of rates) {
  const vetted = SITE_RETAILERS.find((s) => s.domain === r.site)?.vetted;
  const note = r.lookAlikeOf ? `looks like ${r.lookAlikeOf}: do not add` : r.meetsBar ? (vetted ? 'vetted' : 'meets the bar: owner decides') : '';
  console.log(`${r.site}\t${r.listed ? 'yes' : 'no'}\t${r.total}\t${r.agreed}\t${(r.rate * 100).toFixed(1)}%\t${note}`);
}
