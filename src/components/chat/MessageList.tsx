'use client';

import React, { type RefObject } from 'react';
import { Bot } from 'lucide-react';
import { ChatMessage } from '@/lib/types';
import { AFFILIATE_DISCLOSURE } from '@/lib/site';
import { MessageBubble, type MessageActions } from './MessageBubble';
import { ScrollRegion } from '../ui/ScrollRegion';
import { hasResultCard } from './chat-helpers';

interface MessageListProps {
  messages: ChatMessage[];
  /** 会話が始まるまで出す説明（始まったら null） */
  overview?: React.ReactNode;
  isLoading: boolean;
  loadingText: string;
  usedActions: ReadonlySet<string>;
  actions: MessageActions;
  /** 応答を待っている要求を止める（「中止」） */
  onAbort: () => void;
  /** 結果カードを含む最新の返信の先頭（背の高いカードは上端を画面内に合わせる） */
  latestResultRef: RefObject<HTMLDivElement | null>;
  /** 会話の最後（短い返信・応答待ちはここまでスクロールする） */
  messagesEndRef: RefObject<HTMLDivElement | null>;
}

/** 会話の欄：吹き出し、応答待ちの行（「中止」つき）、アフィリエイトの表示 */
export const MessageList: React.FC<MessageListProps> = ({
  messages,
  overview,
  isLoading,
  loadingText,
  usedActions,
  actions,
  onAbort,
  latestResultRef,
  messagesEndRef,
}) => (
  <>
    {/* Messages Scroll Area */}
    {/* relative は ScrollRegion が付与：読み上げ用の sr-only（position: absolute）をこの中に収める。無いとページ全体が伸び、
        カードにフォーカスしたときにチャットではなくページがスクロールして画面が空になる */}
    {/* min-h：お知らせが長くても会話が読めなくならない高さ（足りない分は main がスクロールする） */}
    <ScrollRegion aria-label="会話の履歴" className="flex-1 min-h-19 overscroll-contain px-3 py-4 sm:p-6 space-y-4">
      {messages.map((msg, index) => {
        const isLatestResult = index === messages.length - 1 && msg.role === 'assistant' && hasResultCard(msg);
        return (
          <div key={msg.id} ref={isLatestResult ? latestResultRef : undefined} className={isLatestResult ? 'scroll-mt-4' : undefined}>
            <MessageBubble msg={msg} usedActions={usedActions} busy={isLoading} {...actions} />
          </div>
        );
      })}

      {isLoading && (
        <div className="flex gap-3 items-center text-sm text-ink-muted">
          <div className="w-8 h-8 rounded-full bg-primary text-on-primary flex items-center justify-center shrink-0 animate-pulse motion-reduce:animate-none">
            <Bot className="w-[18px] h-[18px]" aria-hidden />
          </div>
          <div className="flex items-center gap-1.5 bg-white px-4 py-3 rounded-2xl rounded-tl-sm border border-sand-200 shadow-xs">
            <div className="w-1.5 h-1.5 bg-sage-500 rounded-full animate-bounce motion-reduce:animate-none" />
            <div className="w-1.5 h-1.5 bg-sage-500 rounded-full animate-bounce motion-reduce:animate-none [animation-delay:0.2s]" />
            <div className="w-1.5 h-1.5 bg-sage-500 rounded-full animate-bounce motion-reduce:animate-none [animation-delay:0.4s]" />
            <span className="ml-1 font-medium">{loadingText}</span>
          </div>
          <button
            type="button"
            onClick={onAbort}
            className="min-h-12 px-4 rounded-full text-sm font-semibold text-ink-muted hover:text-ink hover:bg-surface-container active:bg-surface-container-high"
          >
            中止
          </button>
        </div>
      )}

      {overview}

      {/* アフィリエイトの表示：会話の最後に置き、スマホでも引き出しを開かずに見えるようにする（入力欄の下に固定すると画面を狭めるので、流れの中に置く） */}
      <p className="max-w-[720px] mx-auto pt-2 text-[0.8125rem] text-ink-muted text-center">{AFFILIATE_DISCLOSURE}</p>

      <div ref={messagesEndRef} />
    </ScrollRegion>
  </>
);
