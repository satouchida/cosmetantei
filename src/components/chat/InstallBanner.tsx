'use client';

import React, { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { Copy, Image as ImageIcon, Smartphone } from 'lucide-react';
import { buttonPrimaryCompact, buttonSecondaryCompact } from '../ui/design';
import { ManualCopyField } from '../ui/ManualCopyField';
import { copyText } from '@/lib/client/clipboard';
import { currentUserAgent } from '@/lib/client/in-app-browser';
import {
  getInstallBannerOffServerSnapshot,
  installMethod,
  type InstallMethod,
  isInstallBannerOff,
  promptInstall,
  subscribeInstallBannerOff,
  subscribeInstallMethod,
  turnOffInstallBanner,
} from '@/lib/client/install-prompt';
import { routineHandoff, type RoutineHandoff } from '@/lib/routine-handoff';
import type { RoutineSnapshot } from '@/lib/routine-share';
import { isPersistable } from '@/lib/usable-products';

interface InstallBannerProps {
  /** 比較の結果が出た・コスメを登録した（それまでは出さない） */
  reached: boolean;
  /** 書き出す2つのリスト（exportableSnapshot。iPhone の Safari からホーム画面へ移すとき） */
  snapshot?: RoutineSnapshot;
  /** 「画像で保存・共有」を開く */
  onOpenExport?: () => void;
  /** 閉じたあとのフォーカスの戻り先 */
  onClosed?: () => void;
  inert?: boolean;
  /** 見本の画面（/dev/gallery）で、追加できないブラウザでも出す */
  forceMethod?: InstallMethod;
  /** テスト用：routineHandoff の結果を固定して描画する */
  forceHandoff?: RoutineHandoff;
}

/** ホーム画面への追加の案内。上のバーの下の小さな帯（会話を隠さない）。出す条件は src/lib/client/install-prompt.ts */
export const InstallBanner: React.FC<InstallBannerProps> = ({
  reached,
  snapshot,
  onOpenExport,
  onClosed,
  inert,
  forceMethod,
  forceHandoff,
}) => {
  const detected = useSyncExternalStore(subscribeInstallMethod, installMethod, () => null);
  const off = useSyncExternalStore(subscribeInstallBannerOff, isInstallBannerOff, getInstallBannerOffServerSnapshot);
  const method = forceMethod ?? detected;
  const visible = reached && !!method && (!off || !!forceMethod);
  const hasProducts = !!snapshot && (snapshot.badProducts.length > 0 || snapshot.usable.length > 0);
  const hasBad = !!snapshot && snapshot.badProducts.length > 0;
  /** 画像とリンクに、肌荒れしたコスメの名前が入る（入力・撮影した商品などは入らない） */
  const movesBad = !!snapshot && snapshot.badProducts.some(isPersistable);
  const panelId = useId();
  const [open, setOpen] = useState(false);
  // 作ったリンクと、そのときのリスト（リストが変わったら作り直す。前のリストのリンク・コピー状態は出さない）
  const [made, setMade] = useState<{ snapshot: RoutineSnapshot; handoff: RoutineHandoff } | null>(null);
  const [copied, setCopied] = useState<{ snapshot: RoutineSnapshot | undefined; url: string; ok: boolean } | null>(null);

  // 表示中にあらかじめ作っておく（押してから作ると、iOS Safari でコピーの許可が切れることがある）
  useEffect(() => {
    if (!visible || method !== 'ios-safari' || forceHandoff || !snapshot || !hasProducts) return;
    let cancelled = false;
    void routineHandoff(snapshot).then((handoff) => {
      if (!cancelled) setMade({ snapshot, handoff });
    });
    return () => {
      cancelled = true;
    };
  }, [visible, method, forceHandoff, snapshot, hasProducts]);

  if (!visible) return null;

  const isPhone = method === 'ios-safari' || /\bAndroid\b/.test(currentUserAgent());
  const handoff = forceHandoff ?? (snapshot && made?.snapshot === snapshot ? made.handoff : null);
  const linkCopy = handoff?.kind === 'link' && copied && copied.snapshot === snapshot && copied.url === handoff.url ? copied : null;

  const copyLink = async (url: string) => {
    setCopied({ snapshot, url, ok: await copyText(url) });
  };

  return (
    <section
      aria-label="ホーム画面への追加の案内"
      inert={inert}
      className="shrink-0 border-b border-emerald-200 bg-tint-safe text-emerald-950 px-3 sm:px-4 text-sm"
    >
      <div className="flex flex-wrap items-center gap-x-1">
        <p className="flex-1 min-w-[min(100%,12rem)] py-1.5 leading-snug">
          <Smartphone className="inline w-4 h-4 mr-1 align-[-0.15em]" aria-hidden />
          {isPhone ? 'ホーム画面に追加すると、お店でもすぐ開けます。' : 'アプリとして追加すると、次からすぐ開けます。'}
        </p>
        <div className="ml-auto flex items-center gap-1">
          {method === 'prompt' && (
            <button
              type="button"
              onClick={() => void promptInstall().then(onClosed)}
              className="min-h-11 px-2 rounded-lg font-semibold text-sage-800 underline underline-offset-2 hover:bg-emerald-100"
            >
              追加する
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              turnOffInstallBanner();
              onClosed?.();
            }}
            className="min-h-11 px-2 rounded-lg text-emerald-900 hover:bg-emerald-100"
          >
            閉じる
          </button>
        </div>
      </div>
      {method === 'ios-safari' && (
        <div className="pb-2.5 space-y-2 leading-snug">
          <ol className="list-decimal pl-5">
            <li>共有ボタン（無いときは「…」の中の「共有」）を押す</li>
            <li>「ホーム画面に追加」を選ぶ</li>
          </ol>
          <p className="text-xs">いまのリストは、ホーム画面から開いたときに引き継がれないことがあります。</p>
          {handoff && handoff.kind !== 'empty' && (
            <>
              {/* 開くまで隠す（小さい画面で会話を隠さない） */}
              <button
                type="button"
                aria-expanded={open}
                aria-controls={panelId}
                onClick={() => setOpen((o) => !o)}
                className="min-h-11 rounded-lg font-semibold text-sage-800 underline underline-offset-2 hover:bg-emerald-100"
              >
                {handoff.kind === 'non_catalog_only' ? 'リストについて' : 'リストを移す方法'}
              </button>
              <div id={panelId} hidden={!open} className="space-y-2 max-h-[45dvh] overflow-y-auto">
                {handoff.kind === 'non_catalog_only' ? (
                  <>
                    <p className="text-xs">
                      いまのリストには、リンクで移せるコスメがありません。画像からもリストは読み込めないので、ホーム画面から開いたあともう一度登録してください。
                      {hasBad && '肌荒れしたコスメの名前は画像にも残らないので、必要ならメモしておいてください。'}
                    </p>
                    {onOpenExport && <ExportButton onClick={onOpenExport} />}
                  </>
                ) : (
                  <>
                    {/* ホーム画面から開いた画面にはアドレス欄が無く、リンクを貼り付けられない。移すのは画像、リンクは Safari で開く控え */}
                    <p className="text-xs">
                      {handoff.kind === 'image' &&
                        (handoff.tooLarge ? 'リストが多く、リンクに入りきりません。' : 'このブラウザでは、リストを移すリンクを作れません。')}
                      「読み込み用のデータ」を入れた画像を保存し、ホーム画面から開いた比較リストの「保存した画像から読み込む」で読み込んでください。
                      {handoff.kind === 'link' && '控えのリンクは、Safari で開いたときだけ使えます。'}
                    </p>
                    <p className="text-xs">
                      {movesBad ? '肌荒れしたコスメの名前も入るので' : '登録したコスメの名前が入るので'}、ほかの人には送らないでください。
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {onOpenExport && <ExportButton onClick={onOpenExport} primary />}
                      {handoff.kind === 'link' && (
                        <button type="button" onClick={() => void copyLink(handoff.url)} className={buttonSecondaryCompact}>
                          <Copy className="w-5 h-5" aria-hidden />
                          <span>控えの<wbr />リンクをコピー</span>
                        </button>
                      )}
                    </div>
                    {handoff.kind === 'link' && (
                      <p role="status" className={linkCopy ? 'text-xs' : 'sr-only'}>
                        {linkCopy?.ok === true
                          ? 'コピーしました。メモなどに控えておくと、あとから Safari で開いてリストを読み込めます。'
                          : linkCopy?.ok === false
                            ? 'コピーできませんでした。下のリンクを長押しして、すべて選択してからコピーしてください。'
                            : null}
                      </p>
                    )}
                    {handoff.kind === 'link' && linkCopy?.ok === false && <ManualCopyField value={handoff.url} label="控えのリンク" />}
                  </>
                )}
                <Excluded count={handoff.excluded} />
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
};

/** primary：画像でリストを移せるとき（移せないときは、見た目を残すだけなので控えめに） */
function ExportButton({ onClick, primary }: { onClick: () => void; primary?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={primary ? buttonPrimaryCompact : buttonSecondaryCompact}>
      <ImageIcon className="w-5 h-5" aria-hidden />
      <span>画像で保存・共有</span>
    </button>
  );
}

function Excluded({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <p className="text-xs">
      入力・撮影した成分表示の商品と、お店の商品説明から成分を読んだ商品（{count}点）は移せません。
    </p>
  );
}
