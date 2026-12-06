import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { getStoredWorkers, saveWorkers, resetToInitialData, clearStoredWorkers } from '../services/storageService';
import { logAuditEvent } from '../services/auditService';
import { ROLES, STAGES, DEFAULT_DROPDOWN_MASTERS, mergeDropdownMasters } from '../types/constants';
import { generateEmployeeId, isMedicalFitForNextStage } from '../services/validationService';
import { useAuth } from './AuthContext';
import {
  apiGetWorkers,
  apiRegisterWorker,
  apiUpdateWorkerPhoto,
  apiUpdateMedical,
  apiUpdateSafety,
  apiUpdateCwmsData,
  apiUpdateIT,
  apiPushWorkerToCwms,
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
  const lastMutationAtRef = useRef(0);
  const syncInFlightRef = useRef(false);
  const syncPromiseRef = useRef(null);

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
            setWorkers(remoteWorkers);
            setActiveWorker(prev => {
              if (!prev) return remoteWorkers[0] || null;
              const match = remoteWorkers.find(w => w.id === prev.id);
              return match || remoteWorkers[0] || null;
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
  }, [isAuthenticated]);

  // Initial load from storage, live backend sync on login, and periodic/focus auto-refresh
  useEffect(() => {
    if (!isAuthenticated) {
      // Clear in-memory worker & contractor rosters when logged out
      setWorkers([]);
      setContractors([]);
      setLocations(DEFAULT_LOCATIONS_LIST);
      setActiveWorker(null);
      return undefined;
    }

    // 1. Instant local load for zero-delay initial rendering
    const loaded = getStoredWorkers();
    if (loaded.length > 0) {
      setWorkers(loaded);
      setActiveWorker(loaded[0]);
    }

    const loadedContractors = getStoredContractors();
    if (loadedContractors.length > 0) {
      setContractors(loadedContractors);
    }

    const loadedLocations = getStoredLocations();
    if (loadedLocations.length > 0) {
      setLocations(loadedLocations);
    }

    // 2. Fetch fresh live data from database/Fabric + quick 3.5s warmup follow-up if initial fetch returned empty
    let quickRetryTimer = null;
    syncFabricData().then(() => {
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
    }, 15000);

    const handleVisibilityOrFocus = () => {
      if (shouldBackgroundRefresh()) {
        syncFabricData(true);
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      if (quickRetryTimer) clearTimeout(quickRetryTimer);
      clearInterval(pollInterval);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [isAuthenticated, syncFabricData]);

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

  const showToast = (message, type = 'success') => {
    const toastId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts(prev => [...prev.slice(-2), { message, type, id: toastId }]);
    const duration = (type === 'danger' || type === 'warning') ? 7000 : 4500;
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== toastId));
    }, duration);
  };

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

  // Await backend save, surface notification feedback, and refresh live roster immediately
  const persistStageMutation = async (apiPromise, warningLabel, localWorkerId = null) => {
    try {
      const savedWorker = await apiPromise;
      handleEmailFeedback(savedWorker?._emailNotification);
      lastMutationAtRef.current = Date.now();

      if (savedWorker && savedWorker.id) {
        setWorkers(prev => {
          const targetId = localWorkerId || savedWorker.id;
          const replaced = prev.map(w => (w.id === targetId || w.id === savedWorker.id ? savedWorker : w));
          const exists = replaced.some(w => w.id === savedWorker.id);
          const next = exists ? replaced : [savedWorker, ...replaced];
          saveWorkers(next);
          return next;
        });
        setActiveWorker(savedWorker);
      }

      setSearchQuery('');
      // Refresh live roster cleanly in the background without blocking form submission
      void syncFabricData(true, true).catch(() => { });
      return { ok: true, data: savedWorker };
    } catch (err) {
      console.warn(`[Fabric] ${warningLabel} sync error:`, err);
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
    const cleanHrData = {
      ...rawHrData,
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
      stageTimestamps: isContractor
        ? { submittedAt: now }
        : { hrAt: now },
      hr: cleanHrData,
      medical: null,
      safety: null,
      it: null,
      camp: null
    };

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
    logAuditEvent(auditEntry);
    apiLogAudit(auditEntry);

    showToast(
      isContractor
        ? `Candidate ${cleanHrData.fullName} (${employeeId}) submitted for HR Review.`
        : `Worker ${cleanHrData.fullName} (${employeeId}) registered and routed to Medical Team.`,
      'success'
    );

    // Sync to Microsoft Fabric, show notification feedback, and refresh live list
    const saveRes = await persistStageMutation(apiRegisterWorker(newWorker), 'Registration', newWorker.id);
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

    const updated = workers.map(w => {
      if (w.id !== workerId) return w;
      const shouldAdvance = acceptToMedical || (currentRole !== ROLES.CONTRACTOR && w.stage === STAGES.HR);
      const nextStage = shouldAdvance ? STAGES.MEDICAL : w.stage;
      const nextStatus = shouldAdvance ? 'IN_PROGRESS' : w.status;
      return {
        ...w,
        assignedWorkerId: (inputEmployeeId || '').trim().toUpperCase() || w.assignedWorkerId,
        stage: nextStage,
        status: nextStatus,
        updatedAt: now,
        stageTimestamps: {
          ...(w.stageTimestamps || {}),
          ...(shouldAdvance ? { hrReviewedAt: now, hrAt: now } : {})
        },
        hr: {
          ...w.hr,
          ...cleanHrData,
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
    logAuditEvent(auditEntry);
    apiLogAudit(auditEntry);

    showToast(
      isAccepting
        ? `Candidate ${cleanHrData.fullName || updatedTarget?.hr?.fullName} accepted & routed to Medical Team.`
        : `Worker ${cleanHrData.fullName || 'profile'} updated successfully.`,
      'success'
    );

    if (updatedTarget) {
      return await persistStageMutation(
        apiRegisterWorker({ ...updatedTarget, _isUpdate: true, _acceptReview: Boolean(isAccepting) }),
        'HR update',
        workerId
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
    logAuditEvent(auditEntry);
    apiLogAudit(auditEntry);

    if (medicalData.fitnessStatus === 'FIT_WITH_PRECAUTIONS') {
      showToast('Medical fitness certified FIT WITH PRECAUTIONS. Routed to EHS Safety Team.', 'info');
    } else if (medicalData.fitnessStatus === 'FIT_WITH_FOLLOW_UP') {
      showToast(`Medical certified FIT WITH FOLLOW UP (${medicalData.followUpDays}d — due ${medicalData.followUpDate}). Routed to Safety.`, 'info');
    } else if (isFit) {
      showToast('Medical fitness certified FIT. Profile routed to EHS Safety Team.', 'success');
    } else if (isHold) {
      showToast('Worker placed on MEDICAL HOLD at Step 2 for follow-up clearance.', 'warning');
    } else {
      showToast('Worker marked UNFIT. Profile halted and flagged with medical remark.', 'danger');
    }

    if (updatedTarget) {
      return await persistStageMutation(apiUpdateMedical(workerId, updatedTarget.medical, updatedTarget), 'Medical');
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
        stage: w.stage > STAGES.SAFETY && w.stage <= STAGES.COMPLETED ? w.stage : STAGES.CWMS,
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
      details: `EHS briefing completed (${safetyData.topicsCovered.length} topics) & PPE issued (${safetyData.ppeIssued.length} items). Routed to CWMS Data Stage.`
    };
    logAuditEvent(auditEntry);
    apiLogAudit(auditEntry);

    showToast('Safety briefing & PPE issuance logged. Worker routed to CWMS Data Stage.', 'success');

    if (updatedTarget) {
      return await persistStageMutation(apiUpdateSafety(workerId, updatedTarget.safety, updatedTarget), 'Safety');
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
    logAuditEvent(auditEntry);
    apiLogAudit(auditEntry);

    showToast('CWMS Data saved. Worker routed to IT Biometrics.', 'success');

    if (updatedTarget) {
      return await persistStageMutation(apiUpdateCwmsData(workerId, updatedTarget.cwms, updatedTarget), 'CWMS Data');
    }
    return { ok: true };
  };

  // Step 5: IT Biometrics & Undertaking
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
    logAuditEvent(auditEntry);
    apiLogAudit(auditEntry);

    showToast(`IT Enrollment complete. Worker ID ${updatedTarget.assignedWorkerId} assigned. Routed to Camp Team.`, 'success');

    if (updatedTarget) {
      return await persistStageMutation(apiUpdateIT(workerId, updatedTarget.it, updatedTarget), 'IT');
    }
    return { ok: true };
  };

  // Step 4 (IT Only): Push Employee Master to CWMS AtTrackPlusAPI
  const pushWorkerToCwms = async (workerId) => {
    if (currentRole !== ROLES.IT) {
      showToast('Access Restricted: Only IT login is authorized to push Employee Master to CWMS.', 'danger');
      return { ok: false, error: 'Unauthorized: IT login required.' };
    }

    try {
      const res = await apiPushWorkerToCwms(workerId);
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
        details: `CWMS API Push Success: ${res?.message || 'Employee Record Saved.'}`
      });
      showToast(`CWMS Push Success: ${res?.message || 'Employee Record Saved.'}`, 'success');
      void syncFabricData(true, true).catch(() => { });
      return {
        ok: true,
        apiStatus: res?.apiStatus || 200,
        message: res?.message || 'Employee Record Saved.',
        cwmsResult: res?.cwmsResult || null,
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
      showToast(err?.message || 'CWMS push failed.', 'danger');
      return {
        ok: false,
        apiStatus: err?.apiStatus || 500,
        error: err?.message || 'CWMS push failed.',
        cwmsResult: err?.cwmsResult || null,
        data: err?.workerData || null
      };
    }
  };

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
    logAuditEvent(auditEntry);
    apiLogAudit(auditEntry);

    showToast('Housing allocated! Worker onboarding complete and Gate Pass is ACTIVE.', 'success');

    if (updatedTarget) {
      return await persistStageMutation(apiUpdateCamp(workerId, updatedTarget.camp, updatedTarget), 'Camp');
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
    apiLogAudit(auditEntry);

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
  const updateWorkerPhoto = useCallback((workerId, photoUrl) => {
    setWorkers(prevWorkers => {
      const updated = prevWorkers.map(w => {
        if (w.id === workerId) {
          return {
            ...w,
            updatedAt: new Date().toISOString(),
            hr: {
              ...w.hr,
              photo: photoUrl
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

    // Persist live to Microsoft Fabric SQL Database
    apiUpdateWorkerPhoto(workerId, photoUrl).catch(console.warn);

    showToast('Worker photograph saved to Microsoft Fabric SQL database.', 'success');
  }, []);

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
    updateWorkerCamp,
    adminOverrideWorker,
    updateWorkerPhoto,
    resetAllData
  }), [
    workers,
    contractors,
    locations,
    dropdownMasters,
    activeWorker,
    searchQuery,
    selectedStageFilter,
    toasts,
    toastMessage,
    fabricStatus,
    refreshFabricStatus,
    runFabricDiagnostics,
    isSyncing,
    syncFabricData,
    saveContractor,
    deleteContractor,
    saveLocation,
    deleteLocation,
    saveDropdownMasters,
    clearLocalCache,
    updateWorkerPhoto,
    currentRole
  ]);

  return (
    <WorkerContext.Provider value={value}>
      {children}
    </WorkerContext.Provider>
  );
};

export const useWorkers = () => useContext(WorkerContext);
