/**
 * 漢字の語の読みのファイルを作る。build:cloudflare の前に動く。
 * 元の辞書：pnpm fetch:sudachi で SudachiDict の語彙 CSV（small_lex.csv・core_lex.csv）とライセンスの文を data/sudachi/csv/ に取得する（リポジトリに入れない）。
 * 出力：public/readings/v1/<最初の文字の16進>.json（{ 語: 読み }）と、辞書のライセンスの文
 */
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { collectReadings, READINGS_DIR, READINGS_INDEX, readingEntry, ReadingEntry } from '../src/lib/search/reading-dictionary.ts';

const ROOT = process.cwd();
const SOURCE_DIR = path.join(ROOT, 'data/sudachi/csv');
const SOURCE_FILES = ['small_lex.csv', 'core_lex.csv'];
/** 辞書のライセンスの文（SudachiDict の LEGAL と Apache License 2.0）。読みのファイルと一緒に置く */
const LEGAL_FILES = ['LEGAL', 'LICENSE-2.0.txt'];
const OUT_DIR = path.join(ROOT, 'public', READINGS_DIR);
/** 1つのファイルの上限の目安（JSON を読むのに 0.3ms ほど。2026-12-03 の辞書で最大 87KB） */
const MAX_FILE_BYTES = 100_000;

async function* entriesOf(file: string): AsyncGenerator<ReadingEntry> {
  const lines = createInterface({ input: createReadStream(file, 'utf-8'), crlfDelay: Infinity });
  for await (const line of lines) {
    const entry = readingEntry(line.split(','));
    if (entry) yield entry;
  }
}

async function main(): Promise<void> {
  const missing = [...SOURCE_FILES, ...LEGAL_FILES].filter((f) => !existsSync(path.join(SOURCE_DIR, f)));
  if (missing.length > 0) {
    console.error(
      `[readings] ${missing.join(', ')} not found in ${SOURCE_DIR}. Run \`pnpm fetch:sudachi\` to download and verify the pinned SudachiDict files.`
    );
    process.exit(1);
  }
  const entries: ReadingEntry[] = [];
  for (const f of SOURCE_FILES) for await (const e of entriesOf(path.join(SOURCE_DIR, f))) entries.push(e);
  const { files, buckets } = collectReadings(entries);

  mkdirSync(OUT_DIR, { recursive: true });
  // 前回ビルドの JSON シャードだけを消す（コミット済みのライセンスファイルは残す）
  for (const name of readdirSync(OUT_DIR)) {
    if (name.endsWith('.json')) rmSync(path.join(OUT_DIR, name), { force: true });
  }
  let bytes = 0;
  let words = 0;
  let largest = { name: '', size: 0 };
  for (const [name, readings] of files) {
    const body = JSON.stringify(readings);
    writeFileSync(path.join(OUT_DIR, name), body);
    const size = Buffer.byteLength(body);
    bytes += size;
    if (size > largest.size) largest = { name, size };
    words += Object.keys(readings).length;
  }
  writeFileSync(path.join(OUT_DIR, READINGS_INDEX), JSON.stringify(buckets));
  for (const f of LEGAL_FILES) {
    const src = path.join(SOURCE_DIR, f);
    const dest = path.join(OUT_DIR, `SudachiDict-${f}${f.endsWith('.txt') ? '' : '.txt'}`);
    if (!existsSync(dest) || Buffer.compare(readFileSync(src), readFileSync(dest)) !== 0) {
      copyFileSync(src, dest);
    }
  }
  console.log(
    `[readings] ${words} words in ${files.size} files, ${(bytes / 1e6).toFixed(1)} MB, largest ${largest.name} ${(largest.size / 1e3).toFixed(0)} KB ` +
      `(${readdirSync(OUT_DIR).length} files with the licence)`
  );
  // 読むのに CPU を使いすぎる大きなファイル（2文字めの分け方が偏ったとき）。分け方を見直す目安
  if (largest.size > MAX_FILE_BYTES) console.warn(`[readings] ${largest.name} is over ${MAX_FILE_BYTES / 1e3} KB; split it further`);
}

await main();
