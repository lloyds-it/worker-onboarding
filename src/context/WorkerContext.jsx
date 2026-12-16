import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { getStoredWorkers, saveWorkers, resetToInitialData, clearStoredWorkers } from '../services/storageService';
import { logAuditEvent } from '../services/auditService';
import { ROLES, STAGES, DEFAULT_DROPDOWN_MASTERS, mergeDropdownMasters } from '../types/constants';
import { generateEmployeeId, isMedicalFitForNextStage } from '../services/validationService';
import { useAuth } from './AuthContext';
import {
  apiGetWorkers,
  apiGetWorkerPhotos,
  apiGetWorkerAadhaarDoc,
  apiRegisterWorker,
  apiUpdateWorkerPhoto,
  apiUpdateWorkerAadhaarDoc,
  apiTransferWorker,
  apiUpdateMedical,
  apiUpdateSafety,
  apiUpdateCwmsData,
  apiUpdateIT,
  apiPushWorkerToCwms,
  apiGetCwmsLogs,
  apiUpdateCamp,
  apiOverrideWorker,
  apiLogAudit,
  apiGetContractors,
  apiSaveContractor,
  apiDeleteContractor,
  apiGetLocations,
  apiSaveLocation,
  apiDeleteLocation,
  apiGetDropdownMasters,
  apiSaveDropdownMasters,
  checkFabricHealth,
  testFabricDiagnostics,
  startFabricAuth,
  checkAuthStatus
} from '../services/apiService';
import {
  getOutboxItems,
  upsertOutboxItem,
  removeOutboxItem,
  getCachedWorkersIdb,
  findMatchingServerWorkerForOutboxItem,
  computeNextOutboxRetryAt,
  stripTransientOutboxFields,
  isOutboxItemRelevantToRole
} from '../services/outboxService';

const CONTRACTORS_STORAGE_KEY = 'lloyds_contractors_master_v2';
const LEGACY_CONTRACTORS_STORAGE_KEY = 'lloyds_contractors_master_v1';
const LOCATIONS_STORAGE_KEY = 'lloyds_locations_master_v1';
const DROPDOWN_MASTERS_STORAGE_KEY = 'lloyds_dropdown_masters_v1';

const getStoredDropdownMasters = () => {
  try {
    const raw = localStorage.getItem(DROPDOWN_MASTERS_STORAGE_KEY);
    if (raw) return mergeDropdownMasters(JSON.parse(raw));
  } catch (e) { }
  return DEFAULT_DROPDOWN_MASTERS;
};

const saveStoredDropdownMasters = (cfg) => {
  try {
    localStorage.setItem(DROPDOWN_MASTERS_STORAGE_KEY, JSON.stringify(mergeDropdownMasters(cfg)));
  } catch (e) { }
};

const DEFAULT_LOCATIONS_LIST = [
  { id: 'LOC-15', locationCode: '15', locationName: 'Hedri Project Site (LMEL)', status: 'ACTIVE' },
  { id: 'LOC-11', locationCode: '11', locationName: 'Konsari Integrated Steel Plant', status: 'ACTIVE' },
  { id: 'LOC-12', locationCode: '12', locationName: 'Ghugus DRI & Power Plant', status: 'ACTIVE' }
];

const getStoredLocations = () => {
  try {
    const raw = localStorage.getItem(LOCATIONS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (e) { }
  return DEFAULT_LOCATIONS_LIST;
};

const saveStoredLocations = (list) => {
  try {
    localStorage.setItem(LOCATIONS_STORAGE_KEY, JSON.stringify(list));
  } catch (e) { }
};

const getStoredContractors = () => {
  try {
    localStorage.removeItem(LEGACY_CONTRACTORS_STORAGE_KEY);
    const raw = localStorage.getItem(CONTRACTORS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    }
  } catch (e) { }
  return [];
};

const saveStoredContractors = (list) => {
  try {
    localStorage.removeItem(LEGACY_CONTRACTORS_STORAGE_KEY);
    localStorage.setItem(CONTRACTORS_STORAGE_KEY, JSON.stringify(list));
  } catch (e) { }
};

const WorkerContext = createContext();

export const WorkerProvider = ({ children }) => {
  const { currentRole, currentUser, isAuthenticated } = useAuth();
  const [workers, setWorkers] = useState([]);
  const [contractors, setContractors] = useState([]);
  const [locations, setLocations] = useState(DEFAULT_LOCATIONS_LIST);
  const [dropdownMasters, setDropdownMasters] = useState(() => getStoredDropdownMasters());
  const [activeWorker, setActiveWorker] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStageFilter, setSelectedStageFilter] = useState('ALL');
  const [pipelineFromDate, setPipelineFromDate] = useState('');
  const [pipelineToDate, setPipelineToDate] = useState('');
  const [pipelineDateBasis, setPipelineDateBasis] = useState('CREATED');
  const [toasts, setToasts] = useState([]);
  const toastMessage = toasts[toasts.length - 1] || null;
  const [fabricStatus, setFabricStatus] = useState({
    isAvailable: false,
    mode: 'INITIALIZING',
    fabric: {
      isConnected: false,
      mode: 'INITIALIZING',
      server: '2xv4ddeoefeuhhgixzuzuy3udm-27j34hcgadaudjerknvakpsfle.database.fabric.microsoft.com',
      database: 'Worker_onboarding-44af8b36-2300-4f9e-a591-53248d3d454e'
    }
  });
  const [isSyncing, setIsSyncing] = useState(false);
  const [pendingOutbox, setPendingOutbox] = useState([]);
  const [isFlushingOutbox, setIsFlushingOutbox] = useState(false);
  const lastMutationAtRef = useRef(0);
  const syncInFlightRef = useRef(false);
  const syncPromiseRef = useRef(null);
  const flushInFlightRef = useRef(false);
  const initialOutboxFlushedRef = useRef(false);
  const lastFocusSyncAtRef = useRef(0);
  const toastTimersRef = useRef(new Set());
  const removedPhotoIdsRef = useRef(new Set());
  const photoCacheRef = useRef(new Map());
  const photoRequestsInFlightRef = useRef(new Set());
  const removedAadhaarIdsRef = useRef(new Set());
  const aadhaarCacheRef = useRef(new Map());
  const aadhaarRequestsInFlightRef = useRef(new Set());
  const workersRef = useRef([]);
  workersRef.current = workers;

  const preserveWorkerPhotos = useCallback((prevList, nextList) => {
    if (!Array.isArray(nextList)) return [];
    const prevPhotoMap = photoCacheRef.current;
    const prevAadhaarMap = aadhaarCacheRef.current;
    if (Array.isArray(prevList)) {
      prevList.forEach(w => {
        const photo = w?.hr?.photo || w?.photo || '';
        if (w?.id && photo && !removedPhotoIdsRef.current.has(w.id)) {
          prevPhotoMap.set(w.id, photo);
        }
        const aadhaarUrl = w?.hr?.aadhaarCardUrl || '';
        const aadhaarName = w?.hr?.aadhaarCardName || '';
        if (w?.id && aadhaarUrl && !removedAadhaarIdsRef.current.has(w.id)) {
          prevAadhaarMap.set(w.id, { url: aadhaarUrl, name: aadhaarName });
        }
      });
    }
    return nextList.map(w => {
      if (!w?.id) return w;
      let updatedW = w;

      if (!removedPhotoIdsRef.current.has(w.id)) {
        const directPhoto = w?.hr?.photo || w?.photo || '';
        if (directPhoto) {
          prevPhotoMap.set(w.id, directPhoto);
        } else {
          const keptPhoto = prevPhotoMap.get(w.id);
          if (keptPhoto) {
            updatedW = {
              ...updatedW,
              hasPhoto: true,
              hr: { ...updatedW.hr, photo: keptPhoto, hasPhoto: true }
            };
          }
        }
      }

      if (!removedAadhaarIdsRef.current.has(w.id)) {
        const directAadhaar = w?.hr?.aadhaarCardUrl || '';
        if (directAadhaar) {
          prevAadhaarMap.set(w.id, { url: directAadhaar, name: w?.hr?.aadhaarCardName || '' });
          updatedW = {
            ...updatedW,
            hasAadhaarDoc: true,
            hr: { ...updatedW.hr, hasAadhaarDoc: true }
          };
        } else {
          const keptDoc = prevAadhaarMap.get(w.id);
          if (keptDoc?.url) {
            updatedW = {
              ...updatedW,
              hasAadhaarDoc: true,
              hr: {
                ...updatedW.hr,
                aadhaarCardUrl: keptDoc.url,
                aadhaarCardName: updatedW.hr?.aadhaarCardName || keptDoc.name || '',
                hasAadhaarDoc: true
              }
            };
          }
        }
      }

      return updatedW;
    });
  }, []);

  const ensureWorkerAadhaarDoc = useCallback(async (workerId) => {
    const cleanId = String(workerId || '').trim();
    if (!isAuthenticated || !cleanId || removedAadhaarIdsRef.current.has(cleanId)) return null;
    const cached = aadhaarCacheRef.current.get(cleanId);
    if (cached?.url) return { aadhaarCardUrl: cached.url, aadhaarCardName: cached.name || '', hasAadhaarDoc: true };
    if (aadhaarRequestsInFlightRef.current.has(cleanId)) return null;

    const currentW = (workersRef.current || []).find(w => w.id === cleanId);
    if (currentW?.hr?.aadhaarCardUrl) {
      const entry = { url: currentW.hr.aadhaarCardUrl, name: currentW.hr.aadhaarCardName || '' };
      aadhaarCacheRef.current.set(cleanId, entry);
      return { aadhaarCardUrl: entry.url, aadhaarCardName: entry.name, hasAadhaarDoc: true };
    }
    if (currentW && currentW.hasAadhaarDoc === false && currentW.hr?.hasAadhaarDoc === false) {
      return { aadhaarCardUrl: '', aadhaarCardName: '', hasAadhaarDoc: false };
    }

    aadhaarRequestsInFlightRef.current.add(cleanId);
    try {
      const doc = await apiGetWorkerAadhaarDoc(cleanId);
      if (doc?.aadhaarCardUrl) {
        aadhaarCacheRef.current.set(cleanId, { url: doc.aadhaarCardUrl, name: doc.aadhaarCardName || '' });
        setWorkers(prev => prev.map(w => (
          w.id === cleanId
            ? {
                ...w,
                hasAadhaarDoc: true,
                hr: { ...w.hr, aadhaarCardUrl: doc.aadhaarCardUrl, aadhaarCardName: doc.aadhaarCardName || '', hasAadhaarDoc: true }
              }
            : w
        )));
        setActiveWorker(prev => (
          prev?.id === cleanId
            ? {
                ...prev,
                hasAadhaarDoc: true,
                hr: { ...prev.hr, aadhaarCardUrl: doc.aadhaarCardUrl, aadhaarCardName: doc.aadhaarCardName || '', hasAadhaarDoc: true }
              }
            : prev
        ));
      }
      return doc;
    } finally {
      aadhaarRequestsInFlightRef.current.delete(cleanId);
    }
  }, [isAuthenticated]);

  const ensureWorkerPhotos = useCallback(async (workerIds = []) => {
    if (!isAuthenticated) return;
    const requested = Array.from(new Set((Array.isArray(workerIds) ? workerIds : [workerIds]).map(id => String(id || '').trim()).filter(Boolean)));
    if (requested.length === 0) return;

    const currentById = new Map((workersRef.current || []).map(w => [w.id, w]));
    const missing = requested.filter(id => {
      if (removedPhotoIdsRef.current.has(id) || photoRequestsInFlightRef.current.has(id)) return false;
      const w = currentById.get(id);
      if (w && (w.hr?.photo || w.photo)) return false;
      if (w && w.hasPhoto === false && w.hr?.hasPhoto === false) return false;
      if (photoCacheRef.current.has(id)) return false;
      return true;
    });
    if (missing.length === 0) return;

    missing.forEach(id => photoRequestsInFlightRef.current.add(id));
    try {
      const photosMap = await apiGetWorkerPhotos(missing);
      const updates = new Map();
      missing.forEach(id => {
        const ph = photosMap[id];
        if (typeof ph === 'string') {
          photoCacheRef.current.set(id, ph);
          updates.set(id, ph);
        }
      });
      if (updates.size > 0) {
        setWorkers(prev => prev.map(w => {
          if (!updates.has(w.id)) return w;
          const ph = updates.get(w.id);
          return {
            ...w,
            hasPhoto: Boolean(ph),
            hr: { ...w.hr, photo: ph, hasPhoto: Boolean(ph) }
          };
        }));
        setActiveWorker(prev => {
          if (!prev || !updates.has(prev.id)) return prev;
          const ph = updates.get(prev.id);
          return {
            ...prev,
            hasPhoto: Boolean(ph),
            hr: { ...prev.hr, photo: ph, hasPhoto: Boolean(ph) }
          };
        });
      }
    } finally {
      missing.forEach(id => photoRequestsInFlightRef.current.delete(id));
    }
  }, [isAuthenticated]);

  const mergeWorkersWithOutbox = useCallback((remoteList, outboxList) => {
    const base = Array.isArray(remoteList) ? [...remoteList] : [];
    if (!Array.isArray(outboxList) || outboxList.length === 0) return base;

    const outboxByWorkerId = new Map();
    outboxList.forEach(item => {
      if (item?.workerSnapshot?.id) {
        outboxByWorkerId.set(item.workerSnapshot.id, {
          ...item.workerSnapshot,
          _pendingLocalSync: true,
          _outboxQueueId: item.queueId,
          _outboxError: item.lastError || 'Waiting for server sync'
        });
      }
    });

    const baseIds = new Set(base.map(w => w.id));
    const unseenLocal = [];
    outboxByWorkerId.forEach((snap, id) => {
      if (!baseIds.has(id)) {
        unseenLocal.push(snap);
      }
    });

    return [...unseenLocal, ...base.map(w => outboxByWorkerId.get(w.id) || w)];
  }, []);

  // Background sync worker data with backend
  const syncFabricData = useCallback(async (silent = false, force = false) => {
    if (!isAuthenticated) {
      setWorkers([]);
      setContractors([]);
      setActiveWorker(null);
      return;
    }
    if (syncInFlightRef.current) {
      if (!force) return;
      if (syncPromiseRef.current) {
        try {
          await syncPromiseRef.current;
        } catch (e) { }
      }
    }
    if (silent && !force && Date.now() - lastMutationAtRef.current < 4000) {
      return;
    }

    syncInFlightRef.current = true;
    const runSync = async () => {
      const fetchStartedAt = Date.now();
      if (!silent) {
        setIsSyncing(true);
      }
      try {
        const [
          healthRes,
          workersRes,
          contractorsRes,
          locationsRes,
          dropdownsRes
        ] = await Promise.allSettled([
          checkFabricHealth(),
          apiGetWorkers({ allowCacheFallback: !force }),
          apiGetContractors(),
          apiGetLocations(),
          apiGetDropdownMasters()
        ]);

        if (healthRes.status === 'fulfilled' && healthRes.value) {
          setFabricStatus(healthRes.value);
        }

        if (workersRes.status === 'fulfilled') {
          const remoteWorkers = workersRes.value;
          if (Array.isArray(remoteWorkers) && (force || lastMutationAtRef.current <= fetchStartedAt)) {
            const activeOutbox = await getOutboxItems().catch(() => []);
            const reconciledDropIds = new Set();
            const stillPendingOutbox = [];
            for (const item of activeOutbox) {
              const matchedServerWorker = findMatchingServerWorkerForOutboxItem(remoteWorkers, item);
              if (matchedServerWorker) {
                reconciledDropIds.add(item.workerId);
                await removeOutboxItem(item.queueId).catch(() => { });
              } else {
                stillPendingOutbox.push(item);
              }
            }
            setPendingOutbox(stillPendingOutbox);
            const roleVisibleOutbox = stillPendingOutbox.filter(item => isOutboxItemRelevantToRole(item, currentRole));
            const mergedWorkers = mergeWorkersWithOutbox(remoteWorkers, roleVisibleOutbox);
            const finalWorkers = preserveWorkerPhotos(
              (workersRef.current || []).filter(w => !reconciledDropIds.has(w.id)),
              mergedWorkers
            );
            setWorkers(finalWorkers);
            saveWorkers(finalWorkers);
            setActiveWorker(prev => {
              if (!prev) return finalWorkers[0] || null;
              const match = finalWorkers.find(w => w.id === prev.id || (prev.hr?.clientSubmissionId && w.hr?.clientSubmissionId === prev.hr.clientSubmissionId));
              return match || finalWorkers[0] || null;
            });
          }
        } else {
          console.warn('[WorkerContext] Workers sync notice:', workersRes.reason);
        }

        if (contractorsRes.status === 'fulfilled') {
          const remoteContractors = contractorsRes.value;
          if (Array.isArray(remoteContractors)) {
            setContractors(remoteContractors);
            saveStoredContractors(remoteContractors);
          }
        } else {
          console.warn('[WorkerContext] Contractors sync notice:', contractorsRes.reason?.message);
        }

        if (locationsRes.status === 'fulfilled') {
          const remoteLocations = locationsRes.value;
          if (Array.isArray(remoteLocations) && remoteLocations.length > 0) {
            setLocations(remoteLocations);
            saveStoredLocations(remoteLocations);
          }
        } else {
          console.warn('[WorkerContext] Locations sync notice:', locationsRes.reason?.message);
        }

        if (dropdownsRes.status === 'fulfilled') {
          const remoteDropdowns = dropdownsRes.value;
          if (remoteDropdowns && typeof remoteDropdowns === 'object') {
            const merged = mergeDropdownMasters(remoteDropdowns);
            setDropdownMasters(merged);
            saveStoredDropdownMasters(merged);
          }
        } else {
          console.warn('[WorkerContext] Dropdown masters sync notice:', dropdownsRes.reason?.message);
        }
      } catch (err) {
        console.warn('[WorkerContext] Fabric sync notice:', err);
      } finally {
        syncInFlightRef.current = false;
        syncPromiseRef.current = null;
        if (!silent) {
          setIsSyncing(false);
        }
      }
    };

    const p = runSync();
    syncPromiseRef.current = p;
    await p;
  }, [isAuthenticated, currentRole, mergeWorkersWithOutbox]);

  const executeOutboxMutation = async (item) => {
    switch (item.kind) {
      case 'REGISTER_HR': {
        const cleanPayload = stripTransientOutboxFields(item.stepPayload || item.workerSnapshot || {});
        const isContractorOrigin =
          currentRole === ROLES.CONTRACTOR ||
          (cleanPayload.hr?.submittedByRole === 'CONTRACTOR' && Number(cleanPayload.stage) === 1 && currentRole !== ROLES.HR && currentRole !== ROLES.ADMIN);
        const normalizedPayload = isContractorOrigin
          ? cleanPayload
          : {
              ...cleanPayload,
              stage: STAGES.MEDICAL,
              status: 'IN_PROGRESS',
              hr: cleanPayload.hr ? { ...cleanPayload.hr, submittedByRole: cleanPayload.hr.submittedByRole === 'CONTRACTOR' ? 'HR' : (cleanPayload.hr.submittedByRole || '') } : cleanPayload.hr
            };
        return await apiRegisterWorker({ ...normalizedPayload, _isOutboxRetry: true });
      }
      case 'UPDATE_HR': {
        const cleanSnap = stripTransientOutboxFields(item.workerSnapshot || {});
        return await apiRegisterWorker({
          ...cleanSnap,
          _isUpdate: true,
          _isOutboxRetry: true,
          _acceptReview: Boolean(item.meta?.isAccepting)
        });
      }
      case 'MEDICAL':
        return await apiUpdateMedical(item.workerId, item.stepPayload, stripTransientOutboxFields(item.workerSnapshot));
      case 'SAFETY':
        return await apiUpdateSafety(item.workerId, item.stepPayload, stripTransientOutboxFields(item.workerSnapshot));
      case 'CWMS':
        return await apiUpdateCwmsData(item.workerId, item.stepPayload, stripTransientOutboxFields(item.workerSnapshot));
      case 'IT':
        return await apiUpdateIT(item.workerId, item.stepPayload, stripTransientOutboxFields(item.workerSnapshot));
      case 'CAMP':
        return await apiUpdateCamp(item.workerId, item.stepPayload, stripTransientOutboxFields(item.workerSnapshot));
      default:
        throw new Error(`Unsupported outbox action: ${item.kind}`);
    }
  };

  const flushPendingOutbox = useCallback(async ({ manual = false } = {}) => {
    if (!isAuthenticated || flushInFlightRef.current) return { synced: 0, remaining: pendingOutbox.length };
    const queue = await getOutboxItems().catch(() => []);
    setPendingOutbox(queue);
    const roleQueue = queue.filter(item => isOutboxItemRelevantToRole(item, currentRole));
    if (!roleQueue.length) return { synced: 0, remaining: 0 };

    const nowMs = Date.now();
    const dueQueue = manual
      ? roleQueue
      : roleQueue.filter(item => !item.nextRetryAt || nowMs >= Number(item.nextRetryAt));
    if (!dueQueue.length) {
      return { synced: 0, remaining: roleQueue.length };
    }

    flushInFlightRef.current = true;
    setIsFlushingOutbox(true);
    let syncedCount = 0;
    let shouldRefreshServer = false;

    try {
      for (const item of dueQueue) {
        try {
          const savedWorker = await executeOutboxMutation(item);
          await removeOutboxItem(item.queueId);
          syncedCount += 1;

          if (item.auditEntry) {
            logAuditEvent(item.auditEntry);
          }

          if (savedWorker && savedWorker.id) {
            lastMutationAtRef.current = Date.now();
            setWorkers(prev => {
              const mergedSaved = preserveWorkerPhotos(prev, [savedWorker])[0] || savedWorker;
              const deduped = prev.filter(w => w.id !== item.workerId || w.id === mergedSaved.id);
              const replaced = deduped.map(w => (w.id === mergedSaved.id ? mergedSaved : w));
              const exists = replaced.some(w => w.id === mergedSaved.id);
              const next = exists ? replaced : [mergedSaved, ...replaced];
              saveWorkers(next);
              return next;
            });
            setActiveWorker(prev => (prev && (prev.id === item.workerId || prev.id === savedWorker.id) ? (preserveWorkerPhotos([prev], [savedWorker])[0] || savedWorker) : prev));
          }
        } catch (err) {
          const isPermanentClientError =
            err?.status >= 400 &&
            err?.status < 500 &&
            err?.status !== 401 &&
            err?.status !== 408 &&
            err?.status !== 429;
          if (isPermanentClientError) {
            await removeOutboxItem(item.queueId);
            shouldRefreshServer = true;
            setWorkers(prev => {
              const next = item.kind === 'REGISTER_HR'
                ? prev.filter(w => w.id !== item.workerId || !w._pendingLocalSync)
                : prev.map(w => {
                  if (w.id !== item.workerId) return w;
                  const clean = { ...w };
                  delete clean._pendingLocalSync;
                  delete clean._outboxQueueId;
                  delete clean._outboxError;
                  return clean;
                });
              saveWorkers(next);
              return next;
            });
            showToast(`Pending sync for ${item.workerSnapshot?.hr?.fullName || item.workerId}: ${err.message}`, 'danger');
          } else {
            const nextAttempts = (item.attempts || 1) + 1;
            await upsertOutboxItem({
              ...item,
              attempts: nextAttempts,
              nextRetryAt: computeNextOutboxRetryAt(nextAttempts),
              lastError: err?.message || 'Server unavailable'
            });
          }
        }
      }

      const remainingAll = await getOutboxItems().catch(() => []);
      setPendingOutbox(remainingAll);
      const remainingRole = remainingAll.filter(item => isOutboxItemRelevantToRole(item, currentRole));
      if (syncedCount > 0 || shouldRefreshServer) {
        if (syncedCount > 0) {
          showToast(`Synced ${syncedCount} pending offline/timed-out record(s) to server.`, 'success');
        }
        void syncFabricData(true, true).catch(() => { });
      } else if (manual && remainingRole.length > 0) {
        showToast(`Server still unreachable — ${remainingRole.length} record(s) remain safely queued.`, 'warning');
      }
      return { synced: syncedCount, remaining: remainingRole.length };
    } finally {
      flushInFlightRef.current = false;
      setIsFlushingOutbox(false);
    }
  }, [isAuthenticated, currentRole, pendingOutbox.length, syncFabricData, preserveWorkerPhotos]);

  // Initial load from storage, live backend sync on login, and periodic/focus auto-refresh
  useEffect(() => {
    initialOutboxFlushedRef.current = false;
    if (!isAuthenticated) {
      // Clear in-memory worker & contractor rosters when logged out
      setWorkers([]);
      setContractors([]);
      setLocations(DEFAULT_LOCATIONS_LIST);
      setActiveWorker(null);
      setPendingOutbox([]);
      return undefined;
    }

    // 1. Instant local load for zero-delay initial rendering (IndexedDB full cache + localStorage + offline outbox)
    const loaded = getStoredWorkers();
    Promise.all([
      getOutboxItems().catch(() => []),
      getCachedWorkersIdb().catch(() => [])
    ]).then(([outbox, idbWorkers]) => {
      setPendingOutbox(outbox);
      const roleOutbox = outbox.filter(item => isOutboxItemRelevantToRole(item, currentRole));
      const bestCached = Array.isArray(idbWorkers) && idbWorkers.length >= loaded.length ? idbWorkers : loaded;
      const initialMerged = mergeWorkersWithOutbox(bestCached, roleOutbox);
      if (initialMerged.length > 0) {
        setWorkers(prev => (prev.length > initialMerged.length ? prev : initialMerged));
        setActiveWorker(prev => prev || initialMerged[0]);
      }
    }).catch(() => {
      if (loaded.length > 0) {
        setWorkers(loaded);
        setActiveWorker(loaded[0]);
      }
    });

    const loadedContractors = getStoredContractors();
    if (loadedContractors.length > 0) {
      setContractors(loadedContractors);
    }

    const loadedLocations = getStoredLocations();
    if (loadedLocations.length > 0) {
      setLocations(loadedLocations);
    }

    // 2. Fetch fresh live data from database/Fabric, then immediately reconcile & flush any queued browser outbox items
    let quickRetryTimer = null;
    syncFabricData().then(() => {
      if (!initialOutboxFlushedRef.current) {
        initialOutboxFlushedRef.current = true;
        void flushPendingOutbox({ manual: true }).catch(() => { });
      } else {
        void flushPendingOutbox({ manual: false }).catch(() => { });
      }
      quickRetryTimer = setTimeout(() => {
        setWorkers(curr => {
          if (curr.length === 0) {
            syncFabricData(true);
          }
          return curr;
        });
      }, 3500);
    });

    // 3. Auto-refresh periodically and on tab focus when viewing queues/dashboards (paused during active stage form entry)
    const shouldBackgroundRefresh = () => {
      if (document.visibilityState !== 'visible') return false;
      const hash = (window.location.hash || '').toLowerCase();
      return !(hash.startsWith('#process') || hash.startsWith('#register'));
    };

    const pollInterval = setInterval(() => {
      if (shouldBackgroundRefresh()) {
        syncFabricData(true);
      }
      void flushPendingOutbox({ manual: false });
    }, 25000);

    const handleVisibilityOrFocus = () => {
      const now = Date.now();
      if (now - lastFocusSyncAtRef.current < 4000) return;
      lastFocusSyncAtRef.current = now;
      if (shouldBackgroundRefresh()) {
        syncFabricData(true);
      }
      void flushPendingOutbox({ manual: false });
    };
    const handleOnline = () => {
      void flushPendingOutbox({ manual: false });
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      if (quickRetryTimer) clearTimeout(quickRetryTimer);
      clearInterval(pollInterval);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [isAuthenticated, syncFabricData, mergeWorkersWithOutbox, flushPendingOutbox]);

  const refreshFabricStatus = useCallback(async () => {
    try {
      const health = await checkFabricHealth();
      setFabricStatus(health);
      return health;
    } catch (e) {
      return null;
    }
  }, []);

  const runFabricDiagnostics = useCallback(async () => {
    const result = await testFabricDiagnostics();
    await refreshFabricStatus();
    return result;
  }, [refreshFabricStatus]);

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      timers.forEach(t => clearTimeout(t));
      timers.clear();
    };
  }, []);

  const showToast = useCallback((message, type = 'success') => {
    const toastId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts(prev => [...prev.slice(-2), { message, type, id: toastId }]);
    const duration = (type === 'danger' || type === 'warning') ? 7000 : 4500;
    const tId = setTimeout(() => {
      toastTimersRef.current.delete(tId);
      setToasts(prev => prev.filter(t => t.id !== toastId));
    }, duration);
    toastTimersRef.current.add(tId);
  }, []);

  const dismissToast = (id = null) => {
    if (!id) {
      setToasts([]);
      return;
    }
    setToasts(prev => prev.filter(t => t.id !== id));
  };

  const handleEmailFeedback = (emailNotification) => {
    if (!emailNotification) return;
    const roleLabel = (emailNotification.nextRoles || []).join(', ');
    if (emailNotification.status === 'SENT') {
      showToast(`Notification email sent to ${roleLabel}: ${emailNotification.recipients.join(', ')}`, 'info');
    } else if (emailNotification.status === 'DISPATCHING_ASYNC' && Array.isArray(emailNotification.recipients) && emailNotification.recipients.length > 0) {
      showToast(`Notification queued in background for ${roleLabel}: ${emailNotification.recipients.join(', ')}`, 'info');
    } else if (emailNotification.status === 'QUEUED_NO_SMTP') {
      showToast(`Email queued for ${roleLabel} (${emailNotification.recipients.join(', ')}) — configure SMTP in .env to deliver.`, 'info');
    } else if (emailNotification.status === 'NO_ACTIVE_RECIPIENTS') {
      showToast(`No active ${roleLabel} user account found to email.`, 'warning');
    }
  };

  // Helper to persist worker mutations
  const commitWorkers = (updatedList) => {
    lastMutationAtRef.current = Date.now();
    setWorkers(updatedList);
    saveWorkers(updatedList);
  };

  // Await backend save, surface verified confirmation/notification feedback, and protect against timeout loss
  const persistStageMutation = async (apiPromise, warningLabel, localWorkerId = null, options = {}) => {
    const { outboxItem = null, successToast = null, auditEntry = null } = options;
    try {
      const savedWorker = await apiPromise;
      lastMutationAtRef.current = Date.now();

      if (outboxItem?.queueId) {
        await removeOutboxItem(outboxItem.queueId).catch(() => { });
        setPendingOutbox(prev => prev.filter(x => x.queueId !== outboxItem.queueId));
      }

      if (auditEntry) {
        logAuditEvent(auditEntry);
      }
      const resolvedToast = typeof successToast === 'function' ? successToast(savedWorker) : successToast;
      if (resolvedToast?.message) {
        showToast(resolvedToast.message, resolvedToast.type || 'success');
      }
      handleEmailFeedback(savedWorker?._emailNotification);

      if (savedWorker && savedWorker.id) {
        setWorkers(prev => {
          const resolvedSaved = preserveWorkerPhotos(prev, [savedWorker])[0] || savedWorker;
          const targetId = localWorkerId || resolvedSaved.id;
          const replaced = prev.map(w => (w.id === targetId || w.id === resolvedSaved.id ? resolvedSaved : w));
          const exists = replaced.some(w => w.id === resolvedSaved.id);
          const next = exists ? replaced : [resolvedSaved, ...replaced];
          saveWorkers(next);
          return next;
        });
        setActiveWorker(prev => preserveWorkerPhotos(prev ? [prev] : [], [savedWorker])[0] || savedWorker);
      }

      setSearchQuery('');
      // Refresh live roster cleanly in the background without blocking form submission
      void syncFabricData(true, true).catch(() => { });
      return { ok: true, data: savedWorker };
    } catch (err) {
      console.warn(`[Fabric] ${warningLabel} sync error:`, err);
      const isTransient = Boolean(outboxItem) && (
        Boolean(err?.isTransient) ||
        (typeof err?.status === 'number' && (err.status >= 500 || err.status === 408 || err.status === 429))
      );

      if (isTransient && outboxItem?.workerSnapshot) {
        const queuedRecord = await upsertOutboxItem({
          ...outboxItem,
          actorRole: outboxItem.actorRole || currentRole || '',
          actorEmail: outboxItem.actorEmail || currentUser?.email || '',
          auditEntry,
          lastError: err?.message || 'Timed out waiting for server',
          attempts: 1,
          nextRetryAt: computeNextOutboxRetryAt(1)
        }).catch(() => null);

        if (queuedRecord) {
          const updatedOutbox = await getOutboxItems().catch(() => []);
          setPendingOutbox(updatedOutbox);
          const queuedSnapshot = {
            ...outboxItem.workerSnapshot,
            _pendingLocalSync: true,
            _outboxQueueId: queuedRecord.queueId,
            _outboxError: queuedRecord.lastError
          };
          setWorkers(prev => {
            const targetId = localWorkerId || queuedSnapshot.id;
            const replaced = prev.map(w => (w.id === targetId || w.id === queuedSnapshot.id ? queuedSnapshot : w));
            const exists = replaced.some(w => w.id === queuedSnapshot.id);
            const next = exists ? replaced : [queuedSnapshot, ...replaced];
            saveWorkers(next);
            return next;
          });
          setActiveWorker(queuedSnapshot);
          showToast(
            `${warningLabel} timed out — saved safely in Pending Sync Queue and will auto-retry.`,
            'warning'
          );
          return { ok: true, queuedOffline: true, data: queuedSnapshot };
        }
      }

      showToast(err?.message || `${warningLabel} could not be saved to server.`, 'danger');
      void syncFabricData(true, true).catch(() => { });
      return { ok: false, error: err?.message };
    }
  };

  // Step 1: HR Registration (or Contractor Pre-HR Submission)
  const registerWorkerHR = async (hrData) => {
    if (currentRole !== ROLES.HR && currentRole !== ROLES.ADMIN && currentRole !== ROLES.CONTRACTOR) {
      showToast('Unauthorized: Only HR Operations or Contractors can submit candidates.', 'danger');
      return null;
    }

    const isContractor = currentRole === ROLES.CONTRACTOR;
    const { assignedWorkerId: inputEmployeeId, ...rawHrData } = hrData || {};
    const employeeId = (inputEmployeeId || '').trim().toUpperCase() || generateEmployeeId(workers, rawHrData.contractorCode, rawHrData.locationCode);
    const now = new Date().toISOString();
    const clientSubmissionId = String(rawHrData.clientSubmissionId || '').trim() || (
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `sub-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
    );
    const cleanHrData = {
      ...rawHrData,
      clientSubmissionId,
      fullName: (rawHrData.fullName || '').trim() || `Candidate (${employeeId})`,
      ...(isContractor ? {
        submittedByRole: 'CONTRACTOR',
        submittedBy: currentUser?.name || 'Contractor',
        submittedByEmail: currentUser?.email || '',
        submittedAt: now
      } : {})
    };
    const year = new Date().getFullYear();
    let maxRef = 0;
    workers.forEach(w => {
      const m = String(w.id || '').match(/-(\d+)$/);
      if (m) {
        const n = parseInt(m[1], 10);
        if (n > maxRef) maxRef = n;
      }
    });
    const newId = `WRK-${year}-${String(maxRef + 1).padStart(3, '0')}`;
    const newWorker = {
      id: newId,
      assignedWorkerId: employeeId,
      stage: isContractor ? STAGES.HR : STAGES.MEDICAL,
      status: isContractor ? 'PENDING_HR_REVIEW' : 'IN_PROGRESS',
      createdAt: now,
      updatedAt: now,
      completedAt: null,
      hasPhoto: Boolean(cleanHrData.photo),
      hasAadhaarDoc: Boolean(cleanHrData.aadhaarCardUrl),
      stageTimestamps: isContractor
        ? { submittedAt: now }
        : { hrAt: now },
      hr: {
        ...cleanHrData,
        hasPhoto: Boolean(cleanHrData.photo),
        hasAadhaarDoc: Boolean(cleanHrData.aadhaarCardUrl)
      },
      medical: null,
      safety: null,
      it: null,
      camp: null
    };
    if (cleanHrData.aadhaarCardUrl) {
      removedAadhaarIdsRef.current.delete(newId);
      aadhaarCacheRef.current.set(newId, { url: cleanHrData.aadhaarCardUrl, name: cleanHrData.aadhaarCardName || '' });
    }

    const updated = [newWorker, ...workers];
    commitWorkers(updated);
    setActiveWorker(newWorker);

    const auditEntry = {
      role: currentRole,
      action: isContractor ? 'CONTRACTOR_WORKER_SUBMITTED' : 'HR_WORKER_REGISTERED',
      workerId: newId,
      workerName: cleanHrData.fullName,
      details: isContractor
        ? `Contractor submitted candidate (${employeeId}) under ${cleanHrData.contractorName} for HR review.`
        : `Registered profile (${employeeId}) under contractor ${cleanHrData.contractorName}. Auto-routed to Medical Team.`
    };

    const successToast = {
      message: isContractor
        ? `Candidate ${cleanHrData.fullName} (${employeeId}) submitted for HR Review.`
        : `Worker ${cleanHrData.fullName} (${employeeId}) registered and routed to Medical Team.`,
      type: 'success'
    };

    // Sync to server, show verified confirmation feedback, or queue safely in outbox on timeout
    const saveRes = await persistStageMutation(
      apiRegisterWorker(newWorker),
      'Registration',
      newWorker.id,
      {
        auditEntry,
        successToast,
        outboxItem: {
          queueId: `REGISTER_HR:${newWorker.id}`,
          kind: 'REGISTER_HR',
          workerId: newWorker.id,
          stepPayload: newWorker,
          workerSnapshot: newWorker
        }
      }
    );
    return saveRes?.ok === false ? null : (saveRes?.data || newWorker);
  };

  // Step 1: Update Existing Worker HR Profile (or Accept Contractor Submission in HR Review)
  const updateWorkerHR = async (workerId, hrData, { acceptToMedical = false } = {}) => {
    if (currentRole !== ROLES.HR && currentRole !== ROLES.ADMIN && currentRole !== ROLES.CONTRACTOR) {
      showToast('Unauthorized: Only HR Operations can update HR candidate profiles.', 'danger');
      return { ok: false };
    }

    const { assignedWorkerId: inputEmployeeId, id: _ignoredWorkerId, ...cleanHrData } = hrData || {};
    const now = new Date().toISOString();

    if (cleanHrData.clearAadhaarDoc) {
      removedAadhaarIdsRef.current.add(workerId);
      aadhaarCacheRef.current.delete(workerId);
    } else if (cleanHrData.aadhaarCardUrl) {
      removedAadhaarIdsRef.current.delete(workerId);
      aadhaarCacheRef.current.set(workerId, { url: cleanHrData.aadhaarCardUrl, name: cleanHrData.aadhaarCardName || '' });
    }

    const updated = workers.map(w => {
      if (w.id !== workerId) return w;
      const shouldAdvance = acceptToMedical || (currentRole !== ROLES.CONTRACTOR && w.stage === STAGES.HR);
      const nextStage = shouldAdvance ? STAGES.MEDICAL : w.stage;
      const nextStatus = shouldAdvance ? 'IN_PROGRESS' : w.status;
      const nextHasAadhaarDoc = cleanHrData.clearAadhaarDoc
        ? false
        : Boolean(cleanHrData.aadhaarCardUrl || cleanHrData.hasAadhaarDoc || w.hasAadhaarDoc || w.hr?.hasAadhaarDoc);
      const nextHasPhoto = Boolean(cleanHrData.photo || w.hr?.photo || w.hasPhoto);
      return {
        ...w,
        assignedWorkerId: (inputEmployeeId || '').trim().toUpperCase() || w.assignedWorkerId,
        stage: nextStage,
        status: nextStatus,
        updatedAt: now,
        hasPhoto: nextHasPhoto,
        hasAadhaarDoc: nextHasAadhaarDoc,
        stageTimestamps: {
          ...(w.stageTimestamps || {}),
          ...(shouldAdvance ? { hrReviewedAt: now, hrAt: now } : {})
        },
        hr: {
          ...w.hr,
          ...cleanHrData,
          hasPhoto: nextHasPhoto,
          hasAadhaarDoc: nextHasAadhaarDoc,
          ...(cleanHrData.clearAadhaarDoc ? { aadhaarCardUrl: '', aadhaarCardName: '' } : {}),
          ...(shouldAdvance ? {
            hrReviewedBy: currentUser?.name || currentUser?.email || 'HR Officer',
            hrReviewedAt: now
          } : {})
        }
      };
    });

    commitWorkers(updated);
    const updatedTarget = updated.find(w => w.id === workerId);
    setActiveWorker(updatedTarget);

    const isAccepting = acceptToMedical || (currentRole !== ROLES.CONTRACTOR && updatedTarget?.hr?.hrReviewedAt === now);
    const auditEntry = {
      role: currentRole,
      action: isAccepting ? 'HR_CONTRACTOR_SUBMISSION_ACCEPTED' : 'HR_WORKER_UPDATED',
      workerId,
      workerName: cleanHrData.fullName || updatedTarget?.hr?.fullName,
      details: isAccepting
        ? `HR reviewed and accepted contractor submission (${updatedTarget?.assignedWorkerId}). Routed to Medical Team.`
        : `Updated candidate personal and trade information.`
    };

    const successToast = {
      message: isAccepting
        ? `Candidate ${cleanHrData.fullName || updatedTarget?.hr?.fullName} accepted & routed to Medical Team.`
        : `Worker ${cleanHrData.fullName || 'profile'} updated successfully.`,
      type: 'success'
    };

    if (updatedTarget) {
      return await persistStageMutation(
        apiRegisterWorker({ ...updatedTarget, _isUpdate: true, _acceptReview: Boolean(isAccepting) }),
        'HR update',
        workerId,
        {
          auditEntry,
          successToast,
          outboxItem: {
            queueId: `UPDATE_HR:${workerId}`,
            kind: 'UPDATE_HR',
            workerId,
            stepPayload: updatedTarget,
            workerSnapshot: updatedTarget,
            meta: { isAccepting: Boolean(isAccepting) }
          }
        }
      );
    }
    return { ok: true };
  };

  // Step 2: Medical Examination (preserves previous records in medical.history on re-test)
  const updateWorkerMedical = async (workerId, medicalData) => {
    if (currentRole !== ROLES.MEDICAL && currentRole !== ROLES.ADMIN) {
      showToast('Unauthorized: Only Medical Health Officers can record medical examinations.', 'danger');
      return;
    }

    const now = new Date().toISOString();
    const isFit = isMedicalFitForNextStage(medicalData.fitnessStatus);
    const isHold = medicalData.fitnessStatus === 'HOLD';

    const updated = workers.map(w => {
      if (w.id !== workerId) return w;

      const existingHistory = Array.isArray(w.medical?.history) ? [...w.medical.history] : [];
      const hasPriorRecord = Boolean(w.medical && (w.medical.fitnessStatus || w.medical.examinedAt || w.medical.examinerName));
      const updatedHistory = hasPriorRecord
        ? [
          {
            ...w.medical,
            history: undefined,
            archivedAt: now
          },
          ...existingHistory
        ]
        : existingHistory;

      let nextStage = STAGES.FLAGGED;
      let nextStatus = 'FLAGGED';
      if (isFit) {
        if (w.stage > STAGES.MEDICAL && w.stage <= STAGES.COMPLETED) {
          nextStage = w.stage;
          nextStatus = w.status || 'IN_PROGRESS';
        } else {
          nextStage = STAGES.SAFETY;
          nextStatus = 'IN_PROGRESS';
        }
      } else if (isHold) {
        nextStage = STAGES.MEDICAL;
        nextStatus = 'HOLD';
      }

      const prevTimestamps = w.stageTimestamps || { hrAt: w.createdAt };

      return {
        ...w,
        stage: nextStage,
        status: nextStatus,
        updatedAt: now,
        stageTimestamps: {
          ...prevTimestamps,
          medicalAt: prevTimestamps.medicalAt || now
        },
        medical: {
          ...medicalData,
          followUpNotified: false,
          examinedAt: now,
          history: updatedHistory
        },
        safety: isFit ? (w.safety?.briefingDone ? w.safety : null) : w.safety
      };
    });

    commitWorkers(updated);
    const updatedTarget = updated.find(w => w.id === workerId);
    setActiveWorker(updatedTarget);

    const auditEntry = {
      role: currentRole,
      action: isFit
        ? (medicalData.fitnessStatus === 'FIT_WITH_PRECAUTIONS'
          ? 'MEDICAL_FIT_WITH_PRECAUTIONS'
          : (medicalData.fitnessStatus === 'FIT_WITH_FOLLOW_UP' ? 'MEDICAL_FIT_WITH_FOLLOW_UP' : 'MEDICAL_FIT_APPROVED'))
        : (isHold ? 'MEDICAL_ON_HOLD' : 'MEDICAL_UNFIT_FLAGGED'),
      workerId,
      workerName: updatedTarget?.hr?.fullName,
      details: isFit
        ? `Medical examination PASSED (${medicalData.fitnessStatus}${medicalData.fitnessStatus === 'FIT_WITH_FOLLOW_UP' && medicalData.followUpDate ? `, Follow-up ${medicalData.followUpDays}d on ${medicalData.followUpDate}` : ''}).${medicalData.remarks ? ` Remarks: ${medicalData.remarks}` : ''}`
        : isHold
          ? `Medical HOLD: ${medicalData.remarks || 'Pending follow-up'}. Held at Medical stage.`
          : `Medical UNFIT: ${medicalData.remarks}. Candidate onboarding halted.`
    };
    let successToast;
    if (medicalData.fitnessStatus === 'FIT_WITH_PRECAUTIONS') {
      successToast = { message: 'Medical fitness certified FIT WITH PRECAUTIONS. Routed to EHS Safety Team.', type: 'info' };
    } else if (medicalData.fitnessStatus === 'FIT_WITH_FOLLOW_UP') {
      successToast = { message: `Medical certified FIT WITH FOLLOW UP (${medicalData.followUpDays}d — due ${medicalData.followUpDate}). Routed to Safety.`, type: 'info' };
    } else if (isFit) {
      successToast = { message: 'Medical fitness certified FIT. Profile routed to EHS Safety Team.', type: 'success' };
    } else if (isHold) {
      successToast = { message: 'Worker placed on MEDICAL HOLD at Step 2 for follow-up clearance.', type: 'warning' };
    } else {
      successToast = { message: 'Worker marked UNFIT. Profile halted and flagged with medical remark.', type: 'danger' };
    }

    if (updatedTarget) {
      return await persistStageMutation(
        apiUpdateMedical(workerId, updatedTarget.medical, updatedTarget),
        'Medical',
        workerId,
        {
          auditEntry,
          successToast,
          outboxItem: {
            queueId: `MEDICAL:${workerId}`,
            kind: 'MEDICAL',
            workerId,
            stepPayload: updatedTarget.medical,
            workerSnapshot: updatedTarget
          }
        }
      );
    }
    return { ok: true };
  };

  // Step 3: Safety Briefing & PPE
  const updateWorkerSafety = async (workerId, safetyData) => {
    if (currentRole !== ROLES.SAFETY && currentRole !== ROLES.ADMIN) {
      showToast('Unauthorized: Only EHS Safety Officers can record safety inductions.', 'danger');
      return;
    }

    const now = new Date().toISOString();
    const updated = workers.map(w => {
      if (w.id !== workerId) return w;

      const prevTimestamps = w.stageTimestamps || { hrAt: w.createdAt };
      return {
        ...w,
        stage: w.stage > STAGES.SAFETY && w.stage <= STAGES.COMPLETED ? w.stage : STAGES.IT,
        updatedAt: now,
        stageTimestamps: {
          ...prevTimestamps,
          safetyAt: prevTimestamps.safetyAt || now
        },
        safety: {
          ...safetyData,
          briefingDone: true,
          inductedAt: now,
          safetyDate: safetyData.safetyDate || now.slice(0, 10)
        },
        it: w.it?.itAdminSignature ? w.it : null
      };
    });

    commitWorkers(updated);
    const updatedTarget = updated.find(w => w.id === workerId);
    setActiveWorker(updatedTarget);

    const auditEntry = {
      role: currentRole,
      action: 'SAFETY_INDUCTION_COMPLETED',
      workerId,
      workerName: updatedTarget?.hr?.fullName,
      details: `EHS briefing completed (${safetyData.topicsCovered.length} topics) & PPE issued (${safetyData.ppeIssued.length} items). Auto-pushed to CWMS API & routed to IT Stage.`
    };
    if (updatedTarget) {
      const result = await persistStageMutation(
        apiUpdateSafety(workerId, updatedTarget.safety, updatedTarget),
        'Safety',
        workerId,
        {
          auditEntry,
          successToast: (savedWorker) => {
            const cwmsRes = savedWorker?._cwmsPushResult;
            if (cwmsRes?.queued || cwmsRes?.status === 'QUEUED') {
              return {
                message: 'Safety briefing logged & routed to IT Stage (CWMS API push running in background).',
                type: 'success'
              };
            }
            if (cwmsRes?.success) {
              return { message: 'Safety briefing logged, CWMS Master synced & worker routed to IT Stage.', type: 'success' };
            }
            if (cwmsRes && cwmsRes.success === false) {
              return {
                message: `Safety briefing logged & routed to IT Stage (CWMS auto-push failed: ${cwmsRes.message || 'Use Re-Push in IT'}).`,
                type: 'warning'
              };
            }
            return { message: 'Safety briefing & PPE issuance logged. Worker routed to IT Stage.', type: 'success' };
          },
          outboxItem: {
            queueId: `SAFETY:${workerId}`,
            kind: 'SAFETY',
            workerId,
            stepPayload: updatedTarget.safety,
            workerSnapshot: updatedTarget
          }
        }
      );
      if (result?.ok && result?.data?._cwmsPushResult?.queued) {
        setTimeout(() => {
          void syncFabricData(true, true).catch(() => { });
        }, 4000);
      }
      return result;
    }
    return { ok: true };
  };

  // Step 4: CWMS Data Entry
  const updateWorkerCWMS = async (workerId, cwmsData) => {
    if (currentRole !== ROLES.CWMS && currentRole !== ROLES.ADMIN) {
      showToast('Unauthorized: Only CWMS Data Operators can submit CWMS data.', 'danger');
      return;
    }

    const now = new Date().toISOString();
    const updated = workers.map(w => {
      if (w.id !== workerId) return w;

      const prevTimestamps = w.stageTimestamps || { hrAt: w.createdAt };
      const nextTrade = cwmsData.trade || cwmsData.designationLabel || w.hr?.trade || '';
      return {
        ...w,
        stage: w.stage > STAGES.CWMS && w.stage <= STAGES.COMPLETED ? w.stage : STAGES.IT,
        updatedAt: now,
        stageTimestamps: {
          ...prevTimestamps,
          cwmsAt: prevTimestamps.cwmsAt || now
        },
        hr: {
          ...(w.hr || {}),
          cwmsSite: cwmsData.cwmsSite || '',
          categoryCode: cwmsData.categoryCode || '',
          deptCode: cwmsData.deptCode || '',
          divisionCode: cwmsData.divisionCode || '',
          designationCode: cwmsData.designationCode || '',
          areaCode: cwmsData.areaCode || w.hr?.areaCode || '601',
          trade: nextTrade,
          cwmsEnteredBy: cwmsData.enteredBy || '',
          cwmsEnteredAt: now
        },
        cwms: {
          ...cwmsData,
          submittedAt: now
        }
      };
    });

    commitWorkers(updated);
    const updatedTarget = updated.find(w => w.id === workerId);
    setActiveWorker(updatedTarget);

    const auditEntry = {
      role: currentRole,
      action: 'CWMS_DATA_COMPLETED',
      workerId,
      workerName: updatedTarget?.hr?.fullName,
      details: `CWMS Data entered (Site ${cwmsData.cwmsSite}, Dept ${cwmsData.deptCode}, Desig ${cwmsData.designationCode}). Routed to IT Biometrics.`
    };
    if (updatedTarget) {
      return await persistStageMutation(
        apiUpdateCwmsData(workerId, updatedTarget.cwms, updatedTarget),
        'CWMS Data',
        workerId,
        {
          auditEntry,
          successToast: { message: 'CWMS Data saved. Worker routed to IT Biometrics.', type: 'success' },
          outboxItem: {
            queueId: `CWMS:${workerId}`,
            kind: 'CWMS',
            workerId,
            stepPayload: updatedTarget.cwms,
            workerSnapshot: updatedTarget
          }
        }
      );
    }
    return { ok: true };
  };

  // Step 4: IT Biometrics & Undertaking
  const updateWorkerIT = async (workerId, itData) => {
    if (currentRole !== ROLES.IT && currentRole !== ROLES.ADMIN) {
      showToast('Unauthorized: Only IT Specialists can record biometric registrations.', 'danger');
      return;
    }

    const now = new Date().toISOString();
    const updated = workers.map(w => {
      if (w.id !== workerId) return w;

      const generatedId = w.assignedWorkerId || `LME-2026-${Math.floor(1000 + Math.random() * 9000)}`;
      const prevTimestamps = w.stageTimestamps || { hrAt: w.createdAt };

      return {
        ...w,
        assignedWorkerId: generatedId,
        stage: w.stage > STAGES.IT && w.stage <= STAGES.COMPLETED ? w.stage : STAGES.CAMP,
        updatedAt: now,
        stageTimestamps: {
          ...prevTimestamps,
          itAt: prevTimestamps.itAt || now
        },
        it: {
          ...itData,
          workerIdGenerated: true,
          enrolledAt: now,
          itDate: itData.itDate || now.slice(0, 10)
        },
        camp: w.camp?.campName ? w.camp : null
      };
    });

    commitWorkers(updated);
    const updatedTarget = updated.find(w => w.id === workerId);
    setActiveWorker(updatedTarget);

    const auditEntry = {
      role: currentRole,
      action: 'IT_BIOMETRICS_REGISTERED',
      workerId,
      workerName: updatedTarget?.hr?.fullName,
      details: `Face biometric enrolled, CWMS registered, and Worker ID ${updatedTarget.assignedWorkerId} issued. Routed to Camp Team.`
    };
    if (updatedTarget) {
      return await persistStageMutation(
        apiUpdateIT(workerId, updatedTarget.it, updatedTarget),
        'IT',
        workerId,
        {
          auditEntry,
          successToast: { message: `IT Enrollment complete. Worker ID ${updatedTarget.assignedWorkerId} assigned. Routed to Camp Team.`, type: 'success' },
          outboxItem: {
            queueId: `IT:${workerId}`,
            kind: 'IT',
            workerId,
            stepPayload: updatedTarget.it,
            workerSnapshot: updatedTarget
          }
        }
      );
    }
    return { ok: true };
  };

  // Step 4 (IT Only): Push Employee Master to CWMS AtTrackPlusAPI
  const pushWorkerToCwms = async (workerId, options = {}) => {
    const { batchId = 'SINGLE', silentToast = false, skipBackgroundSync = false } = options || {};
    if (currentRole !== ROLES.IT) {
      if (!silentToast) {
        showToast('Access Restricted: Only IT login is authorized to push Employee Master to CWMS.', 'danger');
      }
      return { ok: false, error: 'Unauthorized: IT login required.' };
    }

    try {
      const res = await apiPushWorkerToCwms(workerId, { batchId });
      const savedWorker = res?.data;
      lastMutationAtRef.current = Date.now();
      if (savedWorker && savedWorker.id) {
        setWorkers(prev => {
          const next = prev.map(w => (w.id === savedWorker.id ? savedWorker : w));
          saveWorkers(next);
          return next;
        });
        setActiveWorker(prev => (prev?.id === savedWorker.id ? savedWorker : prev));
      }
      logAuditEvent({
        role: currentRole,
        action: 'IT_CWMS_EMPLOYEE_PUSHED',
        workerId,
        workerName: savedWorker?.hr?.fullName || workerId,
        details: `CWMS API Push Success [${batchId}]: ${res?.message || 'Employee Record Saved.'}`
      });
      if (!silentToast) {
        showToast(`CWMS Push Success: ${res?.message || 'Employee Record Saved.'}`, 'success');
      }
      if (!skipBackgroundSync) {
        void syncFabricData(true, true).catch(() => { });
      }
      return {
        ok: true,
        apiStatus: res?.apiStatus || 200,
        message: res?.message || 'Employee Record Saved.',
        cwmsResult: res?.cwmsResult || null,
        logEntry: res?.logEntry || null,
        data: savedWorker
      };
    } catch (err) {
      if (err?.workerData && err.workerData.id) {
        setWorkers(prev => {
          const next = prev.map(w => (w.id === err.workerData.id ? err.workerData : w));
          saveWorkers(next);
          return next;
        });
        setActiveWorker(prev => (prev?.id === err.workerData.id ? err.workerData : prev));
      }
      if (!silentToast) {
        showToast(err?.message || 'CWMS push failed.', 'danger');
      }
      return {
        ok: false,
        apiStatus: err?.apiStatus || 500,
        error: err?.message || 'CWMS push failed.',
        cwmsResult: err?.cwmsResult || null,
        logEntry: err?.logEntry || null,
        data: err?.workerData || null
      };
    }
  };

  const fetchCwmsLogs = useCallback(async (params = {}) => {
    return await apiGetCwmsLogs(params);
  }, []);

  // Step 5: Camp Housing & Final Onboarding
  const updateWorkerCamp = async (workerId, campData) => {
    if (currentRole !== ROLES.CAMP && currentRole !== ROLES.ADMIN) {
      showToast('Unauthorized: Only Camp Management can record housing allocations.', 'danger');
      return;
    }

    const updated = workers.map(w => {
      if (w.id !== workerId) return w;

      const completedAt = new Date().toISOString();
      const prevTimestamps = w.stageTimestamps || { hrAt: w.createdAt };
      return {
        ...w,
        stage: STAGES.COMPLETED,
        status: 'COMPLETED',
        updatedAt: completedAt,
        completedAt,
        stageTimestamps: {
          ...prevTimestamps,
          campAt: prevTimestamps.campAt || completedAt
        },
        camp: {
          ...campData,
          gatePassActive: true,
          allocatedAt: completedAt,
          allocationDate: campData.allocationDate || completedAt.slice(0, 10)
        }
      };
    });

    commitWorkers(updated);
    const updatedTarget = updated.find(w => w.id === workerId);
    setActiveWorker(updatedTarget);

    const auditEntry = {
      role: currentRole,
      action: 'CAMP_BED_ALLOCATED_COMPLETED',
      workerId,
      workerName: updatedTarget?.hr?.fullName,
      details: `Accommodation allocated: ${campData.campName}, ${campData.blockNumber}, Room ${campData.roomNumber}, Bed ${campData.bedNumber}. Gate Pass ACTIVATED.`
    };
    if (updatedTarget) {
      return await persistStageMutation(
        apiUpdateCamp(workerId, updatedTarget.camp, updatedTarget),
        'Camp',
        workerId,
        {
          auditEntry,
          successToast: { message: 'Housing allocated! Worker onboarding complete and Gate Pass is ACTIVE.', type: 'success' },
          outboxItem: {
            queueId: `CAMP:${workerId}`,
            kind: 'CAMP',
            workerId,
            stepPayload: updatedTarget.camp,
            workerSnapshot: updatedTarget
          }
        }
      );
    }
    return { ok: true };
  };

  // Admin Override
  const adminOverrideWorker = async (workerId, newStage, reason) => {
    const now = new Date().toISOString();
    const updated = workers.map(w => {
      if (w.id !== workerId) return w;
      return {
        ...w,
        stage: newStage,
        status: newStage === STAGES.FLAGGED ? 'FLAGGED' : (newStage === STAGES.COMPLETED ? 'COMPLETED' : 'IN_PROGRESS'),
        updatedAt: now,
        completedAt: newStage === STAGES.COMPLETED ? (w.completedAt || now) : null
      };
    });

    commitWorkers(updated);
    const updatedTarget = updated.find(w => w.id === workerId);
    setActiveWorker(updatedTarget);

    const resolvedStatus = newStage === STAGES.FLAGGED ? 'FLAGGED' : (newStage === STAGES.COMPLETED ? 'COMPLETED' : 'IN_PROGRESS');

    const auditEntry = {
      role: 'ADMIN_OVERRIDE',
      action: 'STAGE_OVERRIDE_APPLIED',
      workerId,
      workerName: updatedTarget?.hr?.fullName,
      details: `Admin force shifted worker stage to ${newStage}. Reason: ${reason}`
    };
    logAuditEvent(auditEntry);

    showToast(`Admin override applied: Worker transitioned to stage ${newStage}.`, 'info');
    return await persistStageMutation(apiOverrideWorker(workerId, newStage, resolvedStatus), 'Override', workerId);
  };

  const resetAllData = () => {
    const initial = resetToInitialData();
    setWorkers(initial);
    setActiveWorker(initial[0]);
    const auditEntry = {
      role: currentRole,
      action: 'SYSTEM_DATABASE_RESET',
      workerId: 'ALL',
      workerName: 'System',
      details: 'Restored initial production demo dataset.'
    };
    logAuditEvent(auditEntry);
    apiLogAudit(auditEntry);
    showToast('System database reset to initial verified records.', 'info');
  };

  // Quick Photo Update (for HR / Admin from anywhere)
  const updateWorkerPhoto = useCallback(async (workerId, photoUrl) => {
    lastMutationAtRef.current = Date.now();
    if (!photoUrl) {
      removedPhotoIdsRef.current.add(workerId);
      photoCacheRef.current.delete(workerId);
    } else {
      removedPhotoIdsRef.current.delete(workerId);
      photoCacheRef.current.set(workerId, photoUrl);
    }

    setWorkers(prevWorkers => {
      const updated = prevWorkers.map(w => {
        if (w.id === workerId) {
          return {
            ...w,
            updatedAt: new Date().toISOString(),
            hasPhoto: Boolean(photoUrl),
            hr: {
              ...w.hr,
              photo: photoUrl,
              hasPhoto: Boolean(photoUrl)
            }
          };
        }
        return w;
      });
      saveWorkers(updated);
      return updated;
    });

    setActiveWorker(prev => {
      if (prev?.id === workerId) {
        return {
          ...prev,
          hr: { ...prev.hr, photo: photoUrl }
        };
      }
      return prev;
    });

    try {
      await apiUpdateWorkerPhoto(workerId, photoUrl);
      lastMutationAtRef.current = Date.now();
      showToast('Worker photograph saved to Microsoft Fabric SQL database.', 'success');
    } catch (err) {
      console.warn('[WorkerContext] Photo save notice:', err);
      showToast(`Photo updated on screen, but server save failed: ${err?.message || 'Network error'}`, 'danger');
    }
  }, [showToast]);

  // Quick Aadhaar / Govt ID Document Update (for HR / Admin / Contractor pending Stage 1)
  const updateWorkerAadhaarDoc = useCallback(async (workerId, { aadhaarCardUrl = '', aadhaarCardName = '' } = {}) => {
    lastMutationAtRef.current = Date.now();
    if (!aadhaarCardUrl) {
      removedAadhaarIdsRef.current.add(workerId);
      aadhaarCacheRef.current.delete(workerId);
    } else {
      removedAadhaarIdsRef.current.delete(workerId);
      aadhaarCacheRef.current.set(workerId, { url: aadhaarCardUrl, name: aadhaarCardName || '' });
    }
    const hasAadhaarDoc = Boolean(aadhaarCardUrl);
    setWorkers(prevWorkers => {
      const updated = prevWorkers.map(w => (
        w.id === workerId
          ? {
              ...w,
              updatedAt: new Date().toISOString(),
              hasAadhaarDoc,
              hr: { ...w.hr, aadhaarCardUrl, aadhaarCardName: aadhaarCardName || '', hasAadhaarDoc }
            }
          : w
      ));
      saveWorkers(updated);
      return updated;
    });
    setActiveWorker(prev => (
      prev?.id === workerId
        ? { ...prev, hasAadhaarDoc, hr: { ...prev.hr, aadhaarCardUrl, aadhaarCardName: aadhaarCardName || '', hasAadhaarDoc } }
        : prev
    ));
    try {
      await apiUpdateWorkerAadhaarDoc(workerId, { aadhaarCardUrl, aadhaarCardName });
      lastMutationAtRef.current = Date.now();
      showToast(hasAadhaarDoc ? 'Aadhaar / Govt ID document saved.' : 'Aadhaar document removed.', 'success');
      return { ok: true };
    } catch (err) {
      showToast(`Aadhaar document save failed: ${err?.message || 'Network error'}`, 'danger');
      return { ok: false, error: err?.message };
    }
  }, [showToast]);

  // Transfer worker to a different contractor agency while retaining all stage progress & history
  const transferWorker = useCallback(async (workerId, payload = {}) => {
    if (currentRole !== ROLES.HR && currentRole !== ROLES.ADMIN) {
      showToast('Unauthorized: Only HR Operations or System Admin can perform worker transfers.', 'danger');
      return { ok: false, error: 'Unauthorized' };
    }
    try {
      lastMutationAtRef.current = Date.now();
      const res = await apiTransferWorker(workerId, payload);
      const transferredWorker = res?.data;
      const transferEntry = res?.transfer;
      if (!transferredWorker) {
        throw new Error(res?.error || 'Worker transfer failed on server.');
      }
      const nextWorkers = preserveWorkerPhotos(
        workersRef.current || [],
        (workersRef.current || []).map(w => (w.id === workerId ? { ...w, ...transferredWorker } : w))
      );
      commitWorkers(nextWorkers);
      setActiveWorker(prev => {
        if (prev?.id !== workerId) return prev;
        return preserveWorkerPhotos([prev], [{ ...prev, ...transferredWorker }])[0] || transferredWorker;
      });
      logAuditEvent({
        role: currentRole,
        action: 'WORKER_CONTRACTOR_TRANSFER',
        workerId,
        workerName: transferredWorker.hr?.fullName || '',
        details: `Transferred ${transferEntry?.previousContractorName || 'previous agency'} (${transferEntry?.previousEmployeeId || '—'}) -> ${transferEntry?.newContractorName || ''} (${transferEntry?.newEmployeeId || ''}); carried forward Stage ${transferEntry?.carriedForwardStage}`
      });
      lastMutationAtRef.current = Date.now();
      showToast(
        `Transferred ${transferredWorker.hr?.fullName || workerId} to ${transferEntry?.newContractorName || 'new contractor'} (New Employee ID: ${transferEntry?.newEmployeeId}). All records carried forward.`,
        'success'
      );
      return { ok: true, data: transferredWorker, transfer: transferEntry };
    } catch (err) {
      showToast(err?.message || 'Worker transfer failed.', 'danger');
      return { ok: false, error: err?.message || 'Worker transfer failed.' };
    }
  }, [currentRole, preserveWorkerPhotos, showToast]);

  // Save or update a contractor in Master Register (Fabric SQL + Local Store)
  const saveContractor = useCallback(async (formData, editId = null) => {
    const isEdit = Boolean(editId);
    const payload = {
      ...formData,
      id: editId || formData.id || `CTR-${Date.now().toString().slice(-6)}`,
      createdAt: formData.createdAt || new Date().toISOString()
    };
    const saved = await apiSaveContractor(payload, isEdit);
    setContractors(prev => {
      const next = isEdit
        ? prev.map(c => (c.id === editId ? saved : c))
        : [saved, ...prev.filter(c => c.id !== saved.id)];
      saveStoredContractors(next);
      return next;
    });
    return saved;
  }, []);

  // Delete a contractor from Master Register
  const deleteContractor = useCallback(async (contractorId) => {
    await apiDeleteContractor(contractorId);
    setContractors(prev => {
      const next = prev.filter(c => c.id !== contractorId);
      saveStoredContractors(next);
      return next;
    });
  }, []);

  // Save or update a location in Plant Location Master
  const saveLocation = useCallback(async (formData, editId = null) => {
    const isEdit = Boolean(editId);
    const cleanCode = String(formData.locationCode || '').trim().toUpperCase();
    const payload = {
      ...formData,
      id: editId || formData.id || `LOC-${cleanCode || Date.now().toString().slice(-6)}`,
      locationCode: cleanCode,
      locationName: String(formData.locationName || '').trim(),
      status: formData.status || 'ACTIVE'
    };
    const saved = await apiSaveLocation(payload, isEdit);
    setLocations(prev => {
      const next = isEdit
        ? prev.map(l => (l.id === editId ? saved : l))
        : [...prev.filter(l => l.id !== saved.id && l.locationCode !== saved.locationCode), saved];
      saveStoredLocations(next);
      return next;
    });
    return saved;
  }, []);

  // Delete a location from Plant Location Master
  const deleteLocation = useCallback(async (locationId) => {
    await apiDeleteLocation(locationId);
    setLocations(prev => {
      const next = prev.filter(l => l.id !== locationId);
      saveStoredLocations(next);
      return next;
    });
  }, []);

  // Save configurable stage dropdown masters
  const saveDropdownMasters = useCallback(async (nextConfig) => {
    const merged = mergeDropdownMasters(nextConfig);
    const saved = await apiSaveDropdownMasters(merged);
    const resolved = mergeDropdownMasters(saved);
    setDropdownMasters(resolved);
    saveStoredDropdownMasters(resolved);
    return resolved;
  }, []);

  // Clear local browser cache and force live resync from database
  const clearLocalCache = useCallback(async () => {
    clearStoredWorkers();
    photoCacheRef.current.clear();
    photoRequestsInFlightRef.current.clear();
    try {
      localStorage.removeItem(CONTRACTORS_STORAGE_KEY);
      localStorage.removeItem(LEGACY_CONTRACTORS_STORAGE_KEY);
      localStorage.removeItem(LOCATIONS_STORAGE_KEY);
      localStorage.removeItem(DROPDOWN_MASTERS_STORAGE_KEY);
    } catch (e) { }
    showToast('Clearing local browser cache and refreshing from database...', 'info');
    await syncFabricData();
    showToast('Browser cache cleared & live database synced.', 'success');
  }, [syncFabricData]);

  const value = useMemo(() => ({
    workers,
    contractors,
    locations,
    dropdownMasters,
    activeWorker,
    setActiveWorker,
    searchQuery,
    setSearchQuery,
    selectedStageFilter,
    setSelectedStageFilter,
    pipelineFromDate,
    setPipelineFromDate,
    pipelineToDate,
    setPipelineToDate,
    pipelineDateBasis,
    setPipelineDateBasis,
    toasts,
    toastMessage,
    showToast,
    dismissToast,
    fabricStatus,
    refreshFabricStatus,
    runFabricDiagnostics,
    startFabricAuth,
    checkAuthStatus,
    isSyncing,
    pendingOutboxCount: pendingOutbox.filter(item => isOutboxItemRelevantToRole(item, currentRole)).length,
    isFlushingOutbox,
    retryPendingOutbox: () => flushPendingOutbox({ manual: true }),
    refreshWorkers: syncFabricData,
    refreshContractors: syncFabricData,
    saveContractor,
    deleteContractor,
    saveLocation,
    deleteLocation,
    saveDropdownMasters,
    clearLocalCache,
    registerWorkerHR,
    updateWorkerHR,
    updateWorkerMedical,
    updateWorkerSafety,
    updateWorkerCWMS,
    updateWorkerIT,
    pushWorkerToCwms,
    fetchCwmsLogs,
    updateWorkerCamp,
    adminOverrideWorker,
    transferWorker,
    updateWorkerPhoto,
    ensureWorkerPhotos,
    ensureWorkerAadhaarDoc,
    updateWorkerAadhaarDoc,
    resetAllData
  }), [
    workers,
    contractors,
    locations,
    dropdownMasters,
    activeWorker,
    searchQuery,
    selectedStageFilter,
    pipelineFromDate,
    pipelineToDate,
    pipelineDateBasis,
    toasts,
    toastMessage,
    fabricStatus,
    refreshFabricStatus,
    runFabricDiagnostics,
    isSyncing,
    pendingOutbox,
    isFlushingOutbox,
    flushPendingOutbox,
    syncFabricData,
    saveContractor,
    deleteContractor,
    saveLocation,
    deleteLocation,
    saveDropdownMasters,
    clearLocalCache,
    transferWorker,
    updateWorkerPhoto,
    ensureWorkerPhotos,
    ensureWorkerAadhaarDoc,
    updateWorkerAadhaarDoc,
    fetchCwmsLogs,
    currentRole
  ]);

  return (
    <WorkerContext.Provider value={value}>
      {children}
    </WorkerContext.Provider>
  );
};

export const useWorkers = () => useContext(WorkerContext);
