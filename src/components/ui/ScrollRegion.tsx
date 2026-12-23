'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';

type AccessibleNameProps =
  | { 'aria-label': string; 'aria-labelledby'?: string }
  | { 'aria-label'?: string; 'aria-labelledby': string };

export type ScrollRegionProps = Omit<
  React.HTMLAttributes<HTMLDivElement>,
  'role' | 'tabIndex' | 'aria-label' | 'aria-labelledby'
> &
  AccessibleNameProps & {
    /**
     * true にすると、中身がはみ出しているときだけ tabIndex={0} を付ける（ResizeObserver で監視する）。
     * 既定の false では常に tabIndex={0} を付け、主要なスクロール領域へキーボードで確実に届くようにする
     */
    focusableWhenOverflowing?: boolean;
    ref?: React.Ref<HTMLDivElement>;
  };

/**
 * キーボードでフォーカスしてスクロールできる領域（WCAG 2.2 SC 2.1.1 / ARIA20 / G202）。
 * relative を常に含め、中の sr-only（position: absolute）がページ全体の高さを広げないようにする
 */
export function ScrollRegion({
  className = '',
  focusableWhenOverflowing = false,
  ref,
  children,
  ...rest
}: ScrollRegionProps) {
  const internalRef = useRef<HTMLDivElement | null>(null);
  const [isOverflowing, setIsOverflowing] = useState(false);

  const setRef = useCallback(
    (node: HTMLDivElement | null) => {
      internalRef.current = node;
      if (typeof ref === 'function') {
        return ref(node);
      }
      if (ref) {
        ref.current = node;
      }
    },
    [ref],
  );

  useEffect(() => {
    if (!focusableWhenOverflowing) return;
    const el = internalRef.current;
    if (!el) return;

    const update = () => {
      setIsOverflowing(el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth);
    };
    update();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, [focusableWhenOverflowing]);

  const tabIndex = focusableWhenOverflowing ? (isOverflowing ? 0 : undefined) : 0;

  return (
    <div
      ref={setRef}
      role="region"
      tabIndex={tabIndex}
      className={className ? `relative overflow-y-auto ${className}` : 'relative overflow-y-auto'}
      {...rest}
    >
      {children}
    </div>
  );
}
