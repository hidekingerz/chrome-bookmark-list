/**
 * ブックマークのカードを、段を作らずに上へ詰めて並べる（メーソンリー）。
 *
 * CSS（`.bookmark-container.is-masonry`）が grid の行を 1px にし、空いている列から順に詰める。
 * ここでは、カードごとに「高さ + カードの間隔」の分だけ行をまたがせ、高さが変わるたびに測り直す。
 * CSS の grid-lanes（`display: grid-lanes`）が対象の Chrome で使えるようになったら、置き換えられる。
 */
export function setupMasonry(container: HTMLElement): void {
  // カードの間隔は CSS の column-gap と揃える（行の間隔は CSS で 0 にして、またぐ行数に含める）
  const readGap = (): number =>
    Number.parseFloat(getComputedStyle(container).columnGap) || 0;
  const setSpan = (card: HTMLElement, height: number, gap: number): void => {
    // 隠れているタブの中では高さが 0 になる。`span 0` は無効な値なので、1 行は確保する
    card.style.gridRowEnd = `span ${Math.max(1, Math.ceil(height + gap))}`;
  };

  const resizeObserver = new ResizeObserver((entries) => {
    const gap = readGap();
    for (const entry of entries) {
      setSpan(
        entry.target as HTMLElement,
        entry.borderBoxSize[0].blockSize,
        gap
      );
    }
  });

  const layoutChildren = (): void => {
    resizeObserver.disconnect();
    const gap = readGap();
    const cards = Array.from(container.children) as HTMLElement[];
    // 描いた直後に同期で測る。ResizeObserver の通知を待つと、カードが重なった状態が 1 フレーム出る。
    // 高さを全部読んでから書く（読み書きを交互にすると、カードの数だけレイアウトが走る）
    const heights = cards.map((card) => card.getBoundingClientRect().height);
    cards.forEach((card, index) => {
      setSpan(card, heights[index], gap);
      resizeObserver.observe(card);
    });
  };

  // 再描画でカードが入れ替わるたびに、新しいカードを測って見張り直す
  new MutationObserver(layoutChildren).observe(container, { childList: true });
  container.classList.add('is-masonry');
  layoutChildren();
}
