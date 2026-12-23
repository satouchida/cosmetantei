/**
 * pnpm fetch:sudachi：読みの辞書の元にする SudachiDict の語彙の CSV とライセンスの文を、
 * scripts/sudachi-pins.mts で決めた版で取ってきて data/sudachi/csv/ に置く（リポジトリに入れない）。
 * - 取ってきたファイルは、置く前に SHA-256 を確かめる（zip は取り出す前にも。違えば何も置かずに止まる）
 * - もう置いてあって SHA-256 が合うファイルは取りに行かない（2回目からは通信しない）
 * - 取ってくる途中のファイルは data/sudachi/csv/.download/ に置き、確かめてから移す
 * - つながらない・5xx・429・途中で切れたときは3回まで試す（SHA-256 が合わない・404 はすぐ止まる）
 * 終了コード：0 そろった / 1 取れなかった・確かめられなかった
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, openSync, readSync, closeSync, fstatSync, realpathSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { createInflateRaw, crc32 } from 'node:zlib';
import { SUDACHI_FILES, SUDACHI_VERSION, type SudachiFile } from './sudachi-pins.mts';

/** 1つのファイルを取ってくる時間の上限（zip は 14〜22 MB） */
const DOWNLOAD_TIMEOUT_MS = 5 * 60_000;
/** つながらない・5xx・429 のとき、何回まで試すか（SHA-256 が合わない・404 はやり直さない） */
const DOWNLOAD_ATTEMPTS = 3;

/** 取ってこられなかった。retry: やり直せば取れるかもしれない（つながらない・5xx・429・時間切れ） */
class DownloadError extends Error {
  constructor(
    message: string,
    readonly retry: boolean
  ) {
    super(message);
  }
}

/** ファイルの SHA-256（無ければ null） */
export async function sha256OfFile(file: string): Promise<string | null> {
  if (!existsSync(file)) return null;
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}

/** 流れるデータの SHA-256 を数える（流れはそのまま通す） */
function hashing(hash: ReturnType<typeof createHash>, extra?: (chunk: Buffer) => void): Transform {
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      hash.update(chunk);
      extra?.(chunk);
      done(null, chunk);
    },
  });
}

/** url を dest に1回取ってくる。SHA-256 が合わなければ消して止まる */
async function downloadOnce(url: string, dest: string, sha256: string, fetchImpl: typeof fetch): Promise<void> {
  let res: Response;
  try {
    res = await fetchImpl(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  } catch (error) {
    throw new DownloadError(`${url}: ${error instanceof Error ? error.message : String(error)}`, true);
  }
  if (!res.ok || !res.body) {
    await res.body?.cancel().catch(() => {});
    throw new DownloadError(`${url}: HTTP ${res.status}`, res.status >= 500 || res.status === 429);
  }
  const hash = createHash('sha256');
  const part = `${dest}.part`;
  try {
    try {
      await pipeline(Readable.fromWeb(res.body as import('node:stream/web').ReadableStream), hashing(hash), createWriteStream(part));
    } catch (error) {
      // 途中で切れた・時間切れ
      throw new DownloadError(`${url}: ${error instanceof Error ? error.message : String(error)}`, true);
    }
    const got = hash.digest('hex');
    if (got !== sha256) throw new DownloadError(`${url}: SHA-256 ${got} does not match the pinned ${sha256}`, false);
    renameSync(part, dest);
  } finally {
    rmSync(part, { force: true });
  }
}

/** url を dest に取ってくる。つながらない・5xx・429・途中で切れたときは、間を空けて数回やり直す */
export async function download(url: string, dest: string, sha256: string, fetchImpl: typeof fetch = fetch, retryDelayMs = 1000): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await downloadOnce(url, dest, sha256, fetchImpl);
    } catch (error) {
      if (!(error instanceof DownloadError) || !error.retry || attempt >= DOWNLOAD_ATTEMPTS) throw error;
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs * 2 ** (attempt - 1)));
    }
  }
}

interface ZipEntry {
  method: number;
  crc: number;
  compressedSize: number;
  size: number;
  dataStart: number;
}

function readAt(fd: number, position: number, length: number): Buffer {
  const buf = Buffer.alloc(length);
  const read = readSync(fd, buf, 0, length, position);
  return buf.subarray(0, read);
}

/** zip の中の1つのファイルの場所（central directory から。ZIP64 と暗号化は扱わない） */
export function findZipEntry(zipPath: string, entryName: string): ZipEntry {
  const fd = openSync(zipPath, 'r');
  try {
    const fileSize = fstatSync(fd).size;
    // End of central directory：最後の 22 バイト〜（コメントがあればもっと前）
    const tailStart = Math.max(0, fileSize - 22 - 0xffff);
    const tail = readAt(fd, tailStart, fileSize - tailStart);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === 0x06054b50) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new Error(`${zipPath}: not a zip file`);
    const count = tail.readUInt16LE(eocd + 10);
    const dirSize = tail.readUInt32LE(eocd + 12);
    const dirOffset = tail.readUInt32LE(eocd + 16);
    const dir = readAt(fd, dirOffset, dirSize);
    let p = 0;
    for (let n = 0; n < count && p + 46 <= dir.length; n++) {
      if (dir.readUInt32LE(p) !== 0x02014b50) throw new Error(`${zipPath}: broken central directory`);
      const flags = dir.readUInt16LE(p + 8);
      const method = dir.readUInt16LE(p + 10);
      const crc = dir.readUInt32LE(p + 16);
      const compressedSize = dir.readUInt32LE(p + 20);
      const size = dir.readUInt32LE(p + 24);
      const nameLength = dir.readUInt16LE(p + 28);
      const extraLength = dir.readUInt16LE(p + 30);
      const commentLength = dir.readUInt16LE(p + 32);
      const localOffset = dir.readUInt32LE(p + 42);
      const name = dir.subarray(p + 46, p + 46 + nameLength).toString('utf8');
      p += 46 + nameLength + extraLength + commentLength;
      if (name !== entryName) continue;
      if (flags & 0x1) throw new Error(`${zipPath}: ${entryName} is encrypted`);
      if (compressedSize === 0xffffffff || size === 0xffffffff || localOffset === 0xffffffff) throw new Error(`${zipPath}: ZIP64 is not supported`);
      if (method !== 0 && method !== 8) throw new Error(`${zipPath}: ${entryName} uses compression method ${method}`);
      const local = readAt(fd, localOffset, 30);
      if (local.length < 30 || local.readUInt32LE(0) !== 0x04034b50) throw new Error(`${zipPath}: broken local header`);
      const dataStart = localOffset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
      return { method, crc, compressedSize, size, dataStart };
    }
    throw new Error(`${zipPath}: ${entryName} not found`);
  } finally {
    closeSync(fd);
  }
}

/** zip から entryName を取り出して dest に置く。大きさ・CRC-32・SHA-256 が合わなければ消して止まる */
export async function extractZipEntry(zipPath: string, entryName: string, dest: string, sha256: string): Promise<void> {
  const entry = findZipEntry(zipPath, entryName);
  const hash = createHash('sha256');
  let crc = 0;
  let size = 0;
  const part = `${dest}.part`;
  try {
    const raw = entry.compressedSize === 0 ? Readable.from([]) : createReadStream(zipPath, { start: entry.dataStart, end: entry.dataStart + entry.compressedSize - 1 });
    const count = hashing(hash, (chunk) => {
      crc = crc32(chunk, crc);
      size += chunk.length;
    });
    if (entry.method === 8) await pipeline(raw, createInflateRaw(), count, createWriteStream(part));
    else await pipeline(raw, count, createWriteStream(part));
    if (size !== entry.size || crc !== entry.crc) throw new Error(`${zipPath}: ${entryName} is damaged (size or CRC-32 does not match)`);
    const got = hash.digest('hex');
    if (got !== sha256) throw new Error(`${zipPath}: ${entryName} SHA-256 ${got} does not match the pinned ${sha256}`);
    renameSync(part, dest);
  } finally {
    rmSync(part, { force: true });
  }
}

/**
 * files を dir にそろえる。置いてあって SHA-256 が合うものは取りに行かない。
 * 戻り値：取ってきたファイルの名前
 */
export async function fetchSudachi(
  dir: string,
  files: readonly SudachiFile[] = SUDACHI_FILES,
  fetchImpl: typeof fetch = fetch,
  log: (line: string) => void = console.log,
  retryDelayMs = 1000
): Promise<string[]> {
  mkdirSync(dir, { recursive: true });
  // 取ってくる途中のファイルは、移す先と同じ場所（csv がシンボリックリンクでも、rename が別のディスクをまたがない）
  const staging = path.join(realpathSync(dir), '.download');
  const fetched: string[] = [];
  try {
    for (const file of files) {
      const target = path.join(dir, file.name);
      if ((await sha256OfFile(target)) === file.sha256) {
        log(`[sudachi] ${file.name}: already there, SHA-256 verified`);
        continue;
      }
      mkdirSync(staging, { recursive: true });
      log(`[sudachi] ${file.name}: downloading ${file.url}`);
      if (file.archiveSha256) {
        const archive = path.join(staging, path.basename(new URL(file.url).pathname));
        await download(file.url, archive, file.archiveSha256, fetchImpl, retryDelayMs);
        const extracted = path.join(staging, file.name);
        await extractZipEntry(archive, file.name, extracted, file.sha256);
        renameSync(extracted, target);
      } else {
        const downloaded = path.join(staging, file.name);
        await download(file.url, downloaded, file.sha256, fetchImpl, retryDelayMs);
        renameSync(downloaded, target);
      }
      log(`[sudachi] ${file.name}: SHA-256 verified`);
      fetched.push(file.name);
    }
  } finally {
    // 止まっても、取ってくる途中のファイルを csv/ に残さない
    rmSync(staging, { recursive: true, force: true });
  }
  return fetched;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = path.join(process.cwd(), 'data/sudachi/csv');
  try {
    const fetched = await fetchSudachi(dir);
    console.log(`[sudachi] SudachiDict ${SUDACHI_VERSION} is ready in ${dir} (${fetched.length} downloaded)`);
  } catch (error) {
    console.error(`[sudachi] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
