'use client';

import { useEffect, useId, useRef } from 'react';

/**
 * クリップボードへ書き込めなかったときに出す、選んでコピーできる欄（読み取り専用）。出したときに全体を選ぶ。
 * 文字は 16px（iPhone で、欄を選んだときに画面が拡大されないように）
 */
export function ManualCopyField({ value, label }: { value: string; label: string }) {
  const id = useId();
  const ref = useRef<HTMLInputElement | null>(null);
  const selectAll = () => ref.current?.setSelectionRange(0, value.length);

  // 出したら選んで、画面に入るところまでだけ動かす（「下のリンクを長押し」の欄が画面の外にならないように）
  useEffect(() => {
    const input = ref.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    input.setSelectionRange(0, value.length);
    input.scrollIntoView?.({ block: 'nearest' });
  }, [value]);

  return (
    <div className="basis-full space-y-1">
      <label htmlFor={id} className="block text-xs text-ink-muted">
        {label}
      </label>
      <input
        ref={ref}
        id={id}
        type="text"
        readOnly
        value={value}
        onFocus={selectAll}
        onClick={selectAll}
        spellCheck={false}
        autoComplete="off"
        className="w-full min-h-11 rounded-lg border border-sand-300 bg-white px-3 text-base text-ink"
      />
    </div>
  );
}
