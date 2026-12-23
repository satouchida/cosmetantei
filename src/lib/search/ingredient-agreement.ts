import { abbreviateIngredientName, normalizeIngredientName } from '../utils/ingredient-name';

/**
 * 2つの出典の全成分表示が同じか（docs/plans/site-trust-from-scratch.md「Plan B」）。お店の一致率を数えるのに使う。
 * 書き方の違い（全角半角・空白・括弧・簡略名の「BG」と「1,3-ブチレングリコール」）は同じとみなす。
 * 成分が1つでも多い・少ないときは同じとみなさない。並び順は比べない（同じ成分を並べ直しただけの写しは同じ）
 */
export function ingredientListsAgree(a: readonly string[], b: readonly string[]): boolean {
  const left = ingredientKeys(a);
  const right = ingredientKeys(b);
  if (left.size < MIN_COMPARED_ITEMS || left.size !== right.size) return false;
  for (const key of left) if (!right.has(key)) return false;
  return true;
}

/** これより少ない一覧は比べない（「水」「グリセリン」だけでは、同じ製品の一覧かわからない） */
export const MIN_COMPARED_ITEMS = 3;

function ingredientKeys(items: readonly string[]): Set<string> {
  const keys = new Set<string>();
  for (const item of items) {
    if (typeof item !== 'string') continue;
    const norm = normalizeIngredientName(item);
    if (norm) keys.add(abbreviateIngredientName(norm));
  }
  return keys;
}

const JAPANESE = /[\u3040-\u30ff\u4e00-\u9fff]/;

/** 日本語の全成分表示か（半分以上の項目に、かな・漢字がある）。英語の表示と日本語の表示は比べない */
export function isJapaneseIngredientList(items: readonly string[]): boolean {
  const strings = items.filter((i): i is string => typeof i === 'string');
  return strings.length > 0 && strings.filter((i) => JAPANESE.test(i)).length * 2 >= strings.length;
}
