import React, {useRef, useState} from 'react';
import {
  Briefcase,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudUpload,
  Copy,
  Download,
  FolderOpen,
  Globe,
  Loader2,
  Mail,
  Phone,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldCheck,
  Store,
  Terminal,
  User as UserIcon,
} from 'lucide-react';
import type {
  CameraSettings,
  CorporateProfile,
  PhotoResolutionOption,
  TemplateOrientation,
} from '../types/geocam';
import {auth} from '../lib/firebase';
import {
  applyOtaUpdate,
  checkForOtaUpdate,
  CURRENT_APP_VERSION,
  CURRENT_BUILD_ID,
  DEFAULT_VERCEL_OTA_URL,
  getLastOtaCheckIso,
  getOtaBaseUrl,
  isNativeCapacitorApp,
  isStudioBuildHost,
  resetOtaBaseUrl,
  setOtaBaseUrl,
  type OtaCheckResult,
} from '../lib/otaUpdater';
import {PWAInstallButton} from './PWAInstallButton';
import {
  APP_ICON_OPTIONS,
  applyAppIconChoice,
  getAppIconOption,
  UI_THEME_LIST,
  type AppIconColor,
  type UiThemePreset,
} from '../lib/uiTheme';
import {AndroidSafeInput} from './AndroidSafeInput';

interface SettingsViewProps {
  settings: CameraSettings;
  onUpdateSettings: (patch: Partial<CameraSettings>) => void;
  corporateProfile: CorporateProfile;
  onUpdateCorporateProfile: (patch: Partial<CorporateProfile>) => void;
  userPhotoUrl?: string;
  hasDriveToken: boolean;
  onReconnectDrive: () => Promise<void>;
  onShareCompanyTemplate: () => void;
  userEmail?: string;
  isLocalMode?: boolean;
  onSignInGoogle?: () => void;
  onNotify: (msg: string) => void;
}

const INTERNAL_OWNER_EMAIL = 'faver1393@gmail.com';
const CAPACITOR_3_COMMANDS = [
  'npm install --legacy-peer-deps',
  'npm run android:prepare',
  'npm run android:open',
].join('\n');

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  onUpdateSettings,
  corporateProfile,
  onUpdateCorporateProfile,
  userPhotoUrl = '',
  hasDriveToken,
  onReconnectDrive,
  onShareCompanyTemplate,
  userEmail = '',
  isLocalMode = false,
  onSignInGoogle,
  onNotify,
}) => {
  const [showApkGuide, setShowApkGuide] = useState(true);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [otaUrlInput, setOtaUrlInput] = useState<string>(() => getOtaBaseUrl());
  const [otaChecking, setOtaChecking] = useState(false);
  const [otaApplying, setOtaApplying] = useState(false);
  const [otaResult, setOtaResult] = useState<OtaCheckResult | null>(null);
  const [lastOtaCheck, setLastOtaCheck] = useState<string>(() => getLastOtaCheckIso());
  const avatarFileInputRef = useRef<HTMLInputElement>(null);

  const handleCheckOta = async () => {
    if (otaChecking) return;
    setOtaChecking(true);
    try {
      const savedUrl = setOtaBaseUrl(otaUrlInput);
      setOtaUrlInput(savedUrl);
      const res = await checkForOtaUpdate(savedUrl);
      setOtaResult(res);
      setLastOtaCheck(res.checkedAtIso);
      onNotify(res.message);
    } finally {
      setOtaChecking(false);
    }
  };

  const handleApplyOta = async () => {
    setOtaApplying(true);
    const savedUrl = setOtaBaseUrl(otaUrlInput);
    onNotify('Aplicando actualización OTA desde Vercel...');
    await applyOtaUpdate(savedUrl);
  };

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const img = new Image();
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        onUpdateCorporateProfile({avatarDataUrl: canvas.toDataURL('image/jpeg', 0.85)});
        onNotify('Foto de perfil corporativo actualizada.');
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const avatarPreview = corporateProfile.avatarDataUrl || userPhotoUrl;

  const isInternalOwner = userEmail.trim().toLowerCase() === INTERNAL_OWNER_EMAIL;
  const isStudioHost = isStudioBuildHost();
  const canSeeApkBuildGuide = isStudioHost && (!userEmail || isInternalOwner);

  const handleDownloadAndroidZip = async () => {
    if (downloadingZip) return;
    setDownloadingZip(true);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        onNotify('Inicia sesión nuevamente para descargar el proyecto.');
        return;
      }
      const res = await fetch('/api/export/android-project.zip', {
        headers: {Authorization: `Bearer ${idToken}`},
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as {error?: string};
        throw new Error(err.error || 'No se pudo generar el archivo ZIP.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'GeoCam-Android-Studio.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      onNotify('GeoCam-Android-Studio.zip descargado con instrucciones CMD y compilar-android.bat.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error descargando el proyecto ZIP.';
      onNotify(msg);
    } finally {
      setDownloadingZip(false);
    }
  };

  const appendToken = (token: string) => {
    const base = settings.fileNamePattern.trim();
    const next = base ? `${base}_${token}` : token;
    onUpdateSettings({fileNamePattern: next});
  };

  return (
    <div className="h-full overflow-y-auto bg-[#F4F6F9] p-4 sm:p-6">
      <div className="max-w-2xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Configuración</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Todas las funciones desbloqueadas · 100 % libre de publicidad.
            </p>
          </div>
          <PWAInstallButton />
        </div>

        {/* Local Mode Banner (optional Google Sign-In later) */}
        {isLocalMode && (
          <div className="gc-surface-soft rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-slate-900">Modo Local activo</p>
              <p className="text-xs text-slate-600 mt-0.5">
                Tus fotos, plantillas y checklists se guardan en este dispositivo. Inicia sesión con Google cuando quieras sincronizar con tu equipo.
              </p>
            </div>
            {onSignInGoogle && (
              <button
                type="button"
                onClick={onSignInGoogle}
                className="px-4 py-2 rounded-xl gc-btn-primary text-xs font-bold shadow-xs cursor-pointer shrink-0"
              >
                Iniciar sesión con Google
              </button>
            )}
          </div>
        )}

        {/* Perfil de Uso: Gerente / Administrador vs Líder de Punto */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Perfil de uso de la aplicación</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Cambia entre la vista limpia para Líderes de Punto y las herramientas completas de Gerente / Administrador.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {(
              [
                {
                  id: 'leader' as const,
                  title: 'Líder de Punto / Usuario',
                  desc: 'Vista limpia: cámara, tu álbum, checklists y escáner.',
                  icon: Store,
                },
                {
                  id: 'manager' as const,
                  title: 'Gerente / Administrador',
                  desc: 'Control total: tiendas, plantillas Excel, revisión e informes.',
                  icon: Briefcase,
                },
              ]
            ).map((opt) => {
              const active = (settings.profileMode || 'manager') === opt.id;
              const Icon = opt.icon;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    onUpdateSettings({profileMode: opt.id, profileModeSelected: true});
                    onNotify(`Perfil cambiado a ${opt.title}.`);
                  }}
                  className={`flex items-start gap-3 p-3 rounded-xl border text-left transition-all cursor-pointer ${
                    active
                      ? 'gc-surface-soft gc-border-accent shadow-2xs'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <span
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      active ? 'gc-bg-accent text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-slate-900">{opt.title}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">{opt.desc}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Group 0: Mi Tarjeta de Visita Corporativa (Teléfono y Correo Corporativo para plantillas de marca) */}
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Mi Tarjeta de Visita Corporativa</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Se muestra automáticamente en la barra blanca inferior de Juan Valdez, Popsy y Popsy + Kokoriko.
              </p>
            </div>
            <button
              type="button"
              onClick={() => avatarFileInputRef.current?.click()}
              title="Cambiar foto de perfil"
              className="relative w-12 h-12 rounded-full border-2 border-slate-200 bg-slate-100 overflow-hidden shrink-0 flex items-center justify-center group cursor-pointer"
            >
              {avatarPreview ? (
                <img
                  src={avatarPreview}
                  alt="Avatar corporativo"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <UserIcon className="w-5 h-5 text-slate-400" />
              )}
              <span className="absolute inset-0 bg-slate-950/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                <Camera className="w-4 h-4 text-white" />
              </span>
            </button>
            <input
              ref={avatarFileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleAvatarUpload}
            />
          </div>

          <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 mb-1">
                <Briefcase className="w-3.5 h-3.5 text-slate-400" />
                <span>Cargo / Título</span>
              </label>
              <AndroidSafeInput
                type="text"
                value={corporateProfile.title}
                onValueChange={(val) => onUpdateCorporateProfile({title: val})}
                placeholder="Ej. GD Distrito Montería"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-900 gc-focus"
              />
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 mb-1">
                <UserIcon className="w-3.5 h-3.5 text-slate-400" />
                <span>Nombre completo</span>
              </label>
              <AndroidSafeInput
                type="text"
                value={corporateProfile.fullName}
                onValueChange={(val) => onUpdateCorporateProfile({fullName: val})}
                placeholder="Ej. María Fernanda López"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-900 gc-focus"
              />
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 mb-1">
                <Phone className="w-3.5 h-3.5 text-slate-400" />
                <span>Teléfono corporativo</span>
              </label>
              <AndroidSafeInput
                type="tel"
                value={corporateProfile.phone}
                onValueChange={(val) => onUpdateCorporateProfile({phone: val})}
                placeholder="Ej. +57 310 555 1234"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono-tabular text-slate-900 gc-focus"
              />
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 mb-1">
                <Mail className="w-3.5 h-3.5 text-slate-400" />
                <span>Correo corporativo</span>
              </label>
              <AndroidSafeInput
                type="email"
                value={corporateProfile.email}
                onValueChange={(val) => onUpdateCorporateProfile({email: val})}
                placeholder="nombre@comercialallan.com"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 gc-focus"
              />
            </div>
          </div>
        </div>

        {/* Group 1: Almacenamiento, Google Drive & Nombres de archivo (Screenshot 2) */}
        <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
          <div className="p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl gc-icon-tile flex items-center justify-center shrink-0">
                <FolderOpen className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">
                  Ubicación para el guardado de fotos
                </p>
                <p className="text-xs text-slate-500 truncate">{settings.saveLocationLabel}</p>
              </div>
            </div>
            <AndroidSafeInput
              type="text"
              value={settings.saveLocationLabel}
              onValueChange={(val) => onUpdateSettings({saveLocationLabel: val})}
              className="text-right text-xs font-medium text-slate-700 border border-slate-200 rounded-lg px-2.5 py-1.5 w-40 gc-focus"
            />
          </div>

          <div className="p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="w-9 h-9 rounded-xl gc-icon-tile flex items-center justify-center shrink-0">
                <CloudUpload className="w-4 h-4" />
              </span>
              <div>
                <p className="text-sm font-semibold text-slate-900">Google Drive</p>
                <p className="text-xs text-slate-500">
                  {hasDriveToken
                    ? 'Conectado con permiso de archivos GeoCam (drive.file)'
                    : 'Reconecta tu cuenta Google para subir carpetas directo a Drive'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onReconnectDrive}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                hasDriveToken
                  ? 'gc-btn-soft'
                  : 'gc-btn-primary'
              }`}
            >
              {hasDriveToken ? 'Conectado' : 'Conectar'}
            </button>
          </div>

          <div className="p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-slate-900">Nombre automático del archivo</p>
              <span className="text-[11px] font-mono-tabular text-slate-400">.jpg / .webm</span>
            </div>
            <AndroidSafeInput
              type="text"
              value={settings.fileNamePattern}
              onValueChange={(val) => onUpdateSettings({fileNamePattern: val})}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono-tabular text-slate-800 gc-focus"
            />
            <div className="flex flex-wrap gap-1.5">
              {['{PROYECTO}', '{FECHA}', '{HORA}'].map((tok) => (
                <button
                  key={tok}
                  type="button"
                  onClick={() => appendToken(tok)}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-mono-tabular font-semibold text-slate-700 cursor-pointer"
                >
                  + {tok}
                </button>
              ))}
            </div>
          </div>

          <label className="p-4 flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Guardar automáticamente la foto original
              </p>
              <p className="text-xs text-slate-500">
                Guardar dos fotos: una con sello y otra original sin marca de agua.
              </p>
            </div>
            <input
              type="checkbox"
              checked={settings.autoSaveOriginal}
              onChange={(e) => onUpdateSettings({autoSaveOriginal: e.target.checked})}
              className="w-5 h-5 gc-check cursor-pointer"
            />
          </label>
        </div>

        {/* Group 2: Apariencia (Color Botonera) + Cámara y Óptica */}
        <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
          <div className="p-4 space-y-3">
            <div>
              <p className="text-sm font-bold text-slate-900">
                Color de la botonera y controles
              </p>
              <p className="text-xs text-slate-500">
                Elige el color de los botones de cámara, zoom y navegación.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {UI_THEME_LIST.map((themeItem) => {
                const active = (settings.uiTheme || 'cookie_mint') === themeItem.id;
                return (
                  <button
                    key={themeItem.id}
                    type="button"
                    onClick={() => {
                      onUpdateSettings({uiTheme: themeItem.id as UiThemePreset});
                      onNotify(`Estilo "${themeItem.label}" aplicado.`);
                    }}
                    className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      active
                        ? 'gc-surface-soft gc-border-accent shadow-2xs'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className="w-8 h-8 rounded-xl shrink-0 shadow-xs border border-black/10"
                      style={themeItem.swatchStyle}
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">{themeItem.label}</p>
                      <p className="text-[10px] text-slate-500 truncate">{themeItem.subtitle}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selector de color del Ícono de la aplicación (visible para todos en Android y Web) */}
          <div className="p-4 space-y-3">
            <div>
              <p className="text-sm font-bold text-slate-900">
                Ícono de la aplicación
              </p>
              <p className="text-xs text-slate-500">
                Escoge el color del ícono de GeoCam en tu pantalla de inicio y dentro de la app.
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {APP_ICON_OPTIONS.map((iconOpt) => {
                const active = (settings.appIconColor || 'verde') === iconOpt.id;
                return (
                  <button
                    key={iconOpt.id}
                    type="button"
                    onClick={() => {
                      onUpdateSettings({appIconColor: iconOpt.id as AppIconColor});
                      const {nativeApplied} = applyAppIconChoice(iconOpt.id, true);
                      if (nativeApplied) {
                        onNotify(
                          `Ícono "${iconOpt.label}" aplicado. El ícono en Android se actualizará en unos segundos.`,
                        );
                      } else {
                        onNotify(`Ícono "${iconOpt.label}" seleccionado.`);
                      }
                    }}
                    className={`flex flex-col items-center gap-2 p-2.5 rounded-2xl border transition-all cursor-pointer ${
                      active
                        ? 'gc-surface-soft gc-border-accent shadow-2xs'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="relative">
                      <img
                        src={iconOpt.src192}
                        alt={`Ícono ${iconOpt.label}`}
                        referrerPolicy="no-referrer"
                        style={{backgroundColor: iconOpt.bgHex}}
                        className="w-14 h-14 rounded-2xl shadow-md border border-black/10 object-cover"
                      />
                      {active && (
                        <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full gc-bg-accent text-white flex items-center justify-center shadow-sm">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] font-bold text-slate-800 text-center leading-tight">
                      {iconOpt.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-slate-900">Resolución de la foto</p>
              <p className="text-xs text-slate-500">
                Recomendado para este dispositivo: 1440×1920 (~0.85 MB)
              </p>
            </div>
            <select
              value={settings.resolution}
              onChange={(e) =>
                onUpdateSettings({resolution: e.target.value as PhotoResolutionOption})
              }
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold bg-white gc-focus"
            >
              <option value="high">Alta (1920px)</option>
              <option value="recommended">Recomendada (1440px)</option>
              <option value="compact">Compacta (1080px)</option>
            </select>
          </div>

          <label className="p-4 flex items-center justify-between gap-3 cursor-pointer">
            <span className="text-sm font-semibold text-slate-900">Reflejar cámara frontal</span>
            <input
              type="checkbox"
              checked={settings.mirrorFrontCamera}
              onChange={(e) => onUpdateSettings({mirrorFrontCamera: e.target.checked})}
              className="w-5 h-5 gc-check cursor-pointer"
            />
          </label>

          <label className="p-4 flex items-center justify-between gap-3 cursor-pointer">
            <span className="text-sm font-semibold text-slate-900">Cuadrículas</span>
            <input
              type="checkbox"
              checked={settings.showGrid}
              onChange={(e) => onUpdateSettings({showGrid: e.target.checked})}
              className="w-5 h-5 gc-check cursor-pointer"
            />
          </label>

          <label className="p-4 flex items-center justify-between gap-3 cursor-pointer">
            <span className="text-sm font-semibold text-slate-900">Sonido del obturador</span>
            <input
              type="checkbox"
              checked={settings.shutterSound}
              onChange={(e) => onUpdateSettings({shutterSound: e.target.checked})}
              className="w-5 h-5 gc-check cursor-pointer"
            />
          </label>

          <div className="p-4 flex items-center justify-between gap-3">
            <span className="text-sm font-semibold text-slate-900">Orientación de Plantilla</span>
            <select
              value={settings.templateOrientation}
              onChange={(e) =>
                onUpdateSettings({templateOrientation: e.target.value as TemplateOrientation})
              }
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold bg-white gc-focus"
            >
              <option value="auto">Automático</option>
              <option value="portrait">Vertical</option>
              <option value="landscape">Horizontal</option>
            </select>
          </div>

          <div className="p-4 space-y-2.5">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-sm font-semibold text-slate-900">Sello Oficial</p>
                <p className="text-xs text-slate-500">
                  Marca institucional en la esquina inferior derecha de la foto.
                </p>
              </div>
              <input
                type="checkbox"
                checked={settings.showOfficialStamp}
                onChange={(e) => onUpdateSettings({showOfficialStamp: e.target.checked})}
                className="w-5 h-5 gc-check cursor-pointer"
              />
            </label>
            {settings.showOfficialStamp && (
              <AndroidSafeInput
                type="text"
                value={settings.officialStampText}
                onValueChange={(val) => onUpdateSettings({officialStampText: val})}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs gc-focus"
                placeholder="Texto del sello oficial..."
              />
            )}
          </div>

          <label className="p-4 flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <p className="text-sm font-semibold text-slate-900">Código de Foto (Lateral)</p>
              <p className="text-xs text-slate-500">
                Rota el código de 14 caracteres en el borde derecho de la evidencia.
              </p>
            </div>
            <input
              type="checkbox"
              checked={settings.photoCodeLateral}
              onChange={(e) => onUpdateSettings({photoCodeLateral: e.target.checked})}
              className="w-5 h-5 gc-check cursor-pointer"
            />
          </label>
        </div>

        {/* Group 3: Idioma, Plantilla de Empresa y Compilar APK Android Studio */}
        <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
          <div className="p-4 flex items-center justify-between gap-3">
            <span className="flex items-center gap-2.5 text-sm font-semibold text-slate-900">
              <Globe className="w-4 h-4 text-slate-500" />
              <span>Idioma</span>
            </span>
            <select
              value={settings.language}
              onChange={(e) => onUpdateSettings({language: e.target.value as 'es' | 'en'})}
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold bg-white"
            >
              <option value="es">Español</option>
              <option value="en">English</option>
            </select>
          </div>

          <button
            type="button"
            onClick={onShareCompanyTemplate}
            className="w-full p-4 flex items-center justify-between text-left hover:bg-slate-50 cursor-pointer"
          >
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Enviar mi plantilla de la empresa
              </p>
              <p className="text-xs text-slate-500">
                Copia tu configuración de sello para que todos tus colegas la usen.
              </p>
            </div>
            <span className="w-9 h-9 rounded-xl gc-icon-tile flex items-center justify-center shrink-0">
              <Share2 className="w-4 h-4" />
            </span>
          </button>

          {/* Módulo de Actualizaciones de la app */}
          <div className="p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl gc-icon-tile flex items-center justify-center shrink-0">
                  <RefreshCw className={`w-4 h-4 ${otaChecking || otaApplying ? 'animate-spin' : ''}`} />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-bold text-slate-900">
                      {isStudioHost ? 'Actualizaciones OTA (Vercel)' : 'Actualizaciones de la app'}
                    </p>
                    <span className="px-2 py-0.5 rounded-lg gc-surface-soft text-[10px] font-mono-tabular font-bold">
                      {isStudioHost
                        ? `v${CURRENT_APP_VERSION} · ${CURRENT_BUILD_ID}`
                        : `v${CURRENT_APP_VERSION}`}
                    </span>
                    {isStudioHost && isNativeCapacitorApp() && (
                      <span className="px-2 py-0.5 rounded-lg gc-surface-soft text-[10px] font-bold">
                        APK Nativo
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {isStudioHost
                      ? 'Vinculado a producción en Vercel para actualizar celulares automáticamente sin volver a generar el APK.'
                      : 'Comprueba si hay una versión nueva disponible para mantener GeoCam actualizado.'}
                  </p>
                </div>
              </div>
            </div>

            {isStudioHost && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-slate-600 block">
                  Servidor de producción OTA (Vercel)
                </label>
                <div className="flex items-center gap-2">
                  <AndroidSafeInput
                    type="url"
                    value={otaUrlInput}
                    debounceMs={0}
                    onValueChange={(val) => setOtaUrlInput(val)}
                    placeholder={DEFAULT_VERCEL_OTA_URL}
                    className="flex-1 min-w-0 rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono-tabular text-slate-800 gc-focus"
                  />
                  {otaUrlInput !== DEFAULT_VERCEL_OTA_URL && (
                    <button
                      type="button"
                      onClick={() => {
                        const def = resetOtaBaseUrl();
                        setOtaUrlInput(def);
                        onNotify('URL OTA restablecida a geocam-android-studio.vercel.app');
                      }}
                      title="Restablecer URL de Vercel"
                      className="p-2 rounded-xl border border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-50 cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={otaChecking || otaApplying}
                onClick={handleCheckOta}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl gc-btn-primary text-xs font-bold disabled:opacity-60 cursor-pointer shadow-xs"
              >
                {otaChecking ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>{otaChecking ? 'Verificando...' : 'Buscar actualización'}</span>
              </button>

              {(isStudioHost || otaResult?.status === 'update_available') && (
                <button
                  type="button"
                  disabled={otaApplying}
                  onClick={handleApplyOta}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold disabled:opacity-60 cursor-pointer ${
                    otaResult?.status === 'update_available'
                      ? 'gc-btn-primary shadow-xs'
                      : 'gc-btn-soft'
                  }`}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    {otaApplying
                      ? 'Actualizando...'
                      : otaResult?.status === 'update_available'
                      ? `Instalar v${otaResult.remote?.version} ahora`
                      : 'Forzar recarga OTA'}
                  </span>
                </button>
              )}
            </div>

            {otaResult && (
              <div
                className={`rounded-xl px-3 py-2.5 text-xs border ${
                  otaResult.status === 'update_available'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : otaResult.status === 'up_to_date'
                    ? 'gc-surface-soft text-slate-900'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                <p className="font-semibold">{otaResult.message}</p>
                {otaResult.remote?.notes && (
                  <p className="text-[11px] opacity-85 mt-0.5">{otaResult.remote.notes}</p>
                )}
              </div>
            )}

            {lastOtaCheck && (
              <p className="text-[11px] text-slate-400 font-mono-tabular">
                Última comprobación: {new Date(lastOtaCheck).toLocaleString('es-CO')}
              </p>
            )}
          </div>

          {canSeeApkBuildGuide && (
            <>
              <button
                type="button"
                onClick={() => setShowApkGuide((v) => !v)}
                className="w-full p-4 flex items-center justify-between text-left hover:bg-slate-50 cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <Terminal className="w-4 h-4 text-slate-700 shrink-0" />
                  <p className="text-sm font-bold text-slate-900">
                    Guía de compilación, ícono y comandos Capacitor
                  </p>
                </div>
                {showApkGuide ? (
                  <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                )}
              </button>

              {showApkGuide && (
                <div className="p-4 bg-white space-y-4 text-xs">
                  {/* Icon previews: Estándar & Circular One UI */}
                  <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-3.5 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex flex-wrap items-center gap-5">
                      <div className="flex items-center gap-2.5">
                        <img
                          src={getAppIconOption(settings.appIconColor).src192}
                          alt="Ícono Estándar GeoCam"
                          referrerPolicy="no-referrer"
                          style={{backgroundColor: getAppIconOption(settings.appIconColor).bgHex}}
                          className="w-12 h-12 rounded-2xl shadow-md border border-slate-200 object-cover"
                        />
                        <span className="text-xs font-semibold text-slate-700">Estándar</span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <img
                          src={getAppIconOption(settings.appIconColor).srcMaskable}
                          alt="Ícono Circular One UI GeoCam"
                          referrerPolicy="no-referrer"
                          style={{backgroundColor: getAppIconOption(settings.appIconColor).bgHex}}
                          className="w-12 h-12 rounded-full shadow-md border border-slate-200 object-cover"
                        />
                        <span className="text-xs font-semibold text-slate-700">Circular One UI</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={downloadingZip}
                      onClick={handleDownloadAndroidZip}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl gc-btn-primary disabled:opacity-60 font-bold shadow-xs cursor-pointer"
                    >
                      {downloadingZip ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Download className="w-4 h-4" />
                      )}
                      <span>{downloadingZip ? 'Empaquetando .ZIP...' : 'Descargar proyecto .ZIP'}</span>
                    </button>
                  </div>

                  {/* 4 numbered steps matching owner's preferred Capacitor workflow */}
                  <ol className="space-y-1.5 text-xs text-slate-600 leading-relaxed pl-1">
                    <li>
                      1. Descarga y descomprime el proyecto <strong className="text-slate-900">.zip</strong> en tu computador.
                    </li>
                    <li>
                      2. Ejecuta los 3 comandos Capacitor abajo dentro de la carpeta (configuran permisos, OTA Vercel e íconos).
                    </li>
                    <li>
                      3. En Android Studio ve a{' '}
                      <strong className="text-slate-900">
                        Build → Generate App Bundles or APKs → Generate APKs
                      </strong>
                      .
                    </li>
                    <li>
                      4. Instala{' '}
                      <code className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-900 font-mono-tabular font-semibold">
                        app-debug.apk
                      </code>{' '}
                      en tu celular y activa los permisos desde <strong className="text-slate-900">Permisos</strong>.
                    </li>
                  </ol>

                  {/* 3-Command Capacitor Block */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                        <Terminal className="w-3.5 h-3.5 text-slate-500" />
                        <span>Comandos Capacitor</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(CAPACITOR_3_COMMANDS).catch(() => {});
                          onNotify('3 comandos Capacitor copiados al portapapeles.');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copiar</span>
                      </button>
                    </div>

                    <pre className="rounded-2xl bg-[#0B1224] text-slate-100 p-4 font-mono-tabular text-xs leading-relaxed overflow-x-auto select-all border border-slate-800">
{CAPACITOR_3_COMMANDS}
                    </pre>

                    <div className="flex items-center gap-2 text-[11px] text-slate-500">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>
                        El proyecto ya incluye <code className="font-mono-tabular text-slate-700">capacitor.config.json</code> conectado a{' '}
                        <code className="font-mono-tabular text-slate-700">geocam-android-studio.vercel.app</code> y{' '}
                        <code className="font-mono-tabular text-slate-700">compilar-android.bat</code>.
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          <div className="p-4 flex items-center justify-between text-xs text-slate-500">
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 gc-icon-accent" />
              <span>GeoCam v{CURRENT_APP_VERSION} · Sin anuncios</span>
            </span>
            {isStudioHost && <span className="font-mono-tabular">com.geocam.fieldapp</span>}
          </div>
        </div>
      </div>
    </div>
  );
};
