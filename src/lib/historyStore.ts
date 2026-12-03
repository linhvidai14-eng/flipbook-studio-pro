import type { BookDocument, FlipbookStyle, HistoryEntryMeta } from '../types';
import { loadImageElement } from './pdfEngine';

const DB_NAME = 'flipbook_studio_pro_db';
const DB_VERSION = 1;
const STORE_META = 'history_meta';
const STORE_DOCS = 'history_docs';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_DOCS)) {
        db.createObjectStore(STORE_DOCS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function createCoverThumbnail(imageUrl: string): Promise<string> {
  try {
    const img = await loadImageElement(imageUrl);
    const maxW = 360;
    const ratio = img.naturalWidth > maxW ? maxW / img.naturalWidth : 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * ratio));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * ratio));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.78);
  } catch {
    return imageUrl;
  }
}

export async function saveBookToHistory(
  doc: BookDocument,
  flipStyle?: FlipbookStyle
): Promise<HistoryEntryMeta> {
  const db = await openDb();
  const coverUrl = doc.pages[0]
    ? await createCoverThumbnail(doc.pages[0].imageUrl)
    : '';

  // Preserve pinned state if updating an existing history entry
  const existing = await new Promise<HistoryEntryMeta | undefined>((resolve) => {
    const tx = db.transaction(STORE_META, 'readonly');
    const req = tx.objectStore(STORE_META).get(doc.id);
    req.onsuccess = () => resolve(req.result as HistoryEntryMeta | undefined);
    req.onerror = () => resolve(undefined);
  });

  const now = Date.now();
  const meta: HistoryEntryMeta = {
    id: doc.id,
    title: doc.title,
    author: doc.author,
    sourceType: doc.sourceType,
    fileName: doc.fileName,
    fileSize: doc.fileSize,
    pageCount: doc.pages.length,
    coverUrl,
    savedAt: existing?.savedAt ?? now,
    lastOpenedAt: now,
    pinned: existing?.pinned ?? false,
    flipStyle: flipStyle ?? existing?.flipStyle ?? 'book-hard',
  };

  // Clone pdfBytes safely as ArrayBuffer for IndexedDB persistence
  const docPayload = {
    ...doc,
    pdfBytes: doc.pdfBytes ? new Uint8Array(doc.pdfBytes) : undefined,
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_META, STORE_DOCS], 'readwrite');
    tx.objectStore(STORE_META).put(meta);
    tx.objectStore(STORE_DOCS).put(docPayload);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  db.close();
  return meta;
}

export async function listHistoryMeta(): Promise<HistoryEntryMeta[]> {
  try {
    const db = await openDb();
    const rows = await new Promise<HistoryEntryMeta[]>((resolve, reject) => {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).getAll();
      req.onsuccess = () => resolve((req.result as HistoryEntryMeta[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rows.sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      return b.lastOpenedAt - a.lastOpenedAt;
    });
  } catch {
    return [];
  }
}

export async function loadBookFromHistory(id: string): Promise<BookDocument | null> {
  const db = await openDb();
  const doc = await new Promise<BookDocument | null>((resolve, reject) => {
    const tx = db.transaction(STORE_DOCS, 'readonly');
    const req = tx.objectStore(STORE_DOCS).get(id);
    req.onsuccess = () => resolve((req.result as BookDocument) || null);
    req.onerror = () => reject(req.error);
  });

  if (doc) {
    // Update lastOpenedAt timestamp
    const tx = db.transaction(STORE_META, 'readwrite');
    const store = tx.objectStore(STORE_META);
    const metaReq = store.get(id);
    metaReq.onsuccess = () => {
      const m = metaReq.result as HistoryEntryMeta | undefined;
      if (m) {
        m.lastOpenedAt = Date.now();
        store.put(m);
      }
    };
  }

  db.close();
  return doc;
}

export async function togglePinHistory(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_META, 'readwrite');
    const store = tx.objectStore(STORE_META);
    const req = store.get(id);
    req.onsuccess = () => {
      const item = req.result as HistoryEntryMeta | undefined;
      if (item) {
        item.pinned = !item.pinned;
        store.put(item);
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function renameHistoryItem(id: string, newTitle: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_META, STORE_DOCS], 'readwrite');
    const metaStore = tx.objectStore(STORE_META);
    const docStore = tx.objectStore(STORE_DOCS);

    const mReq = metaStore.get(id);
    mReq.onsuccess = () => {
      const m = mReq.result as HistoryEntryMeta | undefined;
      if (m) {
        m.title = newTitle;
        metaStore.put(m);
      }
    };

    const dReq = docStore.get(id);
    dReq.onsuccess = () => {
      const d = dReq.result as BookDocument | undefined;
      if (d) {
        d.title = newTitle;
        docStore.put(d);
      }
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function deleteHistoryItem(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_META, STORE_DOCS], 'readwrite');
    tx.objectStore(STORE_META).delete(id);
    tx.objectStore(STORE_DOCS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function clearAllHistory(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_META, STORE_DOCS], 'readwrite');
    tx.objectStore(STORE_META).clear();
    tx.objectStore(STORE_DOCS).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}
