import type { ScriptureRendering } from '@/types/catalog';

import { normalizeBookSlug } from './book-slug';

/**
 * The resource types that are Bible text, in the order a language picks the one it reads from.
 * A language has text if it has any of them. Gateway languages use {@link GATEWAY_RESOURCE_ORDER}.
 */
export const TEXT_RESOURCE_TYPES: readonly string[] = [
  'reg',
  'nav',
  'avd',
  'blv',
  'f10',
  'rsb',
  'uhb',
  'ulb',
  'udb',
];

/**
 * The order for gateway languages, which read ulb before reg. Holds the same types as
 * {@link TEXT_RESOURCE_TYPES}.
 */
export const GATEWAY_RESOURCE_ORDER: readonly string[] = [
  'nav',
  'avd',
  'f10',
  'rsb',
  'uhb',
  'ulb',
  'blv',
  'reg',
  'udb',
];

type SelectableRendering = Pick<ScriptureRendering, 'resourceType' | 'bookSlug'> &
  Partial<Pick<ScriptureRendering, 'chapter'>>;

/**
 * The one resource a language reads from: the first type in its order that it has
 * ({@link TEXT_RESOURCE_TYPES}, or {@link GATEWAY_RESOURCE_ORDER} for a gateway language). Books
 * and chapters come only from this resource, never from a lower one, so a language never mixes
 * translations. Takes the language's whole-book renderings.
 */
export function languageResourceType(
  renderings: readonly Pick<ScriptureRendering, 'resourceType'>[],
  isGateway = false,
): string | null {
  const types = new Set(renderings.map((item) => item.resourceType));
  const order = isGateway ? GATEWAY_RESOURCE_ORDER : TEXT_RESOURCE_TYPES;
  return order.find((type) => types.has(type)) ?? null;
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
 * Each book's rendering of the language's `resourceType`, the one the reader opens, keyed by
 * normalized slug. Books the resource doesn't have are left out.
 */
export function pickRenderingPerBook<T extends SelectableRendering>(
  renderings: readonly T[],
  resourceType: string | null,
): Map<string, T> {
  const picked = new Map<string, T>();

  for (const [bookSlug, bookRenderings] of groupRenderingsByBookSlug(renderings)) {
    const rendering = pickRendering(bookRenderings, { resourceType, bookSlug });
    if (rendering) picked.set(bookSlug, rendering);
  }

  return picked;
}

/** Download size of each book's rendering of `resourceType`, keyed by normalized slug. */
export function bookByteSizesFromRenderings(
  renderings: readonly ScriptureRendering[],
  resourceType: string | null,
): Map<string, number> {
  const bytesBySlug = new Map<string, number>();

  for (const [bookSlug, rendering] of pickRenderingPerBook(renderings, resourceType)) {
    if (rendering.fileSizeBytes != null) {
      bytesBySlug.set(bookSlug, rendering.fileSizeBytes);
    }
  }

  return bytesBySlug;
}
