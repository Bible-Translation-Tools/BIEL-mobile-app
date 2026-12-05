import type { BookItem } from '@/types/book';

/** The distinct licenses of a language's books, in book order, or null when none is known. */
export function bookLicenseLabel(books: readonly Pick<BookItem, 'license'>[]): string | null {
  const licenses = new Set(books.flatMap((book) => (book.license ? [book.license] : [])));
  return licenses.size > 0 ? [...licenses].join(', ') : null;
}
