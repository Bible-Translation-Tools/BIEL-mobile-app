import { describe, expect, it } from 'vitest';

import {
  bookByteSizesFromRenderings,
  GATEWAY_RESOURCE_ORDER,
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
    const sizes = bookByteSizesFromRenderings(
      [
        rendering({ bookSlug: 'gen', resourceType: LOWER, fileSizeBytes: 200 }),
        rendering({ bookSlug: 'gen', resourceType: HIGHER, fileSizeBytes: 100 }),
        rendering({ bookSlug: 'exo', resourceType: LOWER, fileSizeBytes: 300 }),
      ],
      HIGHER,
    );

    expect(sizes).toEqual(new Map([['GEN', 100]]));
  });

  it('omits books whose preferred rendering has no size', () => {
    expect(bookByteSizesFromRenderings([rendering({ fileSizeBytes: null })], 'ulb').size).toBe(0);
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

  it('picks the same resource whatever order the catalog returns', () => {
    const higher = rendering({ resourceType: HIGHER });
    const lower = rendering({ resourceType: LOWER });

    expect(languageResourceType([higher, lower])).toBe(HIGHER);
    expect(languageResourceType([lower, higher])).toBe(HIGHER);
  });

  it('reads reg before ulb, except in a gateway language', () => {
    const both = [rendering({ resourceType: 'ulb' }), rendering({ resourceType: 'reg' })];

    expect(languageResourceType(both)).toBe('reg');
    expect(languageResourceType(both, true)).toBe('ulb');
  });

  it('ranks the same types for gateway languages as for the rest', () => {
    expect([...GATEWAY_RESOURCE_ORDER].sort()).toEqual([...TEXT_RESOURCE_TYPES].sort());
  });

  it('keeps every other type in place for a gateway language', () => {
    const fr = [rendering({ resourceType: 'ulb' }), rendering({ resourceType: 'f10' })];

    expect(languageResourceType(fr, true)).toBe('f10');
  });
});

describe('pickRenderingPerBook', () => {
  it('keeps only the books of the language resource', () => {
    const picked = pickRenderingPerBook(
      [
        rendering({ bookSlug: 'gen', resourceType: LOWER, bookName: 'Genesis (lower)' }),
        rendering({ bookSlug: 'mat', resourceType: LOWER, bookName: 'Matthew (lower)' }),
        rendering({ bookSlug: 'mat', resourceType: HIGHER, bookName: 'Matthew (higher)' }),
      ],
      HIGHER,
    );

    expect([...picked].map(([slug, item]) => [slug, item.bookName])).toEqual([
      ['MAT', 'Matthew (higher)'],
    ]);
  });
});

describe('pickRendering', () => {
  it('returns nothing when the book lacks the language resource', () => {
    expect(pickRendering([rendering({ resourceType: 'reg' })], { resourceType: 'ulb' })).toBeNull();
  });
});
