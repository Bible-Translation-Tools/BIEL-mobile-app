import { useTranslation } from 'react-i18next';
import { StyleSheet, Text } from 'react-native';

import { BookLayout, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function BooksLicenseFooter({ license }: { license: string }) {
  const theme = useTheme();
  const { t } = useTranslation('books');

  return (
    <Text style={[styles.license, { color: theme.textSecondary }]}>
      {t('license', { license })}
    </Text>
  );
}

const styles = StyleSheet.create({
  license: {
    ...Typography.bodyXs,
    paddingTop: BookLayout.contentGap,
    textAlign: 'center',
  },
});
