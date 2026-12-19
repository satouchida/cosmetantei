/**
 * 読みの辞書の元にする SudachiDict（Apache License 2.0。Works Applications）の版と、ファイルごとの SHA-256。
 * pnpm fetch:sudachi（scripts/fetch-sudachi.mts）がこの値で取ってきて確かめ、pnpm build:readings が使う。
 * CI はこのファイルのハッシュを data/sudachi/csv/ のキャッシュのキーにする（版を変えたら取り直す）。
 *
 * 版を変えるとき：
 * - 語彙の CSV（zip）は SudachiDict の README が示す S3 の sudachidict-raw/<版>/ にある（GitHub のリリースには無い）
 * - LEGAL と LICENSE-2.0.txt は、その版のタグのコミットのもの（raw.githubusercontent.com。コミットで固定）
 * - 4つとも取ってきて SHA-256 を書き直し、public/readings/v1/ のライセンスの文も新しい版のものに置き換える
 *   （pnpm build:readings が、置いてある文と取ってきた文が同じか確かめる）
 */

export const SUDACHI_VERSION = '20261015';
/** v20261015 のタグのコミット */
const SUDACHI_COMMIT = '830bf9e1313f6f75235ba87ee041e144dbcad8c1';
const RAW_BASE = `https://sudachi.s3.ap-northeast-1.amazonaws.com/sudachidict-raw/${SUDACHI_VERSION}`;
const REPO_BASE = `https://raw.githubusercontent.com/WorksApplications/SudachiDict/${SUDACHI_COMMIT}`;

export interface SudachiFile {
  /** data/sudachi/csv/ に置く名前 */
  name: string;
  url: string;
  /** 置くファイルの SHA-256 */
  sha256: string;
  /** zip で配られるファイル：zip の SHA-256（中身を取り出す前に確かめる） */
  archiveSha256?: string;
}

export const SUDACHI_FILES: readonly SudachiFile[] = [
  {
    name: 'small_lex.csv',
    url: `${RAW_BASE}/small_lex.zip`,
    archiveSha256: 'e14eb78decd7b059218735738a626c618388da3f1faedb62e5509a1ca1657041',
    sha256: 'dfe6480f7264bf8a9810aeec29d0e7da571e46316532526e24e80970c71314fd',
  },
  {
    name: 'core_lex.csv',
    url: `${RAW_BASE}/core_lex.zip`,
    archiveSha256: '32c1dc51db66218fdd68975ec3ecbd806628bc1f027ba4834baabd548fae2bae',
    sha256: '2363bc166a99b6bba726f235ef947469ae840912721c9a15e0019fb8ed7730b6',
  },
  {
    name: 'LEGAL',
    url: `${REPO_BASE}/LEGAL`,
    sha256: '725a8776b38e058b185e905594bc9a2437dbf3787df022fffeefedb9a84e4665',
  },
  {
    name: 'LICENSE-2.0.txt',
    url: `${REPO_BASE}/LICENSE-2.0.txt`,
    sha256: 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
  },
];

/** public/readings/v1/ に置く（リポジトリに入れる）ライセンスの文の名前。規約 第11条第5項がリンクする */
export function legalFileName(name: string): string {
  return `SudachiDict-${name}${name.endsWith('.txt') ? '' : '.txt'}`;
}
