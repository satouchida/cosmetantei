import type { KnownIngredient } from './types';
import type { FaqItem } from './home-faq';
import { SITE_URL } from './site';

/** 検索エンジン・AI に渡す構造化データ（JSON-LD）。画面に出している内容だけを書く（src/components/content/JsonLd.tsx が出す） */
export type JsonLdData = Record<string, unknown>;

const CONTEXT = 'https://schema.org';
const INDEX_URL = `${SITE_URL}/ingredients`;
const TERM_SET_ID = `${INDEX_URL}#termset`;

export function webApplicationJsonLd(description: string): JsonLdData {
  return {
    '@context': CONTEXT,
    '@type': 'WebApplication',
    '@id': `${SITE_URL}/#app`,
    name: 'コスメ探偵',
    alternateName: 'CosmeTantei',
    url: `${SITE_URL}/`,
    description,
    inLanguage: 'ja',
    applicationCategory: 'LifestyleApplication',
    operatingSystem: 'Web',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: 0, priceCurrency: 'JPY' },
  };
}

export function faqJsonLd(items: readonly FaqItem[]): JsonLdData {
  return {
    '@context': CONTEXT,
    '@type': 'FAQPage',
    mainEntity: items.map(({ question, answer }) => ({
      '@type': 'Question',
      name: question,
      acceptedAnswer: { '@type': 'Answer', text: answer },
    })),
  };
}

export interface Crumb {
  name: string;
  path: string;
}

export function breadcrumbJsonLd(crumbs: readonly Crumb[]): JsonLdData {
  return {
    '@context': CONTEXT,
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map(({ name, path }, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name,
      item: `${SITE_URL}${path}`,
    })),
  };
}

function termOf({ id, nameJa, nameEn, aliases }: KnownIngredient): JsonLdData {
  const url = `${INDEX_URL}/${id}`;
  return {
    '@type': 'DefinedTerm',
    '@id': `${url}#term`,
    name: nameJa,
    alternateName: [...new Set([nameEn, ...aliases])].filter((name) => name !== nameJa),
    url,
  };
}

export function ingredientJsonLd(ingredient: KnownIngredient): JsonLdData {
  return {
    '@context': CONTEXT,
    ...termOf(ingredient),
    description: ingredient.reasonJa,
    inDefinedTermSet: { '@type': 'DefinedTermSet', '@id': TERM_SET_ID, name: '化粧品成分図鑑', url: INDEX_URL },
  };
}

export function ingredientSetJsonLd(ingredients: readonly KnownIngredient[]): JsonLdData {
  return {
    '@context': CONTEXT,
    '@type': 'DefinedTermSet',
    '@id': TERM_SET_ID,
    name: '化粧品成分図鑑',
    url: INDEX_URL,
    inLanguage: 'ja',
    hasDefinedTerm: ingredients.map(termOf),
  };
}

/** <script> の中に書く文字列。「<」を残さない（説明文の中の文字でタグを閉じられないように） */
export function serializeJsonLd(data: JsonLdData): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
