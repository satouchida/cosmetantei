import 'server-only';
import { Product } from '../types';
import { LABEL_FORMAT, labelProductFields, parseIngredientLabel } from '../analyzer/label-parser';
import { isPlainLabelText } from '../utils/safe-text';
import { arePlainIngredients, HARMLESS_INVISIBLE, isInstructionLike } from './research-guards';

/**
 * Open Beauty Facts（誰でも書き込めるデータベース）の項目を、製品として保存する前に確かめる。
 * 名前の検索（open-beauty-facts.ts）とバーコードでの取得（search-barcode-service.ts）の両方が使う。
 * 保存した製品は全員に共有するキャッシュに入り、画面と AI の評価に使われるため、Web のページから読んだ製品（page-reader.ts）と同じ確かめをする
 */

/** 製品の説明（一般名）の長さの上限 */
export const MAX_OBF_DESCRIPTION_LENGTH = 120;

/** 名前・ブランド名・一般名として使える1行の文（見えない文字を外して、長さの上限まで。リンク・書式・改行を含まない）。使えなければ undefined */
export function obfPlainText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.replace(HARMLESS_INVISIBLE, '').trim();
  return text && text.length <= maxLength && isPlainLabelText(text) ? text : undefined;
}

/** 候補（日本語の名前・名前・英語の名前…）のうち、最初に使えるもの。日本語の名前が使えなくても、ほかの名前を確かめる */
export function firstObfPlainText(values: readonly unknown[], maxLength: number): string | undefined {
  for (const v of values) {
    const text = obfPlainText(v, maxLength);
    if (text) return text;
  }
  return undefined;
}

/** 製品の説明に使える一般名（指示のような文も使わない）。使えなければ undefined */
export function obfDescription(value: unknown): string | undefined {
  const text = obfPlainText(value, MAX_OBF_DESCRIPTION_LENGTH);
  return text && !isInstructionLike(text) ? text : undefined;
}

/**
 * 成分表示の文を読む。1つでも使えない成分名（長すぎる・リンク・書式・指示のような文）が混じれば、全体を「成分未確認」（成分 0 件）にする
 */
export function obfLabelFields(labelText: unknown): ReturnType<typeof labelProductFields> {
  const text = typeof labelText === 'string' ? labelText.replace(HARMLESS_INVISIBLE, '') : '';
  const label = labelProductFields(parseIngredientLabel(text));
  return arePlainIngredients([...label.ingredients, ...(label.activeIngredientsJa ?? [])])
    ? label
    : { labelFormat: LABEL_FORMAT, ingredients: [] };
}

/** 成分の一覧（ingredients[].text）の成分名。1つでも使えなければ空（全体を「成分未確認」にする） */
export function obfIngredientNames(names: readonly string[]): Product['ingredients'] {
  const clean = names.map((n) => n.replace(HARMLESS_INVISIBLE, '').trim()).filter(Boolean);
  return arePlainIngredients(clean) ? clean : [];
}
