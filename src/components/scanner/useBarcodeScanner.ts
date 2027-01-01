import React, { useEffect, useRef, useState } from 'react';
import type { Html5Qrcode } from 'html5-qrcode';

/** 読み取りの部品を読み込めなかった（通信の切断・公開し直しの前の画面など）。カメラや画像のせいではない */
class ScannerLoadError extends Error {}

/**
 * html5-qrcode（読み取りの部品。ZXing を含み大きい）は、カメラを起動するときか画像を読むときに初めて読み込む。
 * 最初の画面の読み込みに入れない（スキャナーを開かない人が多い）
 */
const loadScannerLibrary = () =>
  import('html5-qrcode').catch((cause: unknown) => {
    throw new ScannerLoadError('html5-qrcode could not be loaded', { cause });
  });

const LOAD_FAILED_MESSAGE = '読み取りの部品を読み込めませんでした。通信を確認して、もう一度お試しください。';

/**
 * カメラを止めて、枠を空にする（Safari で、閉じた後もカメラ使用中の表示が残った）。
 * - start() は映像が流れ始める前に終わり、isScanning は流れ始めてから（video の playing で）true になる。
 *   isScanning を見ずに、いつも stop() を試す（動いていなければ stop() が投げるだけ）
 * - その間の stop() は、トラックを止めた後の片付けで投げることがある。html5-qrcode が止め損ねても
 *   カメラを使い続けないよう、映像のトラックを直接止める（video の srcObject は外さない。外すと
 *   html5-qrcode の再生待ちと onabort が例外を出す）
 * - 枠は、起動したときに持っておいた要素を空にする。clear() は id で探すので、閉じて開き直した
 *   新しいダイアログの枠（同じ id）を空にしてしまう
 */
async function releaseCamera(scanner: Html5Qrcode, reader: HTMLElement | null) {
  const video = reader?.querySelector('video') ?? null;
  const stream = video?.srcObject instanceof MediaStream ? video.srcObject : null;
  // stop() はトラックをストリームから外してから止めるので、先に手元に取っておく
  const tracks = stream?.getTracks() ?? [];
  try {
    await scanner.stop();
  } catch {
    // 動いていない・片付けの途中で失敗した（トラックは下で必ず止める）
  }
  for (const track of tracks) track.stop();
  if (reader) {
    reader.replaceChildren();
  } else {
    // カメラを使わない画像の読み取り用：止める映像はない
    try {
      scanner.clear();
    } catch {
      // 空にできなくても次の起動で作り直す
    }
  }
}

/** カメラを起動できなかった理由ごとの案内（html5-qrcode は DOMException か、その名前を含む文字列を投げる） */
function cameraErrorMessage(err: unknown): string {
  const text = err instanceof Error || err instanceof DOMException ? `${err.name} ${err.message}` : String(err);
  const fallback = '写真のアップロードか、番号の入力をご利用ください。';
  if (err instanceof ScannerLoadError) return `${LOAD_FAILED_MESSAGE}${fallback}`;
  if (/NotAllowed|Permission/i.test(text)) {
    return `カメラの使用が許可されていません。ブラウザの設定でこのサイトにカメラを許可してから、もう一度起動してください。${fallback}`;
  }
  if (/NotFound|Overconstrained|DevicesNotFound/i.test(text)) return `カメラが見つかりませんでした。${fallback}`;
  if (/NotReadable|TrackStart|in use/i.test(text)) {
    return `カメラをほかのアプリが使っているようです。そのアプリを閉じてから、もう一度起動してください。${fallback}`;
  }
  return `カメラを起動できませんでした（HTTPS の接続とカメラの許可が必要です）。${fallback}`;
}

interface BarcodeScannerDeps {
  /** ダイアログが開いているか（開いたらカメラを起動し、閉じたら止める） */
  isOpen: boolean;
  /** 読めたバーコードを渡す。受け付けられないとき（前の返答を待っている等）は、画面に出す理由の文 */
  onScanSuccess: (barcode: string) => true | string;
}

/**
 * バーコードの読み取り：カメラの起動・停止（起動待ちの間に閉じられた場合も含む）、1回読めたら送らない止め、
 * 画像ファイルからの読み取り。画面（枠・番号の入力・フォーカス）は BarcodeScannerModal が持つ
 */
export function useBarcodeScanner({ isOpen, onScanSuccess }: BarcodeScannerDeps) {
  const [isProcessingFile, setIsProcessingFile] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // カメラの映像が出始めたか（起動待ちの案内を消す）
  const [cameraReady, setCameraReady] = useState(false);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  // カメラの映像を入れた枠。閉じるとダイアログごと外れて id では探せないので、起動したときに持っておく
  const readerRef = useRef<HTMLElement | null>(null);
  // 起動中（カメラ許可待ちなど）に閉じられた場合も確実にカメラを止めるため、起動処理を保持する
  const startPromiseRef = useRef<Promise<unknown> | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  // 1回読めたら、カメラが止まるまでに次の映像で読めても送らない（開き直すと受け付ける）
  const handledRef = useRef(false);
  const isOpenRef = useRef(isOpen);
  useEffect(() => {
    isOpenRef.current = isOpen;
  }, [isOpen]);
  // 止めた回数。読み取りの部品を読み込む間に止められたら（閉じた・画像を読み始めた）、待っていた起動や読み取りを続けない
  const stopCountRef = useRef(0);
  // カメラの起動が、読み取りの部品の読み込みを待っているか（その間に画像を選ばれたら、読んだ後にカメラを動かし直す）
  const startPendingRef = useRef(false);
  // カメラの読み取りは、起動したときの描画の関数を持ち続ける。開いている間に親の onScanSuccess が変わっても
  // （前の返答を待っているかどうか等）、番号の入力と同じ最新のものを呼ぶ
  const onScanSuccessRef = useRef(onScanSuccess);
  useEffect(() => {
    onScanSuccessRef.current = onScanSuccess;
  }, [onScanSuccess]);
  const readerElementId = 'barcode-reader-viewport';

  const stopScanner = async () => {
    stopCountRef.current += 1;
    // 呼ばれた時点のスキャナーと起動処理を手元に取り、参照を空にする
    // （起動を待っている間に閉じて開き直されても、新しいスキャナーを止めない）
    const scanner = scannerRef.current;
    const reader = readerRef.current;
    const starting = startPromiseRef.current;
    scannerRef.current = null;
    readerRef.current = null;
    startPromiseRef.current = null;
    // 起動処理の完了を待ってから止める（待たないと、まだ起動していないとみなされてカメラが残る）
    await starting?.catch(() => {});
    if (!scanner) return;
    await releaseCamera(scanner, reader);
  };

  // カメラを起動できなかった（「もう一度起動する」を出す）
  const [cameraFailed, setCameraFailed] = useState(false);

  /** 読めたコードを渡す。受け付けられたら true、断られたら理由の文（読み取りの最中なら null） */

  const handleSuccess = (code: string): true | string | null => {
    if (handledRef.current) return null;
    handledRef.current = true;
    const accepted = onScanSuccessRef.current(code.trim());
    if (accepted !== true) {
      // 受け付けられなければ開いたまま理由を出し、少ししてからまた読む（同じ映像で続けて断らない）
      setErrorMsg(accepted);
      setTimeout(() => {
        if (isOpenRef.current) handledRef.current = false;
      }, 2_000);
      return accepted;
    }
    void stopScanner();
    return true;
  };

  /** 1回読めた後の止めを外す（番号の入力は、カメラで断った直後の待ちを待たずに受け付ける） */
  const acceptNextCode = () => {
    handledRef.current = false;
  };

  const startScanner = async () => {
    setErrorMsg(null);
    setCameraReady(false);
    setCameraFailed(false);

    const element = document.getElementById(readerElementId);
    if (!element) {
      console.warn('Scanner DOM element not yet mounted');
      return;
    }

    // 前のスキャナーを止める間や、読み取りの部品を読み込む間に止められたら（閉じた・画像を読み始めた）、カメラを起動しない
    const stopCount = stopCountRef.current;
    try {
      if (scannerRef.current) {
        const previous = scannerRef.current;
        const previousReader = readerRef.current;
        scannerRef.current = null;
        readerRef.current = null;
        await releaseCamera(previous, previousReader);
      }

      startPendingRef.current = true;
      let library: Awaited<ReturnType<typeof loadScannerLibrary>>;
      try {
        library = await loadScannerLibrary();
      } finally {
        if (stopCount === stopCountRef.current) startPendingRef.current = false;
      }
      if (stopCount !== stopCountRef.current || !isOpenRef.current) return;
      const { Html5Qrcode, Html5QrcodeSupportedFormats } = library;

      // JAN/EAN/UPCなど各種バーコードフォーマットを明示的に指定
      const html5Qrcode = new Html5Qrcode(readerElementId, {
        formatsToSupport: [
          Html5QrcodeSupportedFormats.EAN_13,
          Html5QrcodeSupportedFormats.EAN_8,
          Html5QrcodeSupportedFormats.UPC_A,
          Html5QrcodeSupportedFormats.UPC_E,
          Html5QrcodeSupportedFormats.CODE_128,
          Html5QrcodeSupportedFormats.CODE_39,
          Html5QrcodeSupportedFormats.QR_CODE,
        ],
        verbose: false,
      });

      scannerRef.current = html5Qrcode;
      readerRef.current = element;

      const starting = html5Qrcode.start(
        { facingMode: 'environment' },
        {
          fps: 15,
          qrbox: { width: 280, height: 160 },
          aspectRatio: 1.5,
        },
        (decodedText) => {
          handleSuccess(decodedText);
        },
        () => {
          // フレーム単位のエラーは無視
        }
      );
      startPromiseRef.current = starting;
      await starting;
      // 待っている間に閉じられていなければ、映像が出ている
      if (scannerRef.current === html5Qrcode) setCameraReady(true);
    } catch (err: unknown) {
      console.warn('Camera scan failed or permission denied:', err);
      setCameraFailed(true);
      setErrorMsg(cameraErrorMessage(err));
    }
  };

  // スキャナーの開始・停止（startScanner / stopScanner の定義より後に置く）
  useEffect(() => {
    let timer: NodeJS.Timeout;

    if (isOpen) {
      handledRef.current = false;
      // DOMマウント完了を待ってからスキャナーを初期化
      timer = setTimeout(() => {
        startScanner();
      }, 200);
    } else {
      // 閉じた後に届いた読み取り結果（画像の読み取り・止まる前の映像）は使わない
      handledRef.current = true;
      stopScanner();
    }

    return () => {
      clearTimeout(timer);
      stopScanner();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- モーダルの開閉時だけ実行する（startScanner / stopScanner は描画のたびに作り直すので、依存に入れると再描画のたびにカメラが再起動する）
  }, [isOpen]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || isProcessingFile) return;

    setIsProcessingFile(true);
    setErrorMsg(null);

    // カメラで読み取っている間は画像を読めない（html5-qrcode の制約）。カメラを止め、画像用に作り直す
    // 起動中（許可待ち）も含め、カメラを使っていて失敗していなければ、後で動かし直す（番号の誤りなど、カメラと関係のない案内が出ていても動かし直す）
    const cameraWasRunning = (scannerRef.current !== null || startPendingRef.current) && !cameraFailed;
    startPendingRef.current = false;
    await stopScanner();
    const stopCount = stopCountRef.current;
    try {
      const { Html5Qrcode, Html5QrcodeSupportedFormats } = await loadScannerLibrary();
      // 読み込む間に閉じられたら読まない（閉じたときの停止は済んでいる）
      if (stopCount !== stopCountRef.current || !isOpenRef.current) return;
      const scanner = new Html5Qrcode(readerElementId, {
        formatsToSupport: [
          Html5QrcodeSupportedFormats.EAN_13,
          Html5QrcodeSupportedFormats.EAN_8,
          Html5QrcodeSupportedFormats.UPC_A,
          Html5QrcodeSupportedFormats.UPC_E,
          Html5QrcodeSupportedFormats.CODE_128,
          Html5QrcodeSupportedFormats.QR_CODE,
        ],
        verbose: false,
      });
      scannerRef.current = scanner;
      const decodedResult = await scanner.scanFile(file, true);
      handledRef.current = false;
      const outcome = handleSuccess(decodedResult);
      // 断られたら（応答待ち・バーコードではない）、カメラを動かし直してから理由を出す（起動で案内が消えるため）
      if (outcome !== true && cameraWasRunning) {
        await startScanner();
        if (typeof outcome === 'string') setErrorMsg(outcome);
      }
    } catch (err: unknown) {
      console.error('File scan error:', err);
      // カメラで読み取っていたなら、もう一度カメラを動かしてから理由を出す（起動で案内が消えるため、後に出す）
      if (cameraWasRunning) await startScanner();
      setErrorMsg(
        err instanceof ScannerLoadError
          ? `${LOAD_FAILED_MESSAGE}番号を直接ご入力いただくこともできます。`
          : '画像からバーコードを検出できませんでした。より鮮明な画像をお試しいただくか、番号を直接ご入力ください。',
      );
    } finally {
      setIsProcessingFile(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  return {
    readerElementId,
    fileInputRef,
    isProcessingFile,
    errorMsg,
    setErrorMsg,
    cameraReady,
    cameraFailed,
    startScanner,
    handleSuccess,
    acceptNextCode,
    handleFileUpload,
  };
}
