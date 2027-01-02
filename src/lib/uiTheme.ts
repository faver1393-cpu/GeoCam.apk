export type UiThemePreset =
  | 'cookie_mint'
  | 'popsy_magenta'
  | 'crimson_red'
  | 'dual_brand'
  | 'classic_amber'
  | 'ocean_slate';

export interface UiThemeConfig {
  id: UiThemePreset;
  label: string;
  subtitle: string;
  primary: string;
  primaryDeep: string;
  secondary: string;
  glow: string;
  activeBg: string;
  softBg: string;
  softBorder: string;
  textOnDark: string;
  textOnLight: string;
  surfaceTint: string;
  swatchStyle: {background: string};
}

export const UI_THEMES: Record<UiThemePreset, UiThemeConfig> = {
  cookie_mint: {
    id: 'cookie_mint',
    label: 'Verde Cookie Jaar',
    subtitle: 'Identidad oficial · Fresco y elegante',
    primary: '#00897B',
    primaryDeep: '#005B4F',
    secondary: '#26A69A',
    glow: 'rgba(0, 137, 123, 0.38)',
    activeBg: 'linear-gradient(135deg, #10A393 0%, #00695C 100%)',
    softBg: 'rgba(0, 137, 123, 0.14)',
    softBorder: 'rgba(38, 166, 154, 0.42)',
    textOnDark: '#80CBC4',
    textOnLight: '#00695C',
    surfaceTint: '#F0F9F7',
    swatchStyle: {background: 'linear-gradient(135deg, #26A69A 0%, #00695C 100%)'},
  },
  popsy_magenta: {
    id: 'popsy_magenta',
    label: 'Magenta Popsy',
    subtitle: 'Vibrante y sofisticado',
    primary: '#C8105E',
    primaryDeep: '#9B0A47',
    secondary: '#EC407A',
    glow: 'rgba(200, 16, 94, 0.38)',
    activeBg: 'linear-gradient(135deg, #E91E63 0%, #AD1457 100%)',
    softBg: 'rgba(200, 16, 94, 0.13)',
    softBorder: 'rgba(236, 64, 122, 0.42)',
    textOnDark: '#F8BBD0',
    textOnLight: '#AD1457',
    surfaceTint: '#FDF2F6',
    swatchStyle: {background: 'linear-gradient(135deg, #EC407A 0%, #AD1457 100%)'},
  },
  crimson_red: {
    id: 'crimson_red',
    label: 'Rojo Juan Valdez',
    subtitle: 'Clásico y contundente',
    primary: '#C8102E',
    primaryDeep: '#960A21',
    secondary: '#EF5350',
    glow: 'rgba(200, 16, 46, 0.38)',
    activeBg: 'linear-gradient(135deg, #D61F26 0%, #9E0B23 100%)',
    softBg: 'rgba(200, 16, 46, 0.13)',
    softBorder: 'rgba(239, 83, 80, 0.42)',
    textOnDark: '#FFCDD2',
    textOnLight: '#A40E21',
    surfaceTint: '#FEF3F4',
    swatchStyle: {background: 'linear-gradient(135deg, #E53935 0%, #960A21 100%)'},
  },
  dual_brand: {
    id: 'dual_brand',
    label: 'Verde + Magenta',
    subtitle: 'Dúo corporativo',
    primary: '#00897B',
    primaryDeep: '#C2185B',
    secondary: '#4DB6AC',
    glow: 'rgba(0, 137, 123, 0.34)',
    activeBg: 'linear-gradient(135deg, #00897B 0%, #C8105E 100%)',
    softBg: 'rgba(0, 137, 123, 0.14)',
    softBorder: 'rgba(200, 16, 94, 0.36)',
    textOnDark: '#80CBC4',
    textOnLight: '#00695C',
    surfaceTint: '#F2F9F8',
    swatchStyle: {background: 'linear-gradient(135deg, #00897B 0%, #C8105E 100%)'},
  },
  classic_amber: {
    id: 'classic_amber',
    label: 'Ámbar Dorado',
    subtitle: 'Alto contraste en campo',
    primary: '#D97706',
    primaryDeep: '#B45309',
    secondary: '#FBBF24',
    glow: 'rgba(217, 119, 6, 0.36)',
    activeBg: 'linear-gradient(135deg, #F59E0B 0%, #B45309 100%)',
    softBg: 'rgba(217, 119, 6, 0.14)',
    softBorder: 'rgba(251, 191, 36, 0.44)',
    textOnDark: '#FDE68A',
    textOnLight: '#B45309',
    surfaceTint: '#FFFBEB',
    swatchStyle: {background: 'linear-gradient(135deg, #FBBF24 0%, #B45309 100%)'},
  },
  ocean_slate: {
    id: 'ocean_slate',
    label: 'Azul Ejecutivo',
    subtitle: 'Limpio y minimalista',
    primary: '#1D4ED8',
    primaryDeep: '#1E3A8A',
    secondary: '#60A5FA',
    glow: 'rgba(29, 78, 216, 0.36)',
    activeBg: 'linear-gradient(135deg, #2563EB 0%, #1E40AF 100%)',
    softBg: 'rgba(37, 99, 235, 0.13)',
    softBorder: 'rgba(96, 165, 250, 0.44)',
    textOnDark: '#BFDBFE',
    textOnLight: '#1E40AF',
    surfaceTint: '#EFF6FF',
    swatchStyle: {background: 'linear-gradient(135deg, #3B82F6 0%, #1E3A8A 100%)'},
  },
};

export const UI_THEME_LIST: UiThemeConfig[] = [
  UI_THEMES.cookie_mint,
  UI_THEMES.popsy_magenta,
  UI_THEMES.crimson_red,
  UI_THEMES.dual_brand,
  UI_THEMES.classic_amber,
  UI_THEMES.ocean_slate,
];

export const DEFAULT_UI_THEME: UiThemePreset = 'cookie_mint';

export function getUiTheme(preset?: UiThemePreset): UiThemeConfig {
  if (preset && UI_THEMES[preset]) return UI_THEMES[preset];
  return UI_THEMES[DEFAULT_UI_THEME];
}

/**
 * Syncs global CSS custom properties so every screen, card, focus ring,
 * and header accent reflects the user's selected GeoCam color identity.
 */
export function applyUiThemeCssVars(preset?: UiThemePreset): void {
  if (typeof document === 'undefined') return;
  const theme = getUiTheme(preset);
  const root = document.documentElement;
  root.style.setProperty('--gc-primary', theme.primary);
  root.style.setProperty('--gc-primary-deep', theme.primaryDeep);
  root.style.setProperty('--gc-secondary', theme.secondary);
  root.style.setProperty('--gc-glow', theme.glow);
  root.style.setProperty('--gc-active-bg', theme.activeBg);
  root.style.setProperty('--gc-soft-bg', theme.softBg);
  root.style.setProperty('--gc-soft-border', theme.softBorder);
  root.style.setProperty('--gc-text-on-dark', theme.textOnDark);
  root.style.setProperty('--gc-text-on-light', theme.textOnLight);
  root.style.setProperty('--gc-surface-tint', theme.surfaceTint);
}

/**
 * Notifies App.tsx to push a history guard entry whenever a sub-modal opens
 * so the Android physical Back button closes the modal instead of exiting the app.
 */
export function pushGeoCamBackGuard(): void {
  try {
    if (typeof window !== 'undefined' && window.history?.pushState) {
      window.history.pushState({geocamGuard: true, ts: Date.now()}, '');
    }
  } catch {
    // ignore history API errors
  }
}

export type AppIconColor = 'verde' | 'magenta' | 'rojo' | 'dual';

export interface AppIconOption {
  id: AppIconColor;
  label: string;
  bgHex: string;
  src192: string;
  src512: string;
  srcMaskable: string;
}

export const APP_ICON_OPTIONS: AppIconOption[] = [
  {
    id: 'verde',
    label: 'Verde',
    bgHex: '#00796B',
    src192: '/icons/geocam-verde-192.png',
    src512: '/icons/geocam-verde-512.png',
    srcMaskable: '/icons/geocam-verde-maskable.png',
  },
  {
    id: 'magenta',
    label: 'Magenta',
    bgHex: '#B51657',
    src192: '/icons/geocam-magenta-192.png',
    src512: '/icons/geocam-magenta-512.png',
    srcMaskable: '/icons/geocam-magenta-maskable.png',
  },
  {
    id: 'rojo',
    label: 'Rojo',
    bgHex: '#B71C1C',
    src192: '/icons/geocam-rojo-192.png',
    src512: '/icons/geocam-rojo-512.png',
    srcMaskable: '/icons/geocam-rojo-maskable.png',
  },
  {
    id: 'dual',
    label: 'Verde + Magenta',
    bgHex: '#00695C',
    src192: '/icons/geocam-dual-192.png',
    src512: '/icons/geocam-dual-512.png',
    srcMaskable: '/icons/geocam-dual-maskable.png',
  },
];

export function getAppIconOption(color?: AppIconColor): AppIconOption {
  return APP_ICON_OPTIONS.find((opt) => opt.id === color) || APP_ICON_OPTIONS[0];
}

/**
 * Syncs browser favicon / theme-color and, when running inside the native Android APK,
 * switches the real home-screen launcher icon via MainActivity's PackageManager alias bridge.
 */
export function applyAppIconChoice(
  color: AppIconColor,
  triggerNativeLauncher = true,
): {nativeApplied: boolean} {
  const opt = getAppIconOption(color);
  if (typeof document !== 'undefined') {
    const iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (iconLink) iconLink.href = opt.src192;
    const appleLink = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    if (appleLink) appleLink.href = opt.src192;
    const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (themeMeta) themeMeta.content = opt.bgHex;
  }

  let nativeApplied = false;
  if (triggerNativeLauncher && typeof window !== 'undefined') {
    const bridge = (
      window as unknown as {
        GeoCamHardware?: {setAppIcon?: (iconKey: string) => boolean};
      }
    ).GeoCamHardware;
    if (typeof bridge?.setAppIcon === 'function') {
      try {
        nativeApplied = Boolean(bridge.setAppIcon(opt.id));
      } catch {
        nativeApplied = false;
      }
    }
  }
  return {nativeApplied};
}
