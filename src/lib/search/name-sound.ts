/**
 * 名前の子音だけの形（カタカナと英字の書き分けを比べる。「ダイブイン セラム」と「dive in serum」はどちらも dbnsrm）。
 * 同じ製品か（product-identity.ts）と、名前の検索（product-match.ts）で使う
 */

/** カタカナ1文字の子音（母音・ヤ行・ワ行・長音・促音・小さい字は ''）。英字の側も同じ規則で子音だけにする */
const KANA_SOUND = new Map<string, string>(
  (
    [
      ['', 'アイウエオァィゥェォヤユヨャュョワヮヲーッ'],
      ['k', 'カキクケコ'],
      ['g', 'ガギグゲゴ'],
      ['s', 'サシスセソザジズゼゾヂヅ'],
      ['t', 'タチテト'],
      ['ts', 'ツ'],
      ['d', 'ダデド'],
      ['n', 'ナニヌネノン'],
      ['h', 'ハヒヘホ'],
      ['f', 'フ'],
      ['b', 'バビブベボヴ'],
      ['p', 'パピプペポ'],
      ['m', 'マミムメモ'],
      ['r', 'ラリルレロ'],
    ] as const
  ).flatMap(([sound, kana]) => [...kana].map((k) => [k, sound] as [string, string]))
);
/** 英字の、カタカナで書くときの子音に近い形（v→ブ、l→ル、j・z→ジ・ズ、w は書かない） */
const LATIN_SOUND: Record<string, string> = { v: 'b', l: 'r', q: 'k', x: 'ks', j: 's', z: 's', w: '' };
/** ch・sh・th・ph（チ・シ・ス・フ） */
const LATIN_PAIR_SOUND: Record<string, string> = { c: 't', s: 's', t: 's', p: 'f' };
const LATIN_VOWEL = /[aeiouy]/;
const SOUND_SEPARATOR = /[\s・･.,、。()（）[\]【】'"’&+/-]/;

/**
 * 名前の子音だけの形。「ダイブイン セラム」と「dive in serum」はどちらも dbnsrm。
 * 英字は、次が母音でない r を読まない（「トナー」= toner）。漢字など比べられない文字があれば null
 */
export function soundSkeleton(text: string): string | null {
  // ひらがなはカタカナにする
  const t = text.normalize('NFKC').toLowerCase().replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
  let out = '';
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    const next = t[i + 1] ?? '';
    let sound: string;
    if (KANA_SOUND.has(c)) sound = KANA_SOUND.get(c)!;
    else if (/[0-9]/.test(c)) sound = c;
    else if (SOUND_SEPARATOR.test(c)) sound = '';
    else if (!/[a-z]/.test(c)) return null;
    else if (LATIN_VOWEL.test(c)) sound = '';
    else if (next === 'h' && c in LATIN_PAIR_SOUND) {
      sound = LATIN_PAIR_SOUND[c];
      i++;
    } else if (c === 'c') sound = /[eiy]/.test(next) ? 's' : 'k';
    else if (c === 'r') sound = LATIN_VOWEL.test(next) ? 'r' : '';
    // 語の途中の ti + 母音（-tion）はシ（lotion = ローション）
    else if (c === 't' && next === 'i' && /[aeou]/.test(t[i + 2] ?? '') && /[a-z]/.test(t[i - 1] ?? '')) sound = 's';
    // p・b の前の m はン（shampoo = シャンプー）
    else if (c === 'm' && /[pb]/.test(next)) sound = 'n';
    else sound = LATIN_SOUND[c] ?? c;
    // 続く同じ子音は1つ（torriden = トリデン）。数字は続いても残す（「10」と「100」は別）
    for (const s of sound) if (/[0-9]/.test(s) || !out.endsWith(s)) out += s;
  }
  return out;
}

/**
 * 子音の、清音と濁音（t・d、k・g、h・b・p・f）と s・t の違いを除いた形。英語の読みとカタカナの読みがずれる
 * （「mucin」と「ムチン」、「advanced」と「アドバンスト」）。数字は残す（「96」と「92」は別の製品）
 */
const SOUND_FOLD: Record<string, string> = { d: 't', s: 't', g: 'k', b: 'h', p: 'h', f: 'h' };
export const foldSound = (sound: string) => [...sound].map((c) => SOUND_FOLD[c] ?? c).join('').replace(/([a-z])\1+/g, '$1');

/**
 * 名前を比べるための音のキー：子音の形の、r を除き、清濁・s と t の違いを除いたもの（「UVウルトラフィットベースN」と
 * 「Uv Ultra Fit Base N」は同じ）。漢字など比べられない文字があれば null
 */
export function soundKey(text: string): string | null {
  const skeleton = soundSkeleton(text);
  return skeleton === null ? null : foldSound(skeleton.replace(/r/g, ''));
}

/**
 * 英字のブランド名と、その後に書いたカタカナの読みか（「THE FUTURE」と「ザフューチャー」、「TIRTIR」と「ティルティル」）。
 * 語全体の子音が同じ（清濁・s と t は区別しない。r は英語では読まないことが多く、カタカナではルになるので比べない）
 */
export function readsAlike(latin: string, kana: string): boolean {
  const latinSound = soundKey(latin);
  return !!latinSound && latinSound === soundKey(kana);
}
