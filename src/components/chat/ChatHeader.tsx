'use client';

import React, { type RefObject } from 'react';
import { Camera, ClipboardList, FileText, ScanBarcode } from 'lucide-react';
import { STALE_AFTER_MONTHS } from '@/lib/usable-products';
import { touchTarget, wrapBar, wrapBarLead, wrapBarText } from '../ui/design';

interface ChatHeaderProps {
  /** スマホの引き出しの中のボタンから開いたダイアログを閉じたときの、フォーカスの戻り先 */
  scanButtonRef: RefObject<HTMLButtonElement | null>;
  labelButtonRef: RefObject<HTMLButtonElement | null>;
  menuButtonRef: RefObject<HTMLButtonElement | null>;
  isDrawerModal: boolean;
  isSidebarOpen: boolean;
  /** 2つのリストの点数の合計 */
  routineCount: number;
  /** 3か月以上前に追加した、今も使っている使えるコスメの数 */
  staleCount: number;
  onOpenScanner: () => void;
  onOpenLabelInput: () => void;
  onToggleSidebar: () => void;
}

/** 上のバー：ロゴ、バーコード読取・成分表示の入力のボタン、スマホの比較リストのボタン（数のバッジつき） */
export const ChatHeader: React.FC<ChatHeaderProps> = ({
  scanButtonRef,
  labelButtonRef,
  menuButtonRef,
  isDrawerModal,
  isSidebarOpen,
  routineCount,
  staleCount,
  onOpenScanner,
  onOpenLabelInput,
  onToggleSidebar,
}) => (
    <header inert={isDrawerModal} className={`${wrapBar} min-h-[56px] py-[3px] shrink-0 bg-white border-b border-sand-200 pl-3 pr-1 sm:px-4 z-10`}>
      {/* basis はロゴと「コスメ探偵」が1行で入る幅 */}
      <div className={`${wrapBarLead} basis-34`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- 小さな SVG のロゴ。画像最適化は不要 */}
        <img src="/icon.svg" alt="" width={36} height={36} className="w-[36px] h-[36px] shrink-0" />
        <div className="min-w-0">
          <h1 className={`font-bold text-ink text-lg leading-tight tracking-tight ${wrapBarText}`}>コスメ探偵</h1>
          <p className={`text-[0.8125rem] text-ink-muted hidden md:block ${wrapBarText}`}>
            <span>化粧品選びの参考に、肌荒れの原因に<wbr />なりうる成分の<wbr />候補を調べます</span>
          </p>
        </div>
      </div>

      <div className="ml-auto min-w-0 flex flex-wrap items-center justify-end gap-1 sm:gap-2">
        <button
          ref={scanButtonRef}
          type="button"
          onClick={onOpenScanner}
          aria-label="バーコード読取"
          className={`${touchTarget} flex items-center justify-center gap-2 sm:px-4 rounded-full text-ink hover:bg-surface-container active:bg-surface-container-high sm:border sm:border-sage-600 sm:text-sage-700 sm:hover:bg-sage-50 sm:active:bg-sage-100 text-sm font-semibold transition-colors`}
        >
          <ScanBarcode className="w-[24px] h-[24px] sm:w-[20px] sm:h-[20px] shrink-0" aria-hidden />
          <span className="hidden sm:inline">バーコード読取</span>
        </button>

        <button
          ref={labelButtonRef}
          type="button"
          onClick={onOpenLabelInput}
          title="パッケージの成分表示を入力・撮影"
          className={`${touchTarget} flex items-center justify-center gap-[6px] sm:gap-2 px-[12px] sm:px-4 max-[374px]:flex-col max-[374px]:gap-0 max-[374px]:px-0 max-[374px]:border-0 rounded-full text-ink hover:bg-surface-container active:bg-surface-container-high border border-sand-300 text-sm font-semibold transition-colors`}
        >
          <Camera className="w-[20px] h-[20px] shrink-0 sm:hidden" aria-hidden />
          <FileText className="w-[20px] h-[20px] shrink-0 hidden sm:block" aria-hidden />
          {/* 375px より狭い画面では、サイト名が切れないよう文字をアイコンの下に置く */}
          <span className="sm:hidden whitespace-nowrap max-[374px]:text-[0.6875rem] max-[374px]:leading-tight">成分撮影</span>
          <span className="hidden sm:inline">成分表示を入力</span>
        </button>

        <button
          ref={menuButtonRef}
          type="button"
          onClick={onToggleSidebar}
          aria-expanded={isSidebarOpen}
          aria-controls="routine-drawer"
          className={`lg:hidden ${touchTarget} flex items-center justify-center text-ink rounded-full hover:bg-surface-container active:bg-surface-container-high relative`}
        >
          {/* 帯・引き出しと同じアイコン（☰ だと「メニュー」と思われるため） */}
          <ClipboardList className="w-[24px] h-[24px]" aria-hidden />
          {/* 開閉は aria-expanded で伝え、名前は DOM テキストと sr-only で組む（WCAG 2.5.3） */}
          {/* 下の端で位置を決める：文字を大きくしてもアイコンの下半分を隠さない */}
          {routineCount > 0 ? (
            <>
              <span className="sr-only">比較リスト </span>
              <span
                className={`absolute bottom-[22px] right-[6px] min-w-[20px] min-h-[20px] px-[4px] rounded-full text-xs leading-none whitespace-nowrap font-semibold text-white flex items-center justify-center ${
                  staleCount > 0 ? 'bg-orange-700' : 'bg-rose-600'
                }`}
              >
                {routineCount}
              </span>
              <span className="sr-only">
                点{staleCount > 0 ? `、${STALE_AFTER_MONTHS}か月以上前に追加したコスメが${staleCount}点` : ''}
              </span>
            </>
          ) : (
            <span className="sr-only">比較リスト（0点）</span>
          )}
        </button>
      </div>
    </header>
);
