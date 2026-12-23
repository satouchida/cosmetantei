import { Product } from '../types';

/** キャッシュの中の1つの製品。rank が小さいほど先頭に近い（元からある製品は 0, 1, 2…、足した製品は -1, -2…） */
export interface CacheSlot {
  readonly product: Product;
  readonly rank: number;
  live: boolean;
}

/** 商品名とブランドの組の索引のキー（改行などを含む名前でも、別の組と同じキーにならない） */
const nameKey = (p: Product): string => JSON.stringify([p.brand, p.name]);

function push(index: Map<string, CacheSlot[]>, key: string, slot: CacheSlot): void {
  const list = index.get(key);
  if (list) list.push(slot);
  else index.set(key, [slot]);
}

/** いちばん先頭に近い、まだ外していない製品 */
function first(...lists: (CacheSlot[] | undefined)[]): CacheSlot | undefined {
  let best: CacheSlot | undefined;
  for (const list of lists) {
    for (const slot of list ?? []) {
      if (slot.live && (!best || slot.rank < best.rank)) best = slot;
    }
  }
  return best;
}

/**
 * メモリのキャッシュ（配列）への、まとめての変更。保存した製品の一覧の読み込みで、製品ごとに配列を探して splice・unshift
 * する代わりに、最初に id・バーコード・商品名とブランドの索引を作り、外す・先頭に足すを記録して、最後に一度だけ配列を書き直す
 * （300 件の読み込みが、Workers の CPU 時間の上限 10ms に近づかないように）。
 * 探し方・並びは、配列をそのまま変えたときと同じ：足した製品は新しいものほど先頭、外した製品は探しても当たらない、
 * 上限を超えたら末尾から外す。同じ製品かの決まり（cosmetics-db.ts の isSameProduct）は firstSame がそのまま写す。
 * 変更の途中で await しない（ほかのリクエストが同じ配列を変えないうちに commit する）
 */
export class CacheBatch {
  private readonly byId = new Map<string, CacheSlot[]>();
  private readonly byBarcode = new Map<string, CacheSlot[]>();
  private readonly byName = new Map<string, CacheSlot[]>();
  private readonly original: CacheSlot[];
  private readonly added: CacheSlot[] = [];
  private liveCount: number;
  /** 上限を超えたときに外す、元からある製品の末尾の位置（その後ろはもう外した） */
  private tail: number;
  /** 元からある製品をすべて外した後に外す、足した製品の位置（古いものから） */
  private addedTail = 0;
  private changed = false;

  constructor(
    private readonly cache: Product[],
    private readonly max: number
  ) {
    this.original = cache.map((product, rank) => this.index({ product, rank, live: true }));
    this.liveCount = cache.length;
    this.tail = cache.length - 1;
  }

  private index(slot: CacheSlot): CacheSlot {
    const p = slot.product;
    push(this.byId, p.id, slot);
    if (p.barcode) push(this.byBarcode, p.barcode, slot);
    push(this.byName, nameKey(p), slot);
    return slot;
  }

  /** この id のいちばん先頭に近い製品（RUNTIME_CACHE.find((p) => p.id === id) と同じ） */
  firstWithId(id: string): CacheSlot | undefined {
    return first(this.byId.get(id));
  }

  /** product と同じ製品（id・バーコード・商品名とブランドのどれかが同じ）のいちばん先頭に近いもの */
  firstSame(product: Product): CacheSlot | undefined {
    return first(
      this.byId.get(product.id),
      product.barcode ? this.byBarcode.get(product.barcode) : undefined,
      this.byName.get(nameKey(product))
    );
  }

  /**
   * product とバーコードか商品名とブランドが同じ、Open Beauty Facts の製品があるか（rememberVerifiedProducts の obfKeys と同じ照合。
   * 呼ぶ側は、同じ id の製品が無いことを確かめてから呼ぶ）
   */
  hasOpenBeautyFactsMatch(product: Product): boolean {
    const isObf = (slot: CacheSlot) => slot.live && slot.product.ingredientSource === 'open_beauty_facts';
    return (
      (!!product.barcode && (this.byBarcode.get(product.barcode) ?? []).some(isObf)) ||
      (this.byName.get(nameKey(product)) ?? []).some(isObf)
    );
  }

  /** 外す（探して当たった、まだ外していない製品だけを渡す） */
  remove(slot: CacheSlot): void {
    slot.live = false;
    this.liveCount--;
    this.changed = true;
  }

  /** 先頭に足す。上限を超えたら末尾から外す（unshift の後に length を上限に切るのと同じ） */
  insertAtHead(product: Product): void {
    this.added.push(this.index({ product, rank: -(this.added.length + 1), live: true }));
    this.liveCount++;
    this.changed = true;
    while (this.liveCount > this.max) this.remove(this.lastLive());
  }

  private lastLive(): CacheSlot {
    while (this.tail >= 0 && !this.original[this.tail].live) this.tail--;
    if (this.tail >= 0) return this.original[this.tail];
    while (!this.added[this.addedTail].live) this.addedTail++;
    return this.added[this.addedTail];
  }

  /** 配列を書き直す（同じ配列のまま。COSMETICS_DATABASE は同じ配列を指す） */
  commit(): void {
    if (!this.changed) return;
    const next: Product[] = [];
    for (let i = this.added.length - 1; i >= 0; i--) if (this.added[i].live) next.push(this.added[i].product);
    for (const slot of this.original) if (slot.live) next.push(slot.product);
    this.cache.splice(0, this.cache.length, ...next);
    this.changed = false;
  }
}
