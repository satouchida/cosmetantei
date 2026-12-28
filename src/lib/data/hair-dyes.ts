import { normalizeIngredientName } from '../utils/ingredient-name';

/**
 * 酸化染毛剤（ヘアカラー）の染料の名前。「パラフェニレンジアミン硫酸塩」「硫酸パラフェニレンジアミン」
 * 「塩酸2,4-ジアミノフェノキシエタノール」のように塩の書き方が多く、名前の「硫酸」「フェノキシエタノール」から洗浄成分・防腐剤と
 * 取り違えていたので、塩の部分を外した名前で見分ける
 */

/** かぶれの報告が特に多い染料（成分DBの hair_dye_ppd） */
const PPD_NAMES = ['パラフェニレンジアミン', 'p-フェニレンジアミン', 'トルエン-2,5-ジアミン', 'p-phenylenediamine', 'toluene-2,5-diamine'];

/** ほかの染料（成分DBの hair_dye_intermediates）。どれも告示第332号（表示指定成分）にある成分 */
const INTERMEDIATE_NAMES = [
  '2-アミノ-4-ニトロフェノール',
  '2-アミノ-5-ニトロフェノール',
  'オルトアミノフェノール',
  '2,4-ジアミノフェノキシエタノール',
  '2,4-diaminophenoxyethanol',
  '2,4-ジアミノフェノール',
  '2,6-ジアミノピリジン',
  'トルエン-3,4-ジアミン',
  'ニトロパラフェニレンジアミン',
  'パラアミノオルトクレゾール',
  '5-アミノオルトクレゾール',
  'パラアミノフェノール',
  'パラニトロオルトフェニレンジアミン',
  'パラメチルアミノフェノール',
  '5-(2-ヒドロキシエチルアミノ)-2-メチルフェノール',
  'メタアミノフェノール',
  'メタフェニレンジアミン',
  'N-フェニルパラフェニレンジアミン',
  'パラアミノジフェニルアミン',
  'オルトクロルパラフェニレンジアミン',
  'パラニトロメタフェニレンジアミン',
  "4,4'-ジアミノジフェニルアミン",
  // 同じ物質の2つの名前
  "2,2'-[(4-アミノフェニル)イミノ]ビスエタノール",
  'N,N-ビス(2-ヒドロキシエチル)-p-フェニレンジアミン',
];

/** 塩の書き方（前の「塩酸」「硫酸」「酢酸」、後ろの「塩酸塩」「硫酸塩」「HCl」「sulfate」）。正規化した名前に対して */
const SALT_BEFORE = /^(塩酸|硫酸|酢酸)/;
const SALT_AFTER = /(塩酸塩|硫酸塩|\d?hcl|sulfate|hydrochloride)$/;

/** 告示の位置番号の中点（「2・4-」）は正規化で外れるので、カンマ・角括弧・プライムも外してそろえる */
const keyOf = (name: string) => normalizeIngredientName(name).replace(/[,、'’′[\]]/g, '');
const baseOf = (norm: string) => keyOf(norm).replace(SALT_BEFORE, '').replace(SALT_AFTER, '');

const PPD = new Set(PPD_NAMES.map(baseOf));
const INTERMEDIATES = new Set(INTERMEDIATE_NAMES.map(baseOf));

/** 正規化した名前が酸化染毛剤の染料なら、成分DBの項目の ID */
export function hairDyeIdOf(norm: string): 'hair_dye_ppd' | 'hair_dye_intermediates' | undefined {
  const base = baseOf(norm);
  if (PPD.has(base)) return 'hair_dye_ppd';
  return INTERMEDIATES.has(base) ? 'hair_dye_intermediates' : undefined;
}
