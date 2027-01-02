export type TeamRole = 'owner' | 'admin' | 'supervisor' | 'field_tech';

export type CameraMode = 'video' | 'photo' | 'scanner' | 'reports' | 'attendance' | 'checklist';

export type AppSection =
  | 'camera'
  | 'scanner'
  | 'photo_album'
  | 'teamspace'
  | 'attendance'
  | 'checklists'
  | 'reports'
  | 'verify'
  | 'settings';

export type AppProfileMode = 'manager' | 'leader';
export type AspectRatioOption = '3:4' | '9:16' | '1:1' | 'full';
export type CameraFilterOption =
  | 'standard'
  | 'vivid'
  | 'natural'
  | 'portrait'
  | 'neutral'
  | 'bw'
  | 'sepia'
  // Legacy aliases preserved for backward compatibility
  | 'none'
  | 'warm'
  | 'cool'
  | 'contrast'
  | 'document';

export type MonoOpticalFilter = 'none' | 'yellow' | 'orange' | 'red' | 'green';
export type ToneTintOption = 'sepia' | 'blue' | 'purple' | 'green';
export type ToneStrengthOption = 'soft' | 'strong';
export type PhotoResolutionOption = 'high' | 'recommended' | 'compact';
export type TemplateOrientation = 'auto' | 'portrait' | 'landscape';
export type CoordFormatOption = 'decimal' | 'dms';
export type StampPositionOption = 'bottom_left' | 'bottom_right' | 'top_left' | 'top_right';
export type StampFontScaleOption = 'sm' | 'md' | 'lg';
export type StampCompactScaleOption = 'xs' | 'sm' | 'md';
export type StampBgStyleOption = 'translucent' | 'scrim' | 'dark_card' | 'light_card' | 'transparent';

export type TemplateCategory =
  | 'all'
  | 'brands'
  | 'general'
  | 'construction'
  | 'attendance'
  | 'services'
  | 'logistics'
  | 'custom_saved';

export type TemplatePresetId =
  | 'none'
  | 'juan_valdez'
  | 'popsy'
  | 'popsy_cookie_jaar'
  | 'time_location'
  | 'clock_in'
  | 'work_record'
  | 'work_report'
  | 'cleaned_service'
  | 'delivery_package'
  | 'mini_map'
  | 'pro_telemetry'
  | 'inspection_rating'
  | 'custom'
  | 'completed'
  | 'transport'
  | 'security_patrol'
  | 'maintenance';

export interface CustomStampField {
  id: string;
  label: string;
  value: string;
  enabled: boolean;
}

export interface BusinessCardConfig {
  enabled: boolean;
  showAvatar: boolean;
  avatarDataUrl: string;
  showTitle: boolean;
  title: string;
  showSubtitle: boolean;
  subtitle: string;
  showPhone?: boolean;
  phone?: string;
  showEmail?: boolean;
  email?: string;
  showLogo: boolean;
  logoDataUrl: string;
}

export interface CorporateProfile {
  title: string;
  fullName: string;
  phone: string;
  email: string;
  avatarDataUrl: string;
}

export type WatermarkSectionKey =
  | 'place'
  | 'time'
  | 'location'
  | 'postal'
  | 'company'
  | 'weather';

export const DEFAULT_WATERMARK_SECTION_ORDER: WatermarkSectionKey[] = [
  'place',
  'time',
  'location',
  'postal',
  'company',
  'weather',
];

export type PhotoCodePositionOption = 'right' | 'left' | 'bottom';

export interface WatermarkTemplate {
  id: TemplatePresetId;
  customTemplateId?: string;
  category: Exclude<TemplateCategory, 'all' | 'custom_saved'>;
  name: string;
  accentColor: string;
  secondaryAccentColor?: string;
  bgStyle: StampBgStyleOption;
  opacity?: number;
  compactScale?: StampCompactScaleOption;
  adaptiveSync?: boolean;
  position: StampPositionOption;
  fontScale: StampFontScaleOption;
  sectionOrder?: WatermarkSectionKey[];
  photoCodePosition?: PhotoCodePositionOption;
  // All 15 switches from Timemark Android Template Editor
  showLogo: boolean;
  logoDataUrl: string;
  showCompany: boolean;
  companyName: string;
  showPersonName: boolean;
  personName: string;
  businessCard: BusinessCardConfig;
  showStylizedNote: boolean;
  stylizedNoteTitle: string;
  showTime: boolean;
  timeFormat24h: boolean;
  showLocation: boolean;
  showCoordinates: boolean;
  coordFormat: CoordFormatOption;
  showWeather: boolean;
  showMiniMap: boolean;
  showAltitude: boolean;
  showCompass: boolean;
  showTags: boolean;
  tags: string[];
  showPhotoCode: boolean;
  showNote: boolean;
  noteText: string;
  // Editable rich template fields
  customTitle: string;
  badgeText: string;
  serviceRating: number;
  referenceCode: string;
  truckPlate: string;
  trailerPlate: string;
  attendanceBadge: string;
  shiftRange: string;
  workedDuration: string;
  customFields: CustomStampField[];
}

export interface CameraSettings {
  saveLocationLabel: string;
  fileNamePattern: string;
  autoSaveOriginal: boolean;
  saveOnlyToTeamspace: boolean;
  showGeoCamLogo: boolean;
  resolution: PhotoResolutionOption;
  mirrorFrontCamera: boolean;
  showGrid: boolean;
  shutterSound: boolean;
  templateOrientation: TemplateOrientation;
  showOfficialStamp: boolean;
  officialStampText: string;
  photoCodeLateral: boolean;
  language: 'es' | 'en';
  aspectRatio: AspectRatioOption;
  filter: CameraFilterOption;
  monoFilter?: MonoOpticalFilter;
  toneTint?: ToneTintOption;
  toneStrength?: ToneStrengthOption;
  uiTheme?:
    | 'cookie_mint'
    | 'popsy_magenta'
    | 'dual_brand'
    | 'crimson_red'
    | 'classic_amber'
    | 'ocean_slate';
  appIconColor?: 'verde' | 'magenta' | 'rojo' | 'dual';
  profileMode?: AppProfileMode;
  profileModeSelected?: boolean;
}

export interface NearbyPlaceCandidate {
  name: string;
  subtitle?: string;
  isMall?: boolean;
  isBrand?: boolean;
  isRegistered?: boolean;
  isNearbyMatch?: boolean;
  brandLabel?: string;
  distanceM?: number;
}

export interface TelemetrySnapshot {
  deviceTimeIso: string;
  networkTimeIso: string;
  clockDriftSec: number;
  lat: number | null;
  lng: number | null;
  accuracyM: number | null;
  altitudeM: number | null;
  azimuthDeg: number | null;
  address: string;
  streetAddress?: string;
  city: string;
  state?: string;
  postalCode?: string;
  plusCode?: string;
  detectedPlaceName?: string;
  detectedMallName?: string;
  nearbyPlaces?: NearbyPlaceCandidate[];
  weather: string;
  gpsStatus: 'locked' | 'searching' | 'denied' | 'unavailable';
}

export interface Teamspace {
  id: string;
  name: string;
  ownerId: string;
  inviteCode: string;
  cameraOnlyStrict: boolean;
  companyName?: string;
}

export interface TeamMember {
  uid: string;
  teamId: string;
  displayName: string;
  email?: string;
  role: TeamRole;
  joinedAtIso?: string;
}

export type TeamTaskPriority = 'normal' | 'high' | 'urgent';
export type TeamTaskStatus = 'pending' | 'in_progress' | 'completed';

export interface TeamTask {
  id: string;
  teamId: string;
  title: string;
  description?: string;
  pdvId?: string;
  pdvName?: string;
  assigneeId: string;
  assigneeName: string;
  assigneeEmail?: string;
  priority: TeamTaskPriority;
  status: TeamTaskStatus;
  dueDate?: string;
  createdBy: string;
  createdByName: string;
  createdAtIso?: string;
  updatedAtIso?: string;
}

export interface TeamMessage {
  id: string;
  teamId: string;
  senderId: string;
  senderName: string;
  senderRole: TeamRole;
  recipientId: string; // 'ALL' for team-wide broadcast, or specific member uid
  recipientName?: string;
  recipientEmail?: string;
  text: string;
  relatedPdvName?: string;
  createdAtIso: string;
}

export type AlbumMarca = 'POPSY' | 'JUAN_VALDEZ' | 'POPSY_KOKORIKO' | 'COOKIE_JAAR';
export type AlbumEstadoFoto = 'PENDIENTE' | 'APROBADA' | 'DEVUELTA' | 'NO_APLICA';

export interface AlbumSlotDefinition {
  id: string;
  ranura: string;
  shortLabel: string;
  required: boolean;
  hint: string;
  recommendedOrientation: 'horizontal' | 'any';
}

export interface AlbumTeamConfig {
  id: 'settings';
  teamId: string;
  tituloPortadaDefault: string;
  periodoActivo: string;
  ventanaAbierta: boolean;
  modoEstrictoHorizontal: boolean;
  permitirEliminarLider: boolean;
  permitirPinLider: boolean;
  slots: AlbumSlotDefinition[];
  updatedBy?: string;
  updatedAtIso?: string;
}

export interface AlbumPdvLeader {
  uid?: string;
  email: string;
  name: string;
}

export interface AlbumPdvRecord {
  id: string;
  teamId: string;
  codigoPdv: string;
  nombrePdv: string;
  marca: AlbumMarca;
  ciudad: string;
  direccionOficial?: string;
  codigoPostal?: string;
  lat?: number;
  lng?: number;
  tieneParque: boolean;
  palabrasClaveOcr?: string;
  assignedUserId?: string;
  assignedEmail?: string;
  assignedName?: string;
  assignedUserIds?: string[];
  assignedEmails?: string[];
  assignedNames?: string[];
  pinHash?: string;
  hasPin: boolean;
  active: boolean;
  createdBy: string;
  createdAtIso?: string;
  updatedAtIso?: string;
}

export interface AlbumPhotoRecord {
  id: string;
  teamId: string;
  pdvId: string;
  codigoPdv: string;
  nombrePdv: string;
  marca: AlbumMarca;
  periodo: string;
  ranura: string;
  estado: AlbumEstadoFoto;
  observacion?: string;
  observacionAdmin?: string;
  thumbnailDataUrl?: string;
  driveFileId?: string;
  driveUrl?: string;
  rotacionDeg?: number;
  codigoVerificacion?: string;
  gps?: string;
  plusCode?: string;
  precisionGpsM?: number;
  origenApp?: 'GEOCAM' | 'ARCHIVO';
  anchoPx?: number;
  altoPx?: number;
  authorId: string;
  authorName: string;
  assignedEmail?: string;
  assignedUserId?: string;
  assignedEmails?: string[];
  assignedUserIds?: string[];
  fechaSubidaIso: string;
}

export interface AlbumEmissionRecord {
  id: string;
  teamId: string;
  periodo: string;
  titulo: string;
  nombreArchivo: string;
  driveUrl?: string;
  totalDiapositivas: number;
  emitidaPorUid: string;
  emitidaPorNombre: string;
  fechaEmisionIso: string;
}

export interface Project {
  id: string;
  teamId: string;
  name: string;
  codePrefix: string;
  clientName?: string;
  status: 'active' | 'archived';
  cameraOnlyStrict: boolean;
  webhookUrl?: string;
  kmlLayersCount?: number;
  createdBy: string;
}

export interface FieldCapture {
  id: string;
  teamId: string;
  projectId: string;
  projectName: string;
  authorId: string;
  authorName: string;
  mediaType: 'photo' | 'video';
  source: 'live_camera' | 'gallery';
  fileName: string;
  photoCode: string;
  sha256: string;
  capturedAtIso: string;
  networkTimeIso?: string;
  clockDriftSec?: number;
  lat?: number;
  lng?: number;
  accuracyM?: number;
  altitudeM?: number;
  azimuthDeg?: number;
  address?: string;
  weather?: string;
  notes?: string;
  tags?: string[];
  templateId?: string;
  templateName?: string;
  checklistTitle?: string;
  checklistStep?: string;
  thumbnailDataUrl?: string;
  driveFileUrl?: string;
  aiVerdict?: string;
  aiSummary?: string;
  syncStatus?: 'synced' | 'pending' | 'error';
}

export type AttendanceEventType = 'clock_in' | 'break_start' | 'break_end' | 'clock_out';

export interface AttendanceLog {
  id: string;
  teamId: string;
  userId: string;
  userName: string;
  dateKey: string;
  eventType: AttendanceEventType;
  photoCode: string;
  captureId?: string;
  lat?: number;
  lng?: number;
  address?: string;
  timestampIso: string;
  thumbnailDataUrl?: string;
}

export type ChecklistPhotoPhase = 'before' | 'after' | 'general';

export interface ChecklistStepItem {
  id: string;
  label: string;
  instructions?: string;
  type: 'before_after' | 'yes_no' | 'status' | 'photo' | 'text';
  value: string;
  executionStatus?: 'pending' | 'done' | 'not_done';
  resultNotes?: string;
  completed: boolean;
  beforePhotoId?: string;
  beforeThumbnail?: string;
  beforeCapturedAtIso?: string;
  afterPhotoId?: string;
  afterThumbnail?: string;
  afterCapturedAtIso?: string;
  photoIds: string[];
  photoThumbnails: string[];
}

export type ChecklistStatus = 'in_progress' | 'pending_review' | 'completed';

export interface ChecklistRun {
  id: string;
  teamId: string;
  projectId: string;
  title: string;
  locationName?: string;
  gpsAddress?: string;
  postalCode?: string;
  plusCode?: string;
  lat?: number;
  lng?: number;
  description?: string;
  authorId: string;
  authorName: string;
  assigneeId?: string;
  assigneeName?: string;
  status: ChecklistStatus;
  completedSteps: number;
  totalSteps: number;
  steps: ChecklistStepItem[];
  createdAtIso?: string;
  updatedAtIso?: string;
  submittedAtIso?: string;
  submittedByName?: string;
  reviewNote?: string;
}

export interface ChecklistDraftItem {
  id: string;
  label: string;
  instructions?: string;
  beforePhotoId?: string;
  beforeThumbnail?: string;
  beforeCapturedAtIso?: string;
}

export interface ChecklistDraftState {
  open: boolean;
  locationName: string;
  title: string;
  assigneeId: string;
  description: string;
  gpsAddress: string;
  postalCode: string;
  plusCode: string;
  lat?: number;
  lng?: number;
  items: ChecklistDraftItem[];
  lastCapturedItemId?: string;
}

export interface TeamNotificationItem {
  id: string;
  eventKey: string;
  checklistId: string;
  kind: 'assigned' | 'pending_review' | 'returned';
  title: string;
  locationName: string;
  actorName: string;
  totalSteps: number;
  completedSteps: number;
  timestampIso: string;
  unread: boolean;
}

export interface KmlOverlayLayer {
  id: string;
  name: string;
  color: string;
  visible: boolean;
  points: Array<{name: string; lat: number; lng: number}>;
  lines: Array<{name: string; path: Array<{lat: number; lng: number}>}>;
  polygons: Array<{name: string; paths: Array<{lat: number; lng: number}>}>;
}

export interface AiForensicVerdict {
  verdict: 'authentica' | 'revision_recomendada' | 'sospechosa' | string;
  confidenceScore: number;
  summary: string;
  findings: string[];
  detectedScene: string;
  aiGeneratedSuspected: boolean;
  screenPhotoSuspected: boolean;
}

export interface VerificationLedgerEntry {
  photoCode: string;
  authorId: string;
  sha256: string;
  source: 'live_camera' | 'gallery';
  mediaType: 'photo' | 'video';
  networkTimeIso: string;
  clockDriftSec?: number;
  lat?: number;
  lng?: number;
  address?: string;
  projectName?: string;
}

export const DEFAULT_CAMERA_SETTINGS: CameraSettings = {
  saveLocationLabel: 'GeoCam / Evidencias',
  fileNamePattern: '{PROYECTO}_{FECHA}_{HORA}',
  autoSaveOriginal: false,
  saveOnlyToTeamspace: false,
  showGeoCamLogo: false,
  resolution: 'recommended',
  mirrorFrontCamera: true,
  showGrid: false,
  shutterSound: false,
  templateOrientation: 'auto',
  showOfficialStamp: false,
  officialStampText: 'Verificado por GeoCam',
  photoCodeLateral: true,
  language: 'es',
  aspectRatio: '3:4',
  filter: 'standard',
  monoFilter: 'none',
  toneTint: 'sepia',
  toneStrength: 'strong',
  uiTheme: 'cookie_mint',
  appIconColor: 'verde',
};

const BASE_BUSINESS_CARD: BusinessCardConfig = {
  enabled: false,
  showAvatar: true,
  avatarDataUrl: '',
  showTitle: true,
  title: 'Cargo / Distrito',
  showSubtitle: true,
  subtitle: '',
  showPhone: true,
  phone: '',
  showEmail: true,
  email: '',
  showLogo: true,
  logoDataUrl: '',
};

function makeTemplate(
  id: TemplatePresetId,
  overrides: Partial<WatermarkTemplate>,
): WatermarkTemplate {
  return {
    id,
    category: 'general',
    name: 'Plantilla',
    accentColor: '#F59E0B',
    secondaryAccentColor: '',
    bgStyle: 'translucent',
    opacity: 0.74,
    compactScale: 'sm',
    adaptiveSync: true,
    position: 'bottom_left',
    fontScale: 'md',
    sectionOrder: [...DEFAULT_WATERMARK_SECTION_ORDER],
    photoCodePosition: 'right',
    showLogo: false,
    logoDataUrl: '',
    showCompany: false,
    companyName: '',
    showPersonName: false,
    personName: '',
    businessCard: {...BASE_BUSINESS_CARD},
    showStylizedNote: false,
    stylizedNoteTitle: 'Registro de Campo',
    showTime: true,
    timeFormat24h: true,
    showLocation: true,
    showCoordinates: false,
    coordFormat: 'decimal',
    showWeather: true,
    showMiniMap: false,
    showAltitude: false,
    showCompass: false,
    showTags: false,
    tags: [],
    showPhotoCode: true,
    showNote: false,
    noteText: '',
    customTitle: 'Evidencia de Campo',
    badgeText: 'Verificado',
    serviceRating: 5,
    referenceCode: 'OT-2026-001',
    truckPlate: 'ABC 123',
    trailerPlate: 'R 56789',
    attendanceBadge: 'Entrada',
    shiftRange: '08:00 - 17:00',
    workedDuration: '0 h 00 min',
    customFields: [],
    ...overrides,
  };
}

export const TEMPLATE_PRESETS: Record<TemplatePresetId, WatermarkTemplate> = {
  none: makeTemplate('none', {
    category: 'general',
    name: 'Sin marca',
    showTime: false,
    showLocation: false,
    showPhotoCode: false,
  }),

  juan_valdez: makeTemplate('juan_valdez', {
    category: 'brands',
    name: 'Juan Valdez · Café',
    accentColor: '#D61F26',
    secondaryAccentColor: '',
    bgStyle: 'scrim',
    opacity: 0.66,
    compactScale: 'sm',
    adaptiveSync: true,
    showLogo: true,
    logoDataUrl: '/assets/brands/juan-valdez.png?v=3',
    showCompany: true,
    companyName: 'EXPERTOS EN CAFÉ S.A.S.',
    showPersonName: false,
    showTime: true,
    showLocation: true,
    showPhotoCode: true,
    customTitle: 'JUAN VALDEZ · VISITA PDV',
    badgeText: 'EXPERTOS EN CAFÉ',
    businessCard: {
      ...BASE_BUSINESS_CARD,
      enabled: true,
      logoDataUrl: '/assets/brands/juan-valdez.png?v=3',
    },
    customFields: [
      {id: 'jv_pdv', label: 'Tienda / PDV', value: 'Tienda / PDV Principal', enabled: true},
    ],
  }),

  popsy: makeTemplate('popsy', {
    category: 'brands',
    name: 'Popsy · Comercial Allan',
    accentColor: '#C2185B',
    secondaryAccentColor: '',
    bgStyle: 'scrim',
    opacity: 0.66,
    compactScale: 'sm',
    adaptiveSync: true,
    showLogo: true,
    logoDataUrl: '/assets/brands/popsy.png?v=3',
    showCompany: true,
    companyName: 'COMERCIAL ALLAN S.A.S.',
    showPersonName: false,
    showTime: true,
    showLocation: true,
    showPhotoCode: true,
    customTitle: 'POPSY · CONTROL PDV',
    badgeText: 'HELADO GOURMET',
    businessCard: {
      ...BASE_BUSINESS_CARD,
      enabled: true,
      logoDataUrl: '/assets/brands/popsy.png?v=3',
    },
    customFields: [
      {id: 'pp_pdv', label: 'Heladería / PDV', value: 'Heladería Principal', enabled: true},
    ],
  }),

  popsy_cookie_jaar: makeTemplate('popsy_cookie_jaar', {
    category: 'brands',
    name: 'Popsy + Cookie Jaar',
    accentColor: '#C2185B',
    secondaryAccentColor: '#4DB6AC',
    bgStyle: 'scrim',
    opacity: 0.66,
    compactScale: 'sm',
    adaptiveSync: true,
    showLogo: true,
    logoDataUrl: '/assets/brands/popsy-cookie-jaar.png?v=3',
    showCompany: true,
    companyName: 'COMERCIAL ALLAN S.A.S.',
    showPersonName: false,
    showTime: true,
    showLocation: true,
    showPhotoCode: true,
    customTitle: 'POPSY + COOKIE JAAR',
    badgeText: 'MULTIMARCA',
    businessCard: {
      ...BASE_BUSINESS_CARD,
      enabled: true,
      logoDataUrl: '/assets/brands/popsy-cookie-jaar.png?v=3',
    },
    customFields: [
      {id: 'pcj_pdv', label: 'Punto de Venta', value: 'PDV Popsy + Cookie Jaar', enabled: true},
    ],
  }),

  time_location: makeTemplate('time_location', {
    category: 'general',
    name: 'Hora y Ubicación',
    accentColor: '#F59E0B',
    showTime: true,
    showLocation: true,
    showPhotoCode: true,
  }),

  mini_map: makeTemplate('mini_map', {
    category: 'general',
    name: 'Logo + Mini-Mapa',
    accentColor: '#F59E0B',
    showLogo: true,
    showTime: true,
    showLocation: true,
    showCoordinates: true,
    showMiniMap: true,
    showAltitude: true,
    showPhotoCode: true,
    customTitle: 'Geolocalización',
  }),

  work_record: makeTemplate('work_record', {
    category: 'construction',
    name: 'Registro de Trabajo',
    accentColor: '#10B981',
    bgStyle: 'dark_card',
    customTitle: 'Registro de Trabajo',
    showTime: true,
    showLocation: true,
    showCoordinates: false,
    showPhotoCode: true,
    customFields: [
      {id: 'f1', label: 'Actividad', value: 'Inspección de obra', enabled: true},
      {id: 'f2', label: 'Frente / Área', value: 'Sector Norte · Tramo A', enabled: true},
    ],
  }),

  work_report: makeTemplate('work_report', {
    category: 'construction',
    name: 'Reporte de Obra',
    accentColor: '#D97706',
    bgStyle: 'light_card',
    customTitle: 'Reporte de Obra',
    showTime: true,
    showLocation: true,
    showPhotoCode: true,
    customFields: [
      {id: 'f1', label: 'Contenido', value: 'Limpieza y adecuación de sitio', enabled: true},
      {id: 'f2', label: 'Área', value: 'PK 395+800 - 955', enabled: true},
    ],
  }),

  clock_in: makeTemplate('clock_in', {
    category: 'attendance',
    name: 'Marcar Entrada',
    accentColor: '#FACC15',
    showPersonName: true,
    showTime: true,
    showLocation: true,
    showPhotoCode: true,
    attendanceBadge: 'ENTRADA',
    shiftRange: '08:00 - 17:00',
    workedDuration: 'Jornada activa',
  }),

  cleaned_service: makeTemplate('cleaned_service', {
    category: 'services',
    name: 'Limpieza / Servicio',
    accentColor: '#0EA5E9',
    customTitle: 'Limpiado',
    badgeText: 'Limpiado',
    serviceRating: 5,
    showTime: true,
    showLocation: true,
    showPhotoCode: true,
    customFields: [
      {id: 'f1', label: 'Servicio', value: 'Aseo y desinfección completada', enabled: true},
    ],
  }),

  delivery_package: makeTemplate('delivery_package', {
    category: 'services',
    name: 'Entrega / Paquetería',
    accentColor: '#F59E0B',
    customTitle: 'Entrega Confirmada',
    badgeText: 'Entregado',
    referenceCode: 'GUIA-849201',
    showTime: true,
    showLocation: true,
    showPhotoCode: true,
    customFields: [
      {id: 'f1', label: 'Guía / Pedido', value: 'GUIA-849201', enabled: true},
      {id: 'f2', label: 'Recibido por', value: 'Portería / Cliente', enabled: true},
    ],
  }),

  pro_telemetry: makeTemplate('pro_telemetry', {
    category: 'construction',
    name: 'Telemetría GPS Pro',
    accentColor: '#FACC15',
    bgStyle: 'dark_card',
    showTime: true,
    showLocation: true,
    showCoordinates: true,
    coordFormat: 'dms',
    showCompass: true,
    showWeather: true,
    showAltitude: true,
    showPhotoCode: true,
    customTitle: 'Telemetría GPS',
  }),

  inspection_rating: makeTemplate('inspection_rating', {
    category: 'services',
    name: 'Calificación 5.0',
    accentColor: '#3B82F6',
    customTitle: 'Detalles del servicio',
    serviceRating: 5,
    referenceCode: '0123456789',
    showTime: true,
    showLocation: true,
    showPhotoCode: true,
    customFields: [
      {id: 'f1', label: 'Detalle', value: 'Verificación de calidad aprobada', enabled: true},
    ],
  }),

  custom: makeTemplate('custom', {
    category: 'general',
    name: 'Texto Personalizado',
    accentColor: '#F59E0B',
    showCompany: true,
    companyName: 'Operaciones de Campo',
    showPersonName: true,
    showTime: true,
    showLocation: true,
    showCoordinates: true,
    showWeather: true,
    showAltitude: true,
    showCompass: true,
    showPhotoCode: true,
    showNote: true,
    customTitle: 'Título Personalizado',
    customFields: [
      {id: 'f1', label: 'Orden', value: 'OT-2026-01', enabled: true},
    ],
  }),

  completed: makeTemplate('completed', {
    category: 'construction',
    name: 'Completado',
    accentColor: '#F59E0B',
    showLogo: true,
    showTime: true,
    showLocation: true,
    showPhotoCode: true,
    customTitle: 'Completado',
    badgeText: 'Completado',
  }),

  transport: makeTemplate('transport', {
    category: 'logistics',
    name: 'Transporte y Flota',
    accentColor: '#F59E0B',
    showCompany: true,
    companyName: 'TRANSPORTE',
    showTime: true,
    showLocation: true,
    showPhotoCode: true,
    customTitle: 'TRANSPORTE',
    truckPlate: 'ABC 123',
    trailerPlate: 'R 56789',
    customFields: [
      {id: 'f1', label: 'Precinto', value: 'PR-99402', enabled: true},
    ],
  }),

  security_patrol: makeTemplate('security_patrol', {
    category: 'logistics',
    name: 'Ronda de Seguridad',
    accentColor: '#2563EB',
    bgStyle: 'dark_card',
    customTitle: 'RONDA DE SEGURIDAD',
    badgeText: 'SIN NOVEDAD',
    showPersonName: true,
    showTime: true,
    showLocation: true,
    showCoordinates: true,
    showPhotoCode: true,
    customFields: [
      {id: 'f1', label: 'Punto Control', value: 'Acceso Principal #1', enabled: true},
      {id: 'f2', label: 'Estado', value: 'Sin novedad', enabled: true},
    ],
  }),

  maintenance: makeTemplate('maintenance', {
    category: 'construction',
    name: 'Mantenimiento Técnico',
    accentColor: '#0EA5E9',
    bgStyle: 'dark_card',
    customTitle: 'MANTENIMIENTO',
    badgeText: 'OPERATIVO',
    showCompany: true,
    companyName: 'Soporte Técnico',
    showPersonName: true,
    showTime: true,
    showLocation: true,
    showPhotoCode: true,
    customFields: [
      {id: 'f1', label: 'Equipo / Serie', value: 'TR-450-SN88', enabled: true},
      {id: 'f2', label: 'Diagnóstico', value: 'Preventivo realizado', enabled: true},
    ],
  }),
};

export const PRESET_ORDERED_IDS: TemplatePresetId[] = [
  'juan_valdez',
  'popsy',
  'popsy_cookie_jaar',
  'time_location',
  'mini_map',
  'work_record',
  'work_report',
  'clock_in',
  'cleaned_service',
  'delivery_package',
  'pro_telemetry',
  'inspection_rating',
  'custom',
  'completed',
  'transport',
  'security_patrol',
  'maintenance',
];
