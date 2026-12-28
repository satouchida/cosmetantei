import { KNOWN_INGREDIENTS } from '../data/ingredients-db';
import { AnalyzedIngredient, KnownIngredient } from '../types';
import { abbreviateIngredientName, foldHangulSpelling, hasHangul, normalizeIngredientName } from '../utils/ingredient-name';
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
  /オキシベンゾン|ベンゾフェノン|benzophenone|メトキシケイ[皮ヒ]酸|methoxycinnamate|ジイソプロピルケイ[皮ヒ]酸|diisopropylcinnamate|ベンジリデンカンフル|benzylidenecamphor|ジメチルpaba|dimethylpaba|(?:エチル|プロピル|グリセリル|ethyl|propyl|glyceryl|peg25)paba|ジメチルアミノ安息香酸|dimethylaminobenzoate|オクチルトリアゾン|octyltriazone|ジメトキシベンジリデンジオキソイミダゾリジン|dimethoxybenzylidenedioxoimidazolidine|ジメトキシフェニル.*ペンタンジオン|dimethoxyphenyl.*pentanedione|ジスリゾール|disulizole|ブタミドトリアゾン|butamidotriazone|ジフェニルトリアジン|diphenyltriazine|ジベンズイミダゾール|dibenzimidazole|シクロヘキセニリデン|cyclohexenylidene|アントラニル酸メンチル|menthylanthranilate|meradimate|サリチル酸tea|(?:tea|trolamine|triethanolamine)salicylate/;

/** 韓国語の紫外線吸収剤のうち、成分DBに無いもの（つづりをそろえた形。foldHangulSpelling） */
const OTHER_UV_ABSORBER_KO =
  /벤조페논|옥시벤존|호모살레이트|트롤아민살리실레이트|메톡시신나메이트|시녹세이트|파바$|캠퍼설포닉|벤질리덴캠퍼|벤조트리아졸릴|벤즈이미다졸|부타미도트리아존|바이페닐트리아진|디벤조일메탄/;

/**
 * 成分表示の名前が紫外線吸収剤か。成分DBの項目だけでなく、化粧品基準の別表第4（紫外線吸収剤の一覧）の名前も見る
 * （成分DBに無い吸収剤の入った製品に「紫外線吸収剤フリー」と出さないため）。紫外線散乱剤は含めない
 */
export function isUvAbsorberName(raw: string): boolean {
  const norm = normalizeIngredientName(raw);
  if (hasHangul(norm)) {
    const known = findMatchingKnownIngredient(raw);
    return (!!known && isKnownAbsorber(known)) || OTHER_UV_ABSORBER_KO.test(foldHangulSpelling(norm));
  }
  if (!MAY_BE_UV_ABSORBER.test(norm)) return false;
  const known = findMatchingKnownIngredient(raw);
  if (known && isKnownAbsorber(known)) return true;
  return !!findStandardEntry(norm, abbreviateIngredientName(norm))?.table.startsWith('別表第4') || OTHER_UV_ABSORBER.test(norm);
}

/** フェルラ酸：別表第4に載っているが、化粧品では酸化防止剤としてもよく使われる */
const FERULIC_ACID = /^(?:フェルラ酸|ferulicacid)$/;

/**
 * 名前のルール（ingredient-rules.ts）で「紫外線吸収剤」と評価する名前か。フェルラ酸だけの美容液を「紫外線吸収剤が入っている」と
 * 言わないよう、フェルラ酸は酸化防止剤の評価のままにする（「紫外線吸収剤フリー」の印は、これまで通り付けない。isUvAbsorberName）
 */
export function isRatedAsUvAbsorber(name: string): boolean {
  return isUvAbsorberName(name) && !FERULIC_ACID.test(normalizeIngredientName(name));
}

/**
 * 分析した成分に紫外線吸収剤があるか（総合判定・要約・代わりの商品で同じものを使う）。紫外線散乱剤（酸化チタン・酸化亜鉛）は同じ
 * uv_filter だが「刺激の報告が少ない」なので入らない。表示指定成分で引き上げただけの成分も数えない
 */
export function hasUvAbsorber(ingredients: readonly AnalyzedIngredient[]): boolean {
  return ingredients.some((i) => i.category === 'uv_filter' && !i.raisedForLabel && i.riskLevel !== 'safe' && i.riskLevel !== 'unknown');
}

/** 避ける成分の ID が、成分DBの紫外線吸収剤をすべて含むか（「ノンケミカル」「紫外線吸収剤フリー」の依頼） */
export function coversUvAbsorbers(ids: ReadonlySet<string>): boolean {
  return UV_ABSORBERS.every((k) => ids.has(k.id));
}
