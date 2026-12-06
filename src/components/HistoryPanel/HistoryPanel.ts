import { loadFavicons } from '../../scripts/favicon.js';
import { getRecentHistory, type HistoryItem } from '../../scripts/history.js';
import {
  formatTime,
  matchesSearchTerm,
  renderHistoryListItem,
} from '../HistoryList/index.js';

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

/** その日の 0 時（ローカル時刻）のエポックミリ秒 */
function startOfDay(epochMs: number): number {
  const d = new Date(epochMs);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * 日付の見出し。今日・昨日はその語を前に付ける（例: 「今日 12月6日（日）」「12月4日（金）」）。
 */
export function formatDayHeading(dayStart: number, now = Date.now()): string {
  const d = new Date(dayStart);
  const date = `${d.getMonth() + 1}月${d.getDate()}日（${WEEKDAYS[d.getDay()]}）`;
  const today = startOfDay(now);
  const yesterday = startOfDay(today - 1);
  if (dayStart === today) return `今日 ${date}`;
  if (dayStart === yesterday) return `昨日 ${date}`;
  return date;
}

/**
 * 「最近の履歴」タブパネル
 *
 * 過去7日間の履歴を、新しい順に日付ごとの見出しを付けた 1 列のリストで表示し、
 * 検索でフィルタリングできる。
 * 与えられたコンテナ要素の中にUIを構築する。
 */
export class HistoryPanel {
  private container: HTMLElement;
  private contentElement: HTMLElement | null = null;
  private searchInput: HTMLInputElement | null = null;
  private historyItems: HistoryItem[] = [];
  private filteredHistoryItems: HistoryItem[] = [];

  constructor(container: HTMLElement) {
    this.container = container;
    this.init();
  }

  private init(): void {
    this.container.classList.add('history-panel');
    this.container.innerHTML = `
      <div class="panel-search">
        <input type="text" class="history-search-input" placeholder="履歴を検索..." />
      </div>
      <div class="history-panel-content">
        <div class="history-loading">履歴を読み込み中...</div>
      </div>
    `;

    this.searchInput = this.container.querySelector('.history-search-input');
    this.contentElement = this.container.querySelector(
      '.history-panel-content'
    );

    this.searchInput?.addEventListener('input', (e) => {
      const target = e.target as HTMLInputElement;
      this.filterHistory(target.value);
    });

    // 履歴アイテムのクリックで新しいタブを開く（イベント委譲）
    this.contentElement?.addEventListener('click', (e) => {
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
   * タブがアクティブになったときに履歴を読み込んで表示する
   */
  public async activate(): Promise<void> {
    await this.loadHistory();
  }

  private async loadHistory(): Promise<void> {
    try {
      this.historyItems = await getRecentHistory(50);
      this.filterHistory(this.searchInput?.value ?? '');
    } catch (error) {
      console.error('履歴の読み込みに失敗しました:', error);
      this.renderError();
    }
  }

  private renderHistory(): void {
    if (!this.contentElement) return;

    if (this.filteredHistoryItems.length === 0) {
      if (this.historyItems.length === 0) {
        this.contentElement.innerHTML =
          '<div class="history-empty">履歴が見つかりませんでした</div>';
      } else {
        this.contentElement.innerHTML =
          '<div class="history-empty">検索結果が見つかりませんでした</div>';
      }
      return;
    }

    // 新しい順に並べ、日付ごとにまとめる
    const groups: { dayStart: number; items: HistoryItem[] }[] = [];
    for (const item of [...this.filteredHistoryItems].sort(
      (a, b) => b.lastVisitTime - a.lastVisitTime
    )) {
      const dayStart = startOfDay(item.lastVisitTime);
      const last = groups[groups.length - 1];
      if (last && last.dayStart === dayStart) {
        last.items.push(item);
      } else {
        groups.push({ dayStart, items: [item] });
      }
    }

    const now = Date.now();
    this.contentElement.innerHTML = groups
      .map(
        (group) => `
          <section class="history-day-group">
            <h3 class="history-day-heading">${formatDayHeading(group.dayStart, now)}</h3>
            <div class="history-list history-list--rows">${group.items
              .map((item) => this.renderHistoryItem(item))
              .join('')}</div>
          </section>
        `
      )
      .join('');

    // Faviconの非同期読み込み
    void loadFavicons(this.container, '.history-favicon');
  }

  private renderHistoryItem(item: HistoryItem): string {
    return renderHistoryListItem({
      url: item.url,
      title: item.title,
      subtitle: item.url,
      meta: [
        {
          className: 'history-item-date',
          text: formatTime(item.lastVisitTime),
        },
        {
          className: 'history-item-count',
          text: `訪問回数: ${item.visitCount}`,
        },
      ],
    });
  }

  private renderError(): void {
    if (!this.contentElement) return;
    this.contentElement.innerHTML =
      '<div class="history-error">履歴の読み込みに失敗しました</div>';
  }

  private filterHistory(searchTerm: string): void {
    this.filteredHistoryItems = this.historyItems.filter((item) =>
      matchesSearchTerm(item, searchTerm)
    );
    this.renderHistory();
  }
}
