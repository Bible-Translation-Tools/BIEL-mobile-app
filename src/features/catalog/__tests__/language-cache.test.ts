import { beforeEach, describe, expect, it, vi } from 'vitest';

import { catalogApi } from '@/api/catalog';
import { listLanguageCatalog, listLanguagesWithDownloads } from '@/db';
import { getLanguageCatalog, LANGUAGE_CATALOG_LOAD_FAILED } from '@/features/catalog/language-cache';
import type { LanguageItem } from '@/types/language';
import { isDeviceOffline } from '@/utils/network';

vi.mock('@/api/catalog', () => ({
  catalogApi: {
    getLanguages: vi.fn(),
    getLanguageCodesWithChapterAudio: vi.fn(),
  },
}));

vi.mock('@/db', () => ({
  getBookCatalogCountsByLanguage: vi.fn(() => Promise.resolve({})),
  getDownloadedBookCountsByLanguage: vi.fn(() => Promise.resolve({})),
  listLanguageCatalog: vi.fn(() => Promise.resolve([])),
  listLanguagesWithDownloads: vi.fn(() => Promise.resolve([])),
  replaceLanguageCatalog: vi.fn(() => Promise.resolve()),
}));

vi.mock('@/utils/network', () => ({
  isDeviceOffline: vi.fn(() => Promise.resolve(false)),
}));

function language(code: string): LanguageItem {
  return {
    code,
    name: code,
    nationalName: code,
    hasText: true,
    hasAudio: false,
    downloadStatus: 'pending',
  };
}

const codes = (languages: LanguageItem[]) => languages.map((item) => item.code);

describe('getLanguageCatalog', () => {
  beforeEach(() => {
    vi.mocked(listLanguageCatalog).mockResolvedValue([
      language('en'),
      language('es'),
      language('vi'),
    ]);
    vi.mocked(listLanguagesWithDownloads).mockResolvedValue([language('vi')]);
    vi.mocked(catalogApi.getLanguages).mockRejectedValue(new Error('Network request failed'));
    vi.mocked(catalogApi.getLanguageCodesWithChapterAudio).mockRejectedValue(new Error('offline'));
  });

  it('lists only downloaded languages when launched offline', async () => {
    vi.mocked(isDeviceOffline).mockResolvedValue(true);

    const result = await getLanguageCatalog({ force: true });

    expect(codes(result.languages)).toEqual(['vi']);
    expect(result.error).toBeNull();
  });

  it('reports an error when offline with nothing downloaded', async () => {
    vi.mocked(isDeviceOffline).mockResolvedValue(true);
    vi.mocked(listLanguagesWithDownloads).mockResolvedValue([]);

    const result = await getLanguageCatalog({ force: true });

    expect(result).toEqual({ languages: [], error: LANGUAGE_CATALOG_LOAD_FAILED });
  });

  it('falls back to downloaded languages, not the cached catalog, when the catalog fails', async () => {
    vi.mocked(isDeviceOffline).mockResolvedValue(false);

    const result = await getLanguageCatalog({ force: true });

    expect(codes(result.languages)).toEqual(['vi']);
  });

  it('lists the whole catalog when online', async () => {
    vi.mocked(isDeviceOffline).mockResolvedValue(false);
    vi.mocked(catalogApi.getLanguages).mockResolvedValue([
      { code: 'en', englishName: 'en', nationalName: null, resourceTypes: ['ulb'] },
      { code: 'vi', englishName: 'vi', nationalName: null, resourceTypes: ['ulb'] },
    ]);

    const result = await getLanguageCatalog({ force: true });

    expect(codes(result.languages)).toEqual(['en', 'vi']);
  });
});
