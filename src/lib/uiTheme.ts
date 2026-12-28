export type UiThemePreset =
  | 'popsy_magenta'
  | 'cookie_mint'
  | 'dual_brand'
  | 'crimson_red'
  | 'classic_amber';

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
  swatchStyle: {background: string};
}

export const UI_THEMES: Record<UiThemePreset, UiThemeConfig> = {
  popsy_magenta: {
    id: 'popsy_magenta',
    label: 'Magenta',
    subtitle: 'Vibrante y elegante',
    primary: '#D81B60',
    primaryDeep: '#AD1457',
    secondary: '#F06292',
    glow: 'rgba(216, 27, 96, 0.42)',
    activeBg: 'linear-gradient(135deg, #E91E63 0%, #C2185B 100%)',
    softBg: 'rgba(216, 27, 96, 0.22)',
    softBorder: 'rgba(240, 98, 146, 0.48)',
    textOnDark: '#F8BBD0',
    textOnLight: '#AD1457',
    swatchStyle: {background: 'linear-gradient(135deg, #EC407A 0%, #AD1457 100%)'},
  },
  cookie_mint: {
    id: 'cookie_mint',
    label: 'Verde',
    subtitle: 'Fresco y moderno',
    primary: '#00897B',
    primaryDeep: '#00695C',
    secondary: '#4DB6AC',
    glow: 'rgba(77, 182, 172, 0.40)',
    activeBg: 'linear-gradient(135deg, #26A69A 0%, #00897B 100%)',
    softBg: 'rgba(38, 166, 154, 0.22)',
    softBorder: 'rgba(100, 216, 203, 0.48)',
    textOnDark: '#80CBC4',
    textOnLight: '#00695C',
    swatchStyle: {background: 'linear-gradient(135deg, #4DB6AC 0%, #00796B 100%)'},
  },
  dual_brand: {
    id: 'dual_brand',
    label: 'Magenta + Verde',
    subtitle: 'Dúo vibrante',
    primary: '#D81B60',
    primaryDeep: '#00897B',
    secondary: '#4DB6AC',
    glow: 'rgba(216, 27, 96, 0.36)',
    activeBg: 'linear-gradient(135deg, #D81B60 0%, #26A69A 100%)',
    softBg: 'rgba(216, 27, 96, 0.18)',
    softBorder: 'rgba(77, 182, 172, 0.50)',
    textOnDark: '#80CBC4',
    textOnLight: '#AD1457',
    swatchStyle: {background: 'linear-gradient(135deg, #D81B60 0%, #4DB6AC 100%)'},
  },
  crimson_red: {
    id: 'crimson_red',
    label: 'Rojo',
    subtitle: 'Intenso y clásico',
    primary: '#C8102E',
    primaryDeep: '#9E0B23',
    secondary: '#EF5350',
    glow: 'rgba(200, 16, 46, 0.42)',
    activeBg: 'linear-gradient(135deg, #D61F26 0%, #A40E21 100%)',
    softBg: 'rgba(200, 16, 46, 0.22)',
    softBorder: 'rgba(239, 83, 80, 0.50)',
    textOnDark: '#FFCDD2',
    textOnLight: '#A40E21',
    swatchStyle: {background: 'linear-gradient(135deg, #E53935 0%, #9E0B23 100%)'},
  },
  classic_amber: {
    id: 'classic_amber',
    label: 'Ámbar',
    subtitle: 'Dorado de alto contraste',
    primary: '#D97706',
    primaryDeep: '#B45309',
    secondary: '#FBBF24',
    glow: 'rgba(245, 158, 11, 0.38)',
    activeBg: 'linear-gradient(135deg, #F59E0B 0%, #D97706 100%)',
    softBg: 'rgba(245, 158, 11, 0.22)',
    softBorder: 'rgba(251, 191, 36, 0.48)',
    textOnDark: '#FCD34D',
    textOnLight: '#B45309',
    swatchStyle: {background: 'linear-gradient(135deg, #FBBF24 0%, #D97706 100%)'},
  },
};

export const UI_THEME_LIST: UiThemeConfig[] = [
  UI_THEMES.popsy_magenta,
  UI_THEMES.cookie_mint,
  UI_THEMES.dual_brand,
  UI_THEMES.crimson_red,
  UI_THEMES.classic_amber,
];

export function getUiTheme(preset?: UiThemePreset): UiThemeConfig {
  if (preset && UI_THEMES[preset]) return UI_THEMES[preset];
  return UI_THEMES.popsy_magenta;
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

export type AppIconColor = 'magenta' | 'verde' | 'rojo' | 'dual';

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
    id: 'magenta',
    label: 'Magenta',
    bgHex: '#B51657',
    src192: '/icons/geocam-magenta-192.png',
    src512: '/icons/geocam-magenta-512.png',
    srcMaskable: '/icons/geocam-magenta-maskable.png',
  },
  {
    id: 'verde',
    label: 'Verde',
    bgHex: '#00796B',
    src192: '/icons/geocam-verde-192.png',
    src512: '/icons/geocam-verde-512.png',
    srcMaskable: '/icons/geocam-verde-maskable.png',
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
    label: 'Magenta + Verde',
    bgHex: '#7A1B57',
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
