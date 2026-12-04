import { describe, expect, it } from 'vitest';

import {
  bookByteSizesFromRenderings,
  groupRenderingsByBookSlug,
  languageResourceType,
  pickRendering,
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
  it('uses the size of the language resource and skips books it lacks', () => {
    const sizes = bookByteSizesFromRenderings([
      rendering({ bookSlug: 'gen', resourceType: 'udb', fileSizeBytes: 200 }),
      rendering({ bookSlug: 'gen', resourceType: 'ulb', fileSizeBytes: 100 }),
      rendering({ bookSlug: 'exo', resourceType: 'reg', fileSizeBytes: 300 }),
    ]);

    expect(sizes).toEqual(new Map([['GEN', 100]]));
  });

  it('omits books whose preferred rendering has no size', () => {
    expect(bookByteSizesFromRenderings([rendering({ fileSizeBytes: null })]).size).toBe(0);
  });
});

describe('languageResourceType', () => {
  it('takes the highest-priority resource the language has, however few books it has', () => {
    expect(
      languageResourceType([
        rendering({ bookSlug: 'gen', resourceType: 'reg' }),
        rendering({ bookSlug: 'exo', resourceType: 'reg' }),
        rendering({ bookSlug: 'mat', resourceType: 'ulb' }),
        rendering({ bookSlug: 'jhn', resourceType: 'f10' }),
      ]),
    ).toBe('f10');
  });

  it('never picks a type that is not Bible text', () => {
    expect(
      languageResourceType([rendering({ resourceType: 'tw' }), rendering({ resourceType: 'rsb' })]),
    ).toBe('rsb');
    expect(languageResourceType([rendering({ resourceType: 'tw' })])).toBeNull();
  });
});

describe('pickRenderingPerBook', () => {
  it('keeps only the books of the language resource', () => {
    const picked = pickRenderingPerBook([
      rendering({ bookSlug: 'gen', resourceType: 'reg', bookName: 'Genesis (reg)' }),
      rendering({ bookSlug: 'mat', resourceType: 'reg', bookName: 'Matthew (reg)' }),
      rendering({ bookSlug: 'mat', resourceType: 'ulb', bookName: 'Matthew (ulb)' }),
    ]);

    expect([...picked].map(([slug, item]) => [slug, item.bookName])).toEqual([
      ['MAT', 'Matthew (ulb)'],
    ]);
  });

  it('picks the same resource whatever order the catalog returns', () => {
    const blv = rendering({ bookSlug: 'gen', resourceType: 'blv' });
    const rsb = rendering({ bookSlug: 'gen', resourceType: 'rsb' });

    expect(pickRenderingPerBook([blv, rsb]).get('GEN')).toBe(blv);
    expect(pickRenderingPerBook([rsb, blv]).get('GEN')).toBe(blv);
  });
});

describe('pickRendering', () => {
  it('returns nothing when the book lacks the language resource', () => {
    expect(pickRendering([rendering({ resourceType: 'reg' })], { resourceType: 'ulb' })).toBeNull();
  });
});
