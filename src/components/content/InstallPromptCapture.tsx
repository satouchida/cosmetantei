'use client';

import '@/lib/client/install-prompt';

/**
 * 何も出さない。成分図鑑などから開いた人にも、トップ画面でホーム画面への追加を案内できるように、ブラウザの知らせ
 * （beforeinstallprompt）をとっておく。知らせはページを開いた直後に1回だけで、リンクでトップ画面へ移ったときには届かない
 */
export const InstallPromptCapture = (): null => null;
