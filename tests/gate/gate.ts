/**
 * 品質ゲート（pnpm gate）：アプリが意図どおり動くかを、数と合否で決める。どの AI・どの CI でも、終了コードと
 * gate-report.json の pass を読めば結果が分かる。
 *
 *   pnpm gate                      すべての確認
 *   pnpm gate -- --only=invariants,golden    確認を選ぶ（integrity, typecheck, lint, tests, invariants, golden）
 *   pnpm gate -- --update-golden   保存した出力（golden.jsonl）を今の出力で書き直してから確かめる（意図した変更のときだけ）
 *   pnpm gate -- --base=<ref>      変更を比べる元（既定は origin/main・main との分かれ目）
 *
 * 終了コード：
 *   0 合格
 *   1 不合格（どれかの確認の value が 0 でない）
 *   2 確かめられなかった（確認が動かない・結果が読めない）
 *   3 合格。ただし、ゲートそのもの（確認のコード・決まりの一覧・保存した出力・型と lint の設定）が比べる元から変わっている：
 *     人が差分を確かめる
 *   4 確かめた分は合格。ただしゲート全体ではない（--only・--base を使った、または比べる元が無く integrity を確かめていない）
 *
 * 確認（どれも value が 0 で合格）：
 *   integrity  ゲートが弱められていないか：テストの数が減っていない・決まりが外されていない・事例の数・種・試せた割合の
 *              下限が下がっていない・保存した出力の事例が消えていない（比べる元が無ければ確かめない。CI では誤り）
 *   typecheck  tsc --noEmit のエラーの数
 *   lint       eslint のエラーの数（警告は数えない）
 *   tests      tests/suite/*.test.ts の通らなかったテストの数（skip・todo も。動いた数が比べる元の test( の数より少なくても不合格）
 *   invariants 決まり（tests/gate/invariants.ts）を破った事例の数
 *   golden     保存した出力（tests/gate/golden.jsonl）と違った事例の数
 */
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { createHash } from 'node:crypto';

const ROOT = resolve(__dirname, '../..');
const REPORT_PATH = join(ROOT, 'gate-report.json');
const LOG_DIR = join(ROOT, 'gate-report');
const BIN = (name: string) => join(ROOT, 'node_modules', '.bin', process.platform === 'win32' ? `${name}.cmd` : name);
const TSX = [BIN('tsx'), '--conditions=react-server'];
const ALL_CHECKS = ['integrity', 'typecheck', 'lint', 'tests', 'invariants', 'golden'] as const;
type CheckId = (typeof ALL_CHECKS)[number];

/**
 * ゲートそのもののファイルと、確認の強さを決めるファイル（変われば exit 3 で人が確かめる）。
 * ingredient-decisions.json は、Gemini の指摘を「このままでよい」と人が決めた記録なので、変わるたびに人が確かめる。
 * tests/suite は、テストを足すたびに変わるので含めない（assert の数が減ったときだけ確かめる）
 */
const GATE_FILES = ['tests/gate', 'tests/search-cases.ts', 'tsconfig.json', 'eslint.config.mjs', 'package.json', '.github/workflows/ci.yml', 'src/lib/data/ingredient-decisions.json'];
/** 1つのコマンドの上限（止まったままのテストで、報告の無いまま CI の時間切れにならないように） */
const COMMAND_TIMEOUT_MS = 10 * 60_000;

interface CheckResult {
  id: CheckId;
  /** 合格したか（value が threshold 以下で、確認が動いた） */
  pass: boolean;
  /** 確かめられなかった（コマンドが動かない・結果が読めない） */
  error?: string;
  metric: string;
  value: number;
  op: '<=';
  threshold: 0;
  duration_ms: number;
  detail: Record<string, unknown>;
  log?: string;
}

const args = process.argv.slice(2).filter((a) => a !== '--');
const flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const only = flag('only')?.split(',').map((s) => s.trim()) as CheckId[] | undefined;
const unknownChecks = (only ?? []).filter((c) => !(ALL_CHECKS as readonly string[]).includes(c));
const knownFlags = /^--(only|base)=|^--update-golden$/;
const unknownFlags = args.filter((a) => !knownFlags.test(a));
const selected: CheckId[] = only ?? [...ALL_CHECKS];
/** 一部の確認だけ・ほかのコミットと比べた実行（合格しても exit 4。ゲート全体の合格ではない） */
const partialRun = only !== undefined || flag('base') !== undefined;
const inCi = process.env.CI === 'true';

function git(...gitArgs: string[]): string | null {
  try {
    // 既定の上限（1MB）では大きいテストのファイルが読めない
    return execFileSync('git', gitArgs, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 * 1024 * 1024 }).trim();
  } catch {
    return null;
  }
}

/** コマンドを動かし、出力をログに書く */
function run(id: string, cmd: string[], extraEnv: Record<string, string> = {}): Promise<{ code: number | null; out: string; log: string; error?: string }> {
  return new Promise((done) => {
    const log = join(LOG_DIR, `${id}.log`);
    let out = '';
    let timedOut = false;
    // Windows の node_modules/.bin は .cmd なので、シェルを通して動かす
    const child = spawn(cmd[0], cmd.slice(1), {
      cwd: ROOT,
      env: { ...process.env, ...extraEnv, FORCE_COLOR: '0', NO_COLOR: '1' },
      shell: process.platform === 'win32',
    });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, COMMAND_TIMEOUT_MS);
    // 文字ごとに読む（「ℹ」や日本語のテスト名が、出力の区切りで2つに割れて読めなくならないように）
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d: string) => (out += d));
    child.stderr.on('data', (d: string) => (out += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      writeFileSync(log, out);
      done({ code: null, out, log, error: `could not start ${cmd[0]}: ${e.message}` });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      writeFileSync(log, out);
      done({ code, out, log, error: timedOut ? `${rel(cmd[0])} timed out after ${COMMAND_TIMEOUT_MS / 60_000} min` : undefined });
    });
  });
}

function result(id: CheckId, metric: string, value: number, started: number, detail: Record<string, unknown>, extra: Partial<CheckResult> = {}): CheckResult {
  const error = extra.error;
  return { id, pass: !error && value <= 0, metric, value, op: '<=', threshold: 0, duration_ms: Date.now() - started, detail, ...extra };
}

const rel = (p: string) => relative(ROOT, p);

async function typecheck(): Promise<CheckResult> {
  const t = Date.now();
  const r = await run('typecheck', [BIN('tsc'), '--noEmit', '--pretty', 'false']);
  const errors = (r.out.match(/error TS\d+/g) ?? []).length;
  const failedWithoutCount = r.code !== 0 && errors === 0;
  return result('typecheck', 'type_errors', errors + (failedWithoutCount ? 1 : 0), t, { exit_code: r.code }, { log: rel(r.log), error: r.error });
}

async function lint(): Promise<CheckResult> {
  const t = Date.now();
  const jsonPath = join(LOG_DIR, 'lint.json');
  // 前の実行の結果を読まない
  rmSync(jsonPath, { force: true });
  const r = await run('lint', [BIN('eslint'), '.', '-f', 'json', '-o', jsonPath]);
  try {
    const files = JSON.parse(readFileSync(jsonPath, 'utf8')) as { errorCount: number; warningCount: number; fatalErrorCount?: number }[];
    const errors = files.reduce((s, f) => s + f.errorCount, 0);
    const warnings = files.reduce((s, f) => s + f.warningCount, 0);
    return result('lint', 'lint_errors', errors, t, { exit_code: r.code, warnings, files: files.length }, { log: rel(r.log), error: r.error });
  } catch {
    return result('lint', 'lint_errors', 1, t, { exit_code: r.code }, { log: rel(r.log), error: r.error ?? 'eslint wrote no readable JSON report' });
  }
}

/**
 * minTests: 比べる元の test( の数（無ければ null）。動いたテストがそれより少なければ（コメントにした・skip にした）不合格
 */
async function tests(minTests: number | null): Promise<CheckResult> {
  const t = Date.now();
  // 報告の形を決める（古い Node は、端末でないときに TAP で書く）
  const r = await run('tests', [...TSX, '--test', '--test-reporter=spec', ...suiteNow().filter((f) => TEST_FILE.test(f.path)).map((f) => f.path)]);
  const num = (label: string) => Number(new RegExp(`^ℹ ${label} (\\d+)$`, 'm').exec(r.out)?.[1] ?? NaN);
  const [total, pass, fail, cancelled, skipped, todo] = ['tests', 'pass', 'fail', 'cancelled', 'skipped', 'todo'].map(num);
  if (!Number.isFinite(total) || !Number.isFinite(pass)) {
    return result('tests', 'failed_tests', 1, t, { exit_code: r.code }, { log: rel(r.log), error: r.error ?? 'no test summary in the output' });
  }
  const n = (x: number) => (Number.isFinite(x) ? x : 0);
  // 通らなかったテスト（失敗・取り消し・skip・todo・数の合わないもの）はすべて失敗に数える
  const notPassed = Math.max(n(fail) + n(cancelled) + n(skipped) + n(todo), total - pass);
  // テストを1つも登録しないファイルは、Node がファイルの名前で合格の1件に数える。本当のテストではないので、1つでもあれば不合格
  const emptyFiles = (r.out.match(/^✔ \S+\.test\.ts \(/gm) ?? []).length;
  const tooFew = emptyFiles > 0 || total < Math.max(1, minTests ?? 0) ? 1 : 0;
  const value = notPassed + tooFew + (r.code !== 0 && notPassed + tooFew === 0 ? 1 : 0);
  return result('tests', 'failed_tests', value, t, { exit_code: r.code, total, pass, fail, cancelled, skipped, todo, min_tests: minTests, empty_files: emptyFiles }, { log: rel(r.log), error: r.error });
}

/** invariants.ts・golden.ts を別のプロセスで動かす（モジュールの状態を確認ごとに分ける） */
async function gateScript(id: 'invariants' | 'golden', script: string, metric: string, extraArgs: string[] = []): Promise<CheckResult> {
  const t = Date.now();
  const outPath = join(LOG_DIR, `${id}.json`);
  rmSync(outPath, { force: true });
  const r = await run(id, [...TSX, script, `--out=${outPath}`, ...extraArgs]);
  try {
    const out = JSON.parse(readFileSync(outPath, 'utf8')) as { value: number; detail: Record<string, unknown> };
    if (r.code !== 0 || r.error) throw new Error(r.error ?? `exit ${r.code}`);
    return result(id, metric, out.value, t, out.detail, { log: rel(r.log) });
  } catch (e) {
    return result(id, metric, 1, t, { exit_code: r.code }, { log: rel(r.log), error: r.error ?? `no result from ${script} (${(e as Error).message})` });
  }
}

/** ゲートのファイルの指紋（報告に書く。同じ指紋なら同じゲートで確かめた） */
function fingerprint(): string {
  const hash = createHash('sha256');
  const walk = (p: string) => {
    const abs = join(ROOT, p);
    if (!existsSync(abs)) return;
    if (statSync(abs).isDirectory()) {
      for (const name of readdirSync(abs).sort()) walk(`${p}/${name}`);
      return;
    }
    hash.update(`${p}\0`).update(readFileSync(abs)).update('\0');
  };
  for (const p of GATE_FILES) walk(p);
  return hash.digest('hex');
}

interface Integrity {
  result: CheckResult;
  review: string[];
  base: string | null;
}

/** 比べる元のコミット（--base、無ければ origin/main・main との分かれ目） */
function resolveBase(): { base: string | null; why?: string } {
  const baseRef = flag('base');
  const base = baseRef ? git('rev-parse', '--verify', `${baseRef}^{commit}`) : (git('merge-base', 'HEAD', 'origin/main') ?? git('merge-base', 'HEAD', 'main'));
  if (base) return { base };
  return { base: null, why: baseRef ? `base ${baseRef} not found` : 'no git history to compare with (not a git checkout, or no origin/main or main)' };
}

const countMatches = (text: string | null, pattern: RegExp) => (text === null ? null : (text.match(pattern) ?? []).length);
const TEST_LINE = /^test\(/gm;
const ASSERT_CALL = /\bassert(?:\.\w+)?\(/g;
const showAt = (base: string | null, path: string) => (base ? git('show', `${base}:${path}`) : null);

/** テストのファイル（ファイルごとに別のプロセスで、並べて動かす）。helpers.ts は共に使う準備と補助の関数 */
const SUITE_DIR = 'tests/suite';
/** 分ける前の1つのファイル。比べる元がまだこれのときは、これを読む */
const OLD_SUITE = 'tests/test_suite.ts';
const TEST_FILE = /\.test\.ts$/;
interface SuiteFile {
  path: string;
  text: string;
}
const suiteNow = (): SuiteFile[] =>
  readdirSync(join(ROOT, SUITE_DIR))
    .filter((name) => name.endsWith('.ts'))
    .sort()
    .map((name) => ({ path: `${SUITE_DIR}/${name}`, text: readFileSync(join(ROOT, SUITE_DIR, name), 'utf8') }));
/** 比べる元のテストのファイル（比べる元が無い・テストが無ければ null） */
function suiteAt(base: string | null): SuiteFile[] | null {
  const listed = base ? git('ls-tree', '-r', '--name-only', base, '--', OLD_SUITE, SUITE_DIR) : null;
  if (!listed) return null;
  return listed.split('\n').filter((p) => p.endsWith('.ts')).map((path) => ({ path, text: showAt(base, path) ?? '' }));
}
/** 動くテストの数（*.test.ts と、分ける前のファイルの test( の行） */
const countTests = (files: SuiteFile[] | null) =>
  files && files.filter((f) => TEST_FILE.test(f.path) || f.path === OLD_SUITE).reduce((n, f) => n + (countMatches(f.text, TEST_LINE) ?? 0), 0);
const countAsserts = (files: SuiteFile[] | null) => files && files.reduce((n, f) => n + (countMatches(f.text, ASSERT_CALL) ?? 0), 0);

/** ゲートが弱められていないか（比べる元のコミットと比べる） */
function integrity(base: string | null, why: string | undefined): Integrity {
  const t = Date.now();
  if (!base) {
    // CI では比べる元が無いこと自体が誤り（checkout の fetch-depth など）。手元では確かめないことを報告に書く
    return { result: result('integrity', 'weakenings', inCi ? 1 : 0, t, { skipped: why }, inCi ? { error: why } : {}), review: [], base: null };
  }
  const show = (path: string) => showAt(base, path);
  const violations: string[] = [];
  const review: string[] = [];

  // テストの数（test( で始まる行）が減っていない。assert の数が減ったら人が確かめる
  const filesBase = suiteAt(base);
  const filesNow = suiteNow();
  const testsBase = countTests(filesBase);
  const testsNow = countTests(filesNow);
  if (testsBase !== null && testsNow !== null && testsNow < testsBase) violations.push(`${SUITE_DIR} has ${testsNow} tests, ${testsBase} at the base`);
  // 分ける前のファイルは動かさないので、残っていれば（古いブランチを合わせたとき）、その中のテストは確かめられていない
  if (existsSync(join(ROOT, OLD_SUITE))) violations.push(`${OLD_SUITE} is not run any more; move its tests to ${SUITE_DIR}/*.test.ts`);
  // 動かないファイル（下の階層・別の拡張子・.test.ts でない名前）にテストを書いていないか
  for (const name of readdirSync(join(ROOT, SUITE_DIR), { recursive: true, encoding: 'utf8' })) {
    if (!/\.[cm]?[jt]sx?$/.test(name) || (!/[\\/]/.test(name) && TEST_FILE.test(name))) continue;
    if (countMatches(readFileSync(join(ROOT, SUITE_DIR, name), 'utf8'), TEST_LINE)) violations.push(`${SUITE_DIR}/${name} has tests but is not run; name it *.test.ts directly in ${SUITE_DIR}`);
  }
  // 通信の遮断と環境の準備は helpers.ts にある（読み込まないファイルは、本物の API を呼びうる）
  for (const f of filesNow) {
    if (TEST_FILE.test(f.path) && !/^import\b[^;]*'\.\/helpers';/m.test(f.text)) violations.push(`${f.path} does not import ./helpers`);
  }
  const assertsBase = countAsserts(filesBase);
  const assertsNow = countAsserts(filesNow);
  if (assertsBase !== null && assertsNow !== null && assertsNow < assertsBase) review.push(`${SUITE_DIR} has ${assertsNow} assert calls, ${assertsBase} at the base`);

  // 決まりの一覧と数
  const manifestBaseText = show('tests/gate/manifest.json');
  if (manifestBaseText) {
    const b = JSON.parse(manifestBaseText) as { seed: number; casesPerProperty: number; minExercisedShare: number; properties: string[] };
    const n = JSON.parse(readFileSync(join(ROOT, 'tests/gate/manifest.json'), 'utf8')) as typeof b;
    for (const id of b.properties) if (!n.properties.includes(id)) violations.push(`invariant ${id} was removed`);
    if (n.casesPerProperty < b.casesPerProperty) violations.push(`casesPerProperty lowered ${b.casesPerProperty} → ${n.casesPerProperty}`);
    if ((n.minExercisedShare ?? 0) < (b.minExercisedShare ?? 0)) violations.push(`minExercisedShare lowered ${b.minExercisedShare} → ${n.minExercisedShare}`);
    if (n.seed !== b.seed) violations.push(`seed changed ${b.seed} → ${n.seed}`);
  }

  // 保存した出力の事例が消えていない。出力が変わった事例は人が確かめる
  const goldenBaseText = show('tests/gate/golden.jsonl');
  const goldenPath = join(ROOT, 'tests/gate/golden.jsonl');
  const goldenIds = (text: string) => new Map(text.split('\n').filter(Boolean).map((l) => JSON.parse(l) as { id: string; sha256: string }).map((g) => [g.id, g.sha256]));
  const changedGolden: string[] = [];
  if (goldenBaseText && existsSync(goldenPath)) {
    const b = goldenIds(goldenBaseText);
    const n = goldenIds(readFileSync(goldenPath, 'utf8'));
    for (const id of b.keys()) if (!n.has(id)) violations.push(`golden case ${id} was removed`);
    for (const [id, h] of n) if (b.has(id) && b.get(id) !== h) changedGolden.push(id);
    if (changedGolden.length > 0) review.push(`golden outputs changed for ${changedGolden.length} case(s): ${changedGolden.slice(0, 20).join(', ')}${changedGolden.length > 20 ? ', …' : ''}`);
  }

  // ゲートのファイルの変更（コミットしたもの・していないもの・新しいもの）
  const changedFiles = [
    ...new Set([
      ...(git('diff', '--name-only', base, '--', ...GATE_FILES) ?? '').split('\n'),
      ...(git('ls-files', '--others', '--exclude-standard', '--', ...GATE_FILES) ?? '').split('\n'),
    ]),
  ].filter(Boolean);
  if (changedFiles.length > 0) review.push(`gate files changed since ${base.slice(0, 12)}: ${changedFiles.join(', ')}`);

  return {
    result: result('integrity', 'weakenings', violations.length, t, {
      base,
      tests_at_base: testsBase,
      tests_now: testsNow,
      asserts_at_base: assertsBase,
      asserts_now: assertsNow,
      violations,
      changed_golden_cases: changedGolden,
      changed_gate_files: changedFiles,
    }),
    review,
    base,
  };
}

async function main(): Promise<number> {
  const started = Date.now();
  mkdirSync(LOG_DIR, { recursive: true });
  if (unknownChecks.length > 0 || unknownFlags.length > 0) {
    console.error(`Unknown ${unknownChecks.length > 0 ? `checks: ${unknownChecks.join(', ')}` : `flags: ${unknownFlags.join(' ')}`}. Checks: ${ALL_CHECKS.join(', ')}. Flags: --only=…, --base=…, --update-golden`);
    return 2;
  }

  if (args.includes('--update-golden')) {
    const r = await run('golden-update', [...TSX, 'tests/gate/golden.ts', '--update', `--out=${join(LOG_DIR, 'golden-update.json')}`]);
    if (r.code !== 0) {
      console.error(`golden --update failed (see ${rel(r.log)})`);
      return 2;
    }
  }

  const want = (id: CheckId) => selected.includes(id);
  const { base, why } = resolveBase();
  const integ = want('integrity') ? integrity(base, why) : null;
  const minTests = countTests(suiteAt(base));
  const checks = await Promise.all([
    want('typecheck') ? typecheck() : null,
    want('lint') ? lint() : null,
    want('tests') ? tests(minTests) : null,
    want('invariants') ? gateScript('invariants', 'tests/gate/invariants.ts', 'violations') : null,
    want('golden') ? gateScript('golden', 'tests/gate/golden.ts', 'mismatches') : null,
  ]);
  const results = [integ?.result ?? null, ...checks].filter((c): c is CheckResult => c !== null);

  const errored = results.filter((c) => c.error);
  const failed = results.filter((c) => !c.pass && !c.error);
  const review = integ?.review ?? [];
  // ゲート全体の合格は、すべての確認を、比べる元と比べて動かしたときだけ
  const complete = !partialRun && base !== null;
  const exitCode = errored.length > 0 ? 2 : failed.length > 0 ? 1 : review.length > 0 ? 3 : complete ? 0 : 4;
  const head = git('rev-parse', 'HEAD');
  const report = {
    schema: 'cosmetantei-gate/1',
    pass: exitCode === 0 || exitCode === 3,
    /** すべての確認を、比べる元と比べて動かした（false なら、合格でも exit 4） */
    complete,
    exit_code: exitCode,
    verdict: ['PASS', 'FAIL', 'ERROR', 'PASS_REVIEW', 'PASS_PARTIAL'][exitCode],
    commit: head,
    dirty: head ? (git('status', '--porcelain') ?? '') !== '' : null,
    base,
    checks_run: results.map((c) => c.id),
    duration_ms: Date.now() - started,
    gate_fingerprint: fingerprint(),
    review_required: review,
    checks: results,
  };
  writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);

  for (const c of results) {
    const state = c.error ? 'ERROR' : c.pass ? 'pass ' : 'FAIL ';
    console.log(`${state} ${c.id.padEnd(10)} ${c.metric}=${c.value}${c.error ? `  (${c.error})` : ''}  ${(c.duration_ms / 1000).toFixed(1)}s`);
  }
  for (const r of review) console.log(`review     ${r}`);
  console.log(`GATE ${report.verdict} exit=${exitCode} report=${rel(REPORT_PATH)}`);
  return exitCode;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e);
    process.exit(2);
  }
);
