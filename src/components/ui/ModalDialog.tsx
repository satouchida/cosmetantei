'use client';

import React, { useEffect, useRef } from 'react';

interface ModalDialogProps {
  /** 見出しの要素の id（読み上げで「〜 ダイアログ」と伝える） */
  labelledBy: string;
  /** Escape キーなどで閉じるとき */
  onClose: () => void;
  /** スマホでは画面下から出すシート（Material 3 のボトムシート）にする */
  sheet?: boolean;
  className?: string;
  /** 開いたボタンが閉じたときに見えなくなっている場合（スマホの引き出しの中など）に、代わりにフォーカスを移す先 */
  fallbackFocus?: () => HTMLElement | null;
  /**
   * false：Escape で閉じない（onClose も呼ばない）。それでもブラウザが閉じてしまったとき（Android の戻る操作等）だけ
   * onClose を呼ぶ。同意の確認画面のように、閉じずに答えてもらうダイアログに使う
   */
  dismissible?: boolean;
  /**
   * 後ろの暗い部分を押して閉じられる（既定は dismissible と同じ）。入力した文を失いやすいダイアログでは false にする
   */
  lightDismiss?: boolean;
  /** 上部に固定してスクロールさせない見出し領域（指定すると本文だけがスクロールする） */
  header?: React.ReactNode;
  children: React.ReactNode;
}

/** フォーカスを移せる、見えている要素か（visibility: hidden の引き出しの中は移せない） */
function isFocusable(el: HTMLElement | null): el is HTMLElement {
  return !!el && el.isConnected && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[inert]');
}

/** 押した位置がダイアログの枠の外（後ろの暗い部分）か。外を押すと、イベントの対象は <dialog> 自身になる */
function isOnBackdrop(e: React.MouseEvent<HTMLDialogElement>): boolean {
  if (e.target !== e.currentTarget) return false;
  const rect = e.currentTarget.getBoundingClientRect();
  return e.clientY < rect.top || e.clientY > rect.bottom || e.clientX < rect.left || e.clientX > rect.right;
}

/** closedby 属性に対応していないブラウザ（Safari）か。そこでは後ろを押したときの閉じ方を自前で行う */
function lacksClosedBy(): boolean {
  return !('closedBy' in HTMLDialogElement.prototype);
}

/**
 * Material 3 のモーダル。ブラウザの <dialog> を showModal() で開くので、
 * フォーカスは中に閉じ込められ、後ろの画面は操作も読み上げもされず、Escape で閉じられる
 */
export function ModalDialog({
  labelledBy,
  onClose,
  sheet = false,
  className = '',
  fallbackFocus,
  dismissible = true,
  lightDismiss = dismissible,
  header,
  children,
}: ModalDialogProps) {
  const ref = useRef<HTMLDialogElement | null>(null);
  // 閉じないダイアログは、どのブラウザでも後ろを押して閉じない（Escape と同じ決まり）
  const canLightDismiss = dismissible && lightDismiss;
  // 後ろの部分で押し始めたか（ダイアログの中で文字を選び、外で指を離したときは閉じない）
  const pressedOnBackdropRef = useRef(false);
  // 閉じるときの最新の値を使う（effect は開いたときに1回だけ動く）
  const fallbackRef = useRef(fallbackFocus);
  useEffect(() => {
    fallbackRef.current = fallbackFocus;
  });

  useEffect(() => {
    const dialog = ref.current;
    // 閉じたら開いたボタンにフォーカスを戻す（<dialog> が先に DOM から外れるとブラウザは戻さない）
    // Safari はクリックでボタンにフォーカスしないので body のことがある。そのときは開いたボタンが分からないものとする
    const active = document.activeElement;
    const opener = active instanceof HTMLElement && active !== document.body ? active : null;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      dialog?.close();
      // 開いたボタンが見えなくなっていたら（引き出しが閉じた等）、代わりの場所へ。どちらも無理なら何もしない
      const target = isFocusable(opener) ? opener : fallbackRef.current?.() ?? null;
      if (isFocusable(target)) target.focus();
    };
  }, []);

  const hasHeader = header !== undefined && header !== null && header !== false;
  const scrollLayout = hasHeader ? 'open:flex flex-col overflow-hidden' : 'overflow-y-auto';

  const position = sheet
    ? 'mt-auto mb-0 w-full max-w-none max-h-[92dvh] rounded-t-2xl sm:m-auto sm:max-w-lg sm:max-h-[calc(100dvh-2rem)] sm:rounded-2xl'
    : 'm-auto w-[calc(100%-2rem)] max-w-lg max-h-[calc(100dvh-2rem)] rounded-2xl';

  return (
    <dialog
      ref={ref}
      aria-labelledby={labelledBy}
      // 後ろの部分を押す・Escape で閉じる。ブラウザは cancel を出すので、下の onCancel で親の状態から閉じる
      closedby={canLightDismiss ? 'any' : undefined}
      onPointerDown={canLightDismiss ? (e) => {
        pressedOnBackdropRef.current = isOnBackdrop(e);
      } : undefined}
      onClick={canLightDismiss ? (e) => {
        if (lacksClosedBy() && pressedOnBackdropRef.current && isOnBackdrop(e)) onClose();
      } : undefined}
      // 閉じないダイアログでは Escape キーそのものを止める（Chrome は、操作の無いまま開いたダイアログを
      // cancel を出さずに閉じるため、onCancel では止められない）
      onKeyDown={dismissible ? undefined : (e) => {
        if (e.key === 'Escape') e.preventDefault();
      }}
      onCancel={(e) => {
        // ブラウザに閉じさせず、親の状態で閉じる（開閉の状態を一か所にする）
        e.preventDefault();
        if (dismissible) onClose();
      }}
      onClose={(e) => {
        // ブラウザが先に閉じた場合（Escape を続けて押したときなど）も親の状態を合わせる。
        // StrictMode の閉じ直しや、閉じるときの close() では、開き直している／外れているので何もしない
        if (!e.currentTarget.open && e.currentTarget.isConnected) onClose();
      }}
      className={`p-0 bg-white text-ink shadow-2xl ${scrollLayout} backdrop:bg-gray-900/40 animate-fade-in ${position} ${className}`}
    >
      {hasHeader ? (
        <>
          <div className="shrink-0">{header}</div>
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain scroll-py-2">{children}</div>
        </>
      ) : (
        children
      )}
    </dialog>
  );
}
