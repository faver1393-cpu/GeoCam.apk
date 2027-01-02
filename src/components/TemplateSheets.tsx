import React, {useRef, useState} from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Ban,
  ChevronLeft,
  ChevronRight,
  Compass,
  CopyPlus,
  Lock,
  Palette,
  Plus,
  RotateCcw,
  Save,
  Search,
  Share2,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_WATERMARK_SECTION_ORDER,
  PRESET_ORDERED_IDS,
  TEMPLATE_PRESETS,
  type CorporateProfile,
  type PhotoCodePositionOption,
  type StampBgStyleOption,
  type StampCompactScaleOption,
  type StampFontScaleOption,
  type StampPositionOption,
  type TelemetrySnapshot,
  type TemplateCategory,
  type TemplatePresetId,
  type WatermarkSectionKey,
  type WatermarkTemplate,
} from '../types/geocam';
import {formatSpanishDateParts} from '../lib/telemetry';
import {
  BusinessCardFooterBar,
  getDefaultBrandLogo,
  isCorporateBrandTemplate,
  LiveWatermarkHud,
} from './LiveWatermarkHud';
import {AndroidSafeInput} from './AndroidSafeInput';

interface TemplateSheetsProps {
  mode: 'closed' | 'catalog' | 'editor' | 'business_card';
  onChangeMode: (mode: 'closed' | 'catalog' | 'editor' | 'business_card') => void;
  template: WatermarkTemplate;
  onChangeTemplate: (next: WatermarkTemplate) => void;
  savedTemplates: WatermarkTemplate[];
  onSaveAsNewTemplate: (tpl: WatermarkTemplate, customName: string) => void;
  onDeleteSavedTemplate: (customTemplateId: string) => void;
  telemetry: TelemetrySnapshot;
  authorName: string;
  projectName: string;
  previewCode: string;
  corporateProfile?: CorporateProfile;
  userPhotoUrl?: string;
  onShareTemplate: () => void;
}

const SINGLE_COLOR_SWATCHES: Array<{hex: string; name: string}> = [
  {hex: '#CD3033', name: 'Rojo Carmesí'},
  {hex: '#B11E5B', name: 'Magenta Intenso'},
  {hex: '#8DC7C1', name: 'Menta Turquesa'},
  {hex: '#664F3F', name: 'Café Tostado'},
  {hex: '#CCA062', name: 'Arena Dorada'},
  {hex: '#D0708E', name: 'Rosa Suave'},
  {hex: '#F59E0B', name: 'Ámbar'},
  {hex: '#10B981', name: 'Esmeralda'},
  {hex: '#1D4ED8', name: 'Azul'},
  {hex: '#0EA5E9', name: 'Celeste'},
  {hex: '#FACC15', name: 'Amarillo'},
  {hex: '#FFFFFF', name: 'Blanco'},
];

const MIXED_COLOR_SWATCHES: Array<{primary: string; secondary: string; name: string}> = [
  {primary: '#B11E5B', secondary: '#8DC7C1', name: 'Magenta + Menta'},
  {primary: '#CD3033', secondary: '#664F3F', name: 'Rojo + Café'},
  {primary: '#8DC7C1', secondary: '#664F3F', name: 'Menta + Café'},
  {primary: '#B11E5B', secondary: '#D0708E', name: 'Magenta + Rosa'},
  {primary: '#CD3033', secondary: '#CCA062', name: 'Rojo + Dorado'},
  {primary: '#CD3033', secondary: '#B11E5B', name: 'Rojo + Magenta'},
  {primary: '#8DC7C1', secondary: '#CCA062', name: 'Menta + Dorado'},
  {primary: '#664F3F', secondary: '#8DC7C1', name: 'Café + Menta'},
];

const CATEGORY_TABS: Array<{id: TemplateCategory; label: string}> = [
  {id: 'all', label: 'Todas (17)'},
  {id: 'brands', label: 'Marcas (3)'},
  {id: 'construction', label: 'Obra y GPS'},
  {id: 'attendance', label: 'Asistencia'},
  {id: 'services', label: 'Servicios'},
  {id: 'logistics', label: 'Logística'},
  {id: 'custom_saved', label: 'Mis Plantillas'},
];

export const TemplateSheets: React.FC<TemplateSheetsProps> = ({
  mode,
  onChangeMode,
  template,
  onChangeTemplate,
  savedTemplates,
  onSaveAsNewTemplate,
  onDeleteSavedTemplate,
  telemetry,
  authorName,
  projectName,
  previewCode,
  corporateProfile,
  userPhotoUrl,
  onShareTemplate,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [activeCategory, setActiveCategory] = useState<TemplateCategory>('all');
  const [editorTray, setEditorTray] = useState<'none' | 'color' | 'order' | 'layout' | 'save_as'>('none');
  const [saveAsName, setSaveAsName] = useState('');
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldValue, setNewFieldValue] = useState('');

  const logoInputRef = useRef<HTMLInputElement>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const cardLogoInputRef = useRef<HTMLInputElement>(null);

  if (mode === 'closed') return null;

  const update = (patch: Partial<WatermarkTemplate>) => {
    onChangeTemplate({...template, ...patch});
  };

  const handleImageUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    cb: (dataUrl: string) => void,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') cb(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const nowParts = formatSpanishDateParts(
    new Date(telemetry.networkTimeIso || telemetry.deviceTimeIso || Date.now()),
    template.timeFormat24h,
  );

  // 1. Sub-Editor: Tarjeta de Visita Corporativa
  if (mode === 'business_card') {
    const bc = template.businessCard;
    const updateBc = (patch: Partial<typeof bc>) => update({businessCard: {...bc, ...patch}});
    const isBrand = isCorporateBrandTemplate(template.id);

    return (
      <div className="fixed inset-0 z-50 bg-white safe-area-shell flex flex-col">
        <header className="h-14 px-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={() => onChangeMode('editor')}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-700 cursor-pointer"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
          <h2 className="text-base font-bold text-slate-900">Tarjeta de Visita</h2>
          <button
            type="button"
            onClick={() => {
              updateBc({enabled: true});
              onChangeMode('editor');
            }}
            className="px-4 py-1.5 rounded-lg bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 cursor-pointer"
          >
            Hecho
          </button>
        </header>

        <div className="flex-1 overflow-y-auto max-w-xl w-full mx-auto p-4 space-y-5">
          {/* Live 1:1 Preview matching the captured photo + white footer */}
          <div className="rounded-2xl overflow-hidden border border-slate-200 shadow-sm bg-slate-900">
            <div className="p-3.5 bg-gradient-to-br from-slate-700 via-slate-800 to-slate-900">
              <LiveWatermarkHud
                template={template}
                telemetry={telemetry}
                authorName={authorName}
                projectName={projectName}
                previewCode={previewCode}
                compact
              />
            </div>
            <BusinessCardFooterBar
              template={{...template, businessCard: {...bc, enabled: true}}}
              authorName={authorName}
              projectName={projectName}
              userPhotoUrl={userPhotoUrl}
            />
          </div>

          <input
            ref={avatarInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => handleImageUpload(e, (url) => updateBc({avatarDataUrl: url}))}
          />
          <input
            ref={cardLogoInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => handleImageUpload(e, (url) => updateBc({logoDataUrl: url}))}
          />

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl bg-white">
            <div className="flex items-center justify-between px-4 py-3.5">
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bc.showAvatar}
                  onChange={(e) => updateBc({showAvatar: e.target.checked})}
                  className="w-5 h-5 accent-emerald-600 cursor-pointer"
                />
                <span className="text-sm font-medium text-slate-800">Foto / Avatar</span>
              </label>
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Subir foto</span>
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 px-4 py-3.5">
              <label className="flex items-center gap-3 shrink-0 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bc.showTitle}
                  onChange={(e) => updateBc({showTitle: e.target.checked})}
                  className="w-5 h-5 accent-emerald-600 cursor-pointer"
                />
                <span className="text-sm font-medium text-slate-800">Cargo / Título</span>
              </label>
              <AndroidSafeInput
                type="text"
                value={bc.title}
                onValueChange={(val) => updateBc({title: val})}
                placeholder="Ej. GD Distrito Montería"
                className="text-right text-sm text-slate-700 bg-transparent focus:outline-none border-b border-transparent focus:border-blue-600 min-w-0 flex-1"
              />
            </div>

            <div className="flex items-center justify-between gap-3 px-4 py-3.5">
              <label className="flex items-center gap-3 shrink-0 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bc.showSubtitle}
                  onChange={(e) => updateBc({showSubtitle: e.target.checked})}
                  className="w-5 h-5 accent-emerald-600 cursor-pointer"
                />
                <span className="text-sm font-medium text-slate-800">Nombre completo</span>
              </label>
              <AndroidSafeInput
                type="text"
                value={bc.subtitle}
                onValueChange={(val) => updateBc({subtitle: val})}
                placeholder="Ej. María Fernanda López"
                className="text-right text-sm text-slate-700 bg-transparent focus:outline-none border-b border-transparent focus:border-blue-600 min-w-0 flex-1"
              />
            </div>

            <div className="flex items-center justify-between gap-3 px-4 py-3.5">
              <label className="flex items-center gap-3 shrink-0 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bc.showPhone !== false}
                  onChange={(e) => updateBc({showPhone: e.target.checked})}
                  className="w-5 h-5 accent-emerald-600 cursor-pointer"
                />
                <span className="text-sm font-medium text-slate-800">Teléfono corporativo</span>
              </label>
              <AndroidSafeInput
                type="tel"
                value={bc.phone || ''}
                onValueChange={(val) => updateBc({phone: val, showPhone: true})}
                placeholder="+57 310 555 1234"
                className="text-right text-sm font-mono-tabular text-slate-700 bg-transparent focus:outline-none border-b border-transparent focus:border-blue-600 min-w-0 flex-1"
              />
            </div>

            <div className="flex items-center justify-between gap-3 px-4 py-3.5">
              <label className="flex items-center gap-3 shrink-0 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bc.showEmail !== false}
                  onChange={(e) => updateBc({showEmail: e.target.checked})}
                  className="w-5 h-5 accent-emerald-600 cursor-pointer"
                />
                <span className="text-sm font-medium text-slate-800">Correo corporativo</span>
              </label>
              <AndroidSafeInput
                type="email"
                value={bc.email || ''}
                onValueChange={(val) => updateBc({email: val, showEmail: true})}
                placeholder="correo@comercialallan.com"
                className="text-right text-sm text-slate-700 bg-transparent focus:outline-none border-b border-transparent focus:border-blue-600 min-w-0 flex-1"
              />
            </div>

            <div className="flex items-center justify-between px-4 py-3.5">
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bc.showLogo}
                  onChange={(e) => updateBc({showLogo: e.target.checked})}
                  className="w-5 h-5 accent-emerald-600 cursor-pointer"
                />
                <div>
                  <span className="text-sm font-medium text-slate-800 block">Logo de marca</span>
                  {isBrand && (
                    <span className="text-[11px] text-slate-500">
                      Automático según la plantilla ({template.name})
                    </span>
                  )}
                </div>
              </label>
              <div className="flex items-center gap-1.5">
                {isBrand && bc.logoDataUrl?.startsWith('data:image/') && (
                  <button
                    type="button"
                    onClick={() => updateBc({logoDataUrl: getDefaultBrandLogo(template.id)})}
                    className="px-2 py-1 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    Auto
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => cardLogoInputRef.current?.click()}
                  title="Subir logo personalizado"
                  className="w-8 h-8 rounded-full border border-slate-300 flex items-center justify-center text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 2. Editor Avanzado de Plantilla (Live WYSIWYG Preview + Custom Fields + 15 Switches + Layout/Save)
  if (mode === 'editor') {
    const addCustomField = () => {
      if (!newFieldLabel.trim() && !newFieldValue.trim()) return;
      const next = [
        ...(template.customFields || []),
        {
          id: `cf_${Date.now().toString(36)}`,
          label: newFieldLabel.trim() || 'Campo',
          value: newFieldValue.trim() || '-',
          enabled: true,
        },
      ];
      update({customFields: next});
      setNewFieldLabel('');
      setNewFieldValue('');
    };

    return (
      <div className="fixed inset-0 z-50 bg-slate-950/80 safe-area-shell flex flex-col justify-end">
        {/* Live WYSIWYG Watermark Preview Header (includes White Business Card Footer when enabled) */}
        <div className="px-4 py-3 bg-gradient-to-b from-slate-800 via-slate-900 to-slate-950 border-b border-white/10 max-h-[38vh] overflow-y-auto">
          <div className="max-w-xl mx-auto rounded-xl overflow-hidden border border-white/15 bg-slate-900/50">
            <div className="p-3">
              <LiveWatermarkHud
                template={template}
                telemetry={telemetry}
                authorName={authorName}
                projectName={projectName}
                previewCode={previewCode}
                compact
              />
            </div>
            {template.businessCard.enabled && (
              <BusinessCardFooterBar
                template={template}
                authorName={authorName}
                projectName={projectName}
                userPhotoUrl={userPhotoUrl}
                compact
                onClick={() => onChangeMode('business_card')}
              />
            )}
          </div>
        </div>

        {/* Bottom Sheet Body */}
        <div className="bg-white rounded-t-3xl max-h-[62vh] flex flex-col max-w-xl w-full mx-auto shadow-2xl">
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 truncate">
                Editar · {template.name}
              </h2>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                title="Restablecer valores de fábrica"
                onClick={() => {
                  const factory = TEMPLATE_PRESETS[template.id];
                  if (factory) {
                    onChangeTemplate({
                      ...factory,
                      businessCard: {
                        ...factory.businessCard,
                        title: corporateProfile?.title || factory.businessCard.title,
                        subtitle: corporateProfile?.fullName || factory.businessCard.subtitle,
                        phone: corporateProfile?.phone || '',
                        email: corporateProfile?.email || '',
                        avatarDataUrl: corporateProfile?.avatarDataUrl || '',
                      },
                    });
                  }
                }}
                className="p-2 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onShareTemplate}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 text-xs font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Compartir</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeMode('closed')}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-500 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <input
            ref={logoInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) =>
              handleImageUpload(e, (url) => update({showLogo: true, logoDataUrl: url}))
            }
          />

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 px-5">
            {/* Primary Editable Heading & Template-Specific Controls */}
            <div className="py-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider shrink-0">
                  Título principal
                </span>
                <AndroidSafeInput
                  type="text"
                  value={template.customTitle}
                  onValueChange={(val) => update({customTitle: val})}
                  placeholder="Título del sello"
                  className="text-right text-sm font-semibold text-slate-900 bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-200 min-w-0 flex-1 max-w-[240px]"
                />
              </div>

              {(template.id === 'juan_valdez' ||
                template.id === 'popsy' ||
                template.id === 'popsy_cookie_jaar' ||
                template.id === 'clock_in' ||
                template.id === 'cleaned_service' ||
                template.id === 'delivery_package' ||
                template.id === 'security_patrol' ||
                template.id === 'maintenance') && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wider shrink-0">
                    Etiqueta / Estado
                  </span>
                  <AndroidSafeInput
                    type="text"
                    value={
                      template.id === 'clock_in' ? template.attendanceBadge : template.badgeText
                    }
                    onValueChange={(val) =>
                      template.id === 'clock_in'
                        ? update({attendanceBadge: val})
                        : update({badgeText: val})
                    }
                    className="text-right text-sm font-semibold text-slate-900 bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-200 min-w-0 flex-1 max-w-[240px]"
                  />
                </div>
              )}

              {(template.id === 'cleaned_service' || template.id === 'inspection_rating') && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                    Estrellas ({template.serviceRating}/5)
                  </span>
                  <div className="flex gap-1">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => update({serviceRating: n})}
                        className={`text-lg leading-none cursor-pointer ${
                          n <= (template.serviceRating || 5) ? 'text-amber-400' : 'text-slate-300'
                        }`}
                      >
                        ★
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {(template.id === 'inspection_rating' || template.id === 'delivery_package') && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wider shrink-0">
                    Código / Guía / ID
                  </span>
                  <AndroidSafeInput
                    type="text"
                    value={template.referenceCode}
                    onValueChange={(val) => update({referenceCode: val})}
                    className="text-right text-xs font-mono-tabular font-bold text-slate-900 bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-200 max-w-[200px]"
                  />
                </div>
              )}

              {template.id === 'transport' && (
                <div className="grid grid-cols-2 gap-2.5">
                  <AndroidSafeInput
                    type="text"
                    value={template.truckPlate}
                    transformOnCommit={(v) => v.toUpperCase()}
                    onValueChange={(val) => update({truckPlate: val})}
                    placeholder="Placa Camión"
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-mono-tabular uppercase"
                  />
                  <AndroidSafeInput
                    type="text"
                    value={template.trailerPlate}
                    transformOnCommit={(v) => v.toUpperCase()}
                    onValueChange={(val) => update({trailerPlate: val})}
                    placeholder="Placa Remolque"
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-mono-tabular uppercase"
                  />
                </div>
              )}
            </div>

            {/* Unlimited Editable Custom Key-Value Fields */}
            <div className="py-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-blue-700 uppercase tracking-wider">
                  Campos personalizados ({(template.customFields || []).length})
                </span>
              </div>

              {(template.customFields || []).map((field) => (
                <div key={field.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={field.enabled}
                    onChange={(e) =>
                      update({
                        customFields: template.customFields.map((f) =>
                          f.id === field.id ? {...f, enabled: e.target.checked} : f,
                        ),
                      })
                    }
                    className="w-4 h-4 accent-emerald-600 shrink-0 cursor-pointer"
                  />
                  <AndroidSafeInput
                    type="text"
                    value={field.label}
                    onValueChange={(val) =>
                      update({
                        customFields: template.customFields.map((f) =>
                          f.id === field.id ? {...f, label: val} : f,
                        ),
                      })
                    }
                    placeholder="Etiqueta"
                    className="w-28 rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-semibold text-slate-700"
                  />
                  <AndroidSafeInput
                    type="text"
                    value={field.value}
                    onValueChange={(val) =>
                      update({
                        customFields: template.customFields.map((f) =>
                          f.id === field.id ? {...f, value: val} : f,
                        ),
                      })
                    }
                    placeholder="Valor"
                    className="flex-1 min-w-0 rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      update({
                        customFields: template.customFields.filter((f) => f.id !== field.id),
                      })
                    }
                    className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}

              <div className="flex items-center gap-2 pt-1">
                <AndroidSafeInput
                  type="text"
                  value={newFieldLabel}
                  debounceMs={0}
                  onValueChange={(val) => setNewFieldLabel(val)}
                  placeholder="Nuevo campo (ej. Cliente)"
                  className="w-32 rounded-lg border border-dashed border-slate-300 px-2.5 py-1.5 text-xs"
                />
                <AndroidSafeInput
                  type="text"
                  value={newFieldValue}
                  debounceMs={0}
                  onValueChange={(val) => setNewFieldValue(val)}
                  onKeyDown={(e) => e.key === 'Enter' && addCustomField()}
                  placeholder="Valor (ej. Constructora XYZ)"
                  className="flex-1 min-w-0 rounded-lg border border-dashed border-slate-300 px-2.5 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={addCustomField}
                  className="px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 text-xs font-bold shrink-0 cursor-pointer"
                >
                  + Añadir
                </button>
              </div>
            </div>

            {/* 1. Logo */}
            <div className="py-3 flex items-center justify-between gap-3">
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={template.showLogo}
                  onChange={(e) => update({showLogo: e.target.checked})}
                  className="w-5 h-5 accent-emerald-600 cursor-pointer"
                />
                <span className="text-sm font-medium text-slate-800">Logo</span>
              </label>
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
              >
                {template.logoDataUrl ? 'Cambiar logo' : '+ Subir imagen'}
              </button>
            </div>

            {/* 2. Empresa */}
            <div className="py-3 flex items-center justify-between gap-3">
              <label className="flex items-center gap-3 shrink-0 cursor-pointer">
                <input
                  type="checkbox"
                  checked={template.showCompany}
                  onChange={(e) => update({showCompany: e.target.checked})}
                  className="w-5 h-5 accent-emerald-600 cursor-pointer"
                />
                <span className="text-sm font-medium text-slate-800">Empresa</span>
              </label>
              <AndroidSafeInput
                type="text"
                value={template.companyName}
                onValueChange={(val) => update({companyName: val, showCompany: true})}
                placeholder="Nombre de empresa"
                className="text-right text-sm text-slate-700 bg-transparent focus:outline-none min-w-0 flex-1"
              />
            </div>

            {/* 3. Nombre */}
            <div className="py-3 flex items-center justify-between gap-3">
              <label className="flex items-center gap-3 shrink-0 cursor-pointer">
                <input
                  type="checkbox"
                  checked={template.showPersonName}
                  onChange={(e) => update({showPersonName: e.target.checked})}
                  className="w-5 h-5 accent-emerald-600 cursor-pointer"
                />
                <span className="text-sm font-medium text-slate-800">Nombre</span>
              </label>
              <AndroidSafeInput
                type="text"
                value={template.personName}
                onValueChange={(val) => update({personName: val, showPersonName: true})}
                placeholder="Inspector / Técnico"
                className="text-right text-sm text-slate-700 bg-transparent focus:outline-none min-w-0 flex-1"
              />
            </div>

            {/* 4. Tarjeta de Visita */}
            <div className="py-3 flex items-center justify-between gap-3">
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={template.businessCard.enabled}
                  onChange={(e) =>
                    update({businessCard: {...template.businessCard, enabled: e.target.checked}})
                  }
                  className="w-5 h-5 accent-emerald-600 cursor-pointer"
                />
                <span className="text-sm font-medium text-slate-800">Tarjeta de Visita</span>
              </label>
              <button
                type="button"
                onClick={() => onChangeMode('business_card')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 cursor-pointer"
              >
                <span>Configurar</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* 5. Nota Estilizada */}
            <div className="py-3 flex items-center justify-between gap-3">
              <label className="flex items-center gap-3 shrink-0 cursor-pointer">
                <input
                  type="checkbox"
                  checked={template.showStylizedNote}
                  onChange={(e) => update({showStylizedNote: e.target.checked})}
                  className="w-5 h-5 accent-emerald-600 cursor-pointer"
                />
                <span className="text-sm font-medium text-slate-800">Nota Estilizada</span>
              </label>
              <AndroidSafeInput
                type="text"
                value={template.stylizedNoteTitle}
                onValueChange={(val) => update({stylizedNoteTitle: val, showStylizedNote: true})}
                placeholder="Cinta destacada"
                className="text-right text-sm text-slate-700 bg-transparent focus:outline-none min-w-0 flex-1"
              />
            </div>

            {/* 6. Hora (Obligatorio) */}
            <div className="py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <input
                  type="checkbox"
                  checked={true}
                  disabled
                  readOnly
                  className="w-5 h-5 accent-emerald-600 opacity-85 cursor-not-allowed shrink-0"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-medium text-slate-800 truncate">
                      Hora: {nowParts.dateStr} {nowParts.timeStr}
                    </span>
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-700 shrink-0">
                      <Lock className="w-2.5 h-2.5" />
                      Obligatorio
                    </span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => update({timeFormat24h: !template.timeFormat24h})}
                className="text-xs font-mono-tabular font-semibold text-blue-700 shrink-0 cursor-pointer"
              >
                {template.timeFormat24h ? '24h' : '12h'}
              </button>
            </div>

            {/* 7. Ubicación, Dirección y Código Postal (Obligatorio · GPS no editable) */}
            <div className="py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <input
                  type="checkbox"
                  checked={true}
                  disabled
                  readOnly
                  className="w-5 h-5 accent-emerald-600 opacity-85 shrink-0 cursor-not-allowed"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-medium text-slate-800 truncate">
                      Ubicación, Dirección y CP
                    </span>
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-700 shrink-0">
                      <Lock className="w-2.5 h-2.5" />
                      Obligatorio
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 truncate mt-0.5">
                    {telemetry.address || 'Automática por GPS (tiempo real 5–10 m)'}
                    {telemetry.postalCode ? ` · CP ${telemetry.postalCode}` : ''}
                  </p>
                </div>
              </div>
            </div>

            {/* 8. Coordenadas */}
            <div className="py-3 flex items-center justify-between gap-3">
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={template.showCoordinates}
                  onChange={(e) => update({showCoordinates: e.target.checked})}
                  className="w-5 h-5 accent-emerald-600 cursor-pointer"
                />
                <span className="text-sm font-medium text-slate-800">Coordenadas (Lat/Long)</span>
              </label>
              <button
                type="button"
                onClick={() =>
                  update({coordFormat: template.coordFormat === 'decimal' ? 'dms' : 'decimal'})
                }
                className="text-xs font-mono-tabular font-semibold text-blue-700 cursor-pointer"
              >
                {template.coordFormat === 'decimal' ? 'Decimal' : 'DMS'}
              </button>
            </div>

            {/* 9. Clima (Obligatorio) */}
            <div className="py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <input
                  type="checkbox"
                  checked={true}
                  disabled
                  readOnly
                  className="w-5 h-5 accent-emerald-600 opacity-85 cursor-not-allowed"
                />
                <span className="text-sm font-medium text-slate-800">Estado del Clima</span>
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-700">
                  <Lock className="w-2.5 h-2.5" />
                  Obligatorio
                </span>
              </div>
              <span className="text-xs text-slate-500">{telemetry.weather || 'Automático'}</span>
            </div>

            {/* 10. Mapa */}
            <label className="py-3 flex items-center justify-between gap-3 cursor-pointer">
              <span className="flex items-center gap-3">
                <input
                  type="checkbox"
                  checked={template.showMiniMap}
                  onChange={(e) => update({showMiniMap: e.target.checked})}
                  className="w-5 h-5 accent-emerald-600 cursor-pointer"
                />
                <span className="text-sm font-medium text-slate-800">Mini-Mapa en foto</span>
              </span>
            </label>

            {/* 11. Altitud */}
            <label className="py-3 flex items-center justify-between gap-3 cursor-pointer">
              <span className="flex items-center gap-3">
                <input
                  type="checkbox"
                  checked={template.showAltitude}
                  onChange={(e) => update({showAltitude: e.target.checked})}
                  className="w-5 h-5 accent-emerald-600 cursor-pointer"
                />
                <span className="text-sm font-medium text-slate-800">Altitud</span>
              </span>
              <span className="text-xs font-mono-tabular text-slate-500">
                {telemetry.altitudeM !== null ? `${Math.round(telemetry.altitudeM)} m` : '-- m'}
              </span>
            </label>

            {/* 12. Brújula */}
            <label className="py-3 flex items-center justify-between gap-3 cursor-pointer">
              <span className="flex items-center gap-3">
                <input
                  type="checkbox"
                  checked={template.showCompass}
                  onChange={(e) => update({showCompass: e.target.checked})}
                  className="w-5 h-5 accent-emerald-600 cursor-pointer"
                />
                <span className="text-sm font-medium text-slate-800">Brújula y Azimut</span>
              </span>
              <Compass className="w-4 h-4 text-slate-400" />
            </label>

            {/* 13. Etiquetas */}
            <div className="py-3 flex items-center justify-between gap-3">
              <label className="flex items-center gap-3 shrink-0 cursor-pointer">
                <input
                  type="checkbox"
                  checked={template.showTags}
                  onChange={(e) => update({showTags: e.target.checked})}
                  className="w-5 h-5 accent-emerald-600 cursor-pointer"
                />
                <span className="text-sm font-medium text-slate-800">Etiquetas</span>
              </label>
              <AndroidSafeInput
                type="text"
                value={template.tags.join(', ')}
                debounceMs={250}
                onValueChange={(val) =>
                  update({
                    showTags: true,
                    tags: val
                      .split(',')
                      .map((t) => t.trim())
                      .filter(Boolean)
                      .slice(0, 8),
                  })
                }
                placeholder="obra, avance, entrega"
                className="text-right text-sm text-slate-700 bg-transparent focus:outline-none min-w-0 flex-1"
              />
            </div>

            {/* 14. Código de foto antifraude (Obligatorio + Selector Lateral Izq / Lateral Der / Abajo) */}
            <div className="py-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <input
                    type="checkbox"
                    checked={true}
                    disabled
                    readOnly
                    className="w-5 h-5 accent-emerald-600 opacity-85 cursor-not-allowed shrink-0"
                  />
                  <span className="text-sm font-medium text-slate-800 truncate">
                    Código de verificación
                  </span>
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-700 shrink-0">
                    <Lock className="w-2.5 h-2.5" />
                    Obligatorio
                  </span>
                </div>
              </div>
              <div className="pl-8 flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-500">Ubicación del código:</span>
                <div className="flex gap-1">
                  {(
                    [
                      {id: 'right', label: 'Lateral Der'},
                      {id: 'left', label: 'Lateral Izq'},
                      {id: 'bottom', label: 'Abajo'},
                    ] as Array<{id: PhotoCodePositionOption; label: string}>
                  ).map((posOpt) => {
                    const active = (template.photoCodePosition || 'right') === posOpt.id;
                    return (
                      <button
                        key={posOpt.id}
                        type="button"
                        onClick={() => update({photoCodePosition: posOpt.id})}
                        className={`px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                          active
                            ? 'bg-blue-700 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {posOpt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* 15. Nota */}
            <div className="py-3 flex items-center justify-between gap-3">
              <label className="flex items-center gap-3 shrink-0 cursor-pointer">
                <input
                  type="checkbox"
                  checked={template.showNote}
                  onChange={(e) => update({showNote: e.target.checked})}
                  className="w-5 h-5 accent-emerald-600 cursor-pointer"
                />
                <span className="text-sm font-medium text-slate-800">Nota</span>
              </label>
              <AndroidSafeInput
                type="text"
                value={template.noteText}
                onValueChange={(val) => update({noteText: val, showNote: true})}
                placeholder="Observaciones de campo..."
                className="text-right text-sm text-slate-700 bg-transparent focus:outline-none min-w-0 flex-1"
              />
            </div>
          </div>

          {/* Expandable Trays: Color (Individual + Mezclados sin nombres de marca) / Layout Style / Save As */}
          {editorTray === 'color' && (
            <div className="px-5 py-3 border-t border-slate-100 space-y-2.5 bg-slate-50">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                    Colores individuales
                  </span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {SINGLE_COLOR_SWATCHES.map((c) => {
                    const active =
                      !template.secondaryAccentColor &&
                      template.accentColor.toUpperCase() === c.hex.toUpperCase();
                    return (
                      <button
                        key={c.hex}
                        type="button"
                        title={c.name}
                        onClick={() => update({accentColor: c.hex, secondaryAccentColor: ''})}
                        className={`w-7 h-7 rounded-full border-2 cursor-pointer transition-transform ${
                          active ? 'border-slate-900 scale-110 ring-2 ring-blue-500/40' : 'border-slate-300'
                        }`}
                        style={{backgroundColor: c.hex}}
                        aria-label={c.name}
                      />
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5 pt-1.5 border-t border-slate-200/80">
                <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block">
                  Combinaciones (2 colores)
                </span>
                <div className="flex items-center gap-2 flex-wrap">
                  {MIXED_COLOR_SWATCHES.map((m) => {
                    const active =
                      template.accentColor.toUpperCase() === m.primary.toUpperCase() &&
                      (template.secondaryAccentColor || '').toUpperCase() ===
                        m.secondary.toUpperCase();
                    return (
                      <button
                        key={`${m.primary}_${m.secondary}`}
                        type="button"
                        title={m.name}
                        onClick={() =>
                          update({accentColor: m.primary, secondaryAccentColor: m.secondary})
                        }
                        className={`w-8 h-8 rounded-full border-2 cursor-pointer transition-transform ${
                          active
                            ? 'border-slate-900 scale-110 ring-2 ring-blue-500/40'
                            : 'border-slate-300 hover:scale-105'
                        }`}
                        style={{
                          backgroundImage: `linear-gradient(135deg, ${m.primary} 0%, ${m.primary} 50%, ${m.secondary} 50%, ${m.secondary} 100%)`,
                        }}
                        aria-label={m.name}
                      />
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {editorTray === 'order' &&
            (() => {
              const SECTION_LABELS: Record<WatermarkSectionKey, string> = {
                place: 'Lugar / Punto de Venta',
                time: 'Hora y Fecha',
                location: 'Ubicación y Dirección GPS',
                postal: 'Código Postal y Plus',
                company: 'Empresa y Campos',
                weather: 'Estado del Clima',
              };
              const currentOrder: WatermarkSectionKey[] = (() => {
                const raw = Array.isArray(template.sectionOrder) ? template.sectionOrder : [];
                const list: WatermarkSectionKey[] = [...raw];
                for (const k of DEFAULT_WATERMARK_SECTION_ORDER) {
                  if (!list.includes(k)) list.push(k);
                }
                return list;
              })();

              const moveSection = (idx: number, delta: -1 | 1) => {
                const target = idx + delta;
                if (target < 0 || target >= currentOrder.length) return;
                const next = [...currentOrder];
                const [item] = next.splice(idx, 1);
                next.splice(target, 0, item);
                update({sectionOrder: next});
              };

              return (
                <div className="px-5 py-3 border-t border-slate-100 space-y-2.5 bg-slate-50 text-xs max-h-64 overflow-y-auto">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-700">
                      Orden de apartados (Arriba / Abajo)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        update({
                          sectionOrder: [...DEFAULT_WATERMARK_SECTION_ORDER],
                          photoCodePosition: 'right',
                        })
                      }
                      className="text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
                    >
                      Restablecer
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    {currentOrder.map((key, idx) => (
                      <div
                        key={key}
                        className="flex items-center justify-between gap-2 rounded-lg bg-white border border-slate-200 px-2.5 py-1.5"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-4 h-4 rounded-full bg-slate-100 text-[10px] font-bold text-slate-600 flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <span className="font-semibold text-slate-800 truncate">
                            {SECTION_LABELS[key]}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveSection(idx, -1)}
                            aria-label={`Subir ${SECTION_LABELS[key]}`}
                            className="p-1 rounded bg-slate-100 text-slate-700 hover:bg-blue-100 hover:text-blue-700 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === currentOrder.length - 1}
                            onClick={() => moveSection(idx, 1)}
                            aria-label={`Bajar ${SECTION_LABELS[key]}`}
                            className="p-1 rounded bg-slate-100 text-slate-700 hover:bg-blue-100 hover:text-blue-700 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/80">
                    <span className="font-semibold text-slate-600">Código de foto</span>
                    <div className="flex gap-1">
                      {(
                        [
                          {id: 'right', label: 'Lateral Der'},
                          {id: 'left', label: 'Lateral Izq'},
                          {id: 'bottom', label: 'Abajo'},
                        ] as Array<{id: PhotoCodePositionOption; label: string}>
                      ).map((posOpt) => (
                        <button
                          key={posOpt.id}
                          type="button"
                          onClick={() => update({photoCodePosition: posOpt.id})}
                          className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                            (template.photoCodePosition || 'right') === posOpt.id
                              ? 'bg-blue-700 text-white'
                              : 'bg-white border border-slate-200 text-slate-700'
                          }`}
                        >
                          {posOpt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })()}

          {editorTray === 'layout' && (
            <div className="px-5 py-3 border-t border-slate-100 space-y-3 bg-slate-50 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-600">Fondo</span>
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      {id: 'translucent', label: 'Traslúcido'},
                      {id: 'scrim', label: 'Degradado'},
                      {id: 'dark_card', label: 'Oscuro'},
                      {id: 'light_card', label: 'Claro'},
                      {id: 'transparent', label: 'Sin fondo'},
                    ] as Array<{id: StampBgStyleOption; label: string}>
                  ).map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => update({bgStyle: o.id})}
                      className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                        template.bgStyle === o.id
                          ? 'bg-blue-700 text-white'
                          : 'bg-white border border-slate-200 text-slate-700'
                      }`}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Opacidad / Traslucidez slider */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-600">Traslucidez / Opacidad</span>
                  <span className="font-mono-tabular font-bold text-blue-700">
                    {Math.round((template.opacity ?? 0.74) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={30}
                  max={100}
                  step={2}
                  value={Math.round((template.opacity ?? 0.74) * 100)}
                  onChange={(e) => update({opacity: Number(e.target.value) / 100})}
                  className="w-full accent-blue-700 cursor-pointer"
                />
              </div>

              {/* Tamaño compacto del sello y logo */}
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-600">Tamaño sello y logo</span>
                <div className="flex gap-1">
                  {(
                    [
                      {id: 'xs', label: 'Mini'},
                      {id: 'sm', label: 'Compacto'},
                      {id: 'md', label: 'Estándar'},
                    ] as Array<{id: StampCompactScaleOption; label: string}>
                  ).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => update({compactScale: s.id})}
                      className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                        (template.compactScale || 'sm') === s.id
                          ? 'bg-blue-700 text-white'
                          : 'bg-white border border-slate-200 text-slate-700'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Sincronía adaptativa con la imagen */}
              <label className="flex items-center justify-between gap-2 pt-0.5 cursor-pointer">
                <div>
                  <span className="font-semibold text-slate-700 block">
                    Sincronía automática con la foto
                  </span>
                  <span className="text-[10px] text-slate-500">
                    Adapta el tono y contraste traslúcido a la luz de la imagen sin taparla.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={template.adaptiveSync !== false}
                  onChange={(e) => update({adaptiveSync: e.target.checked})}
                  className="w-4 h-4 accent-emerald-600 cursor-pointer shrink-0"
                />
              </label>

              <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/70">
                <span className="font-semibold text-slate-600">Posición</span>
                <div className="flex gap-1">
                  {(
                    [
                      {id: 'bottom_left', label: 'Abajo Izq'},
                      {id: 'bottom_right', label: 'Abajo Der'},
                      {id: 'top_left', label: 'Arriba Izq'},
                      {id: 'top_right', label: 'Arriba Der'},
                    ] as Array<{id: StampPositionOption; label: string}>
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => update({position: p.id})}
                      className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                        template.position === p.id
                          ? 'bg-blue-700 text-white'
                          : 'bg-white border border-slate-200 text-slate-700'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-600">Tamaño texto</span>
                <div className="flex gap-1">
                  {(
                    [
                      {id: 'sm', label: 'Pequeño'},
                      {id: 'md', label: 'Normal'},
                      {id: 'lg', label: 'Grande'},
                    ] as Array<{id: StampFontScaleOption; label: string}>
                  ).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => update({fontScale: s.id})}
                      className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                        template.fontScale === s.id
                          ? 'bg-blue-700 text-white'
                          : 'bg-white border border-slate-200 text-slate-700'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {editorTray === 'save_as' && (
            <div className="px-5 py-3 border-t border-slate-100 bg-blue-50/70 flex items-center gap-2">
              <AndroidSafeInput
                type="text"
                value={saveAsName}
                debounceMs={0}
                onValueChange={(val) => setSaveAsName(val)}
                placeholder="Nombre para Mis Plantillas (ej. Obra Norte)"
                className="flex-1 rounded-lg bg-white border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:border-blue-600"
              />
              <button
                type="button"
                disabled={!saveAsName.trim()}
                onClick={() => {
                  onSaveAsNewTemplate(template, saveAsName.trim());
                  setSaveAsName('');
                  setEditorTray('none');
                }}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-blue-700 text-white text-xs font-bold disabled:opacity-45 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Guardar</span>
              </button>
            </div>
          )}

          {/* Footer Controls: Color | Orden | Estilo | Guardar Copia | Hecho */}
          <div className="p-3 border-t border-slate-200 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setEditorTray((t) => (t === 'color' ? 'none' : 'color'))}
              className={`inline-flex items-center gap-1 px-2.5 py-2.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                editorTray === 'color'
                  ? 'border-blue-600 bg-blue-50 text-blue-700'
                  : 'border-slate-200 text-slate-800 hover:bg-slate-50'
              }`}
            >
              <Palette className="w-3.5 h-3.5" />
              <span>Color</span>
            </button>

            <button
              type="button"
              onClick={() => setEditorTray((t) => (t === 'order' ? 'none' : 'order'))}
              className={`inline-flex items-center gap-1 px-2.5 py-2.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                editorTray === 'order'
                  ? 'border-blue-600 bg-blue-50 text-blue-700'
                  : 'border-slate-200 text-slate-800 hover:bg-slate-50'
              }`}
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              <span>Orden</span>
            </button>

            <button
              type="button"
              onClick={() => setEditorTray((t) => (t === 'layout' ? 'none' : 'layout'))}
              className={`inline-flex items-center gap-1 px-2.5 py-2.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                editorTray === 'layout'
                  ? 'border-blue-600 bg-blue-50 text-blue-700'
                  : 'border-slate-200 text-slate-800 hover:bg-slate-50'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Estilo</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSaveAsName(`${template.name} Pro`);
                setEditorTray((t) => (t === 'save_as' ? 'none' : 'save_as'));
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-2.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                editorTray === 'save_as'
                  ? 'border-blue-600 bg-blue-50 text-blue-700'
                  : 'border-slate-200 text-slate-800 hover:bg-slate-50'
              }`}
            >
              <CopyPlus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Guardar</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditorTray('none');
                onChangeMode('closed');
              }}
              className="flex-1 py-2.5 rounded-xl bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 cursor-pointer"
            >
              Hecho
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 3. Catálogo de 14 Plantillas Precargadas + Biblioteca "Mis Plantillas"
  const q = searchTerm.trim().toLowerCase();

  const visibleBuiltinIds: TemplatePresetId[] =
    activeCategory === 'custom_saved'
      ? []
      : PRESET_ORDERED_IDS.filter((id) => {
          const p = TEMPLATE_PRESETS[id];
          if (activeCategory !== 'all' && p.category !== activeCategory) return false;
          if (q && !`${p.name} ${p.customTitle} ${p.category}`.toLowerCase().includes(q)) {
            return false;
          }
          return true;
        });

  const visibleSaved =
    activeCategory === 'all' || activeCategory === 'custom_saved'
      ? savedTemplates.filter(
          (t) => !q || `${t.name} ${t.customTitle}`.toLowerCase().includes(q),
        )
      : [];

  const renderCardPreview = (preset: WatermarkTemplate) => {
    const id = preset.id;
    if (id === 'juan_valdez' || id === 'popsy' || id === 'popsy_cookie_jaar') {
      const isSplit = id === 'popsy_cookie_jaar';
      const underlineStyle: React.CSSProperties =
        isSplit && preset.secondaryAccentColor
          ? {
              backgroundImage: `linear-gradient(90deg, ${preset.accentColor} 0%, ${preset.accentColor} 50%, ${preset.secondaryAccentColor} 50%, ${preset.secondaryAccentColor} 100%)`,
            }
          : {backgroundColor: preset.accentColor};
      const verticalBarStyle: React.CSSProperties =
        isSplit && preset.secondaryAccentColor
          ? {
              backgroundImage: `linear-gradient(180deg, ${preset.accentColor} 0%, ${preset.accentColor} 50%, ${preset.secondaryAccentColor} 50%, ${preset.secondaryAccentColor} 100%)`,
            }
          : {backgroundColor: preset.accentColor};

      return (
        <div className="rounded-lg overflow-hidden border border-white/15 shadow-sm flex flex-col justify-between bg-slate-900/40 -m-0.5">
          {/* Top translucent over-photo stamp mini preview */}
          <div className="px-2 pt-1.5 pb-1 space-y-0.5">
            <div className="flex items-center gap-1.5">
              <span className="text-[13px] font-mono-tabular font-bold leading-none text-white">
                11:56
              </span>
              <span className="w-[2.5px] h-4 rounded-full shrink-0" style={verticalBarStyle} />
              <span className="text-[6.5px] text-white/90 leading-tight">
                27 dic
                <br />
                Dom
              </span>
            </div>
            <div className="rounded bg-slate-950/45 px-1 py-0.5 text-[6px] text-white/95 truncate">
              Empresa: {preset.companyName}
            </div>
          </div>
          {/* Miniature White Bottom Business Card Strip */}
          <div className="bg-white text-slate-900 px-1.5 py-1 flex items-center justify-between gap-1 border-t border-slate-200">
            <div className="flex items-center gap-1 min-w-0">
              <span className="w-3.5 h-3.5 rounded-full bg-slate-200 shrink-0" />
              <div className="min-w-0 leading-none">
                <div className="text-[6.5px] font-extrabold text-slate-900 truncate">Tarjeta</div>
                <div className="text-[5.5px] text-slate-500 truncate">Tel · Correo</div>
              </div>
            </div>
            <div className="flex flex-col items-center shrink-0 pl-1.5 border-l border-slate-200">
              {preset.logoDataUrl && (
                <img
                  src={preset.logoDataUrl}
                  alt={preset.name}
                  className="h-3 max-w-[46px] object-contain"
                />
              )}
              <div className="h-[2.5px] w-10 rounded-full mt-0.5" style={underlineStyle} />
            </div>
          </div>
        </div>
      );
    }
    if (id === 'work_record') {
      return (
        <div
          className="rounded border bg-slate-900/80 text-[8px] overflow-hidden"
          style={{borderColor: preset.accentColor}}
        >
          <div className="px-1.5 py-0.5 font-bold" style={{color: preset.accentColor}}>
            {preset.customTitle || 'Registro'}
          </div>
          <div className="border-t border-white/15 px-1.5 py-0.5 text-slate-200 truncate">
            Hora · 09:30 · Sitio A
          </div>
        </div>
      );
    }
    if (id === 'work_report') {
      return (
        <div className="rounded overflow-hidden text-[8px] bg-white/90 text-slate-900">
          <div
            className="px-1.5 py-0.5 font-bold text-white truncate"
            style={{backgroundColor: preset.accentColor}}
          >
            {preset.customTitle || 'Reporte de Obra'}
          </div>
          <div className="px-1.5 py-1 text-[7px] leading-tight">
            <div>Contenido · Inspección</div>
            <div>Área · Tramo Norte</div>
          </div>
        </div>
      );
    }
    if (id === 'cleaned_service') {
      return (
        <div>
          <div className="text-[9px] text-amber-400 leading-none">★★★★★</div>
          <div className="mt-1 inline-flex rounded overflow-hidden text-[9px] font-bold">
            <span className="bg-blue-700 text-white px-1.5 py-0.5">
              {preset.badgeText || 'Limpiado'}
            </span>
            <span className="px-1 py-0.5 text-white font-mono-tabular" style={{backgroundColor: preset.accentColor}}>
              09:35
            </span>
          </div>
        </div>
      );
    }
    if (id === 'delivery_package') {
      return (
        <div className="inline-flex items-center gap-1.5 bg-[#2A1810]/90 px-2 py-1 rounded text-[11px] font-mono-tabular font-bold w-fit">
          <span>09:30</span>
          <span
            className="px-1 rounded text-[9px] text-slate-950"
            style={{backgroundColor: preset.accentColor}}
          >
            ✓
          </span>
        </div>
      );
    }
    if (id === 'pro_telemetry') {
      return (
        <div
          className="rounded bg-slate-950/90 p-1.5 text-[8px] space-y-0.5"
          style={{borderBottom: `2px solid ${preset.accentColor}`}}
        >
          <div className="font-bold text-white truncate">Ubicación GPS</div>
          <div className="flex justify-between text-amber-300 font-mono-tabular">
            <span>4°39&apos;N</span>
            <span>SE 125°</span>
          </div>
        </div>
      );
    }
    if (id === 'inspection_rating') {
      return (
        <div className="space-y-0.5">
          <div className="text-[10px] text-amber-400 font-bold">★★★★★ 5.0</div>
          <span
            className="inline-block px-1.5 py-0.5 rounded text-[8px] font-mono-tabular font-bold text-white"
            style={{backgroundColor: preset.accentColor}}
          >
            ID: {preset.referenceCode || '0123456'}
          </span>
        </div>
      );
    }
    if (id === 'clock_in') {
      return (
        <div>
          <span
            className="inline-block text-slate-950 text-[10px] font-extrabold px-1.5 py-0.5 rounded-l"
            style={{backgroundColor: preset.accentColor}}
          >
            {preset.attendanceBadge || 'ENTRADA'}
          </span>
          <span className="inline-block bg-white text-blue-700 text-[10px] font-mono-tabular font-bold px-1.5 py-0.5 rounded-r">
            10:11
          </span>
        </div>
      );
    }
    if (id === 'mini_map') {
      return (
        <div className="flex items-center justify-between gap-1">
          <div>
            <span className="inline-block bg-white text-slate-900 text-[8px] font-extrabold px-1.5 py-0.5 rounded mb-1">
              LOGO
            </span>
            <div className="text-sm font-mono-tabular font-bold leading-none">09:30</div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-slate-100 text-blue-700 flex items-center justify-center text-[8px] font-extrabold border border-white">
            MAPA
          </div>
        </div>
      );
    }
    if (id === 'transport') {
      return (
        <div className="text-[10px] font-bold" style={{color: preset.accentColor}}>
          {preset.customTitle || 'TRANSPORTE'}
          <div className="mt-1 grid grid-cols-2 gap-1 text-[8px] text-slate-900 font-mono-tabular">
            <span className="bg-white rounded px-1 py-0.5 text-center truncate">
              {preset.truckPlate || 'ABC 123'}
            </span>
            <span className="bg-white rounded px-1 py-0.5 text-center truncate">
              {preset.trailerPlate || 'R 56789'}
            </span>
          </div>
        </div>
      );
    }
    if (id === 'security_patrol' || id === 'maintenance') {
      return (
        <div className="space-y-1">
          <div className="text-[9px] font-extrabold truncate" style={{color: preset.accentColor}}>
            {preset.customTitle}
          </div>
          <span
            className="inline-block px-1.5 py-0.5 rounded text-[8px] font-bold text-white"
            style={{backgroundColor: preset.accentColor}}
          >
            {preset.badgeText}
          </span>
        </div>
      );
    }
    if (id === 'completed') {
      return (
        <div className="inline-flex items-center gap-1 bg-slate-900/80 px-2 py-1 rounded text-[11px] font-mono-tabular w-fit">
          <span style={{color: preset.accentColor}}>✓</span> 09:30
        </div>
      );
    }
    if (id === 'custom') {
      return (
        <div className="text-xs font-bold">
          {preset.customTitle || 'Su Título'}
          <div className="text-[9px] font-mono-tabular text-slate-300 mt-0.5">4.653°N, 74.083°O</div>
        </div>
      );
    }
    return (
      <div className="flex items-center gap-1.5">
        <span className="text-xl font-mono-tabular font-bold">09:30</span>
        <span className="w-0.5 h-5" style={{backgroundColor: preset.accentColor}} />
        <span className="text-[9px] text-slate-200 leading-tight">
          27 dic
          <br />
          Dom
        </span>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 safe-area-shell flex flex-col justify-end">
      <div className="flex-1" onClick={() => onChangeMode('closed')} />
      <div className="bg-white rounded-t-3xl max-h-[78vh] flex flex-col max-w-xl w-full mx-auto shadow-2xl">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              onChangeTemplate(TEMPLATE_PRESETS.none);
              onChangeMode('closed');
            }}
            title="Sin marca de agua"
            className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg cursor-pointer ${
              template.id === 'none'
                ? 'bg-blue-50 text-blue-700'
                : 'text-slate-500 hover:bg-slate-100'
            }`}
          >
            <Ban className="w-5 h-5" />
          </button>
          <div className="text-center">
            <h2 className="text-base font-bold text-slate-900">Plantillas Editables</h2>
            <p className="text-[11px] text-slate-500">
              17 precargadas + {savedTemplates.length} personalizadas
            </p>
          </div>
          <button
            type="button"
            onClick={() => onChangeMode('closed')}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-500 hover:bg-slate-100 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search + Category Pills */}
        <div className="px-4 pt-3 pb-2 space-y-2.5 border-b border-slate-100">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar plantilla (Juan Valdez, Popsy, Cookie Jaar, obra, mapa...)"
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {CATEGORY_TABS.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  activeCategory === cat.id
                    ? 'bg-blue-700 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {cat.label}
                {cat.id === 'custom_saved' && savedTemplates.length > 0
                  ? ` (${savedTemplates.length})`
                  : ''}
              </button>
            ))}
          </div>
        </div>

        {/* Grid of Saved Custom Templates + 14 Preloaded Presets */}
        <div className="p-4 overflow-y-auto space-y-4">
          {/* Saved Custom Templates Section */}
          {visibleSaved.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-[11px] font-bold text-blue-700 uppercase tracking-wider">
                Mis Plantillas Guardadas
              </h3>
              <div className="grid grid-cols-2 gap-3">
                {visibleSaved.map((saved) => {
                  const selected =
                    Boolean(saved.customTemplateId) &&
                    template.customTemplateId === saved.customTemplateId;
                  return (
                    <div
                      key={saved.customTemplateId}
                      onClick={() => onChangeTemplate({...saved})}
                      className={`rounded-2xl overflow-hidden border-2 transition-colors cursor-pointer ${
                        selected ? 'border-blue-600' : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="h-28 bg-slate-800 p-2.5 flex flex-col justify-between text-white relative">
                        {renderCardPreview(saved)}
                        <p className="text-[9px] text-slate-300 truncate">
                          {saved.customFields?.length || 0} campos personalizados
                        </p>
                        {selected && (
                          <div className="absolute inset-0 bg-slate-950/55 flex items-center justify-center gap-1.5 px-2">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onChangeMode('editor');
                              }}
                              className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold cursor-pointer"
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (saved.customTemplateId) {
                                  onDeleteSavedTemplate(saved.customTemplateId);
                                }
                              }}
                              className="p-1.5 rounded-lg bg-red-600 text-white cursor-pointer"
                              title="Eliminar plantilla"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="px-2.5 py-2 bg-white text-center text-xs font-semibold text-slate-800 truncate">
                        {saved.name}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeCategory === 'custom_saved' && visibleSaved.length === 0 && (
            <div className="py-8 text-center space-y-2">
              <p className="text-sm font-bold text-slate-800">Aún no tienes plantillas guardadas</p>
              <p className="text-xs text-slate-500 max-w-xs mx-auto">
                Elige cualquiera de las 17 plantillas precargadas, pulsa <strong>Editar</strong> y
                usa <strong>Guardar nueva</strong> para crear tu propia biblioteca reutilizable.
              </p>
            </div>
          )}

          {/* Built-in 17 Preloaded Presets */}
          {visibleBuiltinIds.length > 0 && (
            <div className="space-y-2">
              {visibleSaved.length > 0 && (
                <h3 className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Plantillas Precargadas
                </h3>
              )}
              <div className="grid grid-cols-2 gap-3">
                {visibleBuiltinIds.map((id) => {
                  const preset = TEMPLATE_PRESETS[id];
                  const selected = !template.customTemplateId && template.id === id;
                  const isPresetBrand = preset.category === 'brands';
                  const prevIsBrandAsset = template.logoDataUrl?.startsWith('/assets/brands/');
                  return (
                    <div
                      key={id}
                      onClick={() =>
                        onChangeTemplate({
                          ...preset,
                          customTemplateId: undefined,
                          companyName: isPresetBrand
                            ? preset.companyName
                            : template.category === 'brands'
                            ? preset.companyName
                            : template.companyName || preset.companyName,
                          personName: template.personName || preset.personName,
                          logoDataUrl: isPresetBrand
                            ? preset.logoDataUrl
                            : prevIsBrandAsset
                            ? preset.logoDataUrl
                            : template.logoDataUrl || preset.logoDataUrl,
                          businessCard: {
                            ...preset.businessCard,
                            enabled: isPresetBrand,
                            title: corporateProfile?.title || template.businessCard.title || preset.businessCard.title,
                            subtitle:
                              corporateProfile?.fullName ||
                              template.businessCard.subtitle ||
                              authorName ||
                              preset.businessCard.subtitle,
                            phone: corporateProfile?.phone ?? template.businessCard.phone ?? '',
                            email: corporateProfile?.email ?? template.businessCard.email ?? '',
                            avatarDataUrl:
                              corporateProfile?.avatarDataUrl || template.businessCard.avatarDataUrl || '',
                            logoDataUrl: isPresetBrand
                              ? getDefaultBrandLogo(preset.id)
                              : template.businessCard.logoDataUrl?.startsWith('data:image/')
                              ? template.businessCard.logoDataUrl
                              : '',
                          },
                        })
                      }
                      className={`rounded-2xl overflow-hidden border-2 transition-colors cursor-pointer ${
                        selected ? 'border-blue-600' : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="h-28 bg-slate-700 p-2.5 flex flex-col justify-between text-white relative">
                        {renderCardPreview(preset)}
                        <p className="text-[9px] text-slate-200 truncate">
                          {telemetry.city || 'Ubicación GPS verificada'}
                        </p>

                        {selected && (
                          <div className="absolute inset-0 bg-slate-950/50 flex items-center justify-center gap-1.5 px-2">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onShareTemplate();
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 cursor-pointer"
                            >
                              Compartir
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onChangeMode('editor');
                              }}
                              className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer"
                            >
                              Editar
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="px-2.5 py-2 bg-white text-center text-xs font-semibold text-slate-800 truncate">
                        {preset.name}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
