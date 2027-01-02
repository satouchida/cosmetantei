'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Search, X } from 'lucide-react';
import { LiveRegion } from '@/components/ui/LiveRegion';
import { riskBadge, riskOf } from '@/components/ui/design';
import { ingredientPath } from '@/lib/ingredient-path';
import {
  filterIngredientGroups,
  ingredientSearchKey,
  listedAliases,
  withoutPendingRomaji,
  type IngredientMatch,
  type ListedGroup,
} from '@/lib/ingredient-search';

/** 成分表示での名前（検索で当たった名前は印を付ける） */
const AliasLine: React.FC<{ ingredient: IngredientMatch }> = ({ ingredient }) => {
  const { names, more } = listedAliases(ingredient, ingredient.matchedNames);
  if (names.length === 0) return null;
  return (
    <span className="mt-0.5 block text-xs text-ink-muted [overflow-wrap:anywhere]">
      表示名：
      {names.map((name, index) => (
        <React.Fragment key={name}>
          {index > 0 && '、'}
          {ingredient.matchedNames.includes(name) ? (
            <mark className="rounded-sm bg-tint-safe px-0.5 font-semibold text-ink">{name}</mark>
          ) : (
            name
          )}
        </React.Fragment>
      ))}
      {more && ' など'}
    </span>
  );
};

/**
 * 成分図鑑の一覧と検索。最初の HTML には全成分を入れ（検索エンジンと JavaScript の無い環境のため）、絞り込みはブラウザだけで行う。
 * Link は prefetch しない（ContentPage と同じ理由）
 */
export const IngredientSearchList: React.FC<{ groups: readonly ListedGroup[] }> = ({ groups }) => {
  const [input, setInput] = useState('');
  const [composing, setComposing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // JavaScript の読み込みの前に入力された文字でも絞り込む（React はその入力を知らせない）
  useEffect(() => {
    const typed = inputRef.current?.value;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (typed) setInput(typed);
  }, []);

  const query = composing ? withoutPendingRomaji(input) : input;
  const shown = useMemo(() => filterIngredientGroups(groups, query), [groups, query]);
  const count = shown.reduce((sum, g) => sum + g.ingredients.length, 0);
  const searching = ingredientSearchKey(query) !== '';

  const clear = () => {
    setInput('');
    setComposing(false);
    inputRef.current?.focus();
  };

  return (
    <>
      <div role="search" className="mt-6">
        <label htmlFor="ingredient-search" className="block text-sm font-semibold text-ink">
          成分を検索
        </label>
        <div className="relative mt-1.5">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-muted" aria-hidden />
          <input
            ref={inputRef}
            id="ingredient-search"
            type="search"
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              setComposing((e.nativeEvent as InputEvent).isComposing === true);
            }}
            onCompositionEnd={() => setComposing(false)}
            onKeyDown={(e) => {
              // 絞り込みは入力のたびに済んでいるので、タッチの端末では検索キーでキーボードを閉じて結果を見せる（変換の確定は除く）
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && window.matchMedia('(pointer: coarse)').matches) e.currentTarget.blur();
            }}
            aria-describedby="ingredient-search-hint"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="search"
            className="block min-h-12 w-full rounded-2xl border border-ink-muted bg-white pl-11 pr-12 text-base text-ink [&::-webkit-search-cancel-button]:hidden"
          />
          {input && (
            <button
              type="button"
              onClick={clear}
              aria-label="検索の文字を消す"
              className="absolute right-0 top-0 flex h-12 w-12 items-center justify-center rounded-full text-ink-muted hover:text-ink"
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
          )}
        </div>
        <p id="ingredient-search-hint" className="mt-1.5 text-xs text-ink-muted">
          日本語名・英語名のほか、ニコチン酸アミドなどの医薬部外品の表示名でも探せます。
        </p>
        <LiveRegion className="mt-3 text-sm text-ink [overflow-wrap:anywhere]">
          {searching &&
            (count > 0 ? `${count}件の成分が見つかりました` : `「${query.trim()}」に一致する成分はありません。別の表示名でもお試しください。`)}
        </LiveRegion>
      </div>
      {shown.map(({ category, heading, ingredients }) => (
        <section key={category} aria-labelledby={`category-${category}`} className="mt-8">
          <h2 id={`category-${category}`} className="text-lg font-bold text-ink">
            {heading}
          </h2>
          <ul className="mt-2 divide-y divide-sand-200 rounded-2xl border border-sand-200 bg-white">
            {ingredients.map((i) => (
              <li key={i.id}>
                <Link
                  href={ingredientPath(i.id)}
                  prefetch={false}
                  className="min-h-12 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2.5 hover:bg-surface-container-low"
                >
                  <span className="min-w-0">
                    <span className="block font-semibold text-ink">{i.nameJa}</span>
                    <span lang="en" className="block text-xs text-ink-muted">
                      {i.nameEn}
                    </span>
                    <AliasLine ingredient={i} />
                  </span>
                  <span className={riskBadge(i.riskLevel)}>
                    <span className="sr-only">刺激の目安：</span>
                    {riskOf(i.riskLevel).label}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
};
