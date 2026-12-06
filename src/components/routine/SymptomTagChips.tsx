'use client';

import React from 'react';
import { Check } from 'lucide-react';
import { SYMPTOM_TAGS, type SymptomTag } from '@/lib/symptom-tags';

interface SymptomTagChipsProps {
  /** 製品名（読み上げの名前に入れる） */
  name: string;
  /** 付けているタグ */
  selected: readonly SymptomTag[];
  onToggle: (tag: SymptomTag) => void;
}

/**
 * 肌荒れしたコスメの「どうなった？」のメモ（押すと付く・外れる）。この画面の中だけ（送らない・保存しない。src/lib/symptom-tags.ts）。
 * 状態は aria-pressed と ✓ で示す（色だけにしない）。押せる高さは 44px
 */
export const SymptomTagChips: React.FC<SymptomTagChipsProps> = ({ name, selected, onToggle }) => (
  <div role="group" aria-label={`どうなった？（${name}）`} className="mt-1">
    {/* 何のメモかは、リストの下に1回だけ書く（行ごとに長い説明を繰り返さない） */}
    <p className="text-xs text-ink-muted" aria-hidden>
      どうなった？
    </p>
    <div className="flex flex-wrap gap-x-1.5">
      {SYMPTOM_TAGS.map(({ id, label }) => {
        const on = selected.includes(id);
        return (
          <button
            key={id}
            type="button"
            aria-pressed={on}
            // 見える文字から始める（WCAG 2.5.3）
            aria-label={`${label}（${name}）`}
            onClick={() => onToggle(id)}
            className="group min-h-11 inline-flex items-center"
          >
            {/* 押せる範囲は 44px、見た目の丸は小さく（行が高くなりすぎないように） */}
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-xs transition-colors ${
                on
                  ? 'bg-tint-warning border-rose-300 text-rose-800 font-semibold'
                  : 'bg-white border-sand-300 text-ink group-hover:bg-surface-container-low group-active:bg-surface-container'
              }`}
            >
              {on && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden />}
              {label}
            </span>
          </button>
        );
      })}
    </div>
  </div>
);
