import { INGREDIENT_CANON } from '../data/ingredient-canon';
import { abbreviateIngredientName, foldHangulSpelling, hasHangul, normalizeIngredientName } from '../utils/ingredient-name';

/** 言語によらない成分の1項目（src/lib/data/ingredient-canon.ts の1行） */
export interface CanonicalIngredient {
  /** 言語によらない ID（正規化した INCI 名） */
  id: string;
  /** 評価に使う日本の表示名称（元の表記） */
  nameJa: string;
  /** すべての言語の名前（元の表記） */
  names: string[];
}

/** 対訳の表を読む（1行の形が違えば例外。テスト 347 が全行を読む） */
export function parseCanon(table: string): CanonicalIngredient[] {
  return table
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => {
      const [ja, en, ko] = line.split(' ; ').map((names) => names.split('|').map((n) => n.trim()).filter(Boolean));
      if (!ja?.length || !en?.length || !ko?.length) throw new Error(`Bad canon line: ${line}`);
      return { id: normalizeIngredientName(en[0]), nameJa: ja[0], names: [...ja, ...en, ...ko] };
    });
}

/** 照合に使う形：韓国語は新旧のつづり、日本語は簡略名（Na/ナトリウム 等）をそろえる */
function lookupKey(norm: string): string {
  return hasHangul(norm) ? foldHangulSpelling(norm) : abbreviateIngredientName(norm);
}

/** 照合用の表。アイソレートごとに1回だけ作る（ingredient-match.ts の knownNameIndex と同じ考え方） */
let index: Map<string, CanonicalIngredient> | undefined;
function canonIndex(): Map<string, CanonicalIngredient> {
  if (!index) {
    index = new Map();
    for (const item of parseCanon(INGREDIENT_CANON)) {
      for (const name of item.names) {
        const key = lookupKey(normalizeIngredientName(name));
        if (!index.has(key)) index.set(key, item);
      }
    }
  }
  return index;
}

/** ハングルの名前と英語の名前を並べた表記（「글리세린 (Glycerin)」「Glycerin/글리세린」を正規化したもの） */
const HANGUL_THEN_LATIN = /^([^a-z]*[가-힣])([a-z][^가-힣]*)$/;
const LATIN_THEN_HANGUL = /^([^가-힣]*[a-z.])([가-힣][^a-z]*)$/;

/** 名前の後ろの配合量（「Niacinamide 4%」「변성알코올(5%)」「20,000ppm」を正規化したもの） */
const TRAILING_AMOUNT = /[\d.,]{1,10}(%|ppm|ppb)$/;

/**
 * 配合量を除いた名前で探す。正規化で空白が消え、名前の終わりの数字と配合量の境目が分からない（「Polysorbate 20 1%」は
 * 「polysorbate201%」）ので、数字を多く残した名前から順に試す
 */
function withoutAmount(norm: string, byName: Map<string, CanonicalIngredient>): CanonicalIngredient | undefined {
  const amount = TRAILING_AMOUNT.exec(norm);
  if (!amount) return undefined;
  for (let end = norm.length - amount[1].length - 1; end >= amount.index; end--) {
    const found = byName.get(lookupKey(norm.slice(0, end)));
    if (found) return found;
  }
  return undefined;
}

/** 正規化した名前から、言語によらない成分を探す。配合量は除く。2つの言語を並べた表記は、どちらも同じ成分のときだけ */
export function canonicalIngredientByName(norm: string): CanonicalIngredient | undefined {
  if (!norm) return undefined;
  const byName = canonIndex();
  const found = byName.get(lookupKey(norm)) ?? withoutAmount(norm, byName);
  if (found || !hasHangul(norm)) return found;
  const pair = HANGUL_THEN_LATIN.exec(norm) ?? LATIN_THEN_HANGUL.exec(norm);
  if (!pair) return undefined;
  const first = byName.get(lookupKey(pair[1]));
  return first && first === byName.get(lookupKey(pair[2])) ? first : undefined;
}

const JAPANESE = /[ぁ-んァ-ヶ一-龠]/;

/**
 * 英語・韓国語の成分名を評価するときに使う、日本の表示名称。評価は日本語の名前で1か所（成分DB・ルール）に書いてあるので、
 * 同じ成分はどの言語でも同じ評価になる。日本語の名前・対訳の無い名前は undefined（そのまま評価する）
 */
export function japaneseNameFor(norm: string): string | undefined {
  if (JAPANESE.test(norm)) return undefined;
  const found = canonicalIngredientByName(norm);
  return found && normalizeIngredientName(found.nameJa) !== norm ? found.nameJa : undefined;
}

/** 日本語の名前で書かれた表（化粧品基準・表示指定成分）を引くための、正規化した名前。対訳のある英語・韓国語の名前は日本の表示名称にする */
export function japaneseKey(rawName: string): string {
  const norm = normalizeIngredientName(rawName);
  const nameJa = japaneseNameFor(norm);
  return nameJa ? normalizeIngredientName(nameJa) : norm;
}
