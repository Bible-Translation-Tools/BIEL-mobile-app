import type { ScriptureRendering } from '@/types/catalog';

import { normalizeBookSlug } from './book-slug';

const RESOURCE_PRIORITY = ['f10', 'ulb', 'udb', 'reg'] as const;

type SelectableRendering = Pick<ScriptureRendering, 'resourceType' | 'bookSlug'> &
  Partial<Pick<ScriptureRendering, 'chapter'>>;

/**
 * Chooses the best scriptural rendering from catalog renderings.
 *
 * Prefers `preferredType` (the language's main resource, see {@link mainResourceType}), then
 * types in {@link RESOURCE_PRIORITY} order (`f10` → `ulb` → `udb` → `reg`), then any other type in
 * alphabetical order. When several candidates share the chosen type, prefers the one whose
 * `bookSlug` matches `bookSlug` (case-insensitive).
 *
 * @param renderings - Renderings returned by the catalog.
 * @param options.bookSlug - Slug used to disambiguate when multiple renderings share a type.
 * @param options.requireChapter - When true, only items with a non-null `chapter` are considered (online chapter loads).
 * @param options.preferredType - The language's main resource, used whenever this book has it.
 * @returns The selected rendering, or `null` if no suitable candidate exists.
 */
export function pickRendering<T extends SelectableRendering>(
  renderings: T[],
  options?: { bookSlug?: string; requireChapter?: boolean; preferredType?: string | null },
): T | null {
  const requireChapter = options?.requireChapter ?? false;
  const preferredType = options?.preferredType;
  const requestedSlug = options?.bookSlug?.toLowerCase();
  const matchesSlug = (item: T) => item.bookSlug?.toLowerCase() === requestedSlug;

  const candidates = requireChapter
    ? renderings.filter((item) => item.chapter != null)
    : renderings;

  if (candidates.length === 0) return null;

  const rank = (resourceType: string) =>
    resourceType === preferredType ? -1 : priorityRank(resourceType);
  const [best] = [...candidates].sort(
    (a, b) =>
      rank(a.resourceType) - rank(b.resourceType) || a.resourceType.localeCompare(b.resourceType),
  );
  const matches = candidates.filter((item) => item.resourceType === best.resourceType);
  return (requestedSlug ? matches.find(matchesSlug) : undefined) ?? best;
}

function priorityRank(resourceType: string): number {
  const index = (RESOURCE_PRIORITY as readonly string[]).indexOf(resourceType);
  return index === -1 ? RESOURCE_PRIORITY.length : index;
}

/**
 * The resource a language reads from: the one with the most books, so books don't switch between
 * translations. Ties go by {@link RESOURCE_PRIORITY}, then name. Takes the language's whole-book
 * renderings.
 */
export function mainResourceType(
  renderings: readonly Pick<ScriptureRendering, 'resourceType' | 'bookSlug'>[],
): string | null {
  const booksByType = new Map<string, Set<string>>();
  for (const { resourceType, bookSlug } of renderings) {
    if (!bookSlug) continue;
    const books = booksByType.get(resourceType) ?? new Set<string>();
    books.add(normalizeBookSlug(bookSlug));
    booksByType.set(resourceType, books);
  }

  const [main] = [...booksByType].sort(
    ([typeA, booksA], [typeB, booksB]) =>
      booksB.size - booksA.size ||
      priorityRank(typeA) - priorityRank(typeB) ||
      typeA.localeCompare(typeB),
  );
  return main?.[0] ?? null;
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
 * language's whole-book renderings, so it can prefer the language's main resource.
 */
export function pickRenderingPerBook<T extends SelectableRendering>(
  renderings: readonly T[],
): Map<string, T> {
  const preferredType = mainResourceType(renderings);
  const picked = new Map<string, T>();

  for (const [bookSlug, bookRenderings] of groupRenderingsByBookSlug(renderings)) {
    const rendering = pickRendering(bookRenderings, { bookSlug, preferredType });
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
