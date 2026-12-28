import 'server-only';

/**
 * Gemini API 共通クライアント（Cloudflare AI Gateway 経由）
 * - Gemini の APIキーはアプリに持たず、AI Gateway の Provider Keys（Secrets Store）に保存する
 * - アプリは AI Gateway の認証トークン（cf-aig-authorization）だけを送る
 * - 応答の全テキストパートを結合（思考パートは除外）
 * - JSON 出力は responseSchema で構造化
 */

import { geminiTokenCounts, isUpstreamLimit, markRefused, recordUsage, UsageOutcome } from '../server/usage';
import { reserveSpend, settleSpend } from '../server/spend-cap';
import { geminiPrice, tokenCostMicros } from '../server/prices';

const AI_GATEWAY_BASE = 'https://gateway.ai.cloudflare.com/v1';
const DEFAULT_TIMEOUT_MS = 20_000;

const PLACEHOLDER_PATTERN = /^YOUR_/;

export function getGeminiModel(): string {
  return process.env.GEMINI_MODEL || 'gemini-helium';
}

/** Gemini 3 以降の思考レベル。gemini-helium は minimal と xhigh にも対応するが使わない（API の既定は high なので、必ず指定する） */
export type ThinkingLevel = 'low' | 'medium' | 'high';
const THINKING_LEVELS: ThinkingLevel[] = ['low', 'medium', 'high'];

/**
 * 既定の思考レベル。思考トークンは出力トークンとして課金されるため、既定は low
 * （GEMINI_THINKING_LEVEL で変更可能。旧来の thinkingBudget は Gemini 3 では使わない）
 */
export function getDefaultThinkingLevel(): ThinkingLevel {
  const level = (process.env.GEMINI_THINKING_LEVEL || '').trim().toLowerCase();
  return THINKING_LEVELS.includes(level as ThinkingLevel) ? (level as ThinkingLevel) : 'low';
}

interface GatewayConfig {
  accountId: string;
  gatewayId: string;
  token: string;
}

function readEnv(name: string): string {
  const value = (process.env[name] || '').trim();
  return PLACEHOLDER_PATTERN.test(value) ? '' : value;
}

/** AI Gateway の接続設定。いずれかが未設定・プレースホルダーなら null */
function getGatewayConfig(): GatewayConfig | null {
  const accountId = readEnv('CLOUDFLARE_ACCOUNT_ID');
  const gatewayId = readEnv('AI_GATEWAY_ID');
  const token = readEnv('CF_AIG_TOKEN');
  return accountId && gatewayId && token ? { accountId, gatewayId, token } : null;
}

let warnedMissingConfig = false;

/** 設定不足で Gemini が無効になっていることを、変数名だけ（値は出さない）一度だけログに出す */
function warnMissingGatewayConfigOnce(): void {
  if (warnedMissingConfig) return;
  warnedMissingConfig = true;
  const missing = ['CLOUDFLARE_ACCOUNT_ID', 'AI_GATEWAY_ID', 'CF_AIG_TOKEN'].filter((name) => !readEnv(name));
  console.warn('Gemini disabled: AI Gateway config missing or placeholder:', missing.join(', '));
}

/** Gemini を呼び出せる設定が揃っているか（AI Gateway のアカウントID・ゲートウェイID・トークン） */
export function isGeminiConfigured(): boolean {
  return getGatewayConfig() !== null;
}

/** AI Gateway 経由の Gemini generateContent エンドポイント */
export function geminiEndpoint(config: { accountId: string; gatewayId: string }, model: string): string {
  return `${AI_GATEWAY_BASE}/${encodeURIComponent(config.accountId)}/${encodeURIComponent(
    config.gatewayId
  )}/google-ai-studio/v1beta/models/${encodeURIComponent(model)}:generateContent`;
}

export interface GeminiContent {
  role: 'user' | 'model';
  parts: { text: string }[];
}

/** プロンプトに添える画像（base64） */
export interface GeminiImage {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  data: string;
}

export interface GeminiRequest {
  /** 何のための呼び出しか（利用量の記録に使う。chat_reply・page_read・ingredient_explain・ingredient_evaluate・ingredient_evaluate_label・ingredient_translate・label_read） */
  task: string;
  prompt: string;
  /** プロンプトの前に添える画像（成分表示の写真の読み取り等） */
  images?: GeminiImage[];
  systemInstruction?: string;
  history?: GeminiContent[];
  /**
   * URL context ツールを有効にし、プロンプト内の URL のページを読ませる。
   * Google 検索グラウンディングは使わない（Web 検索は Cloudflare Web Search で行う）
   */
  urlContext?: boolean;
  /** 指定すると JSON モード（responseMimeType: application/json）で responseSchema を適用 */
  responseSchema?: Record<string, unknown>;
  generationConfig?: Record<string, unknown>;
  /** 思考レベル。未指定なら getDefaultThinkingLevel() */
  thinkingLevel?: ThinkingLevel;
  timeoutMs?: number;
  /**
   * AI Gateway のキャッシュを使わない。今はすべての呼び出しでキャッシュを使わない（結果は KV に保存し、
   * ゲートウェイに残った失敗の応答を返し続けないため）。呼び出し側の意図を残すために受け付ける
   */
  skipCache?: boolean;
  /** 著作物の引用に似ているとして止められた（RECITATION）ことを、null ではなく recitation: true で返す */
  reportRecitation?: boolean;
  /**
   * 急がない仕事（成分の評価・翻訳）。1分あたりの上限の一部（SPEND_BACKGROUND_SHARE）だけを使い、
   * 残りをチャットの返事など利用者が待っている呼び出しのために空けておく
   */
  background?: boolean;
  /** background でも、上限で断られたことを画面に伝える（currentSpendLimit で読む） */
  notifyLimit?: boolean;
  /**
   * 安全フィルターの強さ（GEMINI_SAFETY_SETTINGS）。未指定は user_facing。
   * extraction はページ・写真・成分表示を書き写すだけの呼び出し（体のケア用品のページなどで止めすぎないように）
   */
  safety?: GeminiSafetyProfile;
}

export type GeminiSafetyProfile = 'user_facing' | 'extraction';

const SAFETY_CATEGORIES = [
  'HARM_CATEGORY_HARASSMENT',
  'HARM_CATEGORY_HATE_SPEECH',
  'HARM_CATEGORY_SEXUALLY_EXPLICIT',
  'HARM_CATEGORY_DANGEROUS_CONTENT',
] as const;

/**
 * 安全フィルターの設定（送らないと API の既定が使われ、モデルによっては止めない設定になる）。
 * - user_facing: 利用者に見せる文章（チャットの返事・成分の解説と評価）。嫌がらせ・差別・性的な内容は中程度から止める。
 *   危険な内容は「高」だけ（酸・ピーリング・ハイドロキノン・刺激成分のふつうの説明まで止めないように）
 * - extraction: ページ・写真の書き写し（コードが形を確かめる）。どれも「高」だけ
 * 止められた応答は blocked として返し、使用量に blocked と記録する
 */
export const GEMINI_SAFETY_SETTINGS: Record<GeminiSafetyProfile, { category: string; threshold: string }[]> = {
  user_facing: SAFETY_CATEGORIES.map((category) => ({
    category,
    threshold: category === 'HARM_CATEGORY_DANGEROUS_CONTENT' ? 'BLOCK_ONLY_HIGH' : 'BLOCK_MEDIUM_AND_ABOVE',
  })),
  extraction: SAFETY_CATEGORIES.map((category) => ({ category, threshold: 'BLOCK_ONLY_HIGH' })),
};

/** 安全フィルター・禁止された内容・個人情報などで止められた終わり方（同じ入力なら、また止められる） */
const BLOCKED_FINISH_REASONS = new Set([
  'SAFETY',
  'PROHIBITED_CONTENT',
  'SPII',
  'BLOCKLIST',
  'IMAGE_SAFETY',
  'IMAGE_PROHIBITED_CONTENT',
]);
/** 正常に終わった・出力の上限で切れた・著作物の引用で止められた（RECITATION は別に扱う）以外は、モデルの一時的な失敗として扱う */
const HANDLED_FINISH_REASONS = new Set(['STOP', 'MAX_TOKENS', 'RECITATION']);

export interface GeminiResult {
  text: string;
  /** 出力上限（MAX_TOKENS）で途中終了した応答か */
  truncated: boolean;
  /** URL context で読み込みに成功した URL（urlContext 指定時のみ） */
  retrievedUrls?: string[];
  /**
   * 著作物の引用に似ているとして Gemini が出力を止めた（finishReason: RECITATION）。text は空。
   * urlContext 指定時だけこの形で返す（ページを分けて読み直せるように）。それ以外は null
   */
  recitation?: boolean;
  /**
   * 安全フィルターなどで止められた（promptFeedback.blockReason、または SAFETY・PROHIBITED_CONTENT・SPII などの finishReason）。
   * text は空。入力は課金されていて、同じ入力ならまた止められる（呼び出し側は一時的な失敗と区別する）
   */
  blocked?: string;
  /** 止められたのはプロンプトそのもの（promptFeedback.blockReason）。ページを分けて読み直しても同じ */
  promptBlocked?: boolean;
}

interface UrlMetadata {
  retrievedUrl?: string;
  urlRetrievalStatus?: string;
  retrieved_url?: string;
  url_retrieval_status?: string;
}

/** URL context のメタデータから、読み込みに成功した URL を取り出す */
export function extractRetrievedUrls(data: unknown): string[] {
  const candidate = (data as { candidates?: Record<string, unknown>[] })?.candidates?.[0];
  const meta = (candidate?.urlContextMetadata ?? candidate?.url_context_metadata) as
    | { urlMetadata?: UrlMetadata[]; url_metadata?: UrlMetadata[] }
    | undefined;
  const entries = meta?.urlMetadata ?? meta?.url_metadata ?? [];
  return entries
    .filter((m) => (m.urlRetrievalStatus ?? m.url_retrieval_status) === 'URL_RETRIEVAL_STATUS_SUCCESS')
    .map((m) => m.retrievedUrl ?? m.retrieved_url)
    .filter((u): u is string => typeof u === 'string');
}

interface GeminiPart {
  text?: string;
  thought?: boolean;
}

/** 応答候補の全テキストパートを結合する（思考パートは除外） */
export function extractResponseText(data: unknown): string {
  const parts: GeminiPart[] =
    (data as { candidates?: { content?: { parts?: GeminiPart[] } }[] })?.candidates?.[0]?.content?.parts ?? [];
  return parts
    .filter((p) => typeof p.text === 'string' && !p.thought)
    .map((p) => p.text)
    .join('')
    .trim();
}

/** generateContent に送る本文（生成の設定・会話・安全フィルター・システム指示・URL context） */
function buildRequestBody(req: GeminiRequest, model: string): Record<string, unknown> {
  const generationConfig: Record<string, unknown> = { ...req.generationConfig };
  // thinkingLevel は Gemini 3 以降が対応（2.5 系以前は thinkingBudget を使い、thinkingLevel を拒否する）。
  // gemini-helium のように名前に番号の無いモデルもあるので、古い系列だけを除く
  if (!/^gemini-[12]\./.test(model)) {
    generationConfig.thinkingConfig = { thinkingLevel: req.thinkingLevel ?? getDefaultThinkingLevel() };
  }
  if (req.responseSchema) {
    generationConfig.responseMimeType = 'application/json';
    generationConfig.responseSchema = req.responseSchema;
  }

  const body: Record<string, unknown> = {
    contents: [
      ...(req.history ?? []),
      {
        role: 'user',
        parts: [
          ...(req.images ?? []).map((image) => ({ inlineData: { mimeType: image.mimeType, data: image.data } })),
          { text: req.prompt },
        ],
      },
    ],
    generationConfig,
    safetySettings: GEMINI_SAFETY_SETTINGS[req.safety ?? 'user_facing'],
  };
  if (req.systemInstruction) {
    body.systemInstruction = { parts: [{ text: req.systemInstruction }] };
  }
  if (req.urlContext) {
    body.tools = [{ urlContext: {} }];
  }
  return body;
}

/** AI Gateway に送るヘッダー */
function gatewayHeaders(gateway: GatewayConfig, req: GeminiRequest): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    // Gemini の APIキーは送らない（AI Gateway に保存されたキーが使われる）
    'cf-aig-authorization': `Bearer ${gateway.token}`,
    // 本番はプロンプト・応答本文をログに残さない（肌トラブルの相談内容を含むため）。
    // 写真は開発用の AI_GATEWAY_LOG_PAYLOAD=true でもログに残さず、ゲートウェイのキャッシュも使わない
    'cf-aig-collect-log-payload':
      !req.images?.length && process.env.AI_GATEWAY_LOG_PAYLOAD === 'true' ? 'true' : 'false',
    // ゲートウェイのキャッシュは使わない。結果は KV に保存しており、ゲートウェイに残った失敗の応答
    // （安全性で止められた・途中で切れた応答も HTTP 200）を、期限まで全員に返し続けないように
    'cf-aig-skip-cache': 'true',
    // ゲートウェイで再試行しない（再試行の分も課金されるが、上限には1回分しか確保していない）
    'cf-aig-max-attempts': '1',
  };
}

/**
 * 届いた応答（JSON）を読んで返す結果を決める。止められた・そのほかの終わり方・思考で上限を使い切った・
 * 空・途中で切れた応答を見分ける。使用量の記録の outcome は markOutcome で知らせる
 * （呼び出し側は ok のときだけ書き換える。キャッシュから返った応答は cache_hit のまま）。
 * outcome は結果を組み立てる前に知らせる（組み立ての途中で例外になっても、記録される outcome は同じ）
 */
function readGeminiResponse(
  data: unknown,
  req: GeminiRequest,
  markOutcome: (outcome: UsageOutcome) => void
): GeminiResult | null {
  const text = extractResponseText(data);
  const candidate = (data as { candidates?: { finishReason?: string; safetyRatings?: { category?: string; blocked?: boolean }[] }[] })
    ?.candidates?.[0];
  const finishReason = candidate?.finishReason;
  const blockReason = (data as { promptFeedback?: { blockReason?: string } })?.promptFeedback?.blockReason;
  // 安全フィルターなどで止められた（途中までの文章があっても使わない）。RECITATION は下で別に扱う
  const blocked = blockReason ?? (finishReason && BLOCKED_FINISH_REASONS.has(finishReason) ? finishReason : undefined);
  if (blocked) {
    markOutcome('blocked');
    // 理由と分類名だけを記録する（本文は記録しない）
    const categories = (candidate?.safetyRatings ?? []).filter((r) => r.blocked).map((r) => r.category);
    console.warn(`Gemini output blocked (${blocked}${categories.length ? ` ${categories.join(',')}` : ''}) for task ${req.task}`);
    return {
      text: '',
      truncated: false,
      blocked,
      ...(blockReason && { promptBlocked: true }),
      ...(req.urlContext && { retrievedUrls: extractRetrievedUrls(data) }),
    };
  }
  // そのほかの終わり方（OTHER・MALFORMED_RESPONSE・ツールの呼び出しの失敗など）は、モデルの一時的な失敗。途中の文章は使わない
  if (finishReason && !HANDLED_FINISH_REASONS.has(finishReason)) {
    markOutcome('error');
    console.warn(`Gemini stopped unexpectedly (${finishReason}) for task ${req.task}`);
    return null;
  }
  // 思考で出力の上限を使い切り、文章が無い
  if (!text && finishReason === 'MAX_TOKENS') {
    markOutcome('truncated');
    console.warn(`Gemini output truncated (MAX_TOKENS) for task ${req.task}`);
    return { text: '', truncated: true, ...(req.urlContext && { retrievedUrls: extractRetrievedUrls(data) }) };
  }
  if (!text) {
    if (finishReason !== 'RECITATION') return null;
    // 入力は課金済み（キャッシュから返ったものを除く）。理由を使用量の記録に残す
    markOutcome('recitation');
    console.warn(`Gemini output blocked (RECITATION) for task ${req.task}`);
    if (req.urlContext) return { text: '', truncated: false, retrievedUrls: extractRetrievedUrls(data), recitation: true };
    return req.reportRecitation ? { text: '', truncated: false, recitation: true } : null;
  }

  const truncated = finishReason === 'MAX_TOKENS';
  if (truncated) {
    markOutcome('truncated');
    console.warn(`Gemini output truncated (MAX_TOKENS) for task ${req.task}`);
  }
  return req.urlContext ? { text, truncated, retrievedUrls: extractRetrievedUrls(data) } : { text, truncated };
}

/**
 * Gemini を呼び出して応答テキストを返す。キー未設定・エラー・空応答時は null
 */
export async function callGemini(req: GeminiRequest): Promise<GeminiResult | null> {
  const gateway = getGatewayConfig();
  if (!gateway) {
    warnMissingGatewayConfigOnce();
    return null;
  }

  const model = getGeminiModel();
  const body = buildRequestBody(req, model);

  // 有料の呼び出しの上限（全体で数える）。見積もり金額を確保し、予算を超えるなら呼ばない
  const price = geminiPrice(model, Date.now());
  const ticket = await reserveSpend('gemini', estimateGeminiCostMicros(req, price), {
    background: req.background,
    notify: !req.background || req.notifyLimit,
  });
  if (!ticket) {
    console.warn('Gemini call skipped: spend cap reached');
    await recordUsage({ kind: 'gemini', task: req.task, model, outcome: 'capped' });
    return null;
  }

  const started = Date.now();
  let data: unknown;
  // readGeminiResponse に渡す関数の中でも書き換えるので、'error' に絞り込ませない
  let outcome = 'error' as UsageOutcome;
  // 実際の金額。undefined は分からない（通信エラー・タイムアウトは課金されたかもしれないので、見積もりを残す）
  let actualMicros: number | undefined;
  // 応答が届いたか（届く前の接続の失敗は課金されていない）
  let responded = false;
  try {
    const response = await fetch(geminiEndpoint(gateway, model), {
      method: 'POST',
      headers: gatewayHeaders(gateway, req),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(req.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
    responded = true;

    if (!response.ok) {
      // 4xx（レート制限を含む）は課金されない。5xx・ゲートウェイのタイムアウトは生成の後に起きうるので見積もりを残す
      if (response.status < 500) actualMicros = 0;
      // ゲートウェイ・Google の上限で断られた：アプリの上限と同じに、画面に伝える（急がない仕事は伝えない）
      if (isUpstreamLimit(response.status)) markRefused(req.background && !req.notifyLimit ? undefined : 'unavailable', 'gemini');
      console.error(await describeGatewayError(response));
      return null;
    }

    data = await response.json();
    // AI Gateway のキャッシュから返った応答の usageMetadata は、元の呼び出しの値（今回は課金されない）
    outcome = response.headers.get('cf-aig-cache-status')?.toUpperCase() === 'HIT' ? 'cache_hit' : 'ok';
    actualMicros = outcome === 'cache_hit' ? 0 : geminiCostMicros(data, price);
    // 止められた・切れた応答などの outcome は、キャッシュから返った応答（cache_hit）では書き換えない
    return readGeminiResponse(data, req, (read) => {
      if (outcome === 'ok') outcome = read;
    });
  } catch (err) {
    // 応答が届く前の接続の失敗（fetch の TypeError）は課金されていない。タイムアウト・本文を読む途中の失敗は課金されたかもしれないので見積もりを残す
    if (err instanceof TypeError && !responded) actualMicros = 0;
    console.error('Gemini API request failed:', err);
    return null;
  } finally {
    // 失敗した呼び出しも件数に数える（トークン数は応答があったときだけ）
    await recordUsage({
      kind: 'gemini',
      task: req.task,
      model,
      outcome,
      ...((outcome === 'ok' || outcome === 'recitation' || outcome === 'blocked' || outcome === 'truncated') &&
        geminiTokenCounts(data)),
      urlContext: req.urlContext,
      ms: Date.now() - started,
    });
    if (actualMicros !== undefined) await settleSpend(ticket, actualMicros);
  }
}

// ---------- Decisions API ----------

/** Decisions API のモデル（はい・いいえ等の判定を確率で返す。文章は生成しない） */
export const GEMINI_DECISION_MODEL = 'gemini-decision-2';
/** 判定は検索の途中で待つので、短く切る */
const DECISIONS_TIMEOUT_MS = 5_000;

export interface GeminiDecisionsRequest {
  /** 使用量の記録に使う呼び出しの目的 */
  task: string;
  /** すべての質問に共通の入力（空にできない） */
  input: string;
  /** 質問の id（英数字・_・-、64文字まで）→ はい・いいえの質問文。モデルは id を見ないので、質問は文に書き切る */
  yesNoQuestions: Record<string, string>;
}

/**
 * Gemini の Decisions API に、はい・いいえの質問をまとめて1回で聞く。戻り値は id →「はい」の確率（0〜1。Decision 1 は 0.01〜0.99 だった）。
 * 設定が無い・上限・エラー・安全フィルターで止められたときは null（呼び出し側は、判定できなかったものとして扱う）
 * - 質問の本文はゲートウェイのログに残さない（検索で見つけたページの文字列が入るため。開発用の設定でも残さない）
 */
export async function callGeminiDecisions(req: GeminiDecisionsRequest): Promise<Map<string, number> | null> {
  const ids = Object.keys(req.yesNoQuestions);
  if (ids.length === 0) return new Map();
  const gateway = getGatewayConfig();
  if (!gateway) {
    warnMissingGatewayConfigOnce();
    return null;
  }

  const model = GEMINI_DECISION_MODEL;
  const body = JSON.stringify({
    model,
    input: req.input,
    questions: Object.fromEntries(ids.map((id) => [id, { type: 'noul', instructions: req.yesNoQuestions[id] }])),
  });
  const price = geminiPrice(model, Date.now());
  // 見積もり：本文の文字数をトークン数とみなす（入力だけ課金）
  const ticket = await reserveSpend('gemini', tokenCostMicros(body.length, price.input));
  if (!ticket) {
    console.warn('Gemini Decisions call skipped: spend cap reached');
    await recordUsage({ kind: 'gemini', task: req.task, model, outcome: 'capped' });
    return null;
  }

  const started = Date.now();
  let outcome: UsageOutcome = 'error';
  let promptTokens: number | undefined;
  // 実際の金額。undefined は分からない（見積もりを残す）。考え方は callGemini と同じ
  let actualMicros: number | undefined;
  let responded = false;
  try {
    const response = await fetch(
      `${AI_GATEWAY_BASE}/${encodeURIComponent(gateway.accountId)}/${encodeURIComponent(gateway.gatewayId)}/google-ai-studio/v1beta/decisions`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'cf-aig-authorization': `Bearer ${gateway.token}`,
          'cf-aig-collect-log-payload': 'false',
          'cf-aig-skip-cache': 'true',
          // ゲートウェイに再試行させない（確保した見積もりは1回分）
          'cf-aig-max-attempts': '1',
        },
        body,
        signal: AbortSignal.timeout(DECISIONS_TIMEOUT_MS),
      }
    );
    responded = true;
    if (!response.ok) {
      if (response.status < 500) actualMicros = 0;
      // 上限で断られた失敗は、失敗として覚えない（判定は手元の規則に戻るので、画面には伝えない）
      if (isUpstreamLimit(response.status)) markRefused();
      console.error(await describeGatewayError(response));
      return null;
    }
    const data = (await response.json()) as {
      answers?: Record<string, { type?: unknown; noul?: unknown } | undefined>;
      usage?: { total_input_tokens?: unknown };
    };
    const tokens = data.usage?.total_input_tokens;
    if (typeof tokens === 'number' && Number.isFinite(tokens)) {
      promptTokens = tokens;
      actualMicros = tokenCostMicros(tokens, price.input);
    }
    if (!data.answers || typeof data.answers !== 'object') return null;
    outcome = 'ok';
    const answers = new Map<string, number>();
    for (const id of ids) {
      const value = data.answers[id]?.noul;
      if (typeof value === 'number' && value >= 0 && value <= 1) answers.set(id, value);
    }
    return answers;
  } catch (err) {
    if (err instanceof TypeError && !responded) actualMicros = 0;
    console.error('Gemini Decisions request failed:', err instanceof Error ? err.message : err);
    return null;
  } finally {
    await recordUsage({ kind: 'gemini', task: req.task, model, outcome, promptTokens, ms: Date.now() - started });
    if (actualMicros !== undefined) await settleSpend(ticket, actualMicros);
  }
}

/** 見積もりの前提（実際の金額は呼び出しの後に usageMetadata で直す） */
const IMAGE_TOKENS = 2_000;
/**
 * URL context で読む1ページあたり（ページの文章は入力として課金される）。実際の金額は呼び出しの後に直すが、
 * 同時に読んでいる間は見積もりで数えるので、大きなお店のページでも上限を超えにくいよう高めにする
 */
const URL_PAGE_TOKENS = 50_000;
/** maxOutputTokens が無い呼び出し（今は無い）の出力の見積もり */
const DEFAULT_OUTPUT_TOKENS = 8_192;

/**
 * 呼び出しの前の見積もり金額（マイクロドル）。高めに見積もる：
 * - 文字数をトークン数とみなす（日本語は1文字1トークン以下、英語はもっと少ない）
 * - 出力は maxOutputTokens いっぱい（思考トークンも maxOutputTokens に含まれる）
 * - URL context はプロンプト内の URL 1件につき URL_PAGE_TOKENS
 */
export function estimateGeminiCostMicros(req: GeminiRequest, price: { input: number; output: number }): number {
  const textChars =
    req.prompt.length +
    (req.systemInstruction?.length ?? 0) +
    (req.history ?? []).reduce((n, c) => n + c.parts.reduce((m, p) => m + p.text.length, 0), 0) +
    (req.responseSchema ? JSON.stringify(req.responseSchema).length : 0);
  const pages = req.urlContext ? Math.max(1, req.prompt.match(/https?:\/\/\S+/g)?.length ?? 0) : 0;
  const inputTokens = textChars + (req.images?.length ?? 0) * IMAGE_TOKENS + pages * URL_PAGE_TOKENS;
  const maxOutput = Number(req.generationConfig?.maxOutputTokens);
  const outputTokens = Number.isFinite(maxOutput) && maxOutput > 0 ? maxOutput : DEFAULT_OUTPUT_TOKENS;
  return tokenCostMicros(inputTokens, price.input) + tokenCostMicros(outputTokens, price.output);
}

/** 応答の usageMetadata からの実際の金額（マイクロドル）。usageMetadata が無ければ undefined（見積もりを残す） */
export function geminiCostMicros(
  data: unknown,
  price: { input: number; cachedInput: number; output: number }
): number | undefined {
  if (!(data as { usageMetadata?: unknown })?.usageMetadata) return undefined;
  const t = geminiTokenCounts(data);
  const prompt = t.promptTokens ?? 0;
  const cached = Math.min(prompt, t.cachedTokens ?? 0);
  return (
    tokenCostMicros(prompt - cached, price.input) +
    tokenCostMicros(cached, price.cachedInput) +
    tokenCostMicros((t.outputTokens ?? 0) + (t.thoughtTokens ?? 0), price.output)
  );
}

/**
 * エラー応答のログ文言。原因の切り分けができるよう種類と Google のエラーコードは常に出し、
 * 本文（プロンプトの一部を含み得る）は開発用ゲートウェイ（AI_GATEWAY_LOG_PAYLOAD=true）のときだけ出す
 */
async function describeGatewayError(response: Response): Promise<string> {
  const body = await response.text().catch(() => '');
  const kind =
    response.status === 401
      ? 'AI Gateway auth failed (check CF_AIG_TOKEN)'
      : response.status === 429
      ? 'AI Gateway or Gemini rate limited'
      : 'Gemini API error';

  let errorCode = '';
  try {
    const parsed = JSON.parse(body) as { error?: { status?: unknown } };
    if (typeof parsed?.error?.status === 'string') errorCode = parsed.error.status;
  } catch {
    // Gemini 以外（ゲートウェイ等）のエラー本文
  }

  const detail = process.env.AI_GATEWAY_LOG_PAYLOAD === 'true' ? ` ${body.slice(0, 500)}` : '';
  return `${kind}: ${response.status}${errorCode ? ` ${errorCode}` : ''}${detail}`;
}

/**
 * モデル出力からJSONを取り出す（そのまま → コードブロック内 → 最初と最後の括弧の範囲 の順に試す）
 * 構造化出力を使えない URL context 呼び出し向け
 */
export function parseJsonLoose<T>(text: string): T | null {
  const candidates: string[] = [text.trim()];

  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) candidates.push(fenced[1].trim());

  for (const [open, close] of [
    ['[', ']'],
    ['{', '}'],
  ]) {
    const start = text.indexOf(open);
    const end = text.lastIndexOf(close);
    if (start >= 0 && end > start) candidates.push(text.slice(start, end + 1));
  }

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate) as T;
    } catch {
      // 次の候補を試す
    }
  }
  return null;
}
