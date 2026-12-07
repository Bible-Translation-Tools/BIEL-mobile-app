/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://reactnativeunistyles.vercel.app), etc.
 */

import '@/global.css';

export const Colors = {
  light: {
    text: '#2c2c2c',
    textHeading: '#1d2a38',
    background: '#f2f7fd',
    backgroundAccent: '#bfd6f7',
    surfaceAccent: '#bfd6f7',
    backgroundElement: '#ffffff',
    backgroundSelected: '#E0E1E6',
    textSecondary: '#767676',
    textLabel: '#8b8b8b',
    textPlaceholder: '#999da2',
    border: '#e7e7e7',
    borderSecondary: '#d5deeb',
    tabActive: '#005bdd',
    tabInactive: '#51607a',
    iconPrimary: '#2c2c2c',
    iconTertiary: '#8b8b8b',
    iconSuccess: '#22ac52',
    iconDanger: '#d32f2f',
    warningBackground: '#fdf3cc',
    warningForeground: '#b89b27',
    badgeBothBackground: '#fbf5ff',
    badgeBothForeground: '#a02af4',
    badgeTextBackground: '#eefdf3',
    badgeTextForeground: '#00a63d',
    badgeAudioBackground: '#eff6ff',
    badgeAudioForeground: '#0885fe',
    chapterSelectedBackground: '#eef0ff',
    chapterSelectedBorder: '#0056d1',
  },
  dark: {
    text: '#eaeaea',
    textHeading: '#eaeaea',
    background: '#2c2c2c',
    backgroundAccent: '#3d4f63',
    surfaceAccent: '#0044A6',
    backgroundElement: '#212121',
    backgroundSelected: '#2E3135',
    textSecondary: '#cacaca',
    textLabel: '#cacaca',
    textPlaceholder: '#999da2',
    border: '#373737',
    borderSecondary: '#373737',
    tabActive: '#4084e5',
    tabInactive: '#cacaca',
    iconPrimary: '#ffffff',
    iconTertiary: '#767676',
    iconSuccess: '#22ac52',
    iconDanger: '#ef5350',
    warningBackground: '#4a401d',
    warningForeground: '#f1d361',
    badgeBothBackground: '#3b2450',
    badgeBothForeground: '#d9b3ff',
    badgeTextBackground: '#143325',
    badgeTextForeground: '#3ddc7a',
    badgeAudioBackground: '#152a45',
    badgeAudioForeground: '#4da8fe',
    chapterSelectedBackground: '#152a45',
    chapterSelectedBorder: '#4084e5',
  },
} as const;

export const Typography = {
  headingH4: {
    fontSize: 32,
    lineHeight: 40,
    fontWeight: '500' as const,
  },
  headingH5: {
    fontSize: 24,
    lineHeight: 28,
    fontWeight: '600' as const,
  },
  headingH6: {
    fontSize: 20,
    lineHeight: 24,
    fontWeight: '600' as const,
  },
  headingH7: {
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '500' as const,
  },
  bodyMd: {
    fontSize: 16,
    lineHeight: 32,
    fontWeight: '400' as const,
  },
  verseNumber: {
    fontSize: 10.32,
    lineHeight: 32,
    fontWeight: '400' as const,
  },
  bodyMdSemibold: {
    fontSize: 16,
    fontWeight: '600' as const,
  },
  bodySm: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '400' as const,
  },
  bodyXs: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '400' as const,
  },
} as const;

export const DownloadMenuLayout = {
  menuRadius: 10,
  optionRadius: 12,
  menuPadding: 16,
  menuGap: 11,
  optionPadding: 16,
  optionGap: 16,
  optionMinHeight: 77,
  progressHeight: 4,
  iconSize: 28,
  deleteIconSize: 24,
  progressSuccessTrack: '#eef0ff',
  menuMaxWidth: 342,
  anchorGap: 8,
  menuTopOffset: 16,
  screenPadding: 16,
} as const;

export const ConfirmDialogLayout = {
  width: 281,
  paddingH: 16,
  paddingV: 20,
  gap: 20,
  contentGap: 8,
  paragraphGap: 16,
  iconSize: 36,
  radius: 10,
  overlayOpacity: 0.5,
  actionsGap: 8,
  buttonPadding: 8,
  buttonRadius: 8,
} as const;

export const TextSettingsLayout = {
  menuWidth: 262,
  rowGap: 9,
  rowIconSize: 28,
  stepperHeight: 42,
  stepperRadius: 10,
  stepperPaddingH: 10,
  stepperIconSize: 24,
  resetHeight: 40,
} as const;

export const SystemSettingsLayout = {
  menuWidth: 324,
  optionMinHeight: 77,
  optionIconSize: 28,
  themeIconSize: 24,
} as const;

export const MenuDrawerLayout = {
  widthRatio: 312 / 412,
  maxWidth: 312,
  headerHeight: 52,
  headerPadding: 16,
  headerPaddingV: 10,
  itemPadding: 16,
  itemSectionGap: 11,
  itemRowGap: 9,
  appLanguageIconSize: 24,
  downloadsIconSize: 28,
  settingsIconSize: 24,
  textSettingsIconSize: 28,
  closeIconSize: 24,
  overlayOpacity: 0.2,
} as const;

export const HomeLayout = {
  padding: 16,
  contentGap: 20,
  headerGap: 8,
  listGap: 16,
  rowGap: 8,
  cardRadius: 8,
  cardPaddingH: 16,
  cardPaddingV: 12,
  downloadButtonSize: 70,
  bookIconSize: 38,
} as const;

export const DownloadsLibraryLayout = {
  filterButtonSize: 48,
  filterIconSize: 28,
  filterOptionIconSize: 20,
  filterOptionGap: 9,
  filterMenuWidth: 220,
  filterMenuEstimatedHeight: 200,
  countGap: 20,
  /** Left inset of a language's testament sections. */
  testamentIndent: 12,
  testamentTitleSize: 20,
  testamentTitleLineHeight: 24,
} as const;

/** Collapsible groups of rows: languages in the Downloads Library, testaments on the Books screen. */
export const AccordionLayout = {
  titleSize: 20,
  titleLineHeight: 24,
  /** Space between one group and the next header. */
  groupGap: 20,
} as const;

export const BookLayout = {
  ...HomeLayout,
  bookDownloadButtonSize: 60,
  tabBorderWidth: 2,
  chapterColumns: 6,
  chapterGap: 6,
  chapterCellRadius: 4,
  chapterCellPadding: 10,
  chapterCellMinHeight: 48,
  chapterCellPaddingH: 4,
  chapterLabelSize: 16,
  chapterLabelLineHeight: 20,
  chapterLegendGap: 16,
  chapterLegendItemGap: 8,
  chapterLegendChipPadding: 4,
  chapterLegendChipRadius: 4,
  chapterLegendChipBorderWidth: 0.5,
} as const;

export const ReadingLayout = {
  padding: 16,
  contentGap: 24,
  sectionGap: 8,
  toolbarHeight: 56,
  /** Edge inset minus the hit-box slack, so icons still sit 16pt from the screen edge. */
  toolbarPaddingH: 6,
  toolbarPaddingTop: 4,
  toolbarPaddingV: 8,
  /** Subtract from the status-bar safe inset so toolbar controls sit closer to the top. */
  toolbarStatusBarInsetReduction: 8,
  /** Tappable square around each toolbar icon. */
  toolbarHitSize: 44,
  toolbarIconSize: 24,
  /** Download icon in the reader headers. */
  toolbarActionIconSize: 28,
  toolbarTrailingGap: 0,
  toolbarTitleScrollThreshold: 32,
  /** Caps the toolbar title's system font scaling so the chapter number still fits beside the icons. */
  toolbarTitleMaxFontScale: 1.5,
  playButtonSize: 54,
  playButtonBottom: 20,
  /** Bottom padding on the chapter list so the audio panel / FAB does not cover text. */
  scrollBottomInset: 220,
} as const;

/** The chapter picker sheet opened from the reader toolbar title. */
export const ChapterSelectorLayout = {
  topRadius: 16,
  handleWidth: 78,
  handleHeight: 8,
  handleTop: 7,
  titleTop: 32,
  padding: 16,
  maxHeightRatio: 0.6,
  overlayOpacity: 0.4,
  /** Dragging the header down past this many points closes the sheet. */
  dismissDistance: 80,
  dismissVelocity: 800,
} as const;

export function getToolbarTopInset(statusBarInset: number): number {
  return Math.max(statusBarInset - ReadingLayout.toolbarStatusBarInsetReduction, 0);
}

export const MediaPlayerLayout = {
  topRadius: 20,
  paddingH: 16,
  paddingV: 20,
  playBarPaddingH: 20,
  playBarGap: 20,
  controlsGap: 36,
  playButtonSize: 48,
  collapsedPlayIconSize: 40,
  closeHitArea: 60,
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

/** Splash screen (Figma node 469:6375) */
export const Splash = {
  background: '#208AEF',
  logoOpacity: 0.5,
} as const;

export const SplashDesign = {
  frameWidth: 412,
  padding: 16,
  bookSize: 214,
  logoWidth: 87.632,
  logoHeight: 26.41,
} as const;
