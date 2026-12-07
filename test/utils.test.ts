import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  decodeUrlForDisplay,
  escapeHtml,
  filterBookmarks,
  findFolderById,
  getDomain,
  getFavicon,
  getTotalBookmarks,
  processBookmarkTree,
} from '../src/scripts/utils';
import type { BookmarkFolder, ChromeBookmarkNode } from '../src/types/bookmark';

// Chrome API のモック
// @ts-expect-error
global.chrome = {
  permissions: {
    contains: vi.fn().mockResolvedValue(false),
  },
  runtime: {
    getURL: vi.fn((path: string) => `chrome-extension://test-id${path}`),
  },
};

describe('ユーティリティ関数', () => {
  beforeEach(() => {
    // 各テスト前にモックの呼び出し履歴をクリア
    vi.clearAllMocks();
    // clearAllMocks は実装を保持するため、getURL の実装を再設定
    (
      chrome.runtime.getURL as unknown as ReturnType<typeof vi.fn>
    ).mockImplementation((path: string) => `chrome-extension://test-id${path}`);
  });

  describe('processBookmarkTree', () => {
    it('ブックマークツリーが正しく処理されることを確認', () => {
      const tree: ChromeBookmarkNode[] = [
        {
          id: '0',
          title: '',
          children: [
            {
              id: '1',
              title: 'Bookmarks bar',
              children: [
                {
                  id: '2',
                  title: 'フォルダ1',
                  children: [
                    {
                      id: '3',
                      title: 'Google',
                      url: 'https://google.com',
                    },
                  ],
                },
              ],
            },
          ],
        },
      ];

      const result = processBookmarkTree(tree);
      expect(result).toHaveLength(1);
      expect(result[0].title).toBe('フォルダ1');
      expect(result[0].bookmarks).toHaveLength(1);
      expect(result[0].bookmarks[0].title).toBe('Google');
    });

    it('空のツリーを正しく処理することを確認', () => {
      const tree: ChromeBookmarkNode[] = [];
      const result = processBookmarkTree(tree);
      expect(result).toEqual([]);
    });
  });

  describe('findFolderById', () => {
    const mockFolders: BookmarkFolder[] = [
      {
        id: '1',
        title: 'Folder 1',
        bookmarks: [],
        subfolders: [
          {
            id: '2',
            title: 'Subfolder',
            bookmarks: [],
            subfolders: [],
            expanded: true,
          },
        ],
        expanded: true,
      },
    ];

    it('ルートレベルでフォルダをIDで検索できることを確認', () => {
      const result = findFolderById(mockFolders, '1');
      expect(result).toBeTruthy();
      expect(result?.title).toBe('Folder 1');
    });

    it('サブフォルダ内でフォルダをIDで検索できることを確認', () => {
      const result = findFolderById(mockFolders, '2');
      expect(result).toBeTruthy();
      expect(result?.title).toBe('Subfolder');
    });

    it('存在しないIDに対してnullを返すことを確認', () => {
      const result = findFolderById(mockFolders, 'nonexistent');
      expect(result).toBeNull();
    });
  });

  describe('getTotalBookmarks', () => {
    it('ブックマークを再帰的に数えることを確認', () => {
      const folder: BookmarkFolder = {
        id: '1',
        title: 'Test Folder',
        bookmarks: [
          { title: 'Bookmark 1', url: 'https://example1.com', favicon: null },
          { title: 'Bookmark 2', url: 'https://example2.com', favicon: null },
        ],
        subfolders: [
          {
            id: '2',
            title: 'Subfolder',
            bookmarks: [
              {
                title: 'Bookmark 3',
                url: 'https://example3.com',
                favicon: null,
              },
            ],
            subfolders: [],
            expanded: true,
          },
        ],
        expanded: true,
      };

      const result = getTotalBookmarks(folder);
      expect(result).toBe(3); // 2 + 1
    });

    it('空のフォルダに対して0を返すことを確認', () => {
      const folder: BookmarkFolder = {
        id: '1',
        title: 'Empty Folder',
        bookmarks: [],
        subfolders: [],
        expanded: true,
      };

      const result = getTotalBookmarks(folder);
      expect(result).toBe(0);
    });
  });

  describe('filterBookmarks', () => {
    const mockFolders: BookmarkFolder[] = [
      {
        id: '1',
        title: 'Folder 1',
        bookmarks: [
          { title: 'Google Search', url: 'https://google.com', favicon: null },
          { title: 'Yahoo Japan', url: 'https://yahoo.co.jp', favicon: null },
        ],
        subfolders: [
          {
            id: '2',
            title: 'Subfolder',
            bookmarks: [
              { title: 'GitHub', url: 'https://github.com', favicon: null },
            ],
            subfolders: [],
            expanded: true,
          },
        ],
        expanded: true,
      },
    ];

    it('タイトルでブックマークをフィルタリングできることを確認', () => {
      const result = filterBookmarks(mockFolders, 'google');
      expect(result).toHaveLength(1);
      expect(result[0].bookmarks).toHaveLength(1);
      expect(result[0].bookmarks[0].title).toBe('Google Search');
    });

    it('サブフォルダ内のブックマークも検索されることを確認', () => {
      const result = filterBookmarks(mockFolders, 'github');
      expect(result).toHaveLength(1);
      expect(result[0].subfolders).toHaveLength(1);
      expect(result[0].subfolders[0].bookmarks).toHaveLength(1);
      expect(result[0].subfolders[0].bookmarks[0].title).toBe('GitHub');
    });

    it('URLでブックマークをフィルタリングできることを確認', () => {
      const result = filterBookmarks(mockFolders, 'yahoo.co.jp');
      expect(result).toHaveLength(1);
      expect(result[0].bookmarks).toHaveLength(1);
      expect(result[0].bookmarks[0].title).toBe('Yahoo Japan');
    });

    it('検索語が空の場合は全フォルダを返すことを確認', () => {
      const result = filterBookmarks(mockFolders, '');
      expect(result).toEqual(mockFolders);
    });

    it('マッチしない場合は空配列を返すことを確認', () => {
      const result = filterBookmarks(mockFolders, 'nonexistent');
      expect(result).toEqual([]);
    });
  });

  describe('フォルダ階層のexpanded状態', () => {
    it('フォルダの初期展開状態が正しく設定されることを確認', () => {
      const tree: ChromeBookmarkNode[] = [
        {
          id: '0',
          title: '',
          children: [
            {
              id: '1',
              title: 'Bookmarks bar',
              children: [
                {
                  id: '2',
                  title: 'Test Folder',
                  children: [
                    {
                      id: '3',
                      title: 'Test Bookmark',
                      url: 'https://test.com',
                    },
                  ],
                },
              ],
            },
          ],
        },
      ];

      const result = processBookmarkTree(tree);
      expect(result).toHaveLength(1);
      expect(result[0].expanded).toBe(true); // デフォルトで展開状態
    });

    it('フォルダIDでネストされたフォルダを検索できることを確認', () => {
      const folder: BookmarkFolder = {
        id: '1',
        title: 'Parent',
        bookmarks: [],
        subfolders: [
          {
            id: '2',
            title: 'Child',
            bookmarks: [],
            subfolders: [
              {
                id: '3',
                title: 'Grandchild',
                bookmarks: [],
                subfolders: [],
                expanded: true,
              },
            ],
            expanded: true,
          },
        ],
        expanded: true,
      };

      const result = findFolderById([folder], '3');
      expect(result).toBeTruthy();
      expect(result?.title).toBe('Grandchild');
    });

    it('深いネスト構造でも総ブックマーク数を正しく計算することを確認', () => {
      const folder: BookmarkFolder = {
        id: '1',
        title: 'Root',
        bookmarks: [
          { title: 'Root Bookmark', url: 'https://root.com', favicon: null },
        ],
        subfolders: [
          {
            id: '2',
            title: 'Level 1',
            bookmarks: [
              {
                title: 'Level 1 Bookmark 1',
                url: 'https://level1-1.com',
                favicon: null,
              },
              {
                title: 'Level 1 Bookmark 2',
                url: 'https://level1-2.com',
                favicon: null,
              },
            ],
            subfolders: [
              {
                id: '3',
                title: 'Level 2',
                bookmarks: [
                  {
                    title: 'Level 2 Bookmark',
                    url: 'https://level2.com',
                    favicon: null,
                  },
                ],
                subfolders: [],
                expanded: true,
              },
            ],
            expanded: true,
          },
        ],
        expanded: true,
      };

      const result = getTotalBookmarks(folder);
      expect(result).toBe(4); // 1 + 2 + 1 = 4
    });
  });

  describe('escapeHtml', () => {
    it('HTML特殊文字がエスケープされることを確認', () => {
      const input = '<script>alert("xss")</script>&"';
      const result = escapeHtml(input);
      expect(result).toBe(
        '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;&amp;&quot;'
      );
    });

    it('通常のテキストはエスケープせずに処理されることを確認', () => {
      const input = 'Normal text without special characters';
      const result = escapeHtml(input);
      expect(result).toBe(input);
    });
  });

  describe('getDomain', () => {
    it('URLからドメインを抽出できることを確認', () => {
      expect(getDomain('https://www.example.com/path')).toBe('www.example.com');
      expect(getDomain('http://subdomain.example.org:8080/page')).toBe(
        'subdomain.example.org'
      );
    });

    it('無効なURLに対して元の文字列を返すことを確認', () => {
      expect(getDomain('invalid-url')).toBe('localhost');
      expect(getDomain('')).toBe('localhost');
    });
  });

  describe('getFavicon', () => {
    it('chrome.runtime.getURL を呼び出して _favicon URL を返すことを確認', async () => {
      const url = 'https://example.com';
      const expectedPath = `/_favicon/?pageUrl=${encodeURIComponent(url)}&size=32`;
      const result = await getFavicon(url);
      expect(
        chrome.runtime.getURL as unknown as ReturnType<typeof vi.fn>
      ).toHaveBeenCalledWith(expectedPath);
      expect(result).toBe(`chrome-extension://test-id${expectedPath}`);
    });

    it('同一 URL は同一の favicon URL を返すことを確認', async () => {
      const url = 'https://same-url.com';
      const result1 = await getFavicon(url);
      const result2 = await getFavicon(url);
      expect(result1).toBe(result2);
    });

    it('異なる URL は異なる favicon URL を返すことを確認', async () => {
      const result1 = await getFavicon('https://example.com');
      const result2 = await getFavicon('https://another.com');
      expect(result1).not.toBe(result2);
    });
  });

  describe('escapeHtml (HtmlUtils から移管)', () => {
    it('& < > " \' をすべてエスケープする', () => {
      expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe(
        '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;'
      );
    });

    it('空文字はそのまま返す', () => {
      expect(escapeHtml('')).toBe('');
    });

    it('HTMLの特殊文字をエスケープする', () => {
      // #96: " も &quot; にエスケープされることを検証するよう assert を更新
      // (旧挙動は " を残していたが属性インジェクションの原因のため意図的に変更)。
      expect(escapeHtml('<script>alert("x")</script>')).toBe(
        '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;'
      );
    });

    it('アンパサンドをエスケープする', () => {
      expect(escapeHtml('Tom & Jerry')).toBe('Tom &amp; Jerry');
    });

    // #96 再現テスト: 属性値に埋め込む文字 " ' がエスケープされないと
    // 属性インジェクション/属性値破壊が起きる。修正前はこれらが落ちる。
    it('ダブルクォートを &quot; にエスケープする (#96)', () => {
      expect(escapeHtml('Vue "Composition API" 入門')).toBe(
        'Vue &quot;Composition API&quot; 入門'
      );
    });

    it('シングルクォートを &#39; にエスケープする (#96)', () => {
      expect(escapeHtml("it's a test")).toBe('it&#39;s a test');
    });

    it('属性インジェクションを狙う URL をエスケープする (#96)', () => {
      expect(escapeHtml('https://a/"><img src="https://attacker/x')).toBe(
        'https://a/&quot;&gt;&lt;img src=&quot;https://attacker/x'
      );
    });

    it('& を二重エスケープしない (順序保証)', () => {
      expect(escapeHtml('&quot;')).toBe('&amp;quot;');
    });

    it('特殊文字を含まない文字列はそのまま返す', () => {
      expect(escapeHtml('plain text')).toBe('plain text');
    });
  });

  describe('getDomain (HtmlUtils から移管)', () => {
    it('URL からホスト名を返す', () => {
      expect(getDomain('https://example.com/path?q=1')).toBe('example.com');
    });

    it('サブドメインを含むホスト名を抽出する', () => {
      expect(getDomain('https://www.sub.example.com/')).toBe(
        'www.sub.example.com'
      );
    });

    it('不正な URL は localhost を返す', () => {
      expect(getDomain('not a url')).toBe('localhost');
    });
  });
});

describe('decodeUrlForDisplay', () => {
  it('日本語のパーセントエンコードを戻す', () => {
    expect(
      decodeUrlForDisplay('https://example.com/%E3%83%A1%E3%83%BC%E3%83%AB')
    ).toBe('https://example.com/メール');
  });

  it('予約文字（%2F・%3F・%23）は戻さない', () => {
    expect(decodeUrlForDisplay('https://example.com/a%2Fb%3Fc%23d')).toBe(
      'https://example.com/a%2Fb%3Fc%23d'
    );
  });

  it('不正なエンコードは例外を出さず、元の文字列を返す', () => {
    expect(decodeUrlForDisplay('https://example.com/%E3%81')).toBe(
      'https://example.com/%E3%81'
    );
  });

  it('戻すと制御文字や双方向の書式文字が出る URL は、元の文字列を返す', () => {
    expect(decodeUrlForDisplay('https://example.com/a%0Ab')).toBe(
      'https://example.com/a%0Ab'
    );
    expect(decodeUrlForDisplay('https://example.com/%E2%80%AEfdp.exe')).toBe(
      'https://example.com/%E2%80%AEfdp.exe'
    );
  });

  it('エンコードの無い URL はそのまま返す', () => {
    expect(decodeUrlForDisplay('https://example.com/path')).toBe(
      'https://example.com/path'
    );
  });
});
