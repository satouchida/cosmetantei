import type { Product } from '../types';
import { listingVariant } from './listing-name';

/**
 * 同じ製品の写しの、容量・詰替用の違い（「潤浸保湿 泡洗顔料」と「… 泡洗顔料 大サイズボトル ３００ｍｌ」）。
 * 名前から読む。成分は同じなので1枚のカードにまとめ、カードで選べるようにする（docs/plans/duplicate-product-cards.md）
 */
export interface SizeOption {
  /** 詰替用・つめかえ用・レフィル */
  refill: boolean;
  /** 名前に1つだけ書かれた容量（「300mL」「34g」） */
  size?: string;
  /** 大きさを言う語（「大容量」「大サイズ」→ large、「ミニサイズ」「トライアル」→ small） */
  tier?: 'large' | 'small';
}

const LARGE_WORD = /大容量|大サイズ|ビッグサイズ|ジャンボ|徳用/;
const SMALL_WORD = /ミニサイズ|ミニボトル|トライアル|お試し|携帯用|トラベル/;
const TIER_LABEL = { large: '大容量', small: 'ミニサイズ' } as const;

export function sizeOption(name: string): SizeOption {
  const n = name.normalize('NFKC');
  const { refill, size } = listingVariant(n);
  const tier = LARGE_WORD.test(n) ? 'large' : SMALL_WORD.test(n) ? 'small' : undefined;
  return { refill, ...(size && { size }), ...(tier && { tier }) };
}

/** 容量も大きさの語も無い（「潤浸保湿 泡洗顔料」）。どの容量かは名前から分からない */
export const isUnspecifiedSize = (o: SizeOption): boolean => !o.size && !o.tier;

/** 同じ選択肢かを比べるキー */
export const sizeOptionKey = (o: SizeOption): string => `${o.refill ? 'refill' : 'main'}|${o.tier ?? ''}|${o.size ?? ''}`;

/**
 * カードの選択肢の名前（「大容量 300mL」「詰替用 130mL」）。容量の分からない本体は、ほかの本体の容量があれば
 * 「通常サイズ」、ほかが詰替用だけなら「本体」
 */
export function sizeOptionLabels(names: readonly string[]): string[] {
  const options = names.map(sizeOption);
  const otherMainSizes = options.some((o) => !o.refill && !isUnspecifiedSize(o));
  return options.map((o) => {
    const label = [o.refill && '詰替用', o.tier && TIER_LABEL[o.tier], o.size].filter(Boolean).join(' ');
    return label || (otherMainSizes || !options.some((x) => x.refill) ? '通常サイズ' : '本体');
  });
}

/** リストに入れる・サーバーに送る製品（カードの選択肢 sizeVariants は表示だけに使うので外す） */
export function withoutSizeVariants(product: Product): Product {
  if (!product.sizeVariants) return product;
  const copy = { ...product };
  delete copy.sizeVariants;
  return copy;
}
