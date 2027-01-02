import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { ChatMessage, Product } from '@/lib/types';
import { splitCulprits } from '@/lib/culprit-groups';
import { getUsableSnapshot, isSummaryEligible, MAX_USABLE, updateUsable, UsableEntry } from '@/lib/usable-products';
import {
  getExportReminderOffServerSnapshot,
  isExportReminderOff,
  shouldOfferExport,
  subscribeExportReminderOff,
} from '@/lib/client/export-reminder';
import { decodeShareFragment, isEmptySnapshot, RoutineSnapshot, shareFragment } from '@/lib/routine-share';
import { exportableSnapshot } from '@/lib/routine-handoff';
import { isSampleProduct } from '@/lib/sample-routine';
import {
  appendProducts,
  appendStats,
  currentTime,
  IMPORT_FAILED,
  IMPORT_FAILURES,
  ImportRead,
  readRoutineImage,
} from './chat-helpers';
import type { ShowToast } from './useRoutineLists';
import { hasConsented } from '@/lib/consent';
import type { ConsentReason } from '../legal/consent-reasons';

/**
 * リストの画像での保存（書き出し）、画像・共有のリンクからの読み込み、比較の結果のあとの「リストを画像で保存しませんか？」。
 * リストの値と処理は useRoutineLists から、開いているダイアログは ChatContainer から受け取る
 */
export function useRoutineTransfer({
  messages,
  showToast,
  setToastMessage,
  setIsSidebarOpen,
  badProducts,
  badRef,
  updateBad,
  evictSamples,
  usable,
  listsKey,
  listConflict,
  clearTarget,
  isScannerOpen,
  isLabelInputOpen,
  isDrawerModal,
  isConsentOpen,
  ensureConsent,
}: {
  messages: ChatMessage[];
  showToast: ShowToast;
  setToastMessage: (message: string | null) => void;
  setIsSidebarOpen: (open: boolean) => void;
  badProducts: Product[];
  badRef: RefObject<Product[]>;
  updateBad: (change: (prev: Product[]) => Product[]) => void;
  /** サンプル（例）の製品を2つのリストから消す（useRoutineLists） */
  evictSamples: () => void;
  usable: UsableEntry[];
  listsKey: string;
  listConflict: { product: Product; target: 'bad' | 'usable' } | null;
  clearTarget: 'bad' | 'usable' | null;
  isScannerOpen: boolean;
  isLabelInputOpen: boolean;
  isDrawerModal: boolean;
  /** 利用規約・Cookie の使用への同意の確認画面を開いている */
  isConsentOpen: boolean;
  /** 同意していなければ確認画面で確かめる（同意したら true。useConsentGate.tsx） */
  ensureConsent: (reason: ConsentReason) => Promise<boolean>;
}) {
  // 画像で保存・共有するとき、開いた時点の内容（開いている間にリストが変わっても画像を作り直さない）
  const [routineExport, setRoutineExport] = useState<{ snapshot: RoutineSnapshot; culprits: string[] } | null>(null);
  // 読み込む前に確かめてもらうルーティン
  const [routineImport, setRoutineImport] = useState<{ snapshot: RoutineSnapshot; namesOnly: boolean } | null>(null);
  // 「リストを画像で保存しませんか？」を開いている。このページで1回だけ出す（shownThisSession）
  const [isExportReminderOpen, setIsExportReminderOpen] = useState(false);
  const exportReminderShownRef = useRef(false);
  // 最後に画像で保存したときのリスト（その後で変わっていなければ、おすすめを出さない）
  const exportedListsRef = useRef<string | null>(null);
  // おすすめを出すかを決める、最新の値（描画のたびに入れる。offerExportAfterResult が読む）
  const reminderStateRef = useRef({ badCount: 0, listsKey: '', off: true, otherDialogOpen: false });
  // 「リストを画像で保存しませんか？」を今後表示しない（ほかのタブで選んだときも、購読して読み直す）
  const exportReminderOff = useSyncExternalStore(subscribeExportReminderOff, isExportReminderOff, getExportReminderOffServerSnapshot);

  /**
   * 比較の結果を出したあとに、リストを画像で保存することを1回すすめる（肌荒れしたコスメは保存しないため。
   * docs/plans/two-lists.md の Step 4b）
   */
  // 応答を待った後に呼ばれるので（runChatAction・頼み直しは、押したときの描画の関数）、最新の値を ref から読む
  const offerExportAfterResult = () => {
    const latest = reminderStateRef.current;
    const show = shouldOfferExport({
      shownThisSession: exportReminderShownRef.current,
      badCount: latest.badCount,
      changedSinceExport: exportedListsRef.current !== latest.listsKey,
      off: latest.off,
      otherDialogOpen: latest.otherDialogOpen,
    });
    if (!show) return;
    exportReminderShownRef.current = true;
    setIsExportReminderOpen(true);
  };

  useEffect(() => {
    reminderStateRef.current = {
      // サンプル以外の肌荒れしたコスメ（入力した成分表示・お店の商品説明も含む）があれば、画像での保存をすすめる
      badCount: badProducts.filter(isSummaryEligible).length,
      listsKey,
      off: exportReminderOff,
      otherDialogOpen:
        !!routineExport ||
        !!routineImport ||
        !!listConflict ||
        !!clearTarget ||
        isScannerOpen ||
        isLabelInputOpen ||
        isExportReminderOpen ||
        isDrawerModal ||
        isConsentOpen,
    };
  });

  /** 画像で保存・共有する。気をつけたい成分は、最近の差分分析の結果から */
  const handleExportImage = () => {
    exportedListsRef.current = listsKey;
    // サンプルの比較の結果は使わない（例の成分の結果で、利用者の結果ではない）。sample の印は「サンプルで比較を試す」の
    // 吹き出しだけなので、サンプルをリストのボタンで比べた結果は、比べた製品で見分ける
    const latest = [...messages]
      .reverse()
      .find((m) => !m.sample && m.differentialAnalysis && !m.differentialAnalysis.badProducts.some(isSampleProduct))?.differentialAnalysis;
    setIsSidebarOpen(false);
    setRoutineExport({
      // サンプル（sample_・sessionOnly）は書き出さない（routine-handoff.ts。アプリ内ブラウザから移すリンクと同じ）
      snapshot: exportableSnapshot(badProducts, usable),
      // 画像では「気をつけたい成分」と書くので、刺激の報告が少ない成分は入れない
      culprits: latest ? splitCulprits(latest.culprits).candidates.map((c) => c.nameJa) : [],
    });
  };

  const offerImport = (found: ImportRead | null) => {
    if (!found || 'failure' in found) {
      showToast(found ? IMPORT_FAILURES[found.failure] : IMPORT_FAILED, 'error');
      return;
    }
    if (isEmptySnapshot(found.snapshot)) {
      showToast('この画像の比較リストは空でした（読み込めるコスメがありません）。', 'error');
      return;
    }
    setToastMessage(null);
    setIsSidebarOpen(false);
    setRoutineImport(found);
  };

  // 画像を読んでいる間に、別の画像を選んでも読まない（QR コードを読む要素は1つ）
  const importingRef = useRef(false);
  const handleImportImage = async (file: File) => {
    if (importingRef.current) {
      showToast('前の画像を読み込んでいます。終わってからお試しください。', 'error');
      return;
    }
    importingRef.current = true;
    showToast('画像を読み込んでいます…', 'progress');
    try {
      offerImport(await readRoutineImage(file).catch((): ImportRead => ({ failure: 'failed' })));
    } finally {
      importingRef.current = false;
    }
  };

  /** 共有のリンク（#r=...）・QR コードから読み込む */
  const importFromFragment = async (fragment: string) => {
    const snapshot = await decodeShareFragment(fragment, currentTime());
    offerImport(snapshot ? { snapshot, namesOnly: true } : null);
  };

  /**
   * 読み込む。リストはこのブラウザに保存するので、同意していなければ先に確認画面で確かめる（読み込みの画面の上に重ねる。
   * 閉じたら読み込まず、読み込みの画面に戻る）
   */
  const applyImport = async (mode: 'append' | 'replace') => {
    if (!routineImport) return;
    if (!hasConsented() && !(await ensureConsent('save'))) return;
    const { snapshot } = routineImport;
    // 読み込むのは利用者のコスメなので、サンプルは先に消す（上限・重複にも数えない）
    evictSamples();
    let skipped = 0;
    if (mode === 'replace') {
      updateBad(() => snapshot.badProducts);
      updateUsable(() => snapshot.usable.slice(0, MAX_USABLE));
    } else {
      // 1つの製品は1つのリストだけ：どちらかのリストにある製品は足さない（読み込むデータの中でも肌荒れが先）
      // 最新のリストで数える（badRef・getUsableSnapshot）
      const currentBad = badRef.current;
      const currentUsable = getUsableSnapshot();
      const takenIds = () => new Set([...currentBad.map((p) => p.id), ...currentUsable.map((e) => e.product.id)]);
      const taken = takenIds();
      const bad = appendStats(currentBad, snapshot.badProducts, taken);
      const nextBad = appendProducts(currentBad, snapshot.badProducts, takenIds());
      const freshUsable = snapshot.usable.filter((e) => !taken.has(e.product.id)).length;
      const usableAdded = Math.max(0, Math.min(freshUsable, MAX_USABLE - currentUsable.length));
      // 足さなかった数（重複・上限）を、読み込んだ後の案内に出す
      skipped = bad.skipped + (snapshot.usable.length - usableAdded);
      updateBad(() => nextBad);
      updateUsable((prev) => {
        const ids = new Set([...prev.map((e) => e.product.id), ...nextBad.map((p) => p.id)]);
        return [...prev, ...snapshot.usable.filter((e) => !ids.has(e.product.id))].slice(0, MAX_USABLE);
      });
    }
    setRoutineImport(null);
    showToast(
      skipped > 0
        ? `比較リストを読み込みました（${skipped}点は、すでに登録済みか上限のため追加しませんでした）`
        : '比較リストを読み込みました'
    );
  };

  // 下の effect が使う、最初の描画の showToast（ChatContainer にあったときと同じ。state の setter と ref だけを使うので、
  // どの描画のものでも同じ働き）。引数で受け取ると eslint には変わりうる値に見えるので、ref に入れて渡す
  const firstShowToastRef = useRef(showToast);
  // 共有のリンクで開いたか（下の effect が # の後ろをアドレスから消すので、ChatContainer の effect はアドレスでは分からない）
  const openedFromShareLinkRef = useRef(false);
  // 共有のリンク（https://cosmetantei.app/#r=...）で開いたら、読み込むか確かめる。リンクの部分はアドレスから消す。
  // 開いているページでリンクを押したとき（# の後ろだけが変わり、読み込み直さない）も同じ
  useEffect(() => {
    const onHash = () => {
      const fragment = shareFragment(window.location.hash);
      if (!fragment) return;
      openedFromShareLinkRef.current = true;
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
      void decodeShareFragment(fragment, currentTime()).then((snapshot) => {
        if (snapshot && !isEmptySnapshot(snapshot)) setRoutineImport({ snapshot, namesOnly: true });
        else firstShowToastRef.current(IMPORT_FAILED, 'error');
      });
    };
    onHash();
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  return {
    routineExport,
    setRoutineExport,
    routineImport,
    setRoutineImport,
    isExportReminderOpen,
    setIsExportReminderOpen,
    offerExportAfterResult,
    handleExportImage,
    handleImportImage,
    importFromFragment,
    applyImport,
    openedFromShareLinkRef,
  };
}
