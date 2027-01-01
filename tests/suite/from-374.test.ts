/** バーコード読取：止める手段のない点滅を出さず、カメラが使えないときは枠を出さない */
import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import './helpers';

test('374. BarcodeScannerModal: the viewfinder guide is static and is hidden when the camera fails (WCAG 2.2 SC 2.2.2)', () => {
  const scanner = readFileSync('src/components/scanner/BarcodeScannerModal.tsx', 'utf8');

  // 点滅する線は5秒を超えて続き、止められない（F112）。止まった線は目印として残す
  assert.ok(!scanner.includes('animate-pulse'), 'the scan line must not blink');
  assert.match(scanner, /<div className="[^"]*h-\[2px\] bg-red-400\/80" \/>/);

  // 枠・線・案内文は、まとめて !cameraFailed のときだけ出す
  const overlay = scanner.match(/\n( *)\{!cameraFailed && \(\n([\s\S]*?)\n\1\)\}/);
  assert.ok(overlay, 'the viewfinder must be gated on !cameraFailed');
  for (const part of ['border-emerald-400', 'bg-red-400/80', 'バーコードを枠に合わせてください']) {
    assert.ok(overlay[2].includes(part), `${part} must be inside the !cameraFailed block`);
    assert.strictEqual(scanner.split(part).length, overlay[2].split(part).length, `${part} must not appear outside it`);
  }

  // 読み取り部品の置き場所は、再起動と画像の読み取りに使うのでいつも置いておく
  assert.ok(scanner.includes('<div id={readerElementId} className="w-full h-full" />'));
  assert.ok(!overlay[2].includes('readerElementId'));
});

test('375. useBarcodeScanner: a photo upload restarts a working camera even when an unrelated error is showing', () => {
  const hook = readFileSync('src/components/scanner/useBarcodeScanner.ts', 'utf8');
  // errorMsg は番号の誤りでも出るので、カメラが失敗したかどうかの判定に使わない（使うと止まった映像に枠だけが残る）
  const condition = hook.match(/const cameraWasRunning = ([^;]+);/);
  assert.ok(condition);
  assert.ok(condition[1].includes('!cameraFailed'));
  assert.ok(!condition[1].includes('errorMsg'));
});
