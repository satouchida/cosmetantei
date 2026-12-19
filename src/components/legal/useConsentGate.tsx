'use client';

import { createContext, useContext, useRef, useState } from 'react';
import { hasConsented } from '@/lib/consent';
import { ConsentDialog } from './ConsentDialog';
import { CONSENT_REASONS, type ConsentReason } from './consent-reasons';

interface PendingConsent {
  reason: ConsentReason;
  onConsent: () => void;
  onCancel: () => void;
}

/**
 * 利用規約・Cookie の使用への同意を、使うときに確かめる（Just-in-time）。トップ画面と通信しないサンプルの比較は
 * 同意しなくても使え、サーバーに頼む操作・販売ページ（PR）のリンク・リストの読み込みのときだけ確認画面を開く。
 * - requestConsent：同意していればすぐ onConsent。していなければ確認画面を開き、同意したら onConsent を（押した
 *   ボタンの操作のうちに）呼ぶ。閉じたら onCancel。開いている間に別の頼みが来たら、前の頼みは取り消す
 * - ensureConsent：同じことを Promise で（同意したら true、閉じたら false）
 * 押した操作は、同意した直後に続ける（もう一度押してもらわない）。閉じれば何もしない
 */
export function useConsentGate({ fallbackFocus }: { fallbackFocus?: () => HTMLElement | null } = {}) {
  const [pending, setPending] = useState<PendingConsent | null>(null);
  // 開いている間に来た別の頼みで、前の頼みを取り消すため（再描画を待たずに読む）
  const pendingRef = useRef<PendingConsent | null>(null);
  const settle = (next: PendingConsent | null) => {
    pendingRef.current = next;
    setPending(next);
  };

  const requestConsent = (reason: ConsentReason, onConsent: () => void, onCancel: () => void = () => {}) => {
    if (hasConsented()) {
      onConsent();
      return;
    }
    pendingRef.current?.onCancel();
    settle({ reason, onConsent, onCancel });
  };

  const ensureConsent = (reason: ConsentReason): Promise<boolean> =>
    new Promise((resolve) => requestConsent(reason, () => resolve(true), () => resolve(false)));

  const consentDialog = pending && (
    <ConsentDialog
      reason={CONSENT_REASONS[pending.reason]}
      // 同意は確認画面が保存する（giveConsent）。閉じてから、止めていた操作を続ける
      onConsent={() => {
        settle(null);
        pending.onConsent();
      }}
      onCancel={() => {
        settle(null);
        pending.onCancel();
      }}
      fallbackFocus={fallbackFocus}
    />
  );

  return { requestConsent, ensureConsent, consentDialog, isConsentOpen: pending !== null };
}

/**
 * 画面の奥の部品（成分表示の写真の読み取りなど）が、サーバーに送る前に同意を確かめる。
 * ChatContainer が useConsentGate の ensureConsent を渡す。無いとき（ギャラリー等）は同意しているかだけを見る
 */
export const ConsentGateContext = createContext<(reason: ConsentReason) => Promise<boolean>>(async () => hasConsented());

export const useEnsureConsent = () => useContext(ConsentGateContext);
