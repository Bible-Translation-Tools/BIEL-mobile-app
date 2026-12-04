import type { ScriptureRendering } from '@/types/catalog';

import { normalizeBookSlug } from './book-slug';

const RESOURCE_PRIORITY = ['f10', 'ulb', 'udb', 'reg'] as const;

type SelectableRendering = Pick<ScriptureRendering, 'resourceType' | 'bookSlug' | 'chapter'>;

/**
 * Chooses the best scriptural rendering from catalog renderings.
 *
 * Prefers types in {@link RESOURCE_PRIORITY} order (`f10` → `ulb` → `udb` → `reg`), then any other
 * type in alphabetical order. When several candidates share the chosen type, prefers the one whose
 * `bookSlug` matches `bookSlug` (case-insensitive).
 *
 * @param renderings - Renderings returned by the catalog.
 * @param options.bookSlug - Slug used to disambiguate when multiple renderings share a type.
 * @param options.requireChapter - When true, only items with a non-null `chapter` are considered (online chapter loads).
 * @returns The selected rendering, or `null` if no suitable candidate exists.
 */
export function pickRendering<T extends SelectableRendering>(
  renderings: T[],
  options?: { bookSlug?: string; requireChapter?: boolean },
): T | null {
  const requireChapter = options?.requireChapter ?? false;
  const requestedSlug = options?.bookSlug?.toLowerCase();
  const matchesSlug = (item: T) => item.bookSlug?.toLowerCase() === requestedSlug;

  const candidates = requireChapter
    ? renderings.filter((item) => item.chapter != null)
    : renderings;

  if (candidates.length === 0) return null;

  // Rank by priority, then by name, so the pick never depends on the order the catalog returns.
  const [best] = [...candidates].sort(
    (a, b) =>
      priorityRank(a.resourceType) - priorityRank(b.resourceType) ||
      a.resourceType.localeCompare(b.resourceType),
  );
  const matches = candidates.filter((item) => item.resourceType === best.resourceType);
  return (requestedSlug ? matches.find(matchesSlug) : undefined) ?? best;
}

function priorityRank(resourceType: string): number {
  const index = (RESOURCE_PRIORITY as readonly string[]).indexOf(resourceType);
  return index === -1 ? RESOURCE_PRIORITY.length : index;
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

/** Each book's preferred rendering, the one the reader opens, keyed by normalized slug. */
export function pickRenderingPerBook<T extends SelectableRendering>(
  renderings: readonly T[],
): Map<string, T> {
  const picked = new Map<string, T>();

  for (const [bookSlug, bookRenderings] of groupRenderingsByBookSlug(renderings)) {
    const rendering = pickRendering(bookRenderings, { bookSlug });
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
