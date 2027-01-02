import type {FieldCapture} from '../types/geocam';

const DB_NAME = 'geocam_offline_v1';
const DB_VERSION = 2;
const STORE_MEDIA = 'media_blobs';
const STORE_QUEUE = 'sync_queue';
const STORE_SCANNER = 'scanner_docs';

export interface StoredMediaEntry {
  id: string;
  stampedBlob: Blob;
  originalBlob?: Blob;
  mimeType: string;
  savedAt: number;
}

export interface OfflineQueueItem {
  id: string;
  capture: FieldCapture;
  queuedAt: number;
}

export type ScanFilterId =
  | 'original'
  | 'magic_color'
  | 'magic_pro'
  | 'bw'
  | 'grayscale'
  | 'sepia'
  | 'lighten';

export interface ScanQuadPoints {
  tl: {x: number; y: number};
  tr: {x: number; y: number};
  br: {x: number; y: number};
  bl: {x: number; y: number};
}

export interface ScanSignatureOverlay {
  dataUrl: string;
  xPct: number;
  yPct: number;
  widthPct: number;
}

export interface ScannedPageEntry {
  id: string;
  rawDataUrl: string;
  processedDataUrl: string;
  quad: ScanQuadPoints;
  filter: ScanFilterId;
  rotation: 0 | 90 | 180 | 270;
  brightness: number;
  contrast: number;
  ocrText?: string;
  signature?: ScanSignatureOverlay | null;
  createdAtIso: string;
}

export type ScannerFolderCategory = 'General' | 'Facturas' | 'Contratos' | 'Cédulas / ID' | 'Apuntes';

export interface ScannedDocumentRecord {
  id: string;
  title: string;
  folder: ScannerFolderCategory;
  pages: ScannedPageEntry[];
  pageSize: 'a4' | 'letter' | 'fit';
  ocrCombinedText?: string;
  pinHash?: string;
  driveFileId?: string;
  driveWebViewLink?: string;
  driveSyncedAtIso?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_MEDIA)) {
        db.createObjectStore(STORE_MEDIA, {keyPath: 'id'});
      }
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, {keyPath: 'id'});
      }
      if (!db.objectStoreNames.contains(STORE_SCANNER)) {
        db.createObjectStore(STORE_SCANNER, {keyPath: 'id'});
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveLocalMedia(entry: StoredMediaEntry): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_MEDIA, 'readwrite');
      tx.objectStore(STORE_MEDIA).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('IndexedDB saveLocalMedia failed:', err);
  }
}

export async function getLocalMedia(id: string): Promise<StoredMediaEntry | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_MEDIA, 'readonly');
      const req = tx.objectStore(STORE_MEDIA).get(id);
      req.onsuccess = () => resolve((req.result as StoredMediaEntry) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteLocalMedia(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_MEDIA, 'readwrite');
      tx.objectStore(STORE_MEDIA).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function enqueueOfflineCapture(capture: FieldCapture): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, 'readwrite');
      tx.objectStore(STORE_QUEUE).put({id: capture.id, capture, queuedAt: Date.now()});
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('IndexedDB enqueueOfflineCapture failed:', err);
  }
}

export async function getOfflineQueue(): Promise<OfflineQueueItem[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, 'readonly');
      const req = tx.objectStore(STORE_QUEUE).getAll();
      req.onsuccess = () => resolve((req.result as OfflineQueueItem[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function removeFromOfflineQueue(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, 'readwrite');
      tx.objectStore(STORE_QUEUE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

// --- Document Scanner Local IndexedDB Store ---

export async function saveScannedDocumentLocal(doc: ScannedDocumentRecord): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_SCANNER, 'readwrite');
    tx.objectStore(STORE_SCANNER).put(doc);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listScannedDocumentsLocal(): Promise<ScannedDocumentRecord[]> {
  try {
    const db = await openDb();
    const list = await new Promise<ScannedDocumentRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_SCANNER, 'readonly');
      const req = tx.objectStore(STORE_SCANNER).getAll();
      req.onsuccess = () => resolve((req.result as ScannedDocumentRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    return list.sort(
      (a, b) => new Date(b.updatedAtIso).getTime() - new Date(a.updatedAtIso).getTime(),
    );
  } catch {
    return [];
  }
}

export async function deleteScannedDocumentLocal(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_SCANNER, 'readwrite');
      tx.objectStore(STORE_SCANNER).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}
