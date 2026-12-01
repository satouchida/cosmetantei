/** 文字列をそのまま探す正規表現の部品にする（記号をエスケープする） */
export const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
