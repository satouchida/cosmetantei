/**
 * カードの hook（useAIAnalysis）を React で実際に動かし、AI の評価が届いた後の分析を返す（tests/suite の test 369 が別の
 * プロセスで動かす。render-cards.tsx と同じ理由）。effect を動かすため、サーバーの描画ではなく react-dom/client を使う。
 * 描くものは無い（null を返す）ので、DOM は React が触る所だけの代わりを置く。
 * 標準入力：Drive[]（JSON）。標準出力：Driven[]（JSON）
 */
import { readFileSync } from 'node:fs';
import React from 'react';
import type { ProductAnalysisResult, UserRoutineState } from '../src/lib/types';

export interface Drive {
  initial: ProductAnalysisResult;
  /** いまの比較リスト（null：リストを渡さないカード） */
  routine: UserRoutineState | null;
  /** /api/analyze の応答（result） */
  answer: ProductAnalysisResult;
}

export interface Driven {
  /** 描画のたびの状態（変わったときだけ） */
  statuses: string[];
  analysis: ProductAnalysisResult;
  aiEvaluation?: ProductAnalysisResult['aiEvaluation'];
  /** 表示中の分析が、渡した分析と同じオブジェクトのままか */
  sameObject: boolean;
  wantsAuto: boolean;
  /** /api/analyze に送った本文 */
  sent: Record<string, unknown>[];
}

const noop = () => {};
const fakeDocument: Record<string, unknown> = { nodeType: 9, addEventListener: noop, removeEventListener: noop, activeElement: null, cookie: '' };
const fakeWindow = { document: fakeDocument, localStorage: { getItem: () => null, setItem: noop, removeItem: noop }, addEventListener: noop, removeEventListener: noop, HTMLIFrameElement: class {} };
fakeDocument.defaultView = fakeWindow;
Object.assign(globalThis, { window: fakeWindow, document: fakeDocument });

async function main() {
  // window の代わりを置いてから読み込む
  const { createRoot } = await import('react-dom/client');
  const { useAIAnalysis } = await import('../src/components/chat/useAIAnalysis');
  const { giveConsent } = await import('../src/lib/consent');
  const { wantsAutoAlternatives } = await import('../src/lib/client/auto-alternatives');

  // 同意の前は、要求を送らない（apiFetch）
  giveConsent();

  async function drive({ initial, routine, answer }: Drive): Promise<Driven> {
    const sent: Record<string, unknown>[] = [];
    globalThis.fetch = (async (_url: string, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)));
      return Response.json({ type: 'single', result: answer });
    }) as typeof fetch;
    const statuses: string[] = [];
    const container = { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', ownerDocument: fakeDocument, addEventListener: noop, removeEventListener: noop, textContent: '' };
    const root = createRoot(container as unknown as Element);
    const last = await new Promise<ReturnType<typeof useAIAnalysis>>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Not settled: ${statuses.join(',')}`)), 10_000);
      const cardRef = { current: null };
      const currentRoutine = () => routine;
      function Probe() {
        const state = useAIAnalysis(initial, cardRef, currentRoutine);
        React.useEffect(() => {
          if (statuses.at(-1) !== state.aiStatus) statuses.push(state.aiStatus);
          if (state.aiStatus === 'loading') return;
          clearTimeout(timer);
          resolve(state);
        });
        return null;
      }
      root.render(<Probe />);
    });
    root.unmount();
    return {
      statuses,
      analysis: last.analysis,
      aiEvaluation: last.aiEvaluation,
      sameObject: last.analysis === initial,
      wantsAuto: wantsAutoAlternatives(last.analysis),
      sent,
    };
  }

  const results: Driven[] = [];
  for (const input of JSON.parse(readFileSync(0, 'utf8')) as Drive[]) results.push(await drive(input));
  process.stdout.write(JSON.stringify(results), () => process.exit(0));
}

void main();
