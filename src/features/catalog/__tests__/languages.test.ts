import { beforeEach, describe, expect, it, vi } from 'vitest';

import { catalogApi } from '@/api/catalog';
import { fetchLanguages } from '@/features/catalog/languages';

vi.mock('@/api/catalog', () => ({
  catalogApi: {
    getLanguages: vi.fn(),
    getLanguageCodesWithChapterAudio: vi.fn(),
  },
}));

vi.mock('@/db', () => ({
  listLanguageCatalog: vi.fn(() => Promise.resolve([])),
  listLanguagesWithDownloads: vi.fn(() => Promise.resolve([])),
  replaceLanguageCatalog: vi.fn(() => Promise.resolve()),
}));

function language(code: string, resourceTypes: string[]) {
  return { code, englishName: code, nationalName: null, resourceTypes };
}

describe('fetchLanguages', () => {
  beforeEach(() => {
    vi.mocked(catalogApi.getLanguages).mockResolvedValue([
      language('en', ['ulb', 'tn']),
      language('zh', ['tn', 'tq', 'tw']),
      language('xyz', ['tw']),
    ]);
  });

  it('leaves out languages with no text and no chapter audio', async () => {
    vi.mocked(catalogApi.getLanguageCodesWithChapterAudio).mockResolvedValue(['XYZ']);

    const languages = await fetchLanguages();

    expect(languages.map(({ code, hasText, hasAudio }) => ({ code, hasText, hasAudio }))).toEqual([
      { code: 'en', hasText: true, hasAudio: false },
      { code: 'xyz', hasText: false, hasAudio: true },
    ]);
  });

  it('keeps every language when the audio lookup fails', async () => {
    vi.mocked(catalogApi.getLanguageCodesWithChapterAudio).mockRejectedValue(new Error('offline'));

    const languages = await fetchLanguages();

    expect(languages.map((item) => item.code)).toEqual(['en', 'zh', 'xyz']);
  });
});
