import type {
  AlbumPdvRecord,
  CoordFormatOption,
  NearbyPlaceCandidate,
  TemplatePresetId,
} from '../types/geocam';

let cachedServerOffsetMs = 0;
let lastSyncAt = 0;
const nearbyPdvCache = new Map<
  string,
  {detectedPlaceName: string; detectedMallName: string; nearbyPlaces: NearbyPlaceCandidate[]}
>();
const nearbyPdvFailedAt = new Map<string, number>();
let serverNearbyApiUnavailable = false;

function isJsonResponse(res: Response): boolean {
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  return ct.includes('application/json') || ct.includes('+json');
}

function isRawCoordinateString(value: string): boolean {
  return /^\s*-?\d+\.\d+\s*,\s*-?\d+\.\d+\s*$/.test(value || '');
}

/**
 * Exact great-circle Haversine distance between two WGS-84 coordinates in meters.
 */
export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Splits a full GPS address into two crisp, structured lines for the watermark:
 *   - zoneLine (top): City, Department / Urban Sector (e.g. "Montería, Córdoba · Perímetro Urbano")
 *   - streetLine (bottom): Exact street / avenue (e.g. "Avenida Calle 44")
 */
export function splitStructuredAddress(
  address?: string,
  city?: string,
  state?: string,
  streetAddress?: string,
): {zoneLine: string; streetLine: string} {
  const cleanAddr = (address || '').trim().replace(/[\s,]+$/, '');
  const cleanCity = (city || '').trim();
  const cleanState = (state || '').trim();
  const cleanStreet = (streetAddress || '').trim();

  if (!cleanAddr) {
    const fallbackZone = [cleanCity, cleanState].filter(Boolean).join(', ');
    return {zoneLine: fallbackZone, streetLine: cleanStreet};
  }

  const parts = cleanAddr
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length <= 1) {
    const zoneFallback = [cleanCity, cleanState].filter(Boolean).join(', ');
    if (zoneFallback && zoneFallback.toLowerCase() !== cleanAddr.toLowerCase()) {
      return {zoneLine: zoneFallback, streetLine: cleanAddr};
    }
    return {zoneLine: cleanAddr, streetLine: ''};
  }

  // First segment is normally the street/road (e.g. "Avenida Calle 44", "Carrera 15 #88-64")
  const firstLooksLikeStreet =
    Boolean(cleanStreet) ||
    /^(calle|cl\.?|carrera|cra\.?|kr\.?|avenida|av\.?|diagonal|dg\.?|transversal|tv\.?|autopista|vía|via|km|manzana|mz|sector|corregimiento|vereda|c\.?\s*c\.?)/i.test(
      parts[0],
    ) ||
    /\d/.test(parts[0]);

  const streetLine = cleanStreet || (firstLooksLikeStreet ? parts[0] : '');
  const remaining = firstLooksLikeStreet ? parts.slice(1) : parts;

  // Build clean zone line (City, Department / Urban sector) without duplicating state or street
  const zoneParts: string[] = [];
  for (const seg of remaining) {
    if (streetLine && seg.toLowerCase() === streetLine.toLowerCase()) continue;
    // Drop trailing generic country if we already have 2+ local segments (e.g. Barrio + Ciudad)
    if (/^colombia$/i.test(seg) && remaining.length >= 2) continue;
    if (!zoneParts.some((z) => z.toLowerCase() === seg.toLowerCase())) {
      zoneParts.push(seg);
    }
  }
  if (
    cleanState &&
    !zoneParts.some((z) => z.toLowerCase().includes(cleanState.toLowerCase()))
  ) {
    zoneParts.push(cleanState);
  }
  if (
    cleanCity &&
    !zoneParts.some((z) => z.toLowerCase().includes(cleanCity.toLowerCase()))
  ) {
    zoneParts.unshift(cleanCity);
  }

  const zoneLine = zoneParts.join(', ');
  return {
    zoneLine: zoneLine || cleanAddr,
    streetLine: zoneLine ? streetLine : '',
  };
}

/**
 * Pure client-side Open Location Code (Plus Code, 10-char ~14m precision)
 * so Plus Codes always work locally on Android/Vercel without any backend.
 */
const OLC_ALPHABET = '23456789CFGHJMPQRVWX';
export function encodePlusCode(lat: number, lng: number): string {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return '';
  let nLat = Math.min(90, Math.max(-90, lat));
  if (nLat === 90) nLat = 89.999999;
  let nLng = lng;
  while (nLng < -180) nLng += 360;
  while (nLng >= 180) nLng -= 360;

  let adjLat = Math.floor((nLat + 90) * 8000);
  let adjLng = Math.floor((nLng + 180) * 8000);
  const digits: string[] = new Array(10);
  for (let i = 4; i >= 0; i--) {
    digits[i * 2 + 1] = OLC_ALPHABET[adjLng % 20];
    digits[i * 2] = OLC_ALPHABET[adjLat % 20];
    adjLat = Math.floor(adjLat / 20);
    adjLng = Math.floor(adjLng / 20);
  }
  return `${digits.slice(0, 8).join('')}+${digits.slice(8, 10).join('')}`;
}

function mapWmoWeatherCodeSpanish(code?: number): string {
  if (typeof code !== 'number') return 'Clima actual';
  if (code === 0) return 'Despejado';
  if (code === 1 || code === 2) return 'Parcialmente nublado';
  if (code === 3) return 'Nublado';
  if (code === 45 || code === 48) return 'Neblina';
  if (code >= 51 && code <= 57) return 'Llovizna';
  if (code >= 61 && code <= 67) return 'Lluvia';
  if (code >= 71 && code <= 77) return 'Nieve';
  if (code >= 80 && code <= 82) return 'Chubascos';
  if (code >= 95) return 'Tormenta';
  return 'Variable';
}

export async function calibrateNetworkClock(): Promise<{offsetMs: number; networkIso: string}> {
  const now = Date.now();
  if (lastSyncAt > 0 && now - lastSyncAt < 60_000) {
    return {offsetMs: cachedServerOffsetMs, networkIso: new Date(now + cachedServerOffsetMs).toISOString()};
  }
  try {
    const t0 = Date.now();
    const res = await fetch('/api/time');
    if (!res.ok || !isJsonResponse(res)) throw new Error('time api unavailable');
    const data = (await res.json()) as {epochMs: number; iso: string};
    const t1 = Date.now();
    const rttHalf = Math.round((t1 - t0) / 2);
    cachedServerOffsetMs = data.epochMs + rttHalf - t1;
    lastSyncAt = t1;
    return {
      offsetMs: cachedServerOffsetMs,
      networkIso: new Date(t1 + cachedServerOffsetMs).toISOString(),
    };
  } catch {
    return {offsetMs: cachedServerOffsetMs, networkIso: new Date().toISOString()};
  }
}

export function getEstimatedNetworkDate(): Date {
  return new Date(Date.now() + cachedServerOffsetMs);
}

export function getClockDriftSeconds(): number {
  return Math.round(cachedServerOffsetMs / 1000);
}

function hasCompleteStreetNumber(street: string): boolean {
  if (!street) return false;
  return /#\s*\d|\bno\.?\s*\d|\bn°\s*\d|\bcon\s+(calle|carrera|cra|cl|avenida|av|diagonal|dg|transversal|tv)\b|\b\d+\s*-\s*\d+\b/i.test(
    street,
  );
}

const COLOMBIA_CITY_POSTAL_FALLBACK: Record<string, string> = {
  monteria: '230001',
  sincelejo: '700001',
  cartagena: '130001',
  'cartagena de indias': '130001',
  barranquilla: '080001',
  'santa marta': '470001',
  valledupar: '200001',
  riohacha: '440001',
  bogota: '110111',
  'bogota d.c.': '110111',
  medellin: '050001',
  cali: '760001',
  'santiago de cali': '760001',
  bucaramanga: '680001',
  pereira: '660001',
  manizales: '170001',
  armenia: '630001',
  ibague: '730001',
  neiva: '410001',
  villavicencio: '500001',
  cucuta: '540001',
  pasto: '520001',
  popayan: '190001',
  tunja: '150001',
  cerete: '230550',
  lorica: '231020',
  'santa cruz de lorica': '231020',
  sahagun: '232540',
  'planeta rica': '233540',
  montelibano: '234001',
  magangue: '132511',
  turbaco: '131001',
  soledad: '083001',
  sabanalarga: '085001',
  cienaga: '478001',
  maicao: '442001',
  aguachica: '205010',
  apartado: '057840',
  turbo: '057860',
  corozal: '705030',
  tolu: '706010',
  covenas: '706050',
};

function resolvePostalCodeFallback(postalCode: string, city: string): string {
  const clean = (postalCode || '').trim();
  if (clean) return clean;
  const normCity = (city || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  if (!normCity) return '';
  if (COLOMBIA_CITY_POSTAL_FALLBACK[normCity]) return COLOMBIA_CITY_POSTAL_FALLBACK[normCity];
  for (const [k, v] of Object.entries(COLOMBIA_CITY_POSTAL_FALLBACK)) {
    if (normCity.includes(k) || k.includes(normCity)) return v;
  }
  return '';
}

/**
 * Enriches a bare road name (e.g. "Carrera 4W") with exact house number or nearest
 * perpendicular cross-street (e.g. "Carrera 4W #32-18" or "Carrera 4W con Calle 32")
 * AND postal code using Photon + OpenStreetMap Overpass in parallel.
 */
async function enrichColombianStreetNomenclature(
  lat: number,
  lng: number,
  baseRoad: string,
  needPostal = false,
): Promise<{street: string; postalCode: string}> {
  const cleanRoad = baseRoad.trim();
  const streetComplete = Boolean(cleanRoad && hasCompleteStreetNumber(cleanRoad));
  if (streetComplete && !needPostal) return {street: cleanRoad, postalCode: ''};

  const normalizeRoad = (value: string) =>
    value
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\bcra\.?\b/g, 'carrera')
      .replace(/\bkr\.?\b/g, 'carrera')
      .replace(/\bcl\.?\b/g, 'calle')
      .replace(/\bav\.?\b/g, 'avenida')
      .replace(/\s+/g, ' ')
      .trim();

  const normBase = normalizeRoad(cleanRoad);

  // 1) Try Photon reverse lookup (fast, returns nearby housenumber, street & postcode)
  const photonPromise = (async (): Promise<{
    street: string;
    house: string;
    cross: string;
    postcode: string;
  } | null> => {
    const ctrl = new AbortController();
    const t = window.setTimeout(() => ctrl.abort(), 3200);
    try {
      const res = await fetch(
        `https://photon.komoot.io/reverse?lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(
          String(lng),
        )}&limit=8&radius=0.15`,
        {headers: {Accept: 'application/json'}, signal: ctrl.signal},
      );
      if (!res.ok || !isJsonResponse(res)) return null;
      const data = (await res.json()) as {
        features?: Array<{
          properties?: {
            street?: string;
            housenumber?: string;
            postcode?: string;
            name?: string;
            osm_key?: string;
          };
        }>;
      };
      let bestStreet = '';
      let bestHouse = '';
      let crossStreet = '';
      let postcode = '';
      for (const feat of data.features || []) {
        const p = feat.properties || {};
        if (!postcode && p.postcode) postcode = p.postcode.trim();
        const st = (p.street || (p.osm_key === 'highway' ? p.name : '') || '').trim();
        const hn = (p.housenumber || '').trim();
        if (st && hn) {
          if (!normBase || normalizeRoad(st) === normBase) {
            bestStreet = st;
            bestHouse = hn;
            if (postcode) break;
          } else if (!bestHouse) {
            bestStreet = st;
            bestHouse = hn;
          }
        }
        if (st && normBase && normalizeRoad(st) !== normBase && !crossStreet) {
          if (/^(calle|cl\.?|carrera|cra\.?|kr\.?|avenida|av\.?|diagonal|dg\.?|transversal|tv\.?|autopista)/i.test(st)) {
            crossStreet = st;
          }
        } else if (st && !bestStreet) {
          bestStreet = st;
        }
      }
      return {street: bestStreet, house: bestHouse, cross: crossStreet, postcode};
    } catch {
      return null;
    } finally {
      window.clearTimeout(t);
    }
  })();

  // 2) Try Overpass nearby highways + addr:housenumber + addr:postcode within 70m
  const overpassPromise = (async (): Promise<{
    house: string;
    cross: string;
    postcode: string;
  } | null> => {
    if (streetComplete && !needPostal) return null;
    const query = `[out:json][timeout:3];(nwr(around:50,${lat},${lng})["addr:housenumber"];nwr(around:120,${lat},${lng})["addr:postcode"];way(around:70,${lat},${lng})["highway"]["name"];);out tags 18;`;
    const ctrl = new AbortController();
    const t = window.setTimeout(() => ctrl.abort(), 2800);
    try {
      const res = await fetch(OVERPASS_MIRRORS[0], {
        method: 'POST',
        headers: {'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8'},
        body: `data=${encodeURIComponent(query)}`,
        signal: ctrl.signal,
      });
      if (!res.ok || !isJsonResponse(res)) return null;
      const data = (await res.json()) as {
        elements?: Array<{tags?: Record<string, string>}>;
      };
      let house = '';
      let cross = '';
      let postcode = '';
      for (const el of data.elements || []) {
        const tags = el.tags || {};
        if (!postcode && tags['addr:postcode']) {
          postcode = tags['addr:postcode'].trim();
        }
        if (!house && tags['addr:housenumber']) {
          const elStreet = tags['addr:street'] || '';
          if (!elStreet || !normBase || normalizeRoad(elStreet) === normBase) {
            house = tags['addr:housenumber'].trim();
          }
        }
        const hwName = (tags.name || '').trim();
        if (
          !cross &&
          tags.highway &&
          hwName &&
          normBase &&
          normalizeRoad(hwName) !== normBase &&
          /^(calle|cl\.?|carrera|cra\.?|kr\.?|avenida|av\.?|diagonal|dg\.?|transversal|tv\.?|autopista)/i.test(
            hwName,
          )
        ) {
          cross = hwName;
        }
      }
      return {house, cross, postcode};
    } catch {
      return null;
    } finally {
      window.clearTimeout(t);
    }
  })();

  const [photonRes, overpassRes] = await Promise.allSettled([photonPromise, overpassPromise]);
  const ph = photonRes.status === 'fulfilled' ? photonRes.value : null;
  const ov = overpassRes.status === 'fulfilled' ? overpassRes.value : null;

  const postalCode = (ph?.postcode || ov?.postcode || '').trim();
  if (streetComplete) return {street: cleanRoad, postalCode};

  const resolvedRoad = cleanRoad || ph?.street || '';
  const houseNum = (ph?.house || ov?.house || '').replace(/^#\s*/, '').trim();
  const crossRoad = (ov?.cross || ph?.cross || '').trim();

  if (resolvedRoad && houseNum) {
    return {street: `${resolvedRoad} #${houseNum}`, postalCode};
  }
  if (resolvedRoad && crossRoad) {
    return {street: `${resolvedRoad} con ${crossRoad}`, postalCode};
  }
  return {street: resolvedRoad, postalCode};
}

async function reverseGeocodeViaNominatim(lat: number, lng: number): Promise<{
  formattedAddress: string;
  streetAddress: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
  plusCode: string;
  premiseName: string;
} | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 7000);
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      String(lat),
    )}&lon=${encodeURIComponent(String(lng))}&zoom=18&addressdetails=1&accept-language=es`;
    const res = await fetch(url, {
      headers: {Accept: 'application/json'},
      signal: controller.signal,
    });
    if (!res.ok || !isJsonResponse(res)) return null;
    const data = (await res.json()) as {
      name?: string;
      display_name?: string;
      address?: Record<string, string | undefined>;
    };
    const addr = data.address || {};
    const road = addr.road || addr.pedestrian || addr.footway || addr.path || '';
    const house = (addr.house_number || '').replace(/^#\s*/, '').trim();
    let streetPart = road ? (house ? `${road} #${house}` : road) : '';
    let postalCode = (addr.postcode || '').trim();

    // Enrich bare streets like "Carrera 4W" and missing postal codes in parallel
    if (!hasCompleteStreetNumber(streetPart) || !postalCode) {
      const enriched = await enrichColombianStreetNomenclature(lat, lng, streetPart, !postalCode);
      if (enriched.street) streetPart = enriched.street;
      if (!postalCode && enriched.postalCode) postalCode = enriched.postalCode;
    }

    const neighbourhood = addr.neighbourhood || addr.suburb || addr.quarter || addr.residential || '';
    const city =
      addr.city ||
      addr.town ||
      addr.municipality ||
      addr.village ||
      addr.county ||
      addr.state_district ||
      addr.state ||
      '';
    const state = addr.state && addr.state.toLowerCase() !== city.toLowerCase() ? addr.state : '';
    const country = addr.country || '';
    postalCode = resolvePostalCodeFallback(postalCode, city);

    const premiseCandidate =
      (data.name || '').trim() ||
      addr.mall ||
      addr.shopping_centre ||
      addr.shop ||
      addr.amenity ||
      addr.commercial ||
      addr.retail ||
      addr.building ||
      addr.tourism ||
      addr.leisure ||
      addr.office ||
      '';

    // Avoid repeating the road name as the premise name
    const cleanPremise =
      premiseCandidate && premiseCandidate.toLowerCase() !== road.toLowerCase()
        ? premiseCandidate.trim()
        : '';

    const parts: string[] = [];
    if (streetPart) parts.push(streetPart);
    if (neighbourhood && neighbourhood.toLowerCase() !== city.toLowerCase()) {
      parts.push(neighbourhood);
    }
    if (city) parts.push(city);
    if (state) parts.push(state);
    if (country) parts.push(country);

    const formattedAddress =
      parts.length > 0
        ? parts.join(', ')
        : (data.display_name || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 4)
            .join(', ');

    if (!formattedAddress) return null;

    return {
      formattedAddress,
      streetAddress: streetPart,
      city,
      state,
      country,
      postalCode,
      plusCode: encodePlusCode(lat, lng),
      premiseName: cleanPremise,
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

async function reverseGeocodeViaBigDataCloud(lat: number, lng: number): Promise<{
  formattedAddress: string;
  streetAddress: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
  plusCode: string;
  premiseName: string;
} | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 6000);
  try {
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(
      String(lat),
    )}&longitude=${encodeURIComponent(String(lng))}&localityLanguage=es`;
    const res = await fetch(url, {
      headers: {Accept: 'application/json'},
      signal: controller.signal,
    });
    if (!res.ok || !isJsonResponse(res)) return null;
    const data = (await res.json()) as {
      locality?: string;
      city?: string;
      principalSubdivision?: string;
      countryName?: string;
      postcode?: string;
      localityInfo?: {
        informative?: Array<{name?: string; description?: string; order?: number}>;
      };
    };
    const city = data.city || data.principalSubdivision || '';
    const state =
      data.principalSubdivision && data.principalSubdivision !== city
        ? data.principalSubdivision
        : '';
    const locality = data.locality && data.locality !== city ? data.locality : '';
    const country = data.countryName || '';
    const parts = [locality, city, state, country].filter(Boolean);
    if (parts.length === 0) return null;
    return {
      formattedAddress: parts.join(', '),
      streetAddress: '',
      city,
      state,
      country,
      postalCode: resolvePostalCodeFallback(data.postcode || '', city),
      plusCode: encodePlusCode(lat, lng),
      premiseName: locality || '',
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function reverseGeocodeServer(
  lat: number,
  lng: number,
): Promise<{
  formattedAddress: string;
  streetAddress: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
  plusCode: string;
  premiseName: string;
}> {
  const plusCodeLocal = encodePlusCode(lat, lng);
  const fallback = {
    formattedAddress: `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
    streetAddress: '',
    city: '',
    state: '',
    country: '',
    postalCode: '',
    plusCode: plusCodeLocal,
    premiseName: '',
  };

  // Tier 1: Server-side Google Maps Geocoding proxy (available when running with Express server.ts)
  try {
    const res = await fetch(`/api/maps/geocode?lat=${lat}&lng=${lng}`);
    if (res.status === 429) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    } else if (res.ok && isJsonResponse(res)) {
      const data = (await res.json()) as {
        formattedAddress?: string;
        streetAddress?: string;
        city?: string;
        state?: string;
        country?: string;
        postalCode?: string;
        plusCode?: string;
        premiseName?: string;
        source?: string;
        error?: {status?: string};
      };
      if (data.error?.status === 'RESOURCE_EXHAUSTED') {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      } else if (data.formattedAddress && !isRawCoordinateString(data.formattedAddress)) {
        let streetAddress = (data.streetAddress || '').trim();
        let formattedAddress = data.formattedAddress;
        let postalCode = (data.postalCode || '').trim();
        const city = data.city || '';
        // If Google returned a bare road (e.g. "Carrera 4W") or omitted postalCode, enrich in parallel
        if (!hasCompleteStreetNumber(streetAddress || formattedAddress.split(',')[0] || '') || !postalCode) {
          const baseStreet = streetAddress || formattedAddress.split(',')[0]?.trim() || '';
          const enriched = await enrichColombianStreetNomenclature(lat, lng, baseStreet, !postalCode);
          if (enriched.street && enriched.street !== baseStreet) {
            streetAddress = enriched.street;
            const segs = formattedAddress
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
            if (segs.length > 0 && segs[0].toLowerCase() === baseStreet.toLowerCase()) {
              segs[0] = enriched.street;
              formattedAddress = segs.join(', ');
            } else {
              formattedAddress = `${enriched.street}, ${formattedAddress}`;
            }
          }
          if (!postalCode && enriched.postalCode) {
            postalCode = enriched.postalCode;
          }
        }
        return {
          formattedAddress,
          streetAddress,
          city,
          state: data.state || '',
          country: data.country || '',
          postalCode: resolvePostalCodeFallback(postalCode, city),
          plusCode: data.plusCode || plusCodeLocal,
          premiseName: data.premiseName || '',
        };
      }
    }
  } catch {
    // Fall through to direct client-side geocoders (used on Vercel static SPA & Android APK)
  }

  // Tier 2: Direct OpenStreetMap Nominatim (works natively on Android APK & Vercel without backend)
  const osmResult = await reverseGeocodeViaNominatim(lat, lng);
  if (osmResult) return osmResult;

  // Tier 3: Direct BigDataCloud free client reverse geocoder
  const bdcResult = await reverseGeocodeViaBigDataCloud(lat, lng);
  if (bdcResult) return bdcResult;

  return fallback;
}

const OVERPASS_MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

function classifyPlace(name: string, typeHint = ''): {isBrand: boolean; isMall: boolean} {
  const isBrand = /juan valdez|popsy|cookie\s*jaar|kokoriko/i.test(name);
  const isMall =
    /mall|department_store|shopping/i.test(typeHint) ||
    /centro comercial|c\.?\s*c\.?\s+|mall|plaza comercial|unicentro|andino|alamedas|buenavista|viva\s+|gran estación|titán|salitre|santafé|multiplaza|parque la colina|fontanar/i.test(
      name,
    );
  return {isBrand, isMall};
}

/**
 * Normalizes any standalone Cookie Jaar POI into the combined "Popsy + Cookie Jaar" business unit.
 */
function normalizeBusinessUnitPlaceName(rawName: string): string {
  const clean = rawName.trim();
  if (/cookie\s*jaar/i.test(clean) && !/popsy/i.test(clean)) {
    return clean.replace(/cookie\s*jaar/i, 'Popsy + Cookie Jaar');
  }
  return clean;
}

type RankedNearbyPlace = NearbyPlaceCandidate & {distanceM: number; isBrand: boolean};

async function fetchNearbyPdvViaOverpass(
  lat: number,
  lng: number,
): Promise<RankedNearbyPlace[]> {
  const query = `[out:json][timeout:4];(nwr(around:220,${lat},${lng})["name"]["shop"];nwr(around:220,${lat},${lng})["name"]["amenity"];nwr(around:220,${lat},${lng})["amenity"="fuel"];nwr(around:220,${lat},${lng})["brand"];nwr(around:220,${lat},${lng})["name"]["office"];nwr(around:220,${lat},${lng})["name"]["building"];nwr(around:220,${lat},${lng})["name"]["leisure"];nwr(around:220,${lat},${lng})["name"]["tourism"];nwr(around:220,${lat},${lng})["name"]["healthcare"];);out center 30;`;

  for (const endpoint of OVERPASS_MIRRORS.slice(0, 2)) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3200);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8'},
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal,
      });
      if (!res.ok || !isJsonResponse(res)) continue;
      const data = (await res.json()) as {
        elements?: Array<{
          lat?: number;
          lon?: number;
          center?: {lat: number; lon: number};
          tags?: Record<string, string>;
        }>;
      };
      const elements = data.elements || [];
      if (elements.length === 0) return [];

      const ranked: RankedNearbyPlace[] = [];
      for (const el of elements) {
        const tags = el.tags || {};
        let name = (tags.name || tags.brand || '').trim();
        if (!name || name.length < 2) continue;

        if (tags.amenity === 'fuel' && /^esso\b/i.test(name) && !/bomba|eds|estaci[oó]n/i.test(name)) {
          name = `Bomba de ${name}`;
        }

        const eLat = el.lat ?? el.center?.lat ?? lat;
        const eLng = el.lon ?? el.center?.lon ?? lng;
        const distanceM = Math.round(haversineDistanceMeters(lat, lng, eLat, eLng));
        const typeHint = `${tags.shop || ''} ${tags.amenity || ''} ${tags.building || ''}`;
        const {isBrand, isMall} = classifyPlace(name, typeHint);

        const subtitle =
          tags['addr:street'] ||
          (tags.amenity === 'fuel' ? 'Estación de servicio' : '') ||
          tags.shop ||
          tags.amenity ||
          tags.office ||
          tags.building ||
          'Cerca de tu ubicación';

        ranked.push({name, subtitle, isMall, isBrand, distanceM});
      }
      return ranked;
    } catch {
      // Try next Overpass mirror
    } finally {
      window.clearTimeout(timer);
    }
  }

  return [];
}

/**
 * Fast, CORS-enabled OpenStreetMap Photon reverse POI lookup (works directly on Android APK & Vercel).
 */
async function fetchNearbyPdvViaPhoton(
  lat: number,
  lng: number,
): Promise<RankedNearbyPlace[]> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 4500);
  try {
    const url = `https://photon.komoot.io/reverse?lat=${encodeURIComponent(
      String(lat),
    )}&lon=${encodeURIComponent(String(lng))}&limit=15&radius=0.35`;
    const res = await fetch(url, {
      headers: {Accept: 'application/json'},
      signal: controller.signal,
    });
    if (!res.ok || !isJsonResponse(res)) return [];
    const data = (await res.json()) as {
      features?: Array<{
        geometry?: {coordinates?: [number, number]};
        properties?: {
          name?: string;
          osm_key?: string;
          osm_value?: string;
          street?: string;
          district?: string;
          city?: string;
        };
      }>;
    };

    const ranked: RankedNearbyPlace[] = [];
    for (const feat of data.features || []) {
      const p = feat.properties || {};
      let name = (p.name || '').trim();
      if (!name || name.length < 2) continue;
      // Skip plain highway/street names unless they are named landmarks/places
      if (p.osm_key === 'highway' && !/estación|portal|terminal|parque|plaza/i.test(name)) {
        continue;
      }
      if (p.osm_value === 'fuel' && /^esso\b/i.test(name) && !/bomba|eds|estaci[oó]n/i.test(name)) {
        name = `Bomba de ${name}`;
      }

      const coords = feat.geometry?.coordinates;
      const eLng = typeof coords?.[0] === 'number' ? coords[0] : lng;
      const eLat = typeof coords?.[1] === 'number' ? coords[1] : lat;
      const distanceM = Math.round(haversineDistanceMeters(lat, lng, eLat, eLng));

      const {isBrand, isMall} = classifyPlace(name, `${p.osm_key || ''} ${p.osm_value || ''}`);
      const subtitle = p.street || p.district || p.osm_value || p.city || 'Cerca de tu ubicación';
      ranked.push({name, subtitle, isMall, isBrand, distanceM});
    }
    return ranked;
  } catch {
    return [];
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Fast, CORS-enabled ArcGIS World Geocoder POI lookup (works directly on Android APK & Vercel without API key).
 */
async function fetchNearbyPdvViaArcGis(
  lat: number,
  lng: number,
): Promise<RankedNearbyPlace[]> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5000);
  try {
    const url =
      `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates` +
      `?f=json&location=${encodeURIComponent(`${lng},${lat}`)}` +
      `&category=${encodeURIComponent(
        'POI,Shopping Center,Coffee Shop,Food,Gas Station,Fuel,Shops and Service,Grocery,Pharmacy',
      )}` +
      `&maxLocations=22&outFields=PlaceName,Place_addr,Type`;
    const res = await fetch(url, {
      headers: {Accept: 'application/json'},
      signal: controller.signal,
    });
    if (!res.ok || !isJsonResponse(res)) return [];
    const data = (await res.json()) as {
      candidates?: Array<{
        address?: string;
        location?: {x?: number; y?: number};
        attributes?: {
          PlaceName?: string;
          Place_addr?: string;
          Type?: string;
        };
      }>;
    };

    const ranked: RankedNearbyPlace[] = [];
    for (const cand of data.candidates || []) {
      const attrs = cand.attributes || {};
      let name = (attrs.PlaceName || cand.address || '').trim();
      if (!name || name.length < 2) continue;
      const cLng = typeof cand.location?.x === 'number' ? cand.location.x : lng;
      const cLat = typeof cand.location?.y === 'number' ? cand.location.y : lat;
      const distanceM = Math.round(haversineDistanceMeters(lat, lng, cLat, cLng));
      if (distanceM > 500) continue;
      const typeHint = (attrs.Type || '').trim();
      if (/gas|fuel|petrol/i.test(typeHint) && /^esso\b/i.test(name) && !/bomba|eds|estaci[oó]n/i.test(name)) {
        name = `Bomba de ${name}`;
      }
      const {isBrand, isMall} = classifyPlace(name, typeHint);
      const subtitle =
        (attrs.Place_addr || '').trim() ||
        typeHint ||
        'Cerca de tu ubicación';
      ranked.push({name, subtitle, isMall, isBrand, distanceM});
    }
    return ranked;
  } catch {
    return [];
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchNearbyPdvServer(
  lat: number,
  lng: number,
  forceRefresh = false,
): Promise<{
  detectedPlaceName: string;
  detectedMallName: string;
  nearbyPlaces: NearbyPlaceCandidate[];
}> {
  // 5 decimal places (~1.1 m grid) so walking 5–10 m triggers fresh real-time lookups
  const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
  const empty = {detectedPlaceName: '', detectedMallName: '', nearbyPlaces: []};
  if (!forceRefresh && nearbyPdvCache.has(key)) {
    return nearbyPdvCache.get(key)!;
  }
  const failedAt = nearbyPdvFailedAt.get(key) || 0;
  if (!forceRefresh && failedAt > 0 && Date.now() - failedAt < 12_000) {
    return empty;
  }

  // Tier 1: Server-side Google Places proxy (when Express server.ts is active)
  if (!serverNearbyApiUnavailable) {
    try {
      const res = await fetch('/api/maps/nearby-pdv', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({lat, lng}),
      });
      if (res.status === 429) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      } else if (res.status === 404 || res.status === 405 || !isJsonResponse(res)) {
        serverNearbyApiUnavailable = true;
      } else if (res.ok) {
        const data = (await res.json()) as {
          detectedPlaceName?: string;
          detectedMallName?: string;
          nearbyPlaces?: NearbyPlaceCandidate[];
        };
        const result = {
          detectedPlaceName: (data.detectedPlaceName || '').trim(),
          detectedMallName: (data.detectedMallName || '').trim(),
          nearbyPlaces: Array.isArray(data.nearbyPlaces) ? data.nearbyPlaces : [],
        };
        if (result.detectedPlaceName || result.nearbyPlaces.length > 0) {
          nearbyPdvCache.set(key, result);
          return result;
        }
      }
    } catch {
      // Fall through to direct client-side POI providers on Vercel / Android APK
    }
  }

  // Tier 2: Parallel ArcGIS World Geocoder + OpenStreetMap Overpass + Komoot Photon nearby POIs
  const [arcgisRes, overpassRes, photonRes] = await Promise.allSettled([
    fetchNearbyPdvViaArcGis(lat, lng),
    fetchNearbyPdvViaOverpass(lat, lng),
    fetchNearbyPdvViaPhoton(lat, lng),
  ]);

  const combined = [
    ...(arcgisRes.status === 'fulfilled' ? arcgisRes.value : []),
    ...(overpassRes.status === 'fulfilled' ? overpassRes.value : []),
    ...(photonRes.status === 'fulfilled' ? photonRes.value : []),
  ];

  // Dedupe keeping the smallest measured distance for duplicate names
  const bestByName = new Map<string, RankedNearbyPlace>();
  for (const item of combined) {
    const lower = item.name.toLowerCase();
    const existing = bestByName.get(lower);
    if (!existing || item.distanceM < existing.distanceM) {
      bestByName.set(lower, item);
    }
  }
  const deduped = Array.from(bestByName.values());

  // Priority ranking focused on true physical closeness:
  // 1) Target brands (Popsy, Juan Valdez, Popsy + Kokoriko) within 100 m
  // 2) Truly closest business/landmark (e.g. Rappi, Bomba de Esso, store) within 55 m
  // 3) Shopping malls within 180 m
  // 4) Remaining places strictly by distance in meters
  const tierOf = (p: RankedNearbyPlace): number => {
    if (p.isBrand && p.distanceM <= 100) return 0;
    if (p.distanceM <= 55) return 1;
    if (p.isMall && p.distanceM <= 180) return 2;
    if (p.isBrand && p.distanceM <= 180) return 3;
    return 4;
  };

  deduped.sort((a, b) => {
    const ta = tierOf(a);
    const tb = tierOf(b);
    if (ta !== tb) return ta - tb;
    return a.distanceM - b.distanceM;
  });

  if (deduped.length > 0) {
    const topRanked = deduped.slice(0, 15);
    const nearbyPlaces: NearbyPlaceCandidate[] = topRanked.map(
      ({name, subtitle, isMall, isBrand, distanceM}) => ({
        name: normalizeBusinessUnitPlaceName(name),
        subtitle,
        isMall,
        isBrand,
        distanceM,
      }),
    );
    const brandMatch = nearbyPlaces.find((p) => p.isBrand && (p.distanceM ?? 999) <= 100);
    const ultraClose = nearbyPlaces.find((p) => (p.distanceM ?? 999) <= 55);
    const mallMatch = nearbyPlaces.find((p) => p.isMall && (p.distanceM ?? 999) <= 180);
    const detectedMallName = mallMatch?.name || '';
    const detectedPlaceName =
      brandMatch?.name || ultraClose?.name || detectedMallName || nearbyPlaces[0]?.name || '';

    const result = {detectedPlaceName, detectedMallName, nearbyPlaces};
    nearbyPdvCache.set(key, result);
    nearbyPdvFailedAt.delete(key);
    return result;
  }

  nearbyPdvFailedAt.set(key, Date.now());
  return empty;
}

/**
 * Matches and ranks registered Album PDVs (leader/admin stores) against live GPS,
 * city, and street address. Sets `isNearbyMatch: true` ONLY when the store is genuinely
 * nearby (<= 350 m by GPS OR strong address keyword match) so distant stores never
 * override real local landmarks like Rappi or Bomba de Esso.
 */
export function matchRegisteredPdvsToLocation(
  pdvs: AlbumPdvRecord[],
  lat: number | null,
  lng: number | null,
  city?: string,
  address?: string,
): NearbyPlaceCandidate[] {
  if (!Array.isArray(pdvs) || pdvs.length === 0) return [];
  const norm = (s: string) =>
    (s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();

  const normCity = norm(city || '');
  const normAddr = norm(address || '');

  const brandLabelFor = (marca: AlbumPdvRecord['marca']): string => {
    if (marca === 'JUAN_VALDEZ') return 'Juan Valdez';
    if (marca === 'POPSY_KOKORIKO' || marca === 'COOKIE_JAAR') return 'Popsy + Cookie Jaar';
    return 'Popsy';
  };

  type ScoredPdv = {
    candidate: NearbyPlaceCandidate;
    hasCoords: boolean;
    distanceM: number;
    textScore: number;
  };

  const scored: ScoredPdv[] = [];
  for (const pdv of pdvs) {
    if (pdv.active === false) continue;
    const hasCoords =
      typeof lat === 'number' &&
      typeof lng === 'number' &&
      typeof pdv.lat === 'number' &&
      typeof pdv.lng === 'number' &&
      Number.isFinite(pdv.lat) &&
      Number.isFinite(pdv.lng);

    const distanceM = hasCoords
      ? Math.round(haversineDistanceMeters(lat!, lng!, pdv.lat!, pdv.lng!))
      : Number.POSITIVE_INFINITY;

    let textScore = 0;
    const pdvCity = norm(pdv.ciudad);
    const pdvName = norm(pdv.nombrePdv);
    const pdvKeywords = norm(pdv.palabrasClaveOcr || '');
    if (normCity && pdvCity && (normCity.includes(pdvCity) || pdvCity.includes(normCity))) {
      textScore += 40;
    }
    if (normAddr) {
      const tokens = `${pdvName} ${pdvKeywords}`
        .split(/[\s,]+/)
        .filter((t) => t.length >= 4 && !['popsy', 'juan', 'valdez', 'cookie', 'jaar', 'kokoriko', 'centro', 'comercial'].includes(t));
      for (const tok of tokens) {
        if (normAddr.includes(tok)) textScore += 25;
      }
    }

    const isNearbyMatch = (hasCoords && distanceM <= 350) || textScore >= 65;
    const brandLabel = brandLabelFor(pdv.marca);
    const subtitleParts = [brandLabel, pdv.ciudad, pdv.codigoPdv].filter(Boolean);

    scored.push({
      hasCoords,
      distanceM,
      textScore,
      candidate: {
        name: pdv.nombrePdv,
        subtitle: subtitleParts.join(' · '),
        isMall: false,
        isBrand: true,
        isRegistered: true,
        isNearbyMatch,
        brandLabel,
        distanceM: hasCoords ? distanceM : undefined,
      },
    });
  }

  scored.sort((a, b) => {
    // 1) GPS-pinned registered PDVs sorted strictly by closest meters first
    if (a.hasCoords && b.hasCoords) return a.distanceM - b.distanceM;
    if (a.hasCoords && a.distanceM <= 25_000) return -1;
    if (b.hasCoords && b.distanceM <= 25_000) return 1;
    // 2) Same city / address keyword match
    if (a.textScore !== b.textScore) return b.textScore - a.textScore;
    // 3) Alphabetical fallback
    return a.candidate.name.localeCompare(b.candidate.name, 'es');
  });

  return scored.map((s) => s.candidate);
}

/**
 * Formats an intuitive Point of Sale / Landmark name from GPS-detected store/mall/business.
 * Keeps real nearby places (e.g. "Rappi", "Bomba de Esso", "No aplica") intact instead of
 * forcing an unrelated brand name when not inside a matching mall.
 */
export function resolveSmartPdvName(
  templateId: TemplatePresetId,
  detectedPlaceName?: string,
  detectedMallName?: string,
): string {
  const cleanPlace = normalizeBusinessUnitPlaceName(detectedPlaceName || '');
  if (cleanPlace && /^no aplica$/i.test(cleanPlace)) return 'No aplica';

  const rawMall = (detectedMallName || '').trim();
  const shortMall = rawMall
    .replace(/^centro comercial\s+/i, '')
    .replace(/^c\.?\s*c\.?\s+/i, '')
    .replace(/^mall\s+/i, '')
    .trim();

  // If a concrete non-mall business/landmark was detected right next to the user (e.g. Rappi, Bomba de Esso), preserve it!
  const isPlaceDifferentFromMall =
    Boolean(cleanPlace) && (!rawMall || cleanPlace.toLowerCase() !== rawMall.toLowerCase());

  if (templateId === 'juan_valdez') {
    if (/juan valdez/i.test(cleanPlace)) return cleanPlace;
    if (isPlaceDifferentFromMall) return cleanPlace;
    if (shortMall) return `Juan Valdez ${shortMall}`;
    return cleanPlace;
  }
  if (templateId === 'popsy') {
    if (/popsy/i.test(cleanPlace)) return cleanPlace;
    if (isPlaceDifferentFromMall) return cleanPlace;
    if (shortMall) return `Popsy ${shortMall}`;
    return cleanPlace;
  }
  if (templateId === 'popsy_cookie_jaar') {
    if (/popsy\s*\+\s*cookie\s*jaar/i.test(cleanPlace)) return cleanPlace;
    if (isPlaceDifferentFromMall) return cleanPlace;
    if (shortMall) return `Popsy + Cookie Jaar ${shortMall}`;
    return cleanPlace;
  }
  return cleanPlace || rawMall;
}

export async function fetchLiveWeather(lat: number, lng: number): Promise<string> {
  // Tier 1: Server-side proxy
  try {
    const res = await fetch(`/api/weather?lat=${lat}&lng=${lng}`);
    if (res.ok && isJsonResponse(res)) {
      const data = (await res.json()) as {label?: string};
      if (data.label) return data.label;
    }
  } catch {
    // Fall through to direct Open-Meteo API
  }

  // Tier 2: Direct Open-Meteo CORS API (works on Vercel static SPA & Android APK)
  try {
    const res = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(
        String(lat),
      )}&longitude=${encodeURIComponent(String(lng))}&current=temperature_2m,weather_code&timezone=auto`,
    );
    if (!res.ok || !isJsonResponse(res)) return '';
    const data = (await res.json()) as {
      current?: {temperature_2m?: number; weather_code?: number};
    };
    if (typeof data.current?.temperature_2m === 'number') {
      const temp = Math.round(data.current.temperature_2m);
      const desc = mapWmoWeatherCodeSpanish(data.current.weather_code);
      return `${temp}°C · ${desc}`;
    }
    return '';
  } catch {
    return '';
  }
}

export async function loadStaticMiniMapImage(lat: number, lng: number): Promise<HTMLImageElement | null> {
  try {
    const res = await fetch(`/api/maps/static?lat=${lat}&lng=${lng}&zoom=16`);
    if (res.status === 429) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      return null;
    }
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !ct.startsWith('image/')) return null;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    return await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(null);
      };
      img.src = url;
    });
  } catch {
    return null;
  }
}

/**
 * Generates an authoritative 14-character uppercase alphanumeric Photo Code
 * matching Timemark format (e.g., ERKA3GUB3K1XWD).
 */
export function generatePhotoCode14(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(14);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 14; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let code = '';
  for (let i = 0; i < 14; i++) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return code;
}

export async function computeBlobSha256(blob: Blob): Promise<string> {
  try {
    const buf = await blob.arrayBuffer();
    const hashBuf = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return '';
  }
}

export function formatCoordinates(lat: number | null, lng: number | null, format: CoordFormatOption): string {
  if (lat === null || lng === null) return 'Buscando GPS...';
  const latDir = lat >= 0 ? 'N' : 'S';
  const lngDir = lng >= 0 ? 'E' : 'O';
  if (format === 'decimal') {
    return `${Math.abs(lat).toFixed(6)}°${latDir}, ${Math.abs(lng).toFixed(6)}°${lngDir}`;
  }
  const toDms = (val: number) => {
    const abs = Math.abs(val);
    const d = Math.floor(abs);
    const mFloat = (abs - d) * 60;
    const m = Math.floor(mFloat);
    const s = ((mFloat - m) * 60).toFixed(1);
    return `${d}°${m}'${s}"`;
  };
  return `${toDms(lat)}${latDir} ${toDms(lng)}${lngDir}`;
}

export function formatCompassDirection(azimuthDeg: number | null): string {
  if (azimuthDeg === null || !Number.isFinite(azimuthDeg)) return '--°';
  const deg = ((Math.round(azimuthDeg) % 360) + 360) % 360;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  const idx = Math.round(deg / 45) % 8;
  return `${deg}° ${dirs[idx]}`;
}

export function formatSpanishDateParts(date: Date, format24h = true): {
  timeStr: string;
  dateStr: string;
  dayShort: string;
  dateKey: string;
  fileStamp: string;
} {
  const pad = (n: number) => String(n).padStart(2, '0');
  const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const days = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

  const hours = date.getHours();
  const minutes = date.getMinutes();
  const timeStr = format24h
    ? `${pad(hours)}:${pad(minutes)}`
    : `${pad(hours % 12 || 12)}:${pad(minutes)} ${hours >= 12 ? 'PM' : 'AM'}`;

  const dateStr = `${date.getDate()} de ${months[date.getMonth()]} ${date.getFullYear()}`;
  const dayShort = days[date.getDay()];
  const dateKey = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const fileStamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(hours)}${pad(minutes)}${pad(date.getSeconds())}`;

  return {timeStr, dateStr, dayShort, dateKey, fileStamp};
}

export function buildAutoFileName(
  pattern: string,
  projectPrefix: string,
  date: Date,
  ext: 'jpg' | 'webm' | 'mp4',
  stepLabel?: string,
): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const fecha = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const hora = `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  const safePrefix = (projectPrefix || 'GEOCAM').replace(/[^A-Za-z0-9_-]/g, '').toUpperCase();
  const safeStep = stepLabel
    ? '_' +
      stepLabel
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^A-Za-z0-9]+/g, '_')
        .slice(0, 24)
    : '';
  const base = (pattern || '{PROYECTO}_{FECHA}_{HORA}')
    .replace(/\{PROYECTO\}/gi, safePrefix)
    .replace(/\{FECHA\}/gi, fecha)
    .replace(/\{HORA\}/gi, hora);
  return `${base}${safeStep}.${ext}`;
}
