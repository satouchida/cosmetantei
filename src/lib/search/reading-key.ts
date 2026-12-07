/**
 * 読みのキー：同じ語を、漢字・カタカナ・ひらがな・ローマ字のどれで書いても同じになる形（docs/plans/same-phrase-any-script.md「Step 2」）。
 * 「粘膜フェイク」「ねんまくフェイク」「nenmaku fake」は、どれも「ネンマクフェイク」に近い形になる。
 * - 漢字：読みの辞書（SudachiDict から作ったファイル）に、読み込んだ語だけ。左から、いちばん長く合う語を読む。読めない漢字はそのまま
 * - ローマ字：5文字以上で、全部がローマ字として読める英字の語だけ（「serum」「base」のような英語はそのまま）
 * - ひらがな・半角カナ：カタカナ（searchKey と同じ）
 * ブラウザ（入力途中の候補）でも使う。辞書はサーバーだけが読み込む（src/lib/server/readings.ts）
 */
import { KANJI, MAX_WORD_LENGTH, MIN_WORD_LENGTH } from './reading-dictionary';

/** 読み込んだ漢字の語の読み（語 → カタカナ）。サーバーが辞書のファイルを読んで足す */
export const loadedReadings = new Map<string, string>();

/** ローマ字の音（長いものから試す） */
const ROMAJI: Readonly<Record<string, string>> = {
  kya: 'キャ', kyu: 'キュ', kyo: 'キョ', gya: 'ギャ', gyu: 'ギュ', gyo: 'ギョ',
  sha: 'シャ', shu: 'シュ', sho: 'ショ', she: 'シェ', sya: 'シャ', syu: 'シュ', syo: 'ショ',
  cha: 'チャ', chu: 'チュ', cho: 'チョ', che: 'チェ', tya: 'チャ', tyu: 'チュ', tyo: 'チョ',
  nya: 'ニャ', nyu: 'ニュ', nyo: 'ニョ', hya: 'ヒャ', hyu: 'ヒュ', hyo: 'ヒョ',
  bya: 'ビャ', byu: 'ビュ', byo: 'ビョ', pya: 'ピャ', pyu: 'ピュ', pyo: 'ピョ',
  mya: 'ミャ', myu: 'ミュ', myo: 'ミョ', rya: 'リャ', ryu: 'リュ', ryo: 'リョ',
  jya: 'ジャ', jyu: 'ジュ', jyo: 'ジョ', zya: 'ジャ', zyu: 'ジュ', zyo: 'ジョ',
  shi: 'シ', chi: 'チ', tsu: 'ツ',
  ka: 'カ', ki: 'キ', ku: 'ク', ke: 'ケ', ko: 'コ', ga: 'ガ', gi: 'ギ', gu: 'グ', ge: 'ゲ', go: 'ゴ',
  sa: 'サ', si: 'シ', su: 'ス', se: 'セ', so: 'ソ', za: 'ザ', zi: 'ジ', zu: 'ズ', ze: 'ゼ', zo: 'ゾ',
  ja: 'ジャ', ji: 'ジ', ju: 'ジュ', je: 'ジェ', jo: 'ジョ',
  ta: 'タ', ti: 'チ', tu: 'ツ', te: 'テ', to: 'ト', da: 'ダ', di: 'ヂ', du: 'ヅ', de: 'デ', do: 'ド',
  na: 'ナ', ni: 'ニ', nu: 'ヌ', ne: 'ネ', no: 'ノ',
  ha: 'ハ', hi: 'ヒ', hu: 'フ', fu: 'フ', he: 'ヘ', ho: 'ホ', fa: 'ファ', fi: 'フィ', fe: 'フェ', fo: 'フォ',
  ba: 'バ', bi: 'ビ', bu: 'ブ', be: 'ベ', bo: 'ボ', pa: 'パ', pi: 'ピ', pu: 'プ', pe: 'ペ', po: 'ポ',
  ma: 'マ', mi: 'ミ', mu: 'ム', me: 'メ', mo: 'モ',
  ya: 'ヤ', yu: 'ユ', yo: 'ヨ',
  ra: 'ラ', ri: 'リ', ru: 'ル', re: 'レ', ro: 'ロ',
  wa: 'ワ', wo: 'ヲ', va: 'ヴァ', vi: 'ヴィ', vu: 'ヴ', ve: 'ヴェ', vo: 'ヴォ',
  a: 'ア', i: 'イ', u: 'ウ', e: 'エ', o: 'オ',
};
const VOWEL = /[aeiou]/;
/**
 * ローマ字として読む英字の語の長さの下限。短い英語の語は、たまたまローマ字としても読める（「base」→ バセ、「rose」→ ロセ）ので、
 * 5文字から（「nenmaku」「shiseido」）
 */
const MIN_ROMAJI_LETTERS = 5;

/** 全部がローマ字として読める語なら、そのカタカナ。読めない文字があれば null（英語の語） */
export function romajiToKatakana(word: string): string | null {
  const w = word.toLowerCase();
  let out = '';
  let i = 0;
  while (i < w.length) {
    const c = w[i];
    const next = w[i + 1] ?? '';
    // 撥音：n（母音・y の前でない）、nn、m（b・p・m の前。shimbun）
    if (c === 'n' && (next === '' || (!VOWEL.test(next) && next !== 'y'))) {
      out += 'ン';
      // n' は区切りの記号ごと。nn は、後ろに母音・y が続けば1つめだけ（konnichiwa → コンニチワ、kannen → カンネン）、
      // 続かなければ2つとも（入力の書き方の konnbanwa → コンバンワ）
      const after = w[i + 2] ?? '';
      i += next === "'" || (next === 'n' && !VOWEL.test(after) && after !== 'y') ? 2 : 1;
      continue;
    }
    if (c === 'm' && /[bpm]/.test(next)) {
      out += 'ン';
      i += 1;
      continue;
    }
    // 促音：同じ子音が2つ（kk・ss・tt・pp）、tch
    if (c === next && !VOWEL.test(c) && c !== 'n') {
      out += 'ッ';
      i += 1;
      continue;
    }
    if (c === 't' && next === 'c' && w[i + 2] === 'h') {
      out += 'ッ';
      i += 1;
      continue;
    }
    const sound = [3, 2, 1].map((n) => w.slice(i, i + n)).find((s) => Object.hasOwn(ROMAJI, s));
    if (!sound) return null;
    out += ROMAJI[sound];
    i += sound.length;
  }
  return out;
}

/** 製品名の読みの長さの上限 */
export const MAX_NAME_READING_LENGTH = 100;

/**
 * AI が返した製品名の読みを、保存してよい形にする（カタカナ・英数字・空白と、名前に使う記号だけ。カタカナを含む。
 * ひらがなはカタカナにする）。使えなければ undefined（ページの文は信頼できない入力なので、ほかの文字は入れない）
 */
export function cleanNameReading(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const v = value
    .normalize('NFKC')
    .replace(/[\u3041-\u3096]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))
    .replace(/\s+/g, ' ')
    .trim();
  if (!v || v.length > MAX_NAME_READING_LENGTH) return undefined;
  return /^[ァ-ヴーA-Za-z0-9 .・&+\-]+$/.test(v) && /[ァ-ヴ]/.test(v) ? v : undefined;
}

/** 漢字の並びを、読み込んだ語で左から読む（いちばん長く合う語。読めない漢字はそのまま） */
function readKanji(text: string): string {
  if (loadedReadings.size === 0 || !KANJI.test(text)) return text;
  const chars = [...text];
  let out = '';
  for (let i = 0; i < chars.length; ) {
    if (!KANJI.test(chars[i])) {
      out += chars[i++];
      continue;
    }
    let read = false;
    for (let n = Math.min(MAX_WORD_LENGTH, chars.length - i); n >= MIN_WORD_LENGTH; n--) {
      const reading = loadedReadings.get(chars.slice(i, i + n).join(''));
      if (reading) {
        out += reading;
        i += n;
        read = true;
        break;
      }
    }
    if (!read) out += chars[i++];
  }
  return out;
}

/** 長音をそろえた読みで比べるのに要る長さ（「kouto」→ コト・「biiru」→ ビル のような短い形を、ほかの語の中で合わせない） */
export const MIN_FOLDED_READING = 3;

const SMALL_VOWEL: Readonly<Record<string, string>> = { ァ: 'ア', ィ: 'イ', ゥ: 'ウ', ェ: 'エ', ォ: 'オ' };

/**
 * 小さい母音を大きくする（「ウォーター」と「ウオーター」）。長音と違って意味の変わる語が無いので、カタカナだけの検索語でもそろえる
 * （長音はそろえない：「ヴィニールインク」と「ヴィニルインク」。tests/search-cases.ts）
 */
export function foldSmallVowels(katakana: string): string {
  return katakana.replace(/[ァィゥェォ]/g, (c) => SMALL_VOWEL[c]);
}

/**
 * 読みを比べるときの長音の揺れをそろえる（ローマ字の「tokyo」→ トキョ と「トーキョー」を同じにする）：「ー」を外し、オ段の後の
 * 「ウ」を外す（「toukyou」→ トウキョウ → トキョ）。小さい母音も大きくする（foldSmallVowels。小さいャュョは音が変わるので、そのまま）。
 * 読みどうしを比べるときだけ使う（検索のキー・表示・保存した読みは変えない。docs/plans/small-items-day5.md「Part 2」）
 */
export function foldLongVowels(katakana: string): string {
  // 小さい母音を先に大きくする（「コゥ」の ゥ も、オ段の後のウとして外す）
  return foldSmallVowels(katakana)
    .replace(/ー/g, '')
    .replace(/(?<=[オコソトノホモヨロヲゴゾドボポョ])ウ/g, '');
}

/**
 * 読みのキー（カタカナにした形）。比べる前に searchKey と同じ正規化（ひらがな→カタカナ・記号と空白を外す）をかけるのは
 * 呼び出し側（normalize に searchKey を渡す。product-match.ts と読みのキーの循環を作らない）
 */
export function readingText(text: string, { kanji = true }: { kanji?: boolean } = {}): string {
  const normalized = text.normalize('NFKC');
  const read = kanji ? readKanji(normalized) : normalized;
  return read.replace(/[A-Za-z]+/g, (w) => (w.length >= MIN_ROMAJI_LETTERS ? (romajiToKatakana(w) ?? w) : w));
}
