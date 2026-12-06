import { JSDOM } from 'jsdom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CalendarHistoryPanel } from '../src/components/CalendarHistoryPanel/CalendarHistoryPanel';
import { getFavicon } from '../src/scripts/utils';

// モック（escapeHtml など他のユーティリティは本物を使い、getFaviconのみモック）
vi.mock('../src/scripts/utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/scripts/utils')>();
  return {
    ...actual,
    getFavicon: vi.fn(),
  };
});

const mockGetFavicon = vi.mocked(getFavicon);

describe('CalendarHistoryPanel', () => {
  let panel: CalendarHistoryPanel;
  let dom: JSDOM;
  let document: Document;
  let container: HTMLElement;

  beforeEach(() => {
    dom = new JSDOM(
      `
      <!DOCTYPE html>
      <html>
        <head><title>Test</title></head>
        <body>
          <section id="tab-panel-calendar"></section>
        </body>
      </html>
    `,
      {
        url: 'http://localhost',
        pretendToBeVisual: true,
      }
    );

    document = dom.window.document;

    Object.defineProperty(globalThis, 'document', {
      value: document,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(globalThis, 'Event', {
      value: dom.window.Event,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(globalThis, 'MouseEvent', {
      value: dom.window.MouseEvent,
      writable: true,
      configurable: true,
    });

    // Chrome API のモック
    globalThis.chrome = {
      history: { search: vi.fn() },
      tabs: { create: vi.fn() },
    } as unknown as typeof chrome;

    vi.clearAllMocks();

    mockGetFavicon.mockResolvedValue('data:image/png;base64,test');
    vi.mocked(chrome.history.search).mockResolvedValue([]);

    container = document.getElementById('tab-panel-calendar') as HTMLElement;
  });

  afterEach(() => {
    dom.window.close();
    vi.clearAllMocks();
  });

  describe('初期化', () => {
    it('コンテナ内にカレンダーと検索バーが構築される', () => {
      panel = new CalendarHistoryPanel(container);

      expect(container.classList.contains('calendar-history-panel')).toBe(true);
      expect(
        container.querySelector('.calendar-history-search-input')
      ).toBeTruthy();
      expect(container.querySelector('.calendar-view')).toBeTruthy();
      expect(container.querySelector('.history-timeline')).toBeTruthy();
    });

    it('検索バーが正しいプレースホルダーを持つ', () => {
      panel = new CalendarHistoryPanel(container);

      const searchInput = container.querySelector(
        '.calendar-history-search-input'
      );
      expect(searchInput?.getAttribute('placeholder')).toBe('履歴を検索...');
    });
  });

  describe('カレンダー表示', () => {
    beforeEach(() => {
      panel = new CalendarHistoryPanel(container);
    });

    it('activate でカレンダーが正しく表示される', async () => {
      await panel.activate();

      const monthYear = container.querySelector('.calendar-month-year');
      expect(monthYear?.textContent).toMatch(/\d{4}年 \d{1,2}月/);

      const weekdays = container.querySelectorAll('.calendar-weekday');
      expect(weekdays).toHaveLength(7);
      expect(weekdays[0].textContent).toBe('日');
      expect(weekdays[6].textContent).toBe('土');

      const days = container.querySelectorAll('.calendar-day');
      expect(days.length).toBeGreaterThan(0);
    });

    it('前月ボタンで月が切り替わる', async () => {
      await panel.activate();

      const before = container.querySelector(
        '.calendar-month-year'
      )?.textContent;

      const prevBtn = container.querySelector('.prev-month') as HTMLElement;
      prevBtn.click();
      await new Promise((resolve) => setTimeout(resolve, 100));

      const after = container.querySelector(
        '.calendar-month-year'
      )?.textContent;
      expect(before).not.toBe(after);
    });

    it('次月ボタンで月が切り替わる', async () => {
      await panel.activate();

      const before = container.querySelector(
        '.calendar-month-year'
      )?.textContent;

      const nextBtn = container.querySelector('.next-month') as HTMLElement;
      nextBtn.click();
      await new Promise((resolve) => setTimeout(resolve, 100));

      const after = container.querySelector(
        '.calendar-month-year'
      )?.textContent;
      expect(before).not.toBe(after);
    });
  });

  describe('日付選択とタイムライン', () => {
    beforeEach(() => {
      panel = new CalendarHistoryPanel(container);
    });

    it('日付選択で選択状態が変わる', async () => {
      await panel.activate();

      const days = container.querySelectorAll(
        '.calendar-day:not(.other-month)'
      );
      if (days.length === 0) return;

      (days[0] as HTMLElement).click();

      const updated = container.querySelectorAll(
        '.calendar-day:not(.other-month)'
      );
      expect((updated[0] as HTMLElement).classList.contains('selected')).toBe(
        true
      );
    });

    it('履歴がない日付を選択すると適切なメッセージが表示される', async () => {
      vi.mocked(chrome.history.search).mockResolvedValue([]);
      await panel.activate();

      const days = container.querySelectorAll(
        '.calendar-day:not(.other-month)'
      );
      if (days.length === 0) return;

      (days[0] as HTMLElement).click();

      const placeholder = container.querySelector('.timeline-placeholder');
      expect(placeholder?.textContent).toBe('この日の履歴はありません');
    });

    it('履歴がある日付を選択するとタイムラインが表示される', async () => {
      const testDate = new Date();
      testDate.setHours(10, 30, 0, 0);

      vi.mocked(chrome.history.search).mockResolvedValue([
        {
          id: '1',
          url: 'https://example.com',
          title: 'Example Site',
          lastVisitTime: testDate.getTime(),
          visitCount: 5,
          typedCount: 2,
        },
      ]);

      await panel.activate();

      const todayElement = container.querySelector('.calendar-day.today');
      if (!todayElement) return;
      (todayElement as HTMLElement).click();

      const hourGroups = container.querySelectorAll('.timeline-hour-group');
      expect(hourGroups.length).toBeGreaterThan(0);
    });
  });

  describe('キーボード操作', () => {
    // 2026年12月は 1 日が火曜日。今日を 16 日（水）に固定する
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2026, 11, 16, 12, 0, 0));
      panel = new CalendarHistoryPanel(container);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    const day = (d: number) =>
      container.querySelector<HTMLElement>(
        `.calendar-day[data-date="2026-12-${String(d).padStart(2, '0')}"]`
      ) as HTMLElement;
    const focusedDate = () =>
      (document.activeElement as HTMLElement | null)?.getAttribute('data-date');
    const press = (key: string) => {
      const event = new dom.window.KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
      });
      document.activeElement?.dispatchEvent(event);
      return event;
    };
    const tabStops = () =>
      Array.from(
        container.querySelectorAll('.calendar-days [tabindex="0"]')
      ).map((el) => el.getAttribute('data-date'));

    it('今月の日付はボタンで、読み上げ用の名前に日付と履歴の件数が入る', async () => {
      vi.mocked(chrome.history.search).mockResolvedValue([
        {
          id: '1',
          url: 'https://example.com',
          title: 'Example',
          lastVisitTime: new Date(2026, 11, 16, 9, 0).getTime(),
          visitCount: 1,
          typedCount: 0,
        },
      ]);
      await panel.activate();

      expect(day(16).tagName).toBe('BUTTON');
      expect(day(16).getAttribute('aria-label')).toBe('12月16日 履歴1件');
      expect(day(16).getAttribute('aria-current')).toBe('date');
      expect(day(17).getAttribute('aria-label')).toBe('12月17日 履歴なし');
      expect(day(17).hasAttribute('aria-current')).toBe(false);
      // 前月・次月の日付は押せない
      expect(
        container.querySelector('.calendar-day.other-month')?.tagName
      ).toBe('DIV');
    });

    it('Tab で止まるのは 1 日だけで、初めは今日、選んだ後は選んだ日になる', async () => {
      await panel.activate();
      expect(tabStops()).toEqual(['2026-12-16']);

      day(10).click();

      expect(tabStops()).toEqual(['2026-12-10']);
      expect(day(10).getAttribute('aria-pressed')).toBe('true');
      expect(day(16).getAttribute('aria-pressed')).toBe('false');
    });

    it('今日も選んだ日もない月では、1 日に Tab で止まる', async () => {
      await panel.activate();
      (container.querySelector('.prev-month') as HTMLElement).click();
      await vi.waitFor(() =>
        expect(
          container.querySelector('.calendar-month-year')?.textContent
        ).toBe('2026年 11月')
      );

      expect(tabStops()).toEqual(['2026-11-01']);
    });

    it('矢印キーで前後の日・前後の週へ、Home / End で月の初日・末日へ移動する。移動だけでは選ばない', async () => {
      await panel.activate();
      day(16).focus();

      press('ArrowRight');
      expect(focusedDate()).toBe('2026-12-17');
      press('ArrowDown');
      expect(focusedDate()).toBe('2026-12-24');
      press('ArrowLeft');
      expect(focusedDate()).toBe('2026-12-23');
      press('ArrowUp');
      expect(focusedDate()).toBe('2026-12-16');
      press('Home');
      expect(focusedDate()).toBe('2026-12-01');
      press('End');
      expect(focusedDate()).toBe('2026-12-31');

      expect(tabStops()).toEqual(['2026-12-31']);
      // 移動しても、選んだ日（初めに選ばれている今日）は変わらない
      expect(
        container
          .querySelector('.calendar-day.selected')
          ?.getAttribute('data-date')
      ).toBe('2026-12-16');
    });

    it('月の端では止まり、前後の月へははみ出さない', async () => {
      await panel.activate();
      day(3).focus();

      press('ArrowUp');
      expect(focusedDate()).toBe('2026-12-01');
      press('ArrowLeft');
      expect(focusedDate()).toBe('2026-12-01');

      day(29).focus();
      press('ArrowDown');
      expect(focusedDate()).toBe('2026-12-31');
    });

    it('日付の上の矢印キーは、一覧用のショートカットやスクロールに渡さない', async () => {
      await panel.activate();
      const onDocument = vi.fn();
      document.addEventListener('keydown', onDocument);
      day(16).focus();

      const event = press('ArrowDown');

      expect(event.defaultPrevented).toBe(true);
      expect(onDocument).not.toHaveBeenCalled();
      document.removeEventListener('keydown', onDocument);
    });

    it('日付を選んで描画し直しても、フォーカスは選んだ日に残る', async () => {
      await panel.activate();
      day(10).focus();

      day(10).click();

      expect(focusedDate()).toBe('2026-12-10');
      expect(day(10).classList.contains('selected')).toBe(true);
    });

    it('初めて開くと今日が選ばれ、その日のタイムラインが出る', async () => {
      await panel.activate();

      expect(day(16).classList.contains('selected')).toBe(true);
      expect(
        container.querySelector('.timeline-placeholder')?.textContent
      ).toBe('この日の履歴はありません');
    });

    it('未来の日は選べないと読み上げられ、押しても選ばれない。矢印キーでは通り抜けられる', async () => {
      await panel.activate();

      expect(day(17).getAttribute('aria-disabled')).toBe('true');
      expect(day(17).classList.contains('future')).toBe(true);
      expect(day(16).hasAttribute('aria-disabled')).toBe(false);
      expect(day(15).hasAttribute('aria-disabled')).toBe(false);

      day(20).click();
      expect(day(20).classList.contains('selected')).toBe(false);
      expect(day(16).classList.contains('selected')).toBe(true);

      day(16).focus();
      press('ArrowRight');
      expect(focusedDate()).toBe('2026-12-17');
    });
  });

  describe('セキュリティ（XSSエスケープ）', () => {
    beforeEach(() => {
      panel = new CalendarHistoryPanel(container);
    });

    it('悪意のあるタイトルがエスケープされてimg要素が生成されない', async () => {
      const testDate = new Date();
      testDate.setHours(10, 0, 0, 0);

      vi.mocked(chrome.history.search).mockResolvedValue([
        {
          id: '1',
          url: 'https://example.com',
          title: '<img src=x onerror=alert(1)>',
          lastVisitTime: testDate.getTime(),
          visitCount: 1,
          typedCount: 0,
        },
      ]);

      await panel.activate();

      const todayElement = container.querySelector('.calendar-day.today');
      if (!todayElement) return;
      (todayElement as HTMLElement).click();

      const injectedImg = container.querySelector('.history-item-title img');
      expect(injectedImg).toBeNull();

      const title = container.querySelector('.history-item-title');
      expect(title?.textContent).toBe('<img src=x onerror=alert(1)>');
    });
  });

  describe('クリックでタブを開く', () => {
    beforeEach(() => {
      panel = new CalendarHistoryPanel(container);
    });

    it('タイムラインアイテムのタイトルクリックで新しいタブが開く', async () => {
      const testDate = new Date();
      testDate.setHours(10, 0, 0, 0);

      vi.mocked(chrome.history.search).mockResolvedValue([
        {
          id: '1',
          url: 'https://example.com',
          title: 'Example Site',
          lastVisitTime: testDate.getTime(),
          visitCount: 1,
          typedCount: 0,
        },
      ]);

      await panel.activate();

      const todayElement = container.querySelector('.calendar-day.today');
      if (!todayElement) return;
      (todayElement as HTMLElement).click();

      const title = container.querySelector(
        '.history-item-title'
      ) as HTMLElement;
      title.dispatchEvent(
        new dom.window.MouseEvent('click', { bubbles: true })
      );

      expect(chrome.tabs.create).toHaveBeenCalledWith({
        url: 'https://example.com',
      });
    });
  });

  describe('検索機能', () => {
    beforeEach(() => {
      panel = new CalendarHistoryPanel(container);
    });

    it('検索入力でタイムラインアイテムがフィルタリングされる', async () => {
      const testDate = new Date();
      testDate.setHours(10, 0, 0, 0);

      vi.mocked(chrome.history.search).mockResolvedValue([
        {
          id: '1',
          url: 'https://github.com',
          title: 'GitHub',
          lastVisitTime: testDate.getTime(),
          visitCount: 5,
          typedCount: 2,
        },
        {
          id: '2',
          url: 'https://stackoverflow.com',
          title: 'Stack Overflow',
          lastVisitTime: testDate.getTime() + 1000,
          visitCount: 10,
          typedCount: 1,
        },
      ]);

      await panel.activate();

      const todayElement = container.querySelector('.calendar-day.today');
      if (!todayElement) return;
      (todayElement as HTMLElement).click();

      const searchInput = container.querySelector(
        '.calendar-history-search-input'
      ) as HTMLInputElement;

      expect(
        container.querySelectorAll('.history-item').length
      ).toBeGreaterThan(0);

      searchInput.value = 'GitHub';
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));

      const timelineItems = container.querySelectorAll('.history-item');
      expect(timelineItems).toHaveLength(1);
      expect(
        timelineItems[0].querySelector('.history-item-title')?.textContent
      ).toBe('GitHub');
    });
  });

  describe('履歴インジケーター', () => {
    beforeEach(() => {
      panel = new CalendarHistoryPanel(container);
    });

    it('履歴がある日付にインジケーターが表示される', async () => {
      const testDate = new Date();
      testDate.setHours(10, 0, 0, 0);

      vi.mocked(chrome.history.search).mockResolvedValue([
        {
          id: '1',
          url: 'https://example.com',
          title: 'Example Site',
          lastVisitTime: testDate.getTime(),
          visitCount: 5,
          typedCount: 2,
        },
      ]);

      await panel.activate();

      expect(
        container.querySelectorAll('.calendar-day.has-history').length
      ).toBeGreaterThan(0);
      expect(
        container.querySelectorAll('.history-indicator').length
      ).toBeGreaterThan(0);
    });
  });

  describe('時間単位のソート順', () => {
    beforeEach(() => {
      panel = new CalendarHistoryPanel(container);
    });

    it('時間単位内で履歴アイテムが古い順にソートされる', async () => {
      const testDate = new Date();
      testDate.setHours(10, 0, 0, 0);

      vi.mocked(chrome.history.search).mockResolvedValue([
        {
          id: '1',
          url: 'https://example1.com',
          title: 'Example 1',
          lastVisitTime: testDate.getTime() + 3000,
          visitCount: 1,
          typedCount: 0,
        },
        {
          id: '2',
          url: 'https://example2.com',
          title: 'Example 2',
          lastVisitTime: testDate.getTime() + 1000,
          visitCount: 1,
          typedCount: 0,
        },
        {
          id: '3',
          url: 'https://example3.com',
          title: 'Example 3',
          lastVisitTime: testDate.getTime(),
          visitCount: 1,
          typedCount: 0,
        },
      ]);

      await panel.activate();

      const todayElement = container.querySelector('.calendar-day.today');
      if (!todayElement) return;
      (todayElement as HTMLElement).click();

      const timelineItems = container.querySelectorAll('.history-item');
      expect(timelineItems).toHaveLength(3);
      expect(
        timelineItems[0].querySelector('.history-item-title')?.textContent
      ).toBe('Example 3');
      expect(
        timelineItems[2].querySelector('.history-item-title')?.textContent
      ).toBe('Example 1');
    });
  });

  describe('時間単位のナビゲーション', () => {
    beforeEach(() => {
      panel = new CalendarHistoryPanel(container);
    });

    it('時間単位のナビゲーションリンクが表示される', async () => {
      const testDate = new Date();
      testDate.setHours(10, 30, 0, 0);

      vi.mocked(chrome.history.search).mockResolvedValue([
        {
          id: '1',
          url: 'https://example.com',
          title: 'Example Site',
          lastVisitTime: testDate.getTime(),
          visitCount: 5,
          typedCount: 2,
        },
      ]);

      await panel.activate();

      const todayElement = container.querySelector('.calendar-day.today');
      if (!todayElement) return;
      (todayElement as HTMLElement).click();

      expect(container.querySelector('.timeline-hour-nav')).toBeTruthy();
      expect(
        container.querySelectorAll('.hour-nav-link').length
      ).toBeGreaterThan(0);
    });
  });

  describe('ドメイン統計', () => {
    beforeEach(() => {
      panel = new CalendarHistoryPanel(container);
    });

    it('ドメイン別の訪問回数が表示される', async () => {
      const testDate = new Date();
      testDate.setHours(10, 0, 0, 0);

      vi.mocked(chrome.history.search).mockResolvedValue([
        {
          id: '1',
          url: 'https://github.com/repo1',
          title: 'Repo 1',
          lastVisitTime: testDate.getTime(),
          visitCount: 1,
          typedCount: 0,
        },
        {
          id: '2',
          url: 'https://github.com/repo2',
          title: 'Repo 2',
          lastVisitTime: testDate.getTime() + 1000,
          visitCount: 1,
          typedCount: 0,
        },
        {
          id: '3',
          url: 'https://stackoverflow.com/question1',
          title: 'Question 1',
          lastVisitTime: testDate.getTime() + 2000,
          visitCount: 1,
          typedCount: 0,
        },
      ]);

      await panel.activate();

      const todayElement = container.querySelector('.calendar-day.today');
      if (!todayElement) return;
      (todayElement as HTMLElement).click();

      const domainStatItems = container.querySelectorAll('.domain-stat');
      expect(domainStatItems.length).toBeGreaterThan(0);

      const domainNames = Array.from(domainStatItems).map(
        (item) => item.querySelector('.domain-name')?.textContent
      );
      expect(domainNames).toContain('github.com');
      expect(domainNames).toContain('stackoverflow.com');
    });

    it('ドメインが訪問回数の降順でソートされる', async () => {
      const testDate = new Date();
      testDate.setHours(10, 0, 0, 0);

      vi.mocked(chrome.history.search).mockResolvedValue([
        {
          id: '1',
          url: 'https://github.com/repo1',
          title: 'Repo 1',
          lastVisitTime: testDate.getTime(),
          visitCount: 1,
          typedCount: 0,
        },
        {
          id: '2',
          url: 'https://github.com/repo2',
          title: 'Repo 2',
          lastVisitTime: testDate.getTime() + 1000,
          visitCount: 1,
          typedCount: 0,
        },
        {
          id: '3',
          url: 'https://github.com/repo3',
          title: 'Repo 3',
          lastVisitTime: testDate.getTime() + 2000,
          visitCount: 1,
          typedCount: 0,
        },
        {
          id: '4',
          url: 'https://stackoverflow.com/question1',
          title: 'Question 1',
          lastVisitTime: testDate.getTime() + 3000,
          visitCount: 1,
          typedCount: 0,
        },
      ]);

      await panel.activate();

      const todayElement = container.querySelector('.calendar-day.today');
      if (!todayElement) return;
      (todayElement as HTMLElement).click();

      const domainStatItems = container.querySelectorAll('.domain-stat');
      expect(
        domainStatItems[0].querySelector('.domain-name')?.textContent
      ).toBe('github.com');
      expect(
        domainStatItems[0].querySelector('.domain-count')?.textContent
      ).toBe('3');
    });
  });

  describe('Favicon表示', () => {
    beforeEach(() => {
      panel = new CalendarHistoryPanel(container);
    });

    it('タイムラインアイテムにfavicon要素が表示される', async () => {
      const testDate = new Date();
      testDate.setHours(10, 0, 0, 0);

      vi.mocked(chrome.history.search).mockResolvedValue([
        {
          id: '1',
          url: 'https://example.com',
          title: 'Example Site',
          lastVisitTime: testDate.getTime(),
          visitCount: 5,
          typedCount: 2,
        },
      ]);

      await panel.activate();

      const todayElement = container.querySelector('.calendar-day.today');
      if (!todayElement) return;
      (todayElement as HTMLElement).click();

      expect(
        container.querySelectorAll('.history-favicon').length
      ).toBeGreaterThan(0);
      expect(
        container.querySelectorAll('.history-item-icon .favicon-placeholder')
          .length
      ).toBeGreaterThan(0);
    });

    it('ドメイン統計にfavicon要素が表示される', async () => {
      const testDate = new Date();
      testDate.setHours(10, 0, 0, 0);

      vi.mocked(chrome.history.search).mockResolvedValue([
        {
          id: '1',
          url: 'https://github.com/repo1',
          title: 'Repo 1',
          lastVisitTime: testDate.getTime(),
          visitCount: 1,
          typedCount: 0,
        },
      ]);

      await panel.activate();

      const todayElement = container.querySelector('.calendar-day.today');
      if (!todayElement) return;
      (todayElement as HTMLElement).click();

      expect(
        container.querySelectorAll('.domain-favicon').length
      ).toBeGreaterThan(0);
      expect(
        container.querySelectorAll(
          '.timeline-domain-stats .favicon-placeholder'
        ).length
      ).toBeGreaterThan(0);
    });
  });

  describe('スクロール位置のリセット', () => {
    beforeEach(() => {
      panel = new CalendarHistoryPanel(container);
    });

    it('日付選択時にタイムラインのスクロール位置が0になる', async () => {
      const testDate = new Date();
      testDate.setHours(10, 0, 0, 0);

      vi.mocked(chrome.history.search).mockResolvedValue([
        {
          id: '1',
          url: 'https://example.com',
          title: 'Example Site',
          lastVisitTime: testDate.getTime(),
          visitCount: 5,
          typedCount: 2,
        },
      ]);

      await panel.activate();

      const todayElement = container.querySelector('.calendar-day.today');
      if (!todayElement) return;
      (todayElement as HTMLElement).click();

      const timelineElement = container.querySelector(
        '.history-timeline'
      ) as HTMLElement;
      expect(timelineElement.scrollTop).toBe(0);
    });
  });

  describe('月送り連打の非同期競合（#102）', () => {
    const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

    // 「今月の1日」を基準に monthsAgo ヶ月前の15日に1件の履歴を作る
    const monthAgoHistory = (
      monthsAgo: number,
      tag: string
    ): chrome.history.HistoryItem[] => {
      const d = new Date();
      d.setDate(1);
      d.setHours(0, 0, 0, 0);
      d.setMonth(d.getMonth() - monthsAgo);
      d.setDate(15);
      d.setHours(10, 0, 0, 0);
      return [
        {
          id: tag,
          url: `https://${tag}.com`,
          title: tag,
          lastVisitTime: d.getTime(),
          visitCount: 1,
          typedCount: 0,
        },
      ];
    };

    const monthLabel = (monthsAgo: number): string => {
      const d = new Date();
      d.setDate(1);
      d.setHours(0, 0, 0, 0);
      d.setMonth(d.getMonth() - monthsAgo);
      return `${d.getFullYear()}年 ${d.getMonth() + 1}月`;
    };

    it('先発リクエストの遅延完了が後発（最新月）の表示を上書きしない', async () => {
      panel = new CalendarHistoryPanel(container);
      await panel.activate();

      // 以降の search は手動制御する Promise を返す
      const resolvers: Array<(v: chrome.history.HistoryItem[]) => void> = [];
      vi.mocked(chrome.history.search).mockImplementation(
        () =>
          new Promise((resolve) => {
            resolvers.push(resolve);
          })
      );

      const prevBtn = container.querySelector('.prev-month') as HTMLElement;
      prevBtn.click(); // req A: 1ヶ月前
      prevBtn.click(); // req B: 2ヶ月前（最新）
      await flush();

      expect(resolvers).toHaveLength(2);

      // 後発 B を先に解決 → 表示は「2ヶ月前」
      resolvers[1](monthAgoHistory(2, 'b'));
      await flush();

      // 先発 A が遅れて解決（古い月のデータ）→ 破棄されるべき
      resolvers[0](monthAgoHistory(1, 'a'));
      await flush();

      // ヘッダは2ヶ月前のまま、かつ2ヶ月前の履歴インジケーターが残っている
      expect(container.querySelector('.calendar-month-year')?.textContent).toBe(
        monthLabel(2)
      );
      expect(
        container.querySelectorAll('.calendar-day.has-history').length
      ).toBe(1);
    });

    it('履歴取得に失敗したら古い月のデータを破棄する（古いデータを流用しない）', async () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      vi.mocked(chrome.history.search).mockResolvedValue(
        monthAgoHistory(0, 'x')
      );
      panel = new CalendarHistoryPanel(container);
      await panel.activate();
      expect(
        container.querySelectorAll('.calendar-day.has-history').length
      ).toBe(1);

      // 同じ月の再読込が失敗 → 古いデータを残さない
      vi.mocked(chrome.history.search).mockRejectedValue(new Error('boom'));
      await panel.activate();
      expect(
        container.querySelectorAll('.calendar-day.has-history').length
      ).toBe(0);

      errSpy.mockRestore();
    });
  });

  describe('未到達パスの補完', () => {
    const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

    // 今日の日付に1件の履歴を積んでタイムラインを開く共通ヘルパー
    const openTodayTimeline = async (
      items?: chrome.history.HistoryItem[]
    ): Promise<HTMLElement | null> => {
      const testDate = new Date();
      testDate.setHours(10, 0, 0, 0);
      vi.mocked(chrome.history.search).mockResolvedValue(
        items ?? [
          {
            id: '1',
            url: 'https://example.com',
            title: 'Example Site',
            lastVisitTime: testDate.getTime(),
            visitCount: 5,
            typedCount: 2,
          },
        ]
      );
      panel = new CalendarHistoryPanel(container);
      await panel.activate();
      const today = container.querySelector('.calendar-day.today');
      if (today) (today as HTMLElement).click();
      return today as HTMLElement | null;
    };

    it('日付未選択で検索入力するとプレースホルダーが再描画される', async () => {
      // タブを開く前（activate 前）は、まだ日付を選んでいない
      panel = new CalendarHistoryPanel(container);

      const searchInput = container.querySelector(
        '.calendar-history-search-input'
      ) as HTMLInputElement;
      searchInput.value = 'なにか';
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));

      const placeholder = container.querySelector('.timeline-placeholder');
      expect(placeholder?.textContent).toBe('日付を選択してください');
    });

    it('タイトル以外のタイムライン領域クリックではタブが開かない', async () => {
      panel = new CalendarHistoryPanel(container);
      await panel.activate();

      const timeline = container.querySelector(
        '.history-timeline'
      ) as HTMLElement;
      timeline.dispatchEvent(
        new dom.window.MouseEvent('click', { bubbles: true })
      );

      expect(chrome.tabs.create).not.toHaveBeenCalled();
    });

    it('lastVisitTime の無い履歴アイテムは無視される', async () => {
      vi.mocked(chrome.history.search).mockResolvedValue([
        {
          id: '1',
          url: 'https://example.com',
          title: 'No time',
        } as chrome.history.HistoryItem,
      ]);
      panel = new CalendarHistoryPanel(container);
      await panel.activate();

      expect(
        container.querySelectorAll('.calendar-day.has-history').length
      ).toBe(0);
    });

    it('履歴取得に失敗するとエラーがログされカレンダーは描画される', async () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.mocked(chrome.history.search).mockRejectedValue(new Error('boom'));

      panel = new CalendarHistoryPanel(container);
      await panel.activate();

      expect(errSpy).toHaveBeenCalledWith(
        '履歴の読み込みに失敗しました:',
        expect.any(Error)
      );
      expect(
        container.querySelector('.calendar-month-year')?.textContent
      ).toMatch(/年/);
      errSpy.mockRestore();
    });

    it('検索語が一致しないと検索結果なしメッセージを表示する', async () => {
      await openTodayTimeline();

      const searchInput = container.querySelector(
        '.calendar-history-search-input'
      ) as HTMLInputElement;
      searchInput.value = 'まったく一致しない語';
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));

      const placeholder = container.querySelector('.timeline-placeholder');
      expect(placeholder?.textContent).toBe('検索結果が見つかりませんでした');
    });

    it('時間ナビゲーションリンクのクリックでタイムラインがスクロールする', async () => {
      const today = await openTodayTimeline();
      if (!today) return;

      const targetGroup = container.querySelector(
        '.timeline-hour-group'
      ) as HTMLElement;
      // JSDOM では offsetTop が常に 0 のため、計算結果を検証できるよう注入する
      Object.defineProperty(targetGroup, 'offsetTop', {
        value: 100,
        configurable: true,
      });

      const link = container.querySelector('.hour-nav-link') as HTMLElement;
      const ev = new dom.window.MouseEvent('click', {
        bubbles: true,
        cancelable: true,
      });
      const preventSpy = vi.spyOn(ev, 'preventDefault');
      link.dispatchEvent(ev);

      expect(preventSpy).toHaveBeenCalled();

      const timeline = container.querySelector(
        '.history-timeline'
      ) as HTMLElement;
      // targetOffset(100) - timelineOffset(0) - navHeight(0) - 10 = 90
      expect(timeline.scrollTop).toBe(90);
    });

    it('タイムライン favicon の onload / onerror が表示を切り替える', async () => {
      await openTodayTimeline();
      await flush();

      const img = container.querySelector(
        '.history-favicon'
      ) as HTMLImageElement & { onload: () => void; onerror: () => void };
      const placeholder = container.querySelector(
        '.history-item-icon .favicon-placeholder'
      ) as HTMLElement;

      expect(img.getAttribute('src')).toContain('data:image');

      img.onload();
      expect(img.classList.contains('hidden')).toBe(false);
      expect(placeholder.style.display).toBe('none');

      img.onerror();
      expect(placeholder.textContent).toBe('🌐');
      expect(placeholder.style.display).toBe('');
    });

    it('ドメイン favicon の onload / onerror が表示を切り替える', async () => {
      await openTodayTimeline();
      await flush();

      const img = container.querySelector(
        '.domain-favicon'
      ) as HTMLImageElement & { onload: () => void; onerror: () => void };
      const placeholder = container.querySelector(
        '.timeline-domain-stats .favicon-placeholder'
      ) as HTMLElement;

      expect(img.getAttribute('src')).toContain('data:image');

      img.onload();
      expect(img.classList.contains('hidden')).toBe(false);
      expect(placeholder.style.display).toBe('none');

      img.onerror();
      expect(placeholder.textContent).toBe('🌐');
      expect(placeholder.style.display).toBe('');
    });

    it('favicon 取得失敗時に placeholder が表示される', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      mockGetFavicon.mockRejectedValue(new Error('favicon error'));

      await openTodayTimeline();
      await flush();

      expect(warnSpy).toHaveBeenCalled();

      const timelinePlaceholder = container.querySelector(
        '.history-item-icon .favicon-placeholder'
      ) as HTMLElement;
      expect(timelinePlaceholder.textContent).toBe('🌐');
      expect(timelinePlaceholder.style.display).toBe('');

      const domainPlaceholder = container.querySelector(
        '.timeline-domain-stats .favicon-placeholder'
      ) as HTMLElement;
      expect(domainPlaceholder.textContent).toBe('🌐');
      expect(domainPlaceholder.style.display).toBe('');

      warnSpy.mockRestore();
    });
  });
});
