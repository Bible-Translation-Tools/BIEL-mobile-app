import { Fragment } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Linking, StyleSheet, Text } from 'react-native';

import { BookLayout, Typography } from '@/constants/theme';
import { licenseUrl } from '@/domain/book-license';
import { useTheme } from '@/hooks/use-theme';

export function BooksLicenseFooter({ licenses }: { licenses: string[] }) {
  const theme = useTheme();
  const { t } = useTranslation('books');

  return (
    <Text style={[styles.license, { color: theme.textSecondary }]}>
      <Trans
        t={t}
        i18nKey="license"
        components={{ licenses: <LicenseNames licenses={licenses} /> }}
      />
    </Text>
  );
}

function LicenseNames({ licenses }: { licenses: string[] }) {
  const theme = useTheme();

  return licenses.map((license, index) => {
    const url = licenseUrl(license);
    return (
      <Fragment key={license}>
        {index > 0 && ', '}
        {url ? (
          <Text
            accessibilityRole="link"
            onPress={() => Linking.openURL(url)}
            style={[styles.link, { color: theme.tabActive }]}>
            {license}
          </Text>
        ) : (
          license
        )}
      </Fragment>
    );
  });
}

const styles = StyleSheet.create({
  license: {
    ...Typography.bodyXs,
    paddingTop: BookLayout.contentGap,
    textAlign: 'center',
  },
  link: {
    textDecorationLine: 'underline',
  },
});
