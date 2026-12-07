import type { BookItem } from '@/types/book';

const LICENSE_URLS = {
  'CC BY-SA 4.0': 'https://creativecommons.org/licenses/by-sa/4.0/',
} as const satisfies Record<string, string>;

/** The distinct licenses of a language's books, in book order. */
export function bookLicenses(books: readonly Pick<BookItem, 'license'>[]): string[] {
  return [...new Set(books.flatMap((book) => (book.license ? [book.license] : [])))];
}

/** The page that states a license's terms, or null when the license is not a known one. */
export function licenseUrl(license: string): string | null {
  return Object.hasOwn(LICENSE_URLS, license)
    ? LICENSE_URLS[license as keyof typeof LICENSE_URLS]
    : null;
}
