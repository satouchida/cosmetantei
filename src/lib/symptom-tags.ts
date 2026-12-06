import type { Product, UserRoutineState } from './types';
import { isSampleProduct } from './sample-routine';

/**
 * 肌荒れしたコスメのメモ（どうなったか）。リストと同じく、この画面の中だけで使う：
 * サーバー・Analytics Engine・共有リンク・保存する画像には入れない（docs/plans/symptom-tags.md）。
 * 診断ではなくメモ。タグと成分を結びつける文は書かない
 */
export const SYMPTOM_TAGS = [
  { id: 'tingle_red', label: 'ピリピリ・赤み' },
  { id: 'dry_tight', label: '乾燥・つっぱり' },
  { id: 'pores_bumps', label: '毛穴・ポツポツ' },
] as const;

export type SymptomTag = (typeof SYMPTOM_TAGS)[number]['id'];

/** 製品 ID ごとのタグ（Map なので、製品 ID が constructor などでもオブジェクトの既定の値と混ざらない） */
export type SymptomTags = ReadonlyMap<string, readonly SymptomTag[]>;

export const NO_SYMPTOMS: SymptomTags = new Map();

/** 製品のタグ（付いていなければ空） */
export function symptomsOf(tags: SymptomTags, productId: string): readonly SymptomTag[] {
  return tags.get(productId) ?? [];
}

/** タグを付ける・外す。並びはいつも SYMPTOM_TAGS の順。タグが無くなった製品は消す */
export function toggleSymptom(tags: SymptomTags, productId: string, tag: SymptomTag): SymptomTags {
  const current = symptomsOf(tags, productId);
  const next = SYMPTOM_TAGS.map((t) => t.id).filter((id) => (id === tag ? !current.includes(id) : current.includes(id)));
  const result = new Map(tags);
  if (next.length > 0) result.set(productId, next);
  else result.delete(productId);
  return result;
}

/**
 * リストにある製品のタグだけを残す（リストから外れた製品のメモは消す。同じ製品をもう一度追加しても、前のメモは出さない）。
 * 何も消えないときは同じ Map を返す（再描画しない）
 */
export function keepSymptomsOf(tags: SymptomTags, products: readonly Pick<Product, 'id'>[]): SymptomTags {
  const ids = new Set(products.map((p) => p.id));
  if ([...tags.keys()].every((id) => ids.has(id))) return tags;
  return new Map([...tags].filter(([id]) => ids.has(id)));
}

export interface SymptomComparison {
  tag: SymptomTag;
  label: string;
  /** そのタグを付けた製品（リストの順） */
  products: Product[];
}

/**
 * タグで絞った比較の候補：タグを付けた製品が1点以上で、リストの一部だけのとき（全部なら、ふつうの比較と同じ）。
 * サンプルの製品にはタグを付けない
 */
export function symptomComparisons(badProducts: readonly Product[], tags: SymptomTags): SymptomComparison[] {
  return SYMPTOM_TAGS.flatMap(({ id, label }) => {
    const products = badProducts.filter((p) => !isSampleProduct(p) && symptomsOf(tags, p.id).includes(id));
    return products.length > 0 && products.length < badProducts.length ? [{ tag: id, label, products }] : [];
  });
}

/**
 * タグで絞った比較で送る比較リスト：肌荒れしたコスメをその製品だけにする（使えるコスメはそのまま）。
 * もう一度送るときもその時のリストから同じ製品だけ（消した製品は送らない。全部の製品に広げない）。タグは入れない
 */
export function narrowedRoutine(routine: UserRoutineState, productIds: readonly string[]): UserRoutineState {
  const ids = new Set(productIds);
  return { ...routine, badProducts: routine.badProducts.filter((p) => ids.has(p.id)) };
}
