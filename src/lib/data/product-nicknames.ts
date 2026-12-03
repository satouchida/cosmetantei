/**
 * よく使われる製品の呼び名（docs/plans/everyday-names.md）。検索語にそのブランドがあり、呼び名が語として書かれているときだけ、
 * 呼び名を製品名の語に読み替える（「アネッサ 金」→「アネッサ パーフェクトUV スキンケアミルク」）。
 * - brand：src/lib/data/brands-jp.ts のブランド名
 * - nicknames：呼び名（語として。1語でも、空白をはさんだ数語でもよい）
 * - productWords：製品名の語（改良版の「N」「NA」は付けない：どの版にも合うように）
 * 足すのは、使われていることを確かめた呼び名だけ（オーナーの判断 2026-12-03）。確かめた出典を書く
 */
export interface ProductNickname {
  brand: string;
  nicknames: readonly string[];
  productWords: string;
}

export const PRODUCT_NICKNAMES: readonly ProductNickname[] = [
  // 金色のボトル（資生堂の商品ページ・@cosme の商品名 「パーフェクトUV スキンケアミルク NA」）
  { brand: 'アネッサ', nicknames: ['金', 'ゴールド', '金アネッサ'], productWords: 'パーフェクトUV スキンケアミルク' },
  // 青い缶（花王の商品名「ニベアクリーム」）
  { brand: 'ニベア', nicknames: ['青缶'], productWords: 'ニベアクリーム' },
  // 「スキコン」（アルビオン「薬用スキンコンディショナー エッセンシャル N」。愛称の由来はアルビオン・@cosme の特集）
  { brand: 'アルビオン', nicknames: ['スキコン'], productWords: '薬用スキンコンディショナー エッセンシャル' },
  // 「ピテラ™エッセンス」（SK-II の公式サイト：販売名 SK-II フェイシャル トリートメント エッセンス）
  { brand: 'SK-II', nicknames: ['ピテラエッセンス'], productWords: 'フェイシャル トリートメント エッセンス' },
  // 「茶色の小瓶」（@cosme の商品ページ）・「ANR」（略称）
  { brand: 'エスティ ローダー', nicknames: ['茶色の小瓶', 'ANR'], productWords: 'アドバンス ナイト リペア' },
];
