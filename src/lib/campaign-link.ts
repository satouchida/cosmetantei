/**
 * SNS の投稿から来たときのリンク（https://cosmetantei.app/?sample=1、?label=1、?q=商品名）。
 * - sample=1：通信しないサンプルの比較をすぐに出す（同意しなくても見られる）
 * - label=1：成分表示の入力（写真・貼り付け）の画面を開く。開くだけで何も送らない（送る前に同意を確かめるのは、ボタンで開いたときと同じ）
 * - q：入力欄に入れ、送信を促す案内を出す。チャットには送らない（送るのは利用者が押したとき）。同意の前は何も送らず、
 *   同意済みなら、入力したときと同じように候補だけを探す（/api/products/search。ブランドが分かれば lineup も。useTypeahead）
 * トップページは前もって作った静的なページのまま（searchParams を読むと、開くたびにサーバーで描くことになる）にし、
 * ブラウザで開いた後にアドレスから読む（ChatContainer）
 */

/** 入力欄に入れる語の上限（商品名・成分の話題が入る長さ。長いリンクの文をそのまま送らせない） */
export const MAX_CAMPAIGN_QUERY_LENGTH = 100;

/** サンプルの比較をすぐに出すリンク */
export const SAMPLE_PATH = '/?sample=1';

/**
 * 成分のページのリンクで入力欄に入れる、成分の名前。かっこの中の別名は除く
 * （「ナイアシンアミド（ビタミンB3）」のまま送ると、チャットが成分の名前と分からず商品を探すことがある）
 */
export function ingredientQueryName(ingredientName: string): string {
  const name = ingredientName.replace(/\s*（[^（）]*）|\s+\([^()]*\)/g, '').trim() || ingredientName;
  return [...name].slice(0, MAX_CAMPAIGN_QUERY_LENGTH).join('');
}

/** その成分の名前を入力欄に入れてトップ画面を開くリンク */
export const ingredientQueryPath = (ingredientName: string): string => `/?q=${encodeURIComponent(ingredientQueryName(ingredientName))}`;

/** 読んだらアドレスから消すパラメーター */
export const CAMPAIGN_PARAMS = ['sample', 'label', 'q'] as const;

export interface CampaignLink {
  /** サンプルの比較を出す */
  sample: boolean;
  /** 成分表示の入力の画面を開く */
  label: boolean;
  /** 入力欄に入れる語（無い・空・使えないときは null） */
  query: string | null;
}

/** アドレスの ?… から読む。決まった値だけを使う（sample・label は "1" だけ。q は制御文字を除き、前後の空白を除いて上限まで） */
export function readCampaignLink(search: string): CampaignLink {
  const params = new URLSearchParams(search);
  const raw = params.get('q');
  const query = raw === null ? '' : [...raw.normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim()]
    .slice(0, MAX_CAMPAIGN_QUERY_LENGTH)
    .join('')
    .trim();
  return { sample: params.get('sample') === '1', label: params.get('label') === '1', query: query || null };
}

/**
 * 読んだパラメーターを消したアドレス（パス・ほかのパラメーター・# の後ろは残す）。
 * 消すものが無ければ null（アドレスを書き換えない。ほかのパラメーターの書き方を変えない）
 */
export function withoutCampaignParams({ pathname, search, hash }: { pathname: string; search: string; hash: string }): string | null {
  const params = new URLSearchParams(search);
  if (!CAMPAIGN_PARAMS.some((name) => params.has(name))) return null;
  for (const name of CAMPAIGN_PARAMS) params.delete(name);
  const rest = params.toString();
  return `${pathname}${rest ? `?${rest}` : ''}${hash}`;
}
