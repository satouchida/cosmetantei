import 'server-only';
import { KNOWN_INGREDIENTS } from './data/ingredients-db';
import type { IngredientCategory, KnownIngredient } from './types';

/**
 * 成分図鑑（/ingredients・/ingredients/[id]）と sitemap の元。公開するページは、出典と照合した成分DB（ingredients-db.ts）だけから作る。
 * Exa・楽天・Yahoo!・Open Beauty Facts から取得して保存した製品の成分からは作らない（各社の規約・ODbL。cosmetantei-docs の kb/decisions.md）
 */

/** 図鑑の見出し。uv_filter には酸化チタン・酸化亜鉛（散乱剤）も入っている */
const CATEGORY_HEADINGS: [IngredientCategory, string][] = [
  ['preservative', '防腐剤'],
  ['drying_alcohol', '揮発性アルコール'],
  ['fragrance', '香料'],
  ['essential_oil', '精油・植物由来の香り成分'],
  ['sulfate', '洗浄成分（硫酸系）'],
  ['uv_filter', '紫外線吸収剤・散乱剤'],
  ['potent_active', 'アクティブ成分'],
  ['moisturizer', '保湿成分'],
  ['barrier_support', 'うるおいを保つ成分'],
  ['soothing', '肌を整える成分'],
  ['other', 'その他の成分'],
];

export interface IngredientGroup {
  category: IngredientCategory;
  heading: string;
  ingredients: KnownIngredient[];
}

/** 種類ごとにまとめた全成分（成分の無い種類は出さない） */
export function ingredientGroups(): IngredientGroup[] {
  return CATEGORY_HEADINGS.map(([category, heading]) => ({
    category,
    heading,
    ingredients: KNOWN_INGREDIENTS.filter((i) => i.category === category),
  })).filter((group) => group.ingredients.length > 0);
}

export function categoryHeading(category: IngredientCategory): string {
  return CATEGORY_HEADINGS.find(([c]) => c === category)?.[1] ?? 'その他の成分';
}

export function ingredientById(id: string): KnownIngredient | undefined {
  return KNOWN_INGREDIENTS.find((i) => i.id === id);
}

export const ingredientPath = (id: string): string => `/ingredients/${id}`;

/** 成分表示での名前。見出しの日本語名・英語名と同じもの（大文字・小文字の違いだけのものも）は除く */
export function labelNames({ nameJa, nameEn, aliases }: KnownIngredient): string[] {
  const seen = new Set([nameJa.toLowerCase(), nameEn.toLowerCase()]);
  return aliases.filter((alias) => {
    const key = alias.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** いちばん新しい照合日（一覧のページの更新日） */
export function latestReviewDate(): string {
  return KNOWN_INGREDIENTS.reduce((latest, i) => (i.reviewedAt && i.reviewedAt > latest ? i.reviewedAt : latest), '');
}

/** 検索結果・SNS のカードに出す説明。文の途中では切らない（最初の文は長くても全部入れる） */
const MAX_DESCRIPTION_LENGTH = 120;
export function ingredientDescription({ nameJa, nameEn, reasonJa }: KnownIngredient): string {
  let text = `${nameJa}（${nameEn}）：`;
  for (const [index, sentence] of (reasonJa.match(/[^。]+。?/g) ?? []).entries()) {
    if (index > 0 && text.length + sentence.length > MAX_DESCRIPTION_LENGTH) break;
    text += sentence;
  }
  return text;
}
