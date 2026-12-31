import { useCallback, useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { ChatMessage, Product, UserRoutineState } from '@/lib/types';
import { productLabel, shownLabels } from '@/lib/display-brand';
import { ChatResponse, postChat } from '@/lib/client/chat-request';
import type { UsableEntry } from '@/lib/usable-products';
import type { LabelInput } from '../label/LabelInputModal';
import {
  alternativesOf,
  announcementOf,
  DEFAULT_LOADING_TEXT,
  LONG_WAIT_NOTE,
  messageMeta,
  pickReply,
  RETRY_LABEL,
  retryable,
  searchAgainOf,
  STILL_WORKING_AFTER_MS,
  WAIT_MESSAGE,
} from './chat-helpers';
import { dispatchQuickReply } from './quick-reply-dispatch';
import { fetchAutoAlternatives } from '@/lib/client/auto-alternatives';
import { withoutSizeVariants } from '@/lib/search/size-option';
import type { AddResult, ShowToast } from './useRoutineLists';
import { narrowedRoutine } from '@/lib/symptom-tags';
import { hasConsented } from '@/lib/consent';
import type { ConsentReason } from '../legal/consent-reasons';

/** useChatRequests が使う、ほかのフック・ChatContainer の値と処理 */
export interface ChatRequestDeps {
  setMessages: Dispatch<SetStateAction<ChatMessage[]>>;
  input: string;
  setInput: Dispatch<SetStateAction<string>>;
  inputRef: RefObject<HTMLInputElement | null>;
  showToast: ShowToast;
  /** 候補トレイ（useTypeahead） */
  setIsTrayOpen: (open: boolean) => void;
  skipSearchFor: (text: string) => void;
  setIsScannerOpen: (open: boolean) => void;
  setIsLabelInputOpen: (open: boolean) => void;
  /** 2つのリスト（useRoutineLists） */
  routine: UserRoutineState;
  usable: UsableEntry[];
  staleEntries: UsableEntry[];
  handleAddToBad: (product: Product) => AddResult;
  handleAddToUsable: (product: Product) => AddResult;
  resetLists: () => void;
  /** 比較の結果のあとの「リストを画像で保存しませんか？」（useRoutineTransfer） */
  offerExportAfterResult: () => void;
  /** 「💡 サンプル（例）で比較を試す」（ChatContainer。通信しない） */
  runSample: (label: string) => void;
  /** 同意していなければ確認画面で確かめる（同意したら true。useConsentGate.tsx） */
  ensureConsent: (reason: ConsentReason) => Promise<boolean>;
}

/** 同意を確かめても送らなかったときに、成分表示の入力の画面に出す文 */
const NOT_CONSENTED_MESSAGE = '同意していないため、送りませんでした。分析するには「分析する」を押して、同意してください。';

/** サーバーに頼む操作（送信・バーコード・成分表示・比較・組み合わせ・価格・代わりの商品）と、クイック返信ボタン */
export function useChatRequests(deps: ChatRequestDeps) {
  const {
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
    runSample,
    ensureConsent,
  } = deps;
  const [isLoading, setIsLoading] = useState(false);
  // 一度押した有料の調べもののボタン（吹き出しの id と文言）。同じ吹き出しで何度も調べない
  const [usedActions, setUsedActions] = useState<ReadonlySet<string>>(new Set());
  // 失敗した頼みごと（「もう一度送る」で同じ内容を送る）。失敗の吹き出しの id ごと
  const retryRef = useRef(new Map<string, () => Promise<unknown>>());
  // 応答を待っている要求（「中止」で止める）
  const abortRef = useRef<AbortController | null>(null);
  // サーバーに頼む操作は1つずつ。再描画を待たずに判定するため ref（2回押しで有料の調べものを2回しない・返信の順序を保つ）
  const busyRef = useRef(false);
  // いまの比較リスト（「もう一度送る」で、失敗したときではなく今のリストを送る）
  const routineRef = useRef<UserRoutineState | null>(null);
  const [loadingText, setLoadingText] = useState(DEFAULT_LOADING_TEXT);
  // 読み上げ用：返答が届いた・失敗した（ライブリージョンは常に置き、中身だけ替える）
  const [announcement, setAnnouncement] = useState('');
  const [alertText, setAlertText] = useState('');
  useEffect(() => {
    routineRef.current = routine;
  });

  /** サーバーの応答を待っているか（待っている間はほかの頼みごとを受け付けない） */
  const isBusy = () => busyRef.current;
  /** 応答を待っている要求を止める（「中止」） */
  const abortRequest = () => abortRef.current?.abort();

  /**
   * サーバーに送る前に、利用規約・Cookie の使用への同意を確かめる。同意していれば待たない（応答待ちの判定を続けて行う）。
   * 確認画面を閉じたら false（押した操作はしない。入力した文もそのまま）
   */
  const consentToSend = async () => hasConsented() || (await ensureConsent('server'));

  /**
   * サーバーに頼む操作の共通の流れ：利用者の吹き出し → 返答の吹き出し（失敗ならサーバーの文か決まった文）。
   * 応答待ちの間は受け付けず、案内を出して null を返す
   */
  const runChatAction = async (
    userContent: string,
    body: Record<string, unknown>,
    toMessage: (data: ChatResponse) => Partial<ChatMessage>,
    options: {
      loadingText?: string;
      /** 失敗の吹き出しを変える（状態コードごとの案内・入力し直しのボタン） */
      failure?: (result: { status: number | null; message: string }) => Partial<ChatMessage>;
      /** もう一度送るときの比較リストを絞る（タグで絞った比較は、その時のリストから同じ製品だけを送る） */
      narrowRoutine?: (routine: UserRoutineState) => UserRoutineState;
      /**
       * もう一度送るときの吹き出しの文を、送る比較リストから作り直す（消した製品の名前を出さない）。
       * 送っても意味がないとき（比べる製品が足りない）は skip に案内を入れて、送らない
       */
      retryText?: (routine: UserRoutineState) => { text: string } | { skip: string };
    } = {}
  ): Promise<ChatResponse | null> => {
    if (busyRef.current) {
      showToast(WAIT_MESSAGE, 'error');
      return null;
    }
    // 同意していなければ確認画面を開き、同意したらそのまま送る（閉じたら何もしない。吹き出しも出さない）
    if (!hasConsented()) {
      if (!(await ensureConsent('server'))) return null;
      if (busyRef.current) {
        showToast(WAIT_MESSAGE, 'error');
        return null;
      }
    }
    busyRef.current = true;
    const loading = options.loadingText ?? DEFAULT_LOADING_TEXT;
    setLoadingText(loading);
    setIsLoading(true);
    setAnnouncement(loading);
    setAlertText('');
    setMessages((prev) => [...prev, { ...messageMeta('user'), role: 'user', content: userContent }]);
    const controller = new AbortController();
    abortRef.current = controller;
    // 長くかかるときは、まだ調べていることを伝える（止めたいときは「中止」）
    const stillWorking = setTimeout(() => {
      const text = 'まだ調べています。もう少しお待ちください（止めるときは「中止」）';
      setLoadingText(text);
      setAnnouncement(text);
    }, STILL_WORKING_AFTER_MS);
    try {
      const result = await postChat(body, controller.signal);
      if (result.ok) {
        const reply: ChatMessage = { ...messageMeta('bot'), role: 'assistant', content: result.data.reply, ...toMessage(result.data) };
        setMessages((prev) => [...prev, reply]);
        setAnnouncement(announcementOf(reply.content));
        if (reply.differentialAnalysis) offerExportAfterResult();
        return result.data;
      }
      const custom = options.failure?.(result);
      const failure: ChatMessage = {
        ...messageMeta('err'),
        role: 'assistant',
        content: result.message,
        isError: true,
        ...custom,
        // 頼み直して結果が変わりうる失敗（通信・時間切れ・中止・サーバーの問題）だけ、同じ頼みごとをもう一度送れるようにする。
        // 入力の誤り（400 等）・回数の制限（429。すぐ頼み直しても同じ）には出さない
        quickReplies: [...(retryable(result.status) ? [RETRY_LABEL] : []), ...(custom?.quickReplies ?? [])],
      };
      if (retryable(result.status)) {
        // 比較リストを送る頼みごとは、失敗したときではなく、押したときのリストで送る
        const narrow = options.narrowRoutine ?? ((r: UserRoutineState) => r);
        retryRef.current.set(failure.id, async () => {
          const current = 'routine' in body && routineRef.current ? narrow(routineRef.current) : null;
          const retry = current && options.retryText ? options.retryText(current) : { text: userContent };
          if ('skip' in retry) {
            showToast(retry.skip, 'error');
            return null;
          }
          return runChatAction(retry.text, current ? { ...body, routine: current } : body, toMessage, options);
        });
      }
      setMessages((prev) => [...prev, failure]);
      setAnnouncement('');
      setAlertText(failure.content);
      return null;
    } finally {
      clearTimeout(stillWorking);
      abortRef.current = null;
      busyRef.current = false;
      setIsLoading(false);
    }
  };

  const handleSendMessage = async (textToSend?: string) => {
    const messageText = (textToSend || input).trim();
    if (!messageText) return;
    if (busyRef.current) {
      showToast(WAIT_MESSAGE, 'error');
      return;
    }
    // 入力欄を空にする前に確かめる（確認画面を閉じたら、入力した文はそのまま残す）
    if (!(await consentToSend())) return;
    setInput('');
    setIsTrayOpen(false);
    const data = await runChatAction(
      messageText,
      { message: messageText, routine },
      (data) => ({
        ...pickReply(data, ['productSuggestions', 'singleAnalysis', 'differentialAnalysis', 'priceResult', 'quickReplies']),
        ...alternativesOf(data),
        ...searchAgainOf(data),
      }),
      { loadingText: `調べています${LONG_WAIT_NOTE}...` }
    );
    // 入力して送れなかったときは、その文を入力欄に戻す（その間に何か入力していれば、そのまま）。
    // ボタンの文は戻さない（入力していない文を入力欄に入れない）
    if (!data && !textToSend) {
      setInput((current) => {
        if (current) return current;
        skipSearchFor(messageText);
        return messageText;
      });
    }
    // 入力して送ったときは入力欄に戻す（送信ボタンが無効になってフォーカスが失われないように）
    if (!textToSend) inputRef.current?.focus();
  };

  const handleBarcodeScanned = async (barcode: string) => {
    setIsScannerOpen(false);
    await runChatAction(
      `📷 バーコード（${barcode}）をスキャンしました`,
      { action: 'barcode_lookup', barcode, routine },
      (data) => pickReply(data, ['singleAnalysis', 'quickReplies']),
      { loadingText: `バーコードの商品を調べています${LONG_WAIT_NOTE}...` }
    );
  };

  /**
   * お店の商品検索の製品の成分を調べる。サーバーは JAN コードがあればまずバーコードで調べ（見つかれば分析）、
   * 無ければ・見つからなければ商品名で調べて、見つかった製品を候補として出す。分析を比較リストと照合するため、リストを送る
   */
  const lookupShopProduct = async (product: Product) => {
    await runChatAction(
      `「${product.name}」の成分を詳しく知りたい`,
      { action: 'lookup_product', selectedProduct: product, routine },
      (data) => pickReply(data, ['singleAnalysis', 'productSuggestions', 'quickReplies']),
      { loadingText: 'Webで成分を調べています（1分ほどかかることがあります）...' }
    );
  };

  /**
   * 成分が分からなかった商品を、ブランド名と商品名で Web で調べ直す。全成分が見つかった製品を候補として出す。
   * サーバーにもう全成分がある製品なら、比較リストと照合した分析が返る
   */
  const handleResearchProduct = async (label: string, product: Product) => {
    await runChatAction(
      label,
      { action: 'research_product', selectedProduct: product, routine },
      (data) => pickReply(data, ['singleAnalysis', 'productSuggestions', 'quickReplies']),
      { loadingText: 'Webで成分を調べています（1分ほどかかることがあります）...' }
    );
  };

  /**
   * 分析した商品と同じ種類で、原因候補の成分を含まない商品を探す（分析カードのボタン）。
   * お店の商品検索で探し、成分を確かめた商品だけを出す（サーバーは種類の名前と決まった語だけでお店を検索する）。
   * 比較リストの原因候補も避けるため、リストを送る
   */
  const handleFindAlternatives = async (product: Product) => {
    await runChatAction(
      `「${product.name}」と同じ種類で、原因候補の成分を含まない商品を探したい`,
      { action: 'find_alternatives', selectedProduct: product, routine },
      (data) => ({ ...pickReply(data, ['productSuggestions', 'quickReplies']), ...alternativesOf(data) }),
      { loadingText: `代わりの商品を探しています${LONG_WAIT_NOTE}...` }
    );
  };

  /**
   * 代わりの商品の無いカードが自動で探す（useAutoAlternatives.ts）。会話の応答待ちにはしない（吹き出しも出さない）。
   * 比較リストの原因候補も避けるため、そのときのリストを送る
   */
  const autoFindAlternatives = useCallback((product: Product) => fetchAutoAlternatives(product, routineRef.current), []);

  /** いまの比較リスト（分析カードが AI の評価を頼むときに、照合のため送る） */
  const getRoutine = useCallback(() => routineRef.current, []);

  /** 分析した商品の販売価格を調べる（サーバーはブランド名と商品名だけで検索する） */
  const handlePriceLookup = async (label: string, product: Product) => {
    await runChatAction(
      label,
      { action: 'price_lookup', selectedProduct: product },
      (data) => pickReply(data, ['priceResult', 'quickReplies']),
      { loadingText: '販売価格を調べています...' }
    );
  };

  /** 代わりの商品のカードの「楽天・Yahoo!の価格一覧を見る」 */
  const handleAlternativePriceLookup = (product: Product) =>
    void handlePriceLookup(`💴 「${product.name}」の価格を調べる`, product);

  /** 入力された成分表示を分析する（サーバーはパーサーと成分DBだけで分析し、保存しない） */
  const handleLabelSubmit = async (label: LabelInput): Promise<boolean | string> => {
    // 前の応答を待っている間は受け付けない（返信の順序が入れ替わらないように）。理由は入力の画面に出す
    if (busyRef.current) return WAIT_MESSAGE;
    // 入力の画面を閉じる前に確かめる（確認画面は入力の画面の上に重ね、閉じたら入力の画面に戻る）
    if (!(await consentToSend())) return NOT_CONSENTED_MESSAGE;
    if (busyRef.current) return WAIT_MESSAGE;
    setIsLabelInputOpen(false);
    const data = await runChatAction(
      `📝 成分表示を入力しました${label.name ? `（${label.name}）` : ''}`,
      { action: 'analyze_label', label, routine },
      (reply) => pickReply(reply, ['singleAnalysis', 'quickReplies']),
      {
        // 入力した成分表示は入力欄に残っているので、開き直してやり直せる
        failure: (result) => ({
          content: `${result.message}\n\n入力した成分表示は残っているので、開き直してもう一度お試しください。`,
          quickReplies: ['📝 成分表示を入力する'],
        }),
      }
    );
    return !!data?.singleAnalysis;
  };

  const handleSelectProductToAnalyze = async (shown: Product) => {
    const product = withoutSizeVariants(shown);
    // お店の商品検索の製品は成分が分からない。サーバーがバーコード、商品名の順に調べる
    if (product.id.startsWith('shop_')) {
      await lookupShopProduct(product);
      return;
    }
    await runChatAction(
      `「${productLabel(product)}」の成分を詳しく知りたい`,
      { action: 'analyze_single', selectedProduct: product, routine },
      (data) => pickReply(data, ['singleAnalysis', 'quickReplies'])
    );
  };

  const appendLocalExchange = (label: string, reply: string, quickReplies?: string[]) => {
    setMessages((prev) => [
      ...prev,
      { ...messageMeta('user-quick'), role: 'user', content: label },
      { ...messageMeta('bot-local'), role: 'assistant', content: reply, quickReplies },
    ]);
  };

  /** クイック返信ボタンの処理（どのボタンで何をするかは quick-reply-dispatch.ts） */
  const handleQuickReply = (label: string, sourceMessage: ChatMessage) =>
    dispatchQuickReply(label, sourceMessage, {
      openScanner: () => setIsScannerOpen(true),
      openLabelInput: () => setIsLabelInputOpen(true),
      isBusy,
      showToast,
      isUsed: (usedKey) => usedActions.has(usedKey),
      markUsed: (usedKey) => setUsedActions((prev) => new Set(prev).add(usedKey)),
      takeRetry: (messageId) => {
        const retry = retryRef.current.get(messageId);
        retryRef.current.delete(messageId);
        return retry;
      },
      sendMessage: (text) => void handleSendMessage(text),
      addToBad: handleAddToBad,
      addToUsable: handleAddToUsable,
      priceLookup: (label, product) => void handlePriceLookup(label, product),
      researchProduct: (label, product) => void handleResearchProduct(label, product),
      findAlternatives: (product) => void handleFindAlternatives(product),
      resetLists,
      runSample,
      appendLocalExchange,
      focusInput: () => inputRef.current?.focus(),
    });

  /**
   * 肌荒れしたコスメの原因候補を調べる。only はタグで絞った比較（src/lib/symptom-tags.ts）：送るのはその製品だけで、
   * タグは送らない（タグの名前は利用者の吹き出しにだけ出す。吹き出しはサーバーに送らない）
   */
  const handleRunDifferential = async (only?: { label: string; productIds: readonly string[] }) => {
    const narrowRoutine = only ? (r: UserRoutineState) => narrowedRoutine(r, only.productIds) : undefined;
    const sent = narrowRoutine ? narrowRoutine(routine) : routine;
    if (sent.badProducts.length === 0) {
      // タグで絞った製品が押すまでに無くなったときは、何もしなかった理由を出す（ふつうの比較は今まで通り）
      if (only) showToast('チェックした商品がリストに無いため、調べませんでした', 'error');
      return;
    }
    const textFor = (r: UserRoutineState) => {
      const names = r.badProducts.map((p) => p.name).join('、');
      return only
        ? `⚡️ 「${only.label}」にチェックした肌荒れコスメ（${names}）の、原因になりうる成分の候補を絞り込んでください`
        : `⚡️ 肌荒れコスメ（${names}）の、原因になりうる成分の候補を絞り込んでください`;
    };
    await runChatAction(
      textFor(sent),
      { action: 'differential', routine: sent },
      (data) => pickReply(data, ['differentialAnalysis', 'quickReplies']),
      {
        loadingText: '原因候補の成分を絞り込んでいます...',
        narrowRoutine,
        // 比べる肌荒れしたコスメがもう無い（消した・移した）なら、送っても「追加してください」になるだけなので送らない
        retryText: (r) =>
          r.badProducts.length === 0 ? { skip: '比べる肌荒れしたコスメがリストに無いため、送りませんでした' } : { text: textFor(r) },
      }
    );
  };

  /** 画面のボタンから差分分析を始める（応答待ちなら案内だけ出す） */
  const requestDifferential = () => {
    if (busyRef.current) return showToast(WAIT_MESSAGE, 'error');
    void handleRunDifferential();
  };

  /** 使えるコスメのうち、今も使っているものの組み合わせを調べる（サーバーはルールだけで判定する） */
  const handleCheckCurrentUse = async () => {
    const inUse = usable.filter((e) => e.inUse);
    if (inUse.length < 2) return;
    // 送った時点の、3か月以上前に追加した製品（結果のカードで確かめてもらう）
    // 名前は結果のカードと同じ（お店の商品は飾り・検索用の語を外した名前。shownLabels）
    const staleProductNames = staleEntries.map((e) => shownLabels(e.product).name);
    const textFor = (products: readonly Product[]) =>
      `🧴 今使っているコスメ（${products.map((p) => shownLabels(p).name).join('、')}）の組み合わせを調べてください`;
    await runChatAction(
      textFor(inUse.map((e) => e.product)),
      // 比較リストは使わないので送らない
      {
        action: 'check_current_use',
        routine: { badProducts: [], safeProducts: [], currentlyUsing: routine.currentlyUsing },
      },
      (data) => {
        const check = data.currentUseCheck as ChatMessage['currentUseCheck'];
        return {
          ...pickReply(data, ['quickReplies']),
          currentUseCheck: check && { ...check, ...(staleProductNames.length > 0 && { staleProductNames }) },
        };
      },
      {
        loadingText: '組み合わせを確かめています...',
        // もう一度送るときも比較リストは送らない（その時の「今も使っている」だけ）
        narrowRoutine: (r) => ({ badProducts: [], safeProducts: [], currentlyUsing: r.currentlyUsing }),
        // 組み合わせは2点から（押したときと同じ決まり）
        retryText: (r) =>
          r.currentlyUsing.length < 2
            ? { skip: '今も使っているコスメが2点未満のため、送りませんでした' }
            : { text: textFor(r.currentlyUsing) },
        failure: (result) =>
          result.status === 400
            ? {
                content:
                  '「使えるコスメ」の内容を確認できませんでした。最近追加したコスメをいったん削除して、追加し直してください。',
              }
            : {},
      }
    );
  };

  return {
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
  };
}
