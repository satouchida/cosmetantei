/**
 * 漢字の語の読み（カタカナ）の辞書の形（docs/plans/same-phrase-any-script.md）。
 * 辞書は SudachiDict（Apache License 2.0。Works Applications）の語彙から、ビルドで作る（scripts/build-readings.mts）。
 * 最初の文字ごとに1つの JSON ファイル（{ 語: 読み }）にし、Worker の静的ファイルとして置く。検索では、
 * 文に出てくる漢字のファイルだけを読む（src/lib/server/readings.ts）
 */

/** ファイルの置き場所の版（形を変えたら上げる。古いファイルを読まない） */
export const READINGS_DIR = '/readings/v1';

/** 漢字（「々」「〆」「ヶ」を含む） */
export const KANJI = /[㐀-䶿一-鿿豈-﫿々〆ヶ]/;

/** 辞書に入れる語の長さ。1文字の漢字は読みが多すぎる（潤＝ジュン・ウルオ）ので入れない */
export const MIN_WORD_LENGTH = 2;
export const MAX_WORD_LENGTH = 8;

/** 読みはカタカナと長音だけ */
const KATAKANA_READING = /^[ァ-ヴー]+$/;

/**
 * 1つのファイルの大きさの目安（バイト）。大きなファイルは JSON を読むだけで CPU を使う（無料プランは1回 10ms）ので、
 * 語の多い文字（「大」「日」）は2文字めで分ける
 */
export const TARGET_FILE_BYTES = 24_000;

/** 分けたファイルの数の一覧のファイル（{ 最初の文字の16進: 数 }。分けた文字だけ） */
export const READINGS_INDEX = 'index.json';

const utf8 = new TextEncoder();
const hex = (ch: string) => ch.codePointAt(0)!.toString(16);

/**
 * その語を探すファイルの名前。最初の文字の16進、分けた文字は2文字めの符号を数で割った余りを付ける
 * （「粘膜」→ 7c98.json。分けた「大」の「大切」→ 5927-3.json など）
 */
export function readingFileName(word: string, buckets: Readonly<Record<string, number>>): string {
  const [first, second = ''] = [...word];
  const n = buckets[hex(first)] ?? 1;
  return n > 1 && second ? `${hex(first)}-${second.codePointAt(0)! % n}.json` : `${hex(first)}.json`;
}

export interface ReadingEntry {
  word: string;
  reading: string;
  cost: number;
}

/** 入れない品詞（地名・人名。化粧品の名前・検索にはまず出ず、辞書の半分を占める） */
const SKIPPED_NOUNS = new Set(['地名', '人名']);

/**
 * Sudachi の語彙 CSV の1行（0 見出し・3 コスト・5〜7 品詞・11 読み）から、辞書に入れる語。入れない行は null：
 * 漢字で始まらない・長さが合わない・読みがカタカナでない・地名・人名
 */
export function readingEntry(columns: readonly string[]): ReadingEntry | null {
  if (columns.length < 12) return null;
  if (columns[6] === '固有名詞' && SKIPPED_NOUNS.has(columns[7])) return null;
  const word = columns[0].normalize('NFKC');
  const reading = columns[11];
  const cost = Number(columns[3]);
  const length = [...word].length;
  if (length < MIN_WORD_LENGTH || length > MAX_WORD_LENGTH) return null;
  if (!KANJI.test([...word][0])) return null;
  if (!KATAKANA_READING.test(reading) || !Number.isFinite(cost)) return null;
  return { word, reading, cost };
}

/**
 * 語ごとに、いちばんよく使う読み（コストの小さい行）を残し、ファイルに分ける。
 * 最初の文字ごとに1つ。TARGET_FILE_BYTES を超える文字は、2文字めでいくつかに分ける（buckets）
 */
export function collectReadings(
  entries: Iterable<ReadingEntry>,
  targetBytes = TARGET_FILE_BYTES
): { files: Map<string, Record<string, string>>; buckets: Record<string, number> } {
  const best = new Map<string, ReadingEntry>();
  for (const e of entries) {
    const seen = best.get(e.word);
    if (!seen || e.cost < seen.cost) best.set(e.word, e);
  }
  const sorted = [...best.values()].sort((a, b) => (a.word < b.word ? -1 : a.word > b.word ? 1 : 0));
  // 最初の文字ごとの大きさ（JSON にしたときのおおよそのバイト数）
  const bytes = new Map<string, number>();
  for (const { word, reading } of sorted) {
    const key = hex([...word][0]);
    bytes.set(key, (bytes.get(key) ?? 0) + utf8.encode(`"${word}":"${reading}",`).length);
  }
  const buckets: Record<string, number> = {};
  for (const [key, size] of bytes) if (size > targetBytes) buckets[key] = Math.ceil(size / targetBytes);
  const files = new Map<string, Record<string, string>>();
  for (const { word, reading } of sorted) {
    const name = readingFileName(word, buckets);
    const file = files.get(name) ?? {};
    file[word] = reading;
    files.set(name, file);
  }
  return { files, buckets };
}
