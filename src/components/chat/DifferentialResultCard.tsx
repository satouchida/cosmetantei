'use client';

import React from 'react';
import { CulpritIngredient, DifferentialAnalysisResult, Product } from '@/lib/types';
import { splitCulprits } from '@/lib/culprit-groups';
import { AlertCircle, CheckCircle2, Flame, Share2, ShieldAlert, Sparkles } from 'lucide-react';
import { shownProductLabel } from '@/lib/display-brand';
import { AmazonAlternativeCard } from './AmazonAlternativeCard';
import { PairFindingList } from './PairFindingList';
import { MedicalNotice } from './MedicalNotice';
import { IngredientProfileLink } from './IngredientProfileLink';
import { badge, buttonPrimary, card, panel, riskBadge, riskOf } from '../ui/design';
import { isSampleProduct, SAMPLE_NOTE } from '@/lib/sample-routine';

interface DifferentialResultCardProps {
  result: DifferentialAnalysisResult;
  /** 代わりの商品の価格を調べる */
  onPriceLookup?: (product: Product) => void;
  /** 比較結果とリストを画像で保存・共有する */
  onExportImage?: () => void;
  busy?: boolean;
  /**
   * サンプル（例）の比較（「サンプル」と、利用者の結果でも商品の評価でもないことを書く）。サンプルの製品をリストのボタンで比べた
   * 結果には印が無いので、比べた製品でも見分ける
   */
  sample?: boolean;
}

// 見出しの大きさはカードの幅に合わせる（@container/diff の cqi。カードの中身の幅で測る）。
// 入る幅があれば1行に収め、入らないときは語の切れ目（<wbr />・空白）でだけ折り返す（「原因候 / 補」のように語の途中で切れないように）。
// 下限は rem なので、OS で文字を大きくした人の文字は小さくしない。そのときは語も1行に入らないので、
// 中身の幅が rem で狭いとき（ふつうの文字の 320px はカード 11.5rem・枠 9.75rem。200% ではその約半分）は、ふつうの折り返し（「）」を行頭に置かない）に戻す。
// 戻す幅は、いちばん長い語が下限の大きさでも入らなくなる幅：カードは「成分の比較結果」7字×1rem＋アイコンと間 2.5rem＝9.5rem、
// 枠は「見直しのヒント」7字×0.8125rem＋1.25rem≒6.95rem（余裕をみて 8rem）
/** 「成分の比較結果（原因候補）」（全角13字）。左のアイコンと間（2.5rem）を除いた幅に13字＋余裕が入る大きさ。16〜18px */
const TITLE_SIZE = 'text-[length:clamp(1rem,calc((100cqi_-_2.5rem)/13.25),1.125rem)]';
/** 「肌荒れしたコスメ (1品)」（全角約10.5字。「スキンケア見直しのヒント」は入らなければ <wbr /> で折る）。枠の中身の幅（@container）からアイコンと間（1.25rem）を除いて測る。13〜14px */
const LIST_TITLE_SIZE = 'text-[length:clamp(0.8125rem,calc((100cqi_-_1.25rem)/10.75),0.875rem)]';

/** 成分1つ分。rank は原因候補の順位（刺激の報告が少ない成分には付けない） */
function CulpritItem({ culprit: c, rank }: { culprit: CulpritIngredient; rank?: number }) {
  // 段階の名前は分析カードと同じ（安全な成分は「刺激の報告が少ない」）。未評価は「未評価成分」、軽度の注意は「注意成分」
  const level = c.riskLevel;
  const riskLabel = level === 'unknown' ? '未評価成分' : level === 'low_caution' ? '注意成分' : riskOf(level).label;

  return (
    <li className="p-3 bg-white rounded-xl border border-sand-200 space-y-1.5">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="flex flex-wrap items-center gap-x-2 min-w-0">
          {rank !== undefined && (
            <span
              aria-hidden
              className="w-6 h-6 shrink-0 rounded-full bg-surface-container text-ink font-semibold text-xs flex items-center justify-center"
            >
              {rank}
            </span>
          )}
          <span className="font-semibold text-[0.9375rem]">{c.nameJa}</span>
          {c.nameEn && c.nameEn !== c.nameJa && (
            <span className="text-xs text-ink-muted" lang={/^[\x20-\x7E]+$/.test(c.nameEn) ? 'en' : undefined}>
              ({c.nameEn})
            </span>
          )}
        </div>
        <span className={riskBadge(level)}>{riskLabel}</span>
      </div>

      <p className="text-sm text-ink-muted leading-relaxed">{c.reasonJa}</p>

      <p className="text-xs text-ink-muted bg-surface-container-low px-2 py-1.5 rounded-lg">
        <span className="font-semibold text-ink">含まれる肌荒れ製品:</span> {c.foundInProducts.join(', ')}
      </p>
      {c.ingredientId && <IngredientProfileLink id={c.ingredientId} name={c.nameJa} />}
    </li>
  );
}

export const DifferentialResultCard: React.FC<DifferentialResultCardProps> = ({
  result,
  onPriceLookup,
  onExportImage,
  busy = false,
  sample: markedSample = false,
}) => {
  const { badProducts, safeProducts, notComparedProducts = [], culprits, summaryJa, adviceJa, safeAlternatives, pairFindings } = result;
  const { candidates, gentle } = splitCulprits(culprits);
  const sample = markedSample || badProducts.some(isSampleProduct);

  return (
    <div className={`@container/diff my-3 p-4 sm:p-5 space-y-4 text-ink ${card}`}>
      {/* Header Badge */}
      <div className="flex items-center gap-2 pb-3 border-b border-sand-200">
        <div className="w-8 h-8 shrink-0 rounded-full bg-tint-warning text-rose-700 flex items-center justify-center">
          <Flame className="w-[18px] h-[18px]" aria-hidden />
        </div>
        <div className="min-w-0">
          <h2 className={`${TITLE_SIZE} font-semibold text-ink leading-snug break-keep [overflow-wrap:anywhere] @max-[9.5rem]/diff:break-normal`}>
            <span>成分の比較結果<wbr />（原因候補）</span>
            {sample && <span className={`ml-1.5 align-middle ${badge('neutral')}`}>サンプル</span>}
          </h2>
          <p className="text-xs text-ink-muted">問題なく使えるコスメに含まれる成分を除外し、原因になりうる成分の候補を絞り込みます</p>
        </div>
      </div>

      {sample && <p className={`font-semibold ${panel('neutral')}`}>{SAMPLE_NOTE}</p>}

      {/* Comparison Overview */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className={`@container ${panel('warning')}`}>
          <h3 className={`${LIST_TITLE_SIZE} font-semibold text-rose-800 flex items-center gap-1 mb-1`}>
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden />
            <span className="min-w-0 break-keep [overflow-wrap:anywhere] @max-[8rem]:break-normal">肌荒れしたコスメ ({badProducts.length}品)</span>
          </h3>
          <ul className="list-disc pl-5 text-ink space-y-0.5">
            {badProducts.map((p) => (
              <li key={p.id} className="break-keep [overflow-wrap:anywhere]">
                {shownProductLabel(p)}
              </li>
            ))}
          </ul>
        </div>

        <div className={`@container ${panel('safe')}`}>
          <h3 className={`${LIST_TITLE_SIZE} font-semibold text-emerald-800 flex items-center gap-1 mb-1`}>
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden />
            <span className="min-w-0 break-keep [overflow-wrap:anywhere] @max-[8rem]:break-normal">使えるコスメ ({safeProducts.length}品)</span>
          </h3>
          {safeProducts.length > 0 ? (
            <ul className="list-disc pl-5 text-ink space-y-0.5">
              {safeProducts.map((p) => (
                <li key={p.id} className="break-keep [overflow-wrap:anywhere]">
                  {shownProductLabel(p)}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-ink-muted">
              {notComparedProducts.length > 0
                ? '成分の分かる使えるコスメがありません（登録すると候補を絞り込めます）'
                : '使えるコスメが未登録（登録すると候補を絞り込めます）'}
            </p>
          )}
        </div>
      </div>

      {/* 成分が分からず、比べていない製品（比べたと思わせない） */}
      {notComparedProducts.length > 0 && (
        <div className={panel('caution')}>
          <p className="font-semibold">成分が分からないため、次のコスメは比較に入れていません</p>
          <ul className="list-disc pl-5 mt-1 space-y-0.5">
            {notComparedProducts.map((p) => (
              <li key={p.id} className="break-keep [overflow-wrap:anywhere]">
                {shownProductLabel(p)}
              </li>
            ))}
          </ul>
          <p className="mt-1">パッケージの成分表示を入力して登録し直すと、比較できます。</p>
        </div>
      )}

      {/* Summary */}
      <p className="text-sm leading-relaxed font-medium">{summaryJa}</p>

      {/* Culprit Ingredients Ranking */}
      <section>
        <h3 className="text-[0.9375rem] font-semibold mb-2 flex items-center gap-1.5">
          <ShieldAlert className="w-4 h-4 text-rose-700" aria-hidden />
          <span>原因候補の成分</span>
        </h3>

        {candidates.length === 0 ? (
          <p className={panel('neutral')}>
            {/* 比べていないコスメがあるときは、成分以外が原因かもしれないとは書かない */}
            {notComparedProducts.length > 0
              ? '成分の分かるコスメの間では、目立った刺激成分の候補は見つかりませんでした。'
              : '肌荒れしたコスメだけに共通する、目立った刺激成分の候補は見つかりませんでした。（配合量や体調・摩擦などが影響することもあります）'}
          </p>
        ) : (
          <ol role="list" className="space-y-2">
            {candidates.map((c, i) => (
              <CulpritItem key={i} culprit={c} rank={i + 1} />
            ))}
          </ol>
        )}
      </section>

      {/* 刺激の報告が少ない成分：原因候補には数えないが、まれに合わないこともあるので残す */}
      {gentle.length > 0 && (
        <section>
          <h3 className="text-[0.9375rem] font-semibold mb-1 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" aria-hidden />
            <span>刺激の報告が少ない成分</span>
          </h3>
          <p className="text-sm text-ink-muted leading-relaxed mb-2">
            {safeProducts.length > 0 ? '肌荒れしたコスメだけに入っていますが、' : ''}原因候補には数えていません。体質によっては、まれに合わないこともあります。
          </p>
          <ul role="list" className="space-y-2">
            {gentle.map((c, i) => (
              <CulpritItem key={i} culprit={c} />
            ))}
          </ul>
        </section>
      )}

      {/* 製品をまたぐ組み合わせの注意 */}
      {pairFindings && pairFindings.length > 0 && (
        <PairFindingList findings={pairFindings} heading="一緒に使っていた場合の注意" />
      )}

      {/* Amazon Safe Alternative Recommendations */}
      {safeAlternatives && safeAlternatives.length > 0 && (
        <AmazonAlternativeCard
          products={safeAlternatives}
          onPriceLookup={onPriceLookup}
          busy={busy}
        />
      )}

      {/* Dermatological Advice */}
      {adviceJa.length > 0 && (
        <section className={`@container ${panel('safe')} space-y-1.5`}>
          <h3 className={`${LIST_TITLE_SIZE} flex items-center gap-1.5 font-semibold text-emerald-900`}>
            <Sparkles className="w-4 h-4 shrink-0" aria-hidden />
            <span className="min-w-0 break-keep [overflow-wrap:anywhere] @max-[8rem]:break-normal">スキンケア<wbr />見直しのヒント</span>
          </h3>
          <ul className="space-y-1 list-disc pl-5">
            {adviceJa.map((adv, idx) => (
              <li key={idx}>{adv}</li>
            ))}
          </ul>
        </section>
      )}

      {!sample && onExportImage && (
        <button type="button" onClick={onExportImage} className={`w-full ${buttonPrimary}`}>
          <Share2 className="w-5 h-5 shrink-0" aria-hidden />
          <span>結果を<wbr />画像で<wbr />保存・共有</span>
        </button>
      )}

      {/* 結果だけが共有されても伝わるよう、カードの中にいつも出す */}
      <MedicalNotice subject="この比較結果" />
    </div>
  );
};
