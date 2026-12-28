import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ExternalLink,
  Eye,
  FilePlus2,
  MapPin,
  Navigation,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Trash2,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import type {
  ChecklistDraftItem,
  ChecklistDraftState,
  ChecklistPhotoPhase,
  ChecklistRun,
  ChecklistStepItem,
  FieldCapture,
  Project,
  TeamMember,
  TeamRole,
  TelemetrySnapshot,
  TemplatePresetId,
} from '../types/geocam';
import {resolveSmartPdvName} from '../lib/telemetry';
import {VoiceDictationButton} from './VoiceDictationButton';

function appendDictatedText(current: string, spoken: string): string {
  const cleanSpoken = spoken.trim();
  if (!cleanSpoken) return current;
  const trimmed = current.trim();
  return trimmed ? `${trimmed} ${cleanSpoken}` : cleanSpoken;
}

interface ChecklistModeProps {
  checklists: ChecklistRun[];
  captures: FieldCapture[];
  projects: Project[];
  members: TeamMember[];
  activeProject: Project | null;
  activeTemplateId?: TemplatePresetId;
  teamId: string;
  authorId: string;
  authorName: string;
  currentUserRole: TeamRole;
  telemetry: TelemetrySnapshot;
  onRefreshTelemetry: () => void;
  draft: ChecklistDraftState;
  onUpdateDraft: (updater: (prev: ChecklistDraftState) => ChecklistDraftState) => void;
  onResetDraft: () => void;
  initialSelectedId?: string | null;
  onClearInitialSelected?: () => void;
  onSaveChecklist: (
    run: ChecklistRun,
    isNew: boolean,
    updateMeta?: boolean,
  ) => Promise<void>;
  onLaunchCameraForDraftItem: (opts: {
    mode: 'add' | 'retake';
    itemId?: string;
    itemNumber: number;
    locationName: string;
    title: string;
  }) => void;
  onLaunchCameraForStep: (binding: {
    checklistId: string;
    checklistTitle: string;
    stepId: string;
    stepLabel: string;
    phase: ChecklistPhotoPhase;
  }) => void;
}

type FilterTab = 'mine' | 'review' | 'in_progress' | 'completed' | 'all';

const QUICK_VISIT_TITLES = [
  'Recorrido y plan de acción PDV',
  'Auditoría de tienda y mejoras',
  'Mantenimiento y limpieza PDV',
  'Verificación de exhibición y equipos',
];

function formatShortTime(iso?: string): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('es-CO', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function getStatusBadge(status: ChecklistRun['status']) {
  if (status === 'completed') {
    return {
      label: 'Aprobado',
      classes: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    };
  }
  if (status === 'pending_review') {
    return {
      label: 'Por revisar',
      classes: 'bg-amber-50 text-amber-800 border-amber-300',
    };
  }
  return {
    label: 'En curso',
    classes: 'bg-blue-50 text-blue-700 border-blue-200',
  };
}

export const ChecklistMode: React.FC<ChecklistModeProps> = ({
  checklists,
  captures,
  projects,
  members,
  activeProject,
  activeTemplateId,
  teamId,
  authorId,
  authorName,
  currentUserRole,
  telemetry,
  onRefreshTelemetry,
  draft,
  onUpdateDraft,
  onResetDraft,
  initialSelectedId,
  onClearInitialSelected,
  onSaveChecklist,
  onLaunchCameraForDraftItem,
  onLaunchCameraForStep,
}) => {
  const [selectedId, setSelectedId] = useState<string>(initialSelectedId || checklists[0]?.id || '');
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [saving, setSaving] = useState(false);
  const [savingStepId, setSavingStepId] = useState<string | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [confirmEarlySubmit, setConfirmEarlySubmit] = useState(false);
  const [returningMode, setReturningMode] = useState(false);
  const [returnReason, setReturnReason] = useState('');
  const [compareModal, setCompareModal] = useState<{
    stepLabel: string;
    instructions?: string;
    beforeImg?: string;
    afterImg?: string;
    resultNotes?: string;
  } | null>(null);

  const itemInputRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const lastFocusedCaptureRef = useRef<string>('');

  const isSupervisorOrAbove =
    currentUserRole === 'owner' ||
    currentUserRole === 'admin' ||
    currentUserRole === 'supervisor';

  // Map captureId -> higher-res thumbnailDataUrl from team captures for crisp lightbox viewing
  const captureThumbMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of captures) {
      if (c.id && c.thumbnailDataUrl) map.set(c.id, c.thumbnailDataUrl);
    }
    return map;
  }, [captures]);

  const resolveStepImage = (photoId?: string, compactThumb?: string): string | undefined => {
    if (photoId && captureThumbMap.has(photoId)) {
      return captureThumbMap.get(photoId);
    }
    return compactThumb;
  };

  // Honor deep-selection when user taps a live notification from CameraView
  useEffect(() => {
    if (!initialSelectedId) return;
    setSelectedId(initialSelectedId);
    setFilterTab('all');
    if (draft.open) {
      onUpdateDraft((prev) => ({...prev, open: false}));
    }
    onClearInitialSelected?.();
  }, [initialSelectedId, draft.open, onUpdateDraft, onClearInitialSelected]);

  // Auto-populate smart PDV & GPS inside open draft when GPS locks
  useEffect(() => {
    if (!draft.open) return;
    const smartPdv = resolveSmartPdvName(
      activeTemplateId || 'time_location',
      telemetry.detectedPlaceName,
      telemetry.detectedMallName,
    );
    const hasRealAddress =
      Boolean(telemetry.address) &&
      !telemetry.address.toLowerCase().includes('buscando') &&
      !telemetry.address.toLowerCase().includes('permiso gps');

    const needsUpdate =
      (!draft.locationName && Boolean(smartPdv)) ||
      (!draft.gpsAddress && hasRealAddress) ||
      (!draft.postalCode && Boolean(telemetry.postalCode)) ||
      (!draft.plusCode && Boolean(telemetry.plusCode)) ||
      (draft.lat === undefined && telemetry.lat !== null);

    if (needsUpdate) {
      onUpdateDraft((prev) => ({
        ...prev,
        locationName: prev.locationName || smartPdv || '',
        gpsAddress: prev.gpsAddress || (hasRealAddress ? telemetry.address : ''),
        postalCode: prev.postalCode || telemetry.postalCode || '',
        plusCode: prev.plusCode || telemetry.plusCode || '',
        lat: prev.lat ?? (telemetry.lat ?? undefined),
        lng: prev.lng ?? (telemetry.lng ?? undefined),
      }));
    }
  }, [
    draft.open,
    draft.locationName,
    draft.gpsAddress,
    draft.postalCode,
    draft.plusCode,
    draft.lat,
    telemetry,
    activeTemplateId,
    onUpdateDraft,
  ]);

  // Focus & scroll to the newly photographed draft item when returning from CameraView
  useEffect(() => {
    if (!draft.open || !draft.lastCapturedItemId) return;
    if (lastFocusedCaptureRef.current === draft.lastCapturedItemId) return;
    lastFocusedCaptureRef.current = draft.lastCapturedItemId;
    const el = itemInputRefs.current[draft.lastCapturedItemId];
    if (el) {
      window.setTimeout(() => {
        el.scrollIntoView({behavior: 'smooth', block: 'center'});
        el.focus();
      }, 120);
    }
  }, [draft.open, draft.lastCapturedItemId, draft.items.length]);

  // Counts & Filtered list
  const assignedToMeCount = useMemo(
    () =>
      checklists.filter((c) => c.assigneeId === authorId && c.status === 'in_progress').length,
    [checklists, authorId],
  );

  const pendingReviewCount = useMemo(
    () =>
      checklists.filter(
        (c) =>
          c.status === 'pending_review' &&
          (c.authorId === authorId || isSupervisorOrAbove),
      ).length,
    [checklists, authorId, isSupervisorOrAbove],
  );

  const inProgressCount = useMemo(
    () => checklists.filter((c) => c.status === 'in_progress').length,
    [checklists],
  );

  const completedCount = useMemo(
    () => checklists.filter((c) => c.status === 'completed').length,
    [checklists],
  );

  const filteredChecklists = useMemo(() => {
    if (filterTab === 'mine') {
      return checklists.filter((c) => c.assigneeId === authorId);
    }
    if (filterTab === 'review') {
      return checklists.filter((c) => c.status === 'pending_review');
    }
    if (filterTab === 'in_progress') {
      return checklists.filter((c) => c.status === 'in_progress');
    }
    if (filterTab === 'completed') {
      return checklists.filter((c) => c.status === 'completed');
    }
    return checklists;
  }, [checklists, filterTab, authorId]);

  const selectedRun =
    filteredChecklists.find((c) => c.id === selectedId) ||
    checklists.find((c) => c.id === selectedId) ||
    filteredChecklists[0] ||
    null;

  // Reset inline dialogs when switching selected checklist
  useEffect(() => {
    setConfirmEarlySubmit(false);
    setReturningMode(false);
    setReturnReason('');
  }, [selectedRun?.id]);

  // Permissions for selected checklist
  const isCreatorOfSelected = Boolean(selectedRun && selectedRun.authorId === authorId);
  const canReviewSelected = Boolean(
    selectedRun &&
      selectedRun.status === 'pending_review' &&
      (isCreatorOfSelected || isSupervisorOrAbove),
  );
  const canManageAssignment = Boolean(
    selectedRun &&
      selectedRun.status !== 'completed' &&
      (isCreatorOfSelected || isSupervisorOrAbove),
  );
  const canExecuteSelected = Boolean(
    selectedRun &&
      selectedRun.status === 'in_progress' &&
      (!selectedRun.assigneeId ||
        selectedRun.assigneeId === authorId ||
        isCreatorOfSelected ||
        isSupervisorOrAbove),
  );

  const handleOpenNewChecklistBuilder = () => {
    onRefreshTelemetry();
    const smartPdv = resolveSmartPdvName(
      activeTemplateId || 'time_location',
      telemetry.detectedPlaceName,
      telemetry.detectedMallName,
    );
    const hasRealAddress =
      Boolean(telemetry.address) &&
      !telemetry.address.toLowerCase().includes('buscando') &&
      !telemetry.address.toLowerCase().includes('permiso gps');

    onUpdateDraft((prev) => ({
      ...prev,
      open: true,
      locationName: prev.locationName || smartPdv || '',
      gpsAddress: prev.gpsAddress || (hasRealAddress ? telemetry.address : ''),
      postalCode: prev.postalCode || telemetry.postalCode || '',
      plusCode: prev.plusCode || telemetry.plusCode || '',
      lat: prev.lat ?? (telemetry.lat ?? undefined),
      lng: prev.lng ?? (telemetry.lng ?? undefined),
    }));
  };

  const handleAddTextOnlyDraftItem = () => {
    const newId = `dr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    onUpdateDraft((prev) => ({
      ...prev,
      items: [...prev.items, {id: newId, label: '', instructions: ''}],
      lastCapturedItemId: newId,
    }));
  };

  const handleUpdateDraftItem = (itemId: string, patch: Partial<ChecklistDraftItem>) => {
    onUpdateDraft((prev) => ({
      ...prev,
      items: prev.items.map((it) => (it.id === itemId ? {...it, ...patch} : it)),
    }));
  };

  const handleRemoveDraftItem = (itemId: string) => {
    onUpdateDraft((prev) => ({
      ...prev,
      items: prev.items.filter((it) => it.id !== itemId),
    }));
  };

  const handleSendDraftChecklist = async () => {
    if (draft.items.length === 0) return;
    const cleanPdv = draft.locationName.trim();
    const cleanTitle =
      draft.title.trim() ||
      (cleanPdv ? `Visita PDV · ${cleanPdv}` : 'Checklist de recorrido PDV');

    const assignee = members.find((m) => m.uid === draft.assigneeId);

    const steps: ChecklistStepItem[] = draft.items.map((item, idx) => ({
      id: `st_${idx + 1}`,
      label: item.label.trim() || `Hallazgo / Tarea #${idx + 1}`,
      instructions: item.instructions?.trim() || '',
      type: 'before_after',
      value: '',
      executionStatus: 'pending',
      resultNotes: '',
      completed: false,
      beforePhotoId: item.beforePhotoId,
      beforeThumbnail: item.beforeThumbnail,
      beforeCapturedAtIso: item.beforeCapturedAtIso,
      photoIds: item.beforePhotoId ? [item.beforePhotoId] : [],
      photoThumbnails: [],
    }));

    const run: ChecklistRun = {
      id: `chk_${Date.now().toString(36)}`,
      teamId,
      projectId: activeProject?.id || projects[0]?.id || 'default',
      title: cleanTitle,
      locationName: cleanPdv,
      gpsAddress: draft.gpsAddress || telemetry.address || '',
      postalCode: draft.postalCode || telemetry.postalCode || '',
      plusCode: draft.plusCode || telemetry.plusCode || '',
      lat: draft.lat ?? (telemetry.lat ?? undefined),
      lng: draft.lng ?? (telemetry.lng ?? undefined),
      description: draft.description.trim(),
      authorId,
      authorName,
      assigneeId: assignee?.uid || '',
      assigneeName: assignee?.displayName || '',
      status: 'in_progress',
      completedSteps: 0,
      totalSteps: steps.length,
      steps,
      createdAtIso: new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
    };

    setSaving(true);
    try {
      await onSaveChecklist(run, true);
      onResetDraft();
      setSelectedId(run.id);
      setFilterTab('all');
    } finally {
      setSaving(false);
    }
  };

  const persistUpdatedSteps = async (
    run: ChecklistRun,
    nextSteps: ChecklistStepItem[],
    overrideStatus?: ChecklistRun['status'],
    extra?: Partial<Pick<ChecklistRun, 'submittedAtIso' | 'submittedByName' | 'reviewNote'>>,
    updateMeta = false,
  ) => {
    const completedCountNext = nextSteps.filter((s) => s.completed).length;
    const updated: ChecklistRun = {
      ...run,
      steps: nextSteps,
      completedSteps: completedCountNext,
      totalSteps: nextSteps.length,
      status: overrideStatus ?? run.status,
      updatedAtIso: new Date().toISOString(),
      ...extra,
    };
    await onSaveChecklist(updated, false, updateMeta);
  };

  const handleSetExecutionStatus = async (
    run: ChecklistRun,
    step: ChecklistStepItem,
    nextExec: 'done' | 'not_done' | 'pending',
  ) => {
    setSavingStepId(step.id);
    try {
      const nextSteps = run.steps.map((s) =>
        s.id === step.id
          ? {
              ...s,
              executionStatus: nextExec,
              value:
                nextExec === 'done'
                  ? 'Realizado'
                  : nextExec === 'not_done'
                  ? 'No realizado'
                  : '',
              completed: nextExec === 'done' || Boolean(s.afterThumbnail),
            }
          : s,
      );
      await persistUpdatedSteps(run, nextSteps);
    } finally {
      setSavingStepId(null);
    }
  };

  const commitStepNotes = async (
    run: ChecklistRun,
    step: ChecklistStepItem,
    notesText: string,
  ) => {
    setSavingStepId(step.id);
    try {
      const nextSteps = run.steps.map((s) =>
        s.id === step.id ? {...s, resultNotes: notesText} : s,
      );
      await persistUpdatedSteps(run, nextSteps);
    } finally {
      setSavingStepId(null);
    }
  };

  const handleReassignChecklist = async (run: ChecklistRun, nextAssigneeId: string) => {
    const assignee = members.find((m) => m.uid === nextAssigneeId);
    const updated: ChecklistRun = {
      ...run,
      assigneeId: assignee?.uid || '',
      assigneeName: assignee?.displayName || '',
      updatedAtIso: new Date().toISOString(),
    };
    await onSaveChecklist(updated, false, true);
  };

  const handleSubmitForReview = async (run: ChecklistRun) => {
    setSaving(true);
    try {
      await persistUpdatedSteps(
        run,
        run.steps,
        'pending_review',
        {
          submittedAtIso: new Date().toISOString(),
          submittedByName: authorName,
          reviewNote: '',
        },
        false,
      );
      setConfirmEarlySubmit(false);
    } finally {
      setSaving(false);
    }
  };

  const handleApproveChecklist = async (run: ChecklistRun) => {
    setSaving(true);
    try {
      await persistUpdatedSteps(
        run,
        run.steps,
        'completed',
        {reviewNote: ''},
        true,
      );
    } finally {
      setSaving(false);
    }
  };

  const handleReturnForCorrection = async (run: ChecklistRun) => {
    setSaving(true);
    try {
      await persistUpdatedSteps(
        run,
        run.steps,
        'in_progress',
        {
          reviewNote:
            returnReason.trim() ||
            'Por favor revisa los hallazgos pendientes y vuelve a enviar la evidencia.',
        },
        true,
      );
      setReturningMode(false);
      setReturnReason('');
    } finally {
      setSaving(false);
    }
  };

  // Nearby PDV chips for the unified builder
  const nearbyPdvChips = useMemo(() => {
    const smart = resolveSmartPdvName(
      activeTemplateId || 'time_location',
      telemetry.detectedPlaceName,
      telemetry.detectedMallName,
    );
    const list: string[] = [];
    if (smart) list.push(smart);
    for (const p of telemetry.nearbyPlaces || []) {
      if (p.name && !list.includes(p.name)) list.push(p.name);
    }
    return list.slice(0, 5);
  }, [activeTemplateId, telemetry.detectedPlaceName, telemetry.detectedMallName, telemetry.nearbyPlaces]);

  // =========================================================================
  // MODE A: SINGLE-BLOCK MULTI-PHOTO CHECKLIST BUILDER ("Tomar foto y escribir" × N)
  // =========================================================================
  if (draft.open) {
    const photosCount = draft.items.filter((it) => Boolean(it.beforeThumbnail)).length;
    const selectedAssignee = members.find((m) => m.uid === draft.assigneeId);

    return (
      <div className="h-full overflow-y-auto bg-[#F4F6F9] pb-28">
        <div className="max-w-4xl mx-auto p-4 sm:p-6 space-y-5">
          {/* Top Sticky-Feel Builder Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-2xl border border-slate-200 px-4 py-3.5 shadow-xs">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => onUpdateDraft((prev) => ({...prev, open: false}))}
                className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer shrink-0"
                title="Volver al listado (el borrador se conserva)"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight truncate">
                  Nuevo Checklist de Visita PDV
                </h1>
                <p className="text-xs text-slate-500">
                  Completa los datos arriba y luego toma todas las fotos ANTES que necesites en este mismo bloque.
                </p>
              </div>
            </div>
            {draft.items.length > 0 && (
              <button
                type="button"
                onClick={onResetDraft}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-red-200 bg-red-50 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Descartar borrador</span>
              </button>
            )}
          </div>

          {/* BLOQUE 1: DATOS PRINCIPALES DE LA VISITA */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-blue-700 text-white text-xs font-extrabold flex items-center justify-center">
                  1
                </span>
                <h2 className="text-sm font-bold text-slate-900">
                  Datos principales de la visita
                </h2>
              </div>
              <button
                type="button"
                onClick={onRefreshTelemetry}
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Actualizar GPS</span>
              </button>
            </div>

            {/* Auto GPS + Postal Code + Plus Code strip */}
            <div className="rounded-xl border border-blue-200 bg-blue-50/60 px-3.5 py-2.5 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-blue-800 uppercase tracking-wider">
                <Navigation className="w-3.5 h-3.5" />
                <span>Ubicación GPS automática</span>
              </div>
              <p className="text-xs font-medium text-slate-800">
                {draft.gpsAddress || telemetry.address || 'Obteniendo ubicación exacta por GPS...'}
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="px-2 py-0.5 rounded-md bg-white border border-amber-200 text-[10px] font-mono-tabular font-bold text-amber-900">
                  C.P.: {draft.postalCode || telemetry.postalCode || 'Detectando...'}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-white border border-blue-200 text-[10px] font-mono-tabular font-bold text-blue-800">
                  Plus Code: {draft.plusCode || telemetry.plusCode || 'Detectando...'}
                </span>
              </div>
            </div>

            {/* Punto de Venta */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">
                Punto de venta (PDV)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={draft.locationName}
                  onChange={(e) =>
                    onUpdateDraft((prev) => ({...prev, locationName: e.target.value}))
                  }
                  placeholder="Ej. Juan Valdez Unicentro · Popsy Buenavista"
                  className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-medium focus:outline-none focus:border-blue-600"
                />
                <VoiceDictationButton
                  onTranscript={(txt) =>
                    onUpdateDraft((prev) => ({
                      ...prev,
                      locationName: appendDictatedText(prev.locationName, txt),
                    }))
                  }
                />
              </div>
              {nearbyPdvChips.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <span className="text-[11px] font-semibold text-slate-500">Cerca de ti:</span>
                  {nearbyPdvChips.map((name) => (
                    <button
                      key={name}
                      type="button"
                      onClick={() =>
                        onUpdateDraft((prev) => ({...prev, locationName: name}))
                      }
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                        draft.locationName.trim().toLowerCase() === name.toLowerCase()
                          ? 'bg-blue-700 text-white border-blue-700'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-blue-50 hover:text-blue-800'
                      }`}
                    >
                      {name}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Nombre de la visita / Tarea + Asignar a integrante */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700">
                  Nombre de la visita / Tarea general
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={draft.title}
                    onChange={(e) =>
                      onUpdateDraft((prev) => ({...prev, title: e.target.value}))
                    }
                    placeholder="Ej. Recorrido y correcciones PDV"
                    className="flex-1 min-w-0 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-medium focus:outline-none focus:border-blue-600"
                  />
                  <VoiceDictationButton
                    onTranscript={(txt) =>
                      onUpdateDraft((prev) => ({
                        ...prev,
                        title: appendDictatedText(prev.title, txt),
                      }))
                    }
                  />
                </div>
                <div className="flex flex-wrap gap-1">
                  {QUICK_VISIT_TITLES.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => onUpdateDraft((prev) => ({...prev, title: preset}))}
                      className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-blue-50 text-[10px] font-semibold text-slate-600 hover:text-blue-700 cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700">
                  Asignar checklist a integrante del equipo
                </label>
                <select
                  value={draft.assigneeId}
                  onChange={(e) =>
                    onUpdateDraft((prev) => ({...prev, assigneeId: e.target.value}))
                  }
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-medium bg-white focus:outline-none focus:border-blue-600"
                >
                  <option value="">Todo el equipo (cualquier miembro)</option>
                  {members.map((m) => (
                    <option key={m.uid} value={m.uid}>
                      {m.displayName} {m.uid === authorId ? '(Tú)' : ''}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500">
                  {selectedAssignee
                    ? `Al enviar, ${selectedAssignee.displayName} recibirá una notificación directa en su cámara.`
                    : 'Todos los miembros del equipo podrán ver y completar este checklist.'}
                </p>
              </div>
            </div>

            {/* Optional General Notes */}
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-600">
                Observación general de la visita (opcional)
              </label>
              <div className="flex items-start gap-2">
                <textarea
                  rows={2}
                  value={draft.description}
                  onChange={(e) =>
                    onUpdateDraft((prev) => ({...prev, description: e.target.value}))
                  }
                  placeholder="Ej. Priorizar limpieza de vitrina y nevera antes de apertura de mañana..."
                  className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-blue-600 resize-none"
                />
                <VoiceDictationButton
                  compact={false}
                  label="Dictar"
                  onTranscript={(txt) =>
                    onUpdateDraft((prev) => ({
                      ...prev,
                      description: appendDictatedText(prev.description, txt),
                    }))
                  }
                />
              </div>
            </div>
          </section>

          {/* BLOQUE 2: MULTI-FOTO ANTES + DESCRIPCIÓN ("Tomar foto y escribir" × N) */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-amber-500 text-slate-950 text-xs font-extrabold flex items-center justify-center">
                  2
                </span>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Hallazgos y fotos ANTES ({draft.items.length})
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Toma una foto, escribe lo que debe corregirse y repite tantas veces como necesites ({photosCount} foto{photosCount === 1 ? '' : 's'} cargada{photosCount === 1 ? '' : 's'}).
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleAddTextOnlyDraftItem}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                <span>+ Ítem sin foto</span>
              </button>
            </div>

            {/* Empty State — Big Camera Trigger */}
            {draft.items.length === 0 ? (
              <div className="rounded-2xl border-2 border-dashed border-amber-300 bg-amber-50/60 p-6 sm:p-8 text-center space-y-3">
                <div className="w-14 h-14 rounded-2xl bg-amber-500 text-slate-950 flex items-center justify-center mx-auto shadow-sm">
                  <Camera className="w-7 h-7" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-extrabold text-slate-900">
                    Empieza tu recorrido tomando la primera foto
                  </h3>
                  <p className="text-xs text-slate-600 max-w-md mx-auto">
                    Al tomar la foto regresarás automáticamente aquí para escribir o dictar la tarea, y podrás seguir agregando 5, 10, 15 o más fotos dentro de este mismo checklist.
                  </p>
                </div>
                <div className="pt-1 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onLaunchCameraForDraftItem({
                        mode: 'add',
                        itemNumber: 1,
                        locationName: draft.locationName,
                        title: draft.title,
                      })
                    }
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-sm font-extrabold shadow-xs cursor-pointer"
                  >
                    <Camera className="w-5 h-5" />
                    <span>Tomar foto #1 (ANTES) y escribir</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {draft.items.map((item, idx) => {
                  const isNewest = item.id === draft.lastCapturedItemId;
                  return (
                    <div
                      key={item.id}
                      className={`rounded-2xl border p-3.5 transition-all ${
                        isNewest
                          ? 'border-amber-400 bg-amber-50/40 ring-2 ring-amber-200/70'
                          : 'border-slate-200 bg-slate-50/50'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row gap-3.5">
                        {/* Left: BEFORE Photo Card */}
                        <div className="sm:w-36 shrink-0 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500 text-slate-950 text-[10px] font-extrabold">
                              ANTES #{idx + 1}
                            </span>
                            {item.beforeCapturedAtIso && (
                              <span className="text-[10px] text-slate-400 font-mono-tabular">
                                {formatShortTime(item.beforeCapturedAtIso)}
                              </span>
                            )}
                          </div>

                          {item.beforeThumbnail ? (
                            <div className="relative rounded-xl overflow-hidden border border-amber-300 bg-slate-900 aspect-[4/3]">
                              <img
                                src={resolveStepImage(item.beforePhotoId, item.beforeThumbnail)}
                                alt={`Antes #${idx + 1}`}
                                onClick={() =>
                                  setCompareModal({
                                    stepLabel: item.label || `Hallazgo #${idx + 1}`,
                                    beforeImg: resolveStepImage(
                                      item.beforePhotoId,
                                      item.beforeThumbnail,
                                    ),
                                  })
                                }
                                className="w-full h-full object-cover cursor-pointer"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  onLaunchCameraForDraftItem({
                                    mode: 'retake',
                                    itemId: item.id,
                                    itemNumber: idx + 1,
                                    locationName: draft.locationName,
                                    title: draft.title,
                                  })
                                }
                                className="absolute bottom-1.5 right-1.5 px-2 py-1 rounded-lg bg-slate-950/80 text-white text-[10px] font-bold hover:bg-slate-900 cursor-pointer"
                              >
                                Retomar
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                onLaunchCameraForDraftItem({
                                  mode: 'retake',
                                  itemId: item.id,
                                  itemNumber: idx + 1,
                                  locationName: draft.locationName,
                                  title: draft.title,
                                })
                              }
                              className="w-full aspect-[4/3] rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/70 hover:bg-amber-100 flex flex-col items-center justify-center gap-1 text-amber-900 cursor-pointer"
                            >
                              <Camera className="w-5 h-5" />
                              <span className="text-[11px] font-bold">Tomar foto</span>
                            </button>
                          )}
                        </div>

                        {/* Right: What must be done + Voice Dictation */}
                        <div className="flex-1 min-w-0 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-xs font-bold text-slate-800">
                              ¿Qué debe corregir o hacer el responsable?
                            </label>
                            <button
                              type="button"
                              onClick={() => handleRemoveDraftItem(item.id)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                              title="Eliminar este hallazgo"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                          <div className="flex items-start gap-2">
                            <textarea
                              ref={(el) => {
                                itemInputRefs.current[item.id] = el;
                              }}
                              rows={3}
                              value={item.label}
                              onChange={(e) =>
                                handleUpdateDraftItem(item.id, {label: e.target.value})
                              }
                              placeholder={`Describe la tarea #${idx + 1} (ej. Limpiar rejilla, organizar vitrina, cambiar bombillo...)`}
                              className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-blue-600 resize-none"
                            />
                            <VoiceDictationButton
                              compact={false}
                              label="Dictar"
                              onTranscript={(spoken) =>
                                handleUpdateDraftItem(item.id, {
                                  label: appendDictatedText(item.label, spoken),
                                })
                              }
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}

                {/* Quick inline "+ Take another photo" button right below the latest item */}
                <button
                  type="button"
                  onClick={() =>
                    onLaunchCameraForDraftItem({
                      mode: 'add',
                      itemNumber: draft.items.length + 1,
                      locationName: draft.locationName,
                      title: draft.title,
                    })
                  }
                  className="w-full py-3.5 px-4 rounded-2xl border-2 border-dashed border-amber-400 bg-amber-50 hover:bg-amber-100 text-amber-950 text-sm font-extrabold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Camera className="w-5 h-5" />
                  <span>
                    + Tomar foto #{draft.items.length + 1} (ANTES) y agregar otra tarea
                  </span>
                </button>
              </div>
            )}
          </section>
        </div>

        {/* Sticky Bottom Bar inside Builder */}
        <div className="fixed bottom-0 left-0 right-0 lg:left-64 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 px-4 py-3 shadow-lg">
          <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={() =>
                onLaunchCameraForDraftItem({
                  mode: 'add',
                  itemNumber: draft.items.length + 1,
                  locationName: draft.locationName,
                  title: draft.title,
                })
              }
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs sm:text-sm font-extrabold cursor-pointer"
            >
              <Camera className="w-4 h-4" />
              <span>+ Foto ({draft.items.length + 1})</span>
            </button>

            <button
              type="button"
              disabled={saving || draft.items.length === 0}
              onClick={handleSendDraftChecklist}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-extrabold disabled:opacity-45 shadow-sm cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>
                {saving
                  ? 'Enviando...'
                  : selectedAssignee
                  ? `Enviar a ${selectedAssignee.displayName.split(' ')[0]} (${draft.items.length})`
                  : `Enviar checklist (${draft.items.length} ${
                      draft.items.length === 1 ? 'tarea' : 'tareas'
                    })`}
              </span>
            </button>
          </div>
        </div>

        {/* Zoom Preview Modal for Draft BEFORE photo */}
        {compareModal && (
          <div
            className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-4"
            onClick={() => setCompareModal(null)}
          >
            <div
              className="bg-white rounded-2xl max-w-xl w-full overflow-hidden shadow-2xl border border-slate-200"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                <span className="text-sm font-bold text-slate-900 truncate">
                  Foto ANTES · {compareModal.stepLabel}
                </span>
                <button
                  type="button"
                  onClick={() => setCompareModal(null)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="bg-black p-3 flex items-center justify-center">
                {compareModal.beforeImg && (
                  <img
                    src={compareModal.beforeImg}
                    alt="Foto ANTES"
                    className="max-h-[70vh] w-auto object-contain rounded-xl"
                  />
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // MODE B: CHECKLIST LIST, EXECUTION (AFTER PHOTOS) & TWO-WAY REVIEW
  // =========================================================================
  const afterCapturedCount = selectedRun
    ? selectedRun.steps.filter((s) => Boolean(s.afterThumbnail || s.afterPhotoId)).length
    : 0;
  const doneOrAfterCount = selectedRun
    ? selectedRun.steps.filter((s) => s.completed || Boolean(s.afterThumbnail)).length
    : 0;
  const missingAfterCount = selectedRun
    ? Math.max(0, selectedRun.steps.length - afterCapturedCount)
    : 0;
  const progressPct =
    selectedRun && selectedRun.steps.length > 0
      ? Math.round((doneOrAfterCount / selectedRun.steps.length) * 100)
      : 0;

  return (
    <div className="h-full overflow-y-auto bg-[#F4F6F9]">
      <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-5">
        {/* Header + Primary Action */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
              Checklists de Visita · Antes y Después
            </h1>
            <p className="text-xs text-slate-500">
              Crea recorridos multifoto, asígnalos al equipo con aviso en vivo y revisa cada evidencia del antes y después.
            </p>
          </div>
          <button
            type="button"
            onClick={handleOpenNewChecklistBuilder}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-bold shadow-xs cursor-pointer"
          >
            {draft.items.length > 0 ? (
              <>
                <Camera className="w-4 h-4 text-amber-300" />
                <span>Continuar borrador ({draft.items.length} fotos)</span>
              </>
            ) : (
              <>
                <Plus className="w-4 h-4" />
                <span>Nuevo Checklist</span>
              </>
            )}
          </button>
        </div>

        {/* Filter Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {(
            [
              {id: 'all', label: `Todos (${checklists.length})`},
              {
                id: 'mine',
                label: `Asignados a mí`,
                badge: assignedToMeCount,
                badgeTone: 'bg-blue-600 text-white',
              },
              {
                id: 'review',
                label: `Por revisar`,
                badge: pendingReviewCount,
                badgeTone: 'bg-amber-500 text-slate-950',
              },
              {id: 'in_progress', label: `En curso (${inProgressCount})`},
              {id: 'completed', label: `Aprobados (${completedCount})`},
            ] as Array<{
              id: FilterTab;
              label: string;
              badge?: number;
              badgeTone?: string;
            }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterTab(tab.id)}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                filterTab === tab.id
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span>{tab.label}</span>
              {typeof tab.badge === 'number' && tab.badge > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold leading-none ${
                    tab.badgeTone || 'bg-blue-600 text-white'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Main Content Grid */}
        {filteredChecklists.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
            <ClipboardCheck className="w-10 h-10 text-slate-300 mx-auto" />
            <p className="text-sm font-bold text-slate-800">
              {filterTab === 'mine'
                ? 'No tienes checklists asignados en este momento'
                : filterTab === 'review'
                ? 'No hay checklists pendientes por revisar'
                : 'Aún no hay checklists en este equipo'}
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Inicia un nuevo checklist para tomar todas las fotos ANTES de tu visita en un solo bloque y asignarlo directamente a un compañero.
            </p>
            <button
              type="button"
              onClick={handleOpenNewChecklistBuilder}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold cursor-pointer"
            >
              <Camera className="w-4 h-4" />
              <span>Crear primer checklist</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left Sidebar: Checklist Cards */}
            <div className="lg:col-span-4 space-y-2.5">
              {filteredChecklists.map((run) => {
                const badge = getStatusBadge(run.status);
                const isSelected = selectedRun?.id === run.id;
                const runAfterCount = run.steps.filter(
                  (s) => Boolean(s.afterThumbnail || s.afterPhotoId || s.completed),
                ).length;
                const needsMyAction =
                  (run.status === 'in_progress' && run.assigneeId === authorId) ||
                  (run.status === 'pending_review' &&
                    (run.authorId === authorId || isSupervisorOrAbove));

                return (
                  <button
                    key={run.id}
                    type="button"
                    onClick={() => setSelectedId(run.id)}
                    className={`w-full text-left rounded-2xl border p-3.5 transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-white border-blue-600 ring-2 ring-blue-100 shadow-sm'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        {run.locationName && (
                          <p className="text-[11px] font-bold text-blue-700 truncate flex items-center gap-1">
                            <MapPin className="w-3 h-3 shrink-0" />
                            <span className="truncate">{run.locationName}</span>
                          </p>
                        )}
                        <p className="text-sm font-bold text-slate-900 truncate mt-0.5">
                          {run.title}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 px-2 py-0.5 rounded-full border text-[10px] font-extrabold ${badge.classes}`}
                      >
                        {badge.label}
                      </span>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1 truncate">
                        <UserCheck className="w-3 h-3 text-slate-400 shrink-0" />
                        <span className="truncate">
                          {run.assigneeName || 'Todo el equipo'}
                        </span>
                      </span>
                      <span className="font-mono-tabular font-bold text-slate-700">
                        {runAfterCount}/{run.steps.length} listo
                      </span>
                    </div>

                    {needsMyAction && (
                      <div className="mt-2 pt-2 border-t border-slate-100 flex items-center gap-1.5 text-[11px] font-bold text-amber-700">
                        <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                        <span>
                          {run.status === 'pending_review'
                            ? 'Listo para tu revisión'
                            : run.reviewNote
                            ? 'Devuelto para corrección'
                            : 'Pendiente por completar'}
                        </span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Right Detail Panel */}
            {selectedRun && (
              <div className="lg:col-span-8 space-y-4">
                {/* Summary & Review Card */}
                <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2.5 py-0.5 rounded-full border text-[11px] font-extrabold ${
                            getStatusBadge(selectedRun.status).classes
                          }`}
                        >
                          {getStatusBadge(selectedRun.status).label}
                        </span>
                        {selectedRun.createdAtIso && (
                          <span className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {formatShortTime(selectedRun.createdAtIso)}
                          </span>
                        )}
                      </div>
                      <h2 className="text-lg font-extrabold text-slate-900 leading-snug">
                        {selectedRun.title}
                      </h2>
                      {selectedRun.locationName && (
                        <p className="text-xs font-bold text-blue-700 inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 shrink-0" />
                          <span>{selectedRun.locationName}</span>
                        </p>
                      )}
                    </div>

                    {/* Assignee Selector (creator/supervisor) or static badge */}
                    <div className="space-y-1 min-w-[180px]">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Responsable asignado
                      </span>
                      {canManageAssignment ? (
                        <select
                          value={selectedRun.assigneeId || ''}
                          onChange={(e) => handleReassignChecklist(selectedRun, e.target.value)}
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-blue-600"
                        >
                          <option value="">Todo el equipo</option>
                          {members.map((m) => (
                            <option key={m.uid} value={m.uid}>
                              {m.displayName} {m.uid === authorId ? '(Tú)' : ''}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <p className="text-xs font-bold text-slate-800">
                          {selectedRun.assigneeName || 'Todo el equipo'}
                        </p>
                      )}
                      <p className="text-[10px] text-slate-400">
                        Creado por {selectedRun.authorName}
                      </p>
                    </div>
                  </div>

                  {/* GPS Address / Postal Code / Maps Link */}
                  {(selectedRun.gpsAddress || selectedRun.postalCode || selectedRun.plusCode) && (
                    <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="min-w-0 space-y-0.5">
                        {selectedRun.gpsAddress && (
                          <p className="text-slate-700 font-medium truncate">
                            {selectedRun.gpsAddress}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5 font-mono-tabular">
                          {selectedRun.postalCode && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 font-bold text-[10px]">
                              C.P. {selectedRun.postalCode}
                            </span>
                          )}
                          {selectedRun.plusCode && (
                            <span className="px-1.5 py-0.5 rounded bg-blue-50 border border-blue-200 text-blue-800 font-bold text-[10px]">
                              {selectedRun.plusCode}
                            </span>
                          )}
                        </div>
                      </div>
                      {typeof selectedRun.lat === 'number' &&
                        typeof selectedRun.lng === 'number' && (
                          <a
                            href={`https://www.google.com/maps?q=${selectedRun.lat},${selectedRun.lng}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-blue-700 font-bold hover:underline shrink-0"
                          >
                            <span>Ver mapa</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                    </div>
                  )}

                  {selectedRun.description && (
                    <p className="text-xs text-slate-700 bg-blue-50/50 border border-blue-100 rounded-xl px-3.5 py-2.5">
                      <strong className="text-blue-900">Observación general:</strong>{' '}
                      {selectedRun.description}
                    </p>
                  )}

                  {/* Progress Meter */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-600">
                        Avance de evidencias DESPUÉS
                      </span>
                      <span className="font-mono-tabular font-extrabold text-slate-900">
                        {afterCapturedCount} fotos DESPUÉS · {doneOrAfterCount}/{selectedRun.steps.length} ({progressPct}%)
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          selectedRun.status === 'completed'
                            ? 'bg-emerald-500'
                            : selectedRun.status === 'pending_review'
                            ? 'bg-amber-500'
                            : 'bg-blue-600'
                        }`}
                        style={{width: `${progressPct}%`}}
                      />
                    </div>
                  </div>

                  {/* Returned-for-Correction Banner */}
                  {selectedRun.status === 'in_progress' && selectedRun.reviewNote && (
                    <div className="rounded-xl border border-orange-300 bg-orange-50 p-3 flex items-start gap-2.5">
                      <AlertCircle className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
                      <div className="text-xs text-orange-950">
                        <p className="font-extrabold">Devuelto para corrección</p>
                        <p className="mt-0.5">{selectedRun.reviewNote}</p>
                      </div>
                    </div>
                  )}

                  {/* Pending Review Banner (Two-Way Notification Loop!) */}
                  {selectedRun.status === 'pending_review' && (
                    <div className="rounded-2xl border-2 border-amber-300 bg-amber-50/80 p-4 space-y-3">
                      <div className="flex items-start gap-2.5">
                        <Eye className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                        <div className="text-xs text-amber-950 flex-1">
                          <p className="font-extrabold text-sm">
                            Checklist finalizado · Pendiente de revisión
                          </p>
                          <p className="mt-0.5 text-amber-900">
                            <strong>{selectedRun.submittedByName || selectedRun.assigneeName || 'El responsable'}</strong>{' '}
                            envió {afterCapturedCount} de {selectedRun.steps.length} fotos DESPUÉS
                            {selectedRun.submittedAtIso
                              ? ` (${formatShortTime(selectedRun.submittedAtIso)})`
                              : ''}.
                          </p>
                        </div>
                      </div>

                      {canReviewSelected ? (
                        !returningMode ? (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => handleApproveChecklist(selectedRun)}
                              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-xs cursor-pointer disabled:opacity-50"
                            >
                              <CheckCircle2 className="w-4 h-4" />
                              <span>Aprobar y cerrar checklist</span>
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => setReturningMode(true)}
                              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-white border border-orange-300 text-orange-800 hover:bg-orange-50 text-xs font-bold cursor-pointer"
                            >
                              <RotateCcw className="w-4 h-4" />
                              <span>Devolver para corrección</span>
                            </button>
                          </div>
                        ) : (
                          <div className="bg-white rounded-xl border border-orange-200 p-3 space-y-2">
                            <label className="block text-xs font-bold text-slate-800">
                              ¿Qué debe corregir el responsable?
                            </label>
                            <div className="flex items-start gap-2">
                              <textarea
                                rows={2}
                                value={returnReason}
                                onChange={(e) => setReturnReason(e.target.value)}
                                placeholder="Ej. Falta la foto del después en la vitrina #3..."
                                className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:outline-none focus:border-orange-500 resize-none"
                              />
                              <VoiceDictationButton
                                onTranscript={(t) =>
                                  setReturnReason((prev) => appendDictatedText(prev, t))
                                }
                              />
                            </div>
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setReturningMode(false)}
                                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => handleReturnForCorrection(selectedRun)}
                                className="px-3.5 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold cursor-pointer"
                              >
                                Confirmar devolución
                              </button>
                            </div>
                          </div>
                        )
                      ) : (
                        <p className="text-xs font-semibold text-amber-800">
                          Esperando revisión y aprobación de {selectedRun.authorName}.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Approved / Closed Banner */}
                  {selectedRun.status === 'completed' && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-emerald-800">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>Checklist revisado, aprobado y cerrado definitivamente.</span>
                    </div>
                  )}
                </div>

                {/* Findings List: ANTES vs DESPUÉS */}
                <div className="space-y-3">
                  {selectedRun.steps.map((step, idx) => {
                    const beforeImg = resolveStepImage(step.beforePhotoId, step.beforeThumbnail);
                    const afterImg = resolveStepImage(step.afterPhotoId, step.afterThumbnail);
                    const draftNote = noteDrafts[step.id] ?? step.resultNotes ?? '';

                    return (
                      <div
                        key={step.id}
                        className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3"
                      >
                        {/* Step Title Row */}
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <span
                              className={`w-6 h-6 rounded-full text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5 ${
                                afterImg || step.executionStatus === 'done'
                                  ? 'bg-emerald-600 text-white'
                                  : step.executionStatus === 'not_done'
                                  ? 'bg-red-500 text-white'
                                  : 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-slate-900 leading-snug">
                                {step.label}
                              </p>
                              {step.instructions && (
                                <p className="text-xs text-slate-500 mt-0.5">
                                  {step.instructions}
                                </p>
                              )}
                            </div>
                          </div>

                          {/* Status toggle pills */}
                          {canExecuteSelected && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  handleSetExecutionStatus(
                                    selectedRun,
                                    step,
                                    step.executionStatus === 'done' ? 'pending' : 'done',
                                  )
                                }
                                className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                                  step.executionStatus === 'done'
                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                    : 'bg-white text-slate-600 border-slate-200 hover:bg-emerald-50'
                                }`}
                              >
                                ✓ Listo
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleSetExecutionStatus(
                                    selectedRun,
                                    step,
                                    step.executionStatus === 'not_done' ? 'pending' : 'not_done',
                                  )
                                }
                                className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                                  step.executionStatus === 'not_done'
                                    ? 'bg-red-600 text-white border-red-600'
                                    : 'bg-white text-slate-600 border-slate-200 hover:bg-red-50'
                                }`}
                              >
                                <XCircle className="w-3.5 h-3.5 inline mr-0.5" />
                                No
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Side-by-Side ANTES vs DESPUÉS Grid */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {/* ANTES Panel */}
                          <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-2.5 space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="px-2 py-0.5 rounded-md bg-amber-500 text-slate-950 text-[10px] font-extrabold">
                                ANTES
                              </span>
                              {step.beforeCapturedAtIso && (
                                <span className="text-[10px] text-slate-500 font-mono-tabular">
                                  {formatShortTime(step.beforeCapturedAtIso)}
                                </span>
                              )}
                            </div>

                            {beforeImg ? (
                              <div className="relative rounded-lg overflow-hidden bg-slate-900 aspect-[4/3]">
                                <img
                                  src={beforeImg}
                                  alt={`Antes #${idx + 1}`}
                                  onClick={() =>
                                    setCompareModal({
                                      stepLabel: step.label,
                                      instructions: step.instructions,
                                      beforeImg,
                                      afterImg,
                                      resultNotes: draftNote,
                                    })
                                  }
                                  className="w-full h-full object-cover cursor-pointer"
                                />
                              </div>
                            ) : (
                              <div className="aspect-[4/3] rounded-lg border border-dashed border-amber-300 flex flex-col items-center justify-center gap-1.5 text-center p-2">
                                <span className="text-[11px] text-slate-400">
                                  Sin foto ANTES
                                </span>
                                {canManageAssignment && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onLaunchCameraForStep({
                                        checklistId: selectedRun.id,
                                        checklistTitle: selectedRun.title,
                                        stepId: step.id,
                                        stepLabel: step.label,
                                        phase: 'before',
                                      })
                                    }
                                    className="px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 text-[11px] font-bold cursor-pointer"
                                  >
                                    + Tomar ANTES
                                  </button>
                                )}
                              </div>
                            )}
                          </div>

                          {/* DESPUÉS Panel */}
                          <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-2.5 space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-extrabold">
                                DESPUÉS
                              </span>
                              {step.afterCapturedAtIso && (
                                <span className="text-[10px] text-slate-500 font-mono-tabular">
                                  {formatShortTime(step.afterCapturedAtIso)}
                                </span>
                              )}
                            </div>

                            {afterImg ? (
                              <div className="relative rounded-lg overflow-hidden bg-slate-900 aspect-[4/3]">
                                <img
                                  src={afterImg}
                                  alt={`Después #${idx + 1}`}
                                  onClick={() =>
                                    setCompareModal({
                                      stepLabel: step.label,
                                      instructions: step.instructions,
                                      beforeImg,
                                      afterImg,
                                      resultNotes: draftNote,
                                    })
                                  }
                                  className="w-full h-full object-cover cursor-pointer"
                                />
                                {canExecuteSelected && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onLaunchCameraForStep({
                                        checklistId: selectedRun.id,
                                        checklistTitle: selectedRun.title,
                                        stepId: step.id,
                                        stepLabel: step.label,
                                        phase: 'after',
                                      })
                                    }
                                    className="absolute bottom-1.5 right-1.5 px-2.5 py-1 rounded-lg bg-slate-950/80 text-white text-[10px] font-bold hover:bg-slate-900 cursor-pointer"
                                  >
                                    Retomar DESPUÉS
                                  </button>
                                )}
                              </div>
                            ) : canExecuteSelected ? (
                              <button
                                type="button"
                                onClick={() =>
                                  onLaunchCameraForStep({
                                    checklistId: selectedRun.id,
                                    checklistTitle: selectedRun.title,
                                    stepId: step.id,
                                    stepLabel: step.label,
                                    phase: 'after',
                                  })
                                }
                                className="w-full aspect-[4/3] rounded-lg border-2 border-dashed border-emerald-400 bg-emerald-50 hover:bg-emerald-100 flex flex-col items-center justify-center gap-1.5 text-emerald-800 transition-colors cursor-pointer"
                              >
                                <Camera className="w-6 h-6" />
                                <span className="text-xs font-extrabold">
                                  Tomar foto DESPUÉS
                                </span>
                                <span className="text-[10px] text-emerald-700">
                                  Al tomarla regresas aquí
                                </span>
                              </button>
                            ) : (
                              <div className="aspect-[4/3] rounded-lg border border-dashed border-slate-200 flex items-center justify-center text-[11px] text-slate-400">
                                Sin foto DESPUÉS
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Compare Fullscreen Link if both photos exist */}
                        {beforeImg && afterImg && (
                          <button
                            type="button"
                            onClick={() =>
                              setCompareModal({
                                stepLabel: step.label,
                                instructions: step.instructions,
                                beforeImg,
                                afterImg,
                                resultNotes: draftNote,
                              })
                            }
                            className="inline-flex items-center gap-1.5 text-[11px] font-bold text-blue-700 hover:underline cursor-pointer"
                          >
                            <span>Ver comparativa Antes</span>
                            <ArrowRight className="w-3 h-3" />
                            <span>Después en grande</span>
                          </button>
                        )}

                        {/* Execution Note + Voice Dictation */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <label className="text-[11px] font-semibold text-slate-600">
                              Nota de ejecución (qué se corrigió)
                            </label>
                            {savingStepId === step.id && (
                              <span className="text-[10px] font-bold text-blue-600">
                                Guardando...
                              </span>
                            )}
                          </div>
                          <div className="flex items-start gap-2">
                            <textarea
                              rows={2}
                              disabled={!canExecuteSelected}
                              value={draftNote}
                              onChange={(e) =>
                                setNoteDrafts((prev) => ({...prev, [step.id]: e.target.value}))
                              }
                              onBlur={() => {
                                if (
                                  canExecuteSelected &&
                                  draftNote !== (step.resultNotes ?? '')
                                ) {
                                  commitStepNotes(selectedRun, step, draftNote);
                                }
                              }}
                              placeholder="Escribe o dicta cómo quedó resuelta esta tarea..."
                              className="flex-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-600 disabled:bg-slate-50 resize-none"
                            />
                            {canExecuteSelected && (
                              <VoiceDictationButton
                                compact={false}
                                label="Dictar"
                                onTranscript={(spoken) => {
                                  const merged = appendDictatedText(draftNote, spoken);
                                  setNoteDrafts((prev) => ({...prev, [step.id]: merged}));
                                  commitStepNotes(selectedRun, step, merged);
                                }}
                              />
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Assignee Finalize & Send for Review Card */}
                {canExecuteSelected && (
                  <div className="bg-white rounded-2xl border-2 border-emerald-300 p-4 shadow-sm space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-extrabold text-slate-900">
                          ¿Terminaste las evidencias del DESPUÉS?
                        </p>
                        <p className="text-xs text-slate-600">
                          Llevas <strong>{afterCapturedCount}</strong> de{' '}
                          <strong>{selectedRun.steps.length}</strong> fotos del DESPUÉS. Al finalizar,{' '}
                          <strong>{selectedRun.authorName}</strong> recibirá una notificación en su cámara para revisar tu trabajo.
                        </p>
                      </div>

                      {!confirmEarlySubmit && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => {
                            if (missingAfterCount > 0) {
                              setConfirmEarlySubmit(true);
                            } else {
                              handleSubmitForReview(selectedRun);
                            }
                          }}
                          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold shadow-xs cursor-pointer disabled:opacity-50"
                        >
                          <Send className="w-4 h-4" />
                          <span>
                            {saving
                              ? 'Enviando...'
                              : 'Finalizar y enviar para revisión'}
                          </span>
                        </button>
                      )}
                    </div>

                    {confirmEarlySubmit && (
                      <div className="rounded-xl bg-amber-50 border border-amber-300 p-3 flex flex-wrap items-center justify-between gap-2.5">
                        <p className="text-xs text-amber-950 font-medium">
                          Aún faltan <strong>{missingAfterCount}</strong> foto
                          {missingAfterCount === 1 ? '' : 's'} del DESPUÉS. ¿Quieres enviarlo así para revisión?
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmEarlySubmit(false)}
                            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
                          >
                            Seguir tomando fotos
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleSubmitForReview(selectedRun)}
                            className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                          >
                            Sí, enviar a revisión
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Full-Screen Before vs. After Comparison Lightbox */}
      {compareModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-4"
          onClick={() => setCompareModal(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-3xl w-full overflow-hidden shadow-2xl border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 truncate">
                Antes y Después · {compareModal.stepLabel}
              </h3>
              <button
                type="button"
                onClick={() => setCompareModal(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-950">
              <div className="space-y-2">
                <span className="inline-block px-2 py-0.5 rounded bg-amber-500 text-slate-950 text-xs font-extrabold">
                  ANTES
                </span>
                {compareModal.beforeImg ? (
                  <img
                    src={compareModal.beforeImg}
                    alt="Antes"
                    className="w-full max-h-[55vh] object-contain rounded-xl bg-black"
                  />
                ) : (
                  <div className="h-48 rounded-xl border border-slate-700 flex items-center justify-center text-xs text-slate-400">
                    Sin foto Antes
                  </div>
                )}
              </div>
              <div className="space-y-2">
                <span className="inline-block px-2 py-0.5 rounded bg-emerald-600 text-white text-xs font-extrabold">
                  DESPUÉS
                </span>
                {compareModal.afterImg ? (
                  <img
                    src={compareModal.afterImg}
                    alt="Después"
                    className="w-full max-h-[55vh] object-contain rounded-xl bg-black"
                  />
                ) : (
                  <div className="h-48 rounded-xl border border-slate-700 flex items-center justify-center text-xs text-slate-400">
                    Sin foto Después
                  </div>
                )}
              </div>
            </div>
            {compareModal.resultNotes && (
              <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 text-xs text-slate-700">
                <strong>Reporte:</strong> {compareModal.resultNotes}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
