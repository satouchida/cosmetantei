/**
 * Notion プロジェクト文書との整合マニフェスト（docs/notion-alignment.json）の検証モジュール。
 *
 * - オフライン検証（CI・フォークからの PR でも秘密情報なしで実行可能）:
 *   スキーマ・必須カテゴリ・Notion ID 形式・重複・機密情報混入（メール/トークン/gitignore 対象）・
 *   リポジトリパスの実在・docs/PROGRESS.md のリンク切れ/未マッピング参照を確認する。
 * - ライブ検証（任意。環境変数 NOTION_TOKEN がある場合のみ）:
 *   Notion API に対して各ページ/データベースの到達性を確認し、404 object_not_found・
 *   権限剥奪・アーカイブ・レビュー期限切れを検出する。
 */
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, posix, resolve } from 'node:path';

export const REQUIRED_CATEGORIES = ['roadmap', 'specs', 'legal-summary', 'launch'] as const;
export type NotionAlignmentCategory = (typeof REQUIRED_CATEGORIES)[number];
export type NotionObjectType = 'page' | 'database';
export type NotionDocStatus = 'pending_setup' | 'active' | 'archived';

export interface NotionWorkspaceConfig {
  name: string;
  integrationName: string;
  integrationId: string;
}

export interface NotionHubConfig {
  title: string;
  notionId: string | null;
  objectType: NotionObjectType;
  status: NotionDocStatus;
  sections: NotionAlignmentCategory[];
}

export interface NotionDocumentEntry {
  id: string;
  title: string;
  notionId: string | null;
  objectType: NotionObjectType;
  category: NotionAlignmentCategory;
  status: NotionDocStatus;
  owner: string;
  lastReviewed: string | null;
  reviewIntervalDays: number;
  repoPaths: string[];
  legacyLocalRefs: string[];
}

export interface NotionAlignmentManifest {
  schemaVersion: 1;
  workspace: NotionWorkspaceConfig;
  hub: NotionHubConfig;
  documents: NotionDocumentEntry[];
}

export interface ValidationIssue {
  severity: 'error' | 'warning';
  code: string;
  path: string;
  message: string;
  remediation?: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

export interface LiveCheckItem {
  id: string;
  title: string;
  objectType: NotionObjectType;
  notionId: string | null;
  status: 'ok' | 'pending_setup' | 'archived' | 'not_found' | 'unauthorized' | 'error';
  httpStatus?: number;
  message: string;
  remediation?: string;
}

export interface LiveCheckResult {
  ok: boolean;
  items: LiveCheckItem[];
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

const NOTION_UUID_HYPHENATED_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOTION_UUID_COMPACT_RE = /^[0-9a-f]{32}$/i;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/;
const NOTION_TOKEN_RE = /\b(?:secret|ntn)_[A-Za-z0-9]{10,}\b/;

/** .gitignore:L52-L68 で除外されている機密・手元専用パス（repoPaths に含めてはならない） */
const IGNORED_REPO_PATH_PREFIXES = [
  'docs/legal/',
  'docs/plans/',
  '.playwright-cli/',
  '.claude/',
];

const IGNORED_REPO_PATH_EXACT = new Set([
  'docs/legal',
  'docs/plans',
  'docs/terms-and-privacy-drafts.md',
  'docs/review/legal-review-by-gemini.md',
  'docs/launch-todo.md',
  'legal-review-by-gemini',
]);

export function isValidNotionId(value: string): boolean {
  return NOTION_UUID_HYPHENATED_RE.test(value) || NOTION_UUID_COMPACT_RE.test(value);
}

export function normalizeNotionId(value: string): string {
  const hex = value.replace(/-/g, '').toLowerCase();
  if (!NOTION_UUID_COMPACT_RE.test(hex)) return value;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function isValidIsoDate(value: string): boolean {
  const match = ISO_DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isSafeRelativePath(p: string): boolean {
  if (!p || isAbsolute(p) || p.startsWith('/') || p.includes('\\')) return false;
  const segments = p.split('/');
  return !segments.some((s) => s === '..');
}

function isIgnoredRepoPath(p: string): boolean {
  const normalized = posix.normalize(p).replace(/^\.\//, '');
  const withoutTrailing = normalized.replace(/\/+$/, '');
  if (IGNORED_REPO_PATH_EXACT.has(withoutTrailing)) return true;
  return IGNORED_REPO_PATH_PREFIXES.some(
    (prefix) => normalized.startsWith(prefix) || `${withoutTrailing}/`.startsWith(prefix),
  );
}

/** マニフェスト全体からメールアドレスや Notion トークンの混入を再帰的に検出する */
function scanSensitiveStrings(value: unknown, currentPath: string, issues: ValidationIssue[]): void {
  if (typeof value === 'string') {
    if (EMAIL_RE.test(value)) {
      issues.push({
        severity: 'error',
        code: 'sensitive_email',
        path: currentPath,
        message: 'Manifest must not contain personal email addresses.',
        remediation: 'Replace the email address with a non-sensitive handle (for example, "cosmetantei-owner").',
      });
    }
    if (NOTION_TOKEN_RE.test(value)) {
      issues.push({
        severity: 'error',
        code: 'sensitive_token',
        path: currentPath,
        message: 'Manifest must not contain Notion API tokens.',
        remediation: 'Remove the token immediately and pass NOTION_TOKEN via environment variables only.',
      });
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => scanSensitiveStrings(item, `${currentPath}[${index}]`, issues));
    return;
  }
  if (isRecord(value)) {
    for (const [k, v] of Object.entries(value)) {
      scanSensitiveStrings(v, currentPath ? `${currentPath}.${k}` : k, issues);
    }
  }
}

function isObjectType(value: unknown): value is NotionObjectType {
  return value === 'page' || value === 'database';
}

function isDocStatus(value: unknown): value is NotionDocStatus {
  return value === 'pending_setup' || value === 'active' || value === 'archived';
}

function isCategory(value: unknown): value is NotionAlignmentCategory {
  return typeof value === 'string' && (REQUIRED_CATEGORIES as readonly string[]).includes(value);
}

export function validateManifestStructure(
  raw: unknown,
  options: { repoRoot?: string; now?: Date; requireActive?: boolean } = {},
): ValidationResult {
  const issues: ValidationIssue[] = [];
  const now = options.now ?? new Date();

  if (!isRecord(raw)) {
    return {
      valid: false,
      errors: [
        {
          severity: 'error',
          code: 'invalid_root',
          path: '$',
          message: 'Manifest root must be a JSON object.',
        },
      ],
      warnings: [],
    };
  }

  scanSensitiveStrings(raw, '$', issues);

  if (raw.schemaVersion !== 1) {
    issues.push({
      severity: 'error',
      code: 'invalid_schema_version',
      path: '$.schemaVersion',
      message: 'schemaVersion must be 1.',
    });
  }

  // workspace
  if (!isRecord(raw.workspace)) {
    issues.push({
      severity: 'error',
      code: 'missing_workspace',
      path: '$.workspace',
      message: 'workspace object is required.',
    });
  } else {
    if (!isNonEmptyString(raw.workspace.name)) {
      issues.push({
        severity: 'error',
        code: 'invalid_workspace_name',
        path: '$.workspace.name',
        message: 'workspace.name must be a non-empty string.',
      });
    }
    if (!isNonEmptyString(raw.workspace.integrationName)) {
      issues.push({
        severity: 'error',
        code: 'invalid_integration_name',
        path: '$.workspace.integrationName',
        message: 'workspace.integrationName must be a non-empty string.',
      });
    }
    if (!isNonEmptyString(raw.workspace.integrationId) || !isValidNotionId(raw.workspace.integrationId)) {
      issues.push({
        severity: 'error',
        code: 'invalid_integration_id',
        path: '$.workspace.integrationId',
        message: 'workspace.integrationId must be a valid Notion UUID.',
      });
    }
  }

  const seenNotionIds = new Set<string>();

  // hub
  if (!isRecord(raw.hub)) {
    issues.push({
      severity: 'error',
      code: 'missing_hub',
      path: '$.hub',
      message: 'hub object is required.',
    });
  } else {
    if (!isNonEmptyString(raw.hub.title)) {
      issues.push({
        severity: 'error',
        code: 'invalid_hub_title',
        path: '$.hub.title',
        message: 'hub.title must be a non-empty string.',
      });
    }
    if (!isObjectType(raw.hub.objectType)) {
      issues.push({
        severity: 'error',
        code: 'invalid_hub_object_type',
        path: '$.hub.objectType',
        message: 'hub.objectType must be "page" or "database".',
      });
    }
    if (!isDocStatus(raw.hub.status)) {
      issues.push({
        severity: 'error',
        code: 'invalid_hub_status',
        path: '$.hub.status',
        message: 'hub.status must be "pending_setup", "active", or "archived".',
      });
    } else if (options.requireActive && raw.hub.status !== 'active') {
      issues.push({
        severity: 'error',
        code: 'hub_not_active',
        path: '$.hub.status',
        message: `hub.status is "${raw.hub.status}", expected "active".`,
        remediation: 'Create the canonical hub in Notion, share it with Composio, and record hub.notionId.',
      });
    }

    if (raw.hub.notionId === null) {
      if (raw.hub.status === 'active') {
        issues.push({
          severity: 'error',
          code: 'missing_hub_notion_id',
          path: '$.hub.notionId',
          message: 'Active hub must have a non-null notionId.',
        });
      }
    } else if (typeof raw.hub.notionId === 'string') {
      if (!isValidNotionId(raw.hub.notionId)) {
        issues.push({
          severity: 'error',
          code: 'invalid_hub_notion_id',
          path: '$.hub.notionId',
          message: `hub.notionId "${raw.hub.notionId}" is not a valid Notion UUID.`,
        });
      } else {
        seenNotionIds.add(normalizeNotionId(raw.hub.notionId));
      }
    } else {
      issues.push({
        severity: 'error',
        code: 'invalid_hub_notion_id',
        path: '$.hub.notionId',
        message: 'hub.notionId must be a Notion UUID string or null.',
      });
    }

    if (!Array.isArray(raw.hub.sections)) {
      issues.push({
        severity: 'error',
        code: 'invalid_hub_sections',
        path: '$.hub.sections',
        message: 'hub.sections must be an array of required categories.',
      });
    } else {
      const sectionSet = new Set<string>();
      for (const [i, sec] of raw.hub.sections.entries()) {
        if (!isCategory(sec)) {
          issues.push({
            severity: 'error',
            code: 'invalid_hub_section',
            path: `$.hub.sections[${i}]`,
            message: `Unknown hub section "${String(sec)}". Expected one of: ${REQUIRED_CATEGORIES.join(', ')}.`,
          });
        } else {
          sectionSet.add(sec);
        }
      }
      for (const reqCat of REQUIRED_CATEGORIES) {
        if (!sectionSet.has(reqCat)) {
          issues.push({
            severity: 'error',
            code: 'missing_hub_section',
            path: '$.hub.sections',
            message: `hub.sections is missing required category "${reqCat}".`,
          });
        }
      }
    }
  }

  // documents
  if (!Array.isArray(raw.documents) || raw.documents.length === 0) {
    issues.push({
      severity: 'error',
      code: 'missing_documents',
      path: '$.documents',
      message: 'documents must be a non-empty array.',
    });
  } else {
    const seenDocIds = new Set<string>();
    const coveredCategories = new Set<NotionAlignmentCategory>();

    raw.documents.forEach((doc, index) => {
      const base = `$.documents[${index}]`;
      if (!isRecord(doc)) {
        issues.push({
          severity: 'error',
          code: 'invalid_document',
          path: base,
          message: 'Document entry must be an object.',
        });
        return;
      }

      if (!isNonEmptyString(doc.id)) {
        issues.push({
          severity: 'error',
          code: 'invalid_doc_id',
          path: `${base}.id`,
          message: 'Document id must be a non-empty string.',
        });
      } else if (seenDocIds.has(doc.id)) {
        issues.push({
          severity: 'error',
          code: 'duplicate_doc_id',
          path: `${base}.id`,
          message: `Duplicate document id "${doc.id}".`,
        });
      } else {
        seenDocIds.add(doc.id);
      }

      if (!isNonEmptyString(doc.title)) {
        issues.push({
          severity: 'error',
          code: 'invalid_doc_title',
          path: `${base}.title`,
          message: 'Document title must be a non-empty string.',
        });
      }

      if (!isObjectType(doc.objectType)) {
        issues.push({
          severity: 'error',
          code: 'invalid_doc_object_type',
          path: `${base}.objectType`,
          message: 'Document objectType must be "page" or "database".',
        });
      }

      if (!isCategory(doc.category)) {
        issues.push({
          severity: 'error',
          code: 'invalid_doc_category',
          path: `${base}.category`,
          message: `Document category must be one of: ${REQUIRED_CATEGORIES.join(', ')}.`,
        });
      } else if (doc.status !== 'archived') {
        coveredCategories.add(doc.category);
      }

      if (!isDocStatus(doc.status)) {
        issues.push({
          severity: 'error',
          code: 'invalid_doc_status',
          path: `${base}.status`,
          message: 'Document status must be "pending_setup", "active", or "archived".',
        });
      } else if (options.requireActive && doc.status === 'pending_setup') {
        issues.push({
          severity: 'error',
          code: 'doc_pending_setup',
          path: `${base}.status`,
          message: `Document "${String(doc.id)}" is still in pending_setup.`,
          remediation: 'Share the page in Notion under the canonical hub and record its notionId.',
        });
      }

      if (doc.notionId === null) {
        if (doc.status === 'active') {
          issues.push({
            severity: 'error',
            code: 'missing_doc_notion_id',
            path: `${base}.notionId`,
            message: `Active document "${String(doc.id)}" must have a non-null notionId.`,
          });
        }
      } else if (typeof doc.notionId === 'string') {
        if (!isValidNotionId(doc.notionId)) {
          issues.push({
            severity: 'error',
            code: 'invalid_doc_notion_id',
            path: `${base}.notionId`,
            message: `Document notionId "${doc.notionId}" is not a valid Notion UUID.`,
          });
        } else {
          const normalized = normalizeNotionId(doc.notionId);
          if (seenNotionIds.has(normalized)) {
            issues.push({
              severity: 'error',
              code: 'duplicate_notion_id',
              path: `${base}.notionId`,
              message: `Duplicate Notion ID "${doc.notionId}" across manifest entries.`,
            });
          } else {
            seenNotionIds.add(normalized);
          }
        }
      } else {
        issues.push({
          severity: 'error',
          code: 'invalid_doc_notion_id',
          path: `${base}.notionId`,
          message: 'Document notionId must be a Notion UUID string or null.',
        });
      }

      if (!isNonEmptyString(doc.owner)) {
        issues.push({
          severity: 'error',
          code: 'invalid_doc_owner',
          path: `${base}.owner`,
          message: 'Document owner must be a non-empty string.',
        });
      }

      const intervalDays = doc.reviewIntervalDays;
      if (typeof intervalDays !== 'number' || !Number.isInteger(intervalDays) || intervalDays <= 0) {
        issues.push({
          severity: 'error',
          code: 'invalid_review_interval',
          path: `${base}.reviewIntervalDays`,
          message: 'reviewIntervalDays must be a positive integer.',
        });
      }

      if (doc.lastReviewed === null) {
        if (doc.status === 'active') {
          issues.push({
            severity: 'error',
            code: 'missing_last_reviewed',
            path: `${base}.lastReviewed`,
            message: `Active document "${String(doc.id)}" must specify lastReviewed (YYYY-MM-DD).`,
          });
        }
      } else if (typeof doc.lastReviewed === 'string') {
        if (!isValidIsoDate(doc.lastReviewed)) {
          issues.push({
            severity: 'error',
            code: 'invalid_last_reviewed',
            path: `${base}.lastReviewed`,
            message: `lastReviewed "${doc.lastReviewed}" must be a valid YYYY-MM-DD date.`,
          });
        } else if (typeof intervalDays === 'number' && intervalDays > 0 && doc.status === 'active') {
          const reviewedMs = Date.parse(`${doc.lastReviewed}T00:00:00Z`);
          const ageDays = Math.floor((now.getTime() - reviewedMs) / 86_400_000);
          if (ageDays > intervalDays) {
            issues.push({
              severity: 'warning',
              code: 'stale_review_date',
              path: `${base}.lastReviewed`,
              message: `Document "${String(doc.id)}" was last reviewed ${ageDays} days ago (limit: ${intervalDays} days).`,
              remediation: 'Review the Notion page against shipped code and update lastReviewed in docs/notion-alignment.json.',
            });
          }
        }
      } else {
        issues.push({
          severity: 'error',
          code: 'invalid_last_reviewed',
          path: `${base}.lastReviewed`,
          message: 'lastReviewed must be a YYYY-MM-DD string or null.',
        });
      }

      if (!Array.isArray(doc.repoPaths) || doc.repoPaths.length === 0) {
        issues.push({
          severity: 'error',
          code: 'missing_repo_paths',
          path: `${base}.repoPaths`,
          message: 'Document must map to at least one repository path.',
        });
      } else {
        doc.repoPaths.forEach((rp, rpIdx) => {
          const rpPath = `${base}.repoPaths[${rpIdx}]`;
          if (!isNonEmptyString(rp) || !isSafeRelativePath(rp)) {
            issues.push({
              severity: 'error',
              code: 'invalid_repo_path',
              path: rpPath,
              message: `repoPath "${String(rp)}" must be a safe relative repository path.`,
            });
            return;
          }
          if (isIgnoredRepoPath(rp)) {
            issues.push({
              severity: 'error',
              code: 'ignored_repo_path',
              path: rpPath,
              message: `repoPath "${rp}" points to a gitignored path from .gitignore:L52-L68.`,
              remediation: 'Map repoPaths to tracked repository files/directories; list gitignored docs under legacyLocalRefs instead.',
            });
            return;
          }
          if (options.repoRoot) {
            const fullPath = resolve(options.repoRoot, rp);
            if (!existsSync(fullPath)) {
              issues.push({
                severity: 'error',
                code: 'missing_repo_path_target',
                path: rpPath,
                message: `Mapped repoPath "${rp}" does not exist in the repository.`,
              });
            }
          }
        });
      }

      if (!Array.isArray(doc.legacyLocalRefs)) {
        issues.push({
          severity: 'error',
          code: 'invalid_legacy_local_refs',
          path: `${base}.legacyLocalRefs`,
          message: 'legacyLocalRefs must be an array of relative paths under docs/.',
        });
      } else {
        doc.legacyLocalRefs.forEach((ref, refIdx) => {
          if (!isNonEmptyString(ref) || !isSafeRelativePath(ref)) {
            issues.push({
              severity: 'error',
              code: 'invalid_legacy_local_ref',
              path: `${base}.legacyLocalRefs[${refIdx}]`,
              message: `legacyLocalRefs entry "${String(ref)}" must be a safe relative path under docs/.`,
            });
          }
        });
      }
    });

    for (const reqCat of REQUIRED_CATEGORIES) {
      if (!coveredCategories.has(reqCat)) {
        issues.push({
          severity: 'error',
          code: 'missing_required_category',
          path: '$.documents',
          message: `No non-archived document covers required category "${reqCat}".`,
        });
      }
    }
  }

  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');
  return { valid: errors.length === 0, errors, warnings };
}

/** Markdown テキストから docs/ 相対リンクを抽出する */
export function extractRelativeMarkdownLinks(markdown: string): { target: string; line: number }[] {
  const results: { target: string; line: number }[] = [];
  const lines = markdown.split(/\r?\n/);
  const linkRe = /\[[^\]]*\]\(([^)]+)\)/g;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let match: RegExpExecArray | null;
    while ((match = linkRe.exec(line)) !== null) {
      const rawTarget = match[1].trim();
      if (!rawTarget || rawTarget.startsWith('#')) continue;
      if (/^(?:https?:|mailto:|tel:)/i.test(rawTarget)) continue;
      const clean = rawTarget.split('#')[0].split('?')[0].replace(/^\.\//, '');
      if (!clean) continue;
      results.push({ target: posix.normalize(clean), line: i + 1 });
    }
  }
  return results;
}

/**
 * docs/PROGRESS.md 内の相対リンクが、実在する追跡ファイルまたは
 * マニフェストの legacyLocalRefs にマッピングされていることを検証する。
 */
export function validateProgressReferences(
  progressMarkdown: string,
  manifest: NotionAlignmentManifest,
  docsDir: string,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const mappedRefs = new Set<string>();
  for (const doc of manifest.documents) {
    for (const ref of doc.legacyLocalRefs) {
      mappedRefs.add(posix.normalize(ref.replace(/^\.\//, '')));
    }
  }

  const links = extractRelativeMarkdownLinks(progressMarkdown);
  for (const { target, line } of links) {
    const resolved = resolve(docsDir, target);
    if (existsSync(resolved)) continue;
    if (mappedRefs.has(target)) continue;
    issues.push({
      severity: 'error',
      code: 'unmapped_progress_reference',
      path: `docs/PROGRESS.md:${line}`,
      message: `Broken or unmapped reference "${target}" in docs/PROGRESS.md.`,
      remediation:
        'Either fix the link to point to an existing tracked file under docs/, or map this gitignored path in docs/notion-alignment.json (legacyLocalRefs).',
    });
  }

  return issues;
}

export function validateRepositoryAlignment(
  repoRoot: string,
  options: { now?: Date; requireActive?: boolean } = {},
): ValidationResult {
  const manifestPath = join(repoRoot, 'docs', 'notion-alignment.json');
  const progressPath = join(repoRoot, 'docs', 'PROGRESS.md');
  const docsDir = join(repoRoot, 'docs');

  if (!existsSync(manifestPath)) {
    return {
      valid: false,
      errors: [
        {
          severity: 'error',
          code: 'missing_manifest',
          path: 'docs/notion-alignment.json',
          message: 'Alignment manifest docs/notion-alignment.json does not exist.',
        },
      ],
      warnings: [],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    return {
      valid: false,
      errors: [
        {
          severity: 'error',
          code: 'invalid_json',
          path: 'docs/notion-alignment.json',
          message: `Could not parse docs/notion-alignment.json: ${err instanceof Error ? err.message : String(err)}`,
        },
      ],
      warnings: [],
    };
  }

  const structural = validateManifestStructure(parsed, {
    repoRoot,
    now: options.now,
    requireActive: options.requireActive,
  });

  if (!structural.valid) {
    return structural;
  }

  const errors = [...structural.errors];
  const warnings = [...structural.warnings];

  if (existsSync(progressPath)) {
    const progressMd = readFileSync(progressPath, 'utf8');
    const refIssues = validateProgressReferences(progressMd, parsed as NotionAlignmentManifest, docsDir);
    for (const issue of refIssues) {
      if (issue.severity === 'error') errors.push(issue);
      else warnings.push(issue);
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

/**
 * ライブ Notion API 検証: マニフェストの各ページ/データベースへ到達できるかを確認し、
 * 404 object_not_found・権限エラー・アーカイブ・未設定を報告する。
 */
export async function verifyLiveNotionAccess(
  manifest: NotionAlignmentManifest,
  options: {
    token: string;
    fetchImpl?: typeof fetch;
    notionVersion?: string;
    now?: Date;
  },
): Promise<LiveCheckResult> {
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  const notionVersion = options.notionVersion ?? '2022-06-28';
  const now = options.now ?? new Date();
  const integrationLabel = `${manifest.workspace.integrationName} (${manifest.workspace.integrationId})`;

  const targets: {
    id: string;
    title: string;
    objectType: NotionObjectType;
    notionId: string | null;
    status: NotionDocStatus;
    lastReviewed?: string | null;
    reviewIntervalDays?: number;
  }[] = [
    {
      id: 'hub',
      title: manifest.hub.title,
      objectType: manifest.hub.objectType,
      notionId: manifest.hub.notionId,
      status: manifest.hub.status,
    },
    ...manifest.documents.map((d) => ({
      id: d.id,
      title: d.title,
      objectType: d.objectType,
      notionId: d.notionId,
      status: d.status,
      lastReviewed: d.lastReviewed,
      reviewIntervalDays: d.reviewIntervalDays,
    })),
  ];

  const items: LiveCheckItem[] = [];
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  for (const target of targets) {
    if (target.status === 'archived') {
      items.push({
        id: target.id,
        title: target.title,
        objectType: target.objectType,
        notionId: target.notionId,
        status: 'archived',
        message: 'Marked as archived in manifest; skipped live check.',
      });
      continue;
    }

    if (target.status === 'pending_setup' || !target.notionId) {
      const remediation = `Create "${target.title}" under "${manifest.hub.title}" in ${manifest.workspace.name}, share it with ${integrationLabel}, and set its notionId in docs/notion-alignment.json.`;
      items.push({
        id: target.id,
        title: target.title,
        objectType: target.objectType,
        notionId: target.notionId,
        status: 'pending_setup',
        message: `Entry "${target.id}" has no Notion ID yet (pending_setup).`,
        remediation,
      });
      errors.push({
        severity: 'error',
        code: 'live_pending_setup',
        path: target.id,
        message: `Entry "${target.id}" is still pending_setup and cannot be verified in Notion.`,
        remediation,
      });
      continue;
    }

    const endpoint =
      target.objectType === 'database'
        ? `https://api.notion.com/v1/databases/${normalizeNotionId(target.notionId)}`
        : `https://api.notion.com/v1/pages/${normalizeNotionId(target.notionId)}`;

    try {
      const response = await fetchFn(endpoint, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${options.token}`,
          'Notion-Version': notionVersion,
        },
      });

      if (response.status === 404) {
        const remediation = `Confirm "${target.title}" exists in ${manifest.workspace.name}, open "... → Connections", and grant read access to ${integrationLabel}.`;
        items.push({
          id: target.id,
          title: target.title,
          objectType: target.objectType,
          notionId: target.notionId,
          status: 'not_found',
          httpStatus: 404,
          message: `404 object_not_found for Notion ${target.objectType} ${target.notionId}.`,
          remediation,
        });
        errors.push({
          severity: 'error',
          code: 'notion_object_not_found',
          path: target.id,
          message: `Notion ${target.objectType} "${target.title}" (${target.notionId}) returned 404 object_not_found.`,
          remediation,
        });
        continue;
      }

      if (response.status === 401 || response.status === 403) {
        const remediation = `Check NOTION_TOKEN validity and confirm ${integrationLabel} has read access to "${manifest.hub.title}".`;
        items.push({
          id: target.id,
          title: target.title,
          objectType: target.objectType,
          notionId: target.notionId,
          status: 'unauthorized',
          httpStatus: response.status,
          message: `HTTP ${response.status} accessing Notion ${target.objectType} ${target.notionId}.`,
          remediation,
        });
        errors.push({
          severity: 'error',
          code: 'notion_unauthorized',
          path: target.id,
          message: `Permission denied (HTTP ${response.status}) for "${target.title}" (${target.notionId}).`,
          remediation,
        });
        continue;
      }

      if (!response.ok) {
        items.push({
          id: target.id,
          title: target.title,
          objectType: target.objectType,
          notionId: target.notionId,
          status: 'error',
          httpStatus: response.status,
          message: `Unexpected HTTP ${response.status} from Notion API.`,
        });
        errors.push({
          severity: 'error',
          code: 'notion_api_error',
          path: target.id,
          message: `Unexpected HTTP ${response.status} while checking "${target.title}".`,
        });
        continue;
      }

      const payload = (await response.json()) as { archived?: boolean; in_trash?: boolean };
      if (payload.archived || payload.in_trash) {
        const remediation = `Restore "${target.title}" in Notion, or mark it "archived" and register its replacement in docs/notion-alignment.json.`;
        items.push({
          id: target.id,
          title: target.title,
          objectType: target.objectType,
          notionId: target.notionId,
          status: 'archived',
          httpStatus: response.status,
          message: `Notion ${target.objectType} ${target.notionId} is archived or in trash.`,
          remediation,
        });
        errors.push({
          severity: 'error',
          code: 'notion_archived',
          path: target.id,
          message: `Notion ${target.objectType} "${target.title}" is archived or in trash.`,
          remediation,
        });
        continue;
      }

      if (target.lastReviewed && target.reviewIntervalDays && isValidIsoDate(target.lastReviewed)) {
        const reviewedMs = Date.parse(`${target.lastReviewed}T00:00:00Z`);
        const ageDays = Math.floor((now.getTime() - reviewedMs) / 86_400_000);
        if (ageDays > target.reviewIntervalDays) {
          warnings.push({
            severity: 'warning',
            code: 'stale_review_date',
            path: target.id,
            message: `Document "${target.id}" was last reviewed ${ageDays} days ago (limit: ${target.reviewIntervalDays} days).`,
            remediation: 'Review the Notion page against shipped code and update lastReviewed in docs/notion-alignment.json.',
          });
        }
      }

      items.push({
        id: target.id,
        title: target.title,
        objectType: target.objectType,
        notionId: target.notionId,
        status: 'ok',
        httpStatus: response.status,
        message: 'Accessible.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      items.push({
        id: target.id,
        title: target.title,
        objectType: target.objectType,
        notionId: target.notionId,
        status: 'error',
        message: `Network error: ${msg}`,
      });
      errors.push({
        severity: 'error',
        code: 'notion_network_error',
        path: target.id,
        message: `Failed to reach Notion API for "${target.title}": ${msg}`,
      });
    }
  }

  return { ok: errors.length === 0, items, errors, warnings };
}
