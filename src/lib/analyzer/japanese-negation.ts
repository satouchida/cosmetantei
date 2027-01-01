/**
 * 「その成分を含まない」という意味の語の一覧。文章の読み取り（chat-replies.ts・alternatives-service.ts）と、チャットゲートの
 * 判定（chat-gate.ts）で同じ一覧を使う（片方だけに足すと、避けたい成分が成分の質問や名前の検索として扱われる）。
 * 前に付く「無」「ノン」は、語の境目の決まりが違うので、使う側で見る
 */
export const NEGATION_WORDS = '入っていない|入ってない|入らない|含まない|含まれていない|不使用|フリー|free(?![a-z])|無添加|なし|無し|ゼロ|抜き';

/** カタカナの否定の語。カタカナの成分名に続いていても、成分名はそこで終わる（「グリセリンフリー」「エタノールゼロ」） */
const KATAKANA_NEGATION = /(?:フリー|ゼロ)/y;
/** 成分名のすぐ後の否定（「エタノールなし」「エタノールを含まない」） */
const NEGATION_AFTER_NAME = new RegExp(`\\s*[がをは]?\\s*(?:${NEGATION_WORDS})`, 'y');

function matchesAt(pattern: RegExp, text: string, index: number): boolean {
  pattern.lastIndex = index;
  return pattern.test(text);
}

/** text（NFKC・小文字）の index から、カタカナの否定の語が始まるか */
export function katakanaNegationAt(text: string, index: number): boolean {
  return matchesAt(KATAKANA_NEGATION, text, index);
}

/** text（NFKC・小文字）の index で終わる名前を、すぐ後の語が否定しているか */
export function isNegatedAt(text: string, index: number): boolean {
  return matchesAt(NEGATION_AFTER_NAME, text, index);
}
