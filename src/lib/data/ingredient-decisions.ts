import decisions from './ingredient-decisions.json';
import { Finding, FindingKind } from '../ingredient-finding';

/**
 * Gemini の指摘（services/ingredient-audit.ts）を人が確かめ、「今の評価・説明のままでよい」と決めたもの。
 * 同じ指摘をくり返し出さないために使う。評価・説明が変われば label（指紋）が合わなくなり、また確かめる。
 * このファイルを変える PR には、人が確かめた印（gate-reviewed のラベル）が要る（tests/gate/gate.ts の GATE_FILES）
 */
export interface IngredientDecision {
  name: string;
  kind: FindingKind;
  /** 決めたときのアプリの評価の指紋（指摘の label をそのまま書く） */
  label: string;
  /** このままでよい理由 */
  reason: string;
  /** 決めた日（YYYY-MM-DD） */
  on: string;
}

const keyOf = ({ name, kind, label }: Pick<Finding, 'name' | 'kind' | 'label'>) => [name, kind, label].join('\n');

/** 人が「このままでよい」と決めていない指摘だけ */
export function openFindings(findings: readonly Finding[], decided: readonly IngredientDecision[] = decisions as IngredientDecision[]): Finding[] {
  const settled = new Set(decided.map(keyOf));
  return findings.filter((f) => !settled.has(keyOf(f)));
}
