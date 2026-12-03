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
/**
 * 表示の名前に要らない表示の注記（docs/plans/name-display-day4.md「Step 2」）：薬機法の販売名「(販売名:…)」と、
 * 「【医薬部外品】」「(医薬部外品)」（医薬部外品かは isQuasiDrug で持ち、カードの印に出す）
 */
const LABEL_NOTE = /\s*\(\s*販売名\s*[:：](?:[^()]|\([^()]*\))*\)|\s*【\s*医薬部外品\s*】|\s*\(\s*医薬部外品\s*\)/g;

export function cleanSavedName(text: string): string {
  return toHalfWidthAscii(text).replace(VARIANT_COUNT, '').replace(LABEL_NOTE, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * 製品の名前とブランド名をそろえた写し（id は変えない）。製品を作る・保存するところで使う（同じ製品を、書き方の違いで
 * 別の製品と見ない。保存する一覧・調べた結果のキャッシュも同じ名前にする）
 */
export function withCleanNames<T extends { name: string; brand: string }>(p: T): T {
  const brand = cleanSavedName(p.brand);
  const name = withoutBrandSalesName(cleanSavedName(p.name), brand);
  return { ...p, name: name || p.name, brand };
}

/**
 * 名前の後ろの、ブランド名で始まるかっこ（「ハトムギ化粧水 (ナチュリエ スキンコンディショナーR)」）。「販売名:」の見出しを付けない
 * 販売名で、上の LABEL_NOTE と同じ注記（見出しのある写しと、同じ名前になる）
 */
function withoutBrandSalesName(name: string, brand: string): string {
  const b = brand.split(/[/／,、]/)[0].trim();
  if (b.length < 2) return name;
  const at = name.lastIndexOf('(');
  const inner = name.slice(at + 1, -1).trim();
  // 数字のあるかっこは色番号・容量・数（「(ちふれ 口紅 105)」）で、販売名ではない（別の製品をまとめない）
  if (at <= 0 || !name.endsWith(')') || !inner.startsWith(b) || /\d/.test(inner)) return name;
  return name.slice(0, at).trim() || name;
}
