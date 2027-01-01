import React from 'react';
import { serializeJsonLd, type JsonLdData } from '@/lib/structured-data';

/** 構造化データ（JSON-LD）。データなのでブラウザは実行しない。読み込む先も増えない（CSP は変えない） */
export const JsonLd: React.FC<{ data: JsonLdData }> = ({ data }) => (
  <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />
);
