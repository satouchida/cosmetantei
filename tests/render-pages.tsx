/**
 * 静的なページとホーム画面への追加の案内を描いて HTML にする（tests/suite の test 378〜381 が別のプロセスで動かす。
 * 理由は render-cards.tsx と同じ）。標準出力：RenderedPages（JSON）
 */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// server-only は react-server の条件が無いと例外を出すので、読み込み済みの空のモジュールにする
const serverOnly = require.resolve('server-only');
require.cache[serverOnly] = { id: serverOnly, filename: serverOnly, loaded: true, exports: {} } as unknown as NodeJS.Module;

export interface RenderedPages {
  html: Record<string, string>;
  /** 成分の id ごとの metadata（/ingredients/[id] の generateMetadata） */
  metadata: Record<string, { title: string; description: string; canonical: string; ogUrl: string }>;
  dynamicParams: boolean;
}

async function main() {
  const { default: HomePage } = await import('../src/app/page');
  const { default: AboutPage } = await import('../src/app/about/page');
  const { default: IngredientsPage } = await import('../src/app/ingredients/page');
  const ingredient = await import('../src/app/ingredients/[id]/page');
  const { InstallBanner } = await import('../src/components/chat/InstallBanner');
  const { SAMPLE_BAD } = await import('../src/lib/sample-routine');

  const html: Record<string, string> = {
    '/': renderToStaticMarkup(<HomePage />),
    '/about': renderToStaticMarkup(<AboutPage />),
    '/ingredients': renderToStaticMarkup(<IngredientsPage />),
    'banner-before': renderToStaticMarkup(<InstallBanner reached={false} forceMethod="prompt" />),
    'banner-ios': renderToStaticMarkup(<InstallBanner reached forceMethod="ios-safari" />),
    'banner-ios-empty': renderToStaticMarkup(
      <InstallBanner reached forceMethod="ios-safari" snapshot={{ badProducts: [], usable: [] }} onOpenExport={() => {}} forceHandoff={{ kind: 'empty' }} />
    ),
    'banner-ios-link': renderToStaticMarkup(
      <InstallBanner
        reached
        forceMethod="ios-safari"
        onOpenExport={() => {}}
        forceHandoff={{ kind: 'link', url: 'https://cosmetantei.app/#r=test', excluded: 1 }}
      />
    ),
    'banner-ios-link-bad': renderToStaticMarkup(
      <InstallBanner
        reached
        forceMethod="ios-safari"
        snapshot={{ badProducts: [{ ...SAMPLE_BAD[0], id: 'obf_own' }], usable: [] }}
        onOpenExport={() => {}}
        forceHandoff={{ kind: 'link', url: 'https://cosmetantei.app/#r=test', excluded: 0 }}
      />
    ),
    'banner-ios-non-catalog': renderToStaticMarkup(
      <InstallBanner reached forceMethod="ios-safari" onOpenExport={() => {}} forceHandoff={{ kind: 'non_catalog_only', excluded: 2 }} />
    ),
    'banner-ios-image': renderToStaticMarkup(
      <InstallBanner reached forceMethod="ios-safari" onOpenExport={() => {}} forceHandoff={{ kind: 'image', tooLarge: true, excluded: 1 }} />
    ),
  };
  const metadata: RenderedPages['metadata'] = {};
  for (const { id } of ingredient.generateStaticParams()) {
    const props = { params: Promise.resolve({ id }) };
    html[`/ingredients/${id}`] = renderToStaticMarkup(await ingredient.default(props));
    const meta = await ingredient.generateMetadata(props);
    metadata[id] = {
      title: String(meta.title),
      description: meta.description ?? '',
      canonical: String(meta.alternates?.canonical),
      ogUrl: String(meta.openGraph?.url),
    };
  }
  process.stdout.write(JSON.stringify({ html, metadata, dynamicParams: ingredient.dynamicParams } satisfies RenderedPages));
}

void main();
