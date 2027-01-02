import type { IngredientCategory, IngredientRiskLevel } from './types';

/**
 * 成分図鑑の一覧（/ingredients）の検索。ブラウザで動くので成分DB（server-only）は読み込まず、ページから表示に使う項目だけを受け取る
 */

export interface ListedIngredient {
  id: string;
  nameJa: string;
  nameEn: string;
  riskLevel: IngredientRiskLevel;
  /** 成分表示での名前（labelNames） */
  aliases: string[];
}

export interface ListedGroup {
  category: IngredientCategory;
  heading: string;
  ingredients: ListedIngredient[];
}

/** 一覧の1行に出す、成分表示での名前の数の上限（残りは「など」。検索で当たった名前は必ず出す） */
export const MAX_LISTED_ALIASES = 4;

/** 比べる形：全角・半角、大文字・小文字、ひらがな・カタカナの違いと、空白・ハイフンの有無をなくす */
export function ingredientSearchKey(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u3041-\u3096]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))
    .replace(/[\s\p{Pd}\u2212]/gu, '');
}

/** かな漢字変換の途中の語から、まだかなになっていない末尾のローマ字を除く（「にこちn」で「該当なし」にしない） */
export const withoutPendingRomaji = (text: string): string => text.replace(/([ぁ-ゖァ-ヺー])[a-zａ-ｚ]+$/i, '$1');

/** 検索に当たったか。names：日本語名・英語名ではなく、成分表示での名前だけに当たったときの、その名前 */
function matchOf({ nameJa, nameEn, aliases }: ListedIngredient, key: string): { names: string[] } | null {
  if ([nameJa, nameEn].some((name) => ingredientSearchKey(name).includes(key))) return { names: [] };
  const names = aliases.filter((alias) => ingredientSearchKey(alias).includes(key));
  return names.length > 0 ? { names } : null;
}

/**
 * 一覧の行に出す、成分表示での名前。検索で当たった名前を先に、残りは日本語の名前のうち見出しの日本語名に含まれないもの
 * （「エタノール（エチルアルコール）」の「エタノール」は出さない）を、上限まで
 */
export function listedAliases({ nameJa, aliases }: ListedIngredient, matched: readonly string[] = []): { names: string[]; more: boolean } {
  const heading = ingredientSearchKey(nameJa);
  const japanese = aliases.filter((a) => /[ぁ-ゖァ-ヺ一-龠]/.test(a) && !heading.includes(ingredientSearchKey(a)));
  const all = [...new Set([...matched, ...japanese])];
  return { names: all.slice(0, MAX_LISTED_ALIASES), more: all.length > MAX_LISTED_ALIASES };
}

export interface IngredientMatch extends ListedIngredient {
  /** 検索に当たった、成分表示での名前 */
  matchedNames: string[];
}

/** 検索に当たった成分だけの一覧（当たりの無い種類は出さない）。検索する文字が無ければ全部 */
export function filterIngredientGroups(
  groups: readonly ListedGroup[],
  query: string
): (Omit<ListedGroup, 'ingredients'> & { ingredients: IngredientMatch[] })[] {
  const key = ingredientSearchKey(query);
  return groups
    .map((group) => ({
      ...group,
      ingredients: group.ingredients.flatMap((i) => {
        const match = key ? matchOf(i, key) : { names: [] };
        return match ? [{ ...i, matchedNames: match.names }] : [];
      }),
    }))
    .filter((group) => group.ingredients.length > 0);
}
