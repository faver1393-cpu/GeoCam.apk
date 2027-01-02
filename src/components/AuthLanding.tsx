import React from 'react';
import {Camera, CheckSquare, Clock, Cloud, MapPin, ShieldCheck} from 'lucide-react';
import {PWAInstallButton} from './PWAInstallButton';

interface AuthLandingProps {
  onSignIn: () => void;
  onContinueLocal: () => void;
  isSigningIn: boolean;
  notice: string | null;
  pendingJoinCode?: string;
}

export const AuthLanding: React.FC<AuthLandingProps> = ({
  onSignIn,
  onContinueLocal,
  isSigningIn,
  notice,
  pendingJoinCode,
}) => {
  return (
    <div className="min-h-screen bg-[#F4F6F9] flex flex-col">
      {/* Clean 3-zone Top Bar */}
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <div className="flex items-center gap-2.5 shrink-0">
            <img
              src="/pwa-192x192.png?v=3"
              alt="Logo GeoCam"
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-xl object-cover shadow-xs border border-slate-200 bg-[#C2185B]"
            />
            <span className="text-xl font-extrabold tracking-tight text-slate-900 font-display whitespace-nowrap">
              GeoCam
            </span>
          </div>
          <div className="hidden md:flex items-center gap-6 text-sm text-slate-500">
            <span>Cámara Verificable</span>
            <span aria-hidden="true">·</span>
            <span>Teamspace en la Nube</span>
            <span aria-hidden="true">·</span>
            <span>APK Android Studio</span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <PWAInstallButton compact />
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          {/* Left: Product overview */}
          <div className="lg:col-span-7 flex flex-col justify-center">
            <p className="text-xs font-semibold gc-text-accent tracking-wide">
              Sin publicidad · Modo sin conexión · Exportación profesional
            </p>
            <h1 className="mt-3 text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight leading-tight">
              Evidencia fotográfica y de video verificable en campo
            </h1>
            <p className="mt-4 text-base text-slate-600 leading-relaxed max-w-xl">
              Captura pruebas con fecha y hora de red reales, GPS, dirección, mini-mapa, brújula,
              altitud, clima y código antifraude de 14 caracteres. Centraliza proyectos en tu
              Teamspace y respalda informes directo en Google Drive.
            </p>

            <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-5 border-t border-slate-200 pt-6">
              <div className="flex items-start gap-3">
                <span className="w-9 h-9 rounded-xl gc-icon-tile flex items-center justify-center shrink-0">
                  <Camera className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Foto, Video y Plantillas</h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    6 estilos de sello, Tarjeta de Visita, marcado de fotos y captura offline.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <span className="w-9 h-9 rounded-xl gc-icon-tile flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Antifraude + IA</h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Código de 14 caracteres, huella SHA-256, hora de red y análisis forense.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <span className="w-9 h-9 rounded-xl gc-icon-tile flex items-center justify-center shrink-0">
                  <MapPin className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Mapa de Fotos y KML</h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Google Maps interactivo, superposición KML y exportación KMZ para Google Earth.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <span className="w-9 h-9 rounded-xl gc-icon-tile flex items-center justify-center shrink-0">
                  <Clock className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Checador y Checklists</h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Asistencia con foto, horas trabajadas e inspecciones paso a paso.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Official Google Sign-In Card */}
          <div className="lg:col-span-5 flex items-center">
            <div className="w-full rounded-2xl bg-white border border-slate-200 p-7 sm:p-8 shadow-xs">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl gc-icon-tile-solid flex items-center justify-center shrink-0">
                  <Cloud className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Conecta tu cuenta</h2>
                  <p className="text-xs text-slate-500">Acceso seguro con Google y Drive</p>
                </div>
              </div>

              <p className="mt-5 text-sm text-slate-600 leading-relaxed">
                Al iniciar sesión desbloqueas tu <strong>Teamspace en la nube</strong> con control
                de roles, registro antifraude compartido y respaldo opcional en carpetas de{' '}
                <strong>Google Drive</strong> (solo archivos creados por GeoCam).
              </p>

              <div className="mt-6 space-y-2.5 text-xs text-slate-600 border-t border-slate-100 pt-4">
                <div className="flex items-center gap-2">
                  <CheckSquare className="w-4 h-4 gc-icon-accent shrink-0" />
                  <span>Fotos ilimitadas en cámara sin marca forzada ni anuncios</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckSquare className="w-4 h-4 gc-icon-accent shrink-0" />
                  <span>Exportación PDF, Excel, Collage, ZIP, KMZ y Google Drive</span>
                </div>
              </div>

              {pendingJoinCode && (
                <div className="mt-4 rounded-xl gc-surface-soft px-3.5 py-3 text-xs text-slate-900">
                  <p className="font-bold">Invitación de equipo detectada</p>
                  <p className="mt-0.5 text-slate-700">
                    Código <span className="font-mono-tabular font-extrabold gc-text-accent">{pendingJoinCode}</span>.
                    Inicia sesión con <strong>tu propia cuenta de Google</strong> para unirte
                    automáticamente al equipo.
                  </p>
                </div>
              )}

              {notice && (
                <div className="mt-4 rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">
                  {notice}
                </div>
              )}

              <div className="mt-6 space-y-2.5">
                <button
                  type="button"
                  onClick={onSignIn}
                  disabled={isSigningIn}
                  className="gsi-material-button w-full"
                >
                  <div className="gsi-material-button-content-wrapper">
                    <div className="gsi-material-button-icon">
                      <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" className="block w-full h-full">
                        <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                        <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                        <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                        <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                      </svg>
                    </div>
                    <span className="gsi-material-button-contents">
                      {isSigningIn ? 'Conectando...' : 'Iniciar sesión con Google'}
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={onContinueLocal}
                  className="w-full py-2.5 px-4 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-bold transition-colors cursor-pointer"
                >
                  Usar en Modo Local (Sin iniciar sesión)
                </button>
                <p className="text-[11px] text-slate-500 text-center leading-snug">
                  Usa la cámara, plantillas, checklists y reportes en tu celular ahora y conecta tu cuenta Google después.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
