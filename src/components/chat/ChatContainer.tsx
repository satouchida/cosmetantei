'use client';

import React, { useState, useRef, useEffect, useMemo, useSyncExternalStore } from 'react';
import { ChatMessage, DifferentialAnalysisResult, Product } from '@/lib/types';
import { RoutineSidebar } from '../routine/RoutineSidebar';
import { DIFFERENTIAL_LABEL } from '../routine/routine-labels';
import { getUsableSnapshot, MAX_USABLE, updateUsable, UsableEntry } from '@/lib/usable-products';
import { shareFragment } from '@/lib/routine-share';
import {
  getSpendLimitServerSnapshot,
  getSpendLimitSnapshot,
  subscribeSpendLimit,
} from '@/lib/client/spend-limit-store';
import { ConsentGateContext, useConsentGate } from '@/components/legal/useConsentGate';
import { getConsentServerSnapshot, hasConsented, subscribeConsent } from '@/lib/consent';
import { hasComparedOwnProducts } from '@/lib/client/install-prompt';
import { readCampaignLink, withoutCampaignParams } from '@/lib/campaign-link';
import { RegisteredProductsContext } from './RegisteredProducts';
import { type AddResult, useRoutineLists } from './useRoutineLists';
import { useRoutineTransfer } from './useRoutineTransfer';
import { useTypeahead } from './useTypeahead';
import { usePageChrome } from './usePageChrome';
import { useChatRequests } from './useChatRequests';
import { ChatLiveRegions } from './ChatLiveRegions';
import { ChatHeader } from './ChatHeader';
import { InAppBrowserBanner } from './InAppBrowserBanner';
import { InstallBanner } from './InstallBanner';
import { exportableSnapshot } from '@/lib/routine-handoff';
import { RoutineSummaryBar } from './RoutineSummaryBar';
import { MessageList } from './MessageList';
import { ChatInputBar } from './ChatInputBar';
import { ChatDialogs } from './ChatDialogs';
import { currentTime, hasResultCard, messageMeta, SEARCH_TRAY_ID, WAIT_MESSAGE } from './chat-helpers';
import { RUN_SAMPLE_LABEL } from './quick-replies';
import { hasOwnProducts, isSampleProduct, SAMPLE_BAD, SAMPLE_NOTE, SAMPLE_USABLE } from '@/lib/sample-routine';

interface ChatContainerProps {
  /** サンプル（例）の比較の結果（トップページがサーバーで作る）。あれば最初の吹き出しにサンプルのボタンを出す */
  sampleResult?: DifferentialAnalysisResult;
  /** 会話が始まるまで、最初の吹き出しの下に出す説明（トップページがサーバーで描く。HomeOverview.tsx） */
  overview?: React.ReactNode;
}

export const ChatContainer: React.FC<ChatContainerProps> = ({ sampleResult, overview }) => {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome-1',
      role: 'assistant',
      // 2つの使い方を先に。医療の注意は1文だけ（同意の確認画面は、サーバーに頼む操作を初めて押したときに出す）。
      // 「登録」は同意の画面の「登録不要」と紛れるので「追加」
      content: `🔍 化粧品の全成分から、肌荒れの原因になりうる成分の候補を調べるツールです。\n\n・1品ずつ調べる：商品名・ブランド名を入力、またはバーコードを読み取る\n・比べて絞り込む：「肌荒れしたコスメ」と「使えるコスメ」のリストに追加して、原因候補とそれを含まない商品（PR）を探す\n\n※化粧品選びの参考情報であり、医療上の診断ではありません。肌に異常があるときは皮膚科専門医にご相談ください。`,
      // 通信しないサンプルを最初に（1回押せば比べ方がわかる）
      quickReplies: [
        ...(sampleResult ? [RUN_SAMPLE_LABEL] : []),
        '📸 バーコードをスキャンする',
        '📝 成分表示を入力する',
        '🧴 キュレルの泡洗顔を調べる',
        '💧 トリデンのセラムを調べる',
        '⚡️ メラノCCの成分を調べる',
      ],
    },
  ]);

  const [input, setInput] = useState('');
  const [campaignQuery, setCampaignQuery] = useState<string | null>(null);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isLabelInputOpen, setIsLabelInputOpen] = useState(false);
  // 入力途中の候補（候補トレイ。useTypeahead.ts）
  // 利用規約・Cookie の使用への同意（src/lib/consent.ts）。null はまだ分からない（サーバーで描いた直後）。
  // 同意の前も画面は使える（通信しないサンプルの比較など）。サーバーに頼む操作・販売ページ（PR）のリンク・リストの読み込みを
  // 押したときに確認画面を開き、同意したらその操作を続ける（useConsentGate.tsx）
  const consented = useSyncExternalStore(subscribeConsent, hasConsented, getConsentServerSnapshot);
  // 入力途中の候補（候補トレイ。useTypeahead.ts）。同意の前は探さない
  const { liveBrands, trayCandidates, trayCredits, isTrayVisible, setIsTrayOpen, clearCandidates, skipSearchFor } =
    useTypeahead({ input, consented });
  // トースト・スマホの引き出し（usePageChrome.ts）
  const {
    toastMessage,
    toastKind,
    setToastMessage,
    showToast,
    isSidebarOpen,
    setIsSidebarOpen,
    isDrawerModal,
    closeSidebar,
    mainRef,
    inputRef,
    menuButtonRef,
    drawerCloseRef,
  } = usePageChrome();
  // 同意の確認画面。開いたボタンが見えなくなったとき（引き出しの中のボタンで、引き出しを閉じた）はメニューのボタンへ戻す
  const { requestConsent, ensureConsent, consentDialog, isConsentOpen } = useConsentGate({
    fallbackFocus: () => menuButtonRef.current,
  });

  // 2つのリスト（肌荒れしたコスメ・使えるコスメ）と、登録・移動・削除・クリアの処理（useRoutineLists.ts）
  const lists = useRoutineLists({ showToast });
  const {
    badProducts,
    badRef,
    updateBad,
    evictSamples,
    resetLists,
    usable,
    routine,
    registeredProducts,
    staleEntries,
    staleIds,
    listsKey,
    listConflict,
    clearTarget,
    setClearTarget,
    handleAddToBad: addToBad,
    handleAddToUsable: addToUsable,
    handleRemoveUsable,
    handleConfirmUsable,
    handleSetInUse,
    handleRemoveBad,
    symptoms,
    handleToggleSymptom,
  } = lists;
  // ホーム画面への追加の案内（InstallBanner.tsx）は、利用者が比較の結果を見た・コスメを登録したあとにだけ出す。
  // サンプルの比較は数えない（リンク ?sample=1 では、開いてすぐに結果が出る）
  const [hasAddedProduct, setHasAddedProduct] = useState(false);
  const noteAdded = (product: Product, result: AddResult): AddResult => {
    if (result === 'added' && !isSampleProduct(product)) setHasAddedProduct(true);
    return result;
  };
  const handleAddToBad = (product: Product) => noteAdded(product, addToBad(product));
  const handleAddToUsable = (product: Product) => noteAdded(product, addToUsable(product));
  const hasCompared = hasComparedOwnProducts(messages);
  // 有料の呼び出しが上限で断られたときの案内（apiFetch が応答のヘッダーを見て出す）
  const spendLimit = useSyncExternalStore(subscribeSpendLimit, getSpendLimitSnapshot, getSpendLimitServerSnapshot);
  const latestResultRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  // スマホの引き出しの中のボタンから開いたダイアログを閉じたときの、フォーカスの戻り先（ヘッダーのボタン）
  const scanButtonRef = useRef<HTMLButtonElement | null>(null);
  const labelButtonRef = useRef<HTMLButtonElement | null>(null);

  // 画像での保存・読み込みと、比較の結果のあとの「リストを画像で保存しませんか？」（useRoutineTransfer.ts）
  const transfer = useRoutineTransfer({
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
  });
  const { offerExportAfterResult, handleExportImage, handleImportImage, importFromFragment, openedFromShareLinkRef } = transfer;

  // サーバーに頼む操作とクイック返信ボタン（useChatRequests.ts）
  /** サンプルの製品をリストに入れる。使えるコスメの分は保存しない（sessionOnly。利用者の保存したリストを書き換えない） */
  const loadSampleLists = () => {
    updateBad(() => [...SAMPLE_BAD]);
    const now = currentTime();
    updateUsable((prev) => {
      const kept = prev.filter((e) => !SAMPLE_BAD.some((p) => p.id === e.product.id));
      const samples = SAMPLE_USABLE.filter((p) => !kept.some((e) => e.product.id === p.id)).map(
        (product): UsableEntry => ({ product, addedAt: now, inUse: true, sessionOnly: true })
      );
      return [...kept, ...samples].slice(0, MAX_USABLE);
    });
  };

  /**
   * 「💡 サンプル（例）で比較を試す」：サーバーで作っておいた比較の結果を、例だと書いて出す（通信しない）。
   * リストに利用者のコスメがあるときは、リストを変えない（消さない・サンプルと混ぜない）
   */
  const handleRunSample = (label: string) => {
    if (!sampleResult) return;
    // 最新の値で決める（リンク ?sample=1 で開いた直後は、描画の usable がまだ保存された値を読む前の空のことがある）
    const keepLists = hasOwnProducts(badRef.current, getUsableSnapshot());
    if (!keepLists) loadSampleLists();
    setMessages((prev) => [
      ...prev,
      { ...messageMeta('user-quick'), role: 'user', content: label },
      {
        ...messageMeta('bot-sample'),
        role: 'assistant',
        content: keepLists
          ? `${SAMPLE_NOTE}\n\n${sampleResult.summaryJa}\n\nリストにあなたのコスメがあるため、リストは変えていません。`
          : `${SAMPLE_NOTE}\n\n${sampleResult.summaryJa}\n\nサンプルの商品をリストに入れました（使えるコスメの分は保存しません）。あなたのコスメを追加するか、「🔄 リセットする」を押すと、サンプルはリストから消えます。`,
        differentialAnalysis: sampleResult,
        sample: true,
        quickReplies: keepLists
          ? ['🧴 肌荒れしたコスメを入力する', '🔍 商品名で検索する']
          : ['💡 原因候補を含まないアイテムは？', '🧴 肌荒れしたコスメを入力する', '🔄 リセットする'],
      },
    ]);
  };

  const {
    isLoading,
    loadingText,
    announcement,
    alertText,
    usedActions,
    isBusy,
    abortRequest,
    handleSendMessage,
    handleBarcodeScanned,
    handleLabelSubmit,
    handleSelectProductToAnalyze,
    handleFindAlternatives,
    autoFindAlternatives,
    getRoutine,
    handleAlternativePriceLookup,
    handleQuickReply,
    handleRunDifferential,
    requestDifferential,
    handleCheckCurrentUse,
  } = useChatRequests({
    setMessages,
    input,
    setInput,
    inputRef,
    showToast,
    setIsTrayOpen,
    skipSearchFor,
    setIsScannerOpen,
    setIsLabelInputOpen,
    routine,
    usable,
    staleEntries,
    handleAddToBad,
    handleAddToUsable,
    resetLists,
    offerExportAfterResult,
    runSample: handleRunSample,
    ensureConsent,
  });

  // SNS の投稿のリンク（?sample=1・?label=1・?q=…。src/lib/campaign-link.ts）。開いたときに1回だけ読み、アドレスから消す
  // （# の後ろ（共有のリンク #r=…）は残す。読み込むかどうかは useRoutineTransfer が確かめる）。
  // sample=1 は通信しないサンプルの比較をすぐ出す。label=1 は成分表示の入力の画面を開くだけ（何も送らない）。q は入力欄に入れて案内を出すだけで送らない（同意済みなら候補を出す）
  const campaignHandledRef = useRef(false);
  useEffect(() => {
    if (campaignHandledRef.current) return;
    campaignHandledRef.current = true;
    const { pathname, search, hash } = window.location;
    const link = readCampaignLink(search);
    const cleaned = withoutCampaignParams({ pathname, search, hash });
    if (cleaned !== null) window.history.replaceState(window.history.state, '', cleaned);
    if (link.sample) handleRunSample(RUN_SAMPLE_LABEL);
    if (link.query) {
      // アドレスはブラウザにしか無いので、開いた後に入れる（最初の描画で入れると、サーバーで描いた入力欄と食い違う）
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setInput(link.query);
      setCampaignQuery(link.query);
      // タッチ端末ではソフトウェアキーボードを勝手に開かない（非タッチ端末だけ入力欄へフォーカス）
      if (!window.matchMedia('(pointer: coarse)').matches) {
        inputRef.current?.focus();
      }
    }
    // 共有のリンク（#r=…）でもあるときは、読み込みの確認を優先して開かない（2つの画面を重ねない）。
    // # の後ろは先に動く useRoutineTransfer の effect が消しているので、上の hash では確かめられない
    if (link.label && !openedFromShareLinkRef.current) setIsLabelInputOpen(true);
    // 開いたときだけ（このときの関数で動けばよい）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * 販売ページ（PR。rel に sponsored を付けたリンク）を同意の前に押したら、開く前に確認画面を出し、同意したら開く
   * （確認画面のボタンを押した操作のうちに開くので、ポップアップとして止められない）。閉じたら開かない。
   * 画面のどこにあるリンクも、この1か所で確かめる（中ボタンのクリックも）
   */
  const gateShopLink = (e: React.MouseEvent) => {
    if (hasConsented()) return;
    // 右ボタン（メニューを開く・アドレスのコピー）は開く操作ではないので見ない。開くのは左ボタン・Enter・中ボタン
    if (e.type === 'auxclick' && e.button !== 1) return;
    const link = e.target instanceof Element ? e.target.closest('a[rel~="sponsored"]') : null;
    if (!(link instanceof HTMLAnchorElement)) return;
    e.preventDefault();
    requestConsent('shop', () => {
      if (link.isConnected) link.click();
      else window.open(link.href, '_blank', 'noopener,noreferrer');
    });
  };

  const scrollToLatest = () => {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const behavior: ScrollBehavior = reduceMotion ? 'auto' : 'smooth';
    const last = messages[messages.length - 1];
    if (!isLoading && last?.role === 'assistant' && hasResultCard(last) && latestResultRef.current) {
      latestResultRef.current.scrollIntoView({ behavior, block: 'start' });
      return;
    }
    // 会話の欄だけをいちばん下へ（scrollIntoView は main も動かし、文字 200% で返事が画面の外へ出る）
    const list = messagesEndRef.current?.parentElement;
    list?.scrollTo({ top: list.scrollHeight, behavior });
  };

  // 最初の案内だけのときは動かさない（下の説明までスクロールして、案内とボタンが隠れないように）
  const conversationStarted = messages.length > 1 || isLoading;
  useEffect(() => {
    if (conversationStarted) scrollToLatest();
  }, [messages, isLoading, conversationStarted]);

  /** 開発用のサンプル（サイドバーのボタン） */
  const handleLoadSample = () => {
    // 利用者のコスメがあるとサンプルは比べないので、入れない（handleRunSample と同じ。利用者のリストを勝手に消さない）
    if (hasOwnProducts(badRef.current, getUsableSnapshot())) {
      showToast('リストにあなたのコスメがあるため、テストデータを入れませんでした。先にリストをクリアしてください', 'error');
      return;
    }
    loadSampleLists();
    showToast(`テストデータを読み込みました！「${DIFFERENTIAL_LABEL}」を押せます`);
  };

  /** 押した「閉じる」が消えたあとのフォーカス。タッチの端末では会話の欄へ（入力欄だとキーボードが開く）。ほかは入力欄へ */
  const focusAfterClosing = () => {
    if (window.matchMedia('(pointer: coarse)').matches) mainRef.current?.focus({ preventScroll: true });
    else inputRef.current?.focus();
  };

  const routineCount = badProducts.length + usable.length;
  // アプリ内ブラウザから Safari・Chrome へ移すリスト（画像での保存と同じ。リストが変わったときだけ作り直す）
  const handoffSnapshot = useMemo(() => exportableSnapshot(badProducts, usable), [badProducts, usable]);

  /** スキャナーで読めたとき（true で閉じる。文字列は理由として出し、開いたままにする） */
  const handleScanSuccess = (barcode: string): true | string => {
    // 応答待ちならスキャナーを開いたまま理由を出す（読めたバーコードを黙って捨てない）
    // コスメ探偵のマイルーティンの QR コードなら、読み込むか確かめる
    const fragment = shareFragment(barcode);
    if (fragment) {
      setIsScannerOpen(false);
      void importFromFragment(fragment);
      return true;
    }
    if (isBusy()) return WAIT_MESSAGE;
    // 化粧品の JAN/EAN/UPC（8〜14桁の数字）だけ。ほかの QR コード（URL など）は送らない
    const digits = barcode.normalize('NFKC').replace(/[\s-]/g, '');
    if (!/^\d{8,14}$/.test(digits)) {
      return '化粧品のバーコード（8〜14桁の数字）ではありません。商品のJANバーコードを読み取ってください。';
    }
    void handleBarcodeScanned(digits);
    return true;
  };

  /** 候補のトレイで製品を選んだ */
  const handleSelectTrayProduct = (product: Product) => {
    // 応答待ちなら、入力と候補を残したまま案内する（選んだ製品を黙って捨てない）
    if (isBusy()) {
      showToast(WAIT_MESSAGE, 'error');
      return;
    }
    // キーボードで候補を選んだときは、消える候補から入力欄へフォーカスを戻す
    const fromTray = !!document.activeElement?.closest(`#${SEARCH_TRAY_ID}`);
    setCampaignQuery(null);
    setIsTrayOpen(false);
    setInput('');
    if (fromTray) inputRef.current?.focus();
    handleSelectProductToAnalyze(product);
  };

  return (
    <ConsentGateContext.Provider value={ensureConsent}>
    <RegisteredProductsContext.Provider value={registeredProducts}>
    <div onClickCapture={gateShopLink} onAuxClickCapture={gateShopLink} className="flex flex-col h-dvh bg-surface text-ink font-sans">
      {/* 利用規約・プライバシーポリシーと Cookie の使用への同意の確認画面（押した操作の前に開く。useConsentGate.tsx） */}
      {consentDialog}
      <ChatLiveRegions
        toastMessage={toastMessage}
        toastKind={toastKind}
        isDrawerModal={isDrawerModal}
        isTrayVisible={isTrayVisible}
        trayCandidateCount={trayCandidates.length}
        announcement={announcement}
        alertText={alertText}
      />

      <ChatHeader
        scanButtonRef={scanButtonRef}
        labelButtonRef={labelButtonRef}
        menuButtonRef={menuButtonRef}
        isDrawerModal={isDrawerModal}
        isSidebarOpen={isSidebarOpen}
        routineCount={routineCount}
        staleCount={staleIds.size}
        onOpenScanner={() => setIsScannerOpen(true)}
        onOpenLabelInput={() => setIsLabelInputOpen(true)}
        onToggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)}
      />

      {/* Instagram・Threads・LINE などのアプリ内ブラウザだけ：リストを Safari・Chrome へ移す案内 */}
      <InAppBrowserBanner
        snapshot={handoffSnapshot}
        onOpenExport={handleExportImage}
        onDismissed={focusAfterClosing}
        inert={isDrawerModal}
      />

      {/* 比較の結果・コスメの登録のあとだけ：ホーム画面への追加の案内（アプリ内ブラウザでは出ない） */}
      <InstallBanner
        reached={hasCompared || hasAddedProduct}
        snapshot={handoffSnapshot}
        onOpenExport={handleExportImage}
        onClosed={focusAfterClosing}
        inert={isDrawerModal}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex overflow-hidden">
        {/* Chat Stream Section */}
        {/* 帯・お知らせ・入力欄だけで画面の高さを超えるとき（文字 200% など）は、切らずに全体をスクロールする。
            relative：sr-only の文字（position: absolute）でページ自体が縦に伸びないように */}
        <main ref={mainRef} tabIndex={-1} inert={isDrawerModal} className="relative flex-1 flex flex-col min-w-0 overflow-y-auto bg-surface focus:outline-hidden">
          <RoutineSummaryBar
            badCount={badProducts.length}
            usableCount={usable.length}
            isSidebarOpen={isSidebarOpen}
            onOpenSidebar={() => setIsSidebarOpen(true)}
            onRunDifferential={requestDifferential}
            busy={isLoading}
            staleEntries={staleEntries}
          />

          <MessageList
            messages={messages}
            overview={conversationStarted ? null : overview}
            isLoading={isLoading}
            loadingText={loadingText}
            usedActions={usedActions}
            actions={{
              onSelectToAnalyze: handleSelectProductToAnalyze,
              onAddToBad: handleAddToBad,
              onAddToUsable: handleAddToUsable,
              onFindAlternatives: handleFindAlternatives,
              onAutoFindAlternatives: autoFindAlternatives,
              getRoutine,
              onPriceLookup: handleAlternativePriceLookup,
              onExportImage: handleExportImage,
              onQuickReply: handleQuickReply,
            }}
            onAbort={() => {
              abortRequest();
              // 押したボタンは止まると消えるので、入力欄へ移す
              inputRef.current?.focus();
            }}
            latestResultRef={latestResultRef}
            messagesEndRef={messagesEndRef}
          />

          <ChatInputBar
            input={input}
            setInput={setInput}
            inputRef={inputRef}
            busy={isLoading}
            spendLimit={spendLimit}
            // 入力欄がリンクの語のままのときだけ案内を出す（送る・ボタンを押すと入力欄は空になる。同意の確認を閉じたら残る）
            campaignQuery={input === campaignQuery ? campaignQuery : null}
            onDismissCampaignQuery={() => setCampaignQuery(null)}
            onCloseCampaignQuery={() => {
              setCampaignQuery(null);
              focusAfterClosing();
            }}
            onSubmit={() => void handleSendMessage()}
            onOpenScanner={() => setIsScannerOpen(true)}
            isTrayVisible={isTrayVisible}
            setIsTrayOpen={setIsTrayOpen}
            clearCandidates={clearCandidates}
            trayCandidates={trayCandidates}
            liveBrands={liveBrands}
            trayCredits={trayCredits}
            onSelectTrayProduct={handleSelectTrayProduct}
            onAddToBad={handleAddToBad}
            onAddToUsable={handleAddToUsable}
          />
        </main>

        {/* スマホ：モーダルの引き出し（不透明な面 + 40% のスクリム）。デスクトップ：右の固定サイドバー */}
        {isSidebarOpen && (
          <div aria-hidden className="fixed inset-0 z-40 bg-gray-900/40 lg:hidden" onClick={closeSidebar} />
        )}
        <div
          id="routine-drawer"
          role={isDrawerModal ? 'dialog' : undefined}
          aria-modal={isDrawerModal || undefined}
          aria-labelledby={isDrawerModal ? 'routine-drawer-title' : undefined}
          // 開くときは即座に表示（閉じるボタンにフォーカスできるように）、閉じるときはスライドし終えてから隠す
          className={`fixed inset-y-0 right-0 z-50 w-full max-w-[420px] shadow-2xl duration-300 lg:static lg:z-auto lg:w-80 lg:max-w-none lg:shadow-none lg:translate-x-0 lg:visible motion-reduce:transition-none ${
            isSidebarOpen ? 'translate-x-0 transition-[translate]' : 'translate-x-full invisible transition-[translate,visibility]'
          }`}
        >
          <RoutineSidebar
            badProducts={badProducts}
            usable={usable}
            onClose={closeSidebar}
            closeButtonRef={drawerCloseRef}
            staleIds={staleIds}
            onRemoveBad={handleRemoveBad}
            onRemoveUsable={handleRemoveUsable}
            onConfirmUsable={handleConfirmUsable}
            onSetInUse={handleSetInUse}
            onClearBad={() => setClearTarget('bad')}
            onClearUsable={() => setClearTarget('usable')}
            busy={isLoading}
            onCheckCurrentUse={() => {
              // 応答待ちなら引き出しを閉じずに案内する（閉じてから断ると、何が起きたか分からない）
              if (isBusy()) return showToast(WAIT_MESSAGE, 'error');
              closeSidebar();
              handleCheckCurrentUse();
            }}
            onRunDifferential={() => {
              if (isBusy()) return showToast(WAIT_MESSAGE, 'error');
              closeSidebar();
              handleRunDifferential();
            }}
            symptoms={symptoms}
            onToggleSymptom={handleToggleSymptom}
            onRunSymptomComparison={(c) => {
              if (isBusy()) return showToast(WAIT_MESSAGE, 'error');
              closeSidebar();
              // 送るのは製品だけ（タグの名前は利用者の吹き出しにだけ出す）
              handleRunDifferential({ label: c.label, productIds: c.products.map((p) => p.id) });
            }}
            onLoadSample={handleLoadSample}
            onExportImage={handleExportImage}
            onImportImage={(file) => void handleImportImage(file)}
          />
        </div>
      </div>

      <ChatDialogs
        lists={lists}
        transfer={transfer}
        isScannerOpen={isScannerOpen}
        setIsScannerOpen={setIsScannerOpen}
        onScanSuccess={handleScanSuccess}
        isLabelInputOpen={isLabelInputOpen}
        setIsLabelInputOpen={setIsLabelInputOpen}
        onLabelSubmit={handleLabelSubmit}
        scanButtonRef={scanButtonRef}
        labelButtonRef={labelButtonRef}
        menuButtonRef={menuButtonRef}
        inputRef={inputRef}
      />
    </div>
    </RegisteredProductsContext.Provider>
    </ConsentGateContext.Provider>
  );
};
