// Persistent Offline / Timeout Outbox & HR Form Draft Service (IndexedDB + localStorage fallback)
const DB_NAME = 'lloyds_worker_resilience_db';
const DB_VERSION = 1;
const OUTBOX_STORE = 'pending_writes';
const DRAFT_STORE = 'form_drafts';

const OUTBOX_LS_KEY = 'lloyds_pending_outbox_v1';
const HR_DRAFT_KEY = 'hr_new_candidate_draft';
const HR_DRAFT_LS_KEY = 'lloyds_hr_form_draft_v1';

const openResilienceDb = () => {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(OUTBOX_STORE)) {
        db.createObjectStore(OUTBOX_STORE, { keyPath: 'queueId' });
      }
      if (!db.objectStoreNames.contains(DRAFT_STORE)) {
        db.createObjectStore(DRAFT_STORE, { keyPath: 'draftKey' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open resilience DB'));
  });
};

const lsGetJson = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch (e) {
    return fallback;
  }
};

const lsSetJson = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    // Strip large inline base64 photo if localStorage quota is tight
    try {
      const stripPhoto = (obj) => {
        if (!obj || typeof obj !== 'object') return obj;
        if (Array.isArray(obj)) return obj.map(stripPhoto);
        const copy = { ...obj };
        if (typeof copy.photo === 'string' && copy.photo.length > 4096) copy.photo = '';
        if (copy.hr && typeof copy.hr.photo === 'string' && copy.hr.photo.length > 4096) {
          copy.hr = { ...copy.hr, photo: '' };
        }
        if (copy.workerSnapshot) copy.workerSnapshot = stripPhoto(copy.workerSnapshot);
        if (copy.stepPayload) copy.stepPayload = stripPhoto(copy.stepPayload);
        return copy;
      };
      localStorage.setItem(key, JSON.stringify(stripPhoto(value)));
    } catch (innerErr) {
      console.warn('[Outbox] Fallback localStorage write skipped:', innerErr.message);
    }
  }
};

export const getOutboxItems = async () => {
  try {
    const db = await openResilienceDb();
    const items = await new Promise((resolve, reject) => {
      const tx = db.transaction(OUTBOX_STORE, 'readonly');
      const req = tx.objectStore(OUTBOX_STORE).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items.sort((a, b) => new Date(a.queuedAt || 0).getTime() - new Date(b.queuedAt || 0).getTime());
  } catch (e) {
    const list = lsGetJson(OUTBOX_LS_KEY, []);
    return Array.isArray(list) ? list : [];
  }
};

export const upsertOutboxItem = async (item) => {
  const queueId = item.queueId || `${item.kind}:${item.workerId}`;
  const record = {
    ...item,
    queueId,
    queuedAt: item.queuedAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  try {
    const db = await openResilienceDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(OUTBOX_STORE, 'readwrite');
      tx.objectStore(OUTBOX_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (e) {
    const existing = lsGetJson(OUTBOX_LS_KEY, []);
    const next = Array.isArray(existing)
      ? existing.filter(x => x.queueId !== queueId).concat([record])
      : [record];
    lsSetJson(OUTBOX_LS_KEY, next);
  }
  return record;
};

export const removeOutboxItem = async (queueId) => {
  try {
    const db = await openResilienceDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(OUTBOX_STORE, 'readwrite');
      tx.objectStore(OUTBOX_STORE).delete(queueId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (e) {
    // fallback handled below
  }
  const existing = lsGetJson(OUTBOX_LS_KEY, []);
  if (Array.isArray(existing) && existing.some(x => x.queueId === queueId)) {
    lsSetJson(OUTBOX_LS_KEY, existing.filter(x => x.queueId !== queueId));
  }
};

export const saveHrFormDraft = async (formData) => {
  const record = {
    draftKey: HR_DRAFT_KEY,
    formData,
    savedAt: new Date().toISOString()
  };
  try {
    const db = await openResilienceDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(DRAFT_STORE, 'readwrite');
      tx.objectStore(DRAFT_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (e) {
    lsSetJson(HR_DRAFT_LS_KEY, record);
  }
};

export const loadHrFormDraft = async () => {
  try {
    const db = await openResilienceDb();
    const item = await new Promise((resolve, reject) => {
      const tx = db.transaction(DRAFT_STORE, 'readonly');
      const req = tx.objectStore(DRAFT_STORE).get(HR_DRAFT_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (item?.formData) return item;
  } catch (e) {
    // fallback
  }
  const fallback = lsGetJson(HR_DRAFT_LS_KEY, null);
  return fallback?.formData ? fallback : null;
};

export const clearHrFormDraft = async () => {
  try {
    const db = await openResilienceDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(DRAFT_STORE, 'readwrite');
      tx.objectStore(DRAFT_STORE).delete(HR_DRAFT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (e) {
    // ignore
  }
  try {
    localStorage.removeItem(HR_DRAFT_LS_KEY);
  } catch (e) { }
};
