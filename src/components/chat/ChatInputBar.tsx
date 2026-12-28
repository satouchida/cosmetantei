'use client';

import React, { useEffect, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { Camera, Search, Send, X } from 'lucide-react';
import { Product } from '@/lib/types';
import { LiveSearchCandidateTray } from '../search/LiveSearchCandidateTray';
import { LegalLinks } from '@/components/legal/LegalPage';
import { SpendLimitNotice } from '@/components/chat/SpendLimitNotice';
import { LiveRegion } from '@/components/ui/LiveRegion';
import { dismissSpendLimit, getSpendLimitSnapshot } from '@/lib/client/spend-limit-store';
import { SEARCH_TRAY_ID } from './chat-helpers';

/** 案内バーに表示する語の上限（320px の画面でも 1〜2 行に収め、送信の案内が切れないようにする） */
const MAX_CAMPAIGN_CUE_DISPLAY = 24;

interface ChatInputBarProps {
  input: string;
  setInput: Dispatch<SetStateAction<string>>;
  inputRef: RefObject<HTMLInputElement | null>;
  busy: boolean;
  /** 有料の呼び出しが上限で断られたときの案内 */
  spendLimit: ReturnType<typeof getSpendLimitSnapshot>;
  /** SNS リンク（?q=…）から入力欄に入れた語（表示中は送信を促す案内を出す） */
  campaignQuery?: string | null;
  /** SNS リンクの案内を消す（入力欄を書き換えた・候補を選んだとき） */
  onDismissCampaignQuery?: () => void;
  /** SNS リンクの案内の「閉じる」を押した（案内を消し、フォーカスの行き先も決める） */
  onCloseCampaignQuery?: () => void;
  /** 入力欄の文を送る */
  onSubmit: () => void;
  onOpenScanner: () => void;
  /** 入力途中の候補（useTypeahead） */
  isTrayVisible: boolean;
  setIsTrayOpen: (open: boolean) => void;
  clearCandidates: () => void;
  trayCandidates: Product[];
  liveBrands: { name: string; kana?: string }[];
  trayCredits: ('rakuten' | 'yahoo')[];
  onSelectTrayProduct: (product: Product) => void;
  onAddToBad: (product: Product) => void;
  onAddToUsable: (product: Product) => void;
}

/** 入力欄のバー：上限の案内、入力欄（カメラ・送信のボタン）、候補のトレイ、規約などのリンク */
export const ChatInputBar: React.FC<ChatInputBarProps> = ({
  input,
  setInput,
  inputRef,
  busy,
  spendLimit,
  campaignQuery = null,
  onDismissCampaignQuery,
  onCloseCampaignQuery,
  onSubmit,
  onOpenScanner,
  isTrayVisible,
  setIsTrayOpen,
  clearCandidates,
  trayCandidates,
  liveBrands,
  trayCredits,
  onSelectTrayProduct,
  onAddToBad,
  onAddToUsable,
}) => {
  // 候補は入力欄の上に開くので、画面が低いと入力欄が下へ押し出される。入力中なら、見える位置まで main をスクロールする
  useEffect(() => {
    const field = inputRef.current;
    if (isTrayVisible && field && document.activeElement === field) field.closest('form')?.scrollIntoView({ block: 'nearest' });
  }, [isTrayVisible, trayCandidates.length, liveBrands.length, inputRef]);

  const closeTray = () => {
    setIsTrayOpen(false);
    inputRef.current?.focus();
  };
  /** 入力欄から候補の最初のボタンへ（下矢印キー） */
  const focusTray = () => {
    // 閉じるボタンではなく、最初の候補（ブランドか製品のボタン）へ
    document.getElementById(SEARCH_TRAY_ID)?.querySelector<HTMLElement>('button:not([data-tray-close]), a[href]')?.focus();
  };

  const highlightSend = Boolean(campaignQuery && input.trim() && !busy);
  const displayCampaignQuery =
    campaignQuery && [...campaignQuery].length > MAX_CAMPAIGN_CUE_DISPLAY
      ? `${[...campaignQuery].slice(0, MAX_CAMPAIGN_CUE_DISPLAY).join('')}…`
      : campaignQuery;

  return (
    <div className="px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-4 bg-surface">
      {/* 候補のトレイは見た目は入力欄の上、Tab の順番は入力欄の後（DOM は入力欄が先） */}
      <div className="max-w-[720px] mx-auto flex flex-col">
        {/* 上限の案内は、候補のトレイ（order-first）の下・入力欄のすぐ上 */}
        <LiveRegion mode="polite">
          {spendLimit && <SpendLimitNotice reason={spendLimit.reason} onDismiss={dismissSpendLimit} />}
        </LiveRegion>

        {/* SNS リンク（?q=…）から入ったときのコンパクトな案内。スクリーンリーダーには polite で読み上げ、案内にはフォーカスを移さない */}
        <LiveRegion mode="polite">
          {campaignQuery && (
            <div
              data-testid="campaign-query-cue"
              className="mb-1.5 flex items-center gap-2 rounded-xl border border-emerald-200 bg-tint-safe pl-3 pr-1 py-1 text-emerald-950 shadow-xs"
            >
              <Search className="w-4 h-4 shrink-0 text-primary" aria-hidden />
              <p className="flex-1 min-w-0 py-1 text-xs leading-snug">
                <span className="font-semibold [overflow-wrap:anywhere]">「{displayCampaignQuery}」</span>
                を入力しました。送信ボタンで調べられます
              </p>
              <button
                type="button"
                onClick={onCloseCampaignQuery}
                aria-label="入力の案内を閉じる"
                className="min-h-11 min-w-11 flex items-center justify-center rounded-full text-emerald-900 hover:bg-emerald-100 active:bg-emerald-200 shrink-0"
              >
                <X className="w-4 h-4" aria-hidden />
              </button>
            </div>
          )}
        </LiveRegion>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
          className={`scroll-my-2 min-h-[52px] p-0.5 flex items-center gap-1 bg-white border-[1.5px] ${
            highlightSend ? 'border-primary' : 'border-outline'
          } rounded-full shadow-sm focus-within:border-primary focus-within:outline focus-within:outline-1 focus-within:outline-primary`}
        >
          <button
            type="button"
            onClick={onOpenScanner}
            aria-label="バーコードをカメラでスキャン"
            className="w-12 h-12 flex items-center justify-center text-sage-700 bg-surface-container-low hover:bg-surface-container-high active:bg-sage-100 rounded-full transition-colors shrink-0"
          >
            <Camera className="w-6 h-6" aria-hidden />
          </button>

          <input
            ref={inputRef}
            id="chat-input"
            type="text"
            enterKeyHint="send"
            value={input}
            // 候補の有無は上のステータスが読み上げる（テキストボックスに aria-expanded は付けられない）
            aria-controls={SEARCH_TRAY_ID}
            onKeyDown={(e) => {
              // 下矢印で候補へ、Escape で候補を閉じる（入力はそのまま）
              // 日本語入力の確定中は使わない（Safari は確定のキーで isComposing が false なので keyCode 229 も見る）
              if (!isTrayVisible || e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                focusTray();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setIsTrayOpen(false);
              }
            }}
            onChange={(e) => {
              const value = e.target.value;
              setInput(value);
              // 書き換えたら、リンクの案内を消す（案内の語と入力欄の語が食い違わないように）
              onDismissCampaignQuery?.();
              // 入力を消したら前の検索候補を破棄する（次の入力で古い候補が一瞬表示されないように）
              if (!value.trim()) clearCandidates();
            }}
            aria-label="商品名・ブランド名で検索"
            // 320px の画面でも切れない長さ（例は最初の吹き出しのボタンが見せる）。読み上げの名前は aria-label
            placeholder="商品名・ブランド名"
            className="flex-1 min-w-0 h-12 px-2 text-sm bg-transparent focus:outline-hidden text-ink placeholder:text-gray-500 truncate"
          />

          <button
            type="submit"
            disabled={!input.trim() || busy}
            aria-label="送信"
            className={`w-12 h-12 flex items-center justify-center bg-primary hover:bg-primary-active active:bg-sage-800 disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed text-on-primary rounded-full transition-colors shrink-0 ${
              highlightSend ? 'ring-2 ring-primary/40 ring-offset-2 shadow-md' : ''
            }`}
          >
            <Send className="w-5 h-5" aria-hidden />
          </button>
        </form>
        <div className="order-first">
        <LiveSearchCandidateTray
          id={SEARCH_TRAY_ID}
          busy={busy}
          query={input}
          candidates={trayCandidates}
          brands={liveBrands}
          credits={trayCredits}
          onSelectBrand={(brand) => {
            // ブランド名を入れて続けて入力できるようにする（候補はそのブランドの製品に絞り込まれる）
            onDismissCampaignQuery?.();
            setInput(`${brand} `);
            inputRef.current?.focus();
          }}
          isOpen={isTrayVisible}
          onClose={closeTray}
          onSelectProduct={onSelectTrayProduct}
          onAddToBad={(product) => {
            onAddToBad(product);
          }}
          onAddToUsable={(product) => {
            onAddToUsable(product);
          }}
        />
        </div>
        {/* 新しいタブで開く（このタブのリスト・メモ・チャットを消さない） */}
        <LegalLinks openInNewTab className="justify-center -mb-2" />
      </div>
    </div>
  );
};
