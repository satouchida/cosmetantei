'use client';

import React from 'react';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { RoutineCheckResult } from '@/lib/types';
import { panel, textLink } from '../ui/design';

/** 一度に出す原因候補の数（使えるコスメが未登録だと候補が多くなる） */
const MAX_SHOWN_CULPRITS = 8;

/** 分析した商品と比較リストの照合：原因候補との一致・今使っているコスメとの重なり・どちらも無いとき */
export const RoutineCheckPanel: React.FC<{ check: RoutineCheckResult }> = ({ check }) => {
  const { badCount, currentCount, notComparedCount, registeredAsBad, narrowed, matchedCulprits, pairFindings } = check;
  const compared = [
    ...(badCount > 0 ? [`肌荒れしたコスメ${badCount}点の原因候補`] : []),
    ...(currentCount > 0 ? [`今使っているコスメ${currentCount}点との組み合わせ（角質に働く成分・香料の重なり）`] : []),
  ];
  const notCompared = notComparedCount > 0 && `成分が分からないコスメ${notComparedCount}点は比べていません。`;
  const sources = [...new Set(matchedCulprits.flatMap((c) => c.foundInProducts))];
  const hiddenCulprits = matchedCulprits.slice(MAX_SHOWN_CULPRITS);
  const hasOverlap = matchedCulprits.length > 0 || pairFindings.length > 0;

  return (
    <section aria-label="比較リストとの照合" className="space-y-2">
      {registeredAsBad && (
        <div className={`${panel('warning')} flex gap-2`}>
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-700" aria-hidden />
          <p>この商品は「肌荒れしたコスメ」に登録されています。</p>
        </div>
      )}
      {matchedCulprits.length > 0 && (
        <div className={`${panel('warning')} flex gap-2`}>
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-700" aria-hidden />
          <div className="min-w-0 space-y-1">
            <p className="break-words">
              <strong className="font-semibold">比較リストの原因候補と一致（{matchedCulprits.length}件）：</strong>
              {matchedCulprits
                .slice(0, MAX_SHOWN_CULPRITS)
                .map((c) => c.nameJa)
                .join('、')}
            </p>
            {hiddenCulprits.length > 0 && (
              <details>
                <summary className="cursor-pointer py-3">ほか{hiddenCulprits.length}件を見る</summary>
                <p className="break-words">{hiddenCulprits.map((c) => c.nameJa).join('、')}</p>
              </details>
            )}
            <p className="text-xs break-words">入っていた肌荒れしたコスメ: {sources.join('、')}</p>
            {!narrowed && <p className="text-xs">成分の分かる「使えるコスメ」が未登録のため、候補は絞り込めていません。</p>}
          </div>
        </div>
      )}

      {pairFindings.length > 0 && (
        <div className={`${panel('current')} flex gap-2`}>
          <Info className="w-4 h-4 shrink-0 mt-0.5 text-sky-700" aria-hidden />
          <div className="min-w-0 space-y-1">
            <p className="font-semibold">今使っているコスメとの重なり</p>
            {pairFindings.map((f) => (
              <details key={f.id}>
                <summary className="cursor-pointer py-3 break-words">
                  {f.titleJa}（この商品と{f.products.join('、')}）
                </summary>
                <p>{f.textJa}</p>
                <p className="text-xs break-words">成分: {f.ingredients.join('、')}</p>
                <ul className="text-xs">
                  {f.sources.map((src) => (
                    <li key={src.url}>
                      出典:{' '}
                      <a href={src.url} target="_blank" rel="noopener noreferrer" className={`${textLink} break-all`}>
                        {src.title}
                        <span className="sr-only">（新しいタブで開く）</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </div>
        </div>
      )}

      {!hasOverlap && (compared.length > 0 || notCompared) && (
        <div className={`${panel('neutral')} flex gap-2`}>
          {compared.length > 0 ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-ink-muted" aria-hidden />
          ) : (
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-ink-muted" aria-hidden />
          )}
          <p>
            {compared.length > 0
              ? `比較リスト（${compared.join('、')}）との重なりは見つかりませんでした。肌に合うことを保証するものではありません。`
              : '比較リストとは照合できませんでした。'}
            {notCompared}
          </p>
        </div>
      )}
      {hasOverlap && notCompared && <p className="text-xs text-ink-muted">{notCompared}</p>}
    </section>
  );
};
