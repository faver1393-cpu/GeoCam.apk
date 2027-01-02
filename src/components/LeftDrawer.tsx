import React, {useState} from 'react';
import type {User} from 'firebase/auth';
import {
  Briefcase,
  Check,
  ChevronRight,
  ClipboardCheck,
  Clock,
  CloudOff,
  Download,
  FileText,
  HelpCircle,
  Images,
  Layers,
  LayoutDashboard,
  LogOut,
  Pencil,
  PlusCircle,
  ScanLine,
  Settings,
  Share2,
  Smartphone,
  Stamp,
  Store,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  AppProfileMode,
  CameraSettings,
  Teamspace,
} from '../types/geocam';
import {
  getUiTheme,
  UI_THEME_LIST,
  type UiThemePreset,
} from '../lib/uiTheme';
import {IosSwitch} from './IosSelect';

interface LeftDrawerProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  localDisplayName?: string;
  localAvatarUrl?: string;
  isLocalMode?: boolean;
  onSignInGoogle?: () => void;
  settings: CameraSettings;
  onUpdateSettings: (patch: Partial<CameraSettings>) => void;
  activeTeam: Teamspace | null;
  teams: Teamspace[];
  onSwitchTeam: (teamId: string) => void;
  onCreateTeam: (name: string, company: string) => Promise<void>;
  onRenameTeam: (name: string, company: string) => Promise<void>;
  onShareTeamInvite: () => void;
  onShareApp: () => void;
  onJoinTeam: (code: string) => Promise<boolean>;
  onOpenSettings: () => void;
  onOpenTemplates: () => void;
  onOpenTeamspace: () => void;
  onOpenTeamHub: () => void;
  onOpenScanner: () => void;
  onOpenPhotoAlbum: () => void;
  onOpenChecklists: () => void;
  onOpenAttendance: () => void;
  onOpenReports: () => void;
  profileMode?: AppProfileMode;
  unreadChecklistsCount?: number;
  onSignOut: () => void;
}

export const LeftDrawer: React.FC<LeftDrawerProps> = ({
  open,
  onClose,
  user,
  localDisplayName = 'Modo Local',
  localAvatarUrl = '',
  isLocalMode = false,
  onSignInGoogle,
  settings,
  onUpdateSettings,
  activeTeam,
  teams,
  onSwitchTeam,
  onCreateTeam,
  onRenameTeam,
  onShareTeamInvite,
  onShareApp,
  onJoinTeam,
  onOpenSettings,
  onOpenTemplates,
  onOpenTeamspace,
  onOpenTeamHub,
  onOpenScanner,
  onOpenPhotoAlbum,
  onOpenChecklists,
  onOpenAttendance,
  onOpenReports,
  profileMode = 'manager',
  unreadChecklistsCount = 0,
  onSignOut,
}) => {
  const [modalMode, setModalMode] = useState<'none' | 'create' | 'edit' | 'join' | 'help'>('none');
  const [newTeamName, setNewTeamName] = useState('');
  const [newTeamCompany, setNewTeamCompany] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const uiTheme = getUiTheme(settings.uiTheme);
  const isManagerMode = profileMode === 'manager';

  return (
    <div className="fixed inset-0 z-50 flex safe-area-shell">
      <div
        className="fixed inset-0 ios-modal-backdrop"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="relative z-10 w-[86vw] max-w-[348px] h-full ios-drawer-surface rounded-r-[28px] flex flex-col overflow-hidden border-r border-black/[0.08]">
        {/* Apple iOS Profile Header */}
        <div
          className="px-4 py-4 text-white flex items-center justify-between gap-3 shrink-0"
          style={{background: uiTheme.activeBg}}
        >
          <div className="flex items-center gap-3 min-w-0">
            {user?.photoURL || localAvatarUrl ? (
              <img
                src={user?.photoURL || localAvatarUrl}
                alt={user?.displayName || localDisplayName}
                referrerPolicy="no-referrer"
                className="w-11 h-11 rounded-full object-cover border-2 border-white/50 shadow-sm shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-full bg-white/22 backdrop-blur-md text-white font-bold flex items-center justify-center border border-white/35 shrink-0">
                {(user?.displayName || user?.email || localDisplayName || 'G')[0].toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-[15px] font-bold text-white tracking-tight truncate">
                {user?.displayName || localDisplayName}
              </p>
              <p className="text-[11px] text-white/85 truncate">
                {user?.email || 'Modo Local · Guardado en dispositivo'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar menú"
            className="w-8 h-8 flex items-center justify-center rounded-full bg-white/22 hover:bg-white/32 backdrop-blur-md text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3.5 space-y-4 flex-1 overflow-y-auto">
          {/* Apple iOS Control Center Quick Utility Grid */}
          <div className="ios-grouped-card p-2 grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenTemplates();
              }}
              className="flex flex-col items-center justify-center gap-1.5 py-2.5 rounded-[14px] hover:bg-black/[0.04] active:bg-black/[0.07] cursor-pointer"
            >
              <span
                className="w-9 h-9 rounded-[11px] flex items-center justify-center"
                style={{backgroundColor: uiTheme.softBg, color: uiTheme.primary}}
              >
                <Layers className="w-4.5 h-4.5" />
              </span>
              <span className="text-[11px] font-semibold text-slate-800">Plantillas</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenTeamspace();
              }}
              className="flex flex-col items-center justify-center gap-1.5 py-2.5 rounded-[14px] hover:bg-black/[0.04] active:bg-black/[0.07] cursor-pointer"
            >
              <span
                className="w-9 h-9 rounded-[11px] flex items-center justify-center"
                style={{backgroundColor: uiTheme.softBg, color: uiTheme.primary}}
              >
                <LayoutDashboard className="w-4.5 h-4.5" />
              </span>
              <span className="text-[11px] font-semibold text-slate-800">Galería</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
              className="flex flex-col items-center justify-center gap-1.5 py-2.5 rounded-[14px] hover:bg-black/[0.04] active:bg-black/[0.07] cursor-pointer"
            >
              <span
                className="w-9 h-9 rounded-[11px] flex items-center justify-center"
                style={{backgroundColor: uiTheme.softBg, color: uiTheme.primary}}
              >
                <Settings className="w-4.5 h-4.5" />
              </span>
              <span className="text-[11px] font-semibold text-slate-800">Ajustes</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
              className="flex flex-col items-center justify-center gap-1.5 py-2.5 rounded-[14px] hover:bg-black/[0.04] active:bg-black/[0.07] cursor-pointer"
            >
              <span
                className="w-9 h-9 rounded-[11px] flex items-center justify-center"
                style={{backgroundColor: uiTheme.softBg, color: uiTheme.primary}}
              >
                {isManagerMode ? (
                  <Briefcase className="w-4.5 h-4.5" />
                ) : (
                  <Store className="w-4.5 h-4.5" />
                )}
              </span>
              <span className="text-[11px] font-semibold text-slate-800">
                {isManagerMode ? 'Gerente' : 'Líder'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setModalMode('help')}
              className="flex flex-col items-center justify-center gap-1.5 py-2.5 rounded-[14px] hover:bg-black/[0.04] active:bg-black/[0.07] cursor-pointer"
            >
              <span
                className="w-9 h-9 rounded-[11px] flex items-center justify-center"
                style={{backgroundColor: uiTheme.softBg, color: uiTheme.primary}}
              >
                <HelpCircle className="w-4.5 h-4.5" />
              </span>
              <span className="text-[11px] font-semibold text-slate-800">Ayuda</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onShareApp();
              }}
              style={{backgroundColor: uiTheme.softBg}}
              className="flex flex-col items-center justify-center gap-1.5 py-2.5 rounded-[14px] hover:brightness-95 cursor-pointer"
            >
              <span
                className="w-9 h-9 rounded-[11px] flex items-center justify-center text-white shadow-xs"
                style={{background: uiTheme.activeBg}}
              >
                <Share2 className="w-4.5 h-4.5" />
              </span>
              <span
                className="text-[11px] font-bold text-center leading-tight"
                style={{color: uiTheme.textOnLight}}
              >
                Compartir
              </span>
            </button>
          </div>

          {/* Módulos de Campo: Apple iOS Inset Grouped List */}
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 px-3.5 mb-1.5">
              Módulos de Campo
            </p>
            <div className="ios-grouped-card divide-y divide-black/[0.06] overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenScanner();
                }}
                className="w-full min-h-[56px] flex items-center gap-3 px-3.5 py-2.5 text-left hover:bg-black/[0.025] active:bg-black/[0.05] cursor-pointer"
              >
                <div
                  className="w-8 h-8 rounded-[9px] flex items-center justify-center shrink-0 text-white shadow-xs"
                  style={{background: uiTheme.activeBg}}
                >
                  <ScanLine className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-semibold text-slate-900 truncate">Escáner PDF</p>
                  <p className="text-[11px] text-slate-500 truncate">
                    Escaneo limpio sin marca, filtros, OCR y PDF
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 text-black/25 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenPhotoAlbum();
                }}
                className="w-full min-h-[56px] flex items-center gap-3 px-3.5 py-2.5 text-left hover:bg-black/[0.025] active:bg-black/[0.05] cursor-pointer"
              >
                <div
                  className="w-8 h-8 rounded-[9px] flex items-center justify-center shrink-0 text-white shadow-xs"
                  style={{background: uiTheme.activeBg}}
                >
                  <Images className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-semibold text-slate-900 truncate">Álbum de Fotos</p>
                  <p className="text-[11px] text-slate-500 truncate">
                    Popsy · Juan Valdez · Popsy + Cookie Jaar
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 text-black/25 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenTeamHub();
                }}
                className="w-full min-h-[56px] flex items-center gap-3 px-3.5 py-2.5 text-left hover:bg-black/[0.025] active:bg-black/[0.05] cursor-pointer"
              >
                <div
                  className="w-8 h-8 rounded-[9px] flex items-center justify-center shrink-0 text-white shadow-xs"
                  style={{background: uiTheme.activeBg}}
                >
                  <Users className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-semibold text-slate-900 truncate">Equipo</p>
                  <p className="text-[11px] text-slate-500 truncate">
                    Líder, integrantes, tareas por punto y chat
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 text-black/25 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenChecklists();
                }}
                className="w-full min-h-[56px] flex items-center gap-3 px-3.5 py-2.5 text-left hover:bg-black/[0.025] active:bg-black/[0.05] cursor-pointer"
              >
                <div
                  className="w-8 h-8 rounded-[9px] flex items-center justify-center shrink-0 text-white shadow-xs"
                  style={{background: uiTheme.activeBg}}
                >
                  <ClipboardCheck className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-semibold text-slate-900 truncate">Checklists</p>
                  <p className="text-[11px] text-slate-500 truncate">
                    Inspecciones, antes/después y hallazgos
                  </p>
                </div>
                {unreadChecklistsCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#FF3B30] text-white text-[10px] font-bold leading-none shrink-0">
                    {unreadChecklistsCount > 9 ? '9+' : unreadChecklistsCount}
                  </span>
                )}
                <ChevronRight className="w-4 h-4 text-black/25 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAttendance();
                }}
                className="w-full min-h-[56px] flex items-center gap-3 px-3.5 py-2.5 text-left hover:bg-black/[0.025] active:bg-black/[0.05] cursor-pointer"
              >
                <div
                  className="w-8 h-8 rounded-[9px] flex items-center justify-center shrink-0 text-white shadow-xs"
                  style={{background: uiTheme.activeBg}}
                >
                  <Clock className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-semibold text-slate-900 truncate">Checador / Asistencia</p>
                  <p className="text-[11px] text-slate-500 truncate">
                    Registro de entrada, descansos y salida GPS
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 text-black/25 shrink-0" />
              </button>

              {isManagerMode && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenReports();
                  }}
                  className="w-full min-h-[56px] flex items-center gap-3 px-3.5 py-2.5 text-left hover:bg-black/[0.025] active:bg-black/[0.05] cursor-pointer"
                >
                  <div
                    className="w-8 h-8 rounded-[9px] flex items-center justify-center shrink-0 text-white shadow-xs"
                    style={{background: uiTheme.activeBg}}
                  >
                    <FileText className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-semibold text-slate-900 truncate">Informes y Descargas</p>
                    <p className="text-[11px] text-slate-500 truncate">
                      Exportar PDF, Excel, ZIP, KMZ y Collage
                    </p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-black/25 shrink-0" />
                </button>
              )}
            </div>
          </div>

          {/* Instant Visual Identity Color Switcher */}
          <div>
            <div className="flex items-center justify-between px-3.5 mb-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Identidad de Color
              </p>
              <span className="text-[11px] font-semibold" style={{color: uiTheme.textOnLight}}>
                {uiTheme.label}
              </span>
            </div>
            <div className="ios-grouped-card p-3">
              <div className="grid grid-cols-6 gap-2">
                {UI_THEME_LIST.map((t) => {
                  const isSelected = (settings.uiTheme || 'cookie_mint') === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      title={t.label}
                      aria-label={`Cambiar tema a ${t.label}`}
                      onClick={() => onUpdateSettings({uiTheme: t.id as UiThemePreset})}
                      style={t.swatchStyle}
                      className={`h-9 rounded-full flex items-center justify-center cursor-pointer border ${
                        isSelected
                          ? 'ring-2 ring-slate-900 ring-offset-2 border-white/60 scale-105'
                          : 'border-black/10 opacity-85 hover:opacity-100'
                      }`}
                    >
                      {isSelected && <Check className="w-4 h-4 text-white drop-shadow" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 3 Quick Toggles — Apple iOS Native Switches */}
          <div className="ios-grouped-card divide-y divide-black/[0.06] overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <span className="flex items-center gap-3 text-[13px] font-medium text-slate-900">
                <span
                  className="w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0"
                  style={{backgroundColor: uiTheme.softBg, color: uiTheme.primary}}
                >
                  <Stamp className="w-3.5 h-3.5" />
                </span>
                Logotipo de GeoCam
              </span>
              <IosSwitch
                checked={settings.showGeoCamLogo}
                onChange={(checked) => onUpdateSettings({showGeoCamLogo: checked})}
                ariaLabel="Logotipo de GeoCam"
              />
            </div>

            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <span className="flex items-center gap-3 text-[13px] font-medium text-slate-900">
                <span
                  className="w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0"
                  style={{backgroundColor: uiTheme.softBg, color: uiTheme.primary}}
                >
                  <Download className="w-3.5 h-3.5" />
                </span>
                <span>Guardar original automáticamente</span>
              </span>
              <IosSwitch
                checked={settings.autoSaveOriginal}
                onChange={(checked) => onUpdateSettings({autoSaveOriginal: checked})}
                ariaLabel="Guardar original automáticamente"
              />
            </div>

            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <span className="flex items-center gap-3 text-[13px] font-medium text-slate-900">
                <span
                  className="w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0"
                  style={{backgroundColor: uiTheme.softBg, color: uiTheme.primary}}
                >
                  <CloudOff className="w-3.5 h-3.5" />
                </span>
                <span>Guardar solo en Teamspace</span>
              </span>
              <IosSwitch
                checked={settings.saveOnlyToTeamspace}
                onChange={(checked) => onUpdateSettings({saveOnlyToTeamspace: checked})}
                ariaLabel="Guardar solo en Teamspace"
              />
            </div>
          </div>

          {/* Mi Espacio de Equipo */}
          <div>
            <h3 className="px-3.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
              Mi Espacio de Equipo
            </h3>
            <div className="ios-grouped-card divide-y divide-black/[0.06] overflow-hidden">
              {teams.map((t) => {
                const isActive = activeTeam?.id === t.id;
                return (
                  <div
                    key={t.id}
                    style={isActive ? {backgroundColor: uiTheme.surfaceTint} : undefined}
                    className={`flex items-center justify-between px-4 py-3 transition-colors ${
                      isActive ? '' : 'hover:bg-black/[0.025]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSwitchTeam(t.id);
                        onClose();
                      }}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <p className="text-[14px] font-semibold text-slate-900 truncate">{t.name}</p>
                      <p className="text-[11px] font-mono-tabular text-slate-500">
                        Código: {t.inviteCode}
                      </p>
                    </button>
                    {isActive ? (
                      <div className="flex items-center gap-1 shrink-0 ml-2">
                        {isManagerMode && (
                          <button
                            type="button"
                            onClick={() => {
                              setNewTeamName(t.name);
                              setNewTeamCompany(t.companyName || '');
                              setStatusMsg('');
                              setModalMode('edit');
                            }}
                            title="Editar nombre del equipo"
                            aria-label="Editar nombre del equipo"
                            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-600 hover:bg-black/[0.06] cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {isManagerMode && (
                          <button
                            type="button"
                            onClick={onShareTeamInvite}
                            title="Compartir enlace e invitación del equipo"
                            aria-label="Compartir enlace del equipo"
                            style={{color: uiTheme.primary}}
                            className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/[0.06] cursor-pointer"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ) : (
                      <ChevronRight className="w-4 h-4 text-black/25 shrink-0" />
                    )}
                  </div>
                );
              })}

              {isLocalMode ? (
                <div className="p-3.5 space-y-2.5">
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Trabajando en <strong>Modo Local</strong>. Inicia sesión con Google para
                    respaldar en Drive y colaborar con tu equipo.
                  </p>
                  {onSignInGoogle && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onSignInGoogle();
                      }}
                      className="w-full py-2.5 rounded-full gc-btn-primary text-xs font-semibold cursor-pointer"
                    >
                      Iniciar sesión con Google
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {isManagerMode && (
                    <button
                      type="button"
                      onClick={() => {
                        setStatusMsg('');
                        setModalMode('create');
                      }}
                      style={{color: uiTheme.textOnLight}}
                      className="w-full flex items-center gap-3 px-4 py-3 text-[14px] font-semibold hover:bg-black/[0.025] cursor-pointer"
                    >
                      <PlusCircle className="w-4.5 h-4.5" />
                      <span>Equipo Nuevo</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setStatusMsg('');
                      setModalMode('join');
                    }}
                    className="w-full flex items-center gap-3 px-4 py-3 text-[14px] font-semibold text-slate-800 hover:bg-black/[0.025] cursor-pointer"
                  >
                    <UserPlus className="w-4.5 h-4.5" style={{color: uiTheme.primary}} />
                    <span>Unirse al equipo</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Sign Out / Connect Google — Apple iOS Frosted Footer */}
        <div className="p-3.5 border-t border-black/[0.08] bg-white/80 backdrop-blur-xl space-y-2 shrink-0">
          {isLocalMode && onSignInGoogle ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onSignInGoogle();
              }}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-full gc-btn-primary text-sm font-semibold cursor-pointer"
            >
              <span>Iniciar sesión con Google</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignOut}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-[14px] bg-[#FF3B30]/[0.09] hover:bg-[#FF3B30]/[0.15] text-sm font-semibold text-[#FF3B30] cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Cerrar sesión</span>
            </button>
          )}
        </div>
      </aside>

      {/* Sub-modal for Create Team / Edit Team / Join Team / Help — Apple iOS Sheet Dialog */}
      {modalMode !== 'none' && (
        <div className="fixed inset-0 z-60 safe-area-shell flex items-center justify-center ios-modal-backdrop p-4">
          <div className="w-full max-w-sm ios-modal-card p-6">
            {modalMode === 'create' && (
              <>
                <h3 className="text-[17px] font-bold text-slate-900 tracking-tight">Crear Equipo Nuevo</h3>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Organiza proyectos, plantillas y permisos para tu cuadrilla.
                </p>
                <div className="mt-4 space-y-2.5">
                  <input
                    type="text"
                    placeholder="Nombre del equipo (ej. Distrito Costa Sur)"
                    value={newTeamName}
                    onChange={(e) => setNewTeamName(e.target.value)}
                    className="w-full ios-input px-3.5 py-2.5 text-sm"
                  />
                  <input
                    type="text"
                    placeholder="Empresa (opcional)"
                    value={newTeamCompany}
                    onChange={(e) => setNewTeamCompany(e.target.value)}
                    className="w-full ios-input px-3.5 py-2.5 text-sm"
                  />
                </div>
                {statusMsg && <p className="mt-2 text-xs text-[#FF3B30]">{statusMsg}</p>}
                <div className="mt-5 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setModalMode('none')}
                    className="flex-1 py-2.5 rounded-full ios-bar-btn-light text-sm font-semibold text-slate-700 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={busy || !newTeamName.trim()}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await onCreateTeam(newTeamName, newTeamCompany);
                        setNewTeamName('');
                        setNewTeamCompany('');
                        setModalMode('none');
                        onClose();
                      } catch {
                        setStatusMsg('No se pudo crear el equipo.');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="flex-1 py-2.5 rounded-full gc-btn-primary text-sm font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {busy ? 'Creando...' : 'Crear'}
                  </button>
                </div>
              </>
            )}

            {modalMode === 'edit' && (
              <>
                <h3 className="text-[17px] font-bold text-slate-900 tracking-tight">Editar nombre del equipo</h3>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  El nuevo nombre se actualizará para todos los integrantes y enlaces de invitación.
                </p>
                <div className="mt-4 space-y-2.5">
                  <input
                    type="text"
                    placeholder="Nombre del equipo"
                    value={newTeamName}
                    onChange={(e) => setNewTeamName(e.target.value)}
                    className="w-full ios-input px-3.5 py-2.5 text-sm"
                  />
                  <input
                    type="text"
                    placeholder="Empresa (opcional)"
                    value={newTeamCompany}
                    onChange={(e) => setNewTeamCompany(e.target.value)}
                    className="w-full ios-input px-3.5 py-2.5 text-sm"
                  />
                </div>
                {statusMsg && <p className="mt-2 text-xs text-[#FF3B30]">{statusMsg}</p>}
                <div className="mt-5 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setModalMode('none')}
                    className="flex-1 py-2.5 rounded-full ios-bar-btn-light text-sm font-semibold text-slate-700 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={busy || !newTeamName.trim()}
                    onClick={async () => {
                      setBusy(true);
                      setStatusMsg('');
                      try {
                        await onRenameTeam(newTeamName.trim(), newTeamCompany.trim());
                        setModalMode('none');
                      } catch {
                        setStatusMsg('Solo el propietario o admin puede renombrar el equipo.');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="flex-1 py-2.5 rounded-full gc-btn-primary text-sm font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {busy ? 'Guardando...' : 'Guardar'}
                  </button>
                </div>
              </>
            )}

            {modalMode === 'join' && (
              <>
                <h3 className="text-[17px] font-bold text-slate-900 tracking-tight">Unirse al equipo</h3>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Ingresa el código de invitación de 8 caracteres compartido por tu administrador.
                </p>
                <input
                  type="text"
                  placeholder="Ej. A7K9P2QX"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  className="mt-4 w-full ios-input px-3.5 py-2.5 text-sm font-mono-tabular uppercase tracking-wider"
                />
                {statusMsg && <p className="mt-2 text-xs text-[#FF3B30]">{statusMsg}</p>}
                <div className="mt-5 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setModalMode('none')}
                    className="flex-1 py-2.5 rounded-full ios-bar-btn-light text-sm font-semibold text-slate-700 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={busy || joinCode.trim().length < 6}
                    onClick={async () => {
                      setBusy(true);
                      setStatusMsg('');
                      try {
                        const ok = await onJoinTeam(joinCode);
                        if (ok) {
                          setJoinCode('');
                          setModalMode('none');
                          onClose();
                        } else {
                          setStatusMsg('Código no encontrado. Verifica con tu administrador.');
                        }
                      } catch {
                        setStatusMsg('Error al intentar unirse al equipo.');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="flex-1 py-2.5 rounded-full gc-btn-primary text-sm font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {busy ? 'Buscando...' : 'Unirse'}
                  </button>
                </div>
              </>
            )}

            {modalMode === 'help' && (
              <>
                <div className="flex items-center gap-2.5">
                  <span
                    className="w-8 h-8 rounded-[9px] flex items-center justify-center text-white shrink-0"
                    style={{background: uiTheme.activeBg}}
                  >
                    <Smartphone className="w-4 h-4" />
                  </span>
                  <h3 className="text-[17px] font-bold text-slate-900 tracking-tight">Ayuda y Modo Sin Conexión</h3>
                </div>
                <p className="mt-3 text-xs text-slate-600 leading-relaxed">
                  GeoCam reúne cámara con geolocalización verificada, escáner profesional de
                  documentos PDF sin marca de agua, álbum fotográfico de tiendas, checklists y
                  checador de asistencia.
                </p>
                <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                  Si trabajas sin conexión o sin cuenta Google, todo se guarda localmente en tu
                  dispositivo y puedes subir tus documentos PDF y fotos a Google Drive cuando lo
                  desees.
                </p>
                <button
                  type="button"
                  onClick={() => setModalMode('none')}
                  className="mt-5 w-full py-2.5 rounded-full gc-btn-primary text-sm font-semibold cursor-pointer"
                >
                  Cerrar
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
