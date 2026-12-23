'use client';

import React from 'react';
import { X } from 'lucide-react';
import { ModalDialog } from '@/components/ui/ModalDialog';
import { iconButton } from '@/components/ui/design';
import { giveConsent } from '@/lib/consent';

interface ConsentDialogProps {
  /**
   * なぜ今、同意が要るか（押した操作に合わせた1文。useConsentGate.tsx の CONSENT_REASONS）。
   * あれば見出しのすぐ下の説明の代わりに出す（サイトはもう見ているので、何のサイトかより、なぜ今かを先に）
   */
  reason?: string;
  /** 同意した（同意を保存した後に呼ぶ。止めていた操作を続ける） */
  onConsent?: () => void;
  /** 同意せずに閉じた（閉じるボタン・後ろの部分・Escape）。無いときは閉じない確認画面にする */
  onCancel?: () => void;
  /** 閉じたとき、開いたボタンが見えなくなっていれば代わりにフォーカスする要素 */
  fallbackFocus?: () => HTMLElement | null;
}

/**
 * 利用規約・プライバシーポリシーと Cookie の使用への同意の確認画面。
 * サーバーに頼む操作・販売ページ（PR）のリンク・リストの読み込みを初めて使うときに開く（useConsentGate.tsx）。
 * 閉じれば、押した操作はしない（トップ画面と通信しないサンプルの比較は、同意しなくても使える。プライバシーポリシー第8条）。
 * onCancel が無いときは閉じるボタンを置かず、Escape でも閉じない（dismissible={false}）。それでもブラウザが閉じてしまったとき
 * （Chrome は操作の無いまま Escape を続けると閉じる）だけ、開き直す。規約のページは新しいタブで開き、この画面は残す。
 * スマホの小さい画面（375×600・360×640）でも、中をスクロールせずに「同意して利用を始める」まで見えるように余白を詰める
 * （docs/plans/post-launch-production-and-growth.md の Package 4、Option 4A。同意の文と規約は変えない）。
 * 閉じるボタンは見出しの行に置き、行の高さを増やさない（負の余白。押せる大きさは 48px のまま）
 */
export const ConsentDialog: React.FC<ConsentDialogProps> = ({ reason, onConsent, onCancel, fallbackFocus }) => {
  const [opened, reopen] = React.useReducer((n: number) => n + 1, 0);
  const headingRef = React.useRef<HTMLHeadingElement | null>(null);
  // 開いたら見出しにフォーカスし、説明を初めから読めるようにする（showModal は最初のリンクにフォーカスするため）。
  // この effect は ModalDialog の showModal() の後に動く
  React.useEffect(() => {
    headingRef.current?.focus();
  }, [opened]);
  const agree = () => {
    giveConsent();
    onConsent?.();
  };
  return (
    <ModalDialog
      key={opened}
      labelledBy="consent-title"
      onClose={onCancel ?? reopen}
      dismissible={!!onCancel}
      fallbackFocus={fallbackFocus}
      sheet
    >
      <div className="px-5 py-4 space-y-2.5 text-sm leading-normal">
        <div className="flex items-center justify-between gap-2">
          <h2 id="consent-title" ref={headingRef} tabIndex={-1} className="text-lg font-bold text-ink outline-none">
            ご利用の前に
          </h2>
          {onCancel && (
            <button type="button" onClick={onCancel} className={`-my-3 -mr-3 ${iconButton}`} aria-label="同意せずに閉じる">
              <X className="w-6 h-6" aria-hidden />
            </button>
          )}
        </div>
        <p className="font-medium text-ink">
          {reason ?? '肌荒れの原因になりうる成分の候補と、その候補を含まない商品を探せます（登録不要・現在無料）。'}
        </p>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>
            コスメ探偵は、全成分表示などの公開情報をもとにした化粧品選びの参考情報を提供するサービスです。医療上の診断ではありません。皮膚に異常があるときは皮膚科専門医にご相談ください。
          </li>
          <li>
            ボット対策と利用回数の上限の管理のため、このサイトの Cookie（<code>__Host-session</code>、有効期間24時間）を使用します。広告のための追跡には使用しません。
          </li>
          <li>
            販売ページ（Amazon・楽天市場・Yahoo!ショッピング・Qoo10・@cosme SHOPPING）へのリンク（PR）を開くと、リンク先の事業者が Cookie 等で成果を計測します。
          </li>
        </ul>
        <p>
          <a href="/terms" target="_blank" rel="noopener" className="text-primary underline">
            利用規約
          </a>
          （連携する外部サービスの規約・ライセンスに従っていただくことを含みます）と
          <a href="/privacy" target="_blank" rel="noopener" className="text-primary underline">
            プライバシーポリシー（外部送信について）
          </a>
          をご確認のうえ、同意して利用を始めてください。
        </p>
        <button
          type="button"
          onClick={agree}
          className="w-full min-h-12 rounded-full bg-primary hover:bg-primary-active active:bg-sage-800 text-on-primary font-semibold transition-colors"
        >
          同意して利用を始める
        </button>
      </div>
    </ModalDialog>
  );
};
