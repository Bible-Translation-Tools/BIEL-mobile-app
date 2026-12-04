import { describe, expect, it } from 'vitest';

import {
  bookByteSizesFromRenderings,
  groupRenderingsByBookSlug,
  pickRenderingPerBook,
} from '@/domain/resource-selection';
import type { ScriptureRendering } from '@/types/catalog';

function rendering(overrides: Partial<ScriptureRendering>): ScriptureRendering {
  return {
    bookSlug: 'gen',
    bookName: 'Genesis',
    chapter: null,
    resourceType: 'ulb',
    contentName: 'ULB',
    url: 'https://example.test/whole.json',
    hash: null,
    fileSizeBytes: 100,
    ...overrides,
  };
}

describe('groupRenderingsByBookSlug', () => {
  it('groups by normalized slug and skips renderings without one', () => {
    const groups = groupRenderingsByBookSlug([
      rendering({ bookSlug: 'gen' }),
      rendering({ bookSlug: 'GEN ' }),
      rendering({ bookSlug: null }),
    ]);

    expect([...groups.keys()]).toEqual(['GEN']);
    expect(groups.get('GEN')).toHaveLength(2);
  });
});

describe('bookByteSizesFromRenderings', () => {
  it('uses the size of the preferred rendering for each book', () => {
    const sizes = bookByteSizesFromRenderings([
      rendering({ bookSlug: 'gen', resourceType: 'udb', fileSizeBytes: 200 }),
      rendering({ bookSlug: 'gen', resourceType: 'ulb', fileSizeBytes: 100 }),
      rendering({ bookSlug: 'exo', resourceType: 'reg', fileSizeBytes: 300 }),
    ]);

    expect(sizes).toEqual(
      new Map([
        ['GEN', 100],
        ['EXO', 300],
      ]),
    );
  });

  it('omits books whose preferred rendering has no size', () => {
    expect(bookByteSizesFromRenderings([rendering({ fileSizeBytes: null })]).size).toBe(0);
  });
});

describe('pickRenderingPerBook', () => {
  it('picks the rendering the reader opens for each book', () => {
    const picked = pickRenderingPerBook([
      rendering({ bookSlug: 'mat', resourceType: 'ulb', bookName: 'Matthew' }),
      rendering({ bookSlug: 'mat', resourceType: 'f10', bookName: 'Matthieu' }),
      rendering({ bookSlug: 'gen', resourceType: 'udb', bookName: 'Genèse (udb)' }),
      rendering({ bookSlug: 'gen', resourceType: 'ulb', bookName: 'Genèse' }),
    ]);

    expect([...picked].map(([slug, item]) => [slug, item.bookName])).toEqual([
      ['MAT', 'Matthieu'],
      ['GEN', 'Genèse'],
    ]);
  });

  it('picks the same rendering whatever order the catalog returns', () => {
    const avd = rendering({ bookSlug: 'gen', resourceType: 'avd', bookName: 'التكوين (avd)' });
    const nav = rendering({ bookSlug: 'gen', resourceType: 'nav', bookName: 'التكوين (nav)' });

    expect(pickRenderingPerBook([avd, nav]).get('GEN')).toBe(avd);
    expect(pickRenderingPerBook([nav, avd]).get('GEN')).toBe(avd);
  });
});
