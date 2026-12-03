import 'server-only';
import { KANJI, READINGS_DIR, READINGS_INDEX, readingFileName } from '../search/reading-dictionary';
import { loadedReadings } from '../search/reading-key';
import { getBindings } from './cloudflare';

/**
 * 文に出てくる漢字の語の読みを、辞書のファイル（Worker の静的ファイル。public/readings/v1/）から読み込む
 * （docs/plans/same-phrase-any-script.md「Step 2」）。読み込んだ語は reading-key.ts の loadedReadings に足し、
 * アイソレートが続く間は持っておく。読めなかったファイルは、その語を読まないだけ（今までどおりの照合）
 */

/**
 * 1回で読むファイルの数の上限。語の切れ目は読むまで分からないので、漢字の位置ごとにファイルが要る。少なすぎると、長い検索語の
 * 後ろの語が読まれず、同じ検索の結果が要求ごとに変わる（1ファイル 24KB ほど。初めの要求だけ）
 */
const MAX_FILES_PER_CALL = 16;
/** アイソレートに持っておくファイルの数の上限（超えたら捨てて読み直す。メモリ 128MB の中で、辞書だけが増え続けないように） */
const MAX_LOADED_FILES = 300;

interface AssetsBinding {
  fetch: (input: string | URL | Request) => Promise<Response>;
}

/** ファイルの読み方（テストでは差し替える）。null は読めなかった */
type ReadFile = (name: string) => Promise<unknown | null>;

let readFile: ReadFile = readAssetFile;
const loadedFiles = new Set<string>();
let buckets: Promise<Record<string, number> | null> | null = null;

async function readAssetFile(name: string): Promise<unknown | null> {
  try {
    const { ASSETS } = (await getBindings()) as { ASSETS?: AssetsBinding };
    if (!ASSETS) return null;
    const res = await ASSETS.fetch(new URL(`${READINGS_DIR}/${name}`, 'https://assets.local'));
    // 無いファイル（その漢字で始まる語が辞書に無い）は、空のファイルと同じ（読み直さない）
    // 分けたファイルの一覧（index.json）が無いのは配置の誤り：読めなかったとして、次の要求で読み直す（違う名前のファイルを探さない）
    if (res.status === 404) return name === READINGS_INDEX ? null : {};
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/** 文の漢字で始まりうる語のファイルを読み込む（読み込み済みのファイルは読まない） */
export async function loadReadingsFor(...texts: string[]): Promise<void> {
  const names = new Set<string>();
  // 分けたファイルの数の一覧。読めなければ、この回は読まない（次の要求で読み直す。違う名前のファイルを探さない）
  const index = await (buckets ??= readFile(READINGS_INDEX).then((v) => {
    if (isCountMap(v)) return v;
    buckets = null;
    return null;
  }));
  if (!index) return;
  for (const text of texts) {
    const chars = [...text.normalize('NFKC')];
    chars.forEach((c, i) => {
      if (!KANJI.test(c) || i + 1 >= chars.length) return;
      const name = readingFileName(c + chars[i + 1], index);
      if (!loadedFiles.has(name)) names.add(name);
    });
  }
  const wanted = [...names].slice(0, MAX_FILES_PER_CALL);
  if (wanted.length > 0 && loadedFiles.size + wanted.length > MAX_LOADED_FILES) {
    loadedFiles.clear();
    loadedReadings.clear();
  }
  const files = await Promise.all(wanted.map(async (name) => [name, await readFile(name)] as const));
  for (const [name, file] of files) {
    // 読めなかったファイルは、次の要求でまた試す
    if (!file || typeof file !== 'object') continue;
    loadedFiles.add(name);
    for (const [word, reading] of Object.entries(file as Record<string, unknown>)) {
      if (typeof reading === 'string') loadedReadings.set(word, reading);
    }
  }
}

function isCountMap(v: unknown): v is Record<string, number> {
  return !!v && typeof v === 'object' && Object.values(v).every((n) => Number.isInteger(n) && (n as number) > 0);
}

/** テスト用：ファイルの読み方を差し替え、読み込んだものを捨てる */
export function setReadingFilesForTests(read: ReadFile | null): void {
  readFile = read ?? readAssetFile;
  loadedFiles.clear();
  loadedReadings.clear();
  buckets = null;
}
