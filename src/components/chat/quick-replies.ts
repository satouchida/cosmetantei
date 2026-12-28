/**
 * クイック返信ボタンの動作（ブラウザ側）
 * ボタンの多くは「リストに追加する」「商品名を入力してもらう」などの画面操作で、サーバーに文言を送っても
 * 実行できない。ここで動作を決め、サーバーに送るのは商品名・調査依頼だけにする。
 * サーバー側の対応表（src/lib/services/chat-gate.ts の QUICK_REPLY_INTENTS）とあわせて管理する
 */

export type QuickReplyAction =
  /** バーコードスキャナーを開く */
  | { kind: 'scanner' }
  /** 成分表示の入力（貼り付け・写真）を開く */
  | { kind: 'label_input' }
  /** 文言の代わりに、商品名などをメッセージとして送る */
  | { kind: 'send'; text: string }
  /** 直前に分析した商品を、肌荒れ・安全リストに追加する */
  | { kind: 'add_analyzed'; list: 'bad' | 'safe' }
  /** 直前に分析した商品の販売価格を調べる */
  | { kind: 'price_analyzed' }
  /** 直前に分析した、成分が分からなかった商品を Web で調べ直す */
  | { kind: 'research_analyzed' }
  /** 直前に分析した商品と同じ種類で、原因候補の成分を含まない商品を探す */
  | { kind: 'alternatives_analyzed' }
  /** 失敗した頼みごとを、同じ内容でもう一度送る */
  | { kind: 'retry' }
  /** 返答の後も全成分を調べている商品の検索を、もう一度送る（吹き出しの searchAgain） */
  | { kind: 'search_again' }
  /** 候補カードのボタンから選んでもらうよう案内する */
  | { kind: 'pick_from_cards' }
  /** 比較リストを空にする */
  | { kind: 'reset' }
  /** サンプル（例）の比較の結果を見せる（ブラウザだけ。通信しない） */
  | { kind: 'run_sample' }
  /** 入力欄にフォーカスし、何を入力すればよいか案内する */
  | { kind: 'prompt_input'; hint: string }
  /** そのままサーバーに送る（代わりの商品探しなど、サーバーで処理する依頼） */
  | { kind: 'server' };

const PROMPT_PRODUCT_NAME = '調べたい化粧品の名前（ブランド名＋商品名）を入力してください。';

/** 最初の吹き出しのサンプル（例）のボタン（docs/plans/launch-fixes-and-monetization-ui.md、Package 2.3） */
export const RUN_SAMPLE_LABEL = '💡 サンプル（例）で比較を試す';

/**
 * 返答の後も全成分を調べているときのボタン（サーバーの src/lib/services/chat-replies.ts と同じ文言。
 * docs/plans/first-reply-after-research.md）
 */
export const SEARCH_AGAIN_LABEL = '🔄 全成分をもう一度確かめる';
const PROMPT_BAD_PRODUCT =
  '肌荒れしたコスメの名前を入力してください。候補が表示されたら「肌荒れした」を選ぶと、比較リストに追加されます。';
const PROMPT_SAFE_PRODUCT =
  '問題なく使えるコスメの名前を入力してください。候補が表示されたら「使えている」を選ぶと、リストに追加されます。';

const ACTIONS: Readonly<Record<string, QuickReplyAction>> = {
  // 例として表示している商品は、商品名だけを送る（検索に余計な文言を含めない）
  '⚡️ メラノCCの成分を調べる': { kind: 'send', text: 'メラノCC' },
  '🔍 キュレルの泡洗顔を調べる': { kind: 'send', text: 'キュレル 泡洗顔料' },
  '🧴 キュレルの泡洗顔を調べる': { kind: 'send', text: 'キュレル 泡洗顔料' },
  '💧 トリデンのセラムを調べる': { kind: 'send', text: 'トリデン セラム' },

  '🚨 このアイテムで肌荒れした（原因をさがす）': { kind: 'add_analyzed', list: 'bad' },
  '✅ 使えている（リストに追加）': { kind: 'add_analyzed', list: 'safe' },
  '💴 楽天・Yahoo!の価格一覧を見る': { kind: 'price_analyzed' },
  '🔎 Webで成分を調べ直す': { kind: 'research_analyzed' },
  '💡 同じ種類で代わりの商品を探す': { kind: 'alternatives_analyzed' },
  '🔁 もう一度送る': { kind: 'retry' },
  [SEARCH_AGAIN_LABEL]: { kind: 'search_again' },

  '🚨 この中のアイテムで肌荒れした': { kind: 'pick_from_cards' },
  '✅ この中のアイテムは問題なく使えた': { kind: 'pick_from_cards' },

  '🔄 リセットする': { kind: 'reset' },
  [RUN_SAMPLE_LABEL]: { kind: 'run_sample' },

  '🧴 肌荒れしたコスメを入力する': { kind: 'prompt_input', hint: PROMPT_BAD_PRODUCT },
  '🔍 肌荒れしたコスメを検索': { kind: 'prompt_input', hint: PROMPT_BAD_PRODUCT },
  '✅ 使えるコスメを入力する': { kind: 'prompt_input', hint: PROMPT_SAFE_PRODUCT },
  '🔍 商品名で検索する': { kind: 'prompt_input', hint: PROMPT_PRODUCT_NAME },
  '🔍 具体的な商品名で再検索': { kind: 'prompt_input', hint: PROMPT_PRODUCT_NAME },
  '🔍 別のキーワードで調べる': { kind: 'prompt_input', hint: PROMPT_PRODUCT_NAME },
  '🔍 別のコスメを調べる': { kind: 'prompt_input', hint: PROMPT_PRODUCT_NAME },
  '🔍 他のコスメも調べる': { kind: 'prompt_input', hint: PROMPT_PRODUCT_NAME },
  '🔍 別のコスメを追加する': { kind: 'prompt_input', hint: PROMPT_PRODUCT_NAME },
};

/** ブラウザ側で処理するボタンの文言（サーバーには送られない） */
export const CLIENT_HANDLED_LABELS: readonly string[] = Object.keys(ACTIONS);

/**
 * 以前の文言のボタン（文言を変える前に開いたページで、前のサーバーが返したボタン。docs/plans/two-lists.md）。
 * アプリはもう出さないが、押されたら今の文言と同じに扱う。次の改定で消してよい
 */
const LEGACY_ACTIONS: Readonly<Record<string, QuickReplyAction>> = {
  '✅ 普段問題なく使えている（リストに追加）': ACTIONS['✅ 使えている（リストに追加）'],
  '✅ 普段使えているコスメを入力する': ACTIONS['✅ 使えるコスメを入力する'],
  // 2026-11-09 の文言（「使えるコスメ」に短くする前）
  '✅ 使えているコスメを入力する': ACTIONS['✅ 使えるコスメを入力する'],
  // 2026-12-10 の文言（商品を調べるだけなのに、赤みを記録するように読めた）
  '⚡️ メラノCCで赤みが出た': ACTIONS['⚡️ メラノCCの成分を調べる'],
  // 2026-12-10 の文言（カードの価格のボタンと名前を合わせる前）
  '💴 この商品の価格を調べる': ACTIONS['💴 楽天・Yahoo!の価格一覧を見る'],
};

export function getQuickReplyAction(label: string): QuickReplyAction {
  if (label.includes('バーコード')) return { kind: 'scanner' };
  if (label.includes('成分表示を入力')) return { kind: 'label_input' };
  if (Object.hasOwn(ACTIONS, label)) return ACTIONS[label];
  return Object.hasOwn(LEGACY_ACTIONS, label) ? LEGACY_ACTIONS[label] : { kind: 'server' };
}

/**
 * ボタンの先頭の絵文字の代わりに見せる、線のアイコンの種類（部品は画面側で選ぶ。
 * このファイルはサーバーのテストからも読むので、lucide-react を読み込まない）
 */
export type QuickReplyIconName = 'scan' | 'label' | 'search' | 'product' | 'flare' | 'bad' | 'safe' | 'price' | 'retry' | 'idea';

/** 先頭の絵文字（異体字セレクタ U+FE0F は外して引く） */
const QUICK_REPLY_ICONS: Readonly<Record<string, QuickReplyIconName>> = {
  '📸': 'scan',
  '📷': 'scan',
  '📝': 'label',
  '🔍': 'search',
  '🔎': 'search',
  '🧴': 'product',
  '💧': 'product',
  '⚡': 'flare',
  '🚨': 'bad',
  '✅': 'safe',
  '💴': 'price',
  '🔁': 'retry',
  '🔄': 'retry',
  '💡': 'idea',
};

/**
 * ボタンの文言を、先頭のアイコンと文字に分ける（見た目だけ。押したときの処理は元の文言で決める）。
 * 表にない絵文字はそのまま文字に残す
 */
export function splitQuickReplyIcon(label: string): { icon: QuickReplyIconName | null; text: string } {
  const m = /^(\p{Extended_Pictographic})\u{FE0F}?\s*/u.exec(label);
  const icon = m ? QUICK_REPLY_ICONS[m[1]] : undefined;
  // 絵文字だけの文言は分けない（ボタンの文字が空にならないように）
  const rest = m ? label.slice(m[0].length) : '';
  return icon && rest.trim() ? { icon, text: rest } : { icon: null, text: label };
}

/** 候補カードから選んでもらう案内文 */
export const PICK_FROM_CARDS_HINT =
  '上の候補カードにある「肌荒れした」「使えている」ボタンから、該当するコスメを選んでください。選んだコスメはリストに追加されます。';
