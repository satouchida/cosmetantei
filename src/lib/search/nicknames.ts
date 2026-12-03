/**
 * 検索語の呼び名を、製品名の語に読み替える（docs/plans/everyday-names.md「Step 2」）。
 * 検索語に、その呼び名のブランド（書き方のどれか）があるときだけ。呼び名は語として（空白で区切った1〜3語の並び）
 * 書かれているときだけ読み替える（「金」を「金箔」の中では読まない）。読み替えなければ null
 */
import { PRODUCT_NICKNAMES } from '../data/product-nicknames';
import { BRANDS_JP } from '../data/brands-jp';
import { searchKey } from './product-match';

/** 呼び名の語の並びの長さの上限（「茶色の小瓶」は1語、「ピテラ エッセンス」と書けば2語） */
const MAX_NICKNAME_WORDS = 3;

const ENTRIES = PRODUCT_NICKNAMES.map((n) => {
  const brand = BRANDS_JP.find((b) => b.name === n.brand);
  const spellings = [n.brand, ...(brand?.aliases ?? []), ...(brand?.kana ? [brand.kana] : [])].map(searchKey).filter(Boolean);
  return { ...n, spellings, keys: n.nicknames.map(searchKey) };
});

export function withNicknamesReplaced(query: string): string | null {
  const words = query.normalize('NFKC').split(/\s+/).filter(Boolean);
  const whole = searchKey(query);
  for (const entry of ENTRIES) {
    if (!entry.spellings.some((s) => whole.includes(s))) continue;
    for (let i = 0; i < words.length; i++) {
      for (let n = 1; n <= MAX_NICKNAME_WORDS && i + n <= words.length; n++) {
        if (!entry.keys.includes(searchKey(words.slice(i, i + n).join('')))) continue;
        const restKey = searchKey([...words.slice(0, i), ...words.slice(i + n)].join(''));
        // もう製品名の語が書かれているなら、呼び名だけを外す（語を重ねない）
        const named = restKey.includes(searchKey(entry.productWords)) ? [] : [entry.productWords];
        // 呼び名にブランドが入っていた（「金アネッサ」）なら、ブランド名を残す
        const brand = entry.spellings.some((s) => restKey.includes(s)) ? [] : [entry.brand];
        return [...brand, ...words.slice(0, i), ...named, ...words.slice(i + n)].join(' ');
      }
    }
  }
  return null;
}
