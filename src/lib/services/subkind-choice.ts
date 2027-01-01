import type { AlternativeCategory, SubKind } from '../analyzer/product-category';
import type { KnownIngredient } from '../types';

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

/** 種類を指定しない成分だけの依頼で選んでもらう主な種類（CATEGORY_LABELS_JA の表記と同じ） */
export const CATEGORY_CHOICE_LABELS = ['化粧水', '美容液', 'クリーム', '洗顔料', '日焼け止め'] as const;

/**
 * 成分の解説のあとや種類選びのボタンで使う成分名。最初の名前だけ
 * （「メチルイソチアゾリノン (MI/MIT)」→「メチルイソチアゾリノン」、「ツボクサエキス / マデカッソシド」→「ツボクサエキス」）
 */
export function buttonIngredientName(item: Pick<KnownIngredient, 'nameJa'>): string {
  return item.nameJa.split(/[（(/／]/)[0].trim();
}

/**
 * 種類が分からない成分だけの依頼で出す、種類つきのクイック返信ボタン。次の検索はボタンの文だけから避ける成分を読むので、
 * 避けたい成分は省かずに全部書く。成分DBに無い語（「シリコン」）は、否定の語のすぐ前でないと読めないので最後に置く。
 * 成分名の切れ端を読んだだけの語（「PCA-Na」の「na」）は、成分名に入っているので書かない
 */
export function categoryChoiceQuickReplies(known: readonly Pick<KnownIngredient, 'nameJa'>[], unknownAvoid: readonly string[] = []): string[] {
  const knownNames = known.map(buttonIngredientName).filter(Boolean);
  const otherWords = unknownAvoid.filter((word) => !knownNames.some((n) => n.normalize('NFKC').toLowerCase().includes(word)));
  const name = [...new Set([...knownNames, ...otherWords])].join('と');
  if (!name) return [];
  return CATEGORY_CHOICE_LABELS.map((kind) => `🔍 ${name}が入っていない${kind}を探す`);
}
