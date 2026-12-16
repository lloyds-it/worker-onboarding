// Persistent Offline / Timeout Outbox & HR Form Draft Service (IndexedDB + localStorage fallback)
const DB_NAME = 'lloyds_worker_resilience_db';
const DB_VERSION = 2;
const OUTBOX_STORE = 'pending_writes';
const DRAFT_STORE = 'form_drafts';
const WORKERS_CACHE_STORE = 'workers_cache';
const WORKERS_CACHE_KEY = 'all_workers_v1';

const OUTBOX_LS_KEY = 'lloyds_pending_outbox_v1';
const HR_DRAFT_KEY = 'hr_new_candidate_draft';
const HR_DRAFT_LS_KEY = 'lloyds_hr_form_draft_v1';

let dbConnectionPromise = null;
const IDB_OP_TIMEOUT_MS = 2500;

const withIdbTimeout = (promise, label = 'IndexedDB operation') =>
  Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`${label} timed out`)), IDB_OP_TIMEOUT_MS))
  ]);

const openResilienceDb = () => {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB unavailable'));
  }
  if (dbConnectionPromise) return dbConnectionPromise;
  dbConnectionPromise = withIdbTimeout(
    new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(OUTBOX_STORE)) {
          db.createObjectStore(OUTBOX_STORE, { keyPath: 'queueId' });
        }
        if (!db.objectStoreNames.contains(DRAFT_STORE)) {
          db.createObjectStore(DRAFT_STORE, { keyPath: 'draftKey' });
        }
        if (!db.objectStoreNames.contains(WORKERS_CACHE_STORE)) {
          db.createObjectStore(WORKERS_CACHE_STORE, { keyPath: 'cacheKey' });
        }
      };
      req.onblocked = () => {
        dbConnectionPromise = null;
        reject(new Error('IndexedDB connection blocked'));
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbConnectionPromise = null;
        };
        db.onclose = () => {
          dbConnectionPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbConnectionPromise = null;
        reject(req.error || new Error('Failed to open resilience DB'));
      };
    }),
    'IndexedDB open'
  ).catch((err) => {
    dbConnectionPromise = null;
    throw err;
  });
  return dbConnectionPromise;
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
    const items = await withIdbTimeout(
      new Promise((resolve, reject) => {
        const tx = db.transaction(OUTBOX_STORE, 'readonly');
        const req = tx.objectStore(OUTBOX_STORE).getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => reject(req.error);
      }),
      'IndexedDB read outbox'
    );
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
    await withIdbTimeout(
      new Promise((resolve, reject) => {
        const tx = db.transaction(OUTBOX_STORE, 'readwrite');
        tx.objectStore(OUTBOX_STORE).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }),
      'IndexedDB write outbox'
    );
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
    await withIdbTimeout(
      new Promise((resolve, reject) => {
        const tx = db.transaction(OUTBOX_STORE, 'readwrite');
        tx.objectStore(OUTBOX_STORE).delete(queueId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }),
      'IndexedDB delete outbox'
    );
  } catch (e) {
    // fallback handled below
  }
  const existing = lsGetJson(OUTBOX_LS_KEY, []);
  if (Array.isArray(existing) && existing.some(x => x.queueId === queueId)) {
    lsSetJson(OUTBOX_LS_KEY, existing.filter(x => x.queueId !== queueId));
  }
};

const normGovId = (val) => String(val || '').replace(/[\s-]+/g, '').trim().toUpperCase();
const normName = (val) => String(val || '').trim().replace(/\s+/g, ' ').toUpperCase();
const normText = (val) => String(val || '').trim().toUpperCase();

const toTimeMs = (iso) => {
  if (!iso) return 0;
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? 0 : ms;
};

export const stripTransientOutboxFields = (worker) => {
  if (!worker || typeof worker !== 'object') return worker;
  const {
    _pendingLocalSync,
    _outboxQueueId,
    _outboxError,
    _fabricPendingSync,
    _fabricSaved,
    _emailNotification,
    _cwmsPushResult,
    ...clean
  } = worker;
  return clean;
};

const EXPECTED_STAGE_BY_KIND = {
  REGISTER_HR: 2,
  UPDATE_HR: 2,
  MEDICAL: 3,
  SAFETY: 5,
  CWMS: 5,
  IT: 6,
  CAMP: 7
};

export const isOutboxItemRelevantToRole = (item, currentRole) => {
  const role = String(currentRole || '').trim().toUpperCase();
  if (!role || !item) return false;
  if (role === 'ADMIN') return true;
  if (item.actorRole) {
    return String(item.actorRole).trim().toUpperCase() === role;
  }
  switch (item.kind) {
    case 'REGISTER_HR':
      if (item.workerSnapshot?.hr?.submittedByRole === 'CONTRACTOR' && Number(item.workerSnapshot?.stage) === 1) {
        return role === 'CONTRACTOR';
      }
      return role === 'HR';
    case 'UPDATE_HR':
      if (item.meta?.isAccepting) return role === 'HR';
      if (Number(item.workerSnapshot?.stage) === 1 && item.workerSnapshot?.hr?.submittedByRole === 'CONTRACTOR') {
        return role === 'HR' || role === 'CONTRACTOR';
      }
      return role === 'HR';
    case 'MEDICAL':
      return role === 'MEDICAL';
    case 'SAFETY':
      return role === 'SAFETY';
    case 'CWMS':
    case 'IT':
      return role === 'IT';
    case 'CAMP':
      return role === 'CAMP';
    default:
      return false;
  }
};

/**
 * Finds the matching authoritative server worker record when a client outbox item
 * already landed on the server before the client timed out (or the worker progressed).
 */
export const findMatchingServerWorkerForOutboxItem = (remoteWorkers = [], item = null) => {
  if (!Array.isArray(remoteWorkers) || remoteWorkers.length === 0 || !item) return null;

  const snap = item.workerSnapshot || item.stepPayload || {};
  const payloadSnap = item.stepPayload || snap || {};
  const subId = String(payloadSnap?.hr?.clientSubmissionId || snap?.hr?.clientSubmissionId || '').trim();
  const targetGov = normGovId(payloadSnap?.hr?.idProofRef || snap?.hr?.idProofRef);
  const targetName = normName(payloadSnap?.hr?.fullName || snap?.hr?.fullName);

  if (item.kind === 'REGISTER_HR') {
    for (const w of remoteWorkers) {
      if (!w || w._pendingLocalSync) continue;
      if (subId && w.hr?.clientSubmissionId && w.hr.clientSubmissionId === subId) {
        return w;
      }
      if (w.id && w.id === item.workerId) {
        if (!targetGov || normGovId(w.hr?.idProofRef) === targetGov) {
          return w;
        }
      }
      if (targetGov && normGovId(w.hr?.idProofRef) === targetGov && (!targetName || normName(w.hr?.fullName) === targetName)) {
        return w;
      }
    }
    return null;
  }

  const matched = remoteWorkers.find(
    w => w && !w._pendingLocalSync && (
      (item.workerId && w.id === item.workerId) ||
      (!item.workerId && targetGov && normGovId(w.hr?.idProofRef) === targetGov)
    )
  );
  if (!matched) return null;

  const remoteUpdatedMs = toTimeMs(matched.updatedAt);
  const snapUpdatedMs = toTimeMs(snap.updatedAt || item.createdAt);
  if (remoteUpdatedMs > 0 && snapUpdatedMs > 0 && remoteUpdatedMs >= snapUpdatedMs) {
    return matched;
  }

  if (item.kind === 'UPDATE_HR') {
    const snapStage = Number(snap.stage || 2);
    if (Number(matched.stage || 0) > snapStage) {
      return matched;
    }
    const rHr = matched.hr || {};
    const sHr = snap.hr || {};
    if (
      normText(rHr.fullName) === normText(sHr.fullName) &&
      normText(rHr.mobileNumber) === normText(sHr.mobileNumber) &&
      normText(rHr.contractorCode) === normText(sHr.contractorCode) &&
      normText(rHr.address) === normText(sHr.address) &&
      normText(rHr.trade) === normText(sHr.trade) &&
      normText(matched.assignedWorkerId) === normText(snap.assignedWorkerId || matched.assignedWorkerId)
    ) {
      return matched;
    }
    return null;
  }

  const expectedStage = EXPECTED_STAGE_BY_KIND[item.kind];
  if (expectedStage && Number(matched.stage || 0) >= expectedStage && Number(matched.stage || 0) > Number(snap.stage || 0)) {
    return matched;
  }
  return null;
};

/**
 * Exponential retry delay (15s, 30s, 60s, capped at 120s) so background outbox flushing
 * never hammers the server back-to-back or keeps UI retry controls continuously locked.
 */
export const computeNextOutboxRetryAt = (attempts = 1, nowMs = Date.now()) => {
  const step = Math.max(0, Math.min(3, Number(attempts || 1) - 1));
  const delayMs = Math.min(120000, 15000 * Math.pow(2, step));
  return nowMs + delayMs;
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
  } catch (e) {
    // ignore
  }
  try {
    localStorage.removeItem(HR_DRAFT_LS_KEY);
  } catch (e) { }
};

export const saveCachedWorkersIdb = async (workers) => {
  if (!Array.isArray(workers)) return;
  try {
    const db = await openResilienceDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(WORKERS_CACHE_STORE, 'readwrite');
      tx.objectStore(WORKERS_CACHE_STORE).put({
        cacheKey: WORKERS_CACHE_KEY,
        workers,
        savedAt: new Date().toISOString()
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) {
    // Ignore IndexedDB unavailability
  }
};

export const getCachedWorkersIdb = async () => {
  try {
    const db = await openResilienceDb();
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(WORKERS_CACHE_STORE, 'readonly');
      const req = tx.objectStore(WORKERS_CACHE_STORE).get(WORKERS_CACHE_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    return Array.isArray(record?.workers) ? record.workers : [];
  } catch (e) {
    return [];
  }
};

export const clearCachedWorkersIdb = async () => {
  try {
    const db = await openResilienceDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(WORKERS_CACHE_STORE, 'readwrite');
      tx.objectStore(WORKERS_CACHE_STORE).delete(WORKERS_CACHE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) {
    // Ignore
  }
};

export const clearAllResilienceStoresIdb = async () => {
  try {
    const db = await openResilienceDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction([WORKERS_CACHE_STORE, OUTBOX_STORE, DRAFT_STORE], 'readwrite');
      tx.objectStore(WORKERS_CACHE_STORE).clear();
      tx.objectStore(OUTBOX_STORE).clear();
      tx.objectStore(DRAFT_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) {
    // Ignore IDB errors
  }
  try {
    localStorage.removeItem(OUTBOX_LS_KEY);
    localStorage.removeItem(HR_DRAFT_LS_KEY);
  } catch (e) {
    // Ignore storage errors
  }
};
