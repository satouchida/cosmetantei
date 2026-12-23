import type { CulpritIngredient } from './types';

/**
 * 肌荒れしたコスメだけに入っている成分を、「原因候補」と「刺激の報告が少ない成分」（水・グリセリンなど）に分ける。
 * 刺激の報告が少ない成分は、原因候補と呼ばず、数にも入れない（代わりの商品も、この成分は避けない。alternative-gate.ts）。
 * まれに合わないこともあるので、別の欄に残す。未評価の成分は原因候補に入れる。画面からも使うので、成分DBは読み込まない
 */
export function splitCulprits(culprits: readonly CulpritIngredient[]): {
  candidates: CulpritIngredient[];
  gentle: CulpritIngredient[];
} {
  return {
    candidates: culprits.filter((c) => c.riskLevel !== 'safe'),
    gentle: culprits.filter((c) => c.riskLevel === 'safe'),
  };
}
