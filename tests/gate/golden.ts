/**
 * 品質ゲートの確認 2：決まった入力に対するアプリの出力が、保存した出力（golden.jsonl）と同じか。
 *
 *   tsx --conditions=react-server tests/gate/golden.ts [--out=<file>] [--update] [--dump=<dir>]
 *
 * - 事例は golden-cases.ts。事例ごとにメモリの状態を戻し、時刻・乱数を固定して出力を作る
 * - 比べるのは出力全体の sha256（キーの順をそろえた JSON）。golden.jsonl には読みやすくした出力（view）も入れる：
 *   違ったときに、どこが違うかを書くため
 * - 結果：違った事例・無くなった事例・保存の無い事例の数と、同じ入力で2回目に違う出力になった事例の数（value）。0 で合格
 * - --update：今の出力で golden.jsonl を書き直す（意図した変更のときだけ。差分を確かめてからコミットする）
 * - --dump=<dir>：事例ごとの出力全体を <dir>/<id>.json に書く（違いを詳しく見るため）
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CheckOutput, canonicalJson, fetchIsOffline, quietly, resetAppState, seedOf, sha256, stubbedFetchCalls, writeOutput } from './harness';
import { CASES } from './golden-cases';

const GOLDEN_PATH = join(__dirname, 'golden.jsonl');

interface GoldenLine {
  id: string;
  sha256: string;
  view: unknown;
}

/** 読みやすくした出力に入れない項目（出典の一覧・長い説明・リンク。全体の sha256 では比べる） */
const VIEW_DROP = new Set(['sources', 'sensitiveSkinAdviceJa', 'amazonSearchUrl', 'labelReferences', 'references', 'referenceUrl', 'reviewedAt', 'aliases']);
const VIEW_MAX_STRING = 160;

function view(value: unknown): unknown {
  if (typeof value === 'string') return value.length > VIEW_MAX_STRING ? `${value.slice(0, VIEW_MAX_STRING)}…(${value.length})` : value;
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(view);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (VIEW_DROP.has(k) || v === undefined) continue;
    // 成分の評価は ID と、当たった項目の危険度だけ（説明の全文は sha256 で比べる）。matchedKnown は危険度を持たないので、
    // 成分の riskLevel から読む（表示指定成分で「軽度の注意」に引き上げた成分は、当たった項目では「刺激の報告が少ない」）
    if (k === 'matchedKnown' && v && typeof v === 'object') {
      const ing = value as { riskLevel?: string; raisedForLabel?: true };
      out[k] = `${(v as { id?: string }).id}:${ing.raisedForLabel ? 'safe' : ing.riskLevel}`;
      continue;
    }
    out[k] = view(v);
  }
  return out;
}

/** 2つの値の違う場所（JSON のパス）。最初の limit 個 */
function diffPaths(a: unknown, b: unknown, path = '$', out: string[] = [], limit = 8): string[] {
  if (out.length >= limit) return out;
  if (canonicalJson(a) === canonicalJson(b)) return out;
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) diffPaths((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`, out, limit);
    return out;
  }
  const show = (v: unknown) => (v === undefined ? 'missing' : JSON.stringify(v)?.slice(0, 120));
  out.push(`${path}: ${show(a)} → ${show(b)}`);
  return out;
}

async function runCase(id: string, run: () => unknown): Promise<{ output: unknown; error?: string }> {
  await resetAppState(seedOf(`golden:${id}`));
  try {
    return { output: await quietly(run) };
  } catch (e) {
    return { output: { error: String(e) }, error: (e as Error).stack?.split('\n').slice(0, 3).join(' ') ?? String(e) };
  }
}

function readGolden(): Map<string, GoldenLine> {
  let text = '';
  try {
    text = readFileSync(GOLDEN_PATH, 'utf8');
  } catch {
    return new Map();
  }
  const lines = text.split('\n').filter((l) => l.trim() !== '');
  return new Map(lines.map((l) => JSON.parse(l) as GoldenLine).map((g) => [g.id, g]));
}

async function main(): Promise<void> {
  const update = process.argv.includes('--update');
  const dumpArg = process.argv.find((a) => a.startsWith('--dump='));
  const dumpDir = dumpArg?.slice('--dump='.length);

  const ids = CASES.map((c) => c.id);
  const duplicateIds = ids.filter((id, i) => ids.indexOf(id) !== i);
  const golden = readGolden();
  const lines: GoldenLine[] = [];
  const changed: { id: string; paths: string[] }[] = [];
  const nondeterministic: string[] = [];
  const errors: { id: string; error: string }[] = [];

  for (const c of CASES) {
    const first = await runCase(c.id, c.run);
    // 同じ入力をもう一度：前の事例の状態に左右されない・時刻や乱数で変わらないことを確かめる
    const second = await runCase(c.id, c.run);
    if (first.error) errors.push({ id: c.id, error: first.error });
    const text = canonicalJson(first.output);
    if (text !== canonicalJson(second.output)) nondeterministic.push(c.id);
    const line: GoldenLine = { id: c.id, sha256: sha256(text), view: view(JSON.parse(text)) };
    lines.push(line);
    if (dumpDir) {
      const file = join(dumpDir, `${c.id}.json`);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, `${JSON.stringify(JSON.parse(text), null, 2)}\n`);
    }
    const saved = golden.get(c.id);
    if (saved && saved.sha256 !== line.sha256) {
      const paths = diffPaths(saved.view, line.view);
      changed.push({ id: c.id, paths: paths.length > 0 ? paths : ['(differs only in fields left out of the view; use --dump)'] });
    }
  }

  const missing = update ? [] : ids.filter((id) => !golden.has(id));
  const removed = update ? [] : [...golden.keys()].filter((id) => !ids.includes(id));
  if (update) writeFileSync(GOLDEN_PATH, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');

  const offline = fetchIsOffline();
  const mismatches = update ? 0 : changed.length + missing.length + removed.length;
  const value = mismatches + nondeterministic.length + duplicateIds.length + errors.length + (offline ? 0 : 1);
  const output: CheckOutput = {
    id: 'golden',
    value,
    detail: {
      cases: CASES.length,
      updated: update,
      changed,
      missing_from_golden: missing,
      removed_from_cases: removed,
      nondeterministic,
      duplicate_ids: duplicateIds,
      case_errors: errors,
      fetch_offline: offline,
      stubbed_fetch_calls: stubbedFetchCalls,
      golden_sha256: sha256(lines.map((l) => `${l.id}:${l.sha256}`).join('\n')),
    },
  };
  writeOutput(output);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(2);
  }
);
