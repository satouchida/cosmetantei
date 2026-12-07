import { Product } from '../types';
import { listedBrandName } from './brand-suggest';
import { toProductSearchQuery } from './page-search';
import { withoutListingNoise } from '../search/listing-name';
import { isShopListingProduct } from '../product-source';
import { matchesProductWords, ownBrandSpellings, queryNamesBrand, searchKey, soundsLikeProductName, withNameAliases } from '../search/product-match';
import { foldLongVowels, foldSmallVowels, MIN_FOLDED_READING, readingText } from '../search/reading-key';

/**
 * 製品が、チャットで調べた商品名そのものか（答えにするか・有料の Web リサーチを省くか）。
 * toProductSearchQuery（サーバーだけ）を使うので、クライアントでも読む product-match.ts には置かない
 */

/**
 * 製品が、チャットで調べた商品名に合うか。文から取り出した商品名でも比べる。「キュレルの化粧水」の「の」は語の区切りとみなす
 * （製品名に「の」がある製品は、そのままの検索語で合う）。お店の商品名は飾り（【公式】・送料無料など）を外して比べる。
 * 製品のブランド名が検索語にあれば、製品名に無いことの多い語（容量・色番号など数字のある語、別のブランド名・会社名）は
 * 無くてもよい（「資生堂 マキアージュ …リキッド オークル10」）
 */
export function namesSearchedProduct(p: Product, text: string): boolean {
  // ブランドの略し方（メイベリンの「SPステイ」＝「スーパーステイ」）で書き換えた製品名でも比べる
  return withNameAliases(p).some((v) => namesSearchedName(v, text));
}

function namesSearchedName(p: Product, text: string): boolean {
  const target = isShopListingProduct(p) ? { ...p, name: withoutListingNoise(p.name) } : p;
  const productQuery = toProductSearchQuery(text);
  const queries = [text, ...(productQuery ? [productQuery, productQuery.replace(/の/g, ' ')] : [])];
  if (queries.some((q) => matchesProductWords(target, q))) return true;
  const brand = searchKey(target.brand);
  // 製品のブランドが検索語にあるか（一覧の英字表記などの書き方を含む。「Maybelline …」で「メイベリン ニューヨーク」）
  if (!productQuery || !queryNamesBrand(target, productQuery)) return false;
  const words = productQuery.replace(/の/g, ' ').split(/\s+/).filter(Boolean);
  const optional = (w: string) => {
    const key = searchKey(w);
    return /\d/.test(key) || (!brand.includes(key) && listedBrandName(w) !== null);
  };
  const required = words.filter((w) => !optional(w));
  return required.length > 0 && required.length < words.length && matchesProductWords(target, required.join(' '));
}

/** 製品名（ブランド名つきも含む）が検索語を含むか。ブランド名だけの一致は数えない */
export function namesProduct(p: Product, query: string): boolean {
  return withNameAliases(p).some((v) => namesProductName(v, query));
}

function namesProductName(p: Product, query: string): boolean {
  // 候補の照合（rankProducts）と同じキーで比べる。ひらがなで聞かれても、確認済みの製品があれば有料の Web リサーチをしない
  const q = searchKey(query);
  if (!q) return false;
  if (namesKeyed(q, plainNames(p))) return true;
  // 英字だけで保存した製品を、そのブランドを書いたカタカナの商品名で（「CeraVe Moisturizing Cream」と
  // 「セラヴィ モイスチャライジングクリーム」。名前の検索と同じ音の決まり。docs/plans/post-launch-production-and-growth.md「Package 2」）
  if (soundsLikeProductName(p, query)) return true;
  // 小さい母音の揺れ（「アベンヌ ウオーター」と保存した「ウォーター」）は、カタカナだけの検索語でもそろえる（長音はそろえない）
  const small = foldSmallVowels(q);
  if (small.length >= MIN_FOLDED_READING && namesKeyed(small, smallVowelNames(p))) return true;
  // 書き方の違う同じ語（漢字・ローマ字）でも：検索語の読みが、製品名の読み（カタカナの名前・ローマ字・保存した読み）にあれば
  // （「ヴィセ nenmaku」「ヴィセ 粘膜フェイク」で、保存したネンマクフェイクに合えば調べない。docs/plans/same-phrase-any-script.md）
  const reading = searchKey(readingText(query));
  if (!reading || reading === q) return false;
  if (namesKeyed(reading, readingNames(p, false))) return true;
  // 長音の揺れ（「tokyo」→ トキョ と トーキョー）は、両方をそろえて比べ直す（docs/plans/small-items-day5.md「Part 2」）
  const folded = foldLongVowels(reading);
  return folded.length >= MIN_FOLDED_READING && namesKeyed(folded, readingNames(p, true));
}

/**
 * 比べる名前（照合キーにして、語の切れ目を \u0001 で残したもの。製品ごとに作り直さない）。
 * - names：名前。どこで合ってもよい
 * - branded：ブランドを付けた名前。brand 欄そのもの（今までどおり、どこで合ってもよい）と、一覧のブランドの別の書き方
 *   （brand 欄が「Torriden」でも「トリデン ダイブイン セラム」が合う）。別の書き方は、頭から合い、ブランドより長いときだけ
 *   （「トリデン」だけ・「デン ダイブイン」で合わせない）。名前の頭にブランドが別の書き方であれば、外した名前にも付ける
 *   （「Torriden ダイブイン セラム」）。毎日の自動の保存が、保存した製品を見つけられず有料で調べ直していた
 *   （docs/plans/seed-brand-spellings.md）
 */
interface KeyedNames {
  names: string[];
  branded: { text: string; anchored: boolean; brandLength: number }[];
}

/** 照合キーの後にかける揺れのそろえ方（そのまま・長音・小さい母音） */
type Fold = (key: string) => string;
const noFold: Fold = (key) => key;

const plainCache = new WeakMap<Product, KeyedNames>();
const smallVowelCache = new WeakMap<Product, KeyedNames>();
const readingCache = new WeakMap<Product, KeyedNames>();
const foldedReadingCache = new WeakMap<Product, KeyedNames>();

function cachedNames(cache: WeakMap<Product, KeyedNames>, p: Product, names: () => string[], fold: Fold): KeyedNames {
  let k = cache.get(p);
  if (!k) cache.set(p, (k = keyedNames(p, names(), fold)));
  return k;
}

function plainNames(p: Product): KeyedNames {
  return cachedNames(plainCache, p, () => [p.name], noFold);
}

/** 小さい母音を大きくした名前（「ウォーター」→ ウオーター） */
function smallVowelNames(p: Product): KeyedNames {
  return cachedNames(smallVowelCache, p, () => [p.name], foldSmallVowels);
}

function readingNames(p: Product, fold: boolean): KeyedNames {
  const names = () => [readingText(p.name, { kanji: false }), ...(p.nameReading ? [p.nameReading] : [])];
  return fold ? cachedNames(foldedReadingCache, p, names, foldLongVowels) : cachedNames(readingCache, p, names, noFold);
}

/** 照合キー（語の切れ目は \u0001）。fold は searchKey の後に（ひらがなの名前もカタカナにしてから） */
function spacedKey(text: string, fold: Fold): string {
  return text
    .split(/\s+/)
    .map((w) => fold(searchKey(w)))
    .filter(Boolean)
    .join('\u0001');
}

function keyedNames(p: Product, names: string[], fold: Fold): KeyedNames {
  const field = spacedKey(p.brand || '', fold);
  const others = [...new Set(ownBrandSpellings(p.brand || '').map((b) => spacedKey(b, fold)))].filter((b) => b && b !== field);
  const bare = names.flatMap((n) => {
    const rest = withoutLeadingBrand(n, field ? [field, ...others] : others, fold);
    return rest ? [n, rest] : [n];
  });
  const keyed = bare.map((n) => spacedKey(n, fold)).filter(Boolean);
  return {
    names: keyed,
    branded: [
      ...(field ? keyed.map((n) => ({ text: `${field}\u0001${n}`, anchored: false, brandLength: 0 })) : []),
      ...others.flatMap((b) => keyed.map((n) => ({ text: `${b}\u0001${n}`, anchored: true, brandLength: b.replace(/\u0001/g, '').length }))),
    ],
  };
}

/** 名前の頭の語がブランドの書き方（照合キー）なら、その後の名前。無ければ null */
function withoutLeadingBrand(name: string, brandKeys: string[], fold: Fold): string | null {
  const words = name.split(/\s+/).filter(Boolean);
  for (const b of brandKeys) {
    const count = b.split('\u0001').length;
    if (words.length > count && spacedKey(words.slice(0, count).join(' '), fold) === b) return words.slice(count).join(' ');
  }
  return null;
}

/** 照合キー q が、どれかの名前に（語の切れ目をまたいで）あるか */
function namesKeyed(q: string, k: KeyedNames): boolean {
  // 英字で終わる検索語（「ローション II」）は後ろに英字が続かない位置、数字で終わる検索語（「50」）は後ろに数字が
  // 続かない位置で合うときだけ（「II」で「III」、「50」で「500」に合わせない）。
  // 製品名の語の切れ目は \u0001 で残し、検索語の文字の間にはあってもよいとする：切れ目の後の語は続きとみなさない
  // （「Hydrating Cleanser」で「Hydrating Cleanser Normal to Dry Skin」に合う。「ローション II 150ml」も合う）
  const tail = /[a-z]$/.test(q) ? '(?![a-z])' : /[0-9]$/.test(q) ? '(?![0-9])' : '';
  const escaped = Array.from(q, (c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\u0001?');
  const pattern = new RegExp(`${escaped}${tail}`);
  const fromStart = new RegExp(`^${escaped}${tail}`);
  return (
    k.names.some((t) => pattern.test(t)) ||
    k.branded.some((b) => (b.anchored ? q.length > b.brandLength && fromStart.test(b.text) : pattern.test(b.text)))
  );
}
