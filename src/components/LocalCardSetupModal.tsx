import React, {useEffect, useRef, useState} from 'react';
import type {User} from 'firebase/auth';
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Camera,
  Check,
  CheckCircle2,
  CloudUpload,
  Copy,
  Download,
  IdCard,
  Loader2,
  Mail,
  Palette,
  Phone,
  PlusCircle,
  Smartphone,
  User as UserIcon,
  UserPlus,
  Users,
} from 'lucide-react';
import type {CorporateProfile, Teamspace} from '../types/geocam';
import {
  APP_ICON_OPTIONS,
  getUiTheme,
  UI_THEME_LIST,
  type AppIconColor,
  type UiThemePreset,
} from '../lib/uiTheme';
import {getPublicApkDownloadUrl, isNativeCapacitorApp} from '../lib/otaUpdater';
import {AndroidSafeInput} from './AndroidSafeInput';

export const ONBOARDING_RESUME_WORKSPACE_KEY = 'geocam_onboarding_resume_workspace_v1';

export type OnboardingStep = 'card' | 'workspace' | 'appearance';

interface LocalCardSetupModalProps {
  open: boolean;
  initialStep?: OnboardingStep;
  initialProfile: CorporateProfile;
  pendingJoinCode?: string;
  user: User | null;
  hasDriveToken: boolean;
  signingIn: boolean;
  activeTeam: Teamspace | null;
  uiThemePreset: UiThemePreset;
  appIconColor: AppIconColor;
  onSelectUiTheme: (preset: UiThemePreset) => void;
  onSelectAppIconColor: (color: AppIconColor) => void;
  onSaveProfile: (profile: CorporateProfile) => void;
  onSignInGoogle: (includeDrive: boolean) => Promise<void>;
  onCreateTeam: (name: string, company: string) => Promise<Teamspace | null>;
  onJoinTeam: (code: string) => Promise<boolean>;
  onFinish: () => void;
  onNotify: (msg: string) => void;
}

export const LocalCardSetupModal: React.FC<LocalCardSetupModalProps> = ({
  open,
  initialStep = 'card',
  initialProfile,
  pendingJoinCode = '',
  user,
  hasDriveToken,
  signingIn,
  activeTeam,
  uiThemePreset,
  appIconColor,
  onSelectUiTheme,
  onSelectAppIconColor,
  onSaveProfile,
  onSignInGoogle,
  onCreateTeam,
  onJoinTeam,
  onFinish,
  onNotify,
}) => {
  const [step, setStep] = useState<OnboardingStep>(initialStep);
  const uiTheme = getUiTheme(uiThemePreset);
  const isNativeApk = isNativeCapacitorApp();
  const [downloadingApk, setDownloadingApk] = useState(false);

  // Step 1: Individual Business Card (blank on new install)
  const [fullName, setFullName] = useState(initialProfile.fullName || '');
  const [title, setTitle] = useState(initialProfile.title || '');
  const [phone, setPhone] = useState(initialProfile.phone || '');
  const [email, setEmail] = useState(initialProfile.email || '');
  const [avatarDataUrl, setAvatarDataUrl] = useState(initialProfile.avatarDataUrl || '');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Step 2: Team Setup (Create as Leader OR Join with Code)
  const [teamAction, setTeamAction] = useState<'choose' | 'create' | 'join'>(
    pendingJoinCode ? 'join' : 'choose',
  );
  const [teamName, setTeamName] = useState('');
  const [teamCompany, setTeamCompany] = useState('');
  const [joinCode, setJoinCode] = useState(pendingJoinCode || '');
  const [teamBusy, setTeamBusy] = useState(false);
  const [teamError, setTeamError] = useState('');
  const [createdTeam, setCreatedTeam] = useState<Teamspace | null>(null);
  const [joinedDone, setJoinedDone] = useState(false);

  useEffect(() => {
    if (open) {
      setStep(initialStep);
    }
  }, [open, initialStep]);

  useEffect(() => {
    if (pendingJoinCode) {
      setJoinCode(pendingJoinCode);
      setTeamAction('join');
    }
  }, [pendingJoinCode]);

  const handleDownloadHostedApk = async () => {
    if (downloadingApk) return;
    if (pendingJoinCode) {
      navigator.clipboard?.writeText(pendingJoinCode).catch(() => {});
    }
    setDownloadingApk(true);
    const apkUrl = getPublicApkDownloadUrl();
    try {
      const probe = await fetch(apkUrl, {method: 'HEAD'});
      const ct = (probe.headers.get('content-type') || '').toLowerCase();
      if (probe.ok && !ct.includes('text/html')) {
        const a = document.createElement('a');
        a.href = apkUrl;
        a.download = 'GeoCam.apk';
        document.body.appendChild(a);
        a.click();
        a.remove();
        onNotify(
          pendingJoinCode
            ? `Descargando GeoCam.apk. Tu código ${pendingJoinCode} ya quedó copiado para pegarlo al abrir la app.`
            : 'Descargando GeoCam.apk...',
        );
      } else {
        onNotify(
          'El archivo GeoCam.apk aún no está subido en Vercel (public/downloads/GeoCam.apk). Puedes continuar aquí mismo.',
        );
      }
    } catch {
      onNotify(
        'No se encontró el APK en el servidor. Puedes usar e instalar la app directamente desde aquí.',
      );
    } finally {
      setDownloadingApk(false);
    }
  };

  if (!open) return null;

  const stepIndex = step === 'card' ? 1 : step === 'workspace' ? 2 : 3;

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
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
        setAvatarDataUrl(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const persistCardFields = () => {
    onSaveProfile({
      fullName: fullName.trim(),
      title: title.trim(),
      phone: phone.trim(),
      email: email.trim(),
      avatarDataUrl,
    });
  };

  const handleContinueToWorkspace = (e: React.FormEvent) => {
    e.preventDefault();
    persistCardFields();
    setStep('workspace');
  };

  const handleFinishAll = () => {
    if (fullName.trim() || title.trim() || phone.trim() || email.trim() || avatarDataUrl) {
      persistCardFields();
    }
    try {
      localStorage.removeItem(ONBOARDING_RESUME_WORKSPACE_KEY);
    } catch {
      // ignore
    }
    onFinish();
  };

  const handleGoogleConnect = async () => {
    setTeamError('');
    try {
      localStorage.setItem(ONBOARDING_RESUME_WORKSPACE_KEY, '1');
    } catch {
      // ignore
    }
    await onSignInGoogle(true);
  };

  const handleCreateLeaderTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teamName.trim() || teamBusy) return;
    setTeamBusy(true);
    setTeamError('');
    try {
      const created = await onCreateTeam(teamName.trim(), teamCompany.trim());
      if (created) {
        setCreatedTeam(created);
      } else {
        setTeamError('No se pudo crear el equipo. Intenta nuevamente.');
      }
    } catch {
      setTeamError('Ocurrió un error al crear el equipo.');
    } finally {
      setTeamBusy(false);
    }
  };

  const handleJoinByCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim() || teamBusy) return;
    setTeamBusy(true);
    setTeamError('');
    try {
      const ok = await onJoinTeam(joinCode.trim().toUpperCase());
      if (ok) {
        setJoinedDone(true);
      } else {
        setTeamError('Código no encontrado. Verifica el código que te dio tu líder.');
      }
    } catch {
      setTeamError('No se pudo unir al equipo. Revisa tu conexión.');
    } finally {
      setTeamBusy(false);
    }
  };

  const copyInviteCode = (code: string) => {
    navigator.clipboard?.writeText(code).catch(() => {});
    onNotify(`Código ${code} copiado para compartir con tu equipo.`);
  };

  const headerMeta =
    step === 'card'
      ? {
          kicker: 'Paso 1 de 3 · Perfil local',
          title: 'Configura tu Tarjeta de Visita',
          Icon: IdCard,
        }
      : step === 'workspace'
      ? {
          kicker: 'Paso 2 de 3 · Opcional',
          title: 'Google Drive y Equipo',
          Icon: Users,
        }
      : {
          kicker: 'Paso 3 de 3 · Personalización',
          title: 'Colores e Ícono de tu App',
          Icon: Palette,
        };

  const HeaderIcon = headerMeta.Icon;

  return (
    <div className="fixed inset-0 z-50 bg-[#090B10]/85 backdrop-blur-sm safe-area-shell flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div className="w-full max-w-md rounded-3xl bg-white text-slate-900 shadow-2xl border border-slate-200/90 overflow-hidden my-auto">
        {/* Refined Matte Dark Header with Dynamic Active Theme Accent */}
        <div className="bg-[#0D1017] text-white px-5 py-4 space-y-3">
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 border"
              style={{
                backgroundColor: uiTheme.softBg,
                borderColor: uiTheme.softBorder,
              }}
            >
              <HeaderIcon className="w-5 h-5" style={{color: uiTheme.textOnDark}} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium text-zinc-400">{headerMeta.kicker}</p>
              <h2 className="text-[17px] font-bold tracking-tight leading-snug text-white">
                {headerMeta.title}
              </h2>
            </div>
          </div>

          {/* 3-Step Segmented Progress Indicator */}
          <div className="grid grid-cols-3 gap-1.5">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-1 rounded-full transition-all duration-200"
                style={{
                  background: idx <= stepIndex ? uiTheme.activeBg : 'rgba(255,255,255,0.16)',
                }}
              />
            ))}
          </div>
        </div>

        {/* STEP 1: Clean Individual Business Card */}
        {step === 'card' && (
          <form onSubmit={handleContinueToWorkspace} className="p-5 space-y-3.5">
            {pendingJoinCode && (
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-slate-500">
                      Invitación de equipo detectada
                    </p>
                    <p className="text-sm font-mono-tabular font-bold text-slate-900 tracking-wider">
                      {pendingJoinCode}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyInviteCode(pendingJoinCode)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copiar</span>
                  </button>
                </div>
                {!isNativeApk && (
                  <button
                    type="button"
                    disabled={downloadingApk}
                    onClick={handleDownloadHostedApk}
                    style={{background: uiTheme.activeBg}}
                    className="w-full py-2 px-3 rounded-xl text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 active:scale-[0.98] transition-transform"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {downloadingApk
                        ? 'Buscando GeoCam.apk...'
                        : 'Descargar app Android (.APK) y copiar código'}
                    </span>
                  </button>
                )}
              </div>
            )}

            <p className="text-[13px] text-slate-600 leading-relaxed">
              Ingresa tus datos para la tarjeta de visita de tus fotos. Se guardan solo en este
              dispositivo y puedes editarlos cuando quieras.
            </p>

            {/* Avatar Picker */}
            <div className="flex items-center gap-3.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="relative w-16 h-16 rounded-full bg-slate-100 border border-slate-300 hover:border-slate-500 flex items-center justify-center overflow-hidden shrink-0 cursor-pointer transition-colors"
              >
                {avatarDataUrl ? (
                  <img src={avatarDataUrl} alt="Tu foto" className="w-full h-full object-cover" />
                ) : (
                  <Camera className="w-6 h-6 text-slate-400" />
                )}
              </button>
              <div className="min-w-0">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  style={{color: uiTheme.textOnLight}}
                  className="text-xs font-semibold hover:underline cursor-pointer"
                >
                  {avatarDataUrl ? 'Cambiar foto de perfil' : 'Subir tu foto (opcional)'}
                </button>
                <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                  Aparecerá en tu tarjeta de visita en las fotos.
                </p>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handlePhotoUpload}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nombre completo
              </label>
              <div className="relative">
                <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <AndroidSafeInput
                  type="text"
                  value={fullName}
                  debounceMs={0}
                  onValueChange={(val) => setFullName(val)}
                  placeholder="Ej. María Fernanda López"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Cargo / Distrito
              </label>
              <div className="relative">
                <Briefcase className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <AndroidSafeInput
                  type="text"
                  value={title}
                  debounceMs={0}
                  onValueChange={(val) => setTitle(val)}
                  placeholder="Ej. GD / Supervisor de Operaciones"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Teléfono</label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <AndroidSafeInput
                    type="tel"
                    value={phone}
                    debounceMs={0}
                    onValueChange={(val) => setPhone(val)}
                    placeholder="+57 310 555 1234"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Correo corporativo
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <AndroidSafeInput
                    type="email"
                    value={email}
                    debounceMs={0}
                    onValueChange={(val) => setEmail(val)}
                    placeholder="nombre@empresa.com"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                  />
                </div>
              </div>
            </div>

            <div className="pt-1.5 space-y-2">
              <button
                type="submit"
                style={{background: uiTheme.activeBg}}
                className="w-full min-h-[46px] py-3 rounded-xl text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer shadow-sm active:scale-[0.99] transition-transform"
              >
                <span>Siguiente: Google y Equipo</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  persistCardFields();
                  setStep('appearance');
                }}
                className="w-full py-2 rounded-xl text-xs font-medium text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                Saltar equipo e ir a colores e ícono
              </button>
            </div>
          </form>
        )}

        {/* STEP 2: Optional Google + Drive + Create Leader Team / Join Team with Code */}
        {step === 'workspace' && (
          <div className="p-5 space-y-4">
            {!user ? (
              <>
                <p className="text-[13px] text-slate-600 leading-relaxed">
                  Conecta tu cuenta de Google si deseas subir informes a{' '}
                  <strong className="font-semibold text-slate-900">Google Drive</strong>, crear un
                  equipo como líder o unirte al equipo con un código.
                </p>

                <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-slate-50/70">
                  <div className="flex items-start gap-3 p-3.5">
                    <CloudUpload
                      className="w-4.5 h-4.5 shrink-0 mt-0.5"
                      style={{color: uiTheme.textOnLight}}
                    />
                    <div className="text-xs">
                      <p className="font-semibold text-slate-900">Respaldo en Google Drive</p>
                      <p className="text-slate-500 text-[11px] mt-0.5">
                        Sube evidencias e informes directo a tu Drive en un toque.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3 p-3.5">
                    <Users
                      className="w-4.5 h-4.5 shrink-0 mt-0.5"
                      style={{color: uiTheme.textOnLight}}
                    />
                    <div className="text-xs">
                      <p className="font-semibold text-slate-900">Líder o miembro de equipo</p>
                      <p className="text-slate-500 text-[11px] mt-0.5">
                        Crea tu equipo con código propio o únete con el código de tu líder.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    disabled={signingIn}
                    onClick={handleGoogleConnect}
                    style={{background: uiTheme.activeBg}}
                    className="w-full min-h-[46px] py-3 rounded-xl disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer shadow-sm active:scale-[0.99] transition-transform"
                  >
                    {signingIn ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <CloudUpload className="w-4 h-4" />
                    )}
                    <span>
                      {signingIn ? 'Conectando con Google...' : 'Conectar cuenta de Google y Drive'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setStep('appearance')}
                    className="w-full min-h-[44px] py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <span>Omitir por ahora · Elegir colores e ícono</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setStep('card')}
                    className="w-full py-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Volver a mi Tarjeta de Visita</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                {/* Signed-in Google & Drive Banner */}
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span className="truncate">{user.displayName || user.email}</span>
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {hasDriveToken
                        ? 'Google y Google Drive conectados'
                        : 'Cuenta Google conectada (Drive opcional)'}
                    </p>
                  </div>
                  {!hasDriveToken && (
                    <button
                      type="button"
                      disabled={signingIn}
                      onClick={() => onSignInGoogle(true)}
                      style={{background: uiTheme.activeBg}}
                      className="px-3 py-1.5 rounded-lg text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                    >
                      Activar Drive
                    </button>
                  )}
                </div>

                {/* Team Setup Result: Created as Leader */}
                {createdTeam ? (
                  <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-2.5 text-center">
                    <p className="text-xs font-semibold text-slate-900">
                      Equipo &ldquo;{createdTeam.name}&rdquo; creado como líder
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Comparte este código con tu equipo para que se unan desde su celular:
                    </p>
                    <div className="flex items-center justify-center gap-2">
                      <span className="px-3.5 py-2 rounded-xl bg-white border border-slate-300 font-mono-tabular text-base font-bold tracking-widest text-slate-900">
                        {createdTeam.inviteCode}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyInviteCode(createdTeam.inviteCode)}
                        style={{background: uiTheme.activeBg}}
                        className="px-3 py-2 rounded-xl text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copiar</span>
                      </button>
                    </div>
                  </div>
                ) : joinedDone && activeTeam ? (
                  <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200 p-4 text-center space-y-1">
                    <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto" />
                    <p className="text-sm font-bold text-emerald-950">
                      Te uniste a &ldquo;{activeTeam.name}&rdquo;
                    </p>
                    <p className="text-xs text-emerald-700">
                      Listo para compartir evidencia con tu equipo.
                    </p>
                  </div>
                ) : teamAction === 'choose' ? (
                  <div className="space-y-2.5">
                    <p className="text-xs font-semibold text-slate-700">
                      ¿Cómo deseas configurar tu equipo?
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setTeamError('');
                        setTeamAction('create');
                      }}
                      className="w-full p-3.5 rounded-2xl border border-slate-200 hover:border-slate-400 hover:bg-slate-50 text-left flex items-center gap-3 cursor-pointer transition-colors"
                    >
                      <div
                        className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                        style={{backgroundColor: uiTheme.softBg, color: uiTheme.textOnLight}}
                      >
                        <PlusCircle className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900">
                          Crear un nuevo equipo (Líder)
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Genera un código de grupo para invitar a tu equipo.
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setTeamError('');
                        setTeamAction('join');
                      }}
                      className="w-full p-3.5 rounded-2xl border border-slate-200 hover:border-slate-400 hover:bg-slate-50 text-left flex items-center gap-3 cursor-pointer transition-colors"
                    >
                      <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                        <UserPlus className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900">
                          Unirme a un equipo con código
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Ingresa el código del grupo que te pasó tu líder.
                        </p>
                      </div>
                    </button>
                  </div>
                ) : teamAction === 'create' ? (
                  <form onSubmit={handleCreateLeaderTeam} className="space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-slate-900">
                        Crear nuevo equipo como líder
                      </p>
                      <button
                        type="button"
                        onClick={() => setTeamAction('choose')}
                        style={{color: uiTheme.textOnLight}}
                        className="text-xs font-semibold cursor-pointer"
                      >
                        Cambiar opción
                      </button>
                    </div>
                    <AndroidSafeInput
                      type="text"
                      required
                      value={teamName}
                      debounceMs={0}
                      onValueChange={(val) => setTeamName(val)}
                      placeholder="Nombre del equipo (ej. Distrito Norte)"
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                    />
                    <AndroidSafeInput
                      type="text"
                      value={teamCompany}
                      debounceMs={0}
                      onValueChange={(val) => setTeamCompany(val)}
                      placeholder="Empresa / Marca (opcional)"
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                    />
                    {teamError && <p className="text-xs font-semibold text-red-600">{teamError}</p>}
                    <button
                      type="submit"
                      disabled={teamBusy || !teamName.trim()}
                      style={{background: uiTheme.activeBg}}
                      className="w-full py-2.5 rounded-xl disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
                    >
                      {teamBusy ? 'Creando equipo...' : 'Crear equipo y generar código'}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleJoinByCode} className="space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-slate-900">
                        Unirme con código del líder
                      </p>
                      <button
                        type="button"
                        onClick={() => setTeamAction('choose')}
                        style={{color: uiTheme.textOnLight}}
                        className="text-xs font-semibold cursor-pointer"
                      >
                        Cambiar opción
                      </button>
                    </div>
                    <AndroidSafeInput
                      type="text"
                      required
                      value={joinCode}
                      debounceMs={0}
                      transformOnCommit={(v) => v.toUpperCase()}
                      onValueChange={(val) => setJoinCode(val)}
                      placeholder="Ej. GC-7K9P2Q"
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-mono-tabular uppercase tracking-wider focus:outline-none focus:border-slate-900"
                    />
                    {teamError && <p className="text-xs font-semibold text-red-600">{teamError}</p>}
                    <button
                      type="submit"
                      disabled={teamBusy || !joinCode.trim()}
                      style={{background: uiTheme.activeBg}}
                      className="w-full py-2.5 rounded-xl disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
                    >
                      {teamBusy ? 'Buscando equipo...' : 'Unirme al equipo'}
                    </button>
                  </form>
                )}

                <button
                  type="button"
                  onClick={() => setStep('appearance')}
                  style={{background: uiTheme.activeBg}}
                  className="w-full min-h-[46px] py-3 rounded-xl text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer shadow-sm active:scale-[0.99] transition-transform"
                >
                  <span>Siguiente: Colores e Ícono de la App</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        )}

        {/* STEP 3: App Internal Color Palette & Device Launcher Icon Color */}
        {step === 'appearance' && (
          <div className="p-5 space-y-5">
            {/* Section A: App Internal UI / Controls Color */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-2">
                <Palette className="w-4 h-4 text-slate-700" />
                <div>
                  <h3 className="text-[13px] font-bold text-slate-900 leading-tight">
                    Color interno de la aplicación y botones
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Aplica a controles de cámara, visor, galería y navegación.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {UI_THEME_LIST.map((theme) => {
                  const selected = uiThemePreset === theme.id;
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      onClick={() => onSelectUiTheme(theme.id)}
                      style={selected ? {borderColor: theme.primary} : undefined}
                      className={`flex items-center gap-2.5 p-2.5 rounded-2xl border text-left transition-all cursor-pointer active:scale-[0.98] ${
                        selected
                          ? 'bg-slate-50 ring-1 ring-slate-900/10 shadow-2xs'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <span
                        className="w-8 h-8 rounded-xl shrink-0 flex items-center justify-center shadow-xs"
                        style={theme.swatchStyle}
                      >
                        {selected && <Check className="w-4 h-4 text-white stroke-[2.5]" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-semibold text-slate-900 truncate">
                          {theme.label}
                        </span>
                        <span className="block text-[10px] text-slate-500 truncate">
                          {theme.subtitle}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="h-px bg-slate-100" />

            {/* Section B: App Launcher Icon Color on Device */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-slate-700" />
                <div>
                  <h3 className="text-[13px] font-bold text-slate-900 leading-tight">
                    Ícono de la aplicación en tu dispositivo
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Elige el color del ícono que verás en la pantalla de tu celular.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2">
                {APP_ICON_OPTIONS.map((opt) => {
                  const selected = appIconColor === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onSelectAppIconColor(opt.id)}
                      style={selected ? {borderColor: opt.bgHex} : undefined}
                      className={`flex flex-col items-center gap-1.5 p-2 rounded-2xl border transition-all cursor-pointer active:scale-[0.97] ${
                        selected
                          ? 'bg-slate-50 ring-1 ring-slate-900/10 shadow-2xs'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="relative">
                        <img
                          src={opt.src192}
                          alt={`Ícono ${opt.label}`}
                          className="w-12 h-12 rounded-[14px] object-cover shadow-sm"
                          style={{backgroundColor: opt.bgHex}}
                        />
                        {selected && (
                          <span
                            className="absolute -top-1 -right-1 w-4.5 h-4.5 rounded-full text-white flex items-center justify-center ring-2 ring-white"
                            style={{backgroundColor: opt.bgHex}}
                          >
                            <Check className="w-2.5 h-2.5 stroke-[3]" />
                          </span>
                        )}
                      </div>
                      <span className="text-[10.5px] font-semibold text-slate-800 text-center leading-tight line-clamp-2">
                        {opt.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-1 space-y-2">
              <button
                type="button"
                onClick={handleFinishAll}
                style={{background: uiTheme.activeBg}}
                className="w-full min-h-[46px] py-3 rounded-xl text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer shadow-sm active:scale-[0.99] transition-transform"
              >
                <Check className="w-4 h-4 stroke-[2.5]" />
                <span>Finalizar y abrir cámara</span>
              </button>

              <button
                type="button"
                onClick={() => setStep('workspace')}
                className="w-full py-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 flex items-center justify-center gap-1 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Volver a Google y Equipo</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
