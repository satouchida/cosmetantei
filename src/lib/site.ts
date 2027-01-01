/** 公開する URL（canonical・OGP・sitemap・robots の基準。workers.dev のアドレスは検索に出さない） */
export const SITE_URL = 'https://cosmetantei.app';

/** 公式の SNS（トップ画面と規約のページの下に出す。owner 2026-12-05。Threads は threads.com のアドレス） */
export const INSTAGRAM_URL = 'https://www.instagram.com/cosmetantei.app/';
export const THREADS_URL = 'https://www.threads.com/@cosmetantei.app';

/**
 * 連絡先のメールアドレス（不具合の報告・お問い合わせ）。収集ボットに拾われないよう、ページの HTML にもスクリプトにも
 * 1つの文字列としては書かない：2つに分けて持ち、使うときにつなぐ（ブラウザでは描画の後。src/components/legal/ContactEmail.tsx）
 */
const CONTACT_EMAIL_PARTS = ['contactme', 'cosmetantei.app'] as const;

/** 連絡先のメールアドレス（サーバーの User-Agent と、ブラウザで組み立てるリンクに使う） */
export function contactEmail(): string {
  return CONTACT_EMAIL_PARTS.join('@');
}

/** HTML に書く形（JavaScript が無い・組み立てる前の表示）。＠を書かない */
export const CONTACT_EMAIL_TEXT = `${CONTACT_EMAIL_PARTS[0]}（アットマーク）${CONTACT_EMAIL_PARTS[1]}`;

/**
 * 画面の「不具合を報告」のリンク（メール）。本文はひな形だけで、リストやチャットの文・成分表示は入れない
 * （肌の状態に関わる入力を、メールに写さない。プライバシーポリシー第2条）
 */
export function bugReportMailto(): string {
  const subject = encodeURIComponent('【不具合報告】コスメ探偵');
  const body = encodeURIComponent(
    '起きたこと：\n\nその前にした操作：\n\n端末とブラウザ（例：iPhone の Safari）：\n\n※肌の症状や病歴、氏名などの個人情報は書かないでください。\n'
  );
  return `mailto:${contactEmail()}?subject=${subject}&body=${body}`;
}

/** Amazon アソシエイト・プログラム運営規約（第5条）で決まっている文言。変えない（「適格販売」は Amazon の用語） */
const AMAZON_ASSOCIATE_STATEMENT = 'Amazonのアソシエイトとして、コスメ探偵は適格販売により収入を得ています。';

/**
 * サイトに出すアフィリエイトの表示（サイドバーの下・規約のページの下・利用規約第11条）。
 * Amazon の文言はそのまま先に置き、楽天アフィリエイトとバリューコマース（Yahoo!ショッピングへのリンク）は別の文にする。
 * ほかの ASP のリンクを使うときは、こことプライバシーポリシーに足す（test 109）
 */
export const AFFILIATE_DISCLOSURE = `${AMAZON_ASSOCIATE_STATEMENT}また、楽天アフィリエイト、バリューコマース（Yahoo!ショッピング・Qoo10）およびリンクシェア（@cosme SHOPPING）のアフィリエイトプログラムを利用しており、紹介した商品の購入により報酬を得ることがあります。`;

/** 利用規約・プライバシーポリシーの制定日（変えない） */
export const LEGAL_ENACTED = '2026-10-20';

/**
 * 利用規約・プライバシーポリシーの同意の版（src/lib/consent.ts）。変えると同意の確認画面がもう一度出る。
 * 利用規約を変えたときは、利用規約第12条第2項のとおり毎回この版を上げる（TERMS_REVISED.slice(0, 10) <= LEGAL_VERSION.slice(0, 10)）。
 * プライバシーポリシーは、利用目的や外部の送信先の追加など重要な変更のときにこの版を上げる（プライバシーポリシー第10条）。
 * （2026-10-22：利用規約の第3条第5項・第4条第1項・第9条・第9条の2）
 * （2026-10-23：利用規約の第2条第4号・第9条の2第1項・第10条第2項、プライバシーポリシーの第2条第6項）
 * （2026-10-26：利用規約の第5条・第5条の2・第5条の3・第6条第2項・第8条第1項第4号・第12条第2項・お問い合わせ窓口、
 *  プライバシーポリシーの第1条・第2条第1号・第3号・第5号・第7号・第5条・第6条・第9条・第10条・第11条。docs/plans/launch-readiness.md）
 * （2026-10-30：Qoo10 へのリンク（バリューコマースの MyLink。src/lib/services/qoo10-affiliate.ts）。利用規約の第2条第4号・
 *  第10条第2項、プライバシーポリシーの第5条・第7条2.、確認画面（ConsentDialog）、AFFILIATE_DISCLOSURE）
 * （2026-10-30-2：プライバシーポリシーの第5条・第7条2.のバリューコマースの行に、遷移先ページのアドレス（検索語を含む）を追加。
 *  同じ日に2回目の改定なので末尾に -2 を付ける。改定日の表示は formatLegalDate が年月日だけを使う）
 * （2026-12-08-2：@cosme SHOPPING へのリンク（リンクシェア・ジャパンのディープリンク。src/lib/services/cosme-affiliate.ts）。
 *  利用規約の第2条第4号・第10条・第11条、プライバシーポリシーの第5条・第7条2.、確認画面（ConsentDialog）、AFFILIATE_DISCLOSURE。
 *  新しい送信先なので、Qoo10 を足したとき（2026-10-30）と同じく同意をもう一度お願いする（オーナー 2026-12-08）。同じ日の2回目の改定なので -2）
 * （2026-12-24：利用規約の第6条第2項、プライバシーポリシーの第2条第4号・第5号。入力・撮影した成分表示の製品とお店の商品説明から読んだ製品は、
 *  画像の表面には出ることがあり（isSummaryEligible）、読み込み用のデータ（QR コード・共有リンク・PNG の中のデータ）には入らない（isPersistable））
 */
export const LEGAL_VERSION = '2026-12-24';

/**
 * 利用規約ページに出す「最終改定日」。
 * 利用規約第12条第2項は変更のたびに改めて同意をお願いする定めなので、利用規約を変えたら TERMS_REVISED と LEGAL_VERSION の両方を更新する。
 * （過去の経緯：2026-11-09 の2つのリスト、2026-11-12 の Cloudflare に「等」、2026-12-03 の SudachiDict クレジットは共有の改定日のみ更新していたが、
 *  2026-12-08 の @cosme SHOPPING 改定で LEGAL_VERSION = '2026-12-08-2' へ引き上げ済み）
 * （2026-12-24：第6条第2項。内容は LEGAL_VERSION の説明のとおり）
 */
export const TERMS_REVISED = '2026-12-24';

/**
 * プライバシーポリシーページに出す「最終改定日」。
 * プライバシーポリシー第10条のとおり、重要な変更（利用目的や送信先の追加等）では PRIVACY_REVISED と LEGAL_VERSION の両方を更新し、
 * それ以外の改定では PRIVACY_REVISED のみを更新する（同意の版は据え置き）。
 * （2026-11-09：2つのリスト。docs/plans/two-lists.md、docs/legal/privacy-policy-two-lists-draft.md。プライバシーポリシーの
 *  第2条第4号・第5号・第6号・第7条3.・第8条第2項。同意の版は据え置き）
 * （2026-11-12：Cloudflare Web Analytics を記載。プライバシーポリシーの第2条第1号・第3条第7号・第5条・第7条1.・2.。
 *  送信先の Cloudflare と利用目的の「統計的な利用状況分析」は既に記載していたので、同意の版は据え置き）
 * （2026-11-23：「Yahoo!ショッピングで探す」の検索のリンク。プライバシーポリシー第7条2.のバリューコマースの行の利用目的に
 *  「検索結果のページ」。送信先・送信する情報（遷移先ページのアドレス・検索語）は既に記載していたので、同意の版は据え置き
 *  （オーナーの判断 2026-11-23。docs/plans/yahoo-search-link.md））
 * （2026-12-08：プライバシーポリシー第7条2.の Amazon の行に、リンクを置いた場所ごとのトラッキングID（cosmesafe-22・cosmealt-22・cosmeprice-22）。
 *  送信先・送信する情報の種類（アソシエイトの識別タグ）は変わらず、同意の版は据え置き。amazon-affiliate.ts の AMAZON_PLACEMENT_TAGS。
 *  同日の2回目の改定で @cosme SHOPPING を追加し LEGAL_VERSION = '2026-12-08-2'）
 * （2026-12-10：プライバシーポリシーを実装に合わせた（docs/plans/privacy-policy-audit-fixes-2026-12-09.md）。第2条第1号（Workers Logs の
 *  目的・残す項目）、第2条第4号（「どうなった？」のメモは送らず保存しない）、第2条第6号（語・成分・商品種類の判定 30日、一時的な記録 1〜2分）、
 *  第5条（Gemini に送る情報・目的、リンクシェアの送る情報）、第6条（リンクシェアの海外への移転、シンガポール・インドの制度）。新しい送信先・
 *  利用目的は無く（リンクシェアは 2026-12-08-2 で同意済み）、同意の版は据え置き）
 * （2026-12-19：プライバシーポリシー第8条第1項・第2項。同意の確認画面を、サーバーを利用する機能・販売ページ（PR）のリンク・
 *  リストの読み込みを初めて使うときに出す（トップ画面と通信しないサンプルの比較は同意の前でも使える）。同意の前に送信・Cookie・
 *  ローカルストレージへの書き込みをしないことは変わらず、新しい送信先・利用目的も無いので、同意の版は据え置き）
 * （2026-12-23：プライバシーポリシー第2条第2号・第5条・第7条3.・第8条第1項。Cloudflare のボット検知（JavaScript Detections）が、ページを
 *  開いた時点で（同意の前でも）発行する Cookie（cf_clearance）を記載。アプリのコードではなく Cloudflare の設定によるもの。送信先の
 *  Cloudflare とボット対策の目的は既に記載していたので、同意の版は据え置き）
 * （2026-12-24：プライバシーポリシー第2条第4号・第5号。画像の表面に出るもの（ブランド名と「使えるコスメ」の件数も）と、読み込み用のデータに
 *  入らないものを分けて記載。利用規約第6条第2項と同時の改定なので、同意の版も上げた）
 * （2027-01-01：プライバシーポリシー第2条第4号・第8条第2項。端末に保存する設定に「ホーム画面への追加の案内を今後表示しない」を追加
 *  （install-prompt.ts）。同意の前は書き込まず、新しい送信先・利用目的も無いので、同意の版は据え置き）
 */
export const PRIVACY_REVISED = '2027-01-01';

/** '2026-10-20' → '2026年10月20日'（同じ日の2回目の改定の '2026-10-30-2' も年月日だけ） */
export function formatLegalDate(version: string): string {
  const [year, month, day] = version.split('-').map(Number);
  return `${year}年${month}月${day}日`;
}
