import { loadFavicons } from '../../scripts/favicon.js';
import type { HistoryItem } from '../../scripts/history.js';
import { escapeHtml } from '../../scripts/utils.js';
import {
  formatTimeWithSeconds,
  matchesSearchTerm,
  renderHistoryListItem,
} from '../HistoryList/index.js';

interface DayHistory {
  date: Date;
  historyCount: number;
  items: HistoryItem[];
}

interface HourGroup {
  hour: number;
  items: HistoryItem[];
}

/**
 * 「カレンダー」タブパネル
 *
 * 月単位のカレンダー上に履歴の有無を表示し、日付を選択すると
 * その日のタイムラインを時間帯ごとに表示する。
 * 与えられたコンテナ要素の中にUIを構築する。
 */
export class CalendarHistoryPanel {
  private container: HTMLElement;
  private currentMonth: Date;
  private selectedDate: Date | null = null;
  private monthHistory: Map<string, DayHistory> = new Map();
  private searchInput: HTMLInputElement | null = null;
  private searchTerm = '';
  // 月送りの非同期競合対策。loadMonthHistory はこの世代トークンを進め、
  // await 後に自分が最新世代でなければ結果を破棄する。
  private loadRequestId = 0;

  constructor(container: HTMLElement) {
    this.container = container;
    this.currentMonth = new Date();
    this.currentMonth.setDate(1);
    this.currentMonth.setHours(0, 0, 0, 0);
    this.init();
  }

  private init(): void {
    this.container.classList.add('calendar-history-panel');
    this.container.innerHTML = `
      <div class="panel-search">
        <input type="text" class="calendar-history-search-input" placeholder="履歴を検索..." />
      </div>
      <div class="calendar-history-panel-content">
        <div class="calendar-view">
          <div class="calendar-header">
            <button class="calendar-nav-btn prev-month" aria-label="前月">‹</button>
            <div class="calendar-month-year"></div>
            <button class="calendar-nav-btn next-month" aria-label="次月">›</button>
          </div>
          <div class="calendar-weekdays">
            <div class="calendar-weekday">日</div>
            <div class="calendar-weekday">月</div>
            <div class="calendar-weekday">火</div>
            <div class="calendar-weekday">水</div>
            <div class="calendar-weekday">木</div>
            <div class="calendar-weekday">金</div>
            <div class="calendar-weekday">土</div>
          </div>
          <div class="calendar-days"></div>
        </div>
        <div class="history-timeline">
          <div class="timeline-placeholder">日付を選択してください</div>
        </div>
      </div>
    `;

    this.searchInput = this.container.querySelector(
      '.calendar-history-search-input'
    );

    this.setupEventListeners();
  }

  private setupEventListeners(): void {
    // 月の切り替えボタン
    this.container
      .querySelector('.prev-month')
      ?.addEventListener('click', async () => {
        await this.changeMonth(-1);
      });

    this.container
      .querySelector('.next-month')
      ?.addEventListener('click', async () => {
        await this.changeMonth(1);
      });

    // 日付の選択（イベント委譲。日付のボタンは描画のたびに作り直す）
    const daysElement =
      this.container.querySelector<HTMLElement>('.calendar-days');
    daysElement?.addEventListener('click', (e) => {
      const day = (e.target as HTMLElement).closest<HTMLButtonElement>(
        'button.calendar-day'
      );
      if (day?.getAttribute('aria-disabled') === 'true') return;
      const dateKey = day?.getAttribute('data-date');
      if (dateKey) this.selectDate(dateKey);
    });
    daysElement?.addEventListener('keydown', (e) =>
      this.handleDayKeydown(e as KeyboardEvent, daysElement)
    );

    // 検索入力の監視
    // selectedDate が無くても毎回 renderTimeline を呼ぶことで、入力ごとに DOM が更新され
    // ブラウザの undo (Cmd+Z) が他の検索欄と同様に細かい単位で動くようにする
    this.searchInput?.addEventListener('input', (e) => {
      const target = e.target as HTMLInputElement;
      this.searchTerm = target.value;
      if (this.selectedDate) {
        this.renderTimeline(this.selectedDate);
      } else {
        this.renderEmptyTimeline();
      }
    });

    // タイムラインアイテムのクリックで新しいタブを開く（イベント委譲）
    this.container
      .querySelector('.history-timeline')
      ?.addEventListener('click', (e) => {
        const link = (e.target as HTMLElement).closest(
          '.history-item-title'
        ) as HTMLElement | null;
        if (!link) return;

        e.preventDefault();
        const url = link.getAttribute('data-url');
        if (url) {
          chrome.tabs.create({ url });
        }
      });
  }

  /**
   * タブがアクティブになったときに当月の履歴を読み込んでカレンダーを描画する
   */
  public async activate(): Promise<void> {
    await this.loadMonthHistory();
    // 初めて開いたときは、表示中の月にある今日を選んだ状態にする
    if (!this.selectedDate) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      if (
        today.getFullYear() === this.currentMonth.getFullYear() &&
        today.getMonth() === this.currentMonth.getMonth()
      ) {
        this.selectedDate = today;
        this.renderTimeline(today);
      }
    }
    this.renderCalendar();
  }

  private async changeMonth(delta: number): Promise<void> {
    this.currentMonth.setMonth(this.currentMonth.getMonth() + delta);
    await this.loadMonthHistory();
    this.renderCalendar();
  }

  private async loadMonthHistory(): Promise<void> {
    const requestId = ++this.loadRequestId;
    try {
      const startOfMonth = new Date(this.currentMonth);
      startOfMonth.setDate(1);
      startOfMonth.setHours(0, 0, 0, 0);

      const endOfMonth = new Date(this.currentMonth);
      endOfMonth.setMonth(endOfMonth.getMonth() + 1);
      endOfMonth.setDate(0);
      endOfMonth.setHours(23, 59, 59, 999);

      const historyItems = await chrome.history.search({
        text: '',
        startTime: startOfMonth.getTime(),
        endTime: endOfMonth.getTime(),
        maxResults: 10000,
      });

      // 世代チェック: await 中により新しい読み込みが始まっていたら、この結果は破棄する。
      // 先発リクエストの遅延完了が後発（新しい月）の表示を上書きし、ヘッダとデータが
      // 食い違うのを防ぐ。
      if (requestId !== this.loadRequestId) {
        return;
      }

      // 日付ごとにグループ化
      this.monthHistory.clear();
      for (const item of historyItems) {
        if (!item.lastVisitTime) continue;

        const date = new Date(item.lastVisitTime);
        const dateKey = this.getDateKey(date);

        if (!this.monthHistory.has(dateKey)) {
          this.monthHistory.set(dateKey, {
            date: new Date(date.getFullYear(), date.getMonth(), date.getDate()),
            historyCount: 0,
            items: [],
          });
        }

        const dayHistory = this.monthHistory.get(dateKey);
        if (dayHistory) {
          dayHistory.historyCount++;
          dayHistory.items.push({
            id: item.id || item.url || '',
            url: item.url || '',
            title: item.title || item.url || '',
            lastVisitTime: item.lastVisitTime || 0,
            visitCount: item.visitCount || 0,
            typedCount: item.typedCount || 0,
          });
        }
      }
    } catch (error) {
      // 失敗したのが最新世代の読み込みなら、古い月のデータを破棄して
      // 新しい月として流用されるのを防ぐ（古い世代の失敗は無視）。
      if (requestId === this.loadRequestId) {
        this.monthHistory.clear();
      }
      console.error('履歴の読み込みに失敗しました:', error);
    }
  }

  private getDateKey(date: Date): string {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  private renderCalendar(): void {
    const monthYearElement = this.container.querySelector(
      '.calendar-month-year'
    );
    const daysElement = this.container.querySelector('.calendar-days');

    if (!monthYearElement || !daysElement) return;

    // 月年の表示
    const year = this.currentMonth.getFullYear();
    const month = this.currentMonth.getMonth() + 1;
    monthYearElement.textContent = `${year}年 ${month}月`;

    // カレンダーの日付を生成
    const firstDay = new Date(this.currentMonth);
    const lastDay = new Date(
      this.currentMonth.getFullYear(),
      this.currentMonth.getMonth() + 1,
      0
    );

    const firstDayOfWeek = firstDay.getDay();
    const daysInMonth = lastDay.getDate();

    let html = '';

    // 前月の日付
    const prevMonthLastDay = new Date(
      this.currentMonth.getFullYear(),
      this.currentMonth.getMonth(),
      0
    );
    for (let i = firstDayOfWeek - 1; i >= 0; i--) {
      const day = prevMonthLastDay.getDate() - i;
      html += `<div class="calendar-day other-month">${day}</div>`;
    }

    // 今月の日付
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    // 描画し直す前に日付にフォーカスがあったら、描画後も日付にフォーカスを戻す
    const hadFocus = daysElement.contains(
      this.container.ownerDocument.activeElement
    );
    const focusKey = this.getRovingFocusKey(today);

    for (let day = 1; day <= daysInMonth; day++) {
      const date = new Date(
        this.currentMonth.getFullYear(),
        this.currentMonth.getMonth(),
        day
      );
      const dateKey = this.getDateKey(date);
      const dayHistory = this.monthHistory.get(dateKey);
      const historyCount = dayHistory?.historyCount || 0;

      const isToday = date.getTime() === today.getTime();
      const isFuture = date.getTime() > today.getTime();
      const isSelected =
        this.selectedDate !== null &&
        date.getTime() === this.selectedDate.getTime();

      let classes = 'calendar-day';
      if (isToday) classes += ' today';
      if (isSelected) classes += ' selected';
      if (historyCount > 0) classes += ' has-history';
      if (isFuture) classes += ' future';

      const indicator =
        historyCount > 0
          ? `<div class="history-indicator" data-count="${historyCount}"></div>`
          : '';

      const label = `${month}月${day}日 ${historyCount > 0 ? `履歴${historyCount}件` : '履歴なし'}`;
      // 未来の日は選べない。矢印キーで通り抜けられるよう、disabled ではなく aria-disabled にする
      const disabledAttr = isFuture ? ' aria-disabled="true"' : '';
      // キーボードでは矢印キーで日付間を移動する（Tab で止まるのは 1 日分だけ）
      const tabindex = dateKey === focusKey ? '0' : '-1';

      html += `
        <button type="button" class="${classes}" data-date="${dateKey}" tabindex="${tabindex}"
          aria-label="${label}" aria-pressed="${isSelected ? 'true' : 'false'}"${isToday ? ' aria-current="date"' : ''}${disabledAttr}>
          <span class="day-number" aria-hidden="true">${day}</span>
          ${indicator}
        </button>
      `;
    }

    // 次月の日付
    const remainingDays = 42 - (firstDayOfWeek + daysInMonth);
    for (let day = 1; day <= remainingDays; day++) {
      html += `<div class="calendar-day other-month">${day}</div>`;
    }

    daysElement.innerHTML = html;

    if (hadFocus) {
      daysElement
        .querySelector<HTMLButtonElement>(`[data-date="${focusKey}"]`)
        ?.focus();
    }
  }

  /**
   * Tab で日付の並びに入ったときにフォーカスする日（キー）。
   * 表示中の月にあれば選択中の日、なければ今日、どちらもなければ 1 日。
   */
  private getRovingFocusKey(today: Date): string {
    const year = this.currentMonth.getFullYear();
    const month = this.currentMonth.getMonth();
    const inMonth = (d: Date | null): d is Date =>
      d !== null && d.getFullYear() === year && d.getMonth() === month;
    if (inMonth(this.selectedDate)) return this.getDateKey(this.selectedDate);
    if (inMonth(today)) return this.getDateKey(today);
    return this.getDateKey(new Date(year, month, 1));
  }

  private selectDate(dateKey: string): void {
    const [year, month, day] = dateKey.split('-').map(Number);
    this.selectedDate = new Date(year, month - 1, day);
    this.renderCalendar();
    this.renderTimeline(this.selectedDate);
  }

  /**
   * 日付の上での矢印キー・Home・End。表示中の月の中で移動し、月の端で止まる。
   * 選ぶのは Enter / Space（ボタンの標準動作）で、移動だけでは選ばない。
   */
  private handleDayKeydown(e: KeyboardEvent, daysElement: HTMLElement): void {
    const current = (e.target as HTMLElement).closest<HTMLButtonElement>(
      'button.calendar-day'
    );
    if (!current) return;

    const buttons = Array.from(
      daysElement.querySelectorAll<HTMLButtonElement>('button.calendar-day')
    );
    const index = buttons.indexOf(current);
    const offsets: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
    };

    let next: number;
    if (e.key in offsets) {
      next = Math.min(Math.max(index + offsets[e.key], 0), buttons.length - 1);
    } else if (e.key === 'Home') {
      next = 0;
    } else if (e.key === 'End') {
      next = buttons.length - 1;
    } else {
      return;
    }

    // 一覧用の ↑ / ↓ ショートカットやページのスクロールに渡さない
    e.preventDefault();
    e.stopPropagation();
    current.tabIndex = -1;
    buttons[next].tabIndex = 0;
    buttons[next].focus();
  }

  /**
   * 日付未選択時のプレースホルダー表示。
   * 検索入力時にも毎回呼び出すことで DOM を更新し、ブラウザの undo 履歴を
   * 細かい単位で記録させる目的も兼ねる。
   */
  private renderEmptyTimeline(): void {
    const timelineElement = this.container.querySelector(
      '.history-timeline'
    ) as HTMLElement;
    if (!timelineElement) return;
    timelineElement.innerHTML =
      '<div class="timeline-placeholder">日付を選択してください</div>';
  }

  private renderTimeline(date: Date): void {
    const timelineElement = this.container.querySelector(
      '.history-timeline'
    ) as HTMLElement;
    if (!timelineElement) return;

    const dateKey = this.getDateKey(date);
    const dayHistory = this.monthHistory.get(dateKey);

    if (!dayHistory || dayHistory.items.length === 0) {
      timelineElement.innerHTML =
        '<div class="timeline-placeholder">この日の履歴はありません</div>';
      return;
    }

    // 検索フィルタリング
    const items = dayHistory.items.filter((item) =>
      matchesSearchTerm(item, this.searchTerm)
    );

    if (items.length === 0) {
      timelineElement.innerHTML =
        '<div class="timeline-placeholder">検索結果が見つかりませんでした</div>';
      return;
    }

    // 時間帯ごとにグループ化
    const hourGroups = this.groupByHour(items);

    // 時間帯アンカーリンクナビゲーション
    let html = '<div class="timeline-hour-nav">';
    for (const hourGroup of hourGroups) {
      const hourLabel = String(hourGroup.hour).padStart(2, '0');
      html += `<a href="#hour-${hourGroup.hour}" class="hour-nav-link">${hourLabel}時</a>`;
    }
    html += '</div>';

    // 時間帯グループの表示
    for (const hourGroup of hourGroups) {
      html += this.renderHourGroup(hourGroup);
    }

    timelineElement.innerHTML = html;

    // スクロールをトップに戻す
    timelineElement.scrollTop = 0;

    // アンカーリンククリックイベント
    this.setupHourNavigation();

    // Faviconの非同期読み込み
    void loadFavicons(this.container, '.history-favicon');
    void loadFavicons(this.container, '.domain-favicon');
  }

  private groupByHour(items: HistoryItem[]): HourGroup[] {
    const groups = new Map<number, HistoryItem[]>();

    for (const item of items) {
      const date = new Date(item.lastVisitTime);
      const hour = date.getHours();

      if (!groups.has(hour)) {
        groups.set(hour, []);
      }
      groups.get(hour)?.push(item);
    }

    // 時間順にソート
    const hourGroups: HourGroup[] = [];
    for (let hour = 0; hour < 24; hour++) {
      const items = groups.get(hour);
      if (items && items.length > 0) {
        // 時間内で古い順にソート
        items.sort((a, b) => a.lastVisitTime - b.lastVisitTime);
        hourGroups.push({ hour, items });
      }
    }

    return hourGroups;
  }

  private renderHourGroup(group: HourGroup): string {
    const hourStr = `${String(group.hour).padStart(2, '0')}:00 - ${String(group.hour).padStart(2, '0')}:59`;

    // ドメイン別の訪問回数を集計
    const domainCounts = new Map<string, number>();
    for (const item of group.items) {
      try {
        const url = new URL(item.url);
        const domain = url.hostname;
        domainCounts.set(domain, (domainCounts.get(domain) || 0) + 1);
      } catch {
        // Invalid URL
      }
    }

    // ドメインを訪問回数でソート
    const sortedDomains = Array.from(domainCounts.entries()).sort(
      (a, b) => b[1] - a[1]
    );

    const domainStatsHtml = sortedDomains
      .map(([domain, count]) => {
        const safeDomain = escapeHtml(domain);
        return `<span class="domain-stat">
            <img class="domain-favicon hidden" data-favicon-url="${safeDomain ? `https://${safeDomain}` : ''}" alt="favicon">
            <span class="favicon-placeholder">🌐</span>
            <span class="domain-name">${safeDomain}</span>
            <span class="domain-count">${count}</span>
          </span>`;
      })
      .join('');

    const itemsHtml = group.items
      .map((item) => this.renderTimelineItem(item))
      .join('');

    return `
      <div class="timeline-hour-group" id="hour-${group.hour}">
        <div class="timeline-hour-header">
          <span class="timeline-hour">${hourStr}</span>
          <span class="timeline-hour-count">${group.items.length}件</span>
        </div>
        <div class="timeline-domain-stats">
          ${domainStatsHtml}
        </div>
        <div class="timeline-items">
          ${itemsHtml}
        </div>
      </div>
    `;
  }

  private renderTimelineItem(item: HistoryItem): string {
    return renderHistoryListItem({
      url: item.url,
      title: item.title,
      subtitle: item.url,
      meta: [
        {
          className: 'history-item-date',
          text: formatTimeWithSeconds(item.lastVisitTime),
        },
        {
          className: 'history-item-count',
          text: `訪問回数: ${item.visitCount}`,
        },
      ],
    });
  }

  private setupHourNavigation(): void {
    const hourNavLinks = this.container.querySelectorAll('.hour-nav-link');
    if (!hourNavLinks) return;

    for (const link of hourNavLinks) {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        const href = link.getAttribute('href');
        if (!href) return;

        const targetId = href.substring(1); // Remove '#'
        const targetElement = this.container.querySelector(`#${targetId}`);
        const timelineElement =
          this.container.querySelector('.history-timeline');
        const navElement = this.container.querySelector('.timeline-hour-nav');

        if (targetElement && timelineElement && navElement) {
          // スティッキーナビゲーションバーの高さを取得
          const navHeight = (navElement as HTMLElement).offsetHeight;
          // タイムライン要素内でスクロール（ナビゲーションバーの高さ分オフセット）
          const targetOffset = (targetElement as HTMLElement).offsetTop;
          const timelineOffset = (timelineElement as HTMLElement).offsetTop;
          timelineElement.scrollTop =
            targetOffset - timelineOffset - navHeight - 10;
        }
      });
    }
  }
}
