import type { ScriptureRendering } from '@/types/catalog';

import { normalizeBookSlug } from './book-slug';

const RESOURCE_PRIORITY = ['f10', 'ulb', 'reg', 'udb'] as const;

type SelectableRendering = Pick<ScriptureRendering, 'resourceType' | 'bookSlug'> &
  Partial<Pick<ScriptureRendering, 'chapter'>>;

/**
 * The one resource a language reads from: the first type in {@link RESOURCE_PRIORITY} order
 * (`f10` → `ulb` → `reg` → `udb`) that it has, else the first other type by name. Books and
 * chapters come only from this resource, never from a lower one, so a language never mixes
 * translations. Takes the language's whole-book renderings.
 */
export function languageResourceType(
  renderings: readonly Pick<ScriptureRendering, 'resourceType'>[],
): string | null {
  const [first] = [...new Set(renderings.map((item) => item.resourceType))].sort(
    (a, b) => priorityRank(a) - priorityRank(b) || a.localeCompare(b),
  );
  return first ?? null;
}

function priorityRank(resourceType: string): number {
  const index = (RESOURCE_PRIORITY as readonly string[]).indexOf(resourceType);
  return index === -1 ? RESOURCE_PRIORITY.length : index;
}

/**
 * Chooses the rendering of `resourceType` from catalog renderings, preferring the one whose
 * `bookSlug` matches `bookSlug` (case-insensitive).
 *
 * @param renderings - Renderings returned by the catalog.
 * @param options.resourceType - The language's resource (see {@link languageResourceType}). When
 *   unknown, the best type among `renderings` stands in for it.
 * @param options.bookSlug - Slug used to disambiguate when multiple renderings share a type.
 * @param options.requireChapter - When true, only items with a non-null `chapter` are considered (online chapter loads).
 * @returns The selected rendering, or `null` if the resource has none.
 */
export function pickRendering<T extends SelectableRendering>(
  renderings: T[],
  options?: { resourceType?: string | null; bookSlug?: string; requireChapter?: boolean },
): T | null {
  const requireChapter = options?.requireChapter ?? false;
  const requestedSlug = options?.bookSlug?.toLowerCase();
  const matchesSlug = (item: T) => item.bookSlug?.toLowerCase() === requestedSlug;

  const candidates = requireChapter
    ? renderings.filter((item) => item.chapter != null)
    : renderings;
  const resourceType = options?.resourceType ?? languageResourceType(candidates);
  const matches = candidates.filter((item) => item.resourceType === resourceType);

  return (requestedSlug ? matches.find(matchesSlug) : undefined) ?? matches[0] ?? null;
}

/** Groups renderings by normalized book slug, skipping ones without a slug. */
export function groupRenderingsByBookSlug<T extends Pick<ScriptureRendering, 'bookSlug'>>(
  renderings: readonly T[],
): Map<string, T[]> {
  const bySlug = new Map<string, T[]>();

  for (const rendering of renderings) {
    if (!rendering.bookSlug) continue;
    const slug = normalizeBookSlug(rendering.bookSlug);
    const grouped = bySlug.get(slug) ?? [];
    grouped.push(rendering);
    bySlug.set(slug, grouped);
  }

  return bySlug;
}

/**
 * Each book's rendering, the one the reader opens, keyed by normalized slug. Takes all of a
 * language's whole-book renderings and leaves out books its resource doesn't have.
 */
export function pickRenderingPerBook<T extends SelectableRendering>(
  renderings: readonly T[],
): Map<string, T> {
  const resourceType = languageResourceType(renderings);
  const picked = new Map<string, T>();

  for (const [bookSlug, bookRenderings] of groupRenderingsByBookSlug(renderings)) {
    const rendering = pickRendering(bookRenderings, { resourceType, bookSlug });
    if (rendering) picked.set(bookSlug, rendering);
  }

  return picked;
}

/** Download size of each book's preferred rendering, keyed by normalized slug. */
export function bookByteSizesFromRenderings(
  renderings: readonly ScriptureRendering[],
): Map<string, number> {
  const bytesBySlug = new Map<string, number>();

  for (const [bookSlug, rendering] of pickRenderingPerBook(renderings)) {
    if (rendering.fileSizeBytes != null) {
      bytesBySlug.set(bookSlug, rendering.fileSizeBytes);
    }
  }

  return bytesBySlug;
}
