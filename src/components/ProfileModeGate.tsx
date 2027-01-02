import React from 'react';
import {ArrowRight, Briefcase, ShieldCheck, Store} from 'lucide-react';
import type {AppProfileMode} from '../types/geocam';
import {getAppIconOption, getUiTheme, type AppIconColor, type UiThemePreset} from '../lib/uiTheme';

interface ProfileModeGateProps {
  open: boolean;
  uiThemePreset?: UiThemePreset;
  appIconColor?: AppIconColor;
  onSelectMode: (mode: AppProfileMode) => void;
}

export const ProfileModeGate: React.FC<ProfileModeGateProps> = ({
  open,
  uiThemePreset,
  appIconColor,
  onSelectMode,
}) => {
  if (!open) return null;

  const uiTheme = getUiTheme(uiThemePreset);
  const iconOpt = getAppIconOption(appIconColor);

  return (
    <div className="fixed inset-0 z-[90] bg-[#F4F6F9] safe-area-shell flex flex-col overflow-y-auto">
      <div className="flex-1 flex items-center justify-center p-5 sm:p-8">
        <div className="w-full max-w-2xl space-y-6">
          {/* Header */}
          <div className="text-center space-y-3">
            <div className="inline-flex items-center justify-center">
              <img
                src={iconOpt.src192}
                alt="GeoCam"
                referrerPolicy="no-referrer"
                style={{backgroundColor: iconOpt.bgHex}}
                className="w-16 h-16 rounded-2xl shadow-lg border border-black/10 object-cover"
              />
            </div>
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                Bienvenido a GeoCam
              </h1>
              <p className="text-sm text-slate-600 mt-1.5 max-w-md mx-auto leading-relaxed">
                Elige tu perfil para adaptar la aplicación a tu rol de trabajo.
              </p>
            </div>
          </div>

          {/* 2 Symmetric Role Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Líder de Punto / Usuario */}
            <button
              type="button"
              onClick={() => onSelectMode('leader')}
              className="group text-left bg-white rounded-3xl border-2 border-slate-200 hover:border-slate-300 p-5 sm:p-6 shadow-sm hover:shadow-lg transition-all flex flex-col justify-between gap-5 cursor-pointer active:scale-[0.99]"
            >
              <div className="space-y-3.5">
                <div
                  className="w-12 h-12 rounded-2xl flex items-center justify-center border"
                  style={{
                    backgroundColor: uiTheme.softBg,
                    borderColor: uiTheme.softBorder,
                    color: uiTheme.primary,
                  }}
                >
                  <Store className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Punto de Venta
                  </p>
                  <h2 className="text-lg font-extrabold text-slate-900 mt-0.5">
                    Líder de Punto / Usuario
                  </h2>
                  <p className="text-xs text-slate-600 mt-2 leading-relaxed">
                    Interfaz limpia y directa sin opciones de gerencia: cámara GPS, tu álbum de
                    tienda, checklists asignados, escáner PDF y asistencia.
                  </p>
                </div>
              </div>

              <div
                style={{background: uiTheme.activeBg, boxShadow: `0 6px 18px ${uiTheme.glow}`}}
                className="w-full py-3 px-4 rounded-2xl text-white text-sm font-bold flex items-center justify-between group-hover:opacity-95 transition-opacity"
              >
                <span>Entrar como Líder</span>
                <ArrowRight className="w-4 h-4" />
              </div>
            </button>

            {/* Gerente / Administrador */}
            <button
              type="button"
              onClick={() => onSelectMode('manager')}
              className="group text-left bg-white rounded-3xl border-2 border-slate-200 hover:border-slate-300 p-5 sm:p-6 shadow-sm hover:shadow-lg transition-all flex flex-col justify-between gap-5 cursor-pointer active:scale-[0.99]"
            >
              <div className="space-y-3.5">
                <div
                  className="w-12 h-12 rounded-2xl flex items-center justify-center border"
                  style={{
                    backgroundColor: uiTheme.softBg,
                    borderColor: uiTheme.softBorder,
                    color: uiTheme.primary,
                  }}
                >
                  <Briefcase className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Gestión de Distrito
                  </p>
                  <h2 className="text-lg font-extrabold text-slate-900 mt-0.5">
                    Gerente / Administrador
                  </h2>
                  <p className="text-xs text-slate-600 mt-2 leading-relaxed">
                    Control completo: administrar tiendas, revisar y aprobar fotos del álbum,
                    generar plantillas Excel, crear checklists e informes del equipo.
                  </p>
                </div>
              </div>

              <div className="w-full py-3 px-4 rounded-2xl bg-slate-900 group-hover:bg-slate-800 text-white text-sm font-bold flex items-center justify-between transition-colors">
                <span>Entrar como Gerente</span>
                <ArrowRight className="w-4 h-4" />
              </div>
            </button>
          </div>

          <div className="flex items-center justify-center gap-2 text-xs text-slate-500">
            <ShieldCheck className="w-4 h-4 shrink-0" style={{color: uiTheme.primary}} />
            <span>Puedes cambiar tu perfil cuando lo necesites desde Ajustes.</span>
          </div>
        </div>
      </div>
    </div>
  );
};
