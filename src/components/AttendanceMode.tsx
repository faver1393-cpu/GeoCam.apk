import React, {useMemo, useState} from 'react';
import {
  Camera,
  Clock,
  Coffee,
  FileSpreadsheet,
  Lock,
  LogIn,
  LogOut,
  MapPin,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type {
  AttendanceEventType,
  AttendanceLog,
  FieldCapture,
  TeamMember,
  TelemetrySnapshot,
} from '../types/geocam';
import {exportExcelWorkbook} from '../lib/exporters';
import {formatSpanishDateParts} from '../lib/telemetry';

interface AttendanceModeProps {
  logs: AttendanceLog[];
  captures: FieldCapture[];
  members?: TeamMember[];
  currentUserId: string;
  isTeamAdmin?: boolean;
  telemetry: TelemetrySnapshot;
  onStartAttendancePhoto: (eventType: AttendanceEventType, label: string) => void;
}

const EVENT_LABELS: Record<AttendanceEventType, string> = {
  clock_in: 'Entrada',
  break_start: 'Inicio descanso',
  break_end: 'Fin descanso',
  clock_out: 'Salida',
};

function computeShiftMinutes(dayLogs: AttendanceLog[]): number {
  const sorted = [...dayLogs].sort(
    (a, b) => new Date(a.timestampIso).getTime() - new Date(b.timestampIso).getTime(),
  );
  let totalMs = 0;
  let activeStart: number | null = null;
  for (const log of sorted) {
    const t = new Date(log.timestampIso).getTime();
    if (log.eventType === 'clock_in' || log.eventType === 'break_end') {
      if (activeStart === null) activeStart = t;
    } else if (log.eventType === 'break_start' || log.eventType === 'clock_out') {
      if (activeStart !== null) {
        totalMs += Math.max(0, t - activeStart);
        activeStart = null;
      }
    }
  }
  return Math.round(totalMs / 60000);
}

function formatDuration(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export const AttendanceMode: React.FC<AttendanceModeProps> = ({
  logs,
  captures,
  members = [],
  currentUserId,
  isTeamAdmin = false,
  telemetry,
  onStartAttendancePhoto,
}) => {
  const todayKey = formatSpanishDateParts(new Date()).dateKey;
  const [selectedMemberId, setSelectedMemberId] = useState<string>('all');

  // Strict privacy scope: regular users ONLY see their own logs; admins see all team logs (optionally filtered)
  const visibleLogs = useMemo(() => {
    if (!isTeamAdmin) {
      return logs.filter((l) => l.userId === currentUserId);
    }
    if (selectedMemberId !== 'all') {
      return logs.filter((l) => l.userId === selectedMemberId);
    }
    return logs;
  }, [logs, isTeamAdmin, currentUserId, selectedMemberId]);

  const myTodayLogs = useMemo(
    () =>
      logs
        .filter((l) => l.userId === currentUserId && l.dateKey === todayKey)
        .sort((a, b) => new Date(a.timestampIso).getTime() - new Date(b.timestampIso).getTime()),
    [logs, currentUserId, todayKey],
  );

  const lastEvent = myTodayLogs[myTodayLogs.length - 1]?.eventType || null;
  const todayMinutes = useMemo(() => computeShiftMinutes(myTodayLogs), [myTodayLogs]);

  // Enforce valid state sequence: clock_in -> (break_start -> break_end) -> clock_out
  const canClockIn = !lastEvent || lastEvent === 'clock_out';
  const canBreakStart = lastEvent === 'clock_in' || lastEvent === 'break_end';
  const canBreakEnd = lastEvent === 'break_start';
  const canClockOut = lastEvent === 'clock_in' || lastEvent === 'break_end';

  // Group visible attendance by user + date for timesheet summary
  const dailySummaries = useMemo(() => {
    const map = new Map<string, AttendanceLog[]>();
    for (const l of visibleLogs) {
      const k = `${l.dateKey}__${l.userId}`;
      const arr = map.get(k) || [];
      arr.push(l);
      map.set(k, arr);
    }
    return Array.from(map.entries())
      .map(([, group]) => {
        const sorted = [...group].sort(
          (a, b) => new Date(a.timestampIso).getTime() - new Date(b.timestampIso).getTime(),
        );
        const firstIn = sorted.find((x) => x.eventType === 'clock_in');
        const lastOut = [...sorted].reverse().find((x) => x.eventType === 'clock_out');
        return {
          key: `${sorted[0].dateKey}_${sorted[0].userId}`,
          dateKey: sorted[0].dateKey,
          userName: sorted[0].userName,
          firstInTime: firstIn
            ? new Date(firstIn.timestampIso).toLocaleTimeString('es-CO', {
                hour: '2-digit',
                minute: '2-digit',
              })
            : '--',
          lastOutTime: lastOut
            ? new Date(lastOut.timestampIso).toLocaleTimeString('es-CO', {
                hour: '2-digit',
                minute: '2-digit',
              })
            : 'En curso',
          duration: formatDuration(computeShiftMinutes(sorted)),
          count: sorted.length,
          latestAddress: sorted[sorted.length - 1]?.address || '--',
          latestThumb: sorted[sorted.length - 1]?.thumbnailDataUrl || '',
          latestCode: sorted[sorted.length - 1]?.photoCode || '',
        };
      })
      .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  }, [visibleLogs]);

  const memberFilterOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const m of members) seen.set(m.uid, m.displayName);
    for (const l of logs) {
      if (!seen.has(l.userId)) seen.set(l.userId, l.userName);
    }
    return Array.from(seen.entries()).map(([uid, name]) => ({uid, name}));
  }, [members, logs]);

  return (
    <div className="h-full overflow-y-auto bg-[#F4F6F9] p-4 sm:p-6">
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">
              Control de Asistencia con Foto
            </h1>
            <p className="text-sm text-slate-500 mt-0.5">
              Fichaje en campo con hora de red, GPS verificado y código antifraude de 14 caracteres.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              exportExcelWorkbook(
                isTeamAdmin ? captures : captures.filter((c) => c.authorId === currentUserId),
                visibleLogs,
                `GeoCam_Asistencia_${todayKey}.xlsx`,
              )
            }
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Exportar Excel</span>
          </button>
        </div>

        {/* Live Punch Console Card */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-slate-500">Estado de jornada hoy ({todayKey})</p>
              <div className="flex items-baseline gap-3 mt-1">
                <span className="text-2xl font-mono-tabular font-bold text-slate-900">
                  {formatDuration(todayMinutes)}
                </span>
                <span className="text-xs font-semibold text-blue-700">
                  {lastEvent ? `Último registro: ${EVENT_LABELS[lastEvent]}` : 'Sin fichaje hoy'}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-slate-600 max-w-xs">
              <MapPin className="w-4 h-4 text-blue-700 shrink-0" />
              <span className="truncate">{telemetry.address || 'Ubicación GPS en espera...'}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <button
              type="button"
              disabled={!canClockIn}
              onClick={() => onStartAttendancePhoto('clock_in', 'Entrada')}
              className="flex flex-col items-center justify-center gap-1.5 py-4 px-3 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-semibold text-xs disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
            >
              <LogIn className="w-5 h-5" />
              <span>Foto Entrada</span>
            </button>

            <button
              type="button"
              disabled={!canBreakStart}
              onClick={() => onStartAttendancePhoto('break_start', 'Descanso')}
              className="flex flex-col items-center justify-center gap-1.5 py-4 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-semibold text-xs disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
            >
              <Coffee className="w-5 h-5" />
              <span>Iniciar Descanso</span>
            </button>

            <button
              type="button"
              disabled={!canBreakEnd}
              onClick={() => onStartAttendancePhoto('break_end', 'Reanudar')}
              className="flex flex-col items-center justify-center gap-1.5 py-4 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
            >
              <Clock className="w-5 h-5" />
              <span>Fin Descanso</span>
            </button>

            <button
              type="button"
              disabled={!canClockOut}
              onClick={() => onStartAttendancePhoto('clock_out', 'Salida')}
              className="flex flex-col items-center justify-center gap-1.5 py-4 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
            >
              <LogOut className="w-5 h-5" />
              <span>Foto Salida</span>
            </button>
          </div>
        </div>

        {/* Today's Photo Timeline */}
        {myTodayLogs.length > 0 && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900">Tus fichajes de hoy</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {myTodayLogs.map((l) => (
                <div
                  key={l.id}
                  className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50"
                >
                  {l.thumbnailDataUrl && (
                    <img
                      src={l.thumbnailDataUrl}
                      alt={EVENT_LABELS[l.eventType]}
                      className="w-full h-36 object-cover"
                    />
                  )}
                  <div className="p-3 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-blue-700">
                        {EVENT_LABELS[l.eventType]}
                      </span>
                      <span className="text-xs font-mono-tabular font-semibold text-slate-900">
                        {new Date(l.timestampIso).toLocaleTimeString('es-CO', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="text-[11px] font-mono-tabular text-slate-500 flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>{l.photoCode}</span>
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">{l.address || '--'}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Timesheet Table (Admin sees all team + member filter; Regular user sees ONLY own immutable records) */}
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                {isTeamAdmin ? (
                  <Users className="w-4 h-4 text-blue-700" />
                ) : (
                  <Lock className="w-4 h-4 text-emerald-600" />
                )}
                <span>
                  {isTeamAdmin
                    ? `Marcaciones del Equipo (${dailySummaries.length})`
                    : `Mis Marcaciones de Asistencia (${dailySummaries.length})`}
                </span>
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {isTeamAdmin
                  ? 'Vista de administrador: puedes consultar las marcaciones inmodificables de todos los integrantes.'
                  : 'Registro personal e inmodificable: solo tú y el administrador del equipo pueden consultar tus marcaciones.'}
              </p>
            </div>

            {isTeamAdmin && memberFilterOptions.length > 0 && (
              <select
                aria-label="Filtrar marcaciones por integrante"
                value={selectedMemberId}
                onChange={(e) => setSelectedMemberId(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-blue-600"
              >
                <option value="all">Todos los integrantes</option>
                {memberFilterOptions.map((m) => (
                  <option key={m.uid} value={m.uid}>
                    {m.name} {m.uid === currentUserId ? '(Tú)' : ''}
                  </option>
                ))}
              </select>
            )}
          </div>

          {dailySummaries.length === 0 ? (
            <div className="p-8 text-center">
              <Camera className="w-9 h-9 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-semibold text-slate-800">
                1. Toma una foto para fichar la entrada y la salida.
              </p>
              <p className="text-xs text-slate-500 mt-1">
                2. GeoCam genera automáticamente tu hoja de asistencia con horas trabajadas y ubicación GPS.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                    <th className="py-2.5 px-4">Foto</th>
                    <th className="py-2.5 px-4">Fecha</th>
                    <th className="py-2.5 px-4">Integrante</th>
                    <th className="py-2.5 px-4">Entrada</th>
                    <th className="py-2.5 px-4">Salida</th>
                    <th className="py-2.5 px-4">Horas</th>
                    <th className="py-2.5 px-4">Código</th>
                    <th className="py-2.5 px-4">Dirección</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {dailySummaries.map((row) => (
                    <tr key={row.key} className="hover:bg-slate-50">
                      <td className="py-2 px-4">
                        {row.latestThumb && (
                          <img
                            src={row.latestThumb}
                            alt={row.userName}
                            className="w-10 h-10 rounded-lg object-cover border border-slate-200"
                          />
                        )}
                      </td>
                      <td className="py-2 px-4 font-mono-tabular text-slate-700">{row.dateKey}</td>
                      <td className="py-2 px-4 font-semibold text-slate-900">{row.userName}</td>
                      <td className="py-2 px-4 font-mono-tabular text-emerald-700 font-semibold">
                        {row.firstInTime}
                      </td>
                      <td className="py-2 px-4 font-mono-tabular text-slate-700">
                        {row.lastOutTime}
                      </td>
                      <td className="py-2 px-4 font-mono-tabular font-bold text-blue-700">
                        {row.duration}
                      </td>
                      <td className="py-2 px-4 font-mono-tabular text-slate-600">{row.latestCode}</td>
                      <td className="py-2 px-4 text-slate-500 max-w-[200px] truncate">
                        {row.latestAddress}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
