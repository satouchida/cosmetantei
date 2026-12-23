'use client';

import React, { useId } from 'react';
import { LiveRegion } from './LiveRegion';

export interface UseFormFieldOptions {
  /** 入力要素に付ける ID（省略時は useId で安定した ID を生成する） */
  id?: string;
  /** 必須項目かどうか */
  required?: boolean;
  /** 入力エラー状態かどうか */
  invalid?: boolean;
  /** エラー以外の補足説明要素の ID（空白区切り可） */
  describedBy?: string;
}

export interface FormFieldControlProps {
  id: string;
  required?: boolean;
  'aria-invalid'?: true;
  'aria-describedby'?: string;
}

export interface UseFormFieldResult {
  id: string;
  errorId: string;
  labelProps: { htmlFor: string };
  inputProps: FormFieldControlProps;
  errorProps: { id: string };
}

/**
 * 入力欄とラベル・エラー表示を ID で結び付け、required / aria-invalid / aria-describedby を
 * まとめて生成するフック（WCAG 2.2 ARIA2 / ARIA21 / G83）。
 */
export function useFormField({
  id,
  required = false,
  invalid = false,
  describedBy,
}: UseFormFieldOptions = {}): UseFormFieldResult {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const errorId = `${fieldId}-error`;
  const describedByIds = [describedBy, invalid ? errorId : undefined].filter(Boolean).join(' ') || undefined;

  return {
    id: fieldId,
    errorId,
    labelProps: { htmlFor: fieldId },
    inputProps: {
      id: fieldId,
      required: required || undefined,
      'aria-invalid': invalid ? true : undefined,
      'aria-describedby': describedByIds,
    },
    errorProps: { id: errorId },
  };
}

export interface FormFieldProps extends UseFormFieldOptions {
  /** ラベルの文言（省略するとラベル要素を出さない） */
  label?: React.ReactNode;
  /** エラーの文言（指定すると常設の LiveRegion を直下に置く） */
  error?: React.ReactNode;
  className?: string;
  labelClassName?: string;
  errorClassName?: string;
  children: (controlProps: FormFieldControlProps) => React.ReactNode;
}

/**
 * ラベル・入力欄・エラー用ライブリージョンをまとめて紐づける共通ラッパー。
 * エラー欄を別の位置に置くフォームでは useFormField を直接使える。
 */
export const FormField: React.FC<FormFieldProps> = ({
  id,
  label,
  required = false,
  invalid,
  error,
  describedBy,
  className = 'space-y-1',
  labelClassName = 'block text-sm font-semibold text-ink',
  errorClassName = 'text-sm text-red-700',
  children,
}) => {
  const isInvalid = invalid ?? Boolean(error);
  const field = useFormField({ id, required, invalid: isInvalid, describedBy });

  return (
    <div className={className}>
      {label !== undefined && (
        <label {...field.labelProps} className={labelClassName}>
          {label}
        </label>
      )}
      {children(field.inputProps)}
      {error !== undefined && (
        <LiveRegion mode="assertive" as="p" id={field.errorId} className={errorClassName}>
          {error}
        </LiveRegion>
      )}
    </div>
  );
};
