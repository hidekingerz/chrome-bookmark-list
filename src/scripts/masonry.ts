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

  // 1 行ぶんの実際の高さ（px）。CSS では 1px だが、表示を拡大・縮小すると、倍率と画面の表示スケールの
  // 組み合わせによって、ちょうど 1px にならないことがある（表示スケール 100% の画面の 90% で約 0.99px）。
  // 1px と決めて行数を計算すると、背の高いカードほど高さが足りず、下のカードに重なる
  let rowHeight = 1;
  // rowHeight を測ったときの表示倍率。まだ測れていなければ null
  let measuredAtRatio: number | null = null;

  const setSpan = (card: HTMLElement, height: number, gap: number): void => {
    // 隠れているタブの中では高さが 0 になる。`span 0` は無効な値なので、1 行は確保する
    const rows = Math.max(1, Math.ceil((height + gap) / rowHeight));
    card.style.gridRowEnd = `span ${rows}`;
  };

  // 行の実際の高さを読む。行がまだ無いときと、隠れていて読めないときは null
  const readRowHeight = (): number | null => {
    const first = Number.parseFloat(
      getComputedStyle(container).gridTemplateRows
    );
    return first > 0 ? first : null;
  };

  // すべての子の高さを測って、行またぎを付ける。
  // 高さを全部読んでから書く（読み書きを交互にすると、カードの数だけレイアウトが走る）
  const applySpans = (): HTMLElement[] => {
    const gap = readGap();
    const cards = Array.from(container.children) as HTMLElement[];
    const heights = cards.map((card) => card.getBoundingClientRect().height);
    const write = (): void => {
      cards.forEach((card, index) => {
        setSpan(card, heights[index], gap);
      });
    };
    write();
    // 表示倍率が変わっていたら、行の実際の高さを測り直す。変わっていれば、行数を計算し直す
    if (measuredAtRatio !== window.devicePixelRatio) {
      const measured = readRowHeight();
      if (measured !== null) {
        measuredAtRatio = window.devicePixelRatio;
        if (measured !== rowHeight) {
          rowHeight = measured;
          write();
        }
      }
    }
    return cards;
  };

  const resizeObserver = new ResizeObserver((entries) => {
    if (measuredAtRatio !== window.devicePixelRatio) {
      applySpans();
      return;
    }
    const gap = readGap();
    for (const entry of entries) {
      setSpan(
        entry.target as HTMLElement,
        entry.borderBoxSize[0].blockSize,
        gap
      );
    }
  });

  // 描いた直後に同期で測る。ResizeObserver の通知を待つと、カードが重なった状態が 1 フレーム出る
  const layoutChildren = (): void => {
    resizeObserver.disconnect();
    for (const card of applySpans()) {
      resizeObserver.observe(card);
    }
  };

  // 再描画でカードが入れ替わるたびに、新しいカードを測って見張り直す
  new MutationObserver(layoutChildren).observe(container, { childList: true });
  // 表示の拡大・縮小では、カードの大きさが変わらないことがある。そのときも行の高さを測り直す
  window.addEventListener('resize', () => {
    if (measuredAtRatio !== window.devicePixelRatio) {
      applySpans();
    }
  });
  container.classList.add('is-masonry');
  layoutChildren();
}
