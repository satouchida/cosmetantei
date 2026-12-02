'use client';

import React from 'react';
import { Check } from 'lucide-react';
import { Product } from '@/lib/types';
import { sizeOptionLabels } from '@/lib/search/size-option';

interface SizeOptionPickerProps {
  /** 選べる写し（1つ目がカードに最初に出す写し） */
  options: Product[];
  selected: number;
  onSelect: (index: number) => void;
  /** 読み上げで、どのカードの選択肢かを言う */
  spokenName: string;
}

/**
 * 同じ製品の容量・詰替用の選択肢（docs/plans/duplicate-product-cards.md）。ラジオボタンなので、矢印キーで選び直せる。
 * 選んだものは色だけでなく、チェックの印と太字でも示す
 */
export const SizeOptionPicker: React.FC<SizeOptionPickerProps> = ({ options, selected, onSelect, spokenName }) => {
  const name = React.useId();
  const labels = sizeOptionLabels(options.map((p) => p.name));
  return (
    <fieldset className="mt-2">
      <legend className="text-xs font-semibold text-ink-muted">
        サイズ・種類<span className="sr-only">（{spokenName}）</span>
      </legend>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {options.map((p, i) => (
          <label
            key={p.id}
            className="min-h-12 inline-flex items-center gap-1 px-3 rounded-lg border border-sand-200 bg-white text-sm text-ink cursor-pointer transition-colors hover:bg-surface-container-low has-checked:border-primary has-checked:bg-tint-safe has-checked:font-semibold has-focus-visible:ring-2 has-focus-visible:ring-primary has-focus-visible:ring-offset-1"
          >
            <input
              type="radio"
              name={name}
              checked={i === selected}
              onChange={() => onSelect(i)}
              className="peer sr-only"
            />
            <Check className="hidden w-4 h-4 text-primary peer-checked:inline-block" aria-hidden />
            {labels[i]}
          </label>
        ))}
      </div>
    </fieldset>
  );
};
