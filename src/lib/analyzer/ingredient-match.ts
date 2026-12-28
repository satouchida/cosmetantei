import 'server-only';
import { KNOWN_INGREDIENTS } from '../data/ingredients-db';
import { hairDyeIdOf } from '../data/hair-dyes';
import { isSyntheticOrganicCiNumber, tarDyeOf, tarDyeOfCi } from '../data/tar-dyes';
import { BoundedCache } from '../utils/bounded-cache';
import { abbreviateIngredientName, foldHangulSpelling, hasHangul, normalizeIngredientName } from '../utils/ingredient-name';
import { isPlaceholderIngredient } from '../listed-ingredients';
import { ordinaryIngredients, quasiDrugActives } from '../quasi-drug';
import { KnownIngredient, Product } from '../types';
import { canonicalIngredientByName, japaneseNameFor } from './canonical-ingredient';

/**
 * 既知DBの名称・別名を正規化したもの。照合のたびに作らない（作り直すと、保存済みの製品の全成分を照合する
 * 代わりの製品探しで CPU 時間が Workers の上限を超える。docs/plans/ingredient-match-cpu.md）
 */
export interface KnownNames {
  /** 正規化した成分名・英語名・別名 → その名前を持つ、辞書の順で最初の成分 */
  byName: Map<string, KnownIngredient>;
  /** 辞書の順の成分と、その別名を正規化したもの（部分一致用）・簡略形（簡略名の照合用） */
  entries: { item: KnownIngredient; aliases: string[]; abbreviated: Set<string> }[];
}

/** 成分の一覧から照合用の名前を作る（同じ名前を持つ成分が複数あれば、一覧で先の成分） */
export function buildKnownNames(items: readonly KnownIngredient[]): KnownNames {
  const byName = new Map<string, KnownIngredient>();
  const entries = items.map((item) => {
    const names = [item.nameJa, item.nameEn, ...item.aliases].map(normalizeIngredientName);
    for (const name of names) if (name && !byName.has(name)) byName.set(name, item);
    return {
      item,
      aliases: item.aliases.map(normalizeIngredientName),
      abbreviated: new Set(names.map(abbreviateIngredientName)),
    };
  });
  return { byName, entries };
}

let knownNames: KnownNames | undefined;
function knownNameIndex(): KnownNames {
  knownNames ??= buildKnownNames(KNOWN_INGREDIENTS);
  return knownNames;
}

/**
 * エタノールそのもの（無水エタノール・変性アルコール・alcohol denat. 等）か。
 * セテアリルアルコール等の高級アルコール、ベンジルアルコール、トリエタノールアミンは別の成分
 */
function isEthanolName(norm: string): boolean {
  // エタノールアミン・エタノールアミド（TEA・界面活性剤）は別成分
  if (/エタノールアミ|ethanolamine|ethanolamide/.test(norm)) return false;
  // 「ブトキシエタノール」「メルカプトエタノール」「〜ビスエタノール」は別の溶剤・アルカリ・染料
  if (norm.includes('エタノール')) return hasOccurrenceNotAfter(norm, 'エタノール', /(キシ|アミノ|メルカプト|チオ|フェニル|クロロ|ブロモ|ビス)$/);
  // 先頭一致のみ（セチルアルコール・ベンジルアルコール等の「〜アルコール」を拾わない）
  return (
    /^(sd|変性|無水|含水|醸造|発酵|植物性|エチル)?アルコール/.test(norm) ||
    /^(denatured|sd)?(ethyl)?(alcohol|ethanol)/.test(norm)
  );
}

/** text の中の needle のどれかが、直前が before に一致しない位置にあるか */
function hasOccurrenceNotAfter(text: string, needle: string, before: RegExp): boolean {
  for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + 1)) {
    if (!before.test(text.slice(0, i))) return true;
  }
  return false;
}

/**
 * 部分一致させない成分。名前を含む別成分が多い
 * （ジプロピレングリコール≠PG、エチルヘキシルグリセリン・ポリグリセリン≠グリセリン、次亜硫酸Na≠亜硫酸Na）
 */
const EXACT_MATCH_ONLY = new Set(['propylene_glycol', 'glycerin', 'sulfites', 'rosin_esters']);
/** 部分一致させない成分でも、この修飾語（「植物性」「(PG)」等）を除くと別名に一致すれば同じ成分とみなす */
const QUALIFIER_PATTERN = /植物性|植物由来|天然|濃|vegetable|natural|pg|\d+(\.\d+)?%/g;
/**
 * 酸の名前の後ろに付いてよいもの（塩）。アクティブ成分の酸は、これ以外の名前の一部としては照合しない
 * （「サリチル酸ベンジル」「サリチル酸ヘキシル」などのエステル、「チオグリコール酸〜」「3-O-エチルアスコルビン酸」は別の成分）
 */
const ACID_SALT_SUFFIX = /^(na|2na|3na|k|2k|ca|mg|tea|アンモニウム|ナトリウム|カリウム|カルシウム|マグネシウム)?$/;

/** タール色素の項目の ID。個別の報告がある赤色219号・黄色204号は、その項目に */
function dyeIngredientId(dye: { color: string; number: number }): string {
  return dye.color === '赤' && dye.number === 219 ? 'brilliant_lake_red_r' : dye.color === '黄' && dye.number === 204 ? 'quinoline_yellow_ss' : 'tar_dye';
}

/** 別名が、正規化した名前の一部として一致するか（短い略語・酸のエステル・水酸化物などの誤一致を除く） */
function aliasIsPartOf(item: KnownIngredient, normAlias: string, norm: string): boolean {
  // 3文字未満の略語（pg, bg, bha, aha等）は完全一致のみ
  if (normAlias.length < 3) return false;

  if (norm === normAlias) {
    return true;
  }

  // アクティブ成分の酸（サリチル酸・グリコール酸・アスコルビン酸）は、その酸と塩だけ
  if (item.category === 'potent_active' && /(酸|acid)$/.test(normAlias)) {
    return norm.startsWith(normAlias) && ACID_SALT_SUFFIX.test(norm.slice(normAlias.length));
  }

  // ゲラニルゲラニオールは、香料のゲラニオールとは別の成分
  if (item.id === 'geraniol' && /ゲラニルゲラニオール|geranylgeraniol/.test(norm)) return false;
  // 学名の後にエキス・水・種子油と書いた英語名は、果皮の精油ではない（日本語の「レモン果実エキス」と同じく、ルールの評価にする）
  if (item.id === 'citrus_oils' && /^citrus/.test(norm) && /extract|water$|juice|seedoil$|ferment|filtrate/.test(norm)) return false;

  // 精油・エキス系
  if (item.category === 'essential_oil' && norm.includes(normAlias)) {
    return true;
  }

  // 香料
  if (item.id === 'fragrance' && (norm.includes('香料') || norm.includes('fragrance') || norm.includes('parfum'))) {
    return true;
  }

  // 鉱物油：パラフィンスルホン酸Na などの洗浄成分は油ではない。イソパラフィンは名前で決めず AI が判定する（analyzer/mineral-oil.ts）
  if (item.id === 'mineral_oil' && /イソパラフィン|isoparaffin|スルホン酸|硫酸|sulfon|sulfate/.test(norm)) return false;

  // デオキシアルブチン・ヒドロキシエクトインは別の化合物（アルブチン・エクトインの評価や試験の結果は当てはまらない）
  if ((item.id === 'arbutin' && /デオキシ|deoxy/.test(norm)) || (item.id === 'ectoine' && /ヒドロキシ|hydroxy/.test(norm))) return false;
  // 果汁の発酵液・ろ過物は、果汁そのものの報告（日光での皮膚炎）の対象ではない（ルールの発酵物の評価にする）
  if (item.id === 'citrus_juice' && /発酵|ferment|filtrate|ろ過|培養/.test(norm)) return false;

  // フェノキシイソプロパノール（防腐剤）・ジイソプロパノールアミン（アルカリ剤）は、イソプロパノールではない
  if (item.id === 'isopropanol' && /フェノキシイソプロパノール|イソプロパノールアミ|phenoxyisopropanol|isopropanolami|ゲラニルイソプロパノール/.test(norm)) return false;
  // 有効成分（グリチルリチン酸2K, アラントイン, ナイアシンアミド）
  if (norm.includes(normAlias) && normAlias.length >= 4) {
    // 水酸化亜鉛・過酸化亜鉛・水酸化チタンは紫外線散乱剤の酸化亜鉛・酸化チタンではない
    //（「水酸化Al・酸化チタン」のように、別の所に本物の酸化チタンがあれば一致）
    if ((item.id === 'zinc_oxide' || item.id === 'titanium_dioxide') && !hasOccurrenceNotAfter(norm, normAlias, /[水過]$/)) return false;
    return true;
  }
  return false;
}

/** 正規化した名前が、成分名・英語名・別名のどれかと完全に一致する、辞書の順で最初の成分 */
export function knownIngredientByName(norm: string): KnownIngredient | undefined {
  return norm ? knownNameIndex().byName.get(norm) : undefined;
}

/** 正規化した名前が、この成分（別名は正規化済み）を名前の一部として含むか（部分一致の照合） */
function containsKnownName(item: KnownIngredient, aliases: string[], norm: string): boolean {
  // 「無水エタノール」「変性アルコール」などはエタノールにマッチ（高級アルコール等は除く）
  if (item.id === 'ethanol') return isEthanolName(norm);
  if (EXACT_MATCH_ONLY.has(item.id)) {
    const stripped = norm.replace(QUALIFIER_PATTERN, '');
    return !!stripped && aliases.includes(stripped);
  }
  return aliases.some((alias) => aliasIsPartOf(item, alias, norm));
}

/**
 * 照合の結果（一致しなかったことも null で）を、元の名前ごとに覚える。結果は名前と辞書だけで決まり、
 * 辞書は動いている間は変わらない。同じ成分（水・BG・グリセリン等）は多くの製品に何度も出てくる
 */
const matchCache = new BoundedCache<KnownIngredient | null>(5000);
/** これより長い名前は覚えない（お店の説明文などから来る長い文字列でメモリを使わない。長い名前はまず繰り返されない） */
export const MATCH_CACHE_MAX_NAME_LENGTH = 200;

/**
 * 既知の刺激成分辞書と照合する
 * 誤爆防止（フェノキシエタノールがエタノールにマッチする等のバグを防ぐ）
 */
export function findMatchingKnownIngredient(rawName: string): KnownIngredient | undefined {
  if (rawName.length > MATCH_CACHE_MAX_NAME_LENGTH) return matchKnownIngredient(rawName);
  const cached = matchCache.get(rawName);
  if (cached !== undefined) return cached ?? undefined;
  const found = matchKnownIngredient(rawName);
  matchCache.set(rawName, found ?? null);
  return found;
}

/**
 * 対訳に無い韓国語の名前のうち、成分の種類が名前の形で決まるもの（つづりをそろえた名前）。
 * 「페녹시에탄올」「세틸알코올」「트리에탄올아민」は、エタノールの名前で始まらないので当たらない
 */
function knownIdOfHangul(folded: string): string | undefined {
  if (folded.includes('향료')) return 'fragrance';
  if (/^(변성|무수|발효|식물성|곡물|에틸|sd|에스디)?(알코올|에탄올(?!아민|아미드))/.test(folded)) return 'ethanol';
  if (/파라벤/.test(folded)) return 'parabens';
  if (/^세라(?:마이|미)드/.test(folded)) return 'ceramides';
  // 「적색202호」：韓国の色素の番号は日本の番号と同じ体系。日本の別表に無い番号は、評価しない
  const dye = /^([적황청녹자등갈흑])색(\d+)호/.exec(folded);
  const found = dye && tarDyeOf(`${HANGUL_DYE_COLORS[dye[1]]}色${dye[2]}号`);
  return found ? dyeIngredientId(found) : undefined;
}
const HANGUL_DYE_COLORS: Record<string, string> = { 적: '赤', 황: '黄', 청: '青', 녹: '緑', 자: '紫', 등: '橙', 갈: '褐', 흑: '黒' };

function matchKnownIngredient(rawName: string): KnownIngredient | undefined {
  const norm = normalizeIngredientName(rawName);
  if (!norm) return undefined;
  const { entries } = knownNameIndex();

  // 1. 完全一致（成分名・英語名・別名のどれか。辞書の順で最初の成分）
  const exact = knownIngredientByName(norm);
  if (exact) return exact;

  // 1a. 英語・韓国語の名前で、対訳のあるものは日本の表示名称で照合する（どの言語でも同じ結果にする）
  const nameJa = japaneseNameFor(norm);
  if (nameJa) return matchKnownIngredient(nameJa);
  if (hasHangul(norm)) {
    const id = knownIdOfHangul(foldHangulSpelling(norm));
    if (id) return KNOWN_INGREDIENTS.find((i) => i.id === id);
  }

  // 1b. 簡略名と成分名の違い（POE/ポリオキシエチレン、Na/ナトリウム、2K/ジカリウム 等）を除けば完全一致
  const abbreviated = abbreviateIngredientName(norm);
  const byAbbreviation = entries.find(({ abbreviated: names }) => names.has(abbreviated));
  if (byAbbreviation) return byAbbreviation.item;

  // 色素は名前の形で（src/lib/data/tar-dyes.ts）。個別の報告がある赤色219号・黄色204号は、その項目に
  // CI 番号は、日本化粧品工業会の対応表にある番号ならそのタール色素として
  const dye = tarDyeOf(norm) ?? tarDyeOfCi(norm);
  if (dye) {
    const id = dyeIngredientId(dye);
    return KNOWN_INGREDIENTS.find((i) => i.id === id);
  }
  if (isSyntheticOrganicCiNumber(norm)) return KNOWN_INGREDIENTS.find((i) => i.id === 'synthetic_dye_ci');

  // 加水分解コムギデンプンはタンパク質ではない（加水分解コムギの事例はタンパク質の成分）
  if (/加水分解(コムギ|小麦)(でんぷん|デンプン)|hydrolyzedwheatstarch/.test(norm)) return undefined;

  // 染毛剤の染料（「〜硫酸塩」「2,4-ジアミノフェノキシエタノールHCl」）は、洗浄成分・フェノキシエタノールより先に
  const hairDye = hairDyeIdOf(norm);
  if (hairDye) return KNOWN_INGREDIENTS.find((i) => i.id === hairDye);

  // 2. 特殊ケースの除外ルール
  // 「フェノキシエタノール」は「エタノール」ではない
  const isPhenoxy = norm.includes('フェノキシエタノール') || norm.includes('phenoxyethanol');
  if (isPhenoxy) {
    return KNOWN_INGREDIENTS.find((i) => i.id === 'phenoxyethanol');
  }

  // セラミドに似せた成分（「セラミド機能成分」「ヘキサデシロキシPG〜」）と、糖の付いたセラミドは、「ヒト型セラミド」でも PG でもない（ルールの評価にする）
  if (norm.includes('セラミド機能成分') || norm.includes('ヘキサデシロキシpg') || /^(グルコシル|ガラクトシル)セラミド/.test(norm)) return undefined;

  // 3. 部分一致（短すぎる略語は除外）。辞書の順で最初に一致した成分
  const contained = entries.find(({ item, aliases }) => containsKnownName(item, aliases, norm))?.item;
  if (contained) return contained;

  // 4. 1文字多い・少ないだけの、読み取りの写し間違い（「グリチルリチリン酸ジカリウム」）
  return nearKnownIngredient(norm, knownNameIndex().byName);
}

/** 写し間違いとして比べる名前の長さの下限（短い名前は1文字違いの別の成分が多い） */
const MIN_NEAR_NAME_LENGTH = 8;
/** 名前の頭と終わりのこの文字数の中の違いは比べない（「ジ」「トリ」の付く別の成分、「〜ル」「〜ン」で終わる別の成分） */
const NEAR_NAME_EDGE = 2;

/**
 * 成分DBの名前と、1文字多い・少ないだけ違う名前なら、その成分（docs/plans/ingredient-list-trust.md「Step 4」）。
 * 置き換えは比べない（「ポリソルベート60」と「80」、「グリセリル」と「グリセリン」は別の成分）。数字・英字を含む名前、
 * 名前の頭と終わりの違い、2つ以上の成分に近い名前も使わない。照合の結果は名前ごとに覚えるので、1つの名前で1回だけ
 */
function nearKnownIngredient(norm: string, byName: Map<string, KnownIngredient>): KnownIngredient | undefined {
  if (norm.length < MIN_NEAR_NAME_LENGTH || norm.length > MAX_NEAR_NAME_LENGTH || /[0-9a-z]/.test(norm)) return undefined;
  let found: KnownIngredient | undefined;
  for (const [name, item] of nearNameCandidates(byName)) {
    if (Math.abs(name.length - norm.length) !== 1) continue;
    const [longer, shorter] = name.length > norm.length ? [name, norm] : [norm, name];
    if (!differsByOneInside(longer, shorter)) continue;
    if (found && found !== item) return undefined;
    found = item;
  }
  return found;
}

/** これより長い名前は比べない（成分DBの最も長い名前は55文字。長い文字列で名前の一覧を回さない） */
const MAX_NEAR_NAME_LENGTH = 60;
/** 写し間違いと比べる成分DBの名前（数字・英字の無い名前）。名前の一覧ごとに1回だけ作る */
const nearNames = new WeakMap<Map<string, KnownIngredient>, [string, KnownIngredient][]>();
function nearNameCandidates(byName: Map<string, KnownIngredient>): [string, KnownIngredient][] {
  let list = nearNames.get(byName);
  if (!list) {
    list = [...byName].filter(([name]) => name.length >= MIN_NEAR_NAME_LENGTH - 1 && !/[0-9a-z]/.test(name));
    nearNames.set(byName, list);
  }
  return list;
}

/** longer から、頭と終わりの NEAR_NAME_EDGE 文字より内側の1文字を除くと shorter になるか */
function differsByOneInside(longer: string, shorter: string): boolean {
  let i = 0;
  while (i < shorter.length && longer[i] === shorter[i]) i++;
  return i >= NEAR_NAME_EDGE && i < longer.length - NEAR_NAME_EDGE && longer.slice(i + 1) === shorter.slice(i);
}

export { isPlaceholderIngredient };

/**
 * 製品どうしで同じ成分かを比べるためのキー（言語によらない）：成分DBの項目 → 対訳の成分 → 正規化した名前の順。
 * 対訳の ID には「inci:」を付け、成分DBの ID・正規化した名前と重ならないようにする
 */
export function ingredientIdentity(rawName: string): string {
  const known = findMatchingKnownIngredient(rawName);
  if (known) return known.id;
  const norm = normalizeIngredientName(rawName);
  const canonical = canonicalIngredientByName(norm);
  return canonical ? `inci:${canonical.id}` : norm;
}

/** これより少ない成分の一覧は、どれも成分DBで分かる成分か水のときだけ全成分とみなす */
const MIN_CREDIBLE_ITEMS = 3;
/** 水（成分DBには無いが、いちばん多い基剤。「水、グリセリン」の2成分の製品もある） */
const WATER = /^(?:水|精製水|純水|water|aqua|정제수)$/i;

/**
 * 何が入っていて何が入っていないかを示せる成分の一覧か（docs/plans/ingredient-list-trust.md「Step 1」）。
 * 3成分以上か、どれも成分DBで分かる成分か水（「白色ワセリン」だけの製品、「水、グリセリン」）。Open Beauty Facts の「rice」だけのような一覧は
 * 全成分とみなさない。医薬部外品は有効成分も数える
 */
export function hasCredibleList(product: Pick<Product, 'ingredients' | 'activeIngredientsJa'>): boolean {
  // KV の値は形を確かめずに読むので、文字列でない項目があれば全成分とみなさない（1つの壊れた値で答え全体を止めない）
  const items: unknown[] = [...(product.activeIngredientsJa ?? []), ...(product.ingredients ?? [])];
  if (items.length === 0 || items.some((i) => typeof i !== 'string' || isPlaceholderIngredient(i))) return false;
  return (
    items.length >= MIN_CREDIBLE_ITEMS ||
    (items as string[]).every((i) => WATER.test(i.trim()) || findMatchingKnownIngredient(i) !== undefined)
  );
}

/**
 * 分析する成分。医薬部外品は有効成分も含める。医薬部外品の印が無い製品の有効成分の一覧は、ほかの成分として数える
 * （有効成分の印を付けない。src/lib/quasi-drug.ts）。
 * 有効成分とその他の成分の両方に書かれた成分（業界の自主基準で両方に書く）や重複は1回だけ数える
 */
export function labelIngredients(product: Product): { raw: string; isActive: boolean }[] {
  const seen = new Set<string>();
  const list: { raw: string; isActive: boolean }[] = [];
  const groups: [string[], boolean][] = [
    [quasiDrugActives(product), true],
    [ordinaryIngredients(product), false],
  ];
  for (const [items, isActive] of groups) {
    for (const raw of items) {
      const norm = normalizeIngredientName(raw);
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      list.push({ raw, isActive });
    }
  }
  return list;
}
