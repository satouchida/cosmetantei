'use client';

import React, { useEffect, useId, useState } from 'react';
import { Copy, ExternalLink, Image as ImageIcon } from 'lucide-react';
import { buttonSecondaryCompact, textLink } from '../ui/design';
import { ManualCopyField } from '../ui/ManualCopyField';
import { useExternalBrowserName, useInAppBrowser } from '../ui/useInAppBrowser';
import { copyText } from '@/lib/client/clipboard';
import { type InAppBrowser, withLineExternalBrowser } from '@/lib/client/in-app-browser';
import { routineHandoff, type RoutineHandoff } from '@/lib/routine-handoff';
import type { RoutineSnapshot } from '@/lib/routine-share';
import { SITE_URL } from '@/lib/site';

interface InAppBrowserBannerProps {
  /** 書き出す2つのリスト（exportableSnapshot。画像での保存と同じ） */
  snapshot: RoutineSnapshot;
  /** 「画像で保存・共有」を開く（リンクに入りきらないとき・リンクで移せるコスメがないとき） */
  onOpenExport: () => void;
  /** 閉じたあとのフォーカスの戻り先 */
  onDismissed?: () => void;
  inert?: boolean;
  /** 見本の画面（/dev/gallery）で、アプリ内ブラウザでなくても出す */
  forceApp?: InAppBrowser;
}

/**
 * アプリ内ブラウザ（Instagram・Threads・LINE など）で開いたときの、上のバーの下の小さな案内。
 * アプリ内ブラウザでは、閉じる前の確認が出ず、保存したリストも Safari・Chrome とは別になるので、リストを移すリンク（#r=…）を
 * コピーして Safari・Chrome で開いてもらう。リンクで移せるコスメがないときは、画像（見た目だけ）を残してもらう。閉じたら、このページを開いている間は出さない（端末には何も保存しない）
 */
export const InAppBrowserBanner: React.FC<InAppBrowserBannerProps> = ({ snapshot, onOpenExport, onDismissed, inert, forceApp }) => {
  const detected = useInAppBrowser();
  const app = forceApp ?? detected;
  const browser = useExternalBrowserName();
  const panelId = useId();
  const [dismissed, setDismissed] = useState(false);
  const [open, setOpen] = useState(false);
  // 作ったリンクと、そのときのリスト（リストが変わったら作り直す。前のリストのリンクは出さない）
  const [made, setMade] = useState<{ snapshot: RoutineSnapshot; handoff: RoutineHandoff } | null>(null);
  const [copied, setCopied] = useState<{ url: string; ok: boolean } | null>(null);

  // 開いたときに作っておく（押してから作ると、コピーの許可が切れることがある）
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void routineHandoff(snapshot).then((handoff) => {
      if (!cancelled) setMade({ snapshot, handoff });
    });
    return () => {
      cancelled = true;
    };
  }, [open, snapshot]);

  if (!app || dismissed) return null;
  const handoff = made?.snapshot === snapshot ? made.handoff : null;
  const linkCopy = handoff?.kind === 'link' && copied?.url === handoff.url ? copied : null;

  const copyLink = async (url: string) => {
    setCopied({ url, ok: await copyText(url) });
  };

  return (
    <section
      aria-label="アプリ内ブラウザの案内"
      inert={inert}
      className="shrink-0 border-b border-amber-200 bg-amber-50 text-amber-950 px-3 sm:px-4 text-sm"
    >
      <div className="flex items-center gap-1">
        <p className="flex-1 min-w-0 py-1.5 leading-snug">アプリ内のブラウザでは、リストが消えることがあります。</p>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((o) => !o)}
          className="shrink-0 min-h-11 px-2 rounded-lg font-semibold text-sage-800 underline underline-offset-2 hover:bg-amber-100"
        >
          {browser}に移す
        </button>
        <button
          type="button"
          onClick={() => {
            setDismissed(true);
            onDismissed?.();
          }}
          className="shrink-0 min-h-11 px-2 rounded-lg text-amber-900 hover:bg-amber-100"
        >
          閉じる
        </button>
      </div>

      <div id={panelId} hidden={!open} className="pb-3 space-y-2 leading-relaxed">
        {!handoff ? (
          <p role="status">リストを移す準備をしています…</p>
        ) : handoff.kind === 'empty' ? (
          <>
            <p>
              {browser}で開くと、リストを保存して次も使えます。{reopenByMenu(browser)}
            </p>
            {app === 'line' && <OpenInBrowserLink href={withLineExternalBrowser(`${SITE_URL}/`)} browser={browser} />}
          </>
        ) : handoff.kind === 'non_catalog_only' ? (
          <>
            <p>
              いまのリストには、リンクで{browser}に移せるコスメがありません。画像からもリストは読み込めないので、{browser}ではもう一度登録してください。
            </p>
            <Excluded count={handoff.excluded} />
            {/* 画像の表面に出るものだけを書く（6点は routine-image.ts の MAX_SAFE。QR コードなしのとき） */}
            <p>
              画像に残るのは、{snapshot.usable.length > 0 && '使えるコスメの名前（6点まで）、'}比較で出た「気をつけたい成分」の候補、コスメの件数です。
              {snapshot.badProducts.length > 0 && '肌荒れしたコスメの名前は残らないので、必要ならメモしておいてください。'}
            </p>
            <ExportButton onClick={onOpenExport} />
            <p>画像を保存したら、{browser}で開いてください。{reopenByMenu(browser)}</p>
            {app === 'line' && <OpenInBrowserLink href={withLineExternalBrowser(`${SITE_URL}/`)} browser={browser} />}
          </>
        ) : handoff.kind === 'link' ? (
          <>
            <p>
              リンクをコピーして、{browser}のアドレス欄に貼り付けて開くと、2つのリストを読み込めます。リンクには肌荒れしたコスメの名前も入るので、ほかの人には送らないでください。
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => void copyLink(handoff.url)} className={buttonSecondaryCompact}>
                <Copy className="w-5 h-5" aria-hidden />
                <span>リストを移す<wbr />リンクをコピー</span>
              </button>
              {app === 'line' && <OpenInBrowserLink href={withLineExternalBrowser(handoff.url)} browser={browser} />}
            </div>
            <p role="status" className="min-h-5">
              {linkCopy?.ok === true
                ? `コピーしました。${browser}を開いて、アドレス欄に貼り付けてください。`
                : linkCopy?.ok === false
                  ? 'コピーできませんでした。下のリンクを長押しして、すべて選択してからコピーしてください。'
                  : null}
            </p>
            {linkCopy?.ok === false && <ManualCopyField value={handoff.url} label="リストを移すリンク" />}
            <Excluded count={handoff.excluded} />
          </>
        ) : (
          <>
            <p>
              {handoff.tooLarge ? 'リストが多く、リンクに入りきりません。' : 'このブラウザでは、リストを移すリンクを作れません。'}
              画像で保存してから{browser}で開き、比較リストの「保存した画像から読み込む」で読み込んでください。
            </p>
            <ExportButton onClick={onOpenExport} />
            <Excluded count={handoff.excluded} />
          </>
        )}
      </div>
    </section>
  );
};

/** アプリのメニューから、標準のブラウザで開き直す方法 */
const reopenByMenu = (browser: string) =>
  `画面の「…」や「︙」のメニューから、「ブラウザで開く」${browser === 'ブラウザ' ? '' : `「${browser}で開く」`}「外部ブラウザで開く」などを選んでください。`;

function ExportButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={buttonSecondaryCompact}>
      <ImageIcon className="w-5 h-5" aria-hidden />
      <span>画像で保存・共有</span>
    </button>
  );
}

/** LINE のアプリ内ブラウザだけ：標準のブラウザで開き直すリンク（openExternalBrowser=1） */
function OpenInBrowserLink({ href, browser }: { href: string; browser: string }) {
  return (
    <a href={href} className={`inline-flex min-h-11 items-center gap-1 ${textLink}`}>
      <ExternalLink className="w-4 h-4" aria-hidden />
      {browser}で開く
    </a>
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
