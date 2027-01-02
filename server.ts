import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import JSZip from 'jszip';
import {GoogleGenAI} from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;

app.use(express.json({limit: '25mb'}));

const sharedAi =
  process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
    ? new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
      })
    : null;

const audioAi =
  process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
    ? new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        apiVersion: 'v1beta',
        httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
      })
    : null;

function getGeminiClient(): GoogleGenAI | null {
  return sharedAi;
}

function getAudioGeminiClient(): GoogleGenAI | null {
  return audioAi;
}

function getMapsApiKey(): string | null {
  const key = process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY;
  if (!key || key === 'MY_GOOGLE_MAPS_API_KEY') return null;
  return key;
}

// 1. Authoritative Network Time Oracle (Antifraud clock drift verification)
app.get('/api/time', (_req, res) => {
  const now = new Date();
  res.json({
    epochMs: now.getTime(),
    iso: now.toISOString(),
    source: 'geocam-network-clock',
  });
});

// 2. Server-side Reverse Geocoding Proxy (Google Maps Geocoding REST API - avoids CORS CF1)
app.get('/api/maps/geocode', async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    res.status(400).json({error: 'Coordenadas inválidas.'});
    return;
  }

  const mapsKey = getMapsApiKey();
  if (!mapsKey) {
    res.json({
      formattedAddress: `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
      city: '',
      country: '',
      postalCode: '',
      plusCode: '',
      source: 'coordinates',
    });
    return;
  }

  try {
    const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${encodeURIComponent(
      `${lat},${lng}`,
    )}&language=es&key=${encodeURIComponent(mapsKey)}`;
    const response = await fetch(url);
    if (response.status === 429) {
      res.status(429).json({
        error: {status: 'RESOURCE_EXHAUSTED', message: 'Límite de cuota de Google Maps alcanzado.'},
      });
      return;
    }
    const data = (await response.json()) as {
      status?: string;
      error_message?: string;
      plus_code?: {compound_code?: string; global_code?: string};
      results?: Array<{
        formatted_address?: string;
        plus_code?: {compound_code?: string; global_code?: string};
        address_components?: Array<{long_name: string; short_name?: string; types: string[]}>;
      }>;
    };

    if (data.status === 'OVER_QUERY_LIMIT') {
      res.status(429).json({
        error: {status: 'RESOURCE_EXHAUSTED', message: data.error_message || 'OVER_QUERY_LIMIT'},
      });
      return;
    }

    const results = data.results || [];
    const first = results[0];
    const plusCode =
      data.plus_code?.compound_code ||
      first?.plus_code?.compound_code ||
      data.plus_code?.global_code ||
      first?.plus_code?.global_code ||
      '';

    // Scan all results to capture complete street nomenclature, neighborhood, city, state, postal code, and premise
    let postalCode = '';
    let premiseName = '';
    let route = '';
    let streetNumber = '';
    let neighborhood = '';
    let city = '';
    let state = '';
    let country = '';
    let bestFormattedAddress = '';

    for (const r of results) {
      const comps = r.address_components || [];
      const rRoute = comps.find((c) => c.types.includes('route'))?.long_name || '';
      const rNum = comps.find((c) => c.types.includes('street_number'))?.long_name || '';
      if (rRoute && rNum && (!route || !streetNumber)) {
        route = rRoute;
        streetNumber = rNum;
        if (!bestFormattedAddress && r.formatted_address) {
          bestFormattedAddress = r.formatted_address;
        }
      } else if (rRoute && !route) {
        route = rRoute;
      }
      if (!neighborhood) {
        const nb = comps.find(
          (c) =>
            c.types.includes('neighborhood') ||
            c.types.includes('sublocality_level_1') ||
            c.types.includes('sublocality'),
        );
        if (nb?.long_name) neighborhood = nb.long_name;
      }
      if (!city) {
        const c = comps.find(
          (comp) => comp.types.includes('locality') || comp.types.includes('administrative_area_level_2'),
        );
        if (c?.long_name) city = c.long_name;
      }
      if (!state) {
        const st = comps.find((comp) => comp.types.includes('administrative_area_level_1'));
        if (st?.long_name) state = st.long_name;
      }
      if (!country) {
        const co = comps.find((comp) => comp.types.includes('country'));
        if (co?.long_name) country = co.long_name;
      }
      if (!postalCode) {
        const pc = comps.find((c) => c.types.includes('postal_code'));
        if (pc?.long_name) postalCode = pc.long_name;
      }
      if (!premiseName) {
        const poi = comps.find(
          (c) =>
            c.types.includes('point_of_interest') ||
            c.types.includes('establishment') ||
            c.types.includes('premise'),
        );
        if (poi?.long_name && poi.long_name.length >= 3) {
          premiseName = poi.long_name;
        }
      }
    }

    // Build complete Colombian/LatAm street nomenclature (e.g. "Carrera 4W #32-18")
    let streetAddress = '';
    if (route && streetNumber) {
      const normalizedNum = streetNumber.replace(/^#\s*/, '').trim();
      streetAddress = `${route} #${normalizedNum}`;
    } else {
      // Fallback: check if any result formatted_address starts with a numbered street (contains # or digit range)
      const numberedResult = results.find(
        (r) => r.formatted_address && /#\s*\d|\b\d+\s*-\s*\d+\b/.test(r.formatted_address.split(',')[0] || ''),
      );
      if (numberedResult?.formatted_address) {
        streetAddress = numberedResult.formatted_address.split(',')[0].trim();
        if (!bestFormattedAddress) bestFormattedAddress = numberedResult.formatted_address;
      } else {
        streetAddress = route;
      }
    }

    const cleanState = state && state.toLowerCase() !== city.toLowerCase() ? state : '';
    const assembledParts: string[] = [];
    if (streetAddress) assembledParts.push(streetAddress);
    if (neighborhood && neighborhood.toLowerCase() !== city.toLowerCase()) {
      assembledParts.push(neighborhood);
    }
    if (city) assembledParts.push(city);
    if (cleanState) assembledParts.push(cleanState);
    if (country) assembledParts.push(country);

    const formattedAddress =
      assembledParts.length >= 2
        ? assembledParts.join(', ')
        : bestFormattedAddress || first?.formatted_address || '';

    if (!formattedAddress) {
      res.json({
        formattedAddress: `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
        streetAddress: '',
        city: '',
        state: '',
        country: '',
        postalCode,
        plusCode,
        premiseName,
        source: 'coordinates',
      });
      return;
    }

    res.json({
      formattedAddress,
      streetAddress,
      city,
      state: cleanState,
      country,
      postalCode,
      plusCode,
      premiseName,
      source: 'google-geocoding',
    });
  } catch (err) {
    console.error('Geocode proxy error:', err);
    res.json({
      formattedAddress: `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
      streetAddress: '',
      city: '',
      state: '',
      country: '',
      postalCode: '',
      plusCode: '',
      premiseName: '',
      source: 'coordinates',
    });
  }
});

// 2b. Server-side Nearby PDV / Mall / Landmark Detection (Google Maps Places API New - places:searchNearby)
app.post('/api/maps/nearby-pdv', async (req, res) => {
  const {lat, lng} = (req.body || {}) as {lat?: unknown; lng?: unknown};
  const nLat = Number(lat);
  const nLng = Number(lng);
  if (!Number.isFinite(nLat) || !Number.isFinite(nLng) || nLat < -90 || nLat > 90 || nLng < -180 || nLng > 180) {
    res.status(400).json({error: 'Coordenadas inválidas.'});
    return;
  }

  const mapsKey = getMapsApiKey();
  if (!mapsKey) {
    res.json({detectedPlaceName: '', detectedMallName: '', nearbyPlaces: []});
    return;
  }

  const haversineMeters = (lat1: number, lng1: number, lat2: number, lng2: number): number => {
    const R = 6371000;
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  };

  try {
    const response = await fetch('https://places.googleapis.com/v1/places:searchNearby', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': mapsKey,
        'X-Goog-FieldMask':
          'places.id,places.displayName,places.primaryType,places.types,places.shortFormattedAddress,places.location,places.containingPlaces',
        'X-Goog-Maps-Solution-ID': 'gmp_git_agentskills_v1',
      },
      body: JSON.stringify({
        maxResultCount: 18,
        rankPreference: 'DISTANCE',
        languageCode: 'es',
        locationRestriction: {
          circle: {
            center: {latitude: nLat, longitude: nLng},
            radius: 220.0,
          },
        },
      }),
    });

    if (response.status === 429) {
      res.status(429).json({
        error: {status: 'RESOURCE_EXHAUSTED', message: 'Límite de cuota de Google Places alcanzado.'},
      });
      return;
    }
    if (!response.ok) {
      res.json({detectedPlaceName: '', detectedMallName: '', nearbyPlaces: []});
      return;
    }

    const data = (await response.json()) as {
      places?: Array<{
        id?: string;
        displayName?: {text?: string};
        primaryType?: string;
        types?: string[];
        shortFormattedAddress?: string;
        location?: {latitude?: number; longitude?: number};
        containingPlaces?: Array<{name?: string; id?: string}>;
      }>;
    };

    const rawPlaces = data.places || [];
    const seen = new Set<string>();
    const candidates: Array<{
      name: string;
      subtitle: string;
      isMall: boolean;
      isBrand: boolean;
      distanceM: number;
    }> = [];

    let detectedMallName = '';
    let detectedBrandPlace = '';

    for (const p of rawPlaces) {
      let name = (p.displayName?.text || '').trim();
      if (!name) continue;

      const types = p.types || [];
      const isFuel = p.primaryType === 'gas_station' || types.includes('gas_station');
      if (isFuel && /^esso\b/i.test(name) && !/bomba|eds|estaci[oó]n/i.test(name)) {
        name = `Bomba de ${name}`;
      }

      const lower = name.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);

      const pLat = typeof p.location?.latitude === 'number' ? p.location.latitude : nLat;
      const pLng = typeof p.location?.longitude === 'number' ? p.location.longitude : nLng;
      const distanceM = haversineMeters(nLat, nLng, pLat, pLng);

      const isMall =
        p.primaryType === 'shopping_mall' ||
        types.includes('shopping_mall') ||
        /centro comercial|mall|unicentro|plaza|multiplaza|galer[ií]a/i.test(name);
      const isBrand = /juan valdez|popsy|kokoriko|cookie\s*jaar/i.test(name);

      if (isMall && !detectedMallName && distanceM <= 180) {
        detectedMallName = name;
      }
      if (isBrand && !detectedBrandPlace && distanceM <= 120) {
        detectedBrandPlace = name;
      }

      candidates.push({
        name,
        subtitle: (p.shortFormattedAddress || '').trim(),
        isMall,
        isBrand,
        distanceM,
      });
    }

    candidates.sort((a, b) => a.distanceM - b.distanceM);

    // Prioritize exact close brand store (<=120m), otherwise true closest place/landmark (e.g. Rappi, Bomba de Esso), then mall
    const ultraClose = candidates[0] && candidates[0].distanceM <= 55 ? candidates[0].name : '';
    const detectedPlaceName =
      detectedBrandPlace || ultraClose || detectedMallName || candidates[0]?.name || '';

    res.json({
      detectedPlaceName,
      detectedMallName,
      nearbyPlaces: candidates.slice(0, 10).map(({name, subtitle, isMall, isBrand, distanceM}) => ({
        name,
        subtitle,
        isMall,
        isBrand,
        distanceM,
      })),
    });
  } catch (err) {
    console.error('Nearby PDV proxy error:', err);
    res.json({detectedPlaceName: '', detectedMallName: '', nearbyPlaces: []});
  }
});

// 3. Server-side Static Mini-Map Proxy (avoids canvas tainting when burning mini-map onto watermark)
app.get('/api/maps/static', async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const zoom = Math.min(20, Math.max(10, Number(req.query.zoom) || 16));
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    res.status(400).send('Invalid coordinates');
    return;
  }

  const mapsKey = getMapsApiKey();
  if (!mapsKey) {
    res.status(404).send('Maps key not configured');
    return;
  }

  try {
    const url = `https://maps.googleapis.com/maps/api/staticmap?center=${lat},${lng}&zoom=${zoom}&size=240x240&scale=2&maptype=roadmap&language=es&markers=color:blue%7C${lat},${lng}&key=${encodeURIComponent(
      mapsKey,
    )}`;
    const response = await fetch(url);
    if (response.status === 429) {
      res.status(429).json({error: {status: 'RESOURCE_EXHAUSTED'}});
      return;
    }
    if (!response.ok) {
      res.status(response.status).send('Static map unavailable');
      return;
    }
    const buf = Buffer.from(await response.arrayBuffer());
    res.setHeader('Content-Type', response.headers.get('content-type') || 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(buf);
  } catch (err) {
    console.error('Static map proxy error:', err);
    res.status(502).send('Static map error');
  }
});

// 4. Live Weather by GPS (Open-Meteo, free & no API key required)
const WEATHER_CODES_ES: Record<number, string> = {
  0: 'Despejado',
  1: 'Mayormente despejado',
  2: 'Parcialmente nublado',
  3: 'Nublado',
  45: 'Neblina',
  48: 'Niebla densa',
  51: 'Llovizna ligera',
  53: 'Llovizna',
  55: 'Llovizna fuerte',
  61: 'Lluvia ligera',
  63: 'Lluvia moderada',
  65: 'Lluvia fuerte',
  80: 'Chubascos',
  95: 'Tormenta',
};

app.get('/api/weather', async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    res.status(400).json({error: 'Coordenadas inválidas.'});
    return;
  }

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,weather_code,wind_speed_10m&timezone=auto`;
    const response = await fetch(url);
    if (!response.ok) {
      res.status(502).json({error: 'Clima no disponible'});
      return;
    }
    const data = (await response.json()) as {
      current?: {temperature_2m?: number; weather_code?: number; wind_speed_10m?: number};
    };
    const temp = data.current?.temperature_2m;
    const code = data.current?.weather_code ?? 0;
    const wind = data.current?.wind_speed_10m;
    const condition = WEATHER_CODES_ES[code] || 'Variable';
    res.json({
      temperatureC: typeof temp === 'number' ? Math.round(temp) : null,
      condition,
      windKmh: typeof wind === 'number' ? Math.round(wind) : null,
      label: typeof temp === 'number' ? `${Math.round(temp)}°C · ${condition}` : condition,
    });
  } catch (err) {
    console.error('Weather error:', err);
    res.status(502).json({error: 'No se pudo consultar el clima'});
  }
});

// 5. Gemini Antifraud Visual Forensics Endpoint (Server-side @google/genai Interactions API)
app.post('/api/ai/verify', async (req, res) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'El análisis con IA requiere una clave GEMINI_API_KEY configurada en Ajustes > Secretos.',
    });
    return;
  }

  const {imageBase64, mimeType, metadataSummary} = req.body as {
    imageBase64?: string;
    mimeType?: string;
    metadataSummary?: string;
  };

  if (!imageBase64 || typeof imageBase64 !== 'string') {
    res.status(400).json({error: 'Se requiere una imagen en formato base64 para analizar.'});
    return;
  }

  const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
  const safeMime = mimeType && mimeType.startsWith('image/') ? mimeType : 'image/jpeg';

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      system_instruction:
        'Eres un auditor forense de evidencia fotográfica de campo. Analiza la imagen proporcionada para detectar posibles señales de manipulación digital, edición del sello/marca de agua, fotos tomadas a otra pantalla (re-fotografiado), inconsistencias de iluminación o generación por IA. Responde únicamente en español claro y profesional.',
      input: [
        {
          type: 'image',
          mime_type: safeMime,
          data: cleanBase64,
        },
        {
          type: 'text',
          text: `Evalúa la autenticidad visual de esta evidencia de campo. Contexto registrado: ${
            metadataSummary || 'Sin metadatos adicionales.'
          }. Devuelve un veredicto estructurado JSON.`,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            verdict: {
              type: 'string',
              description: 'Uno de: authentica, revision_recomendada, sospechosa',
            },
            confidenceScore: {
              type: 'number',
              description: 'Nivel de confianza de 0 a 100',
            },
            summary: {
              type: 'string',
              description: 'Resumen breve en 1 o 2 frases del dictamen forense en español.',
            },
            findings: {
              type: 'array',
              items: {type: 'string'},
              description: 'Lista de 2 a 4 observaciones técnicas concretas.',
            },
            detectedScene: {
              type: 'string',
              description: 'Descripción corta de la escena de campo observada.',
            },
            aiGeneratedSuspected: {
              type: 'boolean',
              description: 'true si hay indicios claros de generación por IA o edición sintética.',
            },
            screenPhotoSuspected: {
              type: 'boolean',
              description: 'true si parece una foto tomada a la pantalla de otro monitor o celular.',
            },
          },
          required: [
            'verdict',
            'confidenceScore',
            'summary',
            'findings',
            'detectedScene',
            'aiGeneratedSuspected',
            'screenPhotoSuspected',
          ],
        },
      },
    });

    const raw = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(raw);
    res.json(parsed);
  } catch (err: unknown) {
    console.error('Gemini verify error:', err);
    const msg = err instanceof Error ? err.message : 'Error al analizar la imagen con IA.';
    res.status(502).json({error: msg});
  }
});

// 6. Gemini Smart Semantic Search across Teamspace Captures
app.post('/api/ai/search', async (req, res) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'La búsqueda inteligente con IA requiere GEMINI_API_KEY en el servidor.',
    });
    return;
  }

  const {query, items} = req.body as {
    query?: string;
    items?: Array<{
      id: string;
      fileName: string;
      projectName: string;
      address: string;
      notes: string;
      tags: string[];
      capturedAtIso: string;
      authorName: string;
      photoCode: string;
      templateName: string;
      mediaType: string;
    }>;
  };

  if (!query || !Array.isArray(items)) {
    res.status(400).json({error: 'Consulta o lista de elementos inválida.'});
    return;
  }

  if (items.length === 0) {
    res.json({matchedIds: [], explanation: 'No hay capturas registradas para buscar.'});
    return;
  }

  try {
    const compact = items.slice(0, 120);
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      generation_config: {thinking_level: 'low'},
      system_instruction:
        'Eres el motor de búsqueda semántica de GeoCam Teamspace. Recibes una consulta en lenguaje natural en español y un catálogo JSON de evidencias de campo. Selecciona los IDs relevantes por significado, fecha, ubicación, proyecto, notas, autor, tipo o etiquetas.',
      input: `Consulta del usuario: "${query}"\n\nEvidencias disponibles:\n${JSON.stringify(compact)}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            matchedIds: {
              type: 'array',
              items: {type: 'string'},
              description: 'IDs de las evidencias que coinciden con la búsqueda.',
            },
            explanation: {
              type: 'string',
              description: 'Breve explicación de 1 frase en español sobre los resultados encontrados.',
            },
          },
          required: ['matchedIds', 'explanation'],
        },
      },
    });

    const raw = interaction.output_text?.trim() || '{"matchedIds":[],"explanation":""}';
    res.json(JSON.parse(raw));
  } catch (err: unknown) {
    console.error('Gemini search error:', err);
    const msg = err instanceof Error ? err.message : 'Error en la búsqueda inteligente.';
    res.status(502).json({error: msg});
  }
});

// 6b. Gemini Audio Transcription Endpoint (Voice-to-text dictation fallback via gemini-3.5-transcribe)
app.post('/api/ai/transcribe', async (req, res) => {
  const client = getAudioGeminiClient();
  if (!client) {
    res.status(503).json({
      error: 'El dictado por audio en servidor requiere GEMINI_API_KEY configurada.',
    });
    return;
  }

  const {audioBase64, mimeType} = req.body as {
    audioBase64?: string;
    mimeType?: string;
  };

  if (!audioBase64 || typeof audioBase64 !== 'string') {
    res.status(400).json({error: 'Audio inválido para transcribir.'});
    return;
  }

  const cleanBase64 = audioBase64.replace(/^data:audio\/[a-zA-Z0-9+.-]+;base64,/, '');
  const safeMime =
    mimeType && mimeType.startsWith('audio/')
      ? mimeType.split(';')[0]
      : 'audio/webm';

  try {
    const interaction = await client.interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        {
          type: 'audio',
          data: cleanBase64,
          mime_type: safeMime,
        },
        {
          type: 'text',
          text: 'Transcribe este dictado de campo en español de forma clara y exacta, sin comentarios adicionales.',
        },
      ],
      store: false,
    });
    const text = (interaction.output_text || '').trim();
    res.json({text});
  } catch (err: unknown) {
    console.error('Gemini transcribe error:', err);
    const msg = err instanceof Error ? err.message : 'No se pudo transcribir el audio.';
    res.status(502).json({error: msg});
  }
});

// 7. Outbound Webhook Dispatcher (with SSRF protection)
function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host.endsWith('.internal') ||
      host.endsWith('.local')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

app.post('/api/webhooks/dispatch', async (req, res) => {
  const {webhookUrl, payload} = req.body as {webhookUrl?: string; payload?: unknown};
  if (!webhookUrl || typeof webhookUrl !== 'string' || !isSafeExternalUrl(webhookUrl)) {
    res.status(400).json({error: 'URL de webhook inválida. Debe usar HTTPS hacia un destino externo.'});
    return;
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'User-Agent': 'GeoCam-Webhook/1.0'},
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    res.json({ok: response.ok, status: response.status});
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Error enviando webhook.';
    res.status(502).json({error: msg});
  }
});

// 7b. Costa Sur Photo Album — Secure Google Apps Script Proxy (strict host + action allowlist)
const COSTA_SUR_ALLOWED_ACTIONS = new Set([
  'ping',
  'inicializarEsquemaYPermisos',
  'obtenerListaPdvsPublica',
  'iniciarSesion',
  'subirFoto',
  'marcarNoAplica',
  'eliminarFoto',
  'actualizarEstadoFoto',
  'obtenerImagenesBase64',
  'estadoEmisionMensual',
  'guardarPresentacionMensualDrive',
]);

const COSTA_SUR_VALID_SLOTS = [
  'Aviso noche - Frente',
  'Aviso noche - Lateral 1',
  'Aviso noche - Lateral 2',
  'Zona experiencia (sillas unicolor)',
  'Parque infantil',
  'Evidencia adicional',
];

function isValidAppsScriptUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host !== 'script.google.com' && host !== 'script.googleusercontent.com') {
      return false;
    }
    if (parsed.username || parsed.password || parsed.port) return false;
    const pathLower = parsed.pathname.toLowerCase();
    return pathLower.startsWith('/macros/') || pathLower.startsWith('/a/');
  } catch {
    return false;
  }
}

app.post('/api/costa-sur/proxy', async (req, res) => {
  const {scriptUrl, action, payload} = (req.body || {}) as {
    scriptUrl?: unknown;
    action?: unknown;
    payload?: unknown;
  };

  if (typeof scriptUrl !== 'string' || !isValidAppsScriptUrl(scriptUrl)) {
    res.status(400).json({
      ok: false,
      error:
        'URL de Google Apps Script inválida. Debe ser una URL HTTPS oficial de script.google.com (/macros/s/.../exec).',
    });
    return;
  }

  if (typeof action !== 'string' || !COSTA_SUR_ALLOWED_ACTIONS.has(action)) {
    res.status(400).json({ok: false, error: 'Acción no permitida para el módulo Costa Sur.'});
    return;
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45_000);
    const response = await fetch(scriptUrl.trim(), {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
        Accept: 'application/json, text/plain, */*',
      },
      body: JSON.stringify({
        action,
        payload: payload && typeof payload === 'object' ? payload : {},
      }),
      redirect: 'follow',
      signal: controller.signal,
    });
    clearTimeout(timeout);

    const text = await response.text();
    try {
      const parsed = JSON.parse(text) as {ok?: boolean; data?: unknown; error?: string};
      res.status(response.ok ? 200 : 502).json(parsed);
    } catch {
      res.status(502).json({
        ok: false,
        error:
          'Google Apps Script devolvió una página HTML en lugar de JSON. Verifica que la implementación web esté publicada con acceso "Cualquier persona".',
      });
    }
  } catch (err: unknown) {
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? 'Tiempo de espera agotado al conectar con Google Apps Script.'
        : 'No se pudo conectar con Google Apps Script.';
    res.status(502).json({ok: false, error: msg});
  }
});

// 7c. Costa Sur Photo Album — Gemini Vision Batch Photo Classifier (Server-side @google/genai)
app.post('/api/costa-sur/analyze', async (req, res) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      ok: false,
      error: 'El clasificador IA requiere GEMINI_API_KEY configurada en Ajustes > Secretos.',
    });
    return;
  }

  const {imageBase64, mimeType, fileName, pdvs} = (req.body || {}) as {
    imageBase64?: unknown;
    mimeType?: unknown;
    fileName?: unknown;
    pdvs?: Array<{
      codigo_pdv?: string;
      nombre_pdv?: string;
      ciudad?: string;
      marca?: string;
      palabras_clave_ocr?: string;
    }>;
  };

  if (typeof imageBase64 !== 'string' || !imageBase64.trim()) {
    res.status(400).json({ok: false, error: 'Se requiere una imagen base64 válida.'});
    return;
  }

  const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
  const safeMime =
    typeof mimeType === 'string' && mimeType.startsWith('image/') ? mimeType : 'image/jpeg';
  const safeFileName = typeof fileName === 'string' ? fileName.slice(0, 140) : '';
  const catalogList = (Array.isArray(pdvs) ? pdvs : [])
    .slice(0, 60)
    .map(
      (p) =>
        `${p.codigo_pdv || ''} | ${p.nombre_pdv || ''} (${p.ciudad || ''}, ${p.marca || 'POPSY'}) | Claves: ${p.palabras_clave_ocr || ''}`,
    )
    .join('\n');

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      generation_config: {thinking_level: 'low'},
      system_instruction:
        'Eres un clasificador fotográfico para el Distrito Costa Sur (heladerías Popsy y tiendas Juan Valdez). Identifica el punto de venta (PDV), la ranura exacta del álbum, el texto visible en la marca de agua y si la imagen necesita rotación en grados (0, 90, 180 o 270) para quedar derecha.',
      input: [
        {
          type: 'image',
          mime_type: safeMime,
          data: cleanBase64,
        },
        {
          type: 'text',
          text: `Analiza esta foto de punto de venta. Nombre de archivo de referencia: "${safeFileName}".
Catálogo de PDVs activos:
${catalogList || 'Sin catálogo'}

Ranuras permitidas (elige exactamente una):
${COSTA_SUR_VALID_SLOTS.map((s) => `- ${s}`).join('\n')}

Si no puedes identificar el PDV con certeza, devuelve "DESCONOCIDO" en codigo_pdv.`,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            codigo_pdv: {
              type: 'string',
              description: 'Código exacto del PDV del catálogo o "DESCONOCIDO".',
            },
            ranura: {
              type: 'string',
              description: 'Una de las 6 ranuras permitidas.',
            },
            rotacion_deg: {
              type: 'integer',
              description: 'Grados en sentido horario para enderezar la foto: 0, 90, 180 o 270.',
            },
            confianza: {
              type: 'string',
              description: 'ALTA, MEDIA o BAJA',
            },
            marca_agua: {
              type: 'string',
              description: 'Texto corto leído de la marca de agua o dirección visible.',
            },
          },
          required: ['codigo_pdv', 'ranura', 'rotacion_deg', 'confianza', 'marca_agua'],
        },
      },
    });

    const raw = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(raw) as {
      codigo_pdv?: string;
      ranura?: string;
      rotacion_deg?: number;
      confianza?: string;
      marca_agua?: string;
    };
    const safeRot = [0, 90, 180, 270].includes(Number(parsed.rotacion_deg))
      ? Number(parsed.rotacion_deg)
      : 0;
    const safeSlot = COSTA_SUR_VALID_SLOTS.includes(parsed.ranura || '')
      ? parsed.ranura!
      : 'Evidencia adicional';

    res.json({
      ok: true,
      data: {
        codigo_pdv: (parsed.codigo_pdv || 'DESCONOCIDO').trim() || 'DESCONOCIDO',
        ranura: safeSlot,
        rotacion_deg: safeRot,
        confianza: parsed.confianza || 'MEDIA',
        marca_agua: parsed.marca_agua || '',
      },
    });
  } catch (err: unknown) {
    console.error('Costa Sur AI analyze error:', err);
    const msg = err instanceof Error ? err.message : 'Error al clasificar la foto con IA.';
    res.status(502).json({ok: false, error: msg});
  }
});

// 7d. Document Scanner — Gemini Vision OCR Text Extraction (Server-side @google/genai Interactions API)
const ALLOWED_OCR_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

app.post('/api/scanner/ocr', async (req, res) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      ok: false,
      error: 'El reconocimiento de texto (OCR) requiere GEMINI_API_KEY configurada en Ajustes > Secretos.',
    });
    return;
  }

  const {imageBase64, mimeType} = (req.body || {}) as {
    imageBase64?: unknown;
    mimeType?: unknown;
  };

  if (typeof imageBase64 !== 'string' || !imageBase64.trim()) {
    res.status(400).json({ok: false, error: 'Se requiere una imagen válida para extraer texto (OCR).'});
    return;
  }

  const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
  if (cleanBase64.length > 16 * 1024 * 1024) {
    res.status(413).json({ok: false, error: 'La imagen supera el tamaño máximo permitido para OCR.'});
    return;
  }

  const safeMime =
    typeof mimeType === 'string' && ALLOWED_OCR_MIMES.has(mimeType.toLowerCase())
      ? mimeType.toLowerCase()
      : 'image/jpeg';

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      generation_config: {thinking_level: 'low'},
      system_instruction:
        'Eres un motor OCR profesional de documentos escaneados (facturas, contratos, cédulas, recibos y apuntes). Extrae con máxima fidelidad todo el texto legible respetando saltos de línea, columnas y valores numéricos. No inventes texto que no aparezca en la imagen.',
      input: [
        {
          type: 'image',
          mime_type: safeMime,
          data: cleanBase64,
        },
        {
          type: 'text',
          text: 'Extrae todo el texto visible de este documento escaneado y devuelve el resultado en JSON estructurado.',
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            text: {
              type: 'string',
              description: 'Texto completo extraído del documento respetando estructura y saltos de línea.',
            },
            detectedLanguage: {
              type: 'string',
              description: 'Idioma principal detectado (ej. Español, Inglés).',
            },
            documentType: {
              type: 'string',
              description: 'Tipo probable de documento (ej. Factura, Contrato, Cédula, Apuntes, Recibo, Documento).',
            },
          },
          required: ['text', 'detectedLanguage', 'documentType'],
        },
      },
    });

    const raw = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(raw) as {
      text?: string;
      detectedLanguage?: string;
      documentType?: string;
    };

    res.json({
      ok: true,
      text: typeof parsed.text === 'string' ? parsed.text.trim() : '',
      detectedLanguage: parsed.detectedLanguage || 'Español',
      documentType: parsed.documentType || 'Documento',
    });
  } catch (err: unknown) {
    console.error('Scanner OCR error:', err);
    const msg = err instanceof Error ? err.message : 'Error al procesar el OCR con IA.';
    res.status(502).json({ok: false, error: msg});
  }
});

// 8. Owner-Only Internal Android Studio Project ZIP Export (verified via Firebase ID token)
const EXPORT_OWNER_EMAIL = (process.env.EXPORT_OWNER_EMAIL || 'faver1393@gmail.com').toLowerCase();

function getFirebaseWebApiKey(): string | null {
  try {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(cfgPath)) return null;
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {apiKey?: string};
    return typeof raw.apiKey === 'string' && raw.apiKey.trim() ? raw.apiKey.trim() : null;
  } catch {
    return null;
  }
}

async function verifyFirebaseIdTokenEmail(idToken: string): Promise<string | null> {
  const apiKey = getFirebaseWebApiKey();
  if (!apiKey || !idToken) return null;
  try {
    const response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({idToken}),
      },
    );
    if (!response.ok) return null;
    const data = (await response.json()) as {
      users?: Array<{email?: string; emailVerified?: boolean}>;
    };
    const user = data.users?.[0];
    if (!user?.email || user.emailVerified === false) return null;
    return user.email.toLowerCase();
  } catch {
    return null;
  }
}

const ZIP_EXCLUDED_DIRS = new Set([
  'node_modules',
  'dist',
  'dev-dist',
  'android',
  '.git',
  '.aistudio',
  '.gmp_cache',
  '.gradle',
  '.idea',
  'build',
]);

function isExcludedExportPath(relPosixPath: string, name: string): boolean {
  if (relPosixPath === 'public/assets/aistudio' || relPosixPath.startsWith('public/assets/aistudio/')) {
    return true;
  }
  const lower = name.toLowerCase();
  if (lower === '.env' || (lower.startsWith('.env.') && lower !== '.env.example')) return true;
  if (
    lower === 'local.properties' ||
    lower === 'capacitor.config.ts' ||
    lower === 'security_spec.md' ||
    lower === 'firestore.rules.test.ts' ||
    lower.endsWith('.keystore') ||
    lower.endsWith('.jks') ||
    lower.endsWith('.pem') ||
    lower.endsWith('.key') ||
    lower.endsWith('.p12')
  ) {
    return true;
  }
  return false;
}

const ANDROID_CMD_INSTRUCTIONS = `======================================================================
  GEOCAM - GUIA RAPIDA PARA COMPILAR APK (3 COMANDOS CMD + ANDROID STUDIO)
  OTA EN VIVO VINCULADO A: https://geocam-android-studio.vercel.app
======================================================================

REQUISITOS EN TU PC:
1. Node.js 20 o superior (https://nodejs.org)
2. Android Studio instalado con Android SDK y JDK 17+

----------------------------------------------------------------------
PASOS EXACTOS EN CMD (SIMBOLO DEL SISTEMA)
----------------------------------------------------------------------
1. Descarga y descomprime este proyecto .zip en una carpeta corta (ej: C:\\GeoCam).
2. Abre CMD dentro de la carpeta descomprimida y ejecuta estos 3 comandos:

   npm install --legacy-peer-deps
   npm run android:prepare
   npm run android:open

   (Tambien puedes hacer doble clic en compilar-android.bat para ejecutarlos automaticamente).

3. En Android Studio espera a que termine "Gradle Sync" y ve a:
   Build -> Generate App Bundles or APKs -> Generate APKs
   (o Build -> Build Bundle(s) / APK(s) -> Build APK(s)).

4. Instala app-debug.apk en tu celular y acepta los permisos de Camara y GPS.
   Ubicacion del APK:
   android\\app\\build\\outputs\\apk\\debug\\app-debug.apk

----------------------------------------------------------------------
ACTUALIZACIONES AUTOMATICAS OTA VIA VERCEL
----------------------------------------------------------------------
- capacitor.config.json ya viene vinculado a:
  https://geocam-android-studio.vercel.app
- Cada vez que actualices tu despliegue en Vercel (Vercel Drop o Git),
  los celulares con el APK instalado recibiran la nueva version por OTA
  sin necesidad de volver a compilar ni reinstalar el APK.
`;

const ANDROID_CMD_BAT = `@echo off
chcp 65001 >nul
echo ====================================================================
echo   GeoCam - Compilador Android Studio (Capacitor + OTA Vercel)
echo ====================================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] No se detecto Node.js. Instalalo desde https://nodejs.org
  pause
  exit /b 1
)

echo [1/3] Instalando dependencias (npm install --legacy-peer-deps)...
call npm install --legacy-peer-deps
if errorlevel 1 (
  echo [ERROR] Fallo npm install --legacy-peer-deps.
  pause
  exit /b 1
)

echo.
echo [2/3] Preparando proyecto Android, permisos, iconos y OTA (npm run android:prepare)...
call npm run android:prepare
if errorlevel 1 (
  echo [ERROR] Fallo npm run android:prepare.
  pause
  exit /b 1
)

echo.
echo [3/3] Abriendo Android Studio (npm run android:open)...
echo En Android Studio ve a: Build -> Generate App Bundles or APKs -> Generate APKs
call npm run android:open
pause
`;

app.get('/api/export/android-project.zip', async (req, res) => {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({error: 'Autenticación requerida.'});
    return;
  }

  const verifiedEmail = await verifyFirebaseIdTokenEmail(token);
  if (!verifiedEmail) {
    res.status(401).json({error: 'Sesión inválida o expirada. Vuelve a iniciar sesión.'});
    return;
  }
  if (verifiedEmail !== EXPORT_OWNER_EMAIL) {
    res.status(403).json({error: 'Esta exportación interna solo está habilitada para el propietario.'});
    return;
  }

  try {
    const rootDir = path.resolve(__dirname);
    const zip = new JSZip();
    const projectFolder = zip.folder('GeoCam-Android-Studio');
    if (!projectFolder) {
      res.status(500).json({error: 'No se pudo inicializar el archivo ZIP.'});
      return;
    }

    const walk = (currentDir: string) => {
      const entries = fs.readdirSync(currentDir, {withFileTypes: true});
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue;
        const fullPath = path.resolve(currentDir, entry.name);
        if (!fullPath.startsWith(rootDir + path.sep)) continue;
        const relPosix = path.relative(rootDir, fullPath).split(path.sep).join('/');
        if (isExcludedExportPath(relPosix, entry.name)) continue;

        if (entry.isDirectory()) {
          if (ZIP_EXCLUDED_DIRS.has(entry.name)) continue;
          walk(fullPath);
        } else if (entry.isFile()) {
          const stat = fs.statSync(fullPath);
          // Skip unusually huge stray binaries (>12MB)
          if (stat.size > 12 * 1024 * 1024) continue;
          projectFolder.file(relPosix, fs.readFileSync(fullPath));
        }
      }
    };

    walk(rootDir);
    projectFolder.file('INSTRUCCIONES_CMD_ANDROID_STUDIO.txt', ANDROID_CMD_INSTRUCTIONS);
    projectFolder.file('compilar-android.bat', ANDROID_CMD_BAT);

    const zipBuffer = await zip.generateAsync({
      type: 'nodebuffer',
      compression: 'DEFLATE',
      compressionOptions: {level: 6},
    });

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="GeoCam-Android-Studio.zip"');
    res.setHeader('Cache-Control', 'no-store');
    res.send(zipBuffer);
  } catch (err) {
    console.error('Android project ZIP export error:', err);
    res.status(500).json({error: 'No se pudo generar el paquete ZIP del proyecto.'});
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GeoCam server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
