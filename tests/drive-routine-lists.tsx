/**
 * リストの hook（useRoutineLists・useRoutineTransfer）を実際に動かし、操作の後の2つのリストを返す（tests/test_suite.ts の
 * test 338 が別のプロセスで動かす。render-cards.tsx と同じ理由）。
 * サーバーでの描画なので、描画の後の setState は何もしない。確かめるのは、描画を待たない最新の値（badRef・使えるコスメの保存先）。
 * 標準入力：Scenario[]（JSON）。標準出力：ScenarioResult[]（JSON）
 */
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useRoutineLists } from '../src/components/chat/useRoutineLists';
import { useRoutineTransfer } from '../src/components/chat/useRoutineTransfer';
import { giveConsent, resetConsentForTests } from '../src/lib/consent';
import type { RoutineSnapshot } from '../src/lib/routine-share';
import type { ChatMessage, Product } from '../src/lib/types';
import { getUsableSnapshot, resetUsableForTests, setUsable, USABLE_STORAGE_KEY, type UsableEntry } from '../src/lib/usable-products';

export interface Scenario {
  bad: Product[];
  usable: UsableEntry[];
  /** 順に行う操作 */
  steps: (
    | { do: 'addToBad'; product: Product }
    | { do: 'addToUsable'; product: Product }
    | { do: 'reset' }
    | { do: 'import'; mode: 'append' | 'replace'; snapshot: RoutineSnapshot }
  )[];
}

export interface ScenarioResult {
  /** 登録の結果（addToBad・addToUsable） */
  added: string[];
  bad: string[];
  usable: string[];
  /** 端末に保存した使えるコスメ */
  stored: string[];
  /** 操作の間に、使えるコスメを保存した回数 */
  writes: number;
  toasts: string[];
}

export interface ExportRequest {
  messages: ChatMessage[];
  bad: Product[];
  usable: UsableEntry[];
}

const noop = () => {};
const data = new Map<string, string>();
let writes = 0;
(globalThis as { window?: unknown }).window = {
  localStorage: {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (key === USABLE_STORAGE_KEY) writes += 1;
      data.set(key, value);
    },
    removeItem: (key: string) => void data.delete(key),
  },
  addEventListener: noop,
  removeEventListener: noop,
};

type Hooks = { lists: ReturnType<typeof useRoutineLists>; transfer: ReturnType<typeof useRoutineTransfer> };

/** 2つの hook を描画して、返した値を取り出す。onRender の中の setState は、描画し直して反映される */
function mount(
  showToast: (message: string) => void,
  over: { messages?: ChatMessage[]; badProducts?: Product[]; usable?: UsableEntry[] },
  onRender: (hooks: Hooks, pass: number) => void
): Hooks {
  let hooks: Hooks | undefined;
  let pass = 0;
  function Probe() {
    const lists = useRoutineLists({ showToast });
    const transfer = useRoutineTransfer({
      messages: over.messages ?? [],
      showToast,
      setToastMessage: noop,
      setIsSidebarOpen: noop,
      badProducts: over.badProducts ?? lists.badProducts,
      badRef: lists.badRef,
      updateBad: lists.updateBad,
      evictSamples: lists.evictSamples,
      usable: over.usable ?? lists.usable,
      listsKey: lists.listsKey,
      listConflict: lists.listConflict,
      clearTarget: lists.clearTarget,
      isScannerOpen: false,
      isLabelInputOpen: false,
      isDrawerModal: false,
      isConsentOpen: false,
      ensureConsent: async () => true,
    });
    const current = { lists, transfer };
    onRender(current, pass++);
    hooks = current;
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return hooks!;
}

async function run(scenario: Scenario): Promise<ScenarioResult> {
  data.clear();
  resetConsentForTests();
  resetUsableForTests();
  giveConsent();
  setUsable(scenario.usable);
  writes = 0;
  const toasts: string[] = [];
  const added: string[] = [];
  const imports = scenario.steps.filter((s) => s.do === 'import');
  const { lists, transfer } = mount((m) => void toasts.push(m), {}, ({ transfer }, pass) => {
    if (pass === 0 && imports[0]) transfer.setRoutineImport({ snapshot: imports[0].snapshot, namesOnly: false });
  });
  lists.updateBad(() => scenario.bad);
  for (const step of scenario.steps) {
    if (step.do === 'addToBad') added.push(lists.handleAddToBad(step.product));
    else if (step.do === 'addToUsable') added.push(lists.handleAddToUsable(step.product));
    else if (step.do === 'reset') lists.resetLists();
    else await transfer.applyImport(step.mode);
  }
  return {
    added,
    bad: lists.badRef.current.map((p) => p.id),
    usable: getUsableSnapshot().map((e) => e.product.id),
    stored: (JSON.parse(data.get(USABLE_STORAGE_KEY) ?? '[]') as UsableEntry[]).map((e) => e.product.id),
    writes,
    toasts,
  };
}

/** 「画像で保存・共有する」を押したときの、画像に入る製品と「気をつけたい成分」 */
function exported({ messages, bad, usable }: ExportRequest) {
  const { transfer } = mount(noop, { messages, badProducts: bad, usable }, ({ transfer }, pass) => {
    if (pass === 0) transfer.handleExportImage();
  });
  const { snapshot, culprits } = transfer.routineExport!;
  return { ids: [...snapshot.badProducts, ...snapshot.usable.map((e) => e.product)].map((p) => p.id), culprits };
}

async function main() {
  const input = JSON.parse(readFileSync(0, 'utf8')) as { scenarios: Scenario[]; exports: ExportRequest[] };
  const scenarios: ScenarioResult[] = [];
  for (const s of input.scenarios) scenarios.push(await run(s));
  process.stdout.write(JSON.stringify({ scenarios, exports: input.exports.map(exported) }));
}

void main();
