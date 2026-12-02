import { Product } from '../types';
import { isSameProduct } from './product-identity';
import { isUnspecifiedSize, SizeOption, sizeOption, sizeOptionKey } from './size-option';

/** カード1枚あたりに見る候補の数（onePerProductWithSizes） */
const SCAN_PER_CARD = 4;

/**
 * 別々のサイトで調べた同じ製品（isSameProduct：JAN コード、ブランドと名前の表記ゆれ、全成分）を1枚のカードにまとめる。
 * 容量・詰替用の違う写しは、残した製品の sizeVariants に入れてカードで選べるようにする（docs/plans/duplicate-product-cards.md）。
 *
 * - 並びは、その製品が最初に出た位置
 * - 残すのは max 件まで。見るのは先頭の max × SCAN_PER_CARD 件だけで、比べるのは各まとまりの最初の製品とだけ
 *   （チャットの答えを作るたびに呼ぶ。名前の広い検索では候補が数百になるので、Workers の CPU の上限を超えないように。
 *   同じ製品の写しは名前が近いので、並びでも近くにある）
 * - 同じ容量の写しは1つにし、全成分を確かめた写しがあればそちらを出す
 */
export function onePerProductWithSizes(
  products: readonly Product[],
  isVerified: (p: Product) => boolean,
  max: number
): Product[] {
  const groups: Product[][] = [];
  for (const p of products.slice(0, max * SCAN_PER_CARD)) {
    const group = groups.find((g) => isSameProduct(g[0], p));
    if (group) group.push(p);
    else if (groups.length < max) groups.push([p]);
  }
  return groups.map((copies) => withSizeVariants(copies, isVerified));
}

/** ふつうの品（本体で、大容量・ミニサイズではない）。カードには、まずこれを出す */
const isPlainItem = (p: Product) => {
  const option = sizeOption(p.name);
  return !option.refill && !option.tier;
};

/**
 * まとまりの中の、容量・詰替用ごとの写し。ふつうの品を先にした並びで、最初に全成分を確かめた写しを表に出し、
 * ほかの容量を sizeVariants にする
 */
function withSizeVariants(copies: Product[], isVerified: (p: Product) => boolean): Product {
  const byOption = [...sizeOptionsOf(copies).values()].map((same) => same.find(isVerified) ?? same[0]);
  const options = [...byOption.filter(isPlainItem), ...byOption.filter((p) => !isPlainItem(p))];
  const shown = options.find(isVerified) ?? options[0];
  const others = options.filter((o) => o !== shown);
  return others.length > 0 ? { ...shown, sizeVariants: others } : shown;
}

/**
 * 写しを容量・詰替用ごとに分ける（出た順）。容量の分からない写し（「潤浸保湿 泡洗顔料」）は、同じ本体・詰替用の、
 * 大きさの語の無い容量の写し（「極潤ヒアルロン液 / 170ml」）があれば同じものとみなす。無ければ、それだけで1つ
 */
function sizeOptionsOf(copies: Product[]): Map<string, Product[]> {
  const read = copies.map((p) => ({ product: p, option: sizeOption(p.name) }));
  const keyOf = (option: SizeOption) => {
    if (!isUnspecifiedSize(option)) return sizeOptionKey(option);
    const plainSized = read.find((r) => r.option.refill === option.refill && r.option.size && !r.option.tier);
    return sizeOptionKey(plainSized?.option ?? option);
  };
  const byKey = new Map<string, Product[]>();
  for (const { product, option } of read) {
    const key = keyOf(option);
    byKey.set(key, [...(byKey.get(key) ?? []), product]);
  }
  return byKey;
}
