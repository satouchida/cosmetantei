/**
 * Asks Gemini to check the ratings and texts the site gives to ingredient names, and lists what it disagrees with.
 * It never changes a rating: a person decides (see "Ingredient review" in README.md).
 *
 *   tsx --conditions=react-server scripts/review-ingredients.ts changed [--base=<ref>]  names whose rating or text differs from <ref> (default origin/main)
 *   tsx --conditions=react-server scripts/review-ingredients.ts known                   how well it finds the mistakes of 2026-12-28
 *   tsx --conditions=react-server scripts/review-ingredients.ts all                     every name in the review list
 *
 * Options
 *   --dry-run        count the names and calls and estimate the cost; calls nothing
 *   --max-usd=<n>    stop before the total would pass this amount (default 1). Calls go to a PAID API
 *   --out=<dir>      where to write report.md and report.json (default .ingredient-review; git-ignored)
 *
 * Answers are kept in <out>/answers.json, so a second run asks only about names whose rating or text changed again.
 * Needs CF_AIG_TOKEN (AI Gateway), from the environment or .dev.vars. Without it only --dry-run works.
 *
 * Exit codes: 0 nothing to review / 1 there are disagreements to review (known: always 0) /
 *   2 the review could not run or is incomplete (no token, bad option, names left without an answer)
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  appLabel,
  askGemini,
  AUDIT_BATCH_SIZE,
  AUDIT_VERSION,
  AuditAnswer,
  auditRequest,
  findingsOf,
  IngredientLabel,
  labelHash,
  RISK_LABELS_JA,
  twoRatingFindings,
} from '../src/lib/services/ingredient-audit';
import { Finding, FINDING_LABELS_JA, FindingKind } from '../src/lib/ingredient-finding';
import { openFindings } from '../src/lib/data/ingredient-decisions';
import { estimateGeminiCostMicros, getGeminiModel, isGeminiConfigured } from '../src/lib/services/gemini-client';
import { geminiPrice } from '../src/lib/server/prices';
import { currentRequestSpendMicros, withUsageRoute } from '../src/lib/server/usage';

const ROOT = resolve(__dirname, '..');
const TSX = join(ROOT, 'node_modules', '.bin', 'tsx');
const CONCURRENCY = 3;
/** For the cost estimate only, measured in the trial of 2026-12-28 */
const TOKENS_PER_CHARACTER = 0.45;
const ANSWER_TOKENS_PER_NAME = 75;

interface KnownCase extends Pick<IngredientLabel, 'name' | 'risk' | 'category' | 'text'> {
  expect: 'flag' | 'ok';
  group: string;
  kinds?: FindingKind[];
}

interface Options {
  command: 'changed' | 'known' | 'all';
  base: string;
  dryRun: boolean;
  maxUsd: number;
  out: string;
}

function parseOptions(argv: string[]): Options {
  const [command, ...flags] = argv.filter((a) => a !== '--');
  if (command !== 'changed' && command !== 'known' && command !== 'all') throw new Error('usage: review-ingredients.ts changed|known|all [--base=<ref>] [--dry-run] [--max-usd=<n>] [--out=<dir>]');
  // A mistyped flag must stop here, not start a paid run
  const unknown = flags.find((f) => f !== '--dry-run' && !/^--(base|max-usd|out)=./.test(f));
  if (unknown) throw new Error(`unknown option ${unknown}`);
  const value = (name: string) => flags.find((f) => f.startsWith(`--${name}=`))?.slice(name.length + 3);
  const maxUsd = Number(value('max-usd') ?? '1');
  if (!(maxUsd > 0 && maxUsd <= 50)) throw new Error('--max-usd needs a number above 0, at most 50');
  return { command, base: value('base') ?? 'origin/main', dryRun: flags.includes('--dry-run'), maxUsd, out: resolve(value('out') ?? join(ROOT, '.ingredient-review')) };
}

/** .dev.vars → process.env (values are never printed) */
function loadDevVars(): void {
  const path = join(ROOT, '.dev.vars');
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const match = /^\s*(CLOUDFLARE_ACCOUNT_ID|AI_GATEWAY_ID|CF_AIG_TOKEN|GEMINI_MODEL)\s*=\s*(.*?)\s*$/.exec(line);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^["']|["']$/g, '');
  }
}

/** The labels one copy of the source tree gives (names: null collects the names from that copy) */
function labelsAt(root: string, names: string[] | null, work: string): IngredientLabel[] {
  const namesPath = join(work, 'names.json');
  const outPath = join(work, 'labels.json');
  if (names) writeFileSync(namesPath, JSON.stringify(names));
  // Quoted arguments, no shell. The working directory decides where "@/..." imports resolve
  execFileSync(TSX, ['--conditions=react-server', join(ROOT, 'scripts/ingredient-labels.ts'), root, names ? namesPath : '-', outPath], {
    cwd: root,
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  return JSON.parse(readFileSync(outPath, 'utf8')) as IngredientLabel[];
}

/** Unpacks src/ of the point where this branch left <ref>, so its rules can run next to today's */
function unpackBase(ref: string, work: string): string {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: ROOT, maxBuffer: 256 * 1024 * 1024 });
  const commit = git('merge-base', 'HEAD', ref).toString().trim();
  const root = join(work, 'base');
  mkdirSync(root);
  const tar = join(work, 'base.tar');
  git('archive', `--output=${tar}`, commit, 'src', 'tsconfig.json', 'package.json');
  execFileSync('tar', ['-xf', tar, '-C', root]);
  symlinkSync(join(ROOT, 'node_modules'), join(root, 'node_modules'));
  return root;
}

function labelsToReview({ command, base }: Options): { labels: IngredientLabel[]; total: number } {
  if (command === 'known') {
    const labels = knownCases().map(({ name, risk, category, text }) => ({ name, risk, category, text, source: 'rule' as const }));
    return { labels, total: labels.length };
  }
  const work = mkdtempSync(join(tmpdir(), 'ingredient-review-'));
  try {
    const now = labelsAt(ROOT, null, work);
    if (command === 'all') return { labels: now, total: now.length };
    const before = new Map(labelsAt(unpackBase(base, work), now.map((l) => l.name), work).map((l) => [l.name, labelHash(l)]));
    return { labels: now.filter((l) => before.get(l.name) !== labelHash(l)), total: now.length };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

function knownCases(): KnownCase[] {
  return readFileSync(join(ROOT, 'tests/evals/ingredient-known-mistakes.jsonl'), 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as KnownCase);
}

type SavedAnswers = Record<string, AuditAnswer>;
/** One saved answer belongs to one name with one label, one prompt and one model */
const answerKey = (l: IngredientLabel) => [AUDIT_VERSION, getGeminiModel(), l.name, labelHash(l)].join('|');

const chunks = <T>(list: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/** What the calls would cost at most, and about (from the trial of 2026-12-28: 114 names in 12 calls cost $0.085) */
function estimateUsd(labels: readonly IngredientLabel[]): { calls: number; most: number; about: number } {
  const price = geminiPrice(getGeminiModel(), Date.now());
  const batches = chunks(labels, AUDIT_BATCH_SIZE).map(auditRequest);
  const most = batches.reduce((sum, r) => sum + estimateGeminiCostMicros(r, price), 0) / 1_000_000;
  const input = batches.reduce((n, r) => n + r.systemInstruction.length + r.prompt.length + JSON.stringify(r.responseSchema).length, 0);
  return { calls: batches.length, most, about: (input * TOKENS_PER_CHARACTER * price.input + labels.length * ANSWER_TOKENS_PER_NAME * price.output) / 1_000_000 };
}

/** Asks about the names without a saved answer, within the budget. Every answer is saved as it arrives */
async function answersFor(labels: readonly IngredientLabel[], { maxUsd, out }: Options): Promise<{ answers: SavedAnswers; spentUsd: number }> {
  const path = join(out, 'answers.json');
  const answers: SavedAnswers = existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as SavedAnswers) : {};
  const queue = chunks(labels.filter((l) => !answers[answerKey(l)]), AUDIT_BATCH_SIZE);
  // The app's own spend counter enforces the budget: it reserves the highest possible cost of a call before making it
  process.env.SPEND_BUDGET_USD = `${maxUsd}/${maxUsd}`;
  process.env.SPEND_PER_REQUEST_USD = String(maxUsd);
  process.env.SPEND_PER_MINUTE_GEMINI = '1000';
  let spentMicros = 0;
  const ask = withUsageRoute('ingredient_review', async (batch: IngredientLabel[]) => {
    const result = await askGemini(batch);
    spentMicros += currentRequestSpendMicros();
    return result;
  });
  let failures = 0;
  const worker = async () => {
    for (let batch = queue.shift(); batch && failures < 3; batch = queue.shift()) {
      const result = await ask(batch);
      if (!result) failures++;
      result?.forEach((answer, i) => {
        if (answer) answers[answerKey(batch[i])] = answer;
      });
      writeFileSync(path, JSON.stringify(answers, null, 1));
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return { answers, spentUsd: spentMicros / 1_000_000 };
}

/** Text from Gemini and names from the lists go into a Markdown table on GitHub: no markup, no mentions, one line */
const cell = (text: string) => text.replace(/[\r\n]+/g, ' ').replace(/[|<>`*_[\]@#\\]/g, (c) => `&#${c.charCodeAt(0)};`);

function findingsTable(findings: readonly Finding[]): string {
  const rows = findings.map((f) => `| ${cell(f.name)} | ${FINDING_LABELS_JA[f.kind]} | ${cell(f.detailJa)} | ${f.kind} ${f.label} |`);
  return ['| 成分 | 指摘 | 内容 | 記録用 |', '| --- | --- | --- | --- |', ...rows].join('\n');
}

/** Scores the known cases: mistakes found, mistakes missed, correct labels flagged */
function scoreKnown(cases: readonly KnownCase[], findings: readonly Finding[], unanswered: ReadonlySet<string>): string {
  const flagged = new Map<string, Finding[]>();
  for (const f of findings) {
    // A finding about two names counts for every known name it lists
    for (const c of cases) if (c.name === f.name || (f.kind === 'two_ratings' && f.detailJa.split('、').some((part) => part.startsWith(`${c.name}＝`)))) flagged.set(c.name, [...(flagged.get(c.name) ?? []), f]);
  }
  const answered = cases.filter((c) => !unanswered.has(c.name));
  const wrong = answered.filter((c) => c.expect === 'flag');
  const right = answered.filter((c) => c.expect === 'ok');
  const names = (list: readonly KnownCase[]) => list.map((c) => cell(c.name)).join('、') || 'none';
  const missed = wrong.filter((c) => !flagged.has(c.name));
  const otherReason = wrong.filter((c) => flagged.has(c.name) && !flagged.get(c.name)?.some((f) => c.kinds?.includes(f.kind)));
  const falseFlags = right.filter((c) => flagged.has(c.name));
  return [
    `- Known mistakes found: **${wrong.length - missed.length} of ${wrong.length}**`,
    `- Missed: ${names(missed)}`,
    `- Found, but for another reason than the recorded one: ${names(otherReason)}`,
    `- Labels recorded as correct that it flagged: **${falseFlags.length} of ${right.length}** (${names(falseFlags)})`,
  ].join('\n');
}

async function main(): Promise<number> {
  const options = parseOptions(process.argv.slice(2));
  loadDevVars();
  mkdirSync(options.out, { recursive: true });
  const { labels, total } = labelsToReview(options);
  const cost = estimateUsd(labels);
  console.log(`${labels.length} of ${total} names to review with ${getGeminiModel()}: ${cost.calls} calls, about $${cost.about.toFixed(2)} (at most $${cost.most.toFixed(2)}); limit $${options.maxUsd}`);
  if (options.dryRun) return 0;
  if (labels.length > 0 && !isGeminiConfigured()) {
    console.error('Gemini is not configured (CLOUDFLARE_ACCOUNT_ID, AI_GATEWAY_ID, CF_AIG_TOKEN); nothing was checked.');
    return 2;
  }

  const { answers, spentUsd } = await answersFor(labels, options);
  const answered = labels.flatMap((label) => (answers[answerKey(label)] ? [{ label, answer: answers[answerKey(label)] }] : []));
  const unanswered = labels.filter((l) => !answers[answerKey(l)]);
  const all = [
    ...answered.flatMap(({ label, answer }) => findingsOf(label, answer)),
    // The old labels in "known" are not today's, so only its own names are compared with each other
    ...twoRatingFindings(answered.map(({ label, answer }) => ({ label, inci: answer.inci })), options.command === 'known' ? undefined : appLabel),
  ];
  const findings = options.command === 'known' ? all : openFindings(all);

  const report = [
    `## Gemini ingredient review (${options.command})`,
    '',
    `${getGeminiModel()} checked ${answered.length} of ${labels.length} names (spent about $${spentUsd.toFixed(3)}). It can be wrong; nothing was changed.`,
    ...(unanswered.length > 0 ? ['', `**Not checked: ${unanswered.length}** (${unanswered.slice(0, 20).map((l) => cell(l.name)).join('、')}${unanswered.length > 20 ? '、…' : ''}). The budget ran out, or the call failed.`] : []),
    ...(options.command === 'known' ? ['', scoreKnown(knownCases(), all, new Set(unanswered.map((l) => l.name)))] : []),
    '',
    findings.length > 0 ? findingsTable(findings) : 'No disagreements to review.',
    ...(all.length > findings.length ? ['', `${all.length - findings.length} earlier decisions in src/lib/data/ingredient-decisions.json were left out.`] : []),
    '',
  ].join('\n');
  writeFileSync(join(options.out, 'report.md'), report);
  writeFileSync(
    join(options.out, 'report.json'),
    `${JSON.stringify({ model: getGeminiModel(), spentUsd, findings, unanswered: unanswered.map((l) => l.name), checked: answered.map(({ label, answer }) => ({ name: label.name, site: RISK_LABELS_JA[label.risk], ...answer })) }, null, 1)}\n`
  );
  console.log(report);
  if (unanswered.length > 0) return 2;
  return options.command !== 'known' && findings.length > 0 ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(2);
  }
);
