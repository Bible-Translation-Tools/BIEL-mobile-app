import { describe, expect, it } from 'vitest';

import { bookLicenseLabel } from '@/domain/book-license';

describe('bookLicenseLabel', () => {
  it('shows the one license of the books', () => {
    expect(bookLicenseLabel([{ license: 'CC BY-SA 4.0' }])).toBe('CC BY-SA 4.0');
  });

  it('shows a license once when many books share it', () => {
    expect(
      bookLicenseLabel([
        { license: 'CC BY-SA 4.0' },
        { license: null },
        { license: 'CC BY-SA 4.0' },
      ]),
    ).toBe('CC BY-SA 4.0');
  });

  it('joins distinct licenses in the order the books list them', () => {
    expect(
      bookLicenseLabel([
        { license: 'Public Domain' },
        { license: 'CC BY-SA 4.0' },
        { license: 'Public Domain' },
      ]),
    ).toBe('Public Domain, CC BY-SA 4.0');
  });

  it('is null when no book has a license', () => {
    expect(bookLicenseLabel([{ license: null }, { license: null }])).toBeNull();
  });

  it('is null with no books', () => {
    expect(bookLicenseLabel([])).toBeNull();
  });
});
