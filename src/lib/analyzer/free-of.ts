import { Product } from '../types';
import { hasHangul, normalizeIngredientName } from '../utils/ingredient-name';
import { canonicalIngredientByName } from './canonical-ingredient';
import { findMatchingKnownIngredient, isPlaceholderIngredient, labelIngredients } from './ingredient-match';
import { isUvAbsorberName } from './uv-absorber';

export type FreeOfFlags = Pick<Product, 'fragranceFree' | 'alcoholFree' | 'uvAbsorberFree'>;

/**
 * 印の付け方の版。どの名前を香料・揮発性アルコールとみなすか（下の MAY_BE_FRAGRANCE_OR_ALCOHOL、成分DBの「香料」と
 * drying_alcohol の項目、紫外線吸収剤の見分け方（uv-absorber.ts）、成分の照合の仕方、「他 n成分」の扱い）を変えたら上げる。保存した製品の一覧（KV）の項目は、書くときに
 * 付けた印とこの版を持ち、版が同じ項目は読み込むときに付け直さない（src/lib/data/cosmetics-db.ts。テスト 315 が、
 * 成分DBの項目を変えたのに版を上げていないと知らせる）。label-parser.ts の LABEL_FORMAT と同じ考え方
 * 1: 2026-12-19 一覧に印の版を持たせ始めた
 * 2: 2026-12-28 「紫外線吸収剤フリー」の印（uvAbsorberFree）を足した
 * 3: 2026-12-28 韓国語の名前（「향료」「에탄올」「호모살레이트」）も照合する（それまでは「無香料」などの印が付いた）。対訳の無い韓国語の名前があれば「含まない」としない
 * 4: 2026-12-28 「紫外線吸収剤フリー」の印で、ジイソプロピルケイヒ酸メチル・オクチルトリアゾン・エチルPABA なども紫外線吸収剤と見分ける
 * 5: 2026-12-28 「ブトキシエタノール」「ジイソプロパノールアミン」「フェノキシイソプロパノール」などを揮発性アルコールとみなさない
 */
export const FREE_OF_FORMAT = 5;

/** 全成分が分からない製品には印を付けない（成分の無い製品・AI の推定に「無香料」と出さない） */
const NO_FLAGS: FreeOfFlags = { fragranceFree: undefined, alcoholFree: undefined, uvAbsorberFree: undefined };

/**
 * カードの「無香料」「アルコールフリー」「紫外線吸収剤フリー」の印。全成分の表示を成分DBで照合して決める（代わりの商品の確認と同じ照合）。
 * 香料は「香料」「Parfum」「Fragrance」等、アルコールは成分DBの揮発性アルコール（drying_alcohol：「エタノール」「変性アルコール」
 * 「Alcohol Denat.」「イソプロパノール」等。フェノキシエタノール・エタノールアミン類・セテアリルアルコールなどの高級アルコールは含めない）。医薬部外品の有効成分も見る。
 * 紫外線吸収剤は成分DBと化粧品基準の別表第4の名前（紫外線散乱剤の酸化チタン・酸化亜鉛は含めない）。
 * 製品を作るとき（Open Beauty Facts・Web のページ・お店の説明・入力した成分表示）と、保存した製品を読み込むときに付ける
 * （Web のページ・お店の製品は、印を持たずに保存されていた）
 */
export function freeOfFlags(product: Product): FreeOfFlags {
  if (
    product.isEstimatedFromMarketplaces ||
    product.ingredientSource === 'ai_estimate' ||
    product.ingredients.length === 0 ||
    product.ingredients.some(isPlaceholderIngredient)
  ) {
    return NO_FLAGS;
  }
  let hasFragrance = false;
  let hasAlcohol = false;
  // 韓国語の名前のうち、成分DBにも対訳にも無いもの。香料・アルコール・紫外線吸収剤かもしれないので「含まない」と言わない
  let hasUnreadName = false;
  let hasUvAbsorber = false;
  for (const { raw } of labelIngredients(product)) {
    hasUvAbsorber ||= isUvAbsorberName(raw);
    const norm = normalizeIngredientName(raw);
    if (!MAY_BE_FRAGRANCE_OR_ALCOHOL.test(norm)) continue;
    const known = findMatchingKnownIngredient(raw);
    if (!known && hasHangul(norm) && !canonicalIngredientByName(norm)) hasUnreadName = true;
    if (known?.id === 'fragrance') hasFragrance = true;
    if (known?.category === 'drying_alcohol') hasAlcohol = true;
  }
  // 「他 n成分」（名前の書かれていない成分）がある表示では、含まないとは言えない。含むことは分かる
  const free = (has: boolean) => (has ? false : hasUnreadName || (product.undisclosedIngredientCount ?? 0) > 0 ? undefined : true);
  return { fragranceFree: free(hasFragrance), alcoholFree: free(hasAlcohol), uvAbsorberFree: free(hasUvAbsorber) };
}

/**
 * 成分DBの「香料」と揮発性アルコール（drying_alcohol）の項目に一致しうる名前（正規化した名前。項目の名前・別名はどれもこの語を
 * 含む。韓国語の名前は数が少ないので、すべて照合する。src/lib/data/ingredients-db.ts。テスト 274 で、どの名前・別名も印を外すことを確かめる）。これを含まない名前は照合しない（照合は1成分ずつ重く、保存した製品 300 件を
 * 読み込むたびにすべての成分を照合すると 1 秒近くかかる）
 */
const MAY_BE_FRAGRANCE_OR_ALCOHOL =
  /香料|fragrance|parfum|flavor|フレグランス|パルファム|エタノール|アルコール|alcohol|ethanol|イソプロパノール|perfume|isopropanol|[가-힣]/;

/** 製品に印を付け直す */
export function withFreeOfFlags(product: Product): Product {
  return { ...product, ...freeOfFlags(product) };
}
