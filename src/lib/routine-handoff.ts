import { Product } from './types';
import { UsableEntry } from './usable-products';
import { isSampleProduct } from './sample-routine';
import { encodeShareLink, excludedCount, hasPersistableProducts, RoutineSnapshot } from './routine-share';

/**
 * 書き出す2つのリスト（画像での保存と、アプリ内ブラウザから Safari・Chrome へ移すリンクで同じもの）。
 * サンプル（sample_・sessionOnly）は書き出さない（読み込むと保存されてしまう。画像では「保存しない製品」とも数えない）
 */
export function exportableSnapshot(badProducts: Product[], usable: UsableEntry[]): RoutineSnapshot {
  return {
    badProducts: badProducts.filter((p) => !isSampleProduct(p)),
    usable: usable.filter((e) => !e.sessionOnly && !isSampleProduct(e.product)),
  };
}

/**
 * アプリ内ブラウザから Safari・Chrome へリストを移す方法。
 * - empty：コスメが無い（サンプルだけも。ブラウザで開き直すだけ）
 * - non_catalog_only：コスメはあるが、移せる製品が1つもない。画像（見た目だけ）を残してから、ブラウザで開き直す
 * - link：共有のリンク（#r=…）。開くと 2つのリストを読み込める（useRoutineTransfer）
 * - image：リンクに入りきらない（tooLarge）か、このブラウザでリンクを作れない。画像で保存して、移った先で読み込む
 * excluded は、移せない製品（入力した成分表示・お店の商品説明から読んだ製品）の数。サンプルは数えない
 */
export type RoutineHandoff =
  | { kind: 'empty' }
  | { kind: 'non_catalog_only'; excluded: number }
  | { kind: 'link'; url: string; excluded: number }
  | { kind: 'image'; tooLarge: boolean; excluded: number };

export async function routineHandoff(lists: RoutineSnapshot): Promise<RoutineHandoff> {
  // excludedCount はサンプルも数えるので、先に外す
  const snapshot = exportableSnapshot(lists.badProducts, lists.usable);
  const excluded = excludedCount(snapshot);
  if (!hasPersistableProducts(snapshot)) return excluded > 0 ? { kind: 'non_catalog_only', excluded } : { kind: 'empty' };
  try {
    const url = await encodeShareLink(snapshot);
    return url ? { kind: 'link', url, excluded } : { kind: 'image', tooLarge: true, excluded };
  } catch {
    // 圧縮（CompressionStream）の無い古いブラウザ
    return { kind: 'image', tooLarge: false, excluded };
  }
}
