import { normalizeIngredientName } from '../utils/ingredient-name';
import { canonicalIngredientByName } from './canonical-ingredient';

/**
 * 英語（ラテン文字）の項目が、1つの INCI 名か、空白で区切った成分の一覧か。
 * INCI 名は1成分でも空白を含むので、対訳にある名前が2つ以上並ぶか、植物の名前の形をしていない長い項目だけを一覧とみなす
 */

/** 植物の部位。「Flower/Leaf/Stem」のように「/」でつなぐこともある */
const PART =
  '(?:Seed|Peel|Fruit|Leaf|Flower|Root|Kernel|Bark|Stem|Wood|Bud|Bran|Germ|Nut|Rhizome|Branch|Twig|Needle|Cone|Berry|Pulp|Sprout|Herb|Shell|Husk|Skin|Bulb|Tuber|Sap|Pollen|Petal|Callus|Cell|Shoot|Hull|Rind|Meristem|Aerial|Parts?|Whole|Plant|Pericarp|Fruiting|Body|Flowering|Tops?|Essential)';
/** 植物からできたもの。1成分の名前はこの語で終わる */
const FORM =
  '(?:Oil|Extract|Butter|Water|Juice|Wax|Powder|Unsaponifiables|Ferment|Filtrate|Lysate|Sterols|Protein|Starch|Flour|Meal|Resin|Gum|Distillate|Culture|Glycerides|Esters)';
const DESCRIPTOR = `(?:${PART}(?:/${PART})*|${FORM})`;
const DESCRIPTOR_WORD = new RegExp(`^${DESCRIPTOR}$`, 'i');

/** 「Lactobacillus/Glycine Soja (Soybean) Seed Extract Ferment Filtrate」のように、植物の名前の前に付く発酵の菌 */
const FERMENT_PREFIX = '(?:Lactobacillus|Saccharomyces|Bacillus|Bifida|Leuconostoc|Aspergillus)/';

/** 「属 種（変種・「var. 〜」）（英語の通称） 部位… 形」：「Citrus Aurantium Bergamia (Bergamot) Fruit Oil」。雑種は種名の前に「×」が付く */
const BOTANICAL_NAME = new RegExp(
  `^(?:(?:Hydrolyzed|Hydrogenated|Organic) )?(?:${FERMENT_PREFIX})?([a-z.-]+(?: ×)?(?: [a-z.-]+){1,2}(?: var\\.? [a-z.-]+)?)(?: ?\\([^()]*\\))?(?: ${DESCRIPTOR})* ${FORM}(?: ?\\([^()]*\\))?$`,
  'i'
);
/** 属名には無い、化学の名前の語尾と塩の名前。種名は「Pogostemon Cablin」のように同じ語尾があるので見ない（「Adenosine Vitis Vinifera (Grape) Seed Oil」は2成分） */
const CHEMICAL_WORD =
  /(?:ine|in|ol|ate|ide|one|ose|ane|ene|yl|acid|gum|polymer|paraben)$|^(?:sodium|potassium|calcium|magnesium|disodium|ammonium)$/i;

/** 化学の語尾が無い、属名ではない成分名（「Honey Citrus Limon (Lemon) Fruit Extract」は2成分） */
const NOT_GENUS = /^(?:collagen|honey|propolis|caviar|pullulan|phytosterols|ceramides|peptides|placenta|chitosan|(?:beta-)?glucan|dextran)$/i;

/** これ以上の語が並び、1つの植物の名前の形でもない項目は、一覧とみなす */
const MAX_NAME_WORDS = 6;

/** 前後の語とつながって別の成分名になる語（「Silica Dimethicone Silylate」「Dimethicone PEG-8 Beeswax」「Sunflower Seed Oil Sorbitol Esters」）。単独の成分として数えない */
const JOINS_PREVIOUS = /^(?:Silylate|Esters|(?:Cross|Co)polymer)$/i;
const JOINS_NEXT = /^(?:PEG|PPG|Polyglyceryl)-\d+$/i;

/** 対訳の英語の名前の語の数の上限（いちばん長いもので7語ほど。「/」を空けて書く表記の分も見る） */
const MAX_CANON_WORDS = 12;

/** 対訳の名前が2つ並ぶが、1成分の名前 */
const COMPOUND_NAME = /^Dimethiconol (?:Arginine|Beeswax)$/i;

const wordsOf = (text: string) => text.split(/\s+/).filter(Boolean);

/** 対訳にある成分の名前を、長いものから順に探した ID。「Glycine Soja」「Glycine Max」（ダイズの学名）はグリシンではない */
function canonicalNamesIn(words: string[]): Set<string> {
  const ids = new Set<string>();
  for (let start = 0; start < words.length; ) {
    let next = start + 1;
    for (let end = Math.min(words.length, start + MAX_CANON_WORDS); end > start; end--) {
      // 「Green Tea Water」の Tea は、TEA（トリエタノールアミン）ではない
      if (end === start + 1 && /^tea$/i.test(words[start])) continue;
      const found = canonicalIngredientByName(normalizeIngredientName(words.slice(start, end).join(' ')));
      if (!found) continue;
      const isSoy = end === start + 1 && /^glycine$/i.test(words[start]) && /^(?:soja|max)$/i.test(words[end] ?? '');
      if (!isSoy && !JOINS_PREVIOUS.test(words[end] ?? '') && !JOINS_NEXT.test(words[start - 1] ?? '')) ids.add(found.id);
      next = end;
      break;
    }
    start = next;
  }
  return ids;
}

function isBotanicalName(item: string): boolean {
  const latin = BOTANICAL_NAME.exec(item)?.[1].split(' ');
  if (!latin) return false;
  if (latin.some((word) => DESCRIPTOR_WORD.test(word))) return false;
  // 前に別の成分が付いていれば（「Glycerin Rosa Canina (Rose Hip) Fruit Oil」）、1つの名前ではない
  const [genus, ...epithets] = latin;
  if (epithets.some((word) => canonicalIngredientByName(normalizeIngredientName(word)))) return false;
  if (NOT_GENUS.test(genus)) return false;
  return /^glycine$/i.test(genus) || !(CHEMICAL_WORD.test(genus) || canonicalIngredientByName(normalizeIngredientName(genus)));
}

/** 空白で区切った英語の成分の一覧らしいか */
export function looksLikeLatinList(item: string): boolean {
  // 括弧の中は言い換え（「Alcohol Denat. (SD Alcohol 40-B)」）なので、数えない
  const words = wordsOf(item.replace(/\([^()]*\)/g, ' '));
  if (COMPOUND_NAME.test(words.join(' '))) return false;
  if (canonicalNamesIn(words).size >= 2) return true;
  // 「〜Oil」「〜Extract」の後に別の名前が続き、また「〜Oil」「〜Extract」で終われば一覧（韓国語の「〜추출물」と同じ考え方）
  const endings = words.filter((w, i) => i > 0 && /^(?:Oil|Extract)$/i.test(w) && !DESCRIPTOR_WORD.test(words[i + 1] ?? '')).length;
  if (endings >= 2) return true;
  const all = wordsOf(item);
  return all.length >= MAX_NAME_WORDS && !isBotanicalName(all.join(' '));
}
