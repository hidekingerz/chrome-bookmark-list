// 外部仕様「レイアウト」。ブックマークのカードは、段を作らずに空いている列から上へ詰める。
// ここで確かめるのは、カードがまたぐ行数（(高さ + 間隔) ÷ 行の実際の高さ）を決める部分。
// 実際に詰まって並ぶこと・重ならないことは、レイアウトをする実ブラウザで確かめる。
import { Window } from 'happy-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupMasonry } from '../src/scripts/masonry';
import { FakeResizeObserver } from './helpers/fake-resize-observer';

describe('setupMasonry', () => {
  let dom: Window;
  let container: HTMLElement;
  // レイアウトをしない DOM なので、計算後のスタイルと要素の高さは、テストが決めた値を返す
  let computed: { columnGap: string; gridTemplateRows: string };
  const heights = new WeakMap<Element, number>();

  function element(height: number, className = ''): HTMLElement {
    const el = dom.document.createElement('div') as unknown as HTMLElement;
    el.className = className;
    heights.set(el, height);
    el.getBoundingClientRect = () => ({ height: heights.get(el) }) as DOMRect;
    return el;
  }

  /** 要素の高さが変わったことにする（測った値と、ResizeObserver の通知の両方） */
  function resize(el: HTMLElement, height: number): void {
    heights.set(el, height);
    for (const observer of FakeResizeObserver.instances) {
      observer.notify(el, height);
    }
  }

  const watched = (el: Element): boolean =>
    FakeResizeObserver.instances.some((observer) => observer.targets.has(el));

  function setRatio(ratio: number): void {
    Object.defineProperty(window, 'devicePixelRatio', {
      value: ratio,
      configurable: true,
      writable: true,
    });
  }

  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

  beforeEach(() => {
    dom = new Window();
    FakeResizeObserver.reset();
    computed = { columnGap: '25px', gridTemplateRows: '1px 1px 1px' };
    setRatio(1);
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    vi.stubGlobal('MutationObserver', dom.MutationObserver);
    vi.stubGlobal('getComputedStyle', () => computed);
    container = dom.document.createElement('div') as unknown as HTMLElement;
    dom.document.body.appendChild(container as unknown as never);
  });

  afterEach(() => {
    setRatio(1);
    vi.unstubAllGlobals();
  });

  it('最初からあるカードに、高さ + 間隔の分の行またぎを付ける（端数は切り上げ）', () => {
    const a = element(100.2);
    const b = element(50);
    container.append(a, b);

    setupMasonry(container);

    expect(container.classList.contains('is-masonry')).toBe(true);
    expect(a.style.gridRowEnd).toBe('span 126');
    expect(b.style.gridRowEnd).toBe('span 75');
  });

  it('カードの高さが変わったら、行またぎを付け直す', () => {
    const a = element(100);
    container.append(a);
    setupMasonry(container);

    resize(a, 300);

    expect(a.style.gridRowEnd).toBe('span 325');
  });

  it('カードが描き直されたら、新しいカードをすぐに測り、古いカードは見張らない', async () => {
    const old = element(100);
    container.append(old);
    setupMasonry(container);

    const fresh = element(40);
    container.replaceChildren(fresh);
    await tick();

    expect(fresh.style.gridRowEnd).toBe('span 65');
    expect(watched(fresh)).toBe(true);
    expect(watched(old)).toBe(false);
  });

  it('「見つかりませんでした」の表示にも行またぎを付ける', async () => {
    setupMasonry(container);

    const message = element(145, 'no-results');
    container.replaceChildren(message);
    await tick();

    expect(message.style.gridRowEnd).toBe('span 170');
  });

  it('高さも間隔も 0 のときは、1 行だけまたぐ（span 0 は無効な値）', () => {
    computed.columnGap = '';
    const hidden = element(0);
    container.append(hidden);

    setupMasonry(container);

    expect(hidden.style.gridRowEnd).toBe('span 1');
  });

  it('間隔が指定されていなければ、高さだけでまたぐ', () => {
    computed.columnGap = '';
    const a = element(80);
    container.append(a);

    setupMasonry(container);

    expect(a.style.gridRowEnd).toBe('span 80');
  });

  describe('行の実際の高さが 1px でないとき（表示の拡大・縮小）', () => {
    it('行の実際の高さで割った行数をまたぐ', () => {
      computed.gridTemplateRows = '0.5px 0.5px 0.5px';
      const a = element(100);
      container.append(a);

      setupMasonry(container);

      // (100 + 25) ÷ 0.5
      expect(a.style.gridRowEnd).toBe('span 250');
    });

    it('表示倍率が変わったら、行の高さを測り直して行またぎを付け直す', () => {
      const a = element(100);
      container.append(a);
      setupMasonry(container);
      expect(a.style.gridRowEnd).toBe('span 125');

      setRatio(0.9);
      computed.gridTemplateRows = '0.9px 0.9px';
      window.dispatchEvent(new Event('resize'));

      // (100 + 25) ÷ 0.9 = 138.9 を切り上げ
      expect(a.style.gridRowEnd).toBe('span 139');
    });

    it('表示倍率が同じなら、ウィンドウの大きさが変わっても行の高さを測り直さない', () => {
      const a = element(100);
      container.append(a);
      setupMasonry(container);

      computed.gridTemplateRows = '0.5px 0.5px';
      window.dispatchEvent(new Event('resize'));

      expect(a.style.gridRowEnd).toBe('span 125');
    });

    it('行の高さを読めない間は 1px として計算し、カードの大きさが変わったときに測り直す', () => {
      // 隠れているタブの中では、行の高さを読めない
      computed.gridTemplateRows = 'none';
      const a = element(100);
      container.append(a);
      setupMasonry(container);
      expect(a.style.gridRowEnd).toBe('span 125');

      computed.gridTemplateRows = '0.5px 0.5px';
      resize(a, 100);

      expect(a.style.gridRowEnd).toBe('span 250');
    });

    it('行の高さが 0 と読めたときは、その値を使わずに 1px として計算する', () => {
      computed.gridTemplateRows = '0px 0px';
      const a = element(100);
      container.append(a);

      setupMasonry(container);

      expect(a.style.gridRowEnd).toBe('span 125');
    });
  });
});
