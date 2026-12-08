// Acesso ao IndexedDB. Usado pelo service worker (gravação) e pelas páginas
// da extensão (leitura e exclusão), que compartilham a mesma origem.

import { REPEAT_WINDOW_MS } from './records.js';

const DB_NAME = 'personal-tracker';
const DB_VERSION = 1;
const STORE = 'records';

let dbPromise = null;

function promisify(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      const store = db.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
      store.createIndex('dedupeKey', 'dedupeKey', { unique: true });
      store.createIndex('day', 'day');
      store.createIndex('timestamp', 'timestamp');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

// Grava um registro novo ou, se já existe igual no mesmo dia, só atualiza
// contador e horário. Retorna 'added', 'updated' ou 'repeat'.
export async function upsertRecord(record) {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  const existing = await promisify(store.index('dedupeKey').get(record.dedupeKey));
  let result;
  if (!existing) {
    store.add(record);
    result = 'added';
  } else if (record.timestamp - existing.lastSeen < REPEAT_WINDOW_MS) {
    result = 'repeat';
  } else {
    existing.count += 1;
    existing.lastSeen = record.timestamp;
    store.put(existing);
    result = 'updated';
  }
  await txDone(tx);
  return result;
}

export async function listByDay(day) {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readonly');
  const rows = await promisify(tx.objectStore(STORE).index('day').getAll(day));
  return rows.sort((a, b) => a.timestamp - b.timestamp);
}

export async function listDays() {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readonly');
  const days = [];
  // getAllKeys() de um índice devolve as chaves primárias; o cursor de chaves
  // com 'nextunique' devolve os valores do índice (os dias), sem repetir.
  await new Promise((resolve, reject) => {
    const req = tx.objectStore(STORE).index('day').openKeyCursor(null, 'nextunique');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return resolve();
      days.push(cursor.key);
      cursor.continue();
    };
  });
  return days.reverse();
}

export async function deleteRecord(id) {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).delete(id);
  await txDone(tx);
}

export async function deleteDay(day) {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readwrite');
  const index = tx.objectStore(STORE).index('day');
  const ids = await promisify(index.getAllKeys(day));
  for (const id of ids) tx.objectStore(STORE).delete(id);
  await txDone(tx);
  return ids.length;
}

export async function deleteAll() {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).clear();
  await txDone(tx);
}

// Apaga registros cuja última ocorrência é anterior a `cutoff` (ms).
export async function deleteOlderThan(cutoff) {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  let removed = 0;
  await new Promise((resolve, reject) => {
    const req = store.openCursor();
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return resolve();
      if (cursor.value.lastSeen < cutoff) {
        cursor.delete();
        removed += 1;
      }
      cursor.continue();
    };
  });
  await txDone(tx);
  return removed;
}
