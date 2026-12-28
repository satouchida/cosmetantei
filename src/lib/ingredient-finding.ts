/** Gemini が挙げた、成分の評価・説明の指摘（services/ingredient-audit.ts が作る。画面でも使うので、サーバーのコードを読み込まない） */
export type FindingKind = 'wrong_text' | 'hidden_risk' | 'false_alarm' | 'two_ratings';

export interface Finding {
  kind: FindingKind;
  name: string;
  /** 見つけたときのアプリの評価の指紋（labelHash）。評価か説明が変われば、この指摘は古い */
  label: string;
  detailJa: string;
}

export const FINDING_LABELS_JA: Record<FindingKind, string> = {
  wrong_text: '説明が別の成分のもの',
  hidden_risk: '注意が足りない',
  false_alarm: '注意が強すぎる',
  two_ratings: '同じ成分に2つの評価',
};
