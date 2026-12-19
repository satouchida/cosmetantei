'use client';

import React from 'react';

export interface LiveRegionProps {
  /** polite: role="status"（進行状況や補足案内）、assertive: role="alert"（入力エラーや失敗） */
  mode?: 'polite' | 'assertive';
  /** 出力する要素（既定は div） */
  as?: 'div' | 'p';
  /** aria-describedby から参照するための ID */
  id?: string;
  /** 追加のクラス（空のときは display: none にせず余白だけを詰める） */
  className?: string;
  /** 画面には出さず読み上げだけに使う */
  srOnly?: boolean;
  children?: React.ReactNode;
}

/**
 * スクリーンリーダーに確実に読み上げさせるための常設ライブリージョン。
 * 中身が空のときも DOM とアクセシビリティツリーに残したまま余白だけ畳み、
 * テキストが入った瞬間に取りこぼさず通知する（WCAG 2.2 ARIA22 / ARIA19）。
 */
export const LiveRegion: React.FC<LiveRegionProps> = ({
  mode = 'polite',
  as = 'div',
  id,
  className,
  srOnly = false,
  children,
}) => {
  const role = mode === 'assertive' ? 'alert' : 'status';
  const classes = srOnly
    ? ['sr-only', className].filter(Boolean).join(' ')
    : ['empty:m-0 empty:p-0 empty:min-h-0', className].filter(Boolean).join(' ');

  if (as === 'p') {
    return (
      <p id={id} role={role} className={classes}>
        {children}
      </p>
    );
  }

  return (
    <div id={id} role={role} className={classes}>
      {children}
    </div>
  );
};
