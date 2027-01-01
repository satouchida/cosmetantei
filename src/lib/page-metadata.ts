import type { Metadata } from 'next';

/** ページごとの canonical・OGP・X のカード。openGraph・twitter は親（layout.tsx）の値に足されず置き換わるので、画像もここで書く */
export function pageMetadata({ title, description, path }: { title: string; description: string; path: string }): Metadata {
  const cardTitle = `${title} | コスメ探偵`;
  const images = [{ url: '/opengraph-image.png', width: 1200, height: 630, alt: 'コスメ探偵 — 敏感肌のための化粧品成分チェッカー' }];
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { title: cardTitle, description, url: path, siteName: 'コスメ探偵 (CosmeTantei)', locale: 'ja_JP', type: 'article', images },
    twitter: { card: 'summary_large_image', title: cardTitle, description, images },
  };
}
