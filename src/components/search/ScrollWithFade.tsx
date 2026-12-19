'use client';

import React from 'react';
import { ScrollRegion } from '../ui/ScrollRegion';

interface ScrollWithFadeProps {
  /** 枠の高さ（余白はこのコンポーネントで決める） */
  className: string;
  /** スクロール領域の読み上げ用の名前（省略時は「検索候補の一覧」） */
  'aria-label'?: string;
  'aria-labelledby'?: string;
  children: React.ReactNode;
}

/**
 * スクロールする枠。下にまだ続きがあるあいだ、下端をぼかして示す（最後まで見たら消す）。
 * ぼかしの位置（-bottom-3・-mx-3）は枠の余白 p-3 に合わせてあるので、余白はここで決める。使う側は高さだけ渡す
 */
export const ScrollWithFade: React.FC<ScrollWithFadeProps> = ({
  className,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  children,
}) => {
  const ref = React.useRef<HTMLDivElement>(null);
  const [hasMore, setHasMore] = React.useState(false);
  const update = React.useCallback(() => {
    const el = ref.current;
    if (el) setHasMore(el.scrollHeight - el.scrollTop - el.clientHeight > 4);
  }, []);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    update();
    // 候補が増えたり、画面の幅が変わったりして高さが変わったときも確かめ直す
    const observer = new ResizeObserver(update);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, [update]);

  const ariaNameProps = ariaLabelledBy
    ? { 'aria-labelledby': ariaLabelledBy, ...(ariaLabel ? { 'aria-label': ariaLabel } : {}) }
    : { 'aria-label': ariaLabel ?? '検索候補の一覧' };

  return (
    <ScrollRegion ref={ref} onScroll={update} className={`p-3 ${className}`} {...ariaNameProps}>
      {children}
      {hasMore && (
        <div aria-hidden className="sticky -bottom-3 h-10 -mt-10 -mx-3 pointer-events-none bg-linear-to-t from-white to-transparent" />
      )}
    </ScrollRegion>
  );
};
