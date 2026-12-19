/**
 * SudachiDict の元の語彙 CSV とライセンスの文を data/sudachi/csv/ に取得する（build:readings の前に1回実行）。
 * URL と SHA-256 を版（SUDACHI_VERSION）ごとに固定し、検証に合格したファイルだけを配置する。
 * すでに検証済みのファイルがあればダウンロードを省く。
 */
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';

export const SUDACHI_VERSION = '20261015';

interface FetchTarget {
  /** data/sudachi/csv/ に配置するファイル名 */
  readonly fileName: string;
  /** 取得元の固定 URL */
  readonly url: string;
  /** ダウンロードしたペイロード（zip ならアーカイブ本体）の SHA-256 */
  readonly downloadSha256: string;
  /** data/sudachi/csv/ に配置した最終ファイルの SHA-256 */
  readonly fileSha256: string;
  /** zip アーカイブから取り出すエントリ名（平文ファイルなら undefined） */
  readonly zipEntry?: string;
}

const TARGETS: readonly FetchTarget[] = [
  {
    fileName: 'small_lex.csv',
    url: `https://sudachi.s3.ap-northeast-1.amazonaws.com/sudachidict-raw/${SUDACHI_VERSION}/small_lex.zip`,
    downloadSha256: 'e14eb78decd7b059218735738a626c618388da3f1faedb62e5509a1ca1657041',
    fileSha256: 'dfe6480f7264bf8a9810aeec29d0e7da571e46316532526e24e80970c71314fd',
    zipEntry: 'small_lex.csv',
  },
  {
    fileName: 'core_lex.csv',
    url: `https://sudachi.s3.ap-northeast-1.amazonaws.com/sudachidict-raw/${SUDACHI_VERSION}/core_lex.zip`,
    downloadSha256: '32c1dc51db66218fdd68975ec3ecbd806628bc1f027ba4834baabd548fae2bae',
    fileSha256: '2363bc166a99b6bba726f235ef947469ae840912721c9a15e0019fb8ed7730b6',
    zipEntry: 'core_lex.csv',
  },
  {
    fileName: 'LEGAL',
    url: `https://raw.githubusercontent.com/WorksApplications/SudachiDict/v${SUDACHI_VERSION}/LEGAL`,
    downloadSha256: '725a8776b38e058b185e905594bc9a2437dbf3787df022fffeefedb9a84e4665',
    fileSha256: '725a8776b38e058b185e905594bc9a2437dbf3787df022fffeefedb9a84e4665',
  },
  {
    fileName: 'LICENSE-2.0.txt',
    url: `https://raw.githubusercontent.com/WorksApplications/SudachiDict/v${SUDACHI_VERSION}/LICENSE-2.0.txt`,
    downloadSha256: 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
    fileSha256: 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
  },
];

const DEST_DIR = path.join(process.cwd(), 'data/sudachi/csv');

function sha256Buffer(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

async function sha256File(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

/** ZIP アーカイブ（Central Directory）から指定エントリ1件を展開する */
function extractZipEntry(zip: Buffer, entryName: string): Buffer {
  const minEocdOffset = Math.max(0, zip.length - 22 - 65535);
  let eocdOffset = -1;
  for (let i = zip.length - 22; i >= minEocdOffset; i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error(`Invalid ZIP archive: EOCD not found while extracting ${entryName}`);

  const cdSize = zip.readUInt32LE(eocdOffset + 12);
  const cdOffset = zip.readUInt32LE(eocdOffset + 16);
  const cdEnd = cdOffset + cdSize;

  let offset = cdOffset;
  while (offset < cdEnd) {
    if (zip.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error(`Invalid ZIP Central Directory header at offset ${offset}`);
    }
    const method = zip.readUInt16LE(offset + 10);
    const compressedSize = zip.readUInt32LE(offset + 20);
    const nameLen = zip.readUInt16LE(offset + 28);
    const extraLen = zip.readUInt16LE(offset + 30);
    const commentLen = zip.readUInt16LE(offset + 32);
    const localHeaderOffset = zip.readUInt32LE(offset + 42);
    const name = zip.subarray(offset + 46, offset + 46 + nameLen).toString('utf8');

    if (name === entryName) {
      if (zip.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
        throw new Error(`Invalid ZIP Local File Header for ${entryName}`);
      }
      const localNameLen = zip.readUInt16LE(localHeaderOffset + 26);
      const localExtraLen = zip.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const compressed = zip.subarray(dataStart, dataStart + compressedSize);
      if (method === 0) return Buffer.from(compressed);
      if (method === 8) return inflateRawSync(compressed);
      throw new Error(`Unsupported ZIP compression method ${method} for ${entryName}`);
    }
    offset += 46 + nameLen + extraLen + commentLen;
  }

  throw new Error(`Entry ${entryName} not found in ZIP archive`);
}

function writeAtomic(destPath: string, data: Buffer): void {
  const tmpPath = `${destPath}.tmp-${process.pid}`;
  try {
    writeFileSync(tmpPath, data);
    renameSync(tmpPath, destPath);
  } catch (err) {
    rmSync(tmpPath, { force: true });
    throw err;
  }
}

async function fetchAndVerify(target: FetchTarget): Promise<'skipped' | 'fetched'> {
  const destPath = path.join(DEST_DIR, target.fileName);
  if (existsSync(destPath)) {
    const actual = await sha256File(destPath);
    if (actual === target.fileSha256) {
      console.log(`[sudachi] ${target.fileName}: verified locally (skipping download)`);
      return 'skipped';
    }
    console.log(`[sudachi] ${target.fileName}: local checksum mismatch, re-downloading`);
  }

  console.log(`[sudachi] Downloading ${target.url}`);
  const res = await fetch(target.url);
  if (!res.ok) {
    throw new Error(`Failed to download ${target.url}: HTTP ${res.status} ${res.statusText}`);
  }
  const downloaded = Buffer.from(await res.arrayBuffer());
  const downloadedHash = sha256Buffer(downloaded);
  if (downloadedHash !== target.downloadSha256) {
    throw new Error(
      `SHA-256 mismatch for ${target.url}: expected ${target.downloadSha256}, got ${downloadedHash}`
    );
  }

  const output = target.zipEntry ? extractZipEntry(downloaded, target.zipEntry) : downloaded;
  if (target.zipEntry) {
    const extractedHash = sha256Buffer(output);
    if (extractedHash !== target.fileSha256) {
      throw new Error(
        `SHA-256 mismatch for extracted ${target.fileName}: expected ${target.fileSha256}, got ${extractedHash}`
      );
    }
  }

  writeAtomic(destPath, output);
  console.log(`[sudachi] ${target.fileName}: verified and saved (${(output.length / 1e6).toFixed(1)} MB)`);
  return 'fetched';
}

async function main(): Promise<void> {
  mkdirSync(DEST_DIR, { recursive: true });
  let fetched = 0;
  let skipped = 0;
  for (const target of TARGETS) {
    const status = await fetchAndVerify(target);
    if (status === 'fetched') fetched++;
    else skipped++;
  }
  console.log(`[sudachi] SudachiDict ${SUDACHI_VERSION} ready in ${DEST_DIR} (${fetched} fetched, ${skipped} cached)`);
}

await main();
