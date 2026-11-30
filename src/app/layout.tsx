import type { Metadata, Viewport } from 'next';
import './globals.css';
import { SITE_URL } from '@/lib/site';

// 書体はウェブフォントを読み込まず、端末の日本語の書体を使う（globals.css の --font-sans）

export const viewport: Viewport = {
  themeColor: '#006a4e',
  // 明るい配色だけ（暗い配色は作っていない）。only：ブラウザの自動ダークモードで色を変えない（安全の緑・注意の赤の意味が変わるため）
  colorScheme: 'only light',
};

const SITE_NAME = 'コスメ探偵 (CosmeTantei)';
const TITLE = 'コスメ探偵 | 敏感肌のための化粧品成分チェッカー';
// 検索結果と SNS のカードに出る説明。診断や「安全」の保証はしない（原因になりうる成分の候補を示す）。
// 効能をうたう言葉・国や地域の名前・アフィリエイトの商品紹介は入れない（入れるなら PR の表示が要る）
const DESCRIPTION =
  '肌荒れ・ヒリつき・赤みが出た化粧品と、問題なく使えている化粧品の全成分を比べて、刺激の原因になりうる成分の候補を示すツールです。化粧品名の入力やバーコードの読み取りで調べられます。医療上の診断ではありません。肌に異常があるときは皮膚科専門医にご相談ください。';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: TITLE, template: '%s | コスメ探偵' },
  description: DESCRIPTION,
  applicationName: SITE_NAME,
  alternates: {
    canonical: '/',
  },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: '/',
    siteName: SITE_NAME,
    locale: 'ja_JP',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: TITLE,
    description: DESCRIPTION,
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ja">
      <body className="antialiased min-h-dvh selection:bg-sage-200 selection:text-sage-950">
        {children}
      </body>
    </html>
  );
}
