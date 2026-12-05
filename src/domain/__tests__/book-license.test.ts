import { describe, expect, it } from 'vitest';

import { bookLicenses, licenseUrl } from '@/domain/book-license';

describe('bookLicenses', () => {
  it('lists the one license of the books', () => {
    expect(bookLicenses([{ license: 'CC BY-SA 4.0' }])).toEqual(['CC BY-SA 4.0']);
  });

  it('lists a license once when many books share it', () => {
    expect(
      bookLicenses([{ license: 'CC BY-SA 4.0' }, { license: null }, { license: 'CC BY-SA 4.0' }]),
    ).toEqual(['CC BY-SA 4.0']);
  });

  it('lists distinct licenses in the order the books list them', () => {
    expect(
      bookLicenses([
        { license: 'Public Domain' },
        { license: 'CC BY-SA 4.0' },
        { license: 'Public Domain' },
      ]),
    ).toEqual(['Public Domain', 'CC BY-SA 4.0']);
  });

  it('is empty when no book has a license', () => {
    expect(bookLicenses([{ license: null }, { license: null }])).toEqual([]);
  });

  it('is empty with no books', () => {
    expect(bookLicenses([])).toEqual([]);
  });
});

describe('licenseUrl', () => {
  it('links CC BY-SA 4.0 to its deed', () => {
    expect(licenseUrl('CC BY-SA 4.0')).toBe('https://creativecommons.org/licenses/by-sa/4.0/');
  });

  it('is null for a license it does not know', () => {
    expect(licenseUrl('Public Domain')).toBeNull();
  });

  it('is null for a name inherited from Object.prototype', () => {
    expect(licenseUrl('toString')).toBeNull();
  });
});
