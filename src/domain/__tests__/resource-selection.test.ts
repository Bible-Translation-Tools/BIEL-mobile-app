import { describe, expect, it } from 'vitest';

import {
  bookByteSizesFromRenderings,
  groupRenderingsByBookSlug,
  languageResourceType,
  pickRendering,
  pickRenderingPerBook,
  TEXT_RESOURCE_TYPES,
} from '@/domain/resource-selection';
import type { ScriptureRendering } from '@/types/catalog';

/** The two highest-ranked text types, so the tests follow the list's order. */
const [HIGHER, LOWER] = TEXT_RESOURCE_TYPES;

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
      rendering({ bookSlug: 'gen', resourceType: LOWER, fileSizeBytes: 200 }),
      rendering({ bookSlug: 'gen', resourceType: HIGHER, fileSizeBytes: 100 }),
      rendering({ bookSlug: 'exo', resourceType: LOWER, fileSizeBytes: 300 }),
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
        rendering({ bookSlug: 'gen', resourceType: LOWER }),
        rendering({ bookSlug: 'exo', resourceType: LOWER }),
        rendering({ bookSlug: 'jhn', resourceType: HIGHER }),
      ]),
    ).toBe(HIGHER);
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
      rendering({ bookSlug: 'gen', resourceType: LOWER, bookName: 'Genesis (lower)' }),
      rendering({ bookSlug: 'mat', resourceType: LOWER, bookName: 'Matthew (lower)' }),
      rendering({ bookSlug: 'mat', resourceType: HIGHER, bookName: 'Matthew (higher)' }),
    ]);

    expect([...picked].map(([slug, item]) => [slug, item.bookName])).toEqual([
      ['MAT', 'Matthew (higher)'],
    ]);
  });

  it('picks the same resource whatever order the catalog returns', () => {
    const higher = rendering({ bookSlug: 'gen', resourceType: HIGHER });
    const lower = rendering({ bookSlug: 'gen', resourceType: LOWER });

    expect(pickRenderingPerBook([higher, lower]).get('GEN')).toBe(higher);
    expect(pickRenderingPerBook([lower, higher]).get('GEN')).toBe(higher);
  });
});

describe('pickRendering', () => {
  it('returns nothing when the book lacks the language resource', () => {
    expect(pickRendering([rendering({ resourceType: 'reg' })], { resourceType: 'ulb' })).toBeNull();
  });
});
