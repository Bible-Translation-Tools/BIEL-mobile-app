import { describe, expect, it } from 'vitest';

import {
  bookByteSizesFromRenderings,
  groupRenderingsByBookSlug,
  mainResourceType,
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

describe('mainResourceType', () => {
  it('picks the resource with the most books', () => {
    expect(
      mainResourceType([
        rendering({ bookSlug: 'gen', resourceType: 'reg' }),
        rendering({ bookSlug: 'exo', resourceType: 'reg' }),
        rendering({ bookSlug: 'gen', resourceType: 'ulb' }),
      ]),
    ).toBe('reg');
  });

  it('breaks ties by priority, then by name', () => {
    expect(
      mainResourceType([
        rendering({ bookSlug: 'gen', resourceType: 'ulb' }),
        rendering({ bookSlug: 'gen', resourceType: 'f10' }),
      ]),
    ).toBe('f10');
    expect(
      mainResourceType([
        rendering({ bookSlug: 'gen', resourceType: 'nav' }),
        rendering({ bookSlug: 'gen', resourceType: 'avd' }),
      ]),
    ).toBe('avd');
  });
});

describe('pickRenderingPerBook', () => {
  it('reads every book the main resource has from it', () => {
    const picked = pickRenderingPerBook([
      rendering({ bookSlug: 'gen', resourceType: 'reg', bookName: 'Genesis (reg)' }),
      rendering({ bookSlug: 'exo', resourceType: 'reg', bookName: 'Exodus (reg)' }),
      rendering({ bookSlug: 'exo', resourceType: 'ulb', bookName: 'Exodus (ulb)' }),
    ]);

    expect(picked.get('EXO')?.bookName).toBe('Exodus (reg)');
  });

  it('falls back to the priority order for books the main resource lacks', () => {
    const picked = pickRenderingPerBook([
      rendering({ bookSlug: 'gen', resourceType: 'reg' }),
      rendering({ bookSlug: 'exo', resourceType: 'reg' }),
      rendering({ bookSlug: 'jhn', resourceType: 'udb', bookName: 'John (udb)' }),
      rendering({ bookSlug: 'jhn', resourceType: 'ulb', bookName: 'John (ulb)' }),
    ]);

    expect(picked.get('JHN')?.bookName).toBe('John (ulb)');
  });

  it('picks the same rendering whatever order the catalog returns', () => {
    const avd = rendering({ bookSlug: 'gen', resourceType: 'avd' });
    const nav = rendering({ bookSlug: 'gen', resourceType: 'nav' });

    expect(pickRenderingPerBook([avd, nav]).get('GEN')).toBe(avd);
    expect(pickRenderingPerBook([nav, avd]).get('GEN')).toBe(avd);
  });
});
