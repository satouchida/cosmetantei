/**
 * pnpm build:readings：漢字の語の読みのファイルを作る。build:cloudflare の前に動く。
 * 元の辞書：SudachiDict の語彙 CSV（small_lex.csv・core_lex.csv）。pnpm fetch:sudachi が data/sudachi/csv/ に置く
 * （リポジトリに入れない。版と SHA-256 は scripts/sudachi-pins.mts）。
 * 出力：public/readings/v1/<最初の文字の16進>.json（{ 語: 読み }）と index.json（リポジトリに入れない）。
 * 同じ場所の辞書のライセンスの文（SudachiDict-LEGAL.txt・SudachiDict-LICENSE-2.0.txt）はリポジトリに入っている
 * （規約 第11条第5項のリンク。pnpm dev・pnpm build でも出す）。ここでは消さずに、取ってきた文と同じか確かめる
 */
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectReadings, READINGS_DIR, READINGS_INDEX, readingEntry, ReadingEntry } from '../src/lib/search/reading-dictionary.ts';
import { legalFileName } from './sudachi-pins.mts';

const SOURCE_FILES = ['small_lex.csv', 'core_lex.csv'];
/** 辞書のライセンスの文（SudachiDict の LEGAL と Apache License 2.0）。読みのファイルと一緒に置く */
const LEGAL_FILES = ['LEGAL', 'LICENSE-2.0.txt'];
/** 1つのファイルの上限の目安（JSON を読むのに 0.3ms ほど。2026-12-03 の辞書で最大 87KB） */
const MAX_FILE_BYTES = 100_000;

async function* entriesOf(file: string): AsyncGenerator<ReadingEntry> {
  const lines = createInterface({ input: createReadStream(file, 'utf-8'), crlfDelay: Infinity });
  for await (const line of lines) {
    const entry = readingEntry(line.split(','));
    if (entry) yield entry;
  }
}

/** 作れないわけ（辞書が無い・ライセンスの文が違う）。作れるなら null */
export function readingsBuildProblem(root: string): string | null {
  const sourceDir = path.join(root, 'data/sudachi/csv');
  const missing = [...SOURCE_FILES, ...LEGAL_FILES].filter((f) => !existsSync(path.join(sourceDir, f)));
  if (missing.length > 0) {
    return `${missing.join(', ')} not found in ${sourceDir}. Run \`pnpm fetch:sudachi\` first: it downloads the pinned SudachiDict files and checks their SHA-256.`;
  }
  const outDir = path.join(root, 'public', READINGS_DIR);
  const stale = LEGAL_FILES.filter((f) => {
    const committed = path.join(outDir, legalFileName(f));
    return !existsSync(committed) || !readFileSync(committed).equals(readFileSync(path.join(sourceDir, f)));
  });
  if (stale.length > 0) {
    return (
      `${stale.map((f) => path.join(outDir, legalFileName(f))).join(', ')} missing or different from data/sudachi/csv/. ` +
      'Copy the fetched licence text there and commit it (the terms page links to it).'
    );
  }
  return null;
}

export async function buildReadings(root: string): Promise<void> {
  const problem = readingsBuildProblem(root);
  if (problem) throw new Error(problem);
  const sourceDir = path.join(root, 'data/sudachi/csv');
  const outDir = path.join(root, 'public', READINGS_DIR);
  const entries: ReadingEntry[] = [];
  for (const f of SOURCE_FILES) for await (const e of entriesOf(path.join(sourceDir, f))) entries.push(e);
  const { files, buckets } = collectReadings(entries);

  // 前に作った読みのファイルを消す（リポジトリに入っているライセンスの文は残す）
  mkdirSync(outDir, { recursive: true });
  const kept = new Set(LEGAL_FILES.map(legalFileName));
  for (const f of readdirSync(outDir)) if (!kept.has(f)) rmSync(path.join(outDir, f), { recursive: true, force: true });
  let bytes = 0;
  let words = 0;
  let largest = { name: '', size: 0 };
  for (const [name, readings] of files) {
    const body = JSON.stringify(readings);
    writeFileSync(path.join(outDir, name), body);
    const size = Buffer.byteLength(body);
    bytes += size;
    if (size > largest.size) largest = { name, size };
    words += Object.keys(readings).length;
  }
  writeFileSync(path.join(outDir, READINGS_INDEX), JSON.stringify(buckets));
  console.log(
    `[readings] ${words} words in ${files.size} files, ${(bytes / 1e6).toFixed(1)} MB, largest ${largest.name} ${(largest.size / 1e3).toFixed(0)} KB ` +
      `(${readdirSync(outDir).length} files with the licence)`
  );
  // 読むのに CPU を使いすぎる大きなファイル（2文字めの分け方が偏ったとき）。分け方を見直す目安
  if (largest.size > MAX_FILE_BYTES) console.warn(`[readings] ${largest.name} is over ${MAX_FILE_BYTES / 1e3} KB; split it further`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await buildReadings(process.cwd());
  } catch (error) {
    console.error(`[readings] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
