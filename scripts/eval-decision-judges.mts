/**
 * Evaluation of the four Decisions API judges that share decision-judge.ts's thresholds:
 * mineral oil, avoided word, kind word and word class (src/lib/services/*-judge.ts).
 *
 *   npx tsx --conditions=react-server scripts/eval-decision-judges.mts run <out.json> [--models gemini-decision-1,gemini-decision-2] [--fresh]
 *   npx tsx --conditions=react-server scripts/eval-decision-judges.mts report <out.json>
 *
 * - `run` makes PAID calls (Gemini Decisions API through the AI Gateway in .dev.vars; about 400 short questions per
 *   model). Answers are saved to <out.json>, so `report` can be re-run without paying again, and a second `run` on the
 *   same file asks only the questions that have no saved answer yet (--fresh starts over).
 * - The set is tests/evals/decision-judges.jsonl. Questions are built with the judges' own *_PROMPT, and sent in the
 *   production batch sizes (the API's answers can shift slightly with what else is in the batch).
 * - Label "policy" (synthetic hydrocarbons for "is it mineral oil?") has no right answer: those items are listed and
 *   compared between models, never scored.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_MODELS = ['gemini-decision-1', 'gemini-decision-2'];
const REQUEST_TIMEOUT_MS = 60_000;

type Task = 'mineral_oil' | 'avoided_word' | 'kind_word' | 'word_class';
type Label = 'yes' | 'no' | 'policy';
interface Row {
  task: Task;
  label: Label;
  items: string[];
  group?: string;
  /** why the label is what it is, when it is a decision rather than a fact */
  note?: string;
  word?: string;
  ask?: 'ingredient' | 'kind';
}
interface Case {
  id: string;
  task: Task;
  /** the word (avoided / kind word) or the ask (word class); '' for mineral oil */
  sub: string;
  label: Label;
  item: string;
  input: string;
  question: string;
  /** production would send this question (the name passes the same filters the judge applies) */
  reachable: boolean;
}
interface Results {
  models: string[];
  answers: Record<string, Record<string, number>>;
  errors: string[];
}

/** Production batch sizes (maxQuestionsPerCall of each judge) */
const BATCH: Record<Task, number> = { mineral_oil: 20, avoided_word: 100, kind_word: 100, word_class: 10 };

async function loadCases(): Promise<Case[]> {
  const { MINERAL_OIL_PROMPT } = await import(`${ROOT}/src/lib/services/mineral-oil-judge`);
  const { AVOIDED_WORD_PROMPT } = await import(`${ROOT}/src/lib/services/avoided-word-judge`);
  const { KIND_WORD_PROMPT } = await import(`${ROOT}/src/lib/services/kind-word-judge`);
  const { WORD_CLASS_PROMPT } = await import(`${ROOT}/src/lib/services/word-class-judge`);
  const { isAskableName } = await import(`${ROOT}/src/lib/services/decision-judge`);
  const { unclearHydrocarbonNames } = await import(`${ROOT}/src/lib/analyzer/mineral-oil`);
  const { listedNames } = await import(`${ROOT}/src/lib/analyzer/avoided-word`);
  const { normalizeIngredientName } = await import(`${ROOT}/src/lib/utils/ingredient-name`);

  const rows = readFileSync(`${ROOT}/tests/evals/decision-judges.jsonl`, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Row);
  const cases: Case[] = [];
  for (const row of rows) {
    for (const item of row.items) {
      // production splits a label item on 「/」「・」「、」 and asks each piece: one name per item, so the label fits what is asked
      if ((row.task === 'mineral_oil' || row.task === 'avoided_word') && listedNames(item).length !== 1) {
        throw new Error(`production splits this item into several names (label each piece): ${item}`);
      }
      let c: Omit<Case, 'id'>;
      if (row.task === 'mineral_oil') {
        const reachable = unclearHydrocarbonNames(item).length > 0 && isAskableName(item);
        c = { task: row.task, sub: '', label: row.label, item, input: MINERAL_OIL_PROMPT.input, question: MINERAL_OIL_PROMPT.question(item), reachable };
      } else if (row.task === 'avoided_word') {
        const word = row.word!;
        const normWord = normalizeIngredientName(word);
        // production skips names that already contain the word (they count as containing it without asking)
        const reachable = listedNames(item).some(({ name, norm }: { name: string; norm: string }) => !norm.includes(normWord) && isAskableName(name));
        c = { task: row.task, sub: word, label: row.label, item, input: AVOIDED_WORD_PROMPT.input, question: AVOIDED_WORD_PROMPT.question(word, item), reachable };
      } else if (row.task === 'kind_word') {
        c = { task: row.task, sub: row.word!, label: row.label, item, input: KIND_WORD_PROMPT.input, question: KIND_WORD_PROMPT.question(row.word!, item), reachable: true };
      } else {
        c = { task: row.task, sub: row.ask!, label: row.label, item, input: WORD_CLASS_PROMPT.input, question: WORD_CLASS_PROMPT.question(row.ask!, item), reachable: true };
      }
      // the id carries a hash of the exact text sent, so a reworded question is asked again instead of reusing old answers
      const id = `${c.task}|${c.sub}|${item}|${createHash('sha256').update(`${c.input}\n${c.question}`).digest('hex').slice(0, 12)}`;
      if (cases.some((x) => x.id.startsWith(`${c.task}|${c.sub}|${item}|`))) throw new Error(`duplicate item: ${c.task} ${c.sub} ${item}`);
      cases.push({ id, ...c });
    }
  }
  return cases;
}

/** .dev.vars → process.env (names only matter here; values are never printed) */
function loadDevVars(): void {
  let text = '';
  try {
    text = readFileSync(`${ROOT}/.dev.vars`, 'utf8');
  } catch {
    return;
  }
  for (const line of text.split('\n')) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^["']|["']$/g, '');
  }
}

async function askDecisions(model: string, input: string, batch: Case[]): Promise<Record<string, number>> {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  const gateway = process.env.AI_GATEWAY_ID;
  const token = process.env.CF_AIG_TOKEN;
  if (!account || !gateway || !token) throw new Error('AI Gateway settings missing (CLOUDFLARE_ACCOUNT_ID, AI_GATEWAY_ID, CF_AIG_TOKEN)');
  const url = `https://gateway.ai.cloudflare.com/v1/${encodeURIComponent(account)}/${encodeURIComponent(gateway)}/google-ai-studio/v1beta/decisions`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'cf-aig-authorization': `Bearer ${token}`,
      'cf-aig-collect-log-payload': 'false',
      'cf-aig-skip-cache': 'true',
    },
    body: JSON.stringify({
      model,
      input,
      questions: Object.fromEntries(batch.map((c, i) => [`q${i}`, { type: 'noul', instructions: c.question }])),
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${(await response.text()).replaceAll(token, '[redacted]').slice(0, 300)}`);
  const body = (await response.json()) as { answers?: Record<string, { noul?: unknown } | undefined> };
  const out: Record<string, number> = {};
  batch.forEach((c, i) => {
    const value = body.answers?.[`q${i}`]?.noul;
    if (typeof value === 'number' && value >= 0 && value <= 1) out[c.id] = value;
  });
  return out;
}

/** Batches as production sends them: one judge (and one word) per call, at most its maxQuestionsPerCall */
function batches(cases: Case[]): Case[][] {
  const groups = new Map<string, Case[]>();
  for (const c of cases) {
    // mineral oil and word class put every name in one book; the word judges keep one book per word
    const key = c.task === 'avoided_word' || c.task === 'kind_word' ? `${c.task}|${c.sub}` : c.task;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  const out: Case[][] = [];
  for (const [, list] of groups) {
    const size = BATCH[list[0].task];
    for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  }
  return out;
}

async function run(outPath: string, models: string[], fresh: boolean): Promise<void> {
  loadDevVars();
  const cases = await loadCases();
  const previous = !fresh && existsSync(outPath) ? (JSON.parse(readFileSync(outPath, 'utf8')) as Results) : null;
  const results: Results = { models: [...new Set([...(previous?.models ?? []), ...models])], answers: previous?.answers ?? {}, errors: [] };
  const save = () => writeFileSync(outPath, JSON.stringify(results, null, 1));
  for (const model of models) {
    const saved = (results.answers[model] ??= {});
    const todo = cases.filter((c) => !(c.id in saved));
    if (todo.length === 0) console.log(`${model}: every question already has a saved answer`);
    for (const [n, batch] of batches(todo).entries()) {
      const started = Date.now();
      try {
        Object.assign(saved, await askDecisions(model, batch[0].input, batch));
        console.log(`${model} batch ${n + 1} (${batch[0].task} ${batch[0].sub}): ${batch.length} questions, ${Date.now() - started} ms`);
      } catch (err) {
        const message = `${model} batch ${n + 1} (${batch[0].task} ${batch[0].sub}): ${err instanceof Error ? err.message : String(err)}`;
        results.errors.push(message);
        console.error(message);
      }
      save();
    }
  }
  save();
  console.log(`saved ${outPath}; errors: ${results.errors.length}`);
}

// ---------- report ----------

/**
 * Which answer lets something through, per judge (decision-judge.ts verdicts and where they are read):
 * - mineral_oil, avoided_word: a product passes only on "no" (p <= NO). Harmful: a real one judged "no"
 * - kind_word: a product is shown only on "yes" (p >= YES). Harmful: another kind judged "yes"
 * - word_class/ingredient: the avoided word is dropped only on "no". Harmful: a real ingredient word dropped
 * - word_class/kind: the word is searched as a kind only on "yes". Harmful: a non-kind word searched
 */
const PASS_ON: Record<string, 'no' | 'yes'> = {
  mineral_oil: 'no',
  avoided_word: 'no',
  kind_word: 'yes',
  'word_class|ingredient': 'no',
  'word_class|kind': 'yes',
};
/** Today's cutoffs per section (keep in step with the judges' thresholds; decision-judge.ts default 0.7 / 0.3) */
const CUTOFF: Record<string, { yes: number; no: number }> = {
  avoided_word: { yes: 0.7, no: 0.2 },
  'word_class|ingredient': { yes: 0.7, no: 0.1 },
  'word_class|kind': { yes: 0.7, no: 0.1 },
};
const cutoff = (section: string) => CUTOFF[section] ?? { yes: 0.7, no: 0.3 };
const NO_STEPS = [0.01, 0.02, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.5];
const YES_STEPS = [0.5, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 0.98, 0.99];

function report(outPath: string, cases: Case[]): void {
  const results = JSON.parse(readFileSync(outPath, 'utf8')) as Results;
  if (results.errors.length) console.log(`errors: ${JSON.stringify(results.errors)}`);
  const p = (model: string, c: Case) => results.answers[model]?.[c.id];
  const fmt = (x: number | undefined) => (x === undefined ? '  -  ' : x.toFixed(3));
  const sections = [...new Set(cases.map((c) => (c.task === 'word_class' ? `word_class|${c.sub}` : c.task)))];

  for (const section of sections) {
    const passOn = PASS_ON[section];
    const inSection = cases.filter((c) => (c.task === 'word_class' ? `word_class|${c.sub}` : c.task) === section);
    const scored = inSection.filter((c) => c.label !== 'policy');
    // mineral oil: the database settles every clear case before the judge is asked, so score all labelled names
    // (does the model know what 鉱物油 is?); what production really asks is the policy list below
    const reach = section === 'mineral_oil' ? scored : scored.filter((c) => c.reachable);
    console.log(`\n######## ${section}: passes on "${passOn}"; ${scored.length} labelled (${reach.length} production would ask), ${inSection.length - scored.length} policy`);
    for (const model of results.models) {
      console.log(`\n== ${model} ==`);
      // separation: the worst-placed item of each label
      for (const label of ['yes', 'no'] as const) {
        const list = reach.filter((c) => c.label === label && p(model, c) !== undefined).sort((a, b) => p(model, a)! - p(model, b)!);
        const edge = label === 'yes' ? list.slice(0, 4) : list.slice(-4).reverse();
        console.log(`  label ${label} (n=${list.length}) ${label === 'yes' ? 'lowest' : 'highest'}: ${edge.map((c) => `${c.sub ? c.sub + ':' : ''}${c.item}=${fmt(p(model, c))}`).join(', ')}`);
      }
      const missing = reach.filter((c) => p(model, c) === undefined).length;
      if (missing) console.log(`  no answer: ${missing}`);
      // the threshold that matters: harmful passes vs right passes
      const steps = passOn === 'no' ? NO_STEPS : YES_STEPS;
      const harmfulLabel = passOn === 'no' ? 'yes' : 'no';
      const passes = (x: number, t: number) => (passOn === 'no' ? x <= t : x >= t);
      console.log(`  ${passOn === 'no' ? 'NO <=' : 'YES >='} | HARMFUL passes (label ${harmfulLabel}) | right passes (label ${passOn}) of ${reach.filter((c) => c.label === passOn).length}`);
      for (const t of steps) {
        const harmful = reach.filter((c) => c.label === harmfulLabel && p(model, c) !== undefined && passes(p(model, c)!, t));
        const right = reach.filter((c) => c.label === passOn && p(model, c) !== undefined && passes(p(model, c)!, t)).length;
        console.log(`   ${t.toFixed(2)} | ${String(harmful.length).padStart(3)} ${harmful.map((c) => c.item).slice(0, 6).join(', ')} | ${right}`);
      }
    }
    // per word, for the word judges: the same numbers at today's thresholds
    const cut = cutoff(section);
    if (section === 'avoided_word' || section === 'kind_word') {
      console.log(`\n  per word at today's ${cut.yes} / ${cut.no} (harmful / right passes / labelled):`);
      for (const word of [...new Set(reach.map((c) => c.sub))]) {
        const w = reach.filter((c) => c.sub === word);
        const cells = results.models.map((model) => {
          const passes = (c: Case) => { const x = p(model, c); return x !== undefined && (passOn === 'no' ? x <= cut.no : x >= cut.yes); };
          return `${model.replace('gemini-decision-', 'd')}: ${w.filter((c) => c.label !== passOn && passes(c)).length} / ${w.filter((c) => c.label === passOn && passes(c)).length} / ${w.filter((c) => c.label === passOn).length}`;
        });
        console.log(`   ${word.padEnd(10)} ${cells.join('   ')}`);
      }
    }
    // policy items, and verdict changes between models at 0.7 / 0.3
    const verdict = (x: number | undefined) => (x === undefined ? 'missing' : x >= cut.yes ? 'yes' : x <= cut.no ? 'no' : 'unsure');
    if (results.models.length >= 2) {
      const [a, b] = results.models;
      const changed = inSection.filter((c) => verdict(p(a, c)) !== verdict(p(b, c)));
      console.log(`\n  verdict changes ${a} → ${b} at today's ${cut.yes} / ${cut.no}: ${changed.length}`);
      for (const c of changed) console.log(`   [${c.label}${c.reachable ? '' : ', not asked in production'}] ${c.sub ? c.sub + ': ' : ''}${c.item}  ${fmt(p(a, c))} ${verdict(p(a, c))} → ${fmt(p(b, c))} ${verdict(p(b, c))}`);
    }
    const policy = inSection.filter((c) => c.label === 'policy');
    if (policy.length) {
      console.log(`\n  policy items (${results.models.join(' / ')}):`);
      for (const c of policy) console.log(`   ${c.item.padEnd(28)} ${results.models.map((m) => `${fmt(p(m, c))} ${verdict(p(m, c))}`).join('   ')}${c.reachable ? '' : '  (not asked in production)'}`);
    }
  }
}

const [command, outPath, ...flags] = process.argv.slice(2);
if (!outPath || (command !== 'run' && command !== 'report')) {
  console.error('usage: eval-decision-judges.mts run|report <out.json> [--models a,b] [--fresh]');
  process.exit(1);
}
if (command === 'run') {
  const at = flags.indexOf('--models');
  const models = at >= 0 ? (flags[at + 1] ?? '').split(',').filter(Boolean) : DEFAULT_MODELS;
  if (models.length === 0 || models.some((m) => !/^gemini-decision-\d+$/.test(m))) throw new Error('--models needs gemini-decision-N names');
  await run(outPath, models, flags.includes('--fresh'));
} else {
  report(outPath, await loadCases());
}
