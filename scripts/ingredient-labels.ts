/**
 * Writes the rating and text the site gives to every ingredient name in the review list, for one copy of the source tree.
 *
 *   tsx --conditions=react-server scripts/ingredient-labels.ts <root> <names.json | -> <out.json>
 *
 * - <root> is the repository, or an older copy of its src/ (scripts/review-ingredients.ts unpacks the PR's base).
 *   Run it with <root> as the working directory, so "@/..." imports resolve inside that copy.
 * - "-" collects the names from <root>: the ingredient database, the translation table, the official lists
 *   (表示指定成分, 化粧品基準), tests/evals/ingredient-names.txt and tests/evals/ingredient-known-mistakes.jsonl.
 * - Free and offline: rules and database only, no AI.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { IngredientLabel } from '../src/lib/services/ingredient-audit';
import type { KnownIngredient } from '../src/lib/types';

/** The same limits as the names the site itself sends to Gemini (dynamic-ingredient-service.ts) */
const MAX_NAME_LENGTH = 60;

async function collectNames(root: string): Promise<string[]> {
  const load = (path: string) => import(join(root, 'src/lib', path));
  const { KNOWN_INGREDIENTS } = (await load('data/ingredients-db')) as { KNOWN_INGREDIENTS: KnownIngredient[] };
  const { INGREDIENT_CANON } = (await load('data/ingredient-canon')) as { INGREDIENT_CANON: string };
  const { parseCanon } = (await load('analyzer/canonical-ingredient')) as { parseCanon: (table: string) => { names: string[] }[] };
  const { DESIGNATED_INGREDIENTS } = (await load('data/labeling-designated-jp')) as { DESIGNATED_INGREDIENTS: { names: string[] }[] };
  const { COSMETIC_STANDARD } = (await load('data/cosmetic-standards-jp')) as { COSMETIC_STANDARD: { names: string[] }[] };
  const lines = (file: string) => {
    const path = join(root, 'tests/evals', file);
    return existsSync(path) ? readFileSync(path, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')) : [];
  };
  return [
    ...KNOWN_INGREDIENTS.flatMap((i) => i.aliases),
    ...parseCanon(INGREDIENT_CANON).flatMap((c) => c.names),
    // Official entries that stand for a range of substances (「〜及びその塩類」「〜に限る」) are not ingredient names
    ...DESIGNATED_INGREDIENTS.flatMap((d) => d.names).filter((n) => !/及び|塩類|限る|その他/.test(n)),
    ...COSMETIC_STANDARD.flatMap((s) => s.names),
    ...lines('ingredient-names.txt'),
    ...lines('ingredient-known-mistakes.jsonl').map((l) => (JSON.parse(l) as { name: string }).name),
  ];
}

async function main(): Promise<void> {
  const [rootArg, namesPath, outPath] = process.argv.slice(2);
  if (!rootArg || !namesPath || !outPath) throw new Error('usage: ingredient-labels.ts <root> <names.json | -> <out.json>');
  const root = resolve(rootArg);
  const { findMatchingKnownIngredient } = (await import(join(root, 'src/lib/analyzer/ingredient-match'))) as {
    findMatchingKnownIngredient: (name: string) => KnownIngredient | undefined;
  };
  const { generateIngredientExplanation, normalizeName } = (await import(join(root, 'src/lib/analyzer/ingredient-rules'))) as {
    generateIngredientExplanation: (name: string) => KnownIngredient;
    normalizeName: (name: string) => string;
  };
  const names = namesPath === '-' ? await collectNames(root) : (JSON.parse(readFileSync(namesPath, 'utf8')) as string[]);
  const labels = new Map<string, IngredientLabel>();
  for (const raw of names) {
    const name = raw.normalize('NFKC').trim();
    const key = normalizeName(name);
    if (!key || name.length > MAX_NAME_LENGTH || labels.has(key)) continue;
    const known = findMatchingKnownIngredient(name);
    const item = known ?? generateIngredientExplanation(name);
    labels.set(key, { name, risk: item.riskLevel, category: item.category, text: item.reasonJa, source: known ? 'db' : 'rule' });
  }
  writeFileSync(outPath, JSON.stringify([...labels.values()]));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
