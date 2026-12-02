import type { AlternativeCategory, SubKind } from '../analyzer/product-category';

/**
 * 下位の種類で使い方が違い、混ぜて勧められない種類と、その選び方のボタン（docs/plans/subkind-from-page.md「Step 2」）。
 * クレンジングに洗顔料を、口紅にリップクリームを出さない。ボタンの文は文章からの依頼と同じに読まれ、種類と下位の種類が決まる
 * （alternativeRequestFromText）。肌荒れしたコスメの候補成分は、比較リストからそのまま使う
 */
export const SUB_KIND_CHOICES: Readonly<Partial<Record<AlternativeCategory, readonly string[]>>> = {
  cleanser: ['💡 メイク落としで探す', '💡 洗顔料で探す', '💡 ボディソープで探す'],
  lip: ['💡 口紅で探す', '💡 リップケアで探す'],
};

/** 選び方のボタンの文（ゲートで「代わりの商品探し」と決まった文として扱う） */
export const SUB_KIND_CHOICE_LABELS: readonly string[] = Object.values(SUB_KIND_CHOICES).flat();

/** その種類で、下位の種類が分からないときに選んでもらうか */
export function needsSubKindChoice(category: AlternativeCategory | undefined, subKind: SubKind | undefined): boolean {
  return !!category && !subKind && !!SUB_KIND_CHOICES[category];
}
