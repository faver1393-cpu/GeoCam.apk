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
        className="fixed inset-0 bg-slate-950/60 backdrop-blur-[3px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="relative z-10 w-[86vw] max-w-[344px] h-full bg-[#F5F7F9] flex flex-col overflow-y-auto shadow-2xl">
        {/* Refined Branded Profile Header */}
        <div
          className="p-4 text-white flex items-center justify-between gap-3 shrink-0"
          style={{background: uiTheme.activeBg}}
        >
          <div className="flex items-center gap-3 min-w-0">
            {user?.photoURL || localAvatarUrl ? (
              <img
                src={user?.photoURL || localAvatarUrl}
                alt={user?.displayName || localDisplayName}
                referrerPolicy="no-referrer"
                className="w-11 h-11 rounded-2xl object-cover border-2 border-white/40 shadow-sm shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-2xl bg-white/20 backdrop-blur-sm text-white font-extrabold flex items-center justify-center border border-white/30 shrink-0">
                {(user?.displayName || user?.email || localDisplayName || 'G')[0].toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-white truncate">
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
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-3.5 space-y-4 flex-1">
          {/* Quick Utility Grid — Plantillas moved cleanly into Menu */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-2.5 grid grid-cols-3 gap-1.5 shadow-2xs">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenTemplates();
              }}
              className="flex flex-col items-center justify-center gap-1.5 py-2.5 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <Layers className="w-5 h-5" style={{color: uiTheme.primary}} />
              <span className="text-[11px] font-semibold text-slate-700">Plantillas</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenTeamspace();
              }}
              className="flex flex-col items-center justify-center gap-1.5 py-2.5 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <LayoutDashboard className="w-5 h-5" style={{color: uiTheme.primary}} />
              <span className="text-[11px] font-semibold text-slate-700">Galería</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
              className="flex flex-col items-center justify-center gap-1.5 py-2.5 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <Settings className="w-5 h-5" style={{color: uiTheme.primary}} />
              <span className="text-[11px] font-semibold text-slate-700">Ajustes</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
              className="flex flex-col items-center justify-center gap-1.5 py-2.5 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer"
            >
              {isManagerMode ? (
                <Briefcase className="w-5 h-5" style={{color: uiTheme.primary}} />
              ) : (
                <Store className="w-5 h-5" style={{color: uiTheme.primary}} />
              )}
              <span className="text-[11px] font-semibold text-slate-700">
                {isManagerMode ? 'Gerente' : 'Líder'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setModalMode('help')}
              className="flex flex-col items-center justify-center gap-1.5 py-2.5 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <HelpCircle className="w-5 h-5" style={{color: uiTheme.primary}} />
              <span className="text-[11px] font-semibold text-slate-700">Ayuda</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onShareApp();
              }}
              style={{backgroundColor: uiTheme.softBg, borderColor: uiTheme.softBorder}}
              className="flex flex-col items-center justify-center gap-1.5 py-2.5 rounded-xl border transition-opacity hover:opacity-90 cursor-pointer"
            >
              <Share2 className="w-5 h-5" style={{color: uiTheme.primary}} />
              <span
                className="text-[11px] font-bold text-center leading-tight"
                style={{color: uiTheme.textOnLight}}
              >
                Compartir
              </span>
            </button>
          </div>

          {/* Módulos de Campo: Symmetric Tonal Icons Matching Chosen Color Identity */}
          <div>
            <p className="text-[11px] font-bold tracking-wide text-slate-500 px-1 mb-1.5">
              Módulos de Campo
            </p>
            <div className="bg-white rounded-2xl border border-slate-200/90 divide-y divide-slate-100 overflow-hidden shadow-2xs">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenScanner();
                }}
                className="w-full min-h-[58px] flex items-center gap-3 px-3.5 py-2.5 text-left hover:bg-slate-50 active:bg-slate-100 transition-colors cursor-pointer"
              >
                <div
                  className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: uiTheme.softBg,
                    borderColor: uiTheme.softBorder,
                    color: uiTheme.primary,
                  }}
                >
                  <ScanLine className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-slate-900 truncate">Escáner PDF</p>
                  <p className="text-[11px] text-slate-500 truncate">
                    Escaneo limpio sin marca, filtros, OCR y PDF
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenPhotoAlbum();
                }}
                className="w-full min-h-[58px] flex items-center gap-3 px-3.5 py-2.5 text-left hover:bg-slate-50 active:bg-slate-100 transition-colors cursor-pointer"
              >
                <div
                  className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: uiTheme.softBg,
                    borderColor: uiTheme.softBorder,
                    color: uiTheme.primary,
                  }}
                >
                  <Images className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-slate-900 truncate">Álbum de Fotos</p>
                  <p className="text-[11px] text-slate-500 truncate">
                    Popsy · Juan Valdez · Popsy + Kokoriko
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenChecklists();
                }}
                className="w-full min-h-[58px] flex items-center gap-3 px-3.5 py-2.5 text-left hover:bg-slate-50 active:bg-slate-100 transition-colors cursor-pointer"
              >
                <div
                  className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: uiTheme.softBg,
                    borderColor: uiTheme.softBorder,
                    color: uiTheme.primary,
                  }}
                >
                  <ClipboardCheck className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-slate-900 truncate">Checklists</p>
                  <p className="text-[11px] text-slate-500 truncate">
                    Inspecciones, antes/después y hallazgos
                  </p>
                </div>
                {unreadChecklistsCount > 0 && (
                  <span
                    className="px-1.5 py-0.5 rounded-full text-white text-[10px] font-extrabold leading-none shrink-0"
                    style={{backgroundColor: uiTheme.primary}}
                  >
                    {unreadChecklistsCount > 9 ? '9+' : unreadChecklistsCount}
                  </span>
                )}
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAttendance();
                }}
                className="w-full min-h-[58px] flex items-center gap-3 px-3.5 py-2.5 text-left hover:bg-slate-50 active:bg-slate-100 transition-colors cursor-pointer"
              >
                <div
                  className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: uiTheme.softBg,
                    borderColor: uiTheme.softBorder,
                    color: uiTheme.primary,
                  }}
                >
                  <Clock className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-slate-900 truncate">Checador / Asistencia</p>
                  <p className="text-[11px] text-slate-500 truncate">
                    Registro de entrada, descansos y salida GPS
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>

              {isManagerMode && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenReports();
                  }}
                  className="w-full min-h-[58px] flex items-center gap-3 px-3.5 py-2.5 text-left hover:bg-slate-50 active:bg-slate-100 transition-colors cursor-pointer"
                >
                  <div
                    className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: uiTheme.softBg,
                      borderColor: uiTheme.softBorder,
                      color: uiTheme.primary,
                    }}
                  >
                    <FileText className="w-4.5 h-4.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-slate-900 truncate">Informes y Descargas</p>
                    <p className="text-[11px] text-slate-500 truncate">
                      Exportar PDF, Excel, ZIP, KMZ y Collage
                    </p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              )}
            </div>
          </div>

          {/* Instant Visual Identity Color Switcher */}
          <div>
            <div className="flex items-center justify-between px-1 mb-1.5">
              <p className="text-[11px] font-bold tracking-wide text-slate-500">
                Identidad de Color
              </p>
              <span className="text-[11px] font-semibold" style={{color: uiTheme.textOnLight}}>
                {uiTheme.label}
              </span>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200/90 p-2.5 shadow-2xs">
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
                      className={`h-9 rounded-xl flex items-center justify-center transition-transform active:scale-90 cursor-pointer border ${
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

          {/* 3 Quick Toggles */}
          <div className="bg-white rounded-2xl border border-slate-200/90 divide-y divide-slate-100 shadow-2xs">
            <label className="flex items-center justify-between px-4 py-3 cursor-pointer">
              <span className="flex items-center gap-3 text-xs font-semibold text-slate-800">
                <Stamp className="w-4 h-4 text-slate-500" />
                Logotipo de GeoCam
              </span>
              <input
                type="checkbox"
                checked={settings.showGeoCamLogo}
                onChange={(e) => onUpdateSettings({showGeoCamLogo: e.target.checked})}
                style={{accentColor: uiTheme.primary}}
                className="w-4.5 h-4.5 rounded cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between px-4 py-3 cursor-pointer">
              <span className="flex items-center gap-3 text-xs font-semibold text-slate-800">
                <Download className="w-4 h-4 text-slate-500" />
                <span>Guardar original automáticamente</span>
              </span>
              <input
                type="checkbox"
                checked={settings.autoSaveOriginal}
                onChange={(e) => onUpdateSettings({autoSaveOriginal: e.target.checked})}
                style={{accentColor: uiTheme.primary}}
                className="w-4.5 h-4.5 rounded cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between px-4 py-3 cursor-pointer">
              <span className="flex items-center gap-3 text-xs font-semibold text-slate-800">
                <CloudOff className="w-4 h-4 text-slate-500" />
                <span>Guardar solo en Teamspace</span>
              </span>
              <input
                type="checkbox"
                checked={settings.saveOnlyToTeamspace}
                onChange={(e) => onUpdateSettings({saveOnlyToTeamspace: e.target.checked})}
                style={{accentColor: uiTheme.primary}}
                className="w-4.5 h-4.5 rounded cursor-pointer"
              />
            </label>
          </div>

          {/* Mi Espacio de Equipo */}
          <div>
            <h3 className="px-1 text-[11px] font-bold tracking-wide text-slate-500 mb-1.5">
              Mi Espacio de Equipo
            </h3>
            <div className="bg-white rounded-2xl border border-slate-200/90 divide-y divide-slate-100 overflow-hidden shadow-2xs">
              {teams.map((t) => {
                const isActive = activeTeam?.id === t.id;
                return (
                  <div
                    key={t.id}
                    style={isActive ? {backgroundColor: uiTheme.surfaceTint} : undefined}
                    className={`flex items-center justify-between px-4 py-3 transition-colors ${
                      isActive ? '' : 'hover:bg-slate-50'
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
                      <p className="text-sm font-semibold text-slate-900 truncate">{t.name}</p>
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
                            className="p-1.5 rounded-lg text-slate-600 hover:bg-black/5 cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                        )}
                        {isManagerMode && (
                          <button
                            type="button"
                            onClick={onShareTeamInvite}
                            title="Compartir enlace e invitación del equipo"
                            aria-label="Compartir enlace del equipo"
                            style={{color: uiTheme.primary}}
                            className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer"
                          >
                            <Share2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    ) : (
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                  </div>
                );
              })}

              {isLocalMode ? (
                <div className="p-3.5 space-y-2">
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
                      style={{background: uiTheme.activeBg}}
                      className="w-full py-2.5 rounded-xl text-white text-xs font-bold shadow-xs hover:opacity-95 cursor-pointer"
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
                      className="w-full flex items-center gap-3 px-4 py-3 text-sm font-semibold hover:bg-slate-50 transition-colors cursor-pointer"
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
                    className="w-full flex items-center gap-3 px-4 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <UserPlus className="w-4.5 h-4.5" style={{color: uiTheme.primary}} />
                    <span>Unirse al equipo</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Sign Out / Connect Google */}
        <div className="p-3.5 border-t border-slate-200 bg-white space-y-2">
          {isLocalMode && onSignInGoogle ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onSignInGoogle();
              }}
              style={{background: uiTheme.activeBg}}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-bold text-white shadow-xs hover:opacity-95 cursor-pointer"
            >
              <span>Iniciar sesión con Google</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignOut}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Cerrar sesión</span>
            </button>
          )}
        </div>
      </aside>

      {/* Sub-modal for Create Team / Edit Team / Join Team / Help */}
      {modalMode !== 'none' && (
        <div className="fixed inset-0 z-60 safe-area-shell flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl border border-slate-200">
            {modalMode === 'create' && (
              <>
                <h3 className="text-base font-bold text-slate-900">Crear Equipo Nuevo</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Organiza proyectos, plantillas y permisos para tu cuadrilla.
                </p>
                <div className="mt-4 space-y-3">
                  <input
                    type="text"
                    placeholder="Nombre del equipo (ej. Distrito Costa Sur)"
                    value={newTeamName}
                    onChange={(e) => setNewTeamName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:border-slate-700"
                  />
                  <input
                    type="text"
                    placeholder="Empresa (opcional)"
                    value={newTeamCompany}
                    onChange={(e) => setNewTeamCompany(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:border-slate-700"
                  />
                </div>
                {statusMsg && <p className="mt-2 text-xs text-red-600">{statusMsg}</p>}
                <div className="mt-5 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setModalMode('none')}
                    className="flex-1 py-2.5 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 cursor-pointer"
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
                    style={{background: uiTheme.activeBg}}
                    className="flex-1 py-2.5 rounded-xl text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {busy ? 'Creando...' : 'Crear'}
                  </button>
                </div>
              </>
            )}

            {modalMode === 'edit' && (
              <>
                <h3 className="text-base font-bold text-slate-900">Editar nombre del equipo</h3>
                <p className="text-xs text-slate-500 mt-1">
                  El nuevo nombre se actualizará para todos los integrantes y enlaces de invitación.
                </p>
                <div className="mt-4 space-y-3">
                  <input
                    type="text"
                    placeholder="Nombre del equipo"
                    value={newTeamName}
                    onChange={(e) => setNewTeamName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:border-slate-700"
                  />
                  <input
                    type="text"
                    placeholder="Empresa (opcional)"
                    value={newTeamCompany}
                    onChange={(e) => setNewTeamCompany(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:border-slate-700"
                  />
                </div>
                {statusMsg && <p className="mt-2 text-xs text-red-600">{statusMsg}</p>}
                <div className="mt-5 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setModalMode('none')}
                    className="flex-1 py-2.5 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 cursor-pointer"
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
                    style={{background: uiTheme.activeBg}}
                    className="flex-1 py-2.5 rounded-xl text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {busy ? 'Guardando...' : 'Guardar'}
                  </button>
                </div>
              </>
            )}

            {modalMode === 'join' && (
              <>
                <h3 className="text-base font-bold text-slate-900">Unirse al equipo</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Ingresa el código de invitación de 8 caracteres compartido por tu administrador.
                </p>
                <input
                  type="text"
                  placeholder="Ej. A7K9P2QX"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  className="mt-4 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono-tabular uppercase tracking-wider focus:outline-none focus:border-slate-700"
                />
                {statusMsg && <p className="mt-2 text-xs text-red-600">{statusMsg}</p>}
                <div className="mt-5 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setModalMode('none')}
                    className="flex-1 py-2.5 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 cursor-pointer"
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
                    style={{background: uiTheme.activeBg}}
                    className="flex-1 py-2.5 rounded-xl text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {busy ? 'Buscando...' : 'Unirse'}
                  </button>
                </div>
              </>
            )}

            {modalMode === 'help' && (
              <>
                <div className="flex items-center gap-2">
                  <Smartphone className="w-5 h-5" style={{color: uiTheme.primary}} />
                  <h3 className="text-base font-bold text-slate-900">Ayuda y Modo Sin Conexión</h3>
                </div>
                <p className="mt-2 text-xs text-slate-600 leading-relaxed">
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
                  style={{background: uiTheme.activeBg}}
                  className="mt-5 w-full py-2.5 rounded-xl text-white text-sm font-semibold cursor-pointer"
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
