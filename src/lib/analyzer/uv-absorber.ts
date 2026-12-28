import { KNOWN_INGREDIENTS } from '../data/ingredients-db';
import { KnownIngredient } from '../types';
import { abbreviateIngredientName, normalizeIngredientName } from '../utils/ingredient-name';
import { findMatchingKnownIngredient } from './ingredient-match';
import { findStandardEntry } from './jp-standards';

/**
 * 紫外線散乱剤（酸化チタン・酸化亜鉛）。成分DBでは紫外線吸収剤と同じ uv_filter だが、「ノンケミカル」の日焼け止めに使う。
 * 「紫外線吸収剤不使用」「ノンケミカル」で避けるのは、それ以外の uv_filter（docs/plans/shop-search-reach.md「Step 2」）
 */
export const UV_SCATTERERS: readonly string[] = ['titanium_dioxide', 'zinc_oxide'];

const isKnownAbsorber = (k: Pick<KnownIngredient, 'id' | 'category'>) => k.category === 'uv_filter' && !UV_SCATTERERS.includes(k.id);

/** 成分DBの紫外線吸収剤 */
export const UV_ABSORBERS: readonly KnownIngredient[] = KNOWN_INGREDIENTS.filter(isKnownAbsorber);

/**
 * 紫外線吸収剤かもしれない名前（正規化した名前）。成分DBの紫外線吸収剤と、化粧品基準の別表第4の名前・別名はどれもこの語を含む
 * （テスト 340）。含まない名前は照合しない（照合は1成分ずつ重く、保存した製品を読み込むたびにすべての成分を見るため）
 */
const MAY_BE_UV_ABSORBER =
  /ベンゾフェノン|ベンゾイル|オキシベンゾン|benzophenone|benzone|benzoyl|benzoate|安息香酸|benzoicacid|paba|padimate|ケイ皮酸|ケイヒ酸|桂皮酸|cinnam|octinoxate|シノキサート|cinoxate|サリチル酸|サレート|salicylate|salate|オクトクリレン|octocrylene|シアノ|cyano|トリアジン|triazin|トリアゾン|triazone|トリアゾ[リー]ル|triazol|ドロメトリゾール|drometrizole|bemotrizinol|bisoctrizole|マロネート|malonate|ポリシリコーン|polysilicone|カンフル|camphor|イミダゾール|イミダゾリジン|imidazol|ensulizole|sulisobenzone|disulizole|ジスリゾール|ペンタンジオン|pentanedione|フェルラ酸|ferulic|アントラニル酸|anthranilate|meradimate/;

/** 成分DBにも別表第4にも無い書き方の紫外線吸収剤（海外の製品に多い物を含む） */
const OTHER_UV_ABSORBER =
  /オキシベンゾン|ベンゾフェノン\d|benzophenone\d|メトキシケイ[皮ヒ]酸|methoxycinnamate|ベンジリデンカンフル|benzylidenecamphor|ジメチルpaba|dimethylpaba|ジスリゾール|disulizole|ブタミドトリアゾン|butamidotriazone|ジフェニルトリアジン|diphenyltriazine|ジベンズイミダゾール|dibenzimidazole|シクロヘキセニリデン|cyclohexenylidene|アントラニル酸メンチル|menthylanthranilate|meradimate|サリチル酸tea|(?:tea|trolamine|triethanolamine)salicylate/;

/**
 * 成分表示の名前が紫外線吸収剤か。成分DBの項目だけでなく、化粧品基準の別表第4（紫外線吸収剤の一覧）の名前も見る
 * （成分DBに無い吸収剤の入った製品に「紫外線吸収剤フリー」と出さないため）。紫外線散乱剤は含めない
 */
export function isUvAbsorberName(raw: string): boolean {
  const norm = normalizeIngredientName(raw);
  if (!MAY_BE_UV_ABSORBER.test(norm)) return false;
  const known = findMatchingKnownIngredient(raw);
  if (known && isKnownAbsorber(known)) return true;
  return !!findStandardEntry(norm, abbreviateIngredientName(norm))?.table.startsWith('別表第4') || OTHER_UV_ABSORBER.test(norm);
}

/** 避ける成分の ID が、成分DBの紫外線吸収剤をすべて含むか（「ノンケミカル」「紫外線吸収剤フリー」の依頼） */
export function coversUvAbsorbers(ids: ReadonlySet<string>): boolean {
  return UV_ABSORBERS.every((k) => ids.has(k.id));
}
