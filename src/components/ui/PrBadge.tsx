import React from 'react';
import type { Product } from '@/lib/types';
import { sponsoredSourceLabel } from '@/lib/product-source';
import { badge } from './design';

/** アフィリエイトのリンクの印（景品表示法のステルスマーケティング規制）。見出しだけでなく、カード・価格の行ごとにリンクのそばへ置く */
export const PrBadge: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span className={`${className} ${badge('neutral')}`.trim()}>PR</span>
);

/** カードに出しているお店のリンク（注意書きに名前を出すため） */
export interface ShownShopLink {
  /** ボタンに見えている文（「Amazonで探す」） */
  label: string;
  sponsored: boolean;
}

/** リンクの名前を「」で囲んで並べる（同じ名前は1回だけ） */
export function quotedLabels(links: ShownShopLink[]): string {
  return [...new Set(links.map((l) => l.label))].map((label) => `「${label}」`).join('');
}

/** 商品の出典（ProductSourceLink）がアフィリエイトのリンクなら、注意書きに書くリンクとして返す */
export function sourceShopLinks(p: Product): ShownShopLink[] {
  const label = sponsoredSourceLabel(p);
  return label ? [{ label, sponsored: true }] : [];
}

/**
 * 「PR：」の注意書きに書くリンクの名前。出しているアフィリエイトのリンクだけ。
 * 同じ名前でアフィリエイトでないリンクもあるとき（お店ごとに違う「販売ページを見る」）は、どちらのことかを書く
 */
export function sponsoredLabels(links: ShownShopLink[]): string {
  const plain = new Set(links.filter((l) => !l.sponsored).map((l) => l.label));
  return [...new Set(links.filter((l) => l.sponsored).map((l) => l.label))]
    .map((label) => `「${label}」${plain.has(label) ? '（各商品の「PR」の印より下のボタン）' : ''}`)
    .join('');
}
