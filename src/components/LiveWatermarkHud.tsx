import React from 'react';
import {CloudSun, Compass, Mail, MapPin, Phone, ShieldCheck} from 'lucide-react';
import {
  DEFAULT_WATERMARK_SECTION_ORDER,
  type PhotoCodePositionOption,
  type TelemetrySnapshot,
  type WatermarkSectionKey,
  type WatermarkTemplate,
} from '../types/geocam';
import {
  formatCompassDirection,
  formatCoordinates,
  formatSpanishDateParts,
  splitStructuredAddress,
} from '../lib/telemetry';

export function isCorporateBrandTemplate(templateId: string): boolean {
  return (
    templateId === 'juan_valdez' ||
    templateId === 'popsy' ||
    templateId === 'popsy_cookie_jaar'
  );
}

export function getDefaultBrandLogo(templateId: string): string {
  if (templateId === 'juan_valdez') return '/assets/brands/juan-valdez.png?v=3';
  if (templateId === 'popsy') return '/assets/brands/popsy.png?v=3';
  if (templateId === 'popsy_cookie_jaar') return '/assets/brands/popsy-cookie-jaar.png?v=3';
  return '';
}

export function resolveBusinessCardLogo(template: WatermarkTemplate): string {
  const custom = template.businessCard.logoDataUrl?.trim() || '';
  if (custom.startsWith('data:image/')) return custom;
  if (isCorporateBrandTemplate(template.id)) {
    return getDefaultBrandLogo(template.id);
  }
  return custom || template.logoDataUrl || '';
}

export function getBrandAccentSpec(template: WatermarkTemplate): {
  primary: string;
  secondary: string;
  isSplit: boolean;
} {
  if (template.id === 'juan_valdez') {
    return {
      primary: template.accentColor || '#D61F26',
      secondary: template.secondaryAccentColor || '',
      isSplit: false,
    };
  }
  if (template.id === 'popsy') {
    return {
      primary: template.accentColor || '#C2185B',
      secondary: template.secondaryAccentColor || '',
      isSplit: false,
    };
  }
  if (template.id === 'popsy_cookie_jaar') {
    return {
      primary: template.accentColor || '#C2185B',
      secondary: template.secondaryAccentColor || '#4DB6AC',
      isSplit: true,
    };
  }
  return {
    primary: template.accentColor || '#1D4ED8',
    secondary: template.secondaryAccentColor || '',
    isSplit: false,
  };
}

export interface BusinessCardFooterBarProps {
  template: WatermarkTemplate;
  authorName: string;
  projectName: string;
  userPhotoUrl?: string;
  compact?: boolean;
  onClick?: () => void;
}

export const BusinessCardFooterBar: React.FC<BusinessCardFooterBarProps> = ({
  template,
  authorName,
  projectName,
  userPhotoUrl,
  compact = false,
  onClick,
}) => {
  const card = template.businessCard;
  const avatarSrc = card.avatarDataUrl || userPhotoUrl || '';
  const logoSrc = resolveBusinessCardLogo(template);
  const {primary, secondary, isSplit} = getBrandAccentSpec(template);

  const displayTitle = card.title?.trim() || 'GD / Operaciones';
  const displayName = card.subtitle?.trim() || authorName || projectName || 'Colaborador';
  const displayPhone = card.showPhone !== false ? (card.phone || '').trim() : '';
  const displayEmail = card.showEmail !== false ? (card.email || '').trim() : '';

  const underlineStyle: React.CSSProperties =
    isSplit && secondary
      ? {
          backgroundImage: `linear-gradient(90deg, ${primary} 0%, ${primary} 50%, ${secondary} 50%, ${secondary} 100%)`,
        }
      : secondary
      ? {backgroundImage: `linear-gradient(90deg, ${primary}, ${secondary})`}
      : {backgroundColor: primary};

  return (
    <div
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => e.key === 'Enter' && onClick() : undefined}
      className={`w-full bg-white text-slate-900 border-t border-slate-200/90 flex items-stretch overflow-hidden shrink-0 ${
        onClick ? 'cursor-pointer' : ''
      }`}
    >
      {/* Left: User Avatar + Cargo + Name + Corporate Phone & Email */}
      <div
        className={`flex-1 min-w-0 flex items-center ${
          compact ? 'gap-1.5 px-2 py-1' : 'gap-2 px-2 sm:px-3 py-1.5'
        }`}
      >
        {card.showAvatar && (
          <div
            className={`${
              compact ? 'w-7 h-7' : 'w-8 h-8 sm:w-9 sm:h-9'
            } rounded-full overflow-hidden border border-slate-200 bg-slate-100 shrink-0 flex items-center justify-center`}
          >
            {avatarSrc ? (
              <img
                src={avatarSrc}
                alt={displayName}
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              <span
                className={`${
                  compact ? 'text-[10px]' : 'text-[11px]'
                } font-extrabold text-slate-500`}
              >
                {(displayName || displayTitle || 'G')[0].toUpperCase()}
              </span>
            )}
          </div>
        )}

        <div className="min-w-0 flex-1 leading-[1.15]">
          {card.showTitle && (
            <p
              className={`${
                compact ? 'text-[9.5px]' : 'text-[10.5px] sm:text-[11.5px]'
              } font-extrabold text-slate-950 break-words leading-[1.12]`}
            >
              {displayTitle}
            </p>
          )}
          {card.showSubtitle && (
            <p
              className={`${
                compact ? 'text-[8.5px]' : 'text-[9.5px] sm:text-[10.5px]'
              } font-semibold text-slate-700 break-words leading-[1.12] mt-[1px]`}
            >
              {displayName}
            </p>
          )}
          {(displayPhone || displayEmail) && (
            <div
              className={`${
                compact ? 'text-[7.5px]' : 'text-[8.5px] sm:text-[9.5px]'
              } text-slate-600 flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-2 gap-y-[1px] mt-[1.5px] leading-[1.12]`}
            >
              {displayPhone && (
                <span className="inline-flex items-center gap-0.5 font-mono-tabular">
                  <Phone className="w-2.5 h-2.5 shrink-0" style={{color: primary}} />
                  <span className="break-all">{displayPhone}</span>
                </span>
              )}
              {displayEmail && (
                <span className="inline-flex items-center gap-0.5 min-w-0">
                  <Mail className="w-2.5 h-2.5 shrink-0" style={{color: primary}} />
                  <span className="break-all">{displayEmail}</span>
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Angled Diagonal Divider (absolute SVG so it NEVER stretches bar height) */}
      {card.showLogo && (
        <div
          className="relative w-2.5 shrink-0 self-stretch overflow-hidden select-none"
          aria-hidden="true"
        >
          <svg
            viewBox="0 0 12 100"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full block"
          >
            <line
              x1="10"
              y1="0"
              x2="2"
              y2="100"
              stroke="#E2E8F0"
              strokeWidth="1.6"
            />
          </svg>
        </div>
      )}

      {/* Right: Prominent Brand Logo + Vivid Brand Color Underline Bar */}
      {card.showLogo && (
        <div
          className={`shrink-0 flex flex-col items-center justify-center ${
            compact
              ? 'w-[32%] max-w-[106px] px-1 py-1'
              : 'w-[33%] sm:w-[34%] max-w-[168px] px-1.5 sm:px-2.5 py-1'
          }`}
        >
          {logoSrc ? (
            <img
              src={logoSrc}
              alt={template.name}
              className={`${
                compact
                  ? 'max-h-7 w-full max-w-[96px]'
                  : 'max-h-10 sm:max-h-11 w-full max-w-[152px]'
              } object-contain`}
            />
          ) : (
            <span
              className={`${
                compact ? 'text-[9.5px]' : 'text-[11px]'
              } font-extrabold tracking-wide text-slate-900 truncate`}
            >
              {(template.companyName || 'GEOCAM').slice(0, 12)}
            </span>
          )}
          <div
            className={`${
              compact ? 'h-[2.5px] mt-0.5 max-w-[94px]' : 'h-[3px] mt-1 max-w-[148px]'
            } w-full rounded-full`}
            style={underlineStyle}
          />
        </div>
      )}
    </div>
  );
};

interface LiveWatermarkHudProps {
  template: WatermarkTemplate;
  telemetry: TelemetrySnapshot;
  authorName: string;
  projectName: string;
  previewCode: string;
  attendanceBadgeOverride?: string;
  compact?: boolean;
  photoCodePosition?: PhotoCodePositionOption;
  hidePhotoCode?: boolean;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || '#0F172A').replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = Number.parseInt(full, 16);
  if (!Number.isFinite(num)) return `rgba(15, 23, 42, ${alpha})`;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0.05, Math.min(1, alpha)).toFixed(2)})`;
}

export const LiveWatermarkHud: React.FC<LiveWatermarkHudProps> = ({
  template,
  telemetry,
  authorName,
  projectName,
  previewCode,
  attendanceBadgeOverride,
  compact = false,
  photoCodePosition,
  hidePhotoCode = false,
}) => {
  if (template.id === 'none') return null;

  const effectivePhotoCodePos: PhotoCodePositionOption =
    photoCodePosition || template.photoCodePosition || 'right';
  const showInlinePhotoCode =
    !hidePhotoCode && template.showPhotoCode && effectivePhotoCodePos === 'bottom';
  const {zoneLine, streetLine} = splitStructuredAddress(
    telemetry.address,
    telemetry.city,
    telemetry.state,
    telemetry.streetAddress,
  );
  const orderedSections: WatermarkSectionKey[] = (() => {
    const raw = Array.isArray(template.sectionOrder) ? template.sectionOrder : [];
    const list: WatermarkSectionKey[] = [...raw];
    for (const key of DEFAULT_WATERMARK_SECTION_ORDER) {
      if (!list.includes(key)) list.push(key);
    }
    return list;
  })();

  const dateObj = new Date(telemetry.networkTimeIso || telemetry.deviceTimeIso || Date.now());
  const parts = formatSpanishDateParts(dateObj, template.timeFormat24h);
  const activeFields = (template.customFields || []).filter(
    (f) => f.enabled && (f.label.trim() || f.value.trim()),
  );

  const opacity = Math.max(0.28, Math.min(1, template.opacity ?? 0.74));
  const compactScale = template.compactScale || 'sm';
  const isTranslucent = template.bgStyle === 'translucent';
  const isTransparent = template.bgStyle === 'transparent';

  const maxWClass =
    compactScale === 'xs'
      ? 'max-w-[260px]'
      : compactScale === 'sm'
      ? 'max-w-[315px]'
      : 'max-w-md';

  const scaleClass =
    compactScale === 'xs' || template.fontScale === 'sm'
      ? 'text-[10px]'
      : template.fontScale === 'lg' && compactScale === 'md'
      ? 'text-[13px]'
      : compactScale === 'sm'
      ? 'text-[11px]'
      : 'text-xs';

  const logoHeightClass =
    compact || compactScale === 'xs'
      ? 'h-4 max-w-[88px]'
      : compactScale === 'sm'
      ? 'h-[18px] max-w-[108px]'
      : 'h-6 max-w-[132px]';

  const isLightCard = template.bgStyle === 'light_card' || template.id === 'work_report';
  const secondary = template.secondaryAccentColor || '';

  const bannerAlpha = isTransparent ? opacity * 0.55 : isTranslucent ? opacity * 0.78 : Math.min(1, opacity + 0.14);

  const accentBg = (angle = '90deg', alpha = bannerAlpha): React.CSSProperties => {
    const c1 = hexToRgba(template.accentColor, alpha);
    const c2 = secondary ? hexToRgba(secondary, alpha) : '';
    return c2
      ? {backgroundImage: `linear-gradient(${angle}, ${c1}, ${c2})`}
      : {backgroundColor: c1};
  };

  // 0. Corporate Brand Overlays (Juan Valdez / Popsy / Popsy + Cookie Jaar)
  // Translucent over-photo stamp with customizable section order, structured 2-line location (Zone top / Street bottom),
  // dedicated bottom weather badge, and lateral photo verification code support.
  if (isCorporateBrandTemplate(template.id)) {
    const {primary, secondary: brandSecondary, isSplit} = getBrandAccentSpec(template);

    // Promote PDV custom field into the primary place section
    const pdvField = activeFields.find((f) =>
      /pdv|tienda|helader|punto de venta|local|sede/i.test(f.label),
    );
    const remainingFields =
      template.showLocation && pdvField
        ? activeFields.filter((f) => f.id !== pdvField.id)
        : activeFields;
    const primaryPlaceLabel =
      (pdvField?.value?.trim() && pdvField.value.trim()) ||
      telemetry.detectedPlaceName ||
      '';

    const verticalBarStyle: React.CSSProperties =
      isSplit && brandSecondary
        ? {
            backgroundImage: `linear-gradient(180deg, ${primary} 0%, ${primary} 50%, ${brandSecondary} 50%, ${brandSecondary} 100%)`,
          }
        : brandSecondary
        ? {backgroundImage: `linear-gradient(180deg, ${primary}, ${brandSecondary})`}
        : {backgroundColor: primary};

    const frostedAlpha = isTransparent
      ? Math.max(0.18, opacity * 0.34)
      : Math.min(0.56, Math.max(0.28, opacity * 0.62));

    const hasFrostedInfo =
      (template.showCompany && Boolean(template.companyName)) ||
      remainingFields.length > 0 ||
      (template.showPersonName && Boolean(template.personName || authorName)) ||
      template.showCoordinates ||
      template.showAltitude ||
      template.showCompass ||
      (template.showTags && template.tags.length > 0) ||
      (template.showNote && Boolean(template.noteText));

    const heroTimeClass =
      compact || compactScale === 'xs'
        ? 'text-2xl'
        : compactScale === 'sm'
        ? 'text-[31px]'
        : 'text-[36px]';

    const postalText = [
      telemetry.postalCode ? `CP: ${telemetry.postalCode}` : '',
      telemetry.plusCode ? `Plus: ${telemetry.plusCode}` : '',
    ]
      .filter(Boolean)
      .join(' · ');

    const renderSection = (sectionKey: WatermarkSectionKey): React.ReactNode => {
      switch (sectionKey) {
        case 'place':
          if (!template.showLocation || !primaryPlaceLabel) return null;
          return (
            <p
              key="place"
              className={`flex items-center gap-1 font-extrabold leading-tight truncate text-white ${
                compact || compactScale === 'xs' ? 'text-[11px]' : 'text-[12.5px]'
              }`}
            >
              <MapPin className="w-3.5 h-3.5 shrink-0" style={{color: primary}} />
              <span className="truncate">{primaryPlaceLabel}</span>
            </p>
          );

        case 'time':
          if (!template.showTime) return null;
          return (
            <div key="time" className="flex items-center gap-2.5">
              <span
                className={`${heroTimeClass} font-mono-tabular font-bold tracking-tight leading-none text-white`}
              >
                {parts.timeStr}
              </span>
              <span
                className={`${compact ? 'h-7' : 'h-9'} w-[3.5px] rounded-full shrink-0 shadow-sm`}
                style={verticalBarStyle}
              />
              <div className="leading-tight min-w-0">
                <div
                  className={`${
                    compact ? 'text-[11px]' : 'text-[12.5px]'
                  } font-semibold text-white truncate`}
                >
                  {parts.dateStr}
                </div>
                <div
                  className={`${
                    compact ? 'text-[10px]' : 'text-[11.5px]'
                  } font-medium text-white/90 mt-0.5`}
                >
                  {parts.dayShort}
                </div>
              </div>
            </div>
          );

        case 'location':
          if (!template.showLocation) return null;
          return (
            <div key="location" className="space-y-0.5">
              {zoneLine && (
                <p
                  className={`${
                    compact || compactScale === 'xs'
                      ? 'text-[10px]'
                      : 'text-[11.5px] sm:text-[12px]'
                  } font-bold leading-snug text-white truncate`}
                  title={zoneLine}
                >
                  {zoneLine}
                </p>
              )}
              <p
                className={`${
                  compact || compactScale === 'xs'
                    ? 'text-[9.5px]'
                    : 'text-[11px] sm:text-[11.5px]'
                } font-medium leading-snug text-white/92 truncate`}
                title={streetLine || telemetry.address}
              >
                {streetLine || telemetry.address || 'Obteniendo dirección GPS...'}
              </p>
            </div>
          );

        case 'postal':
          if (!template.showLocation || !postalText) return null;
          return (
            <p key="postal" className="text-[10px] font-mono-tabular text-white/88 truncate">
              {postalText}
            </p>
          );

        case 'company':
          if (!hasFrostedInfo) return null;
          return (
            <div
              key="company"
              style={{
                backgroundColor: `rgba(15, 23, 42, ${frostedAlpha.toFixed(2)})`,
              }}
              className="rounded-lg px-2.5 py-1 backdrop-blur-xs border border-white/15 space-y-0.5 max-w-fit"
            >
              {template.showCompany && template.companyName && (
                <p className="text-[10.5px] font-semibold text-white truncate">
                  <span className="text-white/80 font-medium">Empresa: </span>
                  {template.companyName}
                </p>
              )}

              {remainingFields.map((f) => (
                <p key={f.id} className="text-[10px] text-white/95 truncate">
                  <span className="text-white/75 font-medium">{f.label}: </span>
                  <span className="font-semibold">{f.value}</span>
                </p>
              ))}

              {template.showPersonName && (template.personName || authorName) && (
                <p className="text-[9.5px] text-white/85 truncate">
                  Responsable:{' '}
                  <span className="font-semibold">{template.personName || authorName}</span>
                </p>
              )}

              {template.showCoordinates && (
                <p className="text-[9.5px] font-mono-tabular text-white/80 truncate">
                  {formatCoordinates(telemetry.lat, telemetry.lng, template.coordFormat)}
                </p>
              )}

              {(template.showAltitude || template.showCompass) && (
                <p className="text-[9.5px] font-mono-tabular text-white/80 flex flex-wrap gap-x-2">
                  {template.showAltitude && telemetry.altitudeM !== null && (
                    <span>Alt: {Math.round(telemetry.altitudeM)}m</span>
                  )}
                  {template.showCompass && (
                    <span className="inline-flex items-center gap-1">
                      <Compass className="w-3 h-3" />
                      {formatCompassDirection(telemetry.azimuthDeg)}
                    </span>
                  )}
                </p>
              )}

              {template.showTags && template.tags.length > 0 && (
                <p className="text-[9.5px] text-white/80 truncate">
                  Etiquetas: {template.tags.join(' · ')}
                </p>
              )}

              {template.showNote && template.noteText && (
                <p className="text-[10px] font-medium text-amber-200 line-clamp-1">
                  Nota: {template.noteText}
                </p>
              )}
            </div>
          );

        case 'weather':
          if (!template.showWeather) return null;
          return (
            <div
              key="weather"
              style={{
                backgroundColor: `rgba(15, 23, 42, ${Math.min(0.5, frostedAlpha).toFixed(2)})`,
              }}
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 border border-white/15 text-[10px] font-mono-tabular font-medium text-white/95"
            >
              <CloudSun className="w-3 h-3 shrink-0 text-amber-300" />
              <span className="truncate">{telemetry.weather || 'Clima GPS activo'}</span>
            </div>
          );

        default:
          return null;
      }
    };

    return (
      <div className="flex items-end gap-2 w-full">
        <div
          className={`flex-1 min-w-0 text-white space-y-1 drop-shadow-[0_1.5px_4px_rgba(0,0,0,0.75)] ${scaleClass}`}
        >
          {/* Optional ANTES / DESPUÉS or Stylized Ribbon */}
          {template.showStylizedNote && template.stylizedNoteTitle && (
            <span
              className="inline-block px-2 py-0.5 rounded-md text-[10px] font-bold text-white shadow"
              style={{backgroundColor: primary}}
            >
              {template.stylizedNoteTitle}
            </span>
          )}

          {/* Render all 6 sections in customizable user order */}
          {orderedSections.map((sectionKey) => renderSection(sectionKey))}

          {/* Verification Photo Code inline ONLY when user chose 'bottom' (lateral renders on photo edge) */}
          {showInlinePhotoCode && (
            <div className="flex items-center gap-1.5 text-[10.5px] font-mono-tabular text-white/95 pt-0.5">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" style={{color: primary}} />
              <span className="truncate">Código de Foto: {previewCode}</span>
            </div>
          )}
        </div>

        {template.showMiniMap && !compact && (
          <div className="w-20 h-20 rounded-xl overflow-hidden border-2 border-white/85 bg-slate-100 shadow-lg shrink-0">
            {telemetry.lat !== null && telemetry.lng !== null ? (
              <img
                src={`/api/maps/static?lat=${telemetry.lat}&lng=${telemetry.lng}&zoom=16`}
                alt="Mini mapa GPS"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center text-[10px] text-slate-600">
                <MapPin className="w-4 h-4 text-blue-600 mb-0.5" />
                <span className="font-bold">{telemetry.city || 'GPS'}</span>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // 1. Work Record (Green-bordered structured table)
  if (template.id === 'work_record') {
    return (
      <div
        className={`rounded-lg border-2 overflow-hidden ${maxWClass} shadow-lg backdrop-blur-md ${scaleClass}`}
        style={{
          borderColor: hexToRgba(template.accentColor, Math.min(1, opacity + 0.12)),
          backgroundColor: `rgba(9, 15, 24, ${(isTransparent ? opacity * 0.25 : isTranslucent ? opacity * 0.56 : opacity * 0.85).toFixed(2)})`,
        }}
      >
        <div
          className="px-3 py-1.5 font-bold text-white border-b border-white/20"
          style={{borderTop: `4px solid ${template.accentColor}`}}
        >
          {template.customTitle || 'Registro de Trabajo'}
        </div>
        <div className="divide-y divide-white/15">
          {template.showTime && (
            <div className="grid grid-cols-12">
              <span className="col-span-4 px-2.5 py-1 text-slate-300 border-r border-white/15 font-semibold">
                Hora
              </span>
              <span className="col-span-8 px-2.5 py-1 text-white font-mono-tabular">
                {parts.dateStr} {parts.timeStr}
              </span>
            </div>
          )}
          {template.showLocation && (
            <div className="grid grid-cols-12">
              <span className="col-span-4 px-2.5 py-1 text-slate-300 border-r border-white/15 font-semibold">
                Dirección
              </span>
              <span className="col-span-8 px-2.5 py-1 text-white line-clamp-2">
                {telemetry.address || 'Ubicación GPS'}
              </span>
            </div>
          )}
          {activeFields.map((f) => (
            <div key={f.id} className="grid grid-cols-12">
              <span className="col-span-4 px-2.5 py-1 text-slate-300 border-r border-white/15 font-semibold truncate">
                {f.label}
              </span>
              <span className="col-span-8 px-2.5 py-1 text-white truncate">{f.value}</span>
            </div>
          ))}
        </div>
        {showInlinePhotoCode && (
          <div className="px-2.5 py-1 bg-black/30 text-[10px] font-mono-tabular text-slate-300 flex items-center gap-1">
            <ShieldCheck className="w-3 h-3 text-emerald-400 shrink-0" />
            <span>{previewCode}</span>
          </div>
        )}
      </div>
    );
  }

  // 2. Work Report (Amber Banner + Light Translucent Card)
  if (template.id === 'work_report') {
    return (
      <div
        className={`rounded-lg overflow-hidden ${maxWClass} shadow-lg backdrop-blur-md text-slate-900 ${scaleClass}`}
        style={{
          backgroundColor: `rgba(255, 255, 255, ${(isTransparent ? opacity * 0.52 : isTranslucent ? opacity * 0.74 : Math.min(0.94, opacity + 0.12)).toFixed(2)})`,
        }}
      >
        <div
          className="px-3 py-1.5 font-extrabold text-white text-sm"
          style={accentBg('90deg')}
        >
          {template.customTitle || 'Reporte de Obra'}
        </div>
        <div className="px-3 py-2 space-y-1">
          {activeFields.map((f) => (
            <div key={f.id} className="grid grid-cols-12 gap-1">
              <span className="col-span-4 font-bold text-slate-500 truncate">{f.label}</span>
              <span className="col-span-8 font-semibold text-slate-900 truncate">{f.value}</span>
            </div>
          ))}
          {template.showTime && (
            <div className="grid grid-cols-12 gap-1">
              <span className="col-span-4 font-bold text-slate-500">Hora</span>
              <span className="col-span-8 font-mono-tabular font-semibold text-slate-900">
                {parts.dateStr} · {parts.timeStr}
              </span>
            </div>
          )}
          {template.showLocation && (
            <div className="grid grid-cols-12 gap-1">
              <span className="col-span-4 font-bold text-slate-500">Ubicación</span>
              <span className="col-span-8 text-slate-800 line-clamp-2">
                {telemetry.address || 'GPS activo'}
              </span>
            </div>
          )}
          {showInlinePhotoCode && (
            <div className="pt-1 border-t border-slate-200 text-[10px] font-mono-tabular font-semibold text-slate-600 flex items-center gap-1">
              <ShieldCheck className="w-3 h-3 text-emerald-600 shrink-0" />
              <span>Código: {previewCode}</span>
            </div>
          )}
        </div>
      </div>
    );
  }

  // 3. Pro Telemetry (Dark Card + Bold Address + Compass + Weather + Bottom Gold Line)
  if (template.id === 'pro_telemetry') {
    return (
      <div
        className={`rounded-lg text-white p-2.5 ${maxWClass} shadow-lg backdrop-blur-md space-y-1 ${scaleClass}`}
        style={{
          borderBottom: `3px solid ${hexToRgba(template.accentColor, Math.min(1, opacity + 0.12))}`,
          backgroundColor: `rgba(15, 23, 42, ${(isTransparent ? opacity * 0.28 : isTranslucent ? opacity * 0.58 : opacity * 0.86).toFixed(2)})`,
        }}
      >
        <p className="font-bold text-sm leading-tight truncate">
          {telemetry.address || template.customTitle || 'Ubicación GPS'}
        </p>
        <p className="text-[11px] text-slate-300 truncate">{telemetry.city || projectName}</p>
        <div className="grid grid-cols-2 gap-2 pt-1 font-mono-tabular text-[11px]">
          <span className="truncate text-slate-100">
            {formatCoordinates(telemetry.lat, telemetry.lng, template.coordFormat)}
          </span>
          {template.showCompass && (
            <span className="truncate font-semibold" style={{color: template.accentColor}}>
              ◉ {formatCompassDirection(telemetry.azimuthDeg)}
            </span>
          )}
          <span className="truncate text-slate-200">
            {parts.dateStr} {parts.timeStr}
          </span>
          {template.showWeather && (
            <span className="truncate text-amber-300">☀ {telemetry.weather || 'Clima auto'}</span>
          )}
        </div>
        {activeFields.map((f) => (
          <p key={f.id} className="text-[11px] text-slate-200 truncate">
            <span className="text-slate-400">{f.label}:</span> {f.value}
          </p>
        ))}
        {showInlinePhotoCode && (
          <p className="pt-1 border-t border-white/15 text-[10px] font-mono-tabular text-slate-300 flex items-center gap-1">
            <ShieldCheck className="w-3 h-3 text-emerald-400 shrink-0" />
            <span>{previewCode}</span>
          </p>
        )}
      </div>
    );
  }

  const wrapperStyle: React.CSSProperties | undefined =
    template.bgStyle === 'translucent'
      ? {
          backgroundColor: `rgba(10, 15, 28, ${(opacity * 0.52).toFixed(2)})`,
        }
      : template.bgStyle === 'dark_card'
      ? {
          backgroundColor: `rgba(10, 15, 28, ${Math.min(0.92, opacity + 0.08).toFixed(2)})`,
        }
      : template.bgStyle === 'light_card'
      ? {
          backgroundColor: `rgba(255, 255, 255, ${Math.min(0.94, opacity + 0.1).toFixed(2)})`,
        }
      : undefined;

  const wrapperBg =
    template.bgStyle === 'translucent'
      ? 'rounded-xl p-2.5 border border-white/18 backdrop-blur-md shadow-md'
      : template.bgStyle === 'dark_card'
      ? 'rounded-xl p-2.5 border border-white/15 backdrop-blur-sm shadow-md'
      : template.bgStyle === 'light_card'
      ? 'text-slate-900 rounded-xl p-2.5 border border-slate-200/80 backdrop-blur-sm shadow-md'
      : '';

  const textPrimary = isLightCard ? 'text-slate-900' : 'text-white';
  const textSecondary = isLightCard ? 'text-slate-600' : 'text-slate-200';

  return (
    <div
      style={{
        ...wrapperStyle,
        opacity: template.bgStyle === 'transparent' ? Math.max(0.42, opacity) : 1,
      }}
      className={`${maxWClass} ${wrapperBg} ${scaleClass}`}
    >
      <div className="flex items-end justify-between gap-2.5">
        <div className="min-w-0 flex-1 space-y-0.5">
          {/* Sleek Translucent Logo Badge */}
          {template.showLogo && (
            <div className="mb-1">
              {template.logoDataUrl ? (
                <img
                  src={template.logoDataUrl}
                  alt="Logo"
                  className={`${logoHeightClass} object-contain rounded`}
                  style={{opacity: Math.min(1, Math.max(0.55, opacity + 0.1))}}
                />
              ) : template.id === 'mini_map' ? (
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-white/80 backdrop-blur-xs text-slate-900 text-[10px] font-extrabold tracking-wide shadow">
                  {(template.companyName || 'GEOCAM').slice(0, 12).toUpperCase()}
                </span>
              ) : null}
            </div>
          )}

          {/* Stylized Note Ribbon */}
          {template.showStylizedNote && template.stylizedNoteTitle && (
            <span
              className="inline-block px-2.5 py-0.5 rounded text-[11px] font-bold text-slate-950"
              style={accentBg('90deg')}
            >
              {template.stylizedNoteTitle}
            </span>
          )}

          {/* Preset Header */}
          {template.id === 'clock_in' || attendanceBadgeOverride ? (
            <div>
              <div className="inline-flex items-center rounded-md overflow-hidden text-xs font-extrabold">
                <span
                  className="px-2 py-1 text-slate-950"
                  style={accentBg('90deg')}
                >
                  {attendanceBadgeOverride || template.attendanceBadge || 'ENTRADA'}
                </span>
                <span className="px-2 py-1 bg-white text-blue-700 font-mono-tabular">
                  {parts.timeStr}
                </span>
              </div>
              <div className="mt-1 flex items-center gap-2">
                <span className="w-1 h-4 rounded-full" style={accentBg('180deg')} />
                <span className={`font-semibold ${textPrimary}`}>
                  {parts.dateStr} · {parts.dayShort}
                </span>
              </div>
            </div>
          ) : template.id === 'cleaned_service' ? (
            <div>
              <div className="text-amber-400 text-xs tracking-widest">
                {'★'.repeat(Math.max(1, Math.min(5, template.serviceRating || 5)))}
              </div>
              <div className="inline-flex items-center rounded-md overflow-hidden text-xs font-bold mt-0.5">
                <span className="px-2.5 py-1 bg-blue-700 text-white">
                  {template.badgeText || template.customTitle || 'Limpiado'}
                </span>
                <span
                  className="px-2 py-1 text-white font-mono-tabular"
                  style={{backgroundColor: template.accentColor}}
                >
                  {parts.timeStr}
                </span>
              </div>
              <p className={`text-[11px] mt-0.5 ${textSecondary}`}>
                {parts.dateStr} · {parts.dayShort}
              </p>
            </div>
          ) : template.id === 'delivery_package' ? (
            <div>
              <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#2A1810]/90 text-white">
                <span className="text-base font-mono-tabular font-bold">{parts.timeStr}</span>
                <span
                  className="px-1.5 py-0.5 rounded text-[10px] font-extrabold text-slate-950"
                  style={{backgroundColor: template.accentColor}}
                >
                  ✓
                </span>
              </div>
              <p className={`font-bold mt-0.5 ${textPrimary}`}>
                {template.badgeText || 'Entregado'} · {parts.dateStr}
              </p>
            </div>
          ) : template.id === 'inspection_rating' ? (
            <div>
              <div className="text-amber-400 text-xs font-bold">
                {'★'.repeat(Math.max(1, Math.min(5, template.serviceRating || 5)))}{' '}
                {(template.serviceRating || 5).toFixed(1)}
              </div>
              <p className={`font-mono-tabular text-[11px] ${textSecondary}`}>
                {parts.dateStr} · {parts.timeStr}
              </p>
              {template.referenceCode && (
                <span
                  className="inline-block mt-1 px-2 py-0.5 rounded text-[10px] font-mono-tabular font-bold text-white"
                  style={{backgroundColor: template.accentColor}}
                >
                  ID: {template.referenceCode}
                </span>
              )}
            </div>
          ) : template.id === 'transport' ? (
            <div className="bg-slate-900/85 border border-white/15 rounded-xl p-2.5 max-w-xs">
              <p className="text-xs font-extrabold tracking-wide" style={{color: template.accentColor}}>
                {template.customTitle || 'TRANSPORTE'}
              </p>
              <p className="text-[11px] font-mono-tabular text-slate-200">
                {parts.timeStr} · {parts.dayShort}, {parts.dateStr}
              </p>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5 text-[10px] font-mono-tabular font-bold text-slate-900">
                <span className="bg-white rounded px-1.5 py-0.5 truncate">
                  CAMIÓN: {template.truckPlate || 'ABC 123'}
                </span>
                <span className="bg-white rounded px-1.5 py-0.5 truncate">
                  REM: {template.trailerPlate || 'R 56789'}
                </span>
              </div>
            </div>
          ) : template.id === 'security_patrol' || template.id === 'maintenance' ? (
            <div>
              <p className="text-xs font-extrabold uppercase tracking-wide" style={{color: template.accentColor}}>
                {template.customTitle}
              </p>
              <div className="flex items-center gap-2 mt-0.5">
                <span
                  className="px-2 py-0.5 rounded text-[10px] font-bold text-white"
                  style={{backgroundColor: template.accentColor}}
                >
                  {template.badgeText}
                </span>
                <span className={`font-mono-tabular font-semibold ${textPrimary}`}>
                  {parts.timeStr} · {parts.dateStr}
                </span>
              </div>
            </div>
          ) : template.id === 'completed' ? (
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900/85 text-white font-mono-tabular text-sm font-bold">
                <span style={{color: template.accentColor}}>✓</span>
                <span>{parts.timeStr}</span>
              </div>
              <p className={`font-semibold mt-0.5 ${textPrimary}`}>
                {template.customTitle || 'Completado'} · {parts.dateStr}
              </p>
            </div>
          ) : template.id === 'custom' ? (
            <div>
              <p className={`text-sm font-extrabold ${textPrimary}`}>
                {template.customTitle || projectName}
              </p>
              {template.showTime && (
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="w-1 h-4 rounded-full" style={accentBg('180deg')} />
                  <span className={`font-mono-tabular font-semibold ${textSecondary}`}>
                    {parts.dateStr} · {parts.timeStr}
                  </span>
                </div>
              )}
            </div>
          ) : template.id === 'mini_map' ? (
            <div className="flex items-center gap-2">
              <span className="w-1 h-9 rounded-full shrink-0" style={accentBg('180deg')} />
              <div>
                <p className={`text-lg font-mono-tabular font-bold leading-none ${textPrimary}`}>
                  {parts.timeStr}
                </p>
                <p className={`text-[11px] mt-0.5 ${textSecondary}`}>
                  {parts.dayShort}, {parts.dateStr}
                </p>
              </div>
            </div>
          ) : (
            template.showTime && (
              <div className="flex items-center gap-2.5">
                <span
                  className={`${
                    compact ? 'text-2xl' : 'text-3xl sm:text-4xl'
                  } font-mono-tabular font-semibold tracking-tight drop-shadow ${textPrimary}`}
                >
                  {parts.timeStr}
                </span>
                <span className="w-1 h-8 rounded-full" style={accentBg('180deg')} />
                <div className="text-xs leading-tight">
                  <div className={`font-semibold ${textPrimary}`}>{parts.dateStr}</div>
                  <div className={textSecondary}>{parts.dayShort}</div>
                </div>
              </div>
            )
          )}

          {/* Location prioritized right after Time & Date (2-line structured: Zone top + Street bottom) */}
          {template.showLocation && (
            <div className="pt-0.5 space-y-0.5">
              {telemetry.detectedPlaceName && (
                <p
                  className={`text-[12px] font-extrabold leading-tight truncate flex items-center gap-1 ${textPrimary}`}
                >
                  <MapPin className="w-3 h-3 shrink-0" style={{color: template.accentColor}} />
                  <span className="truncate">{telemetry.detectedPlaceName}</span>
                </p>
              )}
              {zoneLine && (
                <p className={`text-[11.5px] font-bold leading-snug truncate drop-shadow ${textPrimary}`}>
                  {zoneLine}
                </p>
              )}
              <p className={`text-[11px] font-medium leading-snug truncate drop-shadow ${textSecondary}`}>
                {streetLine || telemetry.address || 'Obteniendo dirección GPS...'}
              </p>
              {(telemetry.postalCode || telemetry.plusCode) && (
                <p className={`text-[10px] font-mono-tabular ${textSecondary}`}>
                  {[
                    telemetry.postalCode ? `CP: ${telemetry.postalCode}` : '',
                    telemetry.plusCode ? `Plus: ${telemetry.plusCode}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
            </div>
          )}

          {/* Custom Editable Key-Value Fields */}
          {activeFields.map((f) => (
            <p key={f.id} className={`text-[10.5px] truncate ${textPrimary}`}>
              <span className="opacity-75 font-semibold">{f.label}:</span> {f.value}
            </p>
          ))}

          {template.showCompany && template.companyName && (
            <p className={`text-[10.5px] font-semibold ${textSecondary}`}>{template.companyName}</p>
          )}
          {template.showPersonName && (template.personName || authorName) && (
            <p className={`text-[10.5px] ${textSecondary}`}>
              Operador: {template.personName || authorName}
            </p>
          )}
          {template.showCoordinates && (
            <p className={`text-[11px] font-mono-tabular ${textSecondary}`}>
              {formatCoordinates(telemetry.lat, telemetry.lng, template.coordFormat)}
            </p>
          )}
          {(template.showAltitude || template.showCompass) && (
            <p className={`text-[11px] font-mono-tabular flex flex-wrap gap-x-2 ${textSecondary}`}>
              {template.showAltitude && telemetry.altitudeM !== null && (
                <span>Alt: {Math.round(telemetry.altitudeM)}m</span>
              )}
              {template.showCompass && (
                <span className="inline-flex items-center gap-1">
                  <Compass className="w-3 h-3" />
                  {formatCompassDirection(telemetry.azimuthDeg)}
                </span>
              )}
            </p>
          )}
          {template.showNote && template.noteText && (
            <p className="text-amber-200 line-clamp-1">Nota: {template.noteText}</p>
          )}
          {template.showWeather && (
            <p
              className={`text-[10.5px] font-mono-tabular flex items-center gap-1 pt-0.5 ${textSecondary}`}
            >
              <CloudSun className="w-3 h-3 text-amber-300 shrink-0" />
              <span className="truncate">{telemetry.weather || 'Clima GPS activo'}</span>
            </p>
          )}
          {showInlinePhotoCode && (
            <p
              className={`pt-1 border-t ${
                isLightCard ? 'border-slate-300 text-slate-600' : 'border-white/20 text-slate-200'
              } text-[11px] font-mono-tabular flex items-center gap-1`}
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>Código de Foto: {previewCode}</span>
            </p>
          )}
        </div>

        {/* Right-aligned Mini-Map preview inside stamp (matching Screenshot 1) */}
        {template.showMiniMap && !compact && (
          <div className="w-20 h-20 rounded-xl overflow-hidden border-2 border-white/85 bg-slate-100 shadow-lg shrink-0 relative">
            {telemetry.lat !== null && telemetry.lng !== null ? (
              <img
                src={`/api/maps/static?lat=${telemetry.lat}&lng=${telemetry.lng}&zoom=16`}
                alt="Mini mapa GPS"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center text-[10px] text-slate-600">
                <MapPin className="w-4 h-4 text-blue-600 mb-0.5" />
                <span className="font-bold">{telemetry.city || 'GPS'}</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
