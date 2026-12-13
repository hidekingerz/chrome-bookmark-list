// 外部仕様 §11「レイアウト」。ブックマークのカードは、段を作らずに空いている列から上へ詰める。
// ここで確かめるのは、カードがまたぐ行数（高さ + 間隔）を決める部分。
// 実際に詰まって並ぶこと・重ならないことは、レイアウトをする実ブラウザで確かめる。
import { Window } from 'happy-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupMasonry } from '../src/scripts/masonry';
import { FakeResizeObserver } from './helpers/fake-resize-observer';

describe('setupMasonry', () => {
  let window: Window;
  let container: HTMLElement;

  /** レイアウトをしない DOM なので、高さを決めたカードを作る */
  function card(height: number): HTMLElement {
    const el = window.document.createElement('div') as unknown as HTMLElement;
    el.getBoundingClientRect = () => ({ height }) as DOMRect;
    return el;
  }

  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  const observer = () => FakeResizeObserver.instances[0];

  beforeEach(() => {
    window = new Window();
    FakeResizeObserver.reset();
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    vi.stubGlobal('MutationObserver', window.MutationObserver);
    vi.stubGlobal('getComputedStyle', window.getComputedStyle.bind(window));
    container = window.document.createElement('div') as unknown as HTMLElement;
    container.style.columnGap = '25px';
    window.document.body.appendChild(container as unknown as never);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('最初からあるカードに、高さ + 間隔の分の行またぎを付ける（端数は切り上げ）', () => {
    const a = card(100.2);
    const b = card(50);
    container.append(a, b);

    setupMasonry(container);

    expect(container.classList.contains('is-masonry')).toBe(true);
    expect(a.style.gridRowEnd).toBe('span 126');
    expect(b.style.gridRowEnd).toBe('span 75');
  });

  it('カードの高さが変わったら、行またぎを付け直す', () => {
    const a = card(100);
    container.append(a);
    setupMasonry(container);

    observer().notify(a, 300);

    expect(a.style.gridRowEnd).toBe('span 325');
  });

  it('カードが描き直されたら、新しいカードをすぐに測り、古いカードは見張らない', async () => {
    const old = card(100);
    container.append(old);
    setupMasonry(container);

    const fresh = card(40);
    container.replaceChildren(fresh);
    await tick();

    expect(fresh.style.gridRowEnd).toBe('span 65');
    expect(observer().targets.has(fresh)).toBe(true);
    expect(observer().targets.has(old)).toBe(false);
  });

  it('カード以外の子（「見つかりませんでした」など）にも行またぎを付ける', async () => {
    setupMasonry(container);

    const message = card(145);
    container.replaceChildren(message);
    await tick();

    expect(message.style.gridRowEnd).toBe('span 170');
  });

  it('高さも間隔も 0 のときは、1 行だけまたぐ（span 0 は無効な値）', () => {
    container.style.columnGap = '';
    const hidden = card(0);
    container.append(hidden);

    setupMasonry(container);

    expect(hidden.style.gridRowEnd).toBe('span 1');
  });

  it('間隔が指定されていなければ、高さだけでまたぐ', () => {
    container.style.columnGap = '';
    const a = card(80);
    container.append(a);

    setupMasonry(container);

    expect(a.style.gridRowEnd).toBe('span 80');
  });
});
