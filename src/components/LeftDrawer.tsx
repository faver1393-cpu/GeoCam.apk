import React, {useState} from 'react';
import type {User} from 'firebase/auth';
import {
  ChevronRight,
  ClipboardCheck,
  CloudOff,
  Download,
  HelpCircle,
  Images,
  LayoutDashboard,
  LogOut,
  Palette,
  Pencil,
  PlusCircle,
  Ratio,
  Settings,
  Share2,
  Smartphone,
  Stamp,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  AspectRatioOption,
  CameraFilterOption,
  CameraSettings,
  Teamspace,
} from '../types/geocam';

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
  onOpenTeamspace: () => void;
  onOpenPhotoAlbum: () => void;
  onOpenChecklists: () => void;
  unreadChecklistsCount?: number;
  onSignOut: () => void;
}

const RATIOS: AspectRatioOption[] = ['3:4', '9:16', '1:1', 'full'];
const FILTERS: Array<{id: CameraFilterOption; label: string}> = [
  {id: 'none', label: 'Normal'},
  {id: 'vivid', label: 'Vívido'},
  {id: 'contrast', label: 'Contraste'},
  {id: 'document', label: 'Documento'},
];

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
  onOpenTeamspace,
  onOpenPhotoAlbum,
  onOpenChecklists,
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

  const cycleRatio = () => {
    const idx = RATIOS.indexOf(settings.aspectRatio);
    const next = RATIOS[(idx + 1) % RATIOS.length];
    onUpdateSettings({aspectRatio: next});
  };

  const cycleFilter = () => {
    const idx = FILTERS.findIndex((f) => f.id === settings.filter);
    const next = FILTERS[(idx + 1) % FILTERS.length];
    onUpdateSettings({filter: next.id});
  };

  const activeFilterLabel = FILTERS.find((f) => f.id === settings.filter)?.label || 'Normal';

  return (
    <div className="fixed inset-0 z-50 flex safe-area-shell">
      <div
        className="fixed inset-0 bg-slate-950/55 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="relative z-10 w-[84vw] max-w-[330px] h-full bg-[#F4F6F9] flex flex-col overflow-y-auto shadow-2xl">
        {/* Profile Header (Screenshot 3) */}
        <div className="p-4 bg-white border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {(user?.photoURL || localAvatarUrl) ? (
              <img
                src={user?.photoURL || localAvatarUrl}
                alt={user?.displayName || localDisplayName}
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-full object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div className="w-10 h-10 rounded-full bg-blue-700 text-white font-bold flex items-center justify-center shrink-0">
                {(user?.displayName || user?.email || localDisplayName || 'G')[0].toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900 truncate">
                {user?.displayName || localDisplayName}
              </p>
              <p className="text-xs text-slate-500 truncate">
                {user?.email || 'Modo Local · Guardado en dispositivo'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar menú"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-3.5 space-y-3.5 flex-1">
          {/* Quick 2x2 Utility Grid (Screenshot 3: Proporción, Filtros, Configuración, Ayuda) */}
          <div className="bg-white rounded-2xl border border-slate-200 p-3 grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={cycleRatio}
              className="flex flex-col items-center justify-center gap-1.5 py-2.5 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <Ratio className="w-5 h-5 text-slate-800" />
              <span className="text-xs font-medium text-slate-700">
                {settings.aspectRatio === 'full' ? 'Full' : settings.aspectRatio}
              </span>
            </button>

            <button
              type="button"
              onClick={cycleFilter}
              className="flex flex-col items-center justify-center gap-1.5 py-2.5 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <Palette className="w-5 h-5 text-slate-800" />
              <span className="text-xs font-medium text-slate-700">{activeFilterLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
              className="flex flex-col items-center justify-center gap-1.5 py-2.5 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <Settings className="w-5 h-5 text-slate-800" />
              <span className="text-xs font-medium text-slate-700">Configuración</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenTeamspace();
              }}
              className="flex flex-col items-center justify-center gap-1.5 py-2.5 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <LayoutDashboard className="w-5 h-5 text-blue-700" />
              <span className="text-xs font-medium text-blue-700">Teamspace</span>
            </button>

            <button
              type="button"
              onClick={() => setModalMode('help')}
              className="flex flex-col items-center justify-center gap-1.5 py-2.5 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <HelpCircle className="w-5 h-5 text-slate-800" />
              <span className="text-xs font-medium text-slate-700">Ayuda</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onShareApp();
              }}
              className="flex flex-col items-center justify-center gap-1.5 py-2.5 rounded-xl bg-emerald-50/75 hover:bg-emerald-100/80 transition-colors cursor-pointer"
            >
              <Share2 className="w-5 h-5 text-emerald-700" />
              <span className="text-xs font-semibold text-emerald-800 text-center leading-tight">
                Compartir App
              </span>
            </button>
          </div>

          {/* Módulos Operativos guardados en el menú: Álbum de Fotos + Checklists */}
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 px-1 mb-1.5">
              Módulos de Campo
            </p>
            <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenPhotoAlbum();
                }}
                className="w-full min-h-[60px] flex items-center gap-3 px-3.5 py-3 text-left hover:bg-slate-50 active:bg-slate-100 transition-colors cursor-pointer"
              >
                <div className="w-9 h-9 rounded-xl bg-[#C8105E] text-white flex items-center justify-center shrink-0">
                  <Images className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-slate-900 truncate">Álbum de Fotos</p>
                  <p className="text-[11px] text-slate-500 truncate">
                    Costa Sur · Popsy & Juan Valdez (.pptx)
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
                className="w-full min-h-[60px] flex items-center gap-3 px-3.5 py-3 text-left hover:bg-slate-50 active:bg-slate-100 transition-colors cursor-pointer"
              >
                <div className="w-9 h-9 rounded-xl bg-[#00897B] text-white flex items-center justify-center shrink-0">
                  <ClipboardCheck className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-slate-900 truncate">Checklists</p>
                  <p className="text-[11px] text-slate-500 truncate">
                    Inspecciones, antes/después y hallazgos
                  </p>
                </div>
                {unreadChecklistsCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#D61F26] text-white text-[10px] font-extrabold leading-none shrink-0">
                    {unreadChecklistsCount > 9 ? '9+' : unreadChecklistsCount}
                  </span>
                )}
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
            </div>
          </div>

          {/* 3 Quick Toggles (Screenshot 3) */}
          <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
            <label className="flex items-center justify-between px-4 py-3.5 cursor-pointer">
              <span className="flex items-center gap-3 text-sm font-medium text-slate-800">
                <Stamp className="w-4 h-4 text-slate-500" />
                Logotipo de GeoCam
              </span>
              <input
                type="checkbox"
                checked={settings.showGeoCamLogo}
                onChange={(e) => onUpdateSettings({showGeoCamLogo: e.target.checked})}
                className="w-5 h-5 accent-emerald-600 rounded cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between px-4 py-3.5 cursor-pointer">
              <span className="flex items-center gap-3 text-sm font-medium text-slate-800">
                <Download className="w-4 h-4 text-slate-500" />
                <span>Guardar original automáticamente</span>
              </span>
              <input
                type="checkbox"
                checked={settings.autoSaveOriginal}
                onChange={(e) => onUpdateSettings({autoSaveOriginal: e.target.checked})}
                className="w-5 h-5 accent-emerald-600 rounded cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between px-4 py-3.5 cursor-pointer">
              <span className="flex items-center gap-3 text-sm font-medium text-slate-800">
                <CloudOff className="w-4 h-4 text-slate-500" />
                <span>Guardar solo en Teamspace</span>
              </span>
              <input
                type="checkbox"
                checked={settings.saveOnlyToTeamspace}
                onChange={(e) => onUpdateSettings({saveOnlyToTeamspace: e.target.checked})}
                className="w-5 h-5 accent-emerald-600 rounded cursor-pointer"
              />
            </label>
          </div>

          {/* Mi Espacio de Equipo (Screenshot 3) */}
          <div>
            <h3 className="px-1 text-xs font-bold text-slate-500 mb-2">Mi Espacio de Equipo</h3>
            <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
              {teams.map((t) => {
                const isActive = activeTeam?.id === t.id;
                return (
                  <div
                    key={t.id}
                    className={`flex items-center justify-between px-4 py-3 transition-colors ${
                      isActive ? 'bg-blue-50/70' : 'hover:bg-slate-50'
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
                          className="p-1.5 rounded-lg text-slate-600 hover:bg-blue-100 hover:text-blue-800 cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={onShareTeamInvite}
                          title="Compartir enlace e invitación del equipo"
                          aria-label="Compartir enlace del equipo"
                          className="p-1.5 rounded-lg text-blue-700 hover:bg-blue-100 cursor-pointer"
                        >
                          <Share2 className="w-4 h-4" />
                        </button>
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
                    Estás trabajando en <strong>Modo Local</strong>. Inicia sesión con Google para
                    crear equipos en la nube, invitar colaboradores y sincronizar evidencias.
                  </p>
                  {onSignInGoogle && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onSignInGoogle();
                      }}
                      className="w-full py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold cursor-pointer"
                    >
                      Iniciar sesión con Google
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setStatusMsg('');
                      setModalMode('create');
                    }}
                    className="w-full flex items-center gap-3 px-4 py-3.5 text-sm font-semibold text-blue-700 hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <PlusCircle className="w-5 h-5" />
                    <span>Equipo Nuevo</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setStatusMsg('');
                      setModalMode('join');
                    }}
                    className="w-full flex items-center gap-3 px-4 py-3.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <UserPlus className="w-5 h-5 text-blue-700" />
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
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-sm font-semibold text-white cursor-pointer"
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

      {/* Sub-modal for Create Team / Join Team / Help */}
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
                    placeholder="Nombre del equipo (ej. Obras Norte)"
                    value={newTeamName}
                    onChange={(e) => setNewTeamName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-600"
                  />
                  <input
                    type="text"
                    placeholder="Empresa (opcional)"
                    value={newTeamCompany}
                    onChange={(e) => setNewTeamCompany(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-600"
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
                    className="flex-1 py-2.5 rounded-xl bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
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
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-600"
                  />
                  <input
                    type="text"
                    placeholder="Empresa (opcional)"
                    value={newTeamCompany}
                    onChange={(e) => setNewTeamCompany(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-600"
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
                    className="flex-1 py-2.5 rounded-xl bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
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
                  className="mt-4 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono-tabular uppercase tracking-wider focus:outline-none focus:border-blue-600"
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
                    className="flex-1 py-2.5 rounded-xl bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                  >
                    {busy ? 'Buscando...' : 'Unirse'}
                  </button>
                </div>
              </>
            )}

            {modalMode === 'help' && (
              <>
                <div className="flex items-center gap-2">
                  <Smartphone className="w-5 h-5 text-blue-700" />
                  <h3 className="text-base font-bold text-slate-900">Ayuda y Modo Sin Conexión</h3>
                </div>
                <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                  GeoCam guarda tus fotos verificadas con GPS, hora oficial y tarjeta de visita
                  directamente en tu celular. En la galería puedes deslizar hacia los lados para
                  cambiar de foto o mantener presionada una foto para seleccionar varias y
                  compartirlas.
                </p>
                <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                  Si pierdes señal en campo, tus capturas y códigos de verificación se guardan en
                  el dispositivo y se sincronizan automáticamente al reconectar.
                </p>
                <button
                  type="button"
                  onClick={() => setModalMode('none')}
                  className="mt-5 w-full py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold cursor-pointer"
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
