import './helpers';
import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import type { RenderedPages } from '../render-pages';
import { execFileSync } from 'node:child_process';

const read = (file: string) => readFileSync(file, 'utf8');
/** ページを別のプロセスで実際に描く（tests/render-pages.tsx） */
let rendered: RenderedPages | undefined;
const pages = () =>
  (rendered ??= JSON.parse(
    execFileSync(process.execPath, ['--import', 'tsx', 'tests/render-pages.tsx'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  ) as RenderedPages);
/** HTML の中での書き方（React と同じ文字の置き換え） */
const escaped = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
/** 描いた HTML の、見える文（script の中は除く） */
const visibleText = (html: string) => html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, '\n');
const jsonLdOf = (html: string): Record<string, unknown>[] =>
  [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));

test('378. Ingredient pages: every curated ingredient has a complete static page with no affiliate link or banned claim', async () => {
  const { KNOWN_INGREDIENTS } = await import('../../src/lib/data/ingredients-db');
  const { hasProhibitedClaim } = await import('../../src/lib/wording');
  const { AFFILIATE_DISCLOSURE, formatLegalDate, SITE_URL } = await import('../../src/lib/site');
  const { html: pageHtml, metadata, dynamicParams } = pages();
  
  // すべての成分を、ビルドのときに作る。ほかの id は 404。時間で作り直さない
  assert.strictEqual(dynamicParams, false);
  const ids = Object.keys(metadata);
  assert.deepStrictEqual([...ids].sort(), KNOWN_INGREDIENTS.map((i) => i.id).sort());
  for (const id of ['phenoxyethanol', 'niacinamide', 'butylene_glycol', 'ethanol']) assert.ok(ids.includes(id), id);
  for (const file of ['src/app/ingredients/page.tsx', 'src/app/ingredients/[id]/page.tsx', 'src/app/about/page.tsx']) {
    assert.doesNotMatch(read(file), /export const (?:revalidate|dynamic)\b|searchParams|headers\(\)|cookies\(\)/, file);
  }

  const indexHtml = pageHtml['/ingredients'];
  for (const ingredient of KNOWN_INGREDIENTS) {
    const html = pageHtml[`/ingredients/${ingredient.id}`];
    const text = visibleText(html);
    const has = (value: string) => assert.ok(html.includes(escaped(value)), `${ingredient.id}: ${value}`);
    [ingredient.nameJa, ingredient.nameEn, ingredient.reasonJa, ingredient.sensitiveSkinAdviceJa].forEach(has);
    for (const alias of ingredient.aliases) assert.ok(html.toLowerCase().includes(escaped(alias).toLowerCase()), `${ingredient.id}: ${alias}`);
    assert.ok(ingredient.sources?.length, ingredient.id);
    ingredient.sources.forEach((s) => has(s.title));
    assert.ok(ingredient.reviewedAt && html.includes(formatLegalDate(ingredient.reviewedAt)), ingredient.id);
    assert.ok(text.includes('医療上の診断ではありません') && text.includes('皮膚科専門医'), ingredient.id);
    assert.ok(!/rel="[^"]*sponsored|amazon\.|rakuten|valuecommerce|linksynergy/i.test(html) && !html.includes(AFFILIATE_DISCLOSURE), ingredient.id);
    assert.ok(!hasProhibitedClaim(text), ingredient.id);
    assert.ok(indexHtml.includes(`href="/ingredients/${ingredient.id}"`), ingredient.id);

    const meta = metadata[ingredient.id];
    assert.strictEqual(meta.canonical, `/ingredients/${ingredient.id}`);
    assert.strictEqual(meta.ogUrl, `/ingredients/${ingredient.id}`);
    assert.ok(meta.description && !hasProhibitedClaim(`${meta.title}\n${meta.description}`), ingredient.id);

    const [breadcrumb, term] = jsonLdOf(html);
    assert.strictEqual(breadcrumb['@type'], 'BreadcrumbList');
    assert.deepStrictEqual(
      (breadcrumb.itemListElement as { item: string }[]).map((i) => i.item),
      [`${SITE_URL}/`, `${SITE_URL}/ingredients`, `${SITE_URL}/ingredients/${ingredient.id}`]
    );
    assert.strictEqual(term['@type'], 'DefinedTerm');
    assert.strictEqual(term.name, ingredient.nameJa);
    assert.strictEqual(term.url, `${SITE_URL}/ingredients/${ingredient.id}`);
  }
  assert.ok(!hasProhibitedClaim(visibleText(indexHtml)));
  const [, termSet] = jsonLdOf(indexHtml);
  assert.strictEqual((termSet.hasDefinedTerm as unknown[]).length, KNOWN_INGREDIENTS.length);
});

test('379. Sitemap, /about and llms.txt: every public page listed, real dates, compliant wording', async () => {
  const { KNOWN_INGREDIENTS } = await import('../../src/lib/data/ingredients-db');
  const { hasProhibitedClaim } = await import('../../src/lib/wording');
  const { AFFILIATE_DISCLOSURE, SITE_URL } = await import('../../src/lib/site');
  const entries = (await import('../../src/app/sitemap')).default();
  const urls = entries.map((e) => e.url);
  assert.deepStrictEqual(
    [...urls].sort(),
    ['/', '/about', '/terms', '/privacy', '/ingredients', ...KNOWN_INGREDIENTS.map((i) => `/ingredients/${i.id}`)].map((p) => SITE_URL + p).sort()
  );
  for (const i of KNOWN_INGREDIENTS) {
    assert.strictEqual(entries.find((e) => e.url === `${SITE_URL}/ingredients/${i.id}`)?.lastModified, i.reviewedAt);
  }
  for (const e of entries) if (e.lastModified) assert.match(String(e.lastModified), /^\d{4}-\d{2}-\d{2}$/);

  const about = pages().html['/about'];
  const aboutText = visibleText(about);
  for (const word of ['1223/2009', 'SCCS', '厚生労働省', 'JCIA', 'CIR', 'ACDS', '医療上の診断ではありません', '運営者', '更新の方針']) assert.ok(aboutText.includes(word), word);
  assert.ok(!hasProhibitedClaim(aboutText));
  assert.ok(!about.includes('sponsored') && !about.includes(AFFILIATE_DISCLOSURE));

  const llms = read('public/llms.txt');
  assert.ok(!hasProhibitedClaim(llms) && llms.includes('医療上の診断ではなく'));
  assert.ok(llms.includes(`${KNOWN_INGREDIENTS.length}成分の一覧`));
  const linked = [...llms.matchAll(/\]\((https:[^)]+)\)/g)].map((m) => m[1]);
  for (const url of linked) assert.ok(urls.includes(url), url);
  for (const path of ['/', '/about', '/ingredients', '/terms', '/privacy', '/ingredients/phenoxyethanol']) assert.ok(linked.includes(SITE_URL + path), path);
});

test('380. Home page: crawlable overview and FAQ, and the FAQ structured data says exactly what the page shows', async () => {
  const { hasProhibitedClaim } = await import('../../src/lib/wording');
  const { HOME_FAQ } = await import('../../src/lib/home-faq');
  const { serializeJsonLd } = await import('../../src/lib/structured-data');
  const html = pages().html['/'];
  const text = visibleText(html);
  const [app, faq] = jsonLdOf(html);
  assert.strictEqual(app['@type'], 'WebApplication');
  assert.ok(!hasProhibitedClaim(String(app.description)));
  assert.strictEqual(faq['@type'], 'FAQPage');
  assert.deepStrictEqual(
    (faq.mainEntity as { name: string; acceptedAnswer: { text: string } }[]).map((q) => ({ question: q.name, answer: q.acceptedAnswer.text })),
    HOME_FAQ.map((q) => ({ ...q }))
  );
  for (const { question, answer } of HOME_FAQ) assert.ok(text.includes(question) && text.includes(answer) && !hasProhibitedClaim(question + answer), question);
  // 保存していないリストが消えないよう、新しいタブで開く
  for (const path of ['/ingredients', '/about']) assert.match(html, new RegExp(`<a href="${path}" target="_blank" rel="noopener"`));
  assert.ok(!hasProhibitedClaim(text.slice(text.indexOf('全成分を比べて、原因の候補'))));
  assert.strictEqual(serializeJsonLd({ a: '</script>' }), '{"a":"\\u003c/script>"}');
});

test('381. Install banner: only after a comparison or an added product, never in standalone, nothing stored before consent', async () => {
  const stored = new Map<string, string>();
  const names = ['window', 'navigator', 'localStorage'] as const;
  const before = names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const target = new EventTarget();
  let standalone = false;
  const storage = {
    getItem: (k: string) => stored.get(k) ?? null,
    setItem: (k: string, v: string) => void stored.set(k, v),
    removeItem: (k: string) => void stored.delete(k),
  };
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
  const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15';
  const nav = { userAgent: 'Mozilla/5.0 (Linux; Android 15) Chrome/140.0.0.0 Mobile Safari/537.36', maxTouchPoints: 5 };
  const win = { localStorage: storage, matchMedia: () => ({ matches: standalone }), addEventListener: () => {}, removeEventListener: () => {} };
  Object.defineProperty(globalThis, 'window', { value: win, configurable: true });
  Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true });
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });

  const install = await import('../../src/lib/client/install-prompt');
  const { giveConsent, resetConsentForTests } = await import('../../src/lib/consent');
  try {
    resetConsentForTests();
    install.resetInstallPromptForTests();
    install.captureInstallPrompt(target);
    const fire = (outcome: 'accepted' | 'dismissed') => {
      let prompts = 0;
      const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
        prompt: async () => void prompts++,
        userChoice: Promise.resolve({ outcome }),
      });
      target.dispatchEvent(event);
      return { event, prompts: () => prompts };
    };

    // Chromium：知らせが来てから出せる。ブラウザが自分で出す案内は止める
    assert.strictEqual(install.installMethod(), null);
    const first = fire('accepted');
    assert.ok(first.event.defaultPrevented);
    assert.strictEqual(install.installMethod(), 'prompt');
    standalone = true;
    assert.strictEqual(install.installMethod(), null, 'Hidden when opened from the home screen');
    standalone = false;
    await Promise.all([install.promptInstall(), install.promptInstall()]);
    assert.strictEqual(first.prompts(), 1, 'A double tap asks once');
    assert.strictEqual(install.installMethod(), null, 'An event can be used once');
    assert.strictEqual(install.isInstallBannerOff(), false);

    // ブラウザの確認画面で断った：もう出さない。同意の前は保存せず、同意したときに保存する
    fire('dismissed');
    await install.promptInstall();
    assert.strictEqual(install.isInstallBannerOff(), true);
    assert.strictEqual(stored.size, 0, 'Nothing is written before consent');
    giveConsent();
    assert.strictEqual(stored.get(install.INSTALL_BANNER_STORAGE_KEY), 'off');

    fire('accepted');
    target.dispatchEvent(new Event('appinstalled'));
    assert.strictEqual(install.installMethod(), null);

    // iPhone・iPad の Safari だけ（iOS の Chrome・アプリ内ブラウザ・Mac は除く）
    assert.ok(install.isIosSafari(IPHONE, 5) && install.isIosSafari(MAC, 5));
    assert.ok(!install.isIosSafari(MAC, 0));
    assert.ok(!install.isIosSafari(IPHONE.replace('Version/18.5', 'CriOS/140.0'), 5));
    assert.ok(!install.isIosSafari(`${IPHONE} Instagram 380.0`, 5));
    nav.userAgent = IPHONE;
    assert.strictEqual(install.installMethod(), 'ios-safari');
  } finally {
    install.resetInstallPromptForTests();
    resetConsentForTests();
    for (const [name, descriptor] of before) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete (globalThis as Record<string, unknown>)[name];
    }
  }

  // 出すきっかけ：サンプルではない比較の結果か、利用者のコスメの登録（保存済みのリスト・サンプルでは出さない）
  assert.strictEqual(pages().html['banner-before'], '');
  assert.match(pages().html['banner-ios'], /「ホーム画面に追加」を選ぶ/);
  const chat = read('src/components/chat/ChatContainer.tsx');
  assert.match(chat, /const hasCompared = hasComparedOwnProducts\(messages\);/);
  const { SAMPLE_BAD } = await import('../../src/lib/sample-routine');
  const result = (badProducts: unknown[]) => ({ differentialAnalysis: { badProducts } as never });
  const own = { ...SAMPLE_BAD[0], id: 'obf_own' };
  assert.strictEqual(install.hasComparedOwnProducts([{}]), false);
  assert.strictEqual(install.hasComparedOwnProducts([{ ...result([own]), sample: true }]), false);
  assert.strictEqual(install.hasComparedOwnProducts([result([...SAMPLE_BAD])]), false, 'Samples compared from the list button');
  assert.strictEqual(install.hasComparedOwnProducts([result([own])]), true);
  assert.match(chat, /if \(result === 'added' && !isSampleProduct\(product\)\) setHasAddedProduct\(true\);/);
  assert.match(
    chat,
    /<InstallBanner[\s\S]*?reached=\{hasCompared \|\| hasAddedProduct\}[\s\S]*?snapshot=\{handoffSnapshot\}[\s\S]*?onOpenExport=\{handleExportImage\}/
  );

  // iPhone の Safari：保存済みのコスメが無いとき・empty は移す操作を出さず、link / non_catalog_only / image で適切な操作を出す
  assert.doesNotMatch(pages().html['banner-ios'], /控えの|画像で保存・共有/);
  assert.doesNotMatch(pages().html['banner-ios-empty'], /控えの|画像で保存・共有/);
  const iosLink = pages().html['banner-ios-link'];
  // 主な操作は画像（リンクはホーム画面から開いた画面に貼り付けられない）。リンクは控えで、送らないよう注意を書く
  assert.match(iosLink, /「読み込み用のデータ」を入れた画像を保存[\s\S]*「保存した画像から読み込む」で読み込んでください[\s\S]*画像で保存・共有[\s\S]*控えの<wbr\/>リンクをコピー/);
  const [imageButton, linkButton] = iosLink.match(/<button[^>]*>(?:(?!<\/button>)[\s\S])*(?:画像で保存・共有|リンクをコピー)/g)!;
  assert.match(imageButton, /bg-primary/);
  assert.doesNotMatch(linkButton, /bg-primary/);
  assert.match(iosLink, /控えのリンクは、Safari で開いたときだけ使えます/);
  // 小さい画面で会話を隠さないよう、移す方法は開くまで隠す
  assert.match(iosLink, /aria-expanded="false"[^>]*>リストを移す方法<\/button><div id="[^"]+" hidden=""/);
  // 注意は、実際に入る名前に合わせる
  assert.match(iosLink, /登録したコスメの名前が入るので、ほかの人には送らないでください/);
  assert.match(pages().html['banner-ios-link-bad'], /肌荒れしたコスメの名前も入るので、ほかの人には送らないでください/);
  assert.match(iosLink, /role="status"/);
  assert.match(iosLink, /（1点）は移せません/);
  const iosNonCatalog = pages().html['banner-ios-non-catalog'];
  assert.doesNotMatch(iosNonCatalog, /控えの/);
  assert.match(iosNonCatalog, /リンクで移せるコスメがありません/);
  assert.match(iosNonCatalog, /画像で保存・共有/);
  assert.match(iosNonCatalog, /（2点）は移せません/);
  const iosImage = pages().html['banner-ios-image'];
  assert.doesNotMatch(iosImage, /控えの/);
  assert.match(iosImage, /リストが多く、リンクに入りきりません/);
  assert.match(iosImage, /「読み込み用のデータ」を入れた画像を保存[\s\S]*ほかの人には送らないでください/);
  assert.match(iosImage, /画像で保存・共有/);
  assert.match(iosImage, /（1点）は移せません/);

  // useEffect で先に routineHandoff を作り、コピー失敗時は ManualCopyField を出し、snapshot が変わったら古いコピー状態を消す
  const installBanner = read('src/components/chat/InstallBanner.tsx');
  assert.match(installBanner, /useEffect\(\(\) => \{[\s\S]*?routineHandoff\(snapshot\)/);
  assert.match(installBanner, /copyText\(url\)/);
  assert.match(installBanner, /copied && copied\.snapshot === snapshot && copied\.url === handoff\.url/);
  assert.match(installBanner, /linkCopy\?\.ok === false && <ManualCopyField value=\{handoff\.url\}/);

  // 端末に保存する設定は、プライバシーポリシーに書く
  assert.ok(read('src/app/privacy/page.tsx').includes(install.INSTALL_BANNER_STORAGE_KEY));
});
