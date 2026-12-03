/**
 * 保存する製品の名前・ブランド名の書き方をそろえる（docs/plans/small-data-fixes.md「Step 3」「Step 4」）。
 * - 全角の英数字・記号と全角の空白を半角にする（「リップモンスターＱ Ｑ０１」→「リップモンスターQ Q01」）。かな・漢字は変えない
 *   （NFKC は「㎖」やかなの幅まで変えるので使わない）
 * - 種類の数の書き添え（「(全2種)」「（全3色）」）を外す。1つの製品の名前ではないので
 */

/** 全角の英数字・記号（U+FF01〜FF5E）と全角の空白を半角に */
export function toHalfWidthAscii(text: string): string {
  return text.replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/　/g, ' ');
}

/** 「(全2種)」「（全3色）」「(全2種類)」（半角にした後の形） */
const VARIANT_COUNT = /\s*\(\s*全\s*\d+\s*(?:種類?|色)\s*\)/g;

export function cleanSavedName(text: string): string {
  return toHalfWidthAscii(text).replace(VARIANT_COUNT, '').replace(/\s+/g, ' ').trim();
}

/**
 * 製品の名前とブランド名をそろえた写し（id は変えない）。製品を作る・保存するところで使う（同じ製品を、書き方の違いで
 * 別の製品と見ない。保存する一覧・調べた結果のキャッシュも同じ名前にする）
 */
export function withCleanNames<T extends { name: string; brand: string }>(p: T): T {
  return { ...p, name: cleanSavedName(p.name) || p.name, brand: cleanSavedName(p.brand) };
}
