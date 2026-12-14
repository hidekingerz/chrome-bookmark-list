/**
 * ResizeObserver の代役。テストの DOM（jsdom / happy-dom）はレイアウトをしないので、
 * 「高さが変わった」という通知をテストから起こせるようにする。
 */
export class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];

  readonly targets = new Set<Element>();

  constructor(private readonly callback: ResizeObserverCallback) {
    FakeResizeObserver.instances.push(this);
  }

  observe(target: Element): void {
    this.targets.add(target);
  }

  unobserve(target: Element): void {
    this.targets.delete(target);
  }

  disconnect(): void {
    this.targets.clear();
  }

  /** 見張っている要素の高さが変わったことにする。見張っていない要素なら何もしない */
  notify(target: Element, height: number): void {
    if (!this.targets.has(target)) return;
    const entry = {
      target,
      borderBoxSize: [{ blockSize: height, inlineSize: 0 }],
    } as unknown as ResizeObserverEntry;
    this.callback([entry], this as unknown as ResizeObserver);
  }

  static reset(): void {
    FakeResizeObserver.instances = [];
  }
}
