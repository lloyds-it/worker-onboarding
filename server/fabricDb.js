// ============================================================================
// MICROSOFT FABRIC SQL CONNECTOR & DATA ACCESS LAYER
// Server: 2xv4ddeoefeuhhgixzuzuy3udm-27j34hcgadaudjerknvakpsfle.database.fabric.microsoft.com
// Database: Worker_onboarding-44af8b36-2300-4f9e-a591-53248d3d454e
// ============================================================================

import sql from 'mssql';
import dotenv from 'dotenv';
import { DeviceCodeCredential, ClientSecretCredential } from '@azure/identity';
import path from 'path';
import fs from 'fs';
import https from 'https';
import querystring from 'querystring';
import dns from 'dns';
import crypto from 'crypto';

// Force IPv4 DNS resolution first on Linux to avoid AAAA IPv6 timeouts / network_error
try {
  dns.setDefaultResultOrder('ipv4first');
} catch (e) { }

dotenv.config();

const FABRIC_SERVER = process.env.FABRIC_SERVER || '2xv4ddeoefeuhhgixzuzuy3udm-s2pfycav32ku5anvzm7d4vfmqi.database.fabric.microsoft.com';
const FABRIC_DATABASE = process.env.FABRIC_DATABASE || 'Worker_onboarding-ef0fbf2a-a528-4ed3-ae76-4fcc1f9e531a';
const FABRIC_PORT = parseInt(process.env.FABRIC_PORT || '1433', 10);

let pool = null;
let liveAccessToken = null;
let tokenExpiresAt = 0;
let lastFabricFailureAt = 0;
let activeFabricCooldownMs = 60000;
let lastLoggedFailureMsg = '';
let connectInFlightPromise = null;
let reconciliationDone = false;
let schemaEnsured = false;
const FABRIC_RETRY_COOLDOWN_MS = 60000;
const FABRIC_DISABLED_COOLDOWN_MS = 300000;

const WORKERS_STORE_PATH = path.join(process.cwd(), 'server', 'data', 'workers_store.json');
const AUDIT_STORE_PATH = path.join(process.cwd(), 'server', 'data', 'audit_store.json');
const CWMS_PUSH_LOGS_STORE_PATH = path.join(process.cwd(), 'server', 'data', 'cwms_push_logs.json');
const CONTRACTORS_STORE_PATH = path.join(process.cwd(), 'server', 'data', 'contractors_store.json');
const LOCATIONS_STORE_PATH = path.join(process.cwd(), 'server', 'data', 'locations_store.json');
const DROPDOWN_MASTERS_STORE_PATH = path.join(process.cwd(), 'server', 'data', 'dropdown_masters.json');

const DEFAULT_LOCATIONS = [
  { id: 'LOC-15', locationCode: '15', locationName: 'Hedri Project Site (LMEL)', status: 'ACTIVE', createdAt: '2026-11-28T05:00:00.000Z' },
  { id: 'LOC-11', locationCode: '11', locationName: 'Konsari Integrated Steel Plant', status: 'ACTIVE', createdAt: '2026-11-28T05:00:00.000Z' },
  { id: 'LOC-12', locationCode: '12', locationName: 'Ghugus DRI & Power Plant', status: 'ACTIVE', createdAt: '2026-11-28T05:00:00.000Z' }
];

const loadJsonStore = (filePath, fallbackValue) => {
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      const expectsArray = Array.isArray(fallbackValue);
      if (expectsArray ? Array.isArray(parsed) : (parsed && typeof parsed === 'object' && !Array.isArray(parsed))) {
        return parsed;
      }
    }
  } catch (e) {
    console.warn(`[Local Store] Notice reading ${path.basename(filePath)}:`, e.message);
  }
  return fallbackValue;
};

const asyncWriteState = new Map();
let workersWriteDebounceTimer = null;

const getTmpWritePath = (filePath) => `${filePath}.${process.pid}.tmp`;

const LARGE_JSON_CHUNK_SIZE = 25;

const writeLargeJsonArrayChunked = async (tmpPath, items) => {
  const fh = await fs.promises.open(tmpPath, 'w', 0o660);
  try {
    await fh.write('[');
    for (let i = 0; i < items.length; i += LARGE_JSON_CHUNK_SIZE) {
      const end = Math.min(i + LARGE_JSON_CHUNK_SIZE, items.length);
      let chunkStr = '';
      for (let j = i; j < end; j += 1) {
        chunkStr += (j === 0 ? '' : ',') + JSON.stringify(items[j]);
      }
      await fh.write(chunkStr);
      if (end < items.length) {
        // Yield between small serialization chunks so large media blobs never block the event loop
        await new Promise((resolve) => setImmediate(resolve));
      }
    }
    await fh.write(']');
  } finally {
    await fh.close();
  }
};

const drainLargeJsonStore = async (filePath, state) => {
  if (state.writing) return;
  state.writing = true;
  try {
    while (state.pending) {
      state.pending = false;
      const snapshot = Array.isArray(state.latestData) ? [...state.latestData] : state.latestData;
      const dir = path.dirname(filePath);
      if (!fs.existsSync(dir)) {
        await fs.promises.mkdir(dir, { recursive: true });
      }
      const tmpPath = getTmpWritePath(filePath);
      if (Array.isArray(snapshot)) {
        await writeLargeJsonArrayChunked(tmpPath, snapshot);
      } else {
        await fs.promises.writeFile(tmpPath, JSON.stringify(snapshot), { encoding: 'utf8', mode: 0o660 });
      }
      await fs.promises.rename(tmpPath, filePath);
    }
  } catch (e) {
    state.lastError = e;
    console.warn(`[Local Store] Notice writing ${path.basename(filePath)}:`, e.message);
  } finally {
    state.writing = false;
  }
};

const saveLargeJsonStoreAsync = (filePath, data) => {
  let state = asyncWriteState.get(filePath);
  if (!state) {
    state = { writing: false, pending: false, latestData: null };
    asyncWriteState.set(filePath, state);
  }
  state.latestData = data;
  state.pending = true;
  if (state.writing) return;

  // Coalesce rapid mutations into a single disk serialization while keeping memory cache immediate
  if (workersWriteDebounceTimer) {
    clearTimeout(workersWriteDebounceTimer);
  }
  workersWriteDebounceTimer = setTimeout(() => {
    workersWriteDebounceTimer = null;
    void drainLargeJsonStore(filePath, state);
  }, 2000);
  workersWriteDebounceTimer.unref?.();
};

const assertWorkersStoreWritable = () => {
  const dir = path.dirname(WORKERS_STORE_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.accessSync(dir, fs.constants.W_OK | fs.constants.X_OK);
  if (fs.existsSync(WORKERS_STORE_PATH)) {
    fs.accessSync(WORKERS_STORE_PATH, fs.constants.W_OK);
  }
  const tmpPath = getTmpWritePath(WORKERS_STORE_PATH);
  if (fs.existsSync(tmpPath)) {
    fs.accessSync(tmpPath, fs.constants.W_OK);
  }
};

const saveJsonStore = (filePath, data) => {
  try {
    if (filePath === WORKERS_STORE_PATH) {
      saveLargeJsonStoreAsync(filePath, data);
      return;
    }
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const tmpPath = getTmpWritePath(filePath);
    fs.writeFileSync(tmpPath, JSON.stringify(data), { encoding: 'utf8', mode: 0o660 });
    fs.renameSync(tmpPath, filePath);
  } catch (e) {
    console.warn(`[Local Store] Notice writing ${path.basename(filePath)}:`, e.message);
  }
};

export const flushJsonStoresSync = () => {
  if (workersWriteDebounceTimer) {
    clearTimeout(workersWriteDebounceTimer);
    workersWriteDebounceTimer = null;
  }
  for (const [filePath, state] of asyncWriteState.entries()) {
    if (!state?.latestData) continue;
    try {
      const dir = path.dirname(filePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const syncTmpPath = `${filePath}.flush.${process.pid}.tmp`;
      fs.writeFileSync(syncTmpPath, JSON.stringify(state.latestData), { encoding: 'utf8', mode: 0o660 });
      fs.renameSync(syncTmpPath, filePath);
      state.pending = false;
    } catch (e) {
      console.warn(`[Local Store] Flush error for ${path.basename(filePath)}:`, e.message);
    }
  }
};

export const closeFabricPool = async () => {
  if (pool) {
    try {
      await pool.close();
    } catch (e) {
      console.warn('[Microsoft Fabric] Notice closing pool:', e.message);
    } finally {
      pool = null;
    }
  }
};
let activeAuthSession = {
  status: 'IDLE', // IDLE | PENDING | AUTHENTICATED | FAILED
  userCode: null,
  verificationUri: null,
  message: null,
  error: null
};

let connectionStatus = {
  isConnected: false,
  server: FABRIC_SERVER,
  database: FABRIC_DATABASE,
  lastChecked: null,
  error: null,
  mode: 'FALLBACK_MODE'
};

// Clean initial fallback dataset (zero pre-seeded records)
let fallbackWorkersCache = [];

let fallbackAuditLogs = loadJsonStore(AUDIT_STORE_PATH, []);
let fallbackCwmsPushLogs = loadJsonStore(CWMS_PUSH_LOGS_STORE_PATH, []);

// Hydrate local worker, contractor, and location stores from disk if available
fallbackWorkersCache = loadJsonStore(WORKERS_STORE_PATH, fallbackWorkersCache);
let fallbackContractorsCache = loadJsonStore(CONTRACTORS_STORE_PATH, []);
let fallbackLocationsCache = loadJsonStore(LOCATIONS_STORE_PATH, DEFAULT_LOCATIONS);
let fallbackDropdownMastersCache = (() => {
  try {
    if (fs.existsSync(DROPDOWN_MASTERS_STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(DROPDOWN_MASTERS_STORE_PATH, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    }
  } catch (e) { }
  return null;
})();

// In-memory read cache + single-flight lock so concurrent 15s/30s polls never flood Fabric SQL with 50MB photo reads
let workersMemoryCache = null;
let workersWatermarkCache = null;
let workersCacheVerifiedAt = 0;
let workersCacheDirty = true;
let workersLastMutationAt = 0;
let workersReadInFlightPromise = null;
const workerSqlWriteLocks = new Map();

const withWorkerSqlWriteLock = (workerId, fn) => {
  const key = String(workerId || '').trim() || '__default__';
  const prev = workerSqlWriteLocks.get(key) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  const cleanup = next.finally(() => {
    if (workerSqlWriteLocks.get(key) === cleanup) {
      workerSqlWriteLocks.delete(key);
    }
  });
  workerSqlWriteLocks.set(key, cleanup);
  return next;
};

export const invalidateWorkersReadCache = (updatedWorkersList = null) => {
  workersCacheDirty = true;
  workersCacheVerifiedAt = 0;
  workersWatermarkCache = null;
  workersLastMutationAt = Date.now();
  if (Array.isArray(updatedWorkersList)) {
    workersMemoryCache = updatedWorkersList;
  }
};

const buildWorkersWatermarkQuery = `
  SELECT
    COUNT(*) AS cnt,
    COALESCE(MAX(updatedAt), '') AS maxUpdatedAt,
    COALESCE(SUM(CAST(stage AS BIGINT)), 0) AS sumStage
  FROM dbo.WorkersMaster
`;

const fetchFabricWorkersWatermark = async (targetPool) => {
  const res = await targetPool.request().query(buildWorkersWatermarkQuery);
  const row = res?.recordset?.[0] || {};
  return `${row.cnt || 0}:${row.maxUpdatedAt || ''}:${row.sumStage || 0}`;
};

const fetchWorkerPhotosBatch = async (targetPool, workerIds = []) => {
  const photos = new Map();
  const cleanIds = Array.from(new Set((workerIds || []).map(id => String(id || '').trim()).filter(Boolean)));
  if (!targetPool || !targetPool.connected || cleanIds.length === 0) return photos;

  for (let i = 0; i < cleanIds.length; i += 50) {
    const chunk = cleanIds.slice(i, i + 50);
    const req = targetPool.request();
    const params = chunk.map((id, idx) => {
      const p = `id${idx}`;
      req.input(p, sql.VarChar(50), clipStr(id, 50));
      return `@${p}`;
    });
    const r = await req.query(`SELECT workerId, photo FROM dbo.WorkerHRData WHERE workerId IN (${params.join(', ')})`);
    for (const row of r?.recordset || []) {
      if (row?.workerId) photos.set(row.workerId, row.photo || '');
    }
  }
  return photos;
};

const attachFabricSavedFlag = (record, fabricSaved) => {
  if (record && typeof record === 'object') {
    try {
      Object.defineProperty(record, '_fabricSaved', {
        value: Boolean(fabricSaved),
        enumerable: false,
        configurable: true
      });
    } catch (e) { }
  }
  return record;
};

const mergeTransferHistories = (primary = [], secondary = []) => {
  const map = new Map();
  [...(Array.isArray(secondary) ? secondary : []), ...(Array.isArray(primary) ? primary : [])].forEach((entry) => {
    if (!entry || typeof entry !== 'object') return;
    const key = String(entry.transferId || `${entry.transferredAt || ''}_${entry.newEmployeeId || ''}`).trim();
    if (!key) return;
    const prev = map.get(key);
    map.set(key, prev ? { ...prev, ...entry } : entry);
  });
  return Array.from(map.values()).sort(
    (a, b) => new Date(b.transferredAt || 0).getTime() - new Date(a.transferredAt || 0).getTime()
  );
};

export const mergeFallbackWorkerRecord = (existingRecord, updatedWorker, isPendingSync = false) => {
  const cleanRecord = { ...updatedWorker };
  delete cleanRecord._fabricPendingSync;
  delete cleanRecord._pendingLocalSync;
  delete cleanRecord._outboxQueueId;
  delete cleanRecord._outboxError;
  delete cleanRecord._emailNotification;
  delete cleanRecord._cwmsPushResult;

  let merged;
  if (existingRecord && typeof existingRecord === 'object') {
    const existingPhoto = existingRecord?.hr?.photo || existingRecord?.photo || '';
    const incomingPhoto = cleanRecord?.hr?.photo || cleanRecord?.photo || '';
    const clearAadhaar = Boolean(cleanRecord?.hr?.clearAadhaarDoc);
    const existingAadhaar = existingRecord?.hr?.aadhaarCardUrl || '';
    const incomingAadhaar = clearAadhaar ? '' : (cleanRecord?.hr?.aadhaarCardUrl || '');
    const finalAadhaar = clearAadhaar ? '' : (incomingAadhaar || existingAadhaar);
    const finalAadhaarName = clearAadhaar ? '' : (cleanRecord?.hr?.aadhaarCardName || existingRecord?.hr?.aadhaarCardName || '');
    const hasAadhaarDoc = clearAadhaar
      ? false
      : Boolean(finalAadhaar || cleanRecord?.hr?.hasAadhaarDoc || cleanRecord?.hasAadhaarDoc || existingRecord?.hr?.hasAadhaarDoc || existingRecord?.hasAadhaarDoc);
    const mergedHr = cleanRecord.hr
      ? {
          ...existingRecord.hr,
          ...cleanRecord.hr,
          photo: incomingPhoto || existingPhoto,
          aadhaarCardUrl: finalAadhaar,
          aadhaarCardName: finalAadhaarName,
          hasAadhaarDoc
        }
      : existingRecord.hr;
    if (mergedHr && 'clearAadhaarDoc' in mergedHr) {
      delete mergedHr.clearAadhaarDoc;
    }
    const mergedTransfers = mergeTransferHistories(cleanRecord.transferHistory, existingRecord.transferHistory);
    merged = {
      ...existingRecord,
      ...cleanRecord,
      hasAadhaarDoc,
      hr: mergedHr,
      ...(mergedTransfers.length > 0 ? { transferHistory: mergedTransfers, lastTransfer: mergedTransfers[0] } : {})
    };
  } else {
    const hasAadhaarDoc = Boolean(cleanRecord?.hr?.aadhaarCardUrl || cleanRecord?.hr?.hasAadhaarDoc || cleanRecord?.hasAadhaarDoc);
    merged = {
      ...cleanRecord,
      hasAadhaarDoc,
      ...(cleanRecord.hr ? { hr: { ...cleanRecord.hr, hasAadhaarDoc } } : {})
    };
  }

  if (isPendingSync) {
    merged._fabricPendingSync = true;
  } else {
    // Delete after spread so an old _fabricPendingSync flag on existingRecord cannot survive once Fabric write succeeds
    delete merged._fabricPendingSync;
  }
  return merged;
};

export const upsertFallbackWorker = (workerId, updatedWorker, isPendingSync = false) => {
  if (isPendingSync) {
    // When Fabric write failed, fail loudly if disk fallback store is also unwritable so client queues into IndexedDB outbox instead of losing data in RAM
    assertWorkersStoreWritable();
  }
  const exists = fallbackWorkersCache.some(w => w.id === workerId);
  if (exists) {
    fallbackWorkersCache = fallbackWorkersCache.map(w => (
      w.id === workerId ? mergeFallbackWorkerRecord(w, updatedWorker, isPendingSync) : w
    ));
  } else {
    fallbackWorkersCache = [mergeFallbackWorkerRecord(null, updatedWorker, isPendingSync), ...fallbackWorkersCache];
  }
  saveJsonStore(WORKERS_STORE_PATH, fallbackWorkersCache);
  invalidateWorkersReadCache(fallbackWorkersCache);
};

const clipStr = (val, maxLen) => {
  if (val === null || val === undefined) return '';
  const str = String(val);
  return maxLen && str.length > maxLen ? str.slice(0, maxLen) : str;
};

const SCHEMA_STATEMENTS = [
  `IF OBJECT_ID('dbo.WorkersMaster', 'U') IS NULL CREATE TABLE dbo.WorkersMaster (id VARCHAR(50) NOT NULL PRIMARY KEY, assignedWorkerId VARCHAR(50) NULL, stage INT NOT NULL, status VARCHAR(50) NOT NULL, fullName VARCHAR(200) NOT NULL, contractorName VARCHAR(200) NULL, trade VARCHAR(100) NULL, mobileNumber VARCHAR(20) NULL, createdAt VARCHAR(50) NULL, updatedAt VARCHAR(50) NULL, completedAt VARCHAR(50) NULL);`,
  `IF OBJECT_ID('dbo.WorkerHRData', 'U') IS NULL CREATE TABLE dbo.WorkerHRData (workerId VARCHAR(50) NOT NULL PRIMARY KEY, fullName VARCHAR(200) NOT NULL, fatherHusbandName VARCHAR(200) NULL, dob VARCHAR(50) NULL, age INT NULL, gender VARCHAR(10) NULL, mobileNumber VARCHAR(20) NULL, idProofType VARCHAR(100) NULL, idProofRef VARCHAR(100) NULL, contractorName VARCHAR(200) NULL, contractorCode VARCHAR(50) NULL, locationCode VARCHAR(20) NULL, locationName VARCHAR(200) NULL, contractorLicense VARCHAR(100) NULL, trade VARCHAR(100) NULL, address VARCHAR(500) NULL, workingLocation VARCHAR(250) NULL, activity VARCHAR(200) NULL, emergencyPerson VARCHAR(200) NULL, emergencyRelationship VARCHAR(100) NULL, emergencyMobile VARCHAR(20) NULL, photo VARCHAR(MAX) NULL, aadhaarCardUrl VARCHAR(MAX) NULL, aadhaarCardName VARCHAR(200) NULL, tokenNumber VARCHAR(50) NULL, formLanguage VARCHAR(30) NULL, declarationAccepted BIT NULL, submittedByRole VARCHAR(30) NULL, submittedBy VARCHAR(200) NULL, submittedByEmail VARCHAR(200) NULL, submittedAt VARCHAR(50) NULL, hrReviewedBy VARCHAR(200) NULL, hrReviewedAt VARCHAR(50) NULL, cwmsSite VARCHAR(20) NULL, deptCode VARCHAR(30) NULL, designationCode VARCHAR(30) NULL, areaCode VARCHAR(30) NULL, categoryCode VARCHAR(30) NULL, divisionCode VARCHAR(30) NULL, esicNo VARCHAR(50) NULL, uanNo VARCHAR(50) NULL, functionCode VARCHAR(50) NULL, leaveGroup VARCHAR(50) NULL, emailId VARCHAR(200) NULL, cwmsEnteredBy VARCHAR(200) NULL, cwmsEnteredAt VARCHAR(50) NULL, registeredAt VARCHAR(50) NULL);`,
  `IF OBJECT_ID('dbo.WorkerMedicalVitals', 'U') IS NULL CREATE TABLE dbo.WorkerMedicalVitals (workerId VARCHAR(50) NOT NULL PRIMARY KEY, bloodGroup VARCHAR(20) NULL, heightCm INT NULL, weightKg INT NULL, bmi VARCHAR(20) NULL, bmiCategory VARCHAR(50) NULL, bpSystolic INT NULL, bpDiastolic INT NULL, spo2 INT NULL, pulseRate INT NULL, respirationRate INT NULL, rbs INT NULL, alcoholTest VARCHAR(20) NULL, visionTest VARCHAR(50) NULL, hearingTest VARCHAR(50) NULL, vertigoTest VARCHAR(50) NULL, existingIllness VARCHAR(500) NULL, fitnessStatus VARCHAR(50) NULL, examinerName VARCHAR(200) NULL, remarks VARCHAR(1000) NULL, followUpDays INT NULL, followUpDate VARCHAR(50) NULL, followUpNotified BIT NULL, medicalHistoryJson VARCHAR(MAX) NULL, examinedAt VARCHAR(50) NULL);`,
  `IF OBJECT_ID('dbo.WorkerSafetyInduction', 'U') IS NULL CREATE TABLE dbo.WorkerSafetyInduction (workerId VARCHAR(50) NOT NULL PRIMARY KEY, briefingDone BIT NULL, topicsCovered VARCHAR(2000) NULL, ppeIssued VARCHAR(2000) NULL, ppeNotes VARCHAR(500) NULL, safetyOfficerName VARCHAR(200) NULL, safetyDate VARCHAR(50) NULL, inductedAt VARCHAR(50) NULL);`,
  `IF OBJECT_ID('dbo.WorkerITBiometrics', 'U') IS NULL CREATE TABLE dbo.WorkerITBiometrics (workerId VARCHAR(50) NOT NULL PRIMARY KEY, assignedWorkerId VARCHAR(50) NULL, faceBiometricRegistered BIT NULL, cwmsRegistered BIT NULL, campusMasterUploaded BIT NULL, undertakingAccepted BIT NULL, itAdminSignature VARCHAR(200) NULL, itDate VARCHAR(50) NULL, cwmsSyncStatus VARCHAR(30) NULL, cwmsSyncedAt VARCHAR(50) NULL, cwmsLastMessage VARCHAR(500) NULL, cwmsLastResponseJson VARCHAR(MAX) NULL, enrolledAt VARCHAR(50) NULL);`,
  `IF OBJECT_ID('dbo.WorkerCampAllocation', 'U') IS NULL CREATE TABLE dbo.WorkerCampAllocation (workerId VARCHAR(50) NOT NULL PRIMARY KEY, campName VARCHAR(100) NULL, blockNo VARCHAR(50) NULL, roomNo VARCHAR(50) NULL, bedNo VARCHAR(50) NULL, gatePassActive BIT NULL, allocatedBy VARCHAR(200) NULL, allocationDate VARCHAR(50) NULL, contractorSupervisor VARCHAR(200) NULL, supervisorMobile VARCHAR(30) NULL, allocatedAt VARCHAR(50) NULL);`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkersMaster' AND COLUMN_NAME = 'completedAt') BEGIN ALTER TABLE dbo.WorkersMaster ADD completedAt VARCHAR(50) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'photo') BEGIN ALTER TABLE dbo.WorkerHRData ADD photo VARCHAR(MAX) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'contractorCode') BEGIN ALTER TABLE dbo.WorkerHRData ADD contractorCode VARCHAR(50) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'locationCode') BEGIN ALTER TABLE dbo.WorkerHRData ADD locationCode VARCHAR(20) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'locationName') BEGIN ALTER TABLE dbo.WorkerHRData ADD locationName VARCHAR(200) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'address') BEGIN ALTER TABLE dbo.WorkerHRData ADD address VARCHAR(500) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'workingLocation') BEGIN ALTER TABLE dbo.WorkerHRData ADD workingLocation VARCHAR(250) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'activity') BEGIN ALTER TABLE dbo.WorkerHRData ADD activity VARCHAR(200) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'registeredAt') BEGIN ALTER TABLE dbo.WorkerHRData ADD registeredAt VARCHAR(50) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'formLanguage') BEGIN ALTER TABLE dbo.WorkerHRData ADD formLanguage VARCHAR(30) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'declarationAccepted') BEGIN ALTER TABLE dbo.WorkerHRData ADD declarationAccepted BIT NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'tokenNumber') BEGIN ALTER TABLE dbo.WorkerHRData ADD tokenNumber VARCHAR(50) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'submittedByRole') BEGIN ALTER TABLE dbo.WorkerHRData ADD submittedByRole VARCHAR(30) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'submittedBy') BEGIN ALTER TABLE dbo.WorkerHRData ADD submittedBy VARCHAR(200) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'submittedByEmail') BEGIN ALTER TABLE dbo.WorkerHRData ADD submittedByEmail VARCHAR(200) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'submittedAt') BEGIN ALTER TABLE dbo.WorkerHRData ADD submittedAt VARCHAR(50) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'hrReviewedBy') BEGIN ALTER TABLE dbo.WorkerHRData ADD hrReviewedBy VARCHAR(200) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'hrReviewedAt') BEGIN ALTER TABLE dbo.WorkerHRData ADD hrReviewedAt VARCHAR(50) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'cwmsSite') BEGIN ALTER TABLE dbo.WorkerHRData ADD cwmsSite VARCHAR(20) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'deptCode') BEGIN ALTER TABLE dbo.WorkerHRData ADD deptCode VARCHAR(30) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'designationCode') BEGIN ALTER TABLE dbo.WorkerHRData ADD designationCode VARCHAR(30) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'areaCode') BEGIN ALTER TABLE dbo.WorkerHRData ADD areaCode VARCHAR(30) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'categoryCode') BEGIN ALTER TABLE dbo.WorkerHRData ADD categoryCode VARCHAR(30) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'divisionCode') BEGIN ALTER TABLE dbo.WorkerHRData ADD divisionCode VARCHAR(30) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'esicNo') BEGIN ALTER TABLE dbo.WorkerHRData ADD esicNo VARCHAR(50) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'uanNo') BEGIN ALTER TABLE dbo.WorkerHRData ADD uanNo VARCHAR(50) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'functionCode') BEGIN ALTER TABLE dbo.WorkerHRData ADD functionCode VARCHAR(50) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'leaveGroup') BEGIN ALTER TABLE dbo.WorkerHRData ADD leaveGroup VARCHAR(50) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'emailId') BEGIN ALTER TABLE dbo.WorkerHRData ADD emailId VARCHAR(200) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'cwmsEnteredBy') BEGIN ALTER TABLE dbo.WorkerHRData ADD cwmsEnteredBy VARCHAR(200) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'cwmsEnteredAt') BEGIN ALTER TABLE dbo.WorkerHRData ADD cwmsEnteredAt VARCHAR(50) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerITBiometrics' AND COLUMN_NAME = 'cwmsSyncStatus') BEGIN ALTER TABLE dbo.WorkerITBiometrics ADD cwmsSyncStatus VARCHAR(30) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerITBiometrics' AND COLUMN_NAME = 'cwmsSyncedAt') BEGIN ALTER TABLE dbo.WorkerITBiometrics ADD cwmsSyncedAt VARCHAR(50) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerITBiometrics' AND COLUMN_NAME = 'cwmsLastMessage') BEGIN ALTER TABLE dbo.WorkerITBiometrics ADD cwmsLastMessage VARCHAR(500) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerITBiometrics' AND COLUMN_NAME = 'cwmsLastResponseJson') BEGIN ALTER TABLE dbo.WorkerITBiometrics ADD cwmsLastResponseJson VARCHAR(MAX) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerCampAllocation' AND COLUMN_NAME = 'contractorSupervisor') BEGIN ALTER TABLE dbo.WorkerCampAllocation ADD contractorSupervisor VARCHAR(200) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerCampAllocation' AND COLUMN_NAME = 'supervisorMobile') BEGIN ALTER TABLE dbo.WorkerCampAllocation ADD supervisorMobile VARCHAR(30) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerCampAllocation' AND COLUMN_NAME = 'allocatedAt') BEGIN ALTER TABLE dbo.WorkerCampAllocation ADD allocatedAt VARCHAR(50) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerMedicalVitals' AND COLUMN_NAME = 'followUpDays') BEGIN ALTER TABLE dbo.WorkerMedicalVitals ADD followUpDays INT NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerMedicalVitals' AND COLUMN_NAME = 'followUpDate') BEGIN ALTER TABLE dbo.WorkerMedicalVitals ADD followUpDate VARCHAR(50) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerMedicalVitals' AND COLUMN_NAME = 'followUpNotified') BEGIN ALTER TABLE dbo.WorkerMedicalVitals ADD followUpNotified BIT NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerMedicalVitals' AND COLUMN_NAME = 'medicalHistoryJson') BEGIN ALTER TABLE dbo.WorkerMedicalVitals ADD medicalHistoryJson VARCHAR(MAX) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerMedicalVitals' AND COLUMN_NAME = 'examinedAt') BEGIN ALTER TABLE dbo.WorkerMedicalVitals ADD examinedAt VARCHAR(50) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerSafetyInduction' AND COLUMN_NAME = 'ppeNotes') BEGIN ALTER TABLE dbo.WorkerSafetyInduction ADD ppeNotes VARCHAR(500) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerSafetyInduction' AND COLUMN_NAME = 'inductedAt') BEGIN ALTER TABLE dbo.WorkerSafetyInduction ADD inductedAt VARCHAR(50) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerITBiometrics' AND COLUMN_NAME = 'enrolledAt') BEGIN ALTER TABLE dbo.WorkerITBiometrics ADD enrolledAt VARCHAR(50) NULL; END;`,
  `IF EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerMedicalVitals' AND COLUMN_NAME = 'bloodGroup' AND CHARACTER_MAXIMUM_LENGTH IS NOT NULL AND CHARACTER_MAXIMUM_LENGTH < 20) BEGIN ALTER TABLE dbo.WorkerMedicalVitals ALTER COLUMN bloodGroup VARCHAR(20) NULL; END;`,
  `IF OBJECT_ID('dbo.ContractorsMaster', 'U') IS NULL CREATE TABLE dbo.ContractorsMaster (id VARCHAR(50) NOT NULL PRIMARY KEY, contractorCode VARCHAR(50) NULL, locationCode VARCHAR(20) NULL, locationName VARCHAR(200) NULL, companyName VARCHAR(200) NOT NULL, licenseNo VARCHAR(100) NULL, department VARCHAR(100) NULL, contactPerson VARCHAR(200) NULL, contactMobile VARCHAR(30) NULL, email VARCHAR(200) NULL, address VARCHAR(500) NULL, registrationNo VARCHAR(100) NULL, labourLicenseNo VARCHAR(100) NULL, pfCode VARCHAR(100) NULL, esicCode VARCHAR(100) NULL, gstNo VARCHAR(50) NULL, panNo VARCHAR(50) NULL, validFrom VARCHAR(50) NULL, validUpto VARCHAR(50) NULL, status VARCHAR(30) NOT NULL, createdAt VARCHAR(50) NULL);`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'ContractorsMaster' AND COLUMN_NAME = 'contractorCode') BEGIN ALTER TABLE dbo.ContractorsMaster ADD contractorCode VARCHAR(50) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'ContractorsMaster' AND COLUMN_NAME = 'locationCode') BEGIN ALTER TABLE dbo.ContractorsMaster ADD locationCode VARCHAR(20) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'ContractorsMaster' AND COLUMN_NAME = 'locationName') BEGIN ALTER TABLE dbo.ContractorsMaster ADD locationName VARCHAR(200) NULL; END;`,
  `IF OBJECT_ID('dbo.LocationsMaster', 'U') IS NULL CREATE TABLE dbo.LocationsMaster (id VARCHAR(50) NOT NULL PRIMARY KEY, locationCode VARCHAR(20) NOT NULL, locationName VARCHAR(200) NOT NULL, status VARCHAR(30) NOT NULL, createdAt VARCHAR(50) NULL);`,
  `IF OBJECT_ID('dbo.DropdownMastersConfig', 'U') IS NULL CREATE TABLE dbo.DropdownMastersConfig (masterKey VARCHAR(80) NOT NULL PRIMARY KEY, configJson VARCHAR(MAX) NOT NULL, updatedAt VARCHAR(50) NULL);`,
  `IF OBJECT_ID('dbo.CampFacilities', 'U') IS NULL CREATE TABLE dbo.CampFacilities (campName VARCHAR(120) NOT NULL PRIMARY KEY, blockCount INT NOT NULL, roomCount INT NOT NULL, totalCapacity INT NOT NULL, updatedAt VARCHAR(50) NULL);`,
  `IF OBJECT_ID('dbo.CampRoomsMaster', 'U') IS NULL CREATE TABLE dbo.CampRoomsMaster (id VARCHAR(160) NOT NULL PRIMARY KEY, campName VARCHAR(120) NOT NULL, blockNo VARCHAR(50) NOT NULL, roomNo VARCHAR(50) NOT NULL, bedQty VARCHAR(50) NULL, capacity INT NOT NULL, updatedAt VARCHAR(50) NULL);`,
  `IF OBJECT_ID('dbo.SystemUsers', 'U') IS NULL CREATE TABLE dbo.SystemUsers (id VARCHAR(50) NOT NULL PRIMARY KEY, name VARCHAR(200) NOT NULL, email VARCHAR(200) NOT NULL, role VARCHAR(50) NOT NULL, designation VARCHAR(200) NULL, department VARCHAR(200) NULL, status VARCHAR(20) NULL, aliasesJson VARCHAR(1000) NULL, passwordHash VARCHAR(255) NULL, locationCode VARCHAR(20) NULL, permissionsJson VARCHAR(1000) NULL, receiveEmails BIT NULL, signature VARCHAR(MAX) NULL, createdAt VARCHAR(50) NULL, updatedAt VARCHAR(50) NULL, passwordUpdatedAt VARCHAR(50) NULL, signatureUpdatedAt VARCHAR(50) NULL);`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'SystemUsers' AND COLUMN_NAME = 'aliasesJson') BEGIN ALTER TABLE dbo.SystemUsers ADD aliasesJson VARCHAR(1000) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'SystemUsers' AND COLUMN_NAME = 'passwordHash') BEGIN ALTER TABLE dbo.SystemUsers ADD passwordHash VARCHAR(255) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'SystemUsers' AND COLUMN_NAME = 'locationCode') BEGIN ALTER TABLE dbo.SystemUsers ADD locationCode VARCHAR(20) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'SystemUsers' AND COLUMN_NAME = 'permissionsJson') BEGIN ALTER TABLE dbo.SystemUsers ADD permissionsJson VARCHAR(1000) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'SystemUsers' AND COLUMN_NAME = 'receiveEmails') BEGIN ALTER TABLE dbo.SystemUsers ADD receiveEmails BIT NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'SystemUsers' AND COLUMN_NAME = 'signature') BEGIN ALTER TABLE dbo.SystemUsers ADD signature VARCHAR(MAX) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'SystemUsers' AND COLUMN_NAME = 'createdAt') BEGIN ALTER TABLE dbo.SystemUsers ADD createdAt VARCHAR(50) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'SystemUsers' AND COLUMN_NAME = 'updatedAt') BEGIN ALTER TABLE dbo.SystemUsers ADD updatedAt VARCHAR(50) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'SystemUsers' AND COLUMN_NAME = 'passwordUpdatedAt') BEGIN ALTER TABLE dbo.SystemUsers ADD passwordUpdatedAt VARCHAR(50) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'SystemUsers' AND COLUMN_NAME = 'signatureUpdatedAt') BEGIN ALTER TABLE dbo.SystemUsers ADD signatureUpdatedAt VARCHAR(50) NULL; END;`,
  `IF OBJECT_ID('dbo.AuditTrailLogs', 'U') IS NULL CREATE TABLE dbo.AuditTrailLogs (logId VARCHAR(50) NOT NULL PRIMARY KEY, role VARCHAR(50) NULL, action VARCHAR(100) NULL, workerId VARCHAR(50) NULL, workerName VARCHAR(200) NULL, details VARCHAR(2000) NULL, userId VARCHAR(50) NULL, userEmail VARCHAR(200) NULL, ipAddress VARCHAR(60) NULL, timestamp VARCHAR(50) NULL);`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'AuditTrailLogs' AND COLUMN_NAME = 'userId') BEGIN ALTER TABLE dbo.AuditTrailLogs ADD userId VARCHAR(50) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'AuditTrailLogs' AND COLUMN_NAME = 'userEmail') BEGIN ALTER TABLE dbo.AuditTrailLogs ADD userEmail VARCHAR(200) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'AuditTrailLogs' AND COLUMN_NAME = 'ipAddress') BEGIN ALTER TABLE dbo.AuditTrailLogs ADD ipAddress VARCHAR(60) NULL; END;`,
  `IF OBJECT_ID('dbo.AppConfigStore', 'U') IS NULL CREATE TABLE dbo.AppConfigStore (configKey VARCHAR(100) NOT NULL PRIMARY KEY, configJson VARCHAR(MAX) NOT NULL, updatedAt VARCHAR(50) NULL);`,
  `IF OBJECT_ID('dbo.EmailNotificationLogs', 'U') IS NULL CREATE TABLE dbo.EmailNotificationLogs (id VARCHAR(80) NOT NULL PRIMARY KEY, timestamp VARCHAR(50) NULL, transitionKey VARCHAR(80) NULL, workerId VARCHAR(50) NULL, assignedWorkerId VARCHAR(50) NULL, workerName VARCHAR(200) NULL, nextRolesJson VARCHAR(300) NULL, recipientsJson VARCHAR(2000) NULL, ccRecipientsJson VARCHAR(2000) NULL, subject VARCHAR(500) NULL, status VARCHAR(40) NULL, messageId VARCHAR(200) NULL, error VARCHAR(1000) NULL);`,
  `IF OBJECT_ID('dbo.CwmsPushLogs', 'U') IS NULL CREATE TABLE dbo.CwmsPushLogs (id VARCHAR(80) NOT NULL PRIMARY KEY, timestamp VARCHAR(50) NOT NULL, batchId VARCHAR(80) NULL, workerId VARCHAR(50) NOT NULL, assignedWorkerId VARCHAR(50) NULL, workerName VARCHAR(200) NULL, contractorName VARCHAR(200) NULL, contractorCode VARCHAR(50) NULL, siteCode VARCHAR(20) NULL, deptCode VARCHAR(30) NULL, divisionCode VARCHAR(30) NULL, designationCode VARCHAR(30) NULL, categoryCode VARCHAR(30) NULL, status VARCHAR(30) NOT NULL, apiStatus INT NULL, message VARCHAR(1000) NULL, rawResponseJson VARCHAR(MAX) NULL, pushedBy VARCHAR(200) NULL, pushedByEmail VARCHAR(200) NULL, pushedByRole VARCHAR(30) NULL);`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'aadhaarCardUrl') BEGIN ALTER TABLE dbo.WorkerHRData ADD aadhaarCardUrl VARCHAR(MAX) NULL; END;`,
  `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'WorkerHRData' AND COLUMN_NAME = 'aadhaarCardName') BEGIN ALTER TABLE dbo.WorkerHRData ADD aadhaarCardName VARCHAR(200) NULL; END;`,
  `IF OBJECT_ID('dbo.WorkerTransferHistory', 'U') IS NULL CREATE TABLE dbo.WorkerTransferHistory (transferId VARCHAR(80) NOT NULL PRIMARY KEY, workerId VARCHAR(50) NOT NULL, previousEmployeeId VARCHAR(50) NULL, newEmployeeId VARCHAR(50) NULL, previousContractorCode VARCHAR(50) NULL, previousContractorName VARCHAR(200) NULL, previousContractorLicense VARCHAR(100) NULL, previousLocationCode VARCHAR(20) NULL, previousLocationName VARCHAR(200) NULL, previousWorkingLocation VARCHAR(250) NULL, previousDivisionCode VARCHAR(30) NULL, previousCwmsSite VARCHAR(20) NULL, newContractorCode VARCHAR(50) NULL, newContractorName VARCHAR(200) NULL, newContractorLicense VARCHAR(100) NULL, newLocationCode VARCHAR(20) NULL, newLocationName VARCHAR(200) NULL, newWorkingLocation VARCHAR(250) NULL, newDivisionCode VARCHAR(30) NULL, newCwmsSite VARCHAR(20) NULL, carriedForwardStage INT NULL, carriedForwardStatus VARCHAR(50) NULL, retainedRecordsJson VARCHAR(1000) NULL, changesJson VARCHAR(MAX) NULL, reason VARCHAR(500) NULL, remarks VARCHAR(1000) NULL, transferredBy VARCHAR(200) NULL, transferredByEmail VARCHAR(200) NULL, transferredByRole VARCHAR(30) NULL, transferredAt VARCHAR(50) NOT NULL);`
];

const ensureFabricSchema = async (targetPool, force = false) => {
  if (!targetPool || !targetPool.connected) return;
  if (schemaEnsured && !force) return;
  for (const stmt of SCHEMA_STATEMENTS) {
    try {
      await targetPool.request().query(stmt);
    } catch (err) {
      console.warn('[Microsoft Fabric] Schema sync notice:', err.message);
    }
  }
  schemaEnsured = true;
};

const toTimeMs = (iso) => {
  if (!iso) return 0;
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? 0 : ms;
};

/**
 * Resolve true pipeline stage & status from stage completion state and timestamps
 * so workers never get stranded in an earlier stage when child stage records exist.
 */
export const resolveEffectiveStageAndStatus = (worker) => {
  if (!worker) return { stage: 2, status: 'IN_PROGRESS', completedAt: null };
  const rawStage = worker.stage;
  const masterUpdatedAtMs = toTimeMs(worker.updatedAt);
  const medAtMs = toTimeMs(worker.medical?.examinedAt);
  const safAtMs = toTimeMs(worker.safety?.inductedAt);
  const cwmsAtMs = toTimeMs(worker.cwms?.submittedAt || worker.hr?.cwmsEnteredAt);
  const itAtMs = toTimeMs(worker.it?.enrolledAt);
  const campAtMs = toTimeMs(worker.camp?.allocatedAt || worker.completedAt);

  if (worker.camp?.campName || worker.camp?.gatePassActive) {
    if (rawStage === null || rawStage === undefined || (rawStage < 7 && (rawStage !== -1 || campAtMs >= masterUpdatedAtMs))) {
      return {
        stage: 7,
        status: 'COMPLETED',
        completedAt: worker.completedAt || worker.camp.allocatedAt || worker.updatedAt || new Date().toISOString()
      };
    }
  }

  if (worker.it?.faceBiometricRegistered || worker.it?.itAdminSignature) {
    if (rawStage === null || rawStage === undefined || (rawStage < 6 && (rawStage !== -1 || itAtMs >= masterUpdatedAtMs))) {
      return {
        stage: 6,
        status: 'IN_PROGRESS',
        completedAt: null
      };
    }
  }

  const hasCwmsDataStage = Boolean(
    worker.cwms?.submittedAt ||
    worker.hr?.cwmsEnteredAt ||
    (worker.hr?.cwmsSite && worker.hr?.deptCode && worker.hr?.designationCode)
  );
  if (hasCwmsDataStage && (worker.safety?.briefingDone || worker.safety?.safetyOfficerName || rawStage >= 5)) {
    if (rawStage === null || rawStage === undefined || (rawStage < 5 && (rawStage !== -1 || cwmsAtMs >= masterUpdatedAtMs))) {
      return {
        stage: 5,
        status: 'IN_PROGRESS',
        completedAt: null
      };
    }
  }

  if (worker.safety?.briefingDone || worker.safety?.safetyOfficerName) {
    if (rawStage === null || rawStage === undefined || (rawStage < 4 && (rawStage !== -1 || safAtMs >= masterUpdatedAtMs))) {
      return {
        stage: 4,
        status: 'IN_PROGRESS',
        completedAt: null
      };
    }
  }

  const fitStatus = worker.medical?.fitnessStatus;
  if (fitStatus) {
    if (fitStatus === 'FIT' || fitStatus === 'FIT_WITH_PRECAUTIONS' || fitStatus === 'FIT_WITH_FOLLOW_UP') {
      if (rawStage === null || rawStage === undefined || (rawStage < 3 && (rawStage !== -1 || medAtMs >= masterUpdatedAtMs))) {
        return {
          stage: 3,
          status: 'IN_PROGRESS',
          completedAt: null
        };
      }
    } else if (fitStatus === 'HOLD') {
      if (rawStage === null || rawStage === undefined || rawStage < 2) {
        return {
          stage: 2,
          status: 'HOLD',
          completedAt: null
        };
      }
    } else if (fitStatus === 'UNFIT') {
      if (rawStage === null || rawStage === undefined || rawStage === 1 || rawStage === 2 || medAtMs >= masterUpdatedAtMs) {
        return {
          stage: -1,
          status: 'FLAGGED',
          completedAt: null
        };
      }
    }
  }

  if (rawStage === 1 && (worker.status === 'PENDING_HR_REVIEW' || (worker.hr?.submittedByRole === 'CONTRACTOR' && !worker.hr?.hrReviewedAt))) {
    return {
      stage: 1,
      status: 'PENDING_HR_REVIEW',
      completedAt: null
    };
  }

  if (rawStage === null || rawStage === undefined || rawStage === 0 || rawStage === 1) {
    return {
      stage: 2,
      status: worker.status || 'IN_PROGRESS',
      completedAt: null
    };
  }

  return {
    stage: rawStage,
    status: worker.status || (rawStage === 7 ? 'COMPLETED' : (rawStage === -1 ? 'FLAGGED' : 'IN_PROGRESS')),
    completedAt: rawStage === 7 ? (worker.completedAt || worker.camp?.allocatedAt || worker.updatedAt || null) : null
  };
};

/**
 * Audit & repair Fabric tables so orphan child records and out-of-sync WorkersMaster.stage rows
 * immediately appear in the exact stage they belong to.
 */
export const reconcileWorkersInFabric = async (targetPool = pool) => {
  if (!targetPool || !targetPool.connected) {
    return { ok: false, reason: 'Fabric pool not connected', orphansInserted: 0, stagesRepaired: 0, pendingFlushed: 0 };
  }

  const now = new Date().toISOString();
  let orphansInserted = 0;
  let stagesRepaired = 0;

  try {
    // 1. Backfill missing WorkersMaster rows from any child table
    const orphanRes = await targetPool.request().input('now', sql.VarChar(50), now).query(`
      INSERT INTO dbo.WorkersMaster (id, assignedWorkerId, stage, status, fullName, contractorName, trade, mobileNumber, createdAt, updatedAt)
      SELECT DISTINCT
        src.workerId,
        COALESCE(it.assignedWorkerId, ''),
        CASE
          WHEN c.campName IS NOT NULL AND LTRIM(RTRIM(c.campName)) <> '' THEN 7
          WHEN it.faceBiometricRegistered = 1 OR (it.itAdminSignature IS NOT NULL AND LTRIM(RTRIM(it.itAdminSignature)) <> '') THEN 6
          WHEN (
            (hr.cwmsEnteredAt IS NOT NULL AND LTRIM(RTRIM(hr.cwmsEnteredAt)) <> '') OR
            (hr.cwmsSite IS NOT NULL AND LTRIM(RTRIM(hr.cwmsSite)) <> '' AND hr.deptCode IS NOT NULL AND LTRIM(RTRIM(hr.deptCode)) <> '' AND hr.designationCode IS NOT NULL AND LTRIM(RTRIM(hr.designationCode)) <> '')
          ) AND (s.briefingDone = 1 OR (s.safetyOfficerName IS NOT NULL AND LTRIM(RTRIM(s.safetyOfficerName)) <> '')) THEN 5
          WHEN s.briefingDone = 1 OR (s.safetyOfficerName IS NOT NULL AND LTRIM(RTRIM(s.safetyOfficerName)) <> '') THEN 4
          WHEN m.fitnessStatus IN ('FIT', 'FIT_WITH_PRECAUTIONS', 'FIT_WITH_FOLLOW_UP') THEN 3
          WHEN m.fitnessStatus = 'UNFIT' THEN -1
          ELSE 2
        END,
        CASE
          WHEN c.campName IS NOT NULL AND LTRIM(RTRIM(c.campName)) <> '' THEN 'COMPLETED'
          WHEN m.fitnessStatus = 'UNFIT' THEN 'FLAGGED'
          WHEN m.fitnessStatus = 'HOLD' THEN 'HOLD'
          ELSE 'IN_PROGRESS'
        END,
        COALESCE(NULLIF(LTRIM(RTRIM(hr.fullName)), ''), 'Unnamed Candidate'),
        COALESCE(hr.contractorName, ''),
        COALESCE(hr.trade, ''),
        COALESCE(hr.mobileNumber, ''),
        COALESCE(hr.registeredAt, m.examinedAt, s.inductedAt, it.enrolledAt, c.allocatedAt, @now),
        @now
      FROM (
        SELECT workerId FROM dbo.WorkerHRData
        UNION
        SELECT workerId FROM dbo.WorkerMedicalVitals
        UNION
        SELECT workerId FROM dbo.WorkerSafetyInduction
        UNION
        SELECT workerId FROM dbo.WorkerITBiometrics
        UNION
        SELECT workerId FROM dbo.WorkerCampAllocation
      ) src
      LEFT JOIN dbo.WorkersMaster w ON w.id = src.workerId
      LEFT JOIN dbo.WorkerHRData hr ON hr.workerId = src.workerId
      LEFT JOIN dbo.WorkerMedicalVitals m ON m.workerId = src.workerId
      LEFT JOIN dbo.WorkerSafetyInduction s ON s.workerId = src.workerId
      LEFT JOIN dbo.WorkerITBiometrics it ON it.workerId = src.workerId
      LEFT JOIN dbo.WorkerCampAllocation c ON c.workerId = src.workerId
      WHERE w.id IS NULL AND src.workerId IS NOT NULL;
      SELECT @@ROWCOUNT AS insertedCount;
    `);
    orphansInserted = orphanRes?.recordset?.[0]?.insertedCount || 0;

    // 2. Backfill missing WorkerHRData rows for any WorkersMaster row
    await targetPool.request().input('now', sql.VarChar(50), now).query(`
      INSERT INTO dbo.WorkerHRData (workerId, fullName, contractorName, trade, mobileNumber, registeredAt)
      SELECT w.id, COALESCE(NULLIF(LTRIM(RTRIM(w.fullName)), ''), 'Unnamed Candidate'), COALESCE(w.contractorName, ''), COALESCE(w.trade, ''), COALESCE(w.mobileNumber, ''), COALESCE(w.createdAt, @now)
      FROM dbo.WorkersMaster w
      LEFT JOIN dbo.WorkerHRData hr ON w.id = hr.workerId
      WHERE hr.workerId IS NULL;
    `);

    // 3. Reconcile stage / status / completedAt for any out-of-sync WorkersMaster rows
    const mismatchRes = await targetPool.request().query(`
      SELECT
        w.id, w.assignedWorkerId, w.stage, w.status, w.updatedAt, w.completedAt,
        hr.submittedByRole, hr.hrReviewedAt, hr.cwmsSite, hr.deptCode, hr.designationCode, hr.cwmsEnteredAt,
        m.fitnessStatus, m.examinedAt,
        s.briefingDone, s.safetyOfficerName, s.inductedAt,
        it.assignedWorkerId AS itAssignedId, it.faceBiometricRegistered, it.itAdminSignature, it.enrolledAt,
        c.campName, c.gatePassActive, c.allocatedAt
      FROM dbo.WorkersMaster w
      LEFT JOIN dbo.WorkerHRData hr ON w.id = hr.workerId
      LEFT JOIN dbo.WorkerMedicalVitals m ON w.id = m.workerId
      LEFT JOIN dbo.WorkerSafetyInduction s ON w.id = s.workerId
      LEFT JOIN dbo.WorkerITBiometrics it ON w.id = it.workerId
      LEFT JOIN dbo.WorkerCampAllocation c ON w.id = c.workerId
    `);

    for (const row of mismatchRes.recordset || []) {
      const candidate = {
        stage: row.stage,
        status: row.status,
        updatedAt: row.updatedAt,
        completedAt: row.completedAt,
        hr: {
          submittedByRole: row.submittedByRole || '',
          hrReviewedAt: row.hrReviewedAt || '',
          cwmsSite: row.cwmsSite || '',
          deptCode: row.deptCode || '',
          designationCode: row.designationCode || '',
          cwmsEnteredAt: row.cwmsEnteredAt || ''
        },
        cwms: (row.cwmsEnteredAt || (row.cwmsSite && row.deptCode && row.designationCode))
          ? { cwmsSite: row.cwmsSite, deptCode: row.deptCode, designationCode: row.designationCode, submittedAt: row.cwmsEnteredAt || null }
          : null,
        medical: row.fitnessStatus ? { fitnessStatus: row.fitnessStatus, examinedAt: row.examinedAt } : null,
        safety: (row.briefingDone !== null || row.safetyOfficerName) ? { briefingDone: !!row.briefingDone, safetyOfficerName: row.safetyOfficerName, inductedAt: row.inductedAt } : null,
        it: (row.faceBiometricRegistered !== null || row.itAdminSignature || row.enrolledAt) ? { faceBiometricRegistered: !!row.faceBiometricRegistered, itAdminSignature: row.itAdminSignature, enrolledAt: row.enrolledAt } : null,
        camp: (row.campName || row.gatePassActive) ? { campName: row.campName, gatePassActive: !!row.gatePassActive, allocatedAt: row.allocatedAt } : null
      };
      const resolved = resolveEffectiveStageAndStatus(candidate);
      const nextAssignedId = row.assignedWorkerId || row.itAssignedId || '';
      const needsStageFix = resolved.stage !== row.stage || resolved.status !== row.status;
      const needsCompletedFix = resolved.stage === 7 && !row.completedAt && resolved.completedAt;
      const needsIdFix = !row.assignedWorkerId && nextAssignedId;

      if (needsStageFix || needsCompletedFix || needsIdFix) {
        await targetPool.request()
          .input('id', sql.VarChar(50), row.id)
          .input('stage', sql.Int, resolved.stage)
          .input('status', sql.VarChar(50), resolved.status)
          .input('completedAt', sql.VarChar(50), resolved.completedAt || null)
          .input('assignedWorkerId', sql.VarChar(50), nextAssignedId)
          .input('updatedAt', sql.VarChar(50), now)
          .query(`
            UPDATE dbo.WorkersMaster
            SET stage = @stage,
                status = @status,
                completedAt = COALESCE(@completedAt, completedAt),
                assignedWorkerId = COALESCE(NULLIF(assignedWorkerId, ''), @assignedWorkerId),
                updatedAt = COALESCE(NULLIF(updatedAt, ''), @updatedAt)
            WHERE id = @id;
          `);
        stagesRepaired += 1;
      }
    }

    if (orphansInserted > 0 || stagesRepaired > 0) {
      invalidateWorkersReadCache();
      console.log(`[Microsoft Fabric] Database reconciliation fixed ${orphansInserted} orphan worker(s) and ${stagesRepaired} stage mismatch(es).`);
    }
    return { ok: true, orphansInserted, stagesRepaired, pendingFlushed: 0 };
  } catch (err) {
    console.warn('[Microsoft Fabric] Reconciliation notice:', err.message);
    return { ok: false, error: err.message, orphansInserted, stagesRepaired, pendingFlushed: 0 };
  }
};

const isTokenOrAuthFailure = (msg) => {
  const lower = String(msg || '').toLowerCase();
  return (
    lower.includes('login failed') ||
    lower.includes('token') ||
    lower.includes('expired')
  );
};

const runFabricWriteWithRetry = async (label, writeFn) => {
  const activePool = await connectToFabricFast(2000);
  if (!activePool || !activePool.connected) return false;
  try {
    await writeFn(activePool);
    return true;
  } catch (err) {
    const errMsg = String(err?.message || '');
    console.error(`[Microsoft Fabric] ${label} error:`, errMsg);
    if (isTokenOrAuthFailure(errMsg)) {
      liveAccessToken = null;
      tokenExpiresAt = 0;
      pool = null;
      lastFabricFailureAt = 0;
    }
    if (errMsg.includes('Invalid column') || errMsg.includes('Invalid object')) {
      try {
        await ensureFabricSchema(activePool, true);
        await writeFn(activePool);
        return true;
      } catch (retryErr) {
        console.error(`[Microsoft Fabric] ${label} retry error:`, retryErr.message);
      }
    }
    return false;
  }
};

/**
 * Configure SQL connection options for Microsoft Fabric
 */
const getSqlConfig = (token = null) => {
  const config = {
    server: FABRIC_SERVER,
    port: FABRIC_PORT,
    database: FABRIC_DATABASE,
    options: {
      encrypt: true,
      trustServerCertificate: false,
      enableArithAbort: true,
      connectTimeout: 8000,
      requestTimeout: 20000
    },
    pool: {
      max: 10,
      min: 0,
      idleTimeoutMillis: 900000
    }
  };

  if (token) {
    config.authentication = {
      type: 'azure-active-directory-access-token',
      options: { token }
    };
  } else if (process.env.AZURE_CLIENT_ID && process.env.AZURE_CLIENT_SECRET) {
    config.authentication = {
      type: 'azure-active-directory-service-principal-secret',
      options: {
        clientId: process.env.AZURE_CLIENT_ID,
        clientSecret: process.env.AZURE_CLIENT_SECRET,
        tenantId: process.env.AZURE_TENANT_ID || 'common'
      }
    };
  } else {
    config.authentication = {
      type: 'azure-active-directory-password',
      options: {
        userName: process.env.FABRIC_USER || '',
        password: process.env.FABRIC_PASSWORD || '',
        clientId: process.env.AZURE_CLIENT_ID || '04b07795-8ddb-461a-bbee-02f9e1bf7b46',
        tenantId: process.env.AZURE_TENANT_ID || 'common'
      }
    };
  }

  return config;
};

/**
 * Acquire Microsoft Entra ID Token directly via OAuth2 client_credentials grant.
 * Uses IPv4 and HTTPS to guarantee zero network_error / AAAA DNS timeouts on Linux servers.
 */
export const acquireDirectToken = async (tenantId, clientId, clientSecret) => {
  const postData = querystring.stringify({
    client_id: clientId,
    client_secret: clientSecret,
    scope: 'https://database.windows.net/.default',
    grant_type: 'client_credentials'
  });

  return new Promise((resolve, reject) => {
    const options = {
      hostname: 'login.microsoftonline.com',
      port: 443,
      path: `/${tenantId}/oauth2/v2.0/token`,
      method: 'POST',
      family: 4, // Force IPv4 to prevent Linux network_error
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(postData),
        'User-Agent': 'LloydsWorkerOnboarding/1.0'
      },
      timeout: 8000
    };

    const req = https.request(options, (res) => {
      let raw = '';
      res.on('data', chunk => { raw += chunk; });
      res.on('end', () => {
        try {
          const data = JSON.parse(raw);
          if (data.access_token) {
            resolve({
              token: data.access_token,
              expiresIn: data.expires_in || 3600
            });
          } else {
            reject(new Error(data.error_description || data.error || `HTTP ${res.statusCode}`));
          }
        } catch (e) {
          reject(new Error(`Failed to parse OAuth2 token response: ${raw.slice(0, 100)}`));
        }
      });
    });

    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Microsoft Entra ID token request timed out after 8s'));
    });

    req.on('error', (err) => {
      reject(err);
    });

    req.write(postData);
    req.end();
  });
};

const recordFabricFailure = (err) => {
  const msg = String(err?.message || err || 'Unable to connect to Microsoft Fabric');
  const isPersistent =
    msg.includes('has been disabled') ||
    msg.includes('password is a required parameter') ||
    msg.includes('Cannot open server') ||
    msg.includes('Login failed');
  lastFabricFailureAt = Date.now();
  activeFabricCooldownMs = isPersistent ? FABRIC_DISABLED_COOLDOWN_MS : FABRIC_RETRY_COOLDOWN_MS;
  connectionStatus = {
    isConnected: false,
    server: FABRIC_SERVER,
    database: FABRIC_DATABASE,
    lastChecked: new Date().toISOString(),
    error: msg,
    mode: 'FALLBACK_MODE'
  };
  if (lastLoggedFailureMsg !== msg) {
    lastLoggedFailureMsg = msg;
    console.warn(`[Microsoft Fabric] Notice: Could not connect to Fabric live database (${msg}). Activating Hybrid Local Fallback mode.`);
  }
  return null;
};

const markFabricConnected = (mode = 'FABRIC_ONLINE') => {
  lastFabricFailureAt = 0;
  activeFabricCooldownMs = FABRIC_RETRY_COOLDOWN_MS;
  lastLoggedFailureMsg = '';
  connectionStatus = {
    isConnected: true,
    server: FABRIC_SERVER,
    database: FABRIC_DATABASE,
    lastChecked: new Date().toISOString(),
    error: null,
    mode
  };
};

/**
 * Connect with an acquired access token
 */
export const connectWithToken = async (token) => {
  try {
    if (pool) {
      try { await pool.close(); } catch (e) { }
      pool = null;
    }
    const config = getSqlConfig(token);
    pool = new sql.ConnectionPool(config);
    pool.on('error', err => {
      console.warn('[Microsoft Fabric] Connection pool warning:', err.message);
      if (isTokenOrAuthFailure(err?.message)) {
        liveAccessToken = null;
        tokenExpiresAt = 0;
      }
      pool = null;
    });
    await pool.connect();

    // Auto-verify schema once per server boot; run reconciliation asynchronously so requests return immediately
    await ensureFabricSchema(pool);
    if (!reconciliationDone) {
      reconciliationDone = true;
      reconcileWorkersInFabric(pool).catch(err => console.warn('[Microsoft Fabric] Background reconciliation notice:', err.message));
    }

    markFabricConnected('FABRIC_ONLINE_SPN');
    console.log('[Microsoft Fabric] Connected successfully to live database via Entra ID Token!');
    return pool;
  } catch (err) {
    pool = null;
    return recordFabricFailure(err);
  }
};

/**
 * Initiate Microsoft Device Code Authentication
 */
export const startDeviceCodeLogin = () => {
  return new Promise((resolve) => {
    activeAuthSession = {
      status: 'PENDING',
      userCode: null,
      verificationUri: 'https://microsoft.com/devicelogin',
      message: 'Requesting authentication code from Microsoft...',
      error: null
    };

    const credential = new DeviceCodeCredential({
      clientId: '04b07795-8ddb-461a-bbee-02f9e1bf7b46', // Well-known Microsoft Azure CLI Client ID
      userPromptCallback: (info) => {
        console.log('[Fabric Auth Prompt]:', info.message);
        activeAuthSession = {
          status: 'PENDING_USER_APPROVAL',
          userCode: info.userCode,
          verificationUri: info.verificationUri || 'https://microsoft.com/devicelogin',
          message: info.message,
          error: null
        };
        resolve(activeAuthSession);
      }
    });

    // Request token in background
    credential.getToken('https://database.windows.net/.default')
      .then(async (tokenResp) => {
        liveAccessToken = tokenResp.token;
        activeAuthSession = {
          status: 'AUTHENTICATED',
          message: 'Entra ID Token acquired! Connecting to Microsoft Fabric...',
          error: null
        };
        await connectWithToken(tokenResp.token);
      })
      .catch((err) => {
        console.error('[Fabric Auth] Authentication failed:', err.message);
        activeAuthSession = {
          status: 'FAILED',
          message: 'Authentication cancelled or failed',
          error: err.message
        };
      });

    // Fallback resolve if userPromptCallback takes time
    setTimeout(() => {
      if (activeAuthSession.userCode) {
        resolve(activeAuthSession);
      } else {
        resolve(activeAuthSession);
      }
    }, 4000);
  });
};

export const getAuthStatus = () => activeAuthSession;

/**
 * Connect to Fabric using current config
 */
export const connectToFabric = async (force = false) => {
  if (pool && pool.connected && !force) {
    return pool;
  }
  if (connectInFlightPromise) {
    return await connectInFlightPromise;
  }
  if (!force && lastFabricFailureAt && Date.now() - lastFabricFailureAt < activeFabricCooldownMs) {
    return null;
  }

  connectInFlightPromise = (async () => {
    // Reuse valid cached token (with 5 min safety buffer)
    if (liveAccessToken && Date.now() < tokenExpiresAt - 300000) {
      if (pool && pool.connected) {
        return pool;
      }
      const reconnected = await connectWithToken(liveAccessToken);
      if (!reconnected) lastFabricFailureAt = Date.now();
      return reconnected;
    }

    // 1. Primary: Acquire Azure Entra ID token directly via HTTPS (IPv4 forced)
    if (process.env.AZURE_CLIENT_ID && process.env.AZURE_CLIENT_SECRET && process.env.AZURE_TENANT_ID) {
      try {
        console.log('[Microsoft Fabric] Authenticating via Service Principal Client ID:', process.env.AZURE_CLIENT_ID);
        const tokenResult = await acquireDirectToken(
          process.env.AZURE_TENANT_ID,
          process.env.AZURE_CLIENT_ID,
          process.env.AZURE_CLIENT_SECRET
        );
        if (tokenResult && tokenResult.token) {
          liveAccessToken = tokenResult.token;
          tokenExpiresAt = Date.now() + (tokenResult.expiresIn * 1000);
          console.log('[Microsoft Fabric] Acquired Entra ID Token via Direct OAuth2 (IPv4)!');
          const connectedPool = await connectWithToken(tokenResult.token);
          if (!connectedPool) {
            lastFabricFailureAt = Date.now();
          } else {
            lastFabricFailureAt = 0;
          }
          return connectedPool;
        }
      } catch (directErr) {
        console.warn('[Microsoft Fabric] Direct OAuth2 token notice:', directErr.message);

        // Fallback to @azure/identity ClientSecretCredential if direct HTTPS had unexpected issue
        try {
          const credential = new ClientSecretCredential(
            process.env.AZURE_TENANT_ID,
            process.env.AZURE_CLIENT_ID,
            process.env.AZURE_CLIENT_SECRET
          );
          const tokenResp = await Promise.race([
            credential.getToken('https://database.windows.net/.default'),
            new Promise((_, reject) => setTimeout(() => reject(new Error('Service Principal token timed out after 6s')), 6000))
          ]);
          if (tokenResp && tokenResp.token) {
            liveAccessToken = tokenResp.token;
            tokenExpiresAt = tokenResp.expiresOnTimestamp || (Date.now() + 3600000);
            console.log('[Microsoft Fabric] Acquired Entra ID Token via ClientSecretCredential!');
            return await connectWithToken(tokenResp.token);
          }
        } catch (spErr) {
          return recordFabricFailure(spErr);
        }
      }
    }

    try {
      const config = getSqlConfig();
      pool = new sql.ConnectionPool(config);
      await pool.connect();
      await ensureFabricSchema(pool);
      if (!reconciliationDone) {
        reconciliationDone = true;
        reconcileWorkersInFabric(pool).catch(err => console.warn('[Microsoft Fabric] Background reconciliation notice:', err.message));
      }

      markFabricConnected('FABRIC_ONLINE');
      console.log(`[Microsoft Fabric] Connected successfully to ${FABRIC_SERVER} / ${FABRIC_DATABASE}`);
      return pool;
    } catch (err) {
      pool = null;
      return recordFabricFailure(err);
    }
  })();

  try {
    return await connectInFlightPromise;
  } finally {
    connectInFlightPromise = null;
  }
};

const connectToFabricFast = async (timeoutMs = 2000) => {
  if (pool && pool.connected) {
    return pool;
  }
  if (lastFabricFailureAt && Date.now() - lastFabricFailureAt < activeFabricCooldownMs) {
    return null;
  }
  return Promise.race([
    connectToFabric(false).catch(() => null),
    new Promise((resolve) => setTimeout(() => resolve(pool && pool.connected ? pool : null), timeoutMs))
  ]);
};

export const getConnectionStatus = () => connectionStatus;

export const testFabricConnection = async () => {
  const startTime = Date.now();

  // 1. Primary: Direct Node TDS Pool Check (fastest and native)
  try {
    if (!pool || !pool.connected) {
      await connectToFabric(true);
    }
    if (pool && pool.connected) {
      const result = await pool.request().query('SELECT 1 AS isAlive, DB_NAME() AS currentDb, GETUTCDATE() AS serverTime');
      const latencyMs = Date.now() - startTime;
      const currentDb = result.recordset[0]?.currentDb || FABRIC_DATABASE;
      connectionStatus = {
        isConnected: true,
        server: FABRIC_SERVER,
        database: currentDb,
        lastChecked: new Date().toISOString(),
        error: null,
        mode: 'FABRIC_ONLINE_SPN'
      };
      return {
        success: true,
        latencyMs,
        server: FABRIC_SERVER,
        database: currentDb,
        serverTime: result.recordset[0]?.serverTime,
        mode: 'FABRIC_ONLINE_SPN',
        authMethod: 'Service Principal Entra ID Token',
        servicePrincipal: process.env.AZURE_CLIENT_ID,
        message: 'Connected to Microsoft Fabric live SQL Database via Service Principal!'
      };
    }
  } catch (tdsErr) {
    console.warn('[Microsoft Fabric] TDS direct query notice:', tdsErr.message);
  }

  return {
    success: false,
    latencyMs: Date.now() - startTime,
    server: FABRIC_SERVER,
    database: FABRIC_DATABASE,
    error: connectionStatus.error || 'Connection not established.',
    mode: 'FALLBACK_MODE'
  };
};

let flushInFlightPromise = null;
let lastBackgroundFlushAt = 0;

/**
 * Flush any local fallback records marked _fabricPendingSync into Fabric SQL once online
 */
export const flushPendingSyncToFabric = async () => {
  if (flushInFlightPromise) {
    return await flushInFlightPromise;
  }
  const pendingWorkers = (fallbackWorkersCache || []).filter(w => w && w._fabricPendingSync);
  const pendingAudits = (fallbackAuditLogs || []).filter(l => l && l._fabricPendingSync);
  if (!pendingWorkers.length && !pendingAudits.length) return 0;

  flushInFlightPromise = (async () => {
    await connectToFabricFast(3000);
    if (!pool || !pool.connected) return 0;

    let flushed = 0;
    for (const w of pendingWorkers) {
      if (!pool || !pool.connected) break;
      let allSucceeded = true;
      try {
        const hrRes = await dbRegisterWorkerHR(w);
        if (hrRes?._fabricSaved === false) allSucceeded = false;

        if (allSucceeded && (w.medical?.fitnessStatus || w.medical?.examinerName)) {
          const medRes = await dbUpdateMedical(w.id, w.medical, w);
          if (medRes?._fabricSaved === false) allSucceeded = false;
        }
        if (allSucceeded && (w.safety?.briefingDone || w.safety?.safetyOfficerName)) {
          const safRes = await dbUpdateSafety(w.id, w.safety, w);
          if (safRes?._fabricSaved === false) allSucceeded = false;
        }
        if (allSucceeded && (w.cwms?.submittedAt || w.hr?.cwmsEnteredAt || (w.hr?.cwmsSite && w.hr?.deptCode && w.hr?.designationCode))) {
          const cwmsRes = await dbUpdateCwmsData(w.id, w.cwms || {
            cwmsSite: w.hr?.cwmsSite || '',
            categoryCode: w.hr?.categoryCode || '',
            deptCode: w.hr?.deptCode || '',
            divisionCode: w.hr?.divisionCode || '',
            designationCode: w.hr?.designationCode || '',
            areaCode: w.hr?.areaCode || '601',
            enteredBy: w.hr?.cwmsEnteredBy || ''
          }, w);
          if (cwmsRes?._fabricSaved === false) allSucceeded = false;
        }
        if (allSucceeded && (w.it?.faceBiometricRegistered || w.it?.itAdminSignature || w.it?.cwmsSyncStatus || w.it?.enrolledAt)) {
          const itRes = await dbUpdateIT(w.id, w.it, w);
          if (itRes?._fabricSaved === false) allSucceeded = false;
        }
        if (allSucceeded && w.camp?.campName) {
          const campRes = await dbUpdateCamp(w.id, w.camp, w);
          if (campRes?._fabricSaved === false) allSucceeded = false;
        }
        if (allSucceeded && Array.isArray(w.transferHistory) && w.transferHistory.length > 0 && pool && pool.connected) {
          for (const tr of w.transferHistory) {
            await upsertTransferHistoryInFabric(pool, tr);
          }
        }
        if (allSucceeded) {
          flushed += 1;
          const liveRec = (fallbackWorkersCache || []).find(item => item?.id === w.id);
          if (liveRec && liveRec._fabricPendingSync) {
            upsertFallbackWorker(w.id, { id: w.id }, false);
          }
        } else {
          console.warn(`[Microsoft Fabric] Pending sync flush incomplete for ${w.id}; will retry.`);
        }
      } catch (err) {
        allSucceeded = false;
        console.warn(`[Microsoft Fabric] Pending sync flush error for ${w.id}:`, err.message);
      }
      if (!allSucceeded || !pool || !pool.connected) {
        const latestRec = (fallbackWorkersCache || []).find(item => item?.id === w.id) || w;
        upsertFallbackWorker(w.id, latestRec, true);
      }
    }
    if (flushed > 0) {
      invalidateWorkersReadCache(fallbackWorkersCache);
    }
    const auditFlushed = await flushPendingAuditLogsToFabric().catch(() => 0);
    return flushed + auditFlushed;
  })();

  try {
    return await flushInFlightPromise;
  } finally {
    flushInFlightPromise = null;
  }
};

export const schedulePendingSyncFlush = (minIntervalMs = 20000) => {
  if (flushInFlightPromise) return;
  const hasPendingWorkers = (fallbackWorkersCache || []).some(w => w && w._fabricPendingSync);
  const hasPendingAudits = (fallbackAuditLogs || []).some(l => l && l._fabricPendingSync);
  if (!hasPendingWorkers && !hasPendingAudits) return;
  const now = Date.now();
  if (minIntervalMs > 0 && now - lastBackgroundFlushAt < minIntervalMs) return;
  lastBackgroundFlushAt = now;
  const trigger = setImmediate(() => {
    void flushPendingSyncToFabric().catch(err => {
      console.warn('[Microsoft Fabric] Background pending flush notice:', err?.message || err);
    });
  });
  trigger.unref?.();
};

/**
 * Retrieve worker portrait photos on demand for visible table rows, drawers, and ID cards
 */
export const dbGetWorkerPhotos = async (workerIds = []) => {
  const requested = Array.from(new Set((workerIds || []).map(id => String(id || '').trim()).filter(Boolean)));
  const result = {};
  if (requested.length === 0) return result;

  const sourceList = (Array.isArray(workersMemoryCache) && workersMemoryCache.length > 0)
    ? workersMemoryCache
    : (fallbackWorkersCache || []);
  const byId = new Map(sourceList.map(w => [w.id, w]));
  const missingFromRam = [];

  for (const id of requested) {
    const rec = byId.get(id);
    const cachedPhoto = String(rec?.hr?.photo || rec?.photo || '').trim();
    if (cachedPhoto) {
      result[id] = cachedPhoto;
    } else if (!rec || rec?.hr?.hasPhoto || rec?.hasPhoto) {
      missingFromRam.push(id);
    } else {
      result[id] = '';
    }
  }

  if (missingFromRam.length > 0 && pool && pool.connected) {
    try {
      const fetched = await fetchWorkerPhotosBatch(pool, missingFromRam);
      for (const id of missingFromRam) {
        result[id] = fetched.get(id) || '';
      }
      if (fetched.size > 0 && Array.isArray(fallbackWorkersCache)) {
        fallbackWorkersCache = fallbackWorkersCache.map(w => {
          const ph = fetched.get(w.id);
          return (ph !== undefined && w.hr) ? { ...w, hr: { ...w.hr, photo: ph, hasPhoto: Boolean(ph) }, hasPhoto: Boolean(ph) } : w;
        });
        if (Array.isArray(workersMemoryCache)) {
          workersMemoryCache = workersMemoryCache.map(w => {
            const ph = fetched.get(w.id);
            return (ph !== undefined && w.hr) ? { ...w, hr: { ...w.hr, photo: ph, hasPhoto: Boolean(ph) }, hasPhoto: Boolean(ph) } : w;
          });
        }
      }
    } catch (err) {
      console.warn('[Microsoft Fabric] On-demand photo fetch notice:', err.message);
    }
  }

  return result;
};

const mapTransferSqlRow = (row = {}) => {
  let retainedRecords = {};
  let changes = [];
  try {
    if (row.retainedRecordsJson) retainedRecords = JSON.parse(row.retainedRecordsJson);
  } catch (e) { }
  try {
    if (row.changesJson) {
      const parsed = JSON.parse(row.changesJson);
      if (Array.isArray(parsed)) changes = parsed;
    }
  } catch (e) { }
  return {
    transferId: row.transferId,
    workerId: row.workerId,
    previousEmployeeId: row.previousEmployeeId || '',
    newEmployeeId: row.newEmployeeId || '',
    previousContractorCode: row.previousContractorCode || '',
    previousContractorName: row.previousContractorName || '',
    previousContractorLicense: row.previousContractorLicense || '',
    previousLocationCode: row.previousLocationCode || '',
    previousLocationName: row.previousLocationName || '',
    previousWorkingLocation: row.previousWorkingLocation || '',
    previousDivisionCode: row.previousDivisionCode || '',
    previousCwmsSite: row.previousCwmsSite || '',
    newContractorCode: row.newContractorCode || '',
    newContractorName: row.newContractorName || '',
    newContractorLicense: row.newContractorLicense || '',
    newLocationCode: row.newLocationCode || '',
    newLocationName: row.newLocationName || '',
    newWorkingLocation: row.newWorkingLocation || '',
    newDivisionCode: row.newDivisionCode || '',
    newCwmsSite: row.newCwmsSite || '',
    carriedForwardStage: Number(row.carriedForwardStage || 0),
    carriedForwardStatus: row.carriedForwardStatus || '',
    retainedRecords,
    changes,
    reason: row.reason || '',
    remarks: row.remarks || '',
    transferredBy: row.transferredBy || '',
    transferredByEmail: row.transferredByEmail || '',
    transferredByRole: row.transferredByRole || '',
    transferredAt: row.transferredAt || ''
  };
};

const upsertTransferHistoryInFabric = async (targetPool, transferEntry) => {
  if (!targetPool || !targetPool.connected || !transferEntry?.transferId) return;
  const req = new sql.Request(targetPool);
  await req
    .input('transferId', sql.VarChar(80), clipStr(transferEntry.transferId, 80))
    .input('workerId', sql.VarChar(50), clipStr(transferEntry.workerId, 50))
    .input('previousEmployeeId', sql.VarChar(50), clipStr(transferEntry.previousEmployeeId, 50))
    .input('newEmployeeId', sql.VarChar(50), clipStr(transferEntry.newEmployeeId, 50))
    .input('previousContractorCode', sql.VarChar(50), clipStr(transferEntry.previousContractorCode, 50))
    .input('previousContractorName', sql.VarChar(200), clipStr(transferEntry.previousContractorName, 200))
    .input('previousContractorLicense', sql.VarChar(100), clipStr(transferEntry.previousContractorLicense, 100))
    .input('previousLocationCode', sql.VarChar(20), clipStr(transferEntry.previousLocationCode, 20))
    .input('previousLocationName', sql.VarChar(200), clipStr(transferEntry.previousLocationName, 200))
    .input('previousWorkingLocation', sql.VarChar(250), clipStr(transferEntry.previousWorkingLocation, 250))
    .input('previousDivisionCode', sql.VarChar(30), clipStr(transferEntry.previousDivisionCode, 30))
    .input('previousCwmsSite', sql.VarChar(20), clipStr(transferEntry.previousCwmsSite, 20))
    .input('newContractorCode', sql.VarChar(50), clipStr(transferEntry.newContractorCode, 50))
    .input('newContractorName', sql.VarChar(200), clipStr(transferEntry.newContractorName, 200))
    .input('newContractorLicense', sql.VarChar(100), clipStr(transferEntry.newContractorLicense, 100))
    .input('newLocationCode', sql.VarChar(20), clipStr(transferEntry.newLocationCode, 20))
    .input('newLocationName', sql.VarChar(200), clipStr(transferEntry.newLocationName, 200))
    .input('newWorkingLocation', sql.VarChar(250), clipStr(transferEntry.newWorkingLocation, 250))
    .input('newDivisionCode', sql.VarChar(30), clipStr(transferEntry.newDivisionCode, 30))
    .input('newCwmsSite', sql.VarChar(20), clipStr(transferEntry.newCwmsSite, 20))
    .input('carriedForwardStage', sql.Int, Number(transferEntry.carriedForwardStage || 0))
    .input('carriedForwardStatus', sql.VarChar(50), clipStr(transferEntry.carriedForwardStatus, 50))
    .input('retainedRecordsJson', sql.VarChar(1000), JSON.stringify(transferEntry.retainedRecords || {}))
    .input('changesJson', sql.VarChar(sql.MAX), JSON.stringify(Array.isArray(transferEntry.changes) ? transferEntry.changes : []))
    .input('reason', sql.VarChar(500), clipStr(transferEntry.reason, 500))
    .input('remarks', sql.VarChar(1000), clipStr(transferEntry.remarks, 1000))
    .input('transferredBy', sql.VarChar(200), clipStr(transferEntry.transferredBy, 200))
    .input('transferredByEmail', sql.VarChar(200), clipStr(transferEntry.transferredByEmail, 200))
    .input('transferredByRole', sql.VarChar(30), clipStr(transferEntry.transferredByRole, 30))
    .input('transferredAt', sql.VarChar(50), clipStr(transferEntry.transferredAt || new Date().toISOString(), 50))
    .query(`
      IF NOT EXISTS (SELECT 1 FROM dbo.WorkerTransferHistory WHERE transferId = @transferId)
      BEGIN
        INSERT INTO dbo.WorkerTransferHistory (
          transferId, workerId, previousEmployeeId, newEmployeeId,
          previousContractorCode, previousContractorName, previousContractorLicense, previousLocationCode, previousLocationName, previousWorkingLocation, previousDivisionCode, previousCwmsSite,
          newContractorCode, newContractorName, newContractorLicense, newLocationCode, newLocationName, newWorkingLocation, newDivisionCode, newCwmsSite,
          carriedForwardStage, carriedForwardStatus, retainedRecordsJson, changesJson, reason, remarks,
          transferredBy, transferredByEmail, transferredByRole, transferredAt
        )
        VALUES (
          @transferId, @workerId, @previousEmployeeId, @newEmployeeId,
          @previousContractorCode, @previousContractorName, @previousContractorLicense, @previousLocationCode, @previousLocationName, @previousWorkingLocation, @previousDivisionCode, @previousCwmsSite,
          @newContractorCode, @newContractorName, @newContractorLicense, @newLocationCode, @newLocationName, @newWorkingLocation, @newDivisionCode, @newCwmsSite,
          @carriedForwardStage, @carriedForwardStatus, @retainedRecordsJson, @changesJson, @reason, @remarks,
          @transferredBy, @transferredByEmail, @transferredByRole, @transferredAt
        );
      END;
    `);
};

/**
 * Retrieve worker Aadhaar / Govt ID document on demand (never sent in bulk GET /api/workers lists)
 */
export const dbGetWorkerAadhaarDoc = async (workerId) => {
  const cleanId = String(workerId || '').trim();
  if (!cleanId) return { workerId: '', aadhaarCardUrl: '', aadhaarCardName: '', hasAadhaarDoc: false };

  const sourceList = (Array.isArray(workersMemoryCache) && workersMemoryCache.length > 0)
    ? workersMemoryCache
    : (fallbackWorkersCache || []);
  const rec = sourceList.find(w => w?.id === cleanId);
  const cachedUrl = String(rec?.hr?.aadhaarCardUrl || '').trim();
  const cachedName = String(rec?.hr?.aadhaarCardName || '').trim();
  if (cachedUrl) {
    return { workerId: cleanId, aadhaarCardUrl: cachedUrl, aadhaarCardName: cachedName, hasAadhaarDoc: true };
  }

  await connectToFabricFast(2000);
  if (pool && pool.connected) {
    try {
      const r = await pool.request()
        .input('workerId', sql.VarChar(50), clipStr(cleanId, 50))
        .query('SELECT aadhaarCardUrl, aadhaarCardName FROM dbo.WorkerHRData WHERE workerId = @workerId;');
      const row = r?.recordset?.[0];
      if (row) {
        const url = String(row.aadhaarCardUrl || '').trim();
        const name = String(row.aadhaarCardName || '').trim();
        const hasAadhaarDoc = Boolean(url);
        if (url && Array.isArray(fallbackWorkersCache)) {
          fallbackWorkersCache = fallbackWorkersCache.map(w =>
            w.id === cleanId ? { ...w, hasAadhaarDoc, hr: { ...w.hr, aadhaarCardUrl: url, aadhaarCardName: name, hasAadhaarDoc } } : w
          );
        }
        return { workerId: cleanId, aadhaarCardUrl: url, aadhaarCardName: name, hasAadhaarDoc };
      }
    } catch (err) {
      console.warn('[Microsoft Fabric] On-demand Aadhaar doc fetch notice:', err.message);
    }
  }
  return { workerId: cleanId, aadhaarCardUrl: cachedUrl, aadhaarCardName: cachedName, hasAadhaarDoc: Boolean(cachedUrl) };
};

const WORKER_SELECT_COLUMNS_SQL = `
  w.id, w.assignedWorkerId, w.stage, w.status, w.fullName, w.contractorName, w.trade, w.mobileNumber, w.createdAt, w.updatedAt, w.completedAt,
  hr.fatherHusbandName, hr.dob, hr.age, hr.gender, hr.idProofType, hr.idProofRef, hr.contractorCode, hr.locationCode, hr.locationName, hr.contractorLicense, hr.address, hr.workingLocation, hr.activity, hr.emergencyPerson, hr.emergencyRelationship, hr.emergencyMobile, COALESCE(DATALENGTH(hr.photo), 0) AS photoBytes, COALESCE(DATALENGTH(hr.aadhaarCardUrl), 0) AS aadhaarDocBytes, hr.aadhaarCardName, hr.tokenNumber, hr.registeredAt, hr.formLanguage, hr.declarationAccepted, hr.submittedByRole, hr.submittedBy, hr.submittedByEmail, hr.submittedAt, hr.hrReviewedBy, hr.hrReviewedAt, hr.cwmsSite, hr.deptCode, hr.designationCode, hr.areaCode, hr.categoryCode, hr.divisionCode, hr.esicNo, hr.uanNo, hr.functionCode, hr.leaveGroup, hr.emailId, hr.cwmsEnteredBy, hr.cwmsEnteredAt,
  m.bloodGroup, m.heightCm, m.weightKg, m.bmi, m.bmiCategory, m.bpSystolic, m.bpDiastolic, m.spo2, m.pulseRate, m.respirationRate, m.rbs, m.alcoholTest, m.visionTest, m.hearingTest, m.vertigoTest, m.existingIllness, m.fitnessStatus, m.examinerName, m.remarks AS medicalRemarks, m.examinedAt, m.followUpDays, m.followUpDate, m.followUpNotified, m.medicalHistoryJson,
  s.briefingDone, s.topicsCovered, s.ppeIssued, s.ppeNotes, s.safetyOfficerName, s.safetyDate, s.inductedAt,
  it.faceBiometricRegistered, it.cwmsRegistered, it.campusMasterUploaded, it.undertakingAccepted, it.itAdminSignature, it.itDate, it.cwmsSyncStatus, it.cwmsSyncedAt, it.cwmsLastMessage, it.cwmsLastResponseJson, it.enrolledAt,
  c.campName, c.blockNo, c.roomNo, c.bedNo, c.gatePassActive, c.allocatedBy, c.allocationDate, c.allocatedAt, c.contractorSupervisor, c.supervisorMobile
`;

const WORKER_JOIN_TABLES_SQL = `
  FROM dbo.WorkersMaster w
  LEFT JOIN dbo.WorkerHRData hr ON w.id = hr.workerId
  LEFT JOIN dbo.WorkerMedicalVitals m ON w.id = m.workerId
  LEFT JOIN dbo.WorkerSafetyInduction s ON w.id = s.workerId
  LEFT JOIN dbo.WorkerITBiometrics it ON w.id = it.workerId
  LEFT JOIN dbo.WorkerCampAllocation c ON w.id = c.workerId
`;

export const mapWorkerSqlRow = (row, resolvedPhoto = '', resolvedAadhaarUrl = '', transferHistory = []) => {
  let parsedMedicalHistory = [];
  try {
    if (row.medicalHistoryJson) {
      const p = JSON.parse(row.medicalHistoryJson);
      if (Array.isArray(p)) parsedMedicalHistory = p;
    }
  } catch (e) { }

  const expectedBytes = Number(row.photoBytes || 0);
  const expectedAadhaarBytes = Number(row.aadhaarDocBytes || 0);
  const hasAadhaarDoc = expectedAadhaarBytes > 0 || Boolean(resolvedAadhaarUrl);
  const safeTransferHistory = Array.isArray(transferHistory) ? transferHistory : [];
  const mapped = {
    id: row.id,
    assignedWorkerId: row.assignedWorkerId || '',
    stage: row.stage,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    completedAt: row.completedAt || (row.stage === 7 ? (row.allocatedAt || row.updatedAt || null) : null),
    hasPhoto: expectedBytes > 0,
    hasAadhaarDoc,
    ...(safeTransferHistory.length > 0 ? { transferHistory: safeTransferHistory, lastTransfer: safeTransferHistory[0] } : {}),
    stageTimestamps: {
      hrAt: row.hrReviewedAt || row.registeredAt || row.createdAt || null,
      submittedAt: row.submittedAt || null,
      hrReviewedAt: row.hrReviewedAt || null,
      medicalAt: row.examinedAt || null,
      safetyAt: row.inductedAt || null,
      cwmsAt: row.cwmsEnteredAt || null,
      itAt: row.enrolledAt || null,
      campAt: row.allocatedAt || null
    },
    hr: {
      fullName: row.fullName || 'Unnamed Candidate',
      fatherHusbandName: row.fatherHusbandName || '',
      dob: row.dob || '',
      age: row.age,
      gender: row.gender || '',
      mobileNumber: row.mobileNumber || '',
      idProofType: row.idProofType || '',
      idProofRef: row.idProofRef || '',
      contractorName: row.contractorName || '',
      contractorCode: row.contractorCode || '',
      locationCode: row.locationCode || '15',
      locationName: row.locationName || '',
      contractorLicense: row.contractorLicense || '',
      trade: row.trade || '',
      address: row.address || '',
      workingLocation: row.workingLocation || '',
      activity: row.activity || '',
      emergencyPerson: row.emergencyPerson || '',
      emergencyRelationship: row.emergencyRelationship || '',
      emergencyMobile: row.emergencyMobile || '',
      photo: resolvedPhoto,
      hasPhoto: expectedBytes > 0,
      aadhaarCardUrl: resolvedAadhaarUrl,
      aadhaarCardName: row.aadhaarCardName || '',
      hasAadhaarDoc,
      tokenNumber: row.tokenNumber || '',
      formLanguage: row.formLanguage || 'EN_HI',
      declarationAccepted: row.declarationAccepted === null || row.declarationAccepted === undefined ? true : Boolean(row.declarationAccepted),
      submittedByRole: row.submittedByRole || '',
      submittedBy: row.submittedBy || '',
      submittedByEmail: row.submittedByEmail || '',
      submittedAt: row.submittedAt || '',
      hrReviewedBy: row.hrReviewedBy || '',
      hrReviewedAt: row.hrReviewedAt || '',
      cwmsSite: row.cwmsSite || '',
      deptCode: row.deptCode || '',
      designationCode: row.designationCode || '',
      areaCode: row.areaCode || '601',
      categoryCode: row.categoryCode || '',
      divisionCode: row.divisionCode || '',
      esicNo: row.esicNo || '',
      uanNo: row.uanNo || '',
      functionCode: row.functionCode || '',
      leaveGroup: row.leaveGroup || '',
      emailId: row.emailId || '',
      cwmsEnteredBy: row.cwmsEnteredBy || '',
      cwmsEnteredAt: row.cwmsEnteredAt || ''
    },
    cwms: (row.cwmsEnteredAt || (row.cwmsSite && row.deptCode && row.designationCode)) ? {
      cwmsSite: row.cwmsSite || '',
      deptCode: row.deptCode || '',
      designationCode: row.designationCode || '',
      areaCode: row.areaCode || '601',
      categoryCode: row.categoryCode || '',
      divisionCode: row.divisionCode || '',
      enteredBy: row.cwmsEnteredBy || '',
      submittedAt: row.cwmsEnteredAt || null
    } : null,
    medical: (row.bloodGroup || row.fitnessStatus || row.examinerName || parsedMedicalHistory.length > 0) ? {
      bloodGroup: row.bloodGroup,
      heightCm: row.heightCm,
      weightKg: row.weightKg,
      bmi: row.bmi,
      bmiCategory: row.bmiCategory,
      bpSystolic: row.bpSystolic,
      bpDiastolic: row.bpDiastolic,
      spo2: row.spo2,
      pulseRate: row.pulseRate,
      respirationRate: row.respirationRate,
      rbs: row.rbs,
      alcoholTest: row.alcoholTest,
      visionTest: row.visionTest,
      hearingTest: row.hearingTest,
      vertigoTest: row.vertigoTest,
      existingIllness: row.existingIllness,
      fitnessStatus: row.fitnessStatus,
      examinerName: row.examinerName,
      remarks: row.medicalRemarks,
      examinedAt: row.examinedAt || null,
      followUpDays: row.followUpDays || null,
      followUpDate: row.followUpDate || '',
      followUpNotified: Boolean(row.followUpNotified),
      history: parsedMedicalHistory
    } : null,
    safety: (row.briefingDone !== null || row.safetyOfficerName) ? {
      briefingDone: !!row.briefingDone,
      topicsCovered: row.topicsCovered ? row.topicsCovered.split(' | ') : [],
      ppeIssued: row.ppeIssued ? row.ppeIssued.split(' | ') : [],
      ppeNotes: row.ppeNotes || '',
      safetyOfficerName: row.safetyOfficerName || '',
      safetyDate: row.safetyDate || '',
      inductedAt: row.inductedAt || null
    } : null,
    it: (row.faceBiometricRegistered !== null || row.itAdminSignature || row.cwmsSyncStatus || row.enrolledAt || row.itDate) ? {
      faceBiometricRegistered: !!row.faceBiometricRegistered,
      cwmsRegistered: !!row.cwmsRegistered,
      campusMasterUploaded: !!row.campusMasterUploaded,
      undertakingAccepted: !!row.undertakingAccepted,
      assignedWorkerId: row.assignedWorkerId,
      itAdminSignature: row.itAdminSignature || '',
      itDate: row.itDate || '',
      cwmsSyncStatus: row.cwmsSyncStatus || (row.cwmsRegistered ? 'SYNCED' : ''),
      cwmsSyncedAt: row.cwmsSyncedAt || null,
      cwmsLastMessage: row.cwmsLastMessage || '',
      cwmsLastResponse: (() => {
        if (!row.cwmsLastResponseJson) return null;
        try { return JSON.parse(row.cwmsLastResponseJson); } catch { return null; }
      })(),
      enrolledAt: row.enrolledAt || null
    } : null,
    camp: (row.campName || row.roomNo) ? {
      campName: row.campName,
      blockNumber: row.blockNo,
      roomNumber: row.roomNo,
      bedNumber: row.bedNo,
      gatePassActive: !!row.gatePassActive,
      allocatedBy: row.allocatedBy || '',
      allocationDate: row.allocationDate || '',
      contractorSupervisor: row.contractorSupervisor || '',
      supervisorMobile: row.supervisorMobile || '',
      allocatedAt: row.allocatedAt || null
    } : null
  };

  const resolved = resolveEffectiveStageAndStatus(mapped);
  return {
    ...mapped,
    stage: resolved.stage,
    status: resolved.status,
    completedAt: resolved.completedAt
  };
};

export const dbGetWorkerById = async (workerId) => {
  const cleanId = String(workerId || '').trim();
  if (!cleanId) return null;

  await connectToFabricFast(2000);
  if (pool && pool.connected) {
    try {
      const res = await pool.request()
        .input('id', sql.VarChar(50), clipStr(cleanId, 50))
        .query(`SELECT ${WORKER_SELECT_COLUMNS_SQL} ${WORKER_JOIN_TABLES_SQL} WHERE w.id = @id;`);
      const row = res?.recordset?.[0];
      if (row) {
        const cachedRec = (workersMemoryCache || fallbackWorkersCache || []).find(w => w?.id === cleanId);
        let transferHistory = Array.isArray(cachedRec?.transferHistory) ? cachedRec.transferHistory : [];
        try {
          const trRes = await pool.request()
            .input('id', sql.VarChar(50), clipStr(cleanId, 50))
            .query('SELECT * FROM dbo.WorkerTransferHistory WHERE workerId = @id ORDER BY transferredAt DESC;');
          transferHistory = mergeTransferHistories((trRes?.recordset || []).map(mapTransferSqlRow), transferHistory);
        } catch (trErr) {
          console.warn('[Microsoft Fabric] dbGetWorkerById transfer history notice:', trErr.message);
        }
        const mapped = mapWorkerSqlRow(
          row,
          String(cachedRec?.hr?.photo || cachedRec?.photo || ''),
          String(cachedRec?.hr?.aadhaarCardUrl || ''),
          transferHistory
        );
        if (mapped.hasPhoto && !mapped.hr.photo) {
          const ph = await dbGetWorkerPhotos([cleanId]);
          if (ph[cleanId]) {
            mapped.hr.photo = ph[cleanId];
          }
        }
        return mapped;
      }
    } catch (err) {
      console.warn('[Microsoft Fabric] dbGetWorkerById notice, checking local cache:', err.message);
    }
  }
  const source = (Array.isArray(workersMemoryCache) && workersMemoryCache.length > 0)
    ? workersMemoryCache
    : (fallbackWorkersCache || []);
  return source.find(w => w?.id === cleanId) || null;
};

export const dbGetDueMedicalFollowUpWorkers = async (todayIsoDate) => {
  await connectToFabricFast(2000);
  if (pool && pool.connected) {
    try {
      const res = await pool.request()
        .input('today', sql.VarChar(50), clipStr(todayIsoDate, 50))
        .query(`
          SELECT ${WORKER_SELECT_COLUMNS_SQL}
          ${WORKER_JOIN_TABLES_SQL}
          WHERE m.fitnessStatus = 'FIT_WITH_FOLLOW_UP'
            AND COALESCE(m.followUpNotified, 0) = 0
            AND m.followUpDate IS NOT NULL
            AND LTRIM(RTRIM(m.followUpDate)) <> ''
            AND m.followUpDate <= @today;
        `);
      return (res?.recordset || []).map(row => mapWorkerSqlRow(row, ''));
    } catch (err) {
      console.warn('[Microsoft Fabric] dbGetDueMedicalFollowUpWorkers notice:', err.message);
    }
  }
  return (fallbackWorkersCache || []).filter(w =>
    w?.medical?.fitnessStatus === 'FIT_WITH_FOLLOW_UP' &&
    w?.medical?.followUpDate &&
    !w?.medical?.followUpNotified &&
    String(w.medical.followUpDate) <= String(todayIsoDate)
  );
};

/**
 * Fast snapshot of all workers from memory/fallback cache without forcing a WAN Fabric round-trip.
 * Used by write-path ID/duplicate checks to keep lock hold times under a few milliseconds.
 */
export const dbGetWorkersSnapshot = async () => {
  if (Array.isArray(workersMemoryCache) && workersMemoryCache.length > 0) {
    return workersMemoryCache;
  }
  if (Array.isArray(fallbackWorkersCache) && fallbackWorkersCache.length > 0) {
    return fallbackWorkersCache;
  }
  return await dbGetAllWorkers();
};

/**
 * Retrieve all workers (Live Fabric with watermark/byte-length photo cache, or Fallback)
 */
export const dbGetAllWorkers = async () => {
  const nowMs = Date.now();
  if (
    !workersCacheDirty &&
    Array.isArray(workersMemoryCache) &&
    workersMemoryCache.length > 0 &&
    (nowMs - workersCacheVerifiedAt) < 10000
  ) {
    return workersMemoryCache;
  }

  if (workersReadInFlightPromise) {
    return await workersReadInFlightPromise;
  }

  workersReadInFlightPromise = (async () => {
    if (!pool || !pool.connected) {
      if (Array.isArray(fallbackWorkersCache) && fallbackWorkersCache.length > 0) {
        await connectToFabricFast(2000);
      } else {
        await connectToFabricFast(4000);
      }
    }

    if (pool && pool.connected) {
      // Flush any _fabricPendingSync backlog asynchronously so HTTP reads/registrations never stall on background sync
      schedulePendingSyncFlush(20000);

      const query = `
        SELECT ${WORKER_SELECT_COLUMNS_SQL}
        ${WORKER_JOIN_TABLES_SQL}
        ORDER BY w.createdAt DESC
      `;

      try {
        const readStartedAt = Date.now();
        const currentWatermark = await fetchFabricWorkersWatermark(pool).catch(() => null);
        const hasPendingLocal = (fallbackWorkersCache || []).some(w => w && w._fabricPendingSync);
        if (
          !workersCacheDirty &&
          currentWatermark &&
          currentWatermark === workersWatermarkCache &&
          !hasPendingLocal &&
          workersLastMutationAt <= readStartedAt &&
          Array.isArray(workersMemoryCache) &&
          workersMemoryCache.length > 0
        ) {
          workersCacheVerifiedAt = Date.now();
          return workersMemoryCache;
        }

        let result;
        try {
          result = await pool.request().query(query);
        } catch (qErr) {
          if (String(qErr.message || '').includes('Invalid column') || String(qErr.message || '').includes('Invalid object')) {
            await ensureFabricSchema(pool, true);
            result = await pool.request().query(query);
          } else {
            throw qErr;
          }
        }

        const transfersByWorkerId = new Map();
        try {
          const trRes = await pool.request().query('SELECT * FROM dbo.WorkerTransferHistory ORDER BY transferredAt DESC;');
          for (const trRow of trRes?.recordset || []) {
            const tr = mapTransferSqlRow(trRow);
            if (!tr.workerId) continue;
            if (!transfersByWorkerId.has(tr.workerId)) transfersByWorkerId.set(tr.workerId, []);
            transfersByWorkerId.get(tr.workerId).push(tr);
          }
        } catch (trErr) {
          console.warn('[Microsoft Fabric] WorkerTransferHistory read notice:', trErr.message);
        }

        const cachedList = Array.isArray(workersMemoryCache) && workersMemoryCache.length > 0
          ? workersMemoryCache
          : (Array.isArray(fallbackWorkersCache) ? fallbackWorkersCache : []);
        const localCachedById = new Map(cachedList.filter(Boolean).map(w => [w.id, w]));
        const idsNeedingPhoto = [];

        const prelimRecords = result.recordset.map(row => {
          const cachedRec = localCachedById.get(row.id);
          const cachedPhoto = String(cachedRec?.hr?.photo || cachedRec?.photo || '');
          const cachedAadhaarUrl = Number(row.aadhaarDocBytes || 0) > 0 ? String(cachedRec?.hr?.aadhaarCardUrl || '') : '';
          const expectedBytes = Number(row.photoBytes || 0);
          let resolvedPhoto = '';
          if (expectedBytes > 0) {
            const cachedBytes = cachedPhoto ? Buffer.byteLength(cachedPhoto, 'utf8') : 0;
            if (cachedPhoto && cachedBytes === expectedBytes && cachedRec?.updatedAt === row.updatedAt) {
              resolvedPhoto = cachedPhoto;
            } else {
              idsNeedingPhoto.push(row.id);
            }
          }
          const combinedTransfers = mergeTransferHistories(
            transfersByWorkerId.get(row.id) || [],
            cachedRec?.transferHistory || []
          );
          return mapWorkerSqlRow(row, resolvedPhoto, cachedAadhaarUrl, combinedTransfers);
        });

        let hydratedPhotos = new Map();
        if (idsNeedingPhoto.length > 0) {
          hydratedPhotos = await fetchWorkerPhotosBatch(pool, idsNeedingPhoto).catch(() => new Map());
        }

        const records = prelimRecords.map(r => {
          const fetchedPhoto = hydratedPhotos.get(r.id);
          if (fetchedPhoto !== undefined) {
            return {
              ...r,
              hasPhoto: Boolean(fetchedPhoto),
              hr: { ...r.hr, photo: fetchedPhoto, hasPhoto: Boolean(fetchedPhoto) }
            };
          }
          return r;
        });

        // Preserve any locally-held records missing from Fabric or strictly newer in local cache (plus photos), so Fabric reads never wipe local data
        const localList = Array.isArray(fallbackWorkersCache) ? fallbackWorkersCache.filter(Boolean) : [];
        const localById = new Map(localList.map(w => [w.id, w]));
        const mergedById = new Map(records.map(r => {
          const localRec = localById.get(r.id);
          const localPhoto = localRec?.hr?.photo || localRec?.photo || '';
          const localAadhaar = localRec?.hr?.aadhaarCardUrl || '';
          const combinedTransfers = mergeTransferHistories(r.transferHistory, localRec?.transferHistory);
          const nextHasAadhaar = Boolean(r.hasAadhaarDoc || localRec?.hasAadhaarDoc || localAadhaar);
          const mergedRecord = {
            ...r,
            hasAadhaarDoc: nextHasAadhaar,
            ...(combinedTransfers.length > 0 ? { transferHistory: combinedTransfers, lastTransfer: combinedTransfers[0] } : {}),
            hr: {
              ...r.hr,
              photo: (!r.hr?.photo && r.hasPhoto && localPhoto) ? localPhoto : r.hr?.photo,
              hasPhoto: Boolean(r.hasPhoto || localPhoto),
              aadhaarCardUrl: r.hr?.aadhaarCardUrl || (nextHasAadhaar ? localAadhaar : ''),
              aadhaarCardName: r.hr?.aadhaarCardName || localRec?.hr?.aadhaarCardName || '',
              hasAadhaarDoc: nextHasAadhaar
            }
          };
          return [r.id, mergedRecord];
        }));
        localList.forEach(localRec => {
          const existing = mergedById.get(localRec.id);
          if (!existing) {
            const resolved = resolveEffectiveStageAndStatus(localRec);
            mergedById.set(localRec.id, { ...localRec, ...resolved, _fabricPendingSync: true });
            return;
          }
          const liveLocal = (fallbackWorkersCache || []).find(w => w?.id === localRec.id);
          const stillPending = Boolean(liveLocal ? liveLocal._fabricPendingSync : localRec._fabricPendingSync);
          const localUpdatedMs = toTimeMs(localRec.updatedAt);
          const fabricUpdatedMs = toTimeMs(existing.updatedAt);
          // Any strictly newer local mutation (including already-flushed writes that raced an in-flight Fabric read) must beat the stale Fabric snapshot
          const isStrictlyNewerLocal = localUpdatedMs > fabricUpdatedMs;
          const isPendingNewer = stillPending && (
            localUpdatedMs >= fabricUpdatedMs ||
            Number(localRec.stage || 0) > Number(existing.stage || 0)
          );
          const hasNewerLocalStage = localUpdatedMs >= fabricUpdatedMs && (
            Number(localRec.stage || 0) > Number(existing.stage || 0) ||
            (!existing.it && Boolean(localRec.it)) ||
            (!existing.cwms && Boolean(localRec.cwms)) ||
            (!existing.camp && Boolean(localRec.camp))
          );
          if (isStrictlyNewerLocal || isPendingNewer || hasNewerLocalStage) {
            const resolved = resolveEffectiveStageAndStatus({
              ...existing,
              ...localRec,
              hr: { ...existing.hr, ...localRec.hr, photo: localRec.hr?.photo || existing.hr?.photo || '' },
              medical: localRec.medical || existing.medical,
              safety: localRec.safety || existing.safety,
              cwms: localRec.cwms || existing.cwms,
              it: localRec.it || existing.it,
              camp: localRec.camp || existing.camp
            });
            const nextMerged = {
              ...existing,
              ...localRec,
              ...resolved,
              hr: { ...existing.hr, ...localRec.hr, photo: localRec.hr?.photo || existing.hr?.photo || '' },
              medical: localRec.medical || existing.medical,
              safety: localRec.safety || existing.safety,
              cwms: localRec.cwms || existing.cwms,
              it: localRec.it || existing.it,
              camp: localRec.camp || existing.camp
            };
            if (stillPending) {
              nextMerged._fabricPendingSync = true;
            } else {
              delete nextMerged._fabricPendingSync;
            }
            mergedById.set(localRec.id, nextMerged);
          }
        });
        const finalRecords = Array.from(mergedById.values()).sort(
          (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
        );

        const mutatedDuringRead = workersLastMutationAt > readStartedAt;
        const changedFromFallback = finalRecords.length !== fallbackWorkersCache.length || idsNeedingPhoto.length > 0 || currentWatermark !== workersWatermarkCache || workersCacheDirty;
        fallbackWorkersCache = finalRecords;
        workersMemoryCache = finalRecords;
        workersWatermarkCache = mutatedDuringRead ? null : currentWatermark;
        workersCacheVerifiedAt = mutatedDuringRead ? 0 : Date.now();
        workersCacheDirty = mutatedDuringRead;
        if (changedFromFallback) {
          saveJsonStore(WORKERS_STORE_PATH, finalRecords);
        }
        return finalRecords;
      } catch (err) {
        if (isTokenOrAuthFailure(err?.message)) {
          liveAccessToken = null;
          tokenExpiresAt = 0;
          pool = null;
        }
        console.error('[Microsoft Fabric] Query error in dbGetAllWorkers, using fallback:', err.message);
      }
    }

    const resolvedFallback = (fallbackWorkersCache || []).map(w => ({ ...w, ...resolveEffectiveStageAndStatus(w) }));
    workersMemoryCache = resolvedFallback;
    workersCacheVerifiedAt = Date.now();
    workersCacheDirty = false;
    return resolvedFallback;
  })();

  try {
    return await workersReadInFlightPromise;
  } finally {
    workersReadInFlightPromise = null;
  }
};

/**
 * Synchronously reserve an HR worker in the in-memory & local store before async Fabric write.
 */
export const dbReserveWorkerHR = (workerRecord, isPendingSync = true) => {
  upsertFallbackWorker(workerRecord.id, workerRecord, Boolean(isPendingSync));
  return workerRecord;
};

/**
 * Register a new worker (Step 1: HR)
 */
export const dbRegisterWorkerHR = async (newWorker, { skipUnchangedMedia = false, fastReturnTimeoutMs = 0 } = {}) => {
  const now = new Date().toISOString();
  const clearAadhaar = Boolean(newWorker.hr?.clearAadhaarDoc);
  const fabricPhoto = skipUnchangedMedia ? '' : (newWorker.hr?.photo || '');
  const fabricAadhaarUrl = clearAadhaar ? '' : (skipUnchangedMedia ? '' : (newWorker.hr?.aadhaarCardUrl || ''));
  const fabricAadhaarName = clearAadhaar ? '' : clipStr(newWorker.hr?.aadhaarCardName, 200);

  if (fastReturnTimeoutMs > 0) {
    upsertFallbackWorker(newWorker.id, newWorker, true);
  }

  const executeFabricWrite = () => withWorkerSqlWriteLock(newWorker.id, () => runFabricWriteWithRetry(`Register HR ${newWorker.id}`, async (targetPool) => {
    const request = new sql.Request(targetPool);
    await request
      .input('id', sql.VarChar(50), clipStr(newWorker.id, 50))
      .input('assignedWorkerId', sql.VarChar(50), clipStr(newWorker.assignedWorkerId, 50))
      .input('stage', sql.Int, Number(newWorker.stage) || 2)
      .input('status', sql.VarChar(50), clipStr(newWorker.status || 'IN_PROGRESS', 50))
      .input('fullName', sql.VarChar(200), clipStr(newWorker.hr.fullName, 200))
      .input('contractorName', sql.VarChar(200), clipStr(newWorker.hr.contractorName, 200))
      .input('trade', sql.VarChar(100), clipStr(newWorker.hr.trade, 100))
      .input('mobileNumber', sql.VarChar(20), clipStr(newWorker.hr.mobileNumber, 20))
      .input('createdAt', sql.VarChar(50), clipStr(newWorker.createdAt || now, 50))
      .input('updatedAt', sql.VarChar(50), clipStr(newWorker.updatedAt || now, 50))
      .input('fatherHusbandName', sql.VarChar(200), clipStr(newWorker.hr.fatherHusbandName, 200))
      .input('dob', sql.VarChar(50), clipStr(newWorker.hr.dob, 50))
      .input('age', sql.Int, parseInt(newWorker.hr.age, 10) || null)
      .input('gender', sql.VarChar(10), clipStr(newWorker.hr.gender, 10))
      .input('idProofType', sql.VarChar(100), clipStr(newWorker.hr.idProofType, 100))
      .input('idProofRef', sql.VarChar(100), clipStr(newWorker.hr.idProofRef, 100))
      .input('contractorCode', sql.VarChar(50), clipStr(newWorker.hr.contractorCode, 50))
      .input('locationCode', sql.VarChar(20), clipStr(newWorker.hr.locationCode || '15', 20))
      .input('locationName', sql.VarChar(200), clipStr(newWorker.hr.locationName, 200))
      .input('contractorLicense', sql.VarChar(100), clipStr(newWorker.hr.contractorLicense, 100))
      .input('address', sql.VarChar(500), clipStr(newWorker.hr.address, 500))
      .input('workingLocation', sql.VarChar(250), clipStr(newWorker.hr.workingLocation, 250))
      .input('activity', sql.VarChar(200), clipStr(newWorker.hr.activity, 200))
      .input('emergencyPerson', sql.VarChar(200), clipStr(newWorker.hr.emergencyPerson, 200))
      .input('emergencyRelationship', sql.VarChar(100), clipStr(newWorker.hr.emergencyRelationship, 100))
      .input('emergencyMobile', sql.VarChar(20), clipStr(newWorker.hr.emergencyMobile, 20))
      .input('photo', sql.VarChar(sql.MAX), fabricPhoto)
      .input('aadhaarCardUrl', sql.VarChar(sql.MAX), fabricAadhaarUrl)
      .input('aadhaarCardName', sql.VarChar(200), fabricAadhaarName)
      .input('clearAadhaarDoc', sql.Bit, clearAadhaar ? 1 : 0)
      .input('tokenNumber', sql.VarChar(50), clipStr(newWorker.hr.tokenNumber, 50))
      .input('formLanguage', sql.VarChar(30), clipStr(newWorker.hr.formLanguage || 'EN_HI', 30))
      .input('declarationAccepted', sql.Bit, newWorker.hr.declarationAccepted === false ? 0 : 1)
      .input('submittedByRole', sql.VarChar(30), clipStr(newWorker.hr.submittedByRole, 30))
      .input('submittedBy', sql.VarChar(200), clipStr(newWorker.hr.submittedBy, 200))
      .input('submittedByEmail', sql.VarChar(200), clipStr(newWorker.hr.submittedByEmail, 200))
      .input('submittedAt', sql.VarChar(50), clipStr(newWorker.hr.submittedAt, 50))
      .input('hrReviewedBy', sql.VarChar(200), clipStr(newWorker.hr.hrReviewedBy, 200))
      .input('hrReviewedAt', sql.VarChar(50), clipStr(newWorker.hr.hrReviewedAt, 50))
      .input('cwmsSite', sql.VarChar(20), clipStr(newWorker.hr.cwmsSite, 20))
      .input('deptCode', sql.VarChar(30), clipStr(newWorker.hr.deptCode, 30))
      .input('designationCode', sql.VarChar(30), clipStr(newWorker.hr.designationCode, 30))
      .input('areaCode', sql.VarChar(30), clipStr(newWorker.hr.areaCode || '601', 30))
      .input('categoryCode', sql.VarChar(30), clipStr(newWorker.hr.categoryCode, 30))
      .input('divisionCode', sql.VarChar(30), clipStr(newWorker.hr.divisionCode, 30))
      .input('esicNo', sql.VarChar(50), clipStr(newWorker.hr.esicNo, 50))
      .input('uanNo', sql.VarChar(50), clipStr(newWorker.hr.uanNo, 50))
      .input('functionCode', sql.VarChar(50), clipStr(newWorker.hr.functionCode, 50))
      .input('leaveGroup', sql.VarChar(50), clipStr(newWorker.hr.leaveGroup, 50))
      .input('emailId', sql.VarChar(200), clipStr(newWorker.hr.emailId, 200))
      .query(`
        BEGIN TRY
          BEGIN TRANSACTION;
          IF NOT EXISTS (SELECT 1 FROM dbo.WorkersMaster WITH (UPDLOCK, HOLDLOCK) WHERE id = @id)
          BEGIN
            INSERT INTO dbo.WorkersMaster (id, assignedWorkerId, stage, status, fullName, contractorName, trade, mobileNumber, createdAt, updatedAt)
            VALUES (@id, @assignedWorkerId, @stage, @status, @fullName, @contractorName, @trade, @mobileNumber, @createdAt, @updatedAt);
          END
          ELSE
          BEGIN
            UPDATE dbo.WorkersMaster 
            SET assignedWorkerId = @assignedWorkerId,
                stage = CASE WHEN @stage <= 2 AND stage > @stage THEN stage ELSE @stage END,
                status = CASE WHEN @stage <= 2 AND stage > @stage THEN status ELSE @status END,
                fullName = @fullName, contractorName = @contractorName, trade = @trade, mobileNumber = @mobileNumber, updatedAt = @updatedAt
            WHERE id = @id;
          END;

          IF NOT EXISTS (SELECT 1 FROM dbo.WorkerHRData WITH (UPDLOCK, HOLDLOCK) WHERE workerId = @id)
          BEGIN
            INSERT INTO dbo.WorkerHRData (workerId, fullName, fatherHusbandName, dob, age, gender, mobileNumber, idProofType, idProofRef, contractorName, contractorCode, locationCode, locationName, contractorLicense, address, workingLocation, activity, emergencyPerson, emergencyRelationship, emergencyMobile, photo, aadhaarCardUrl, aadhaarCardName, tokenNumber, registeredAt, formLanguage, declarationAccepted, submittedByRole, submittedBy, submittedByEmail, submittedAt, hrReviewedBy, hrReviewedAt, cwmsSite, deptCode, designationCode, areaCode, categoryCode, divisionCode, esicNo, uanNo, functionCode, leaveGroup, emailId)
            VALUES (@id, @fullName, @fatherHusbandName, @dob, @age, @gender, @mobileNumber, @idProofType, @idProofRef, @contractorName, @contractorCode, @locationCode, @locationName, @contractorLicense, @address, @workingLocation, @activity, @emergencyPerson, @emergencyRelationship, @emergencyMobile, @photo, @aadhaarCardUrl, @aadhaarCardName, @tokenNumber, @createdAt, @formLanguage, @declarationAccepted, @submittedByRole, @submittedBy, @submittedByEmail, @submittedAt, @hrReviewedBy, @hrReviewedAt, @cwmsSite, @deptCode, @designationCode, @areaCode, @categoryCode, @divisionCode, @esicNo, @uanNo, @functionCode, @leaveGroup, @emailId);
          END
          ELSE
          BEGIN
            UPDATE dbo.WorkerHRData
            SET fullName = @fullName, fatherHusbandName = @fatherHusbandName, dob = @dob, age = @age, gender = @gender, mobileNumber = @mobileNumber, idProofType = @idProofType, idProofRef = @idProofRef, contractorName = @contractorName, contractorCode = @contractorCode, locationCode = @locationCode, locationName = @locationName, contractorLicense = @contractorLicense, address = @address, workingLocation = @workingLocation, activity = @activity, emergencyPerson = @emergencyPerson, emergencyRelationship = @emergencyRelationship, emergencyMobile = @emergencyMobile, photo = COALESCE(NULLIF(@photo, ''), photo), aadhaarCardUrl = CASE WHEN @clearAadhaarDoc = 1 THEN '' ELSE COALESCE(NULLIF(@aadhaarCardUrl, ''), aadhaarCardUrl) END, aadhaarCardName = CASE WHEN @clearAadhaarDoc = 1 THEN '' ELSE COALESCE(NULLIF(@aadhaarCardName, ''), aadhaarCardName) END, tokenNumber = @tokenNumber, formLanguage = @formLanguage, declarationAccepted = @declarationAccepted, submittedByRole = COALESCE(NULLIF(@submittedByRole, ''), submittedByRole), submittedBy = COALESCE(NULLIF(@submittedBy, ''), submittedBy), submittedByEmail = COALESCE(NULLIF(@submittedByEmail, ''), submittedByEmail), submittedAt = COALESCE(NULLIF(@submittedAt, ''), submittedAt), hrReviewedBy = COALESCE(NULLIF(@hrReviewedBy, ''), hrReviewedBy), hrReviewedAt = COALESCE(NULLIF(@hrReviewedAt, ''), hrReviewedAt), cwmsSite = @cwmsSite, deptCode = @deptCode, designationCode = @designationCode, areaCode = @areaCode, categoryCode = @categoryCode, divisionCode = @divisionCode, esicNo = @esicNo, uanNo = @uanNo, functionCode = @functionCode, leaveGroup = @leaveGroup, emailId = @emailId
            WHERE workerId = @id;
          END;
          COMMIT TRANSACTION;
        END TRY
        BEGIN CATCH
          IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
          THROW;
        END CATCH;
      `);
    console.log(`[Microsoft Fabric] Live Insert: Worker ${newWorker.id} saved in Fabric SQL database.`);
  }));

  if (fastReturnTimeoutMs > 0) {
    let timedOut = false;
    const writePromise = executeFabricWrite()
      .then((ok) => {
        const liveLocal = (fallbackWorkersCache || []).find(w => w?.id === newWorker.id);
        if (ok) {
          // Preserve any newer local stage progression (e.g., Medical) when slow Fabric HR write finishes
          const safePatch = (liveLocal && Number(liveLocal.stage || 0) > Number(newWorker.stage || 0))
            ? { id: newWorker.id }
            : newWorker;
          upsertFallbackWorker(newWorker.id, safePatch, false);
        } else {
          schedulePendingSyncFlush(5000);
        }
        return ok;
      })
      .catch(() => {
        schedulePendingSyncFlush(5000);
        return false;
      });

    let timerId = null;
    const raceWinner = await Promise.race([
      writePromise.then((ok) => ({ settled: true, ok })),
      new Promise((resolve) => {
        timerId = setTimeout(() => {
          timedOut = true;
          resolve({ settled: false, ok: false });
        }, fastReturnTimeoutMs);
        timerId.unref?.();
      })
    ]);
    if (timerId) clearTimeout(timerId);

    const latestRec = (fallbackWorkersCache || []).find(w => w?.id === newWorker.id) || newWorker;
    if (!timedOut && raceWinner.settled) {
      return attachFabricSavedFlag(latestRec, Boolean(raceWinner.ok));
    }
    return attachFabricSavedFlag({ ...latestRec, _fabricPendingSync: true }, false);
  }

  const fabricSaved = await executeFabricWrite();

  // Keep fallback cache synced and preserve _fabricPendingSync if Fabric write failed
  upsertFallbackWorker(newWorker.id, newWorker, !fabricSaved);
  return attachFabricSavedFlag(newWorker, fabricSaved);
};

/**
 * Update Worker Photograph (Direct live update to Fabric SQL)
 */
export const dbUpdateWorkerPhoto = async (workerId, photoUrl) => {
  const now = new Date().toISOString();
  const fabricSaved = await runFabricWriteWithRetry(`Update Photo ${workerId}`, async (targetPool) => {
    const request = new sql.Request(targetPool);
    await request
      .input('workerId', sql.VarChar(50), clipStr(workerId, 50))
      .input('photo', sql.VarChar(sql.MAX), photoUrl || '')
      .input('updatedAt', sql.VarChar(50), now)
      .query(`
        UPDATE dbo.WorkerHRData
        SET photo = @photo
        WHERE workerId = @workerId;

        UPDATE dbo.WorkersMaster
        SET updatedAt = @updatedAt
        WHERE id = @workerId;
      `);
    console.log(`[Microsoft Fabric] Worker ${workerId} photo updated in live Fabric database.`);
  });

  fallbackWorkersCache = fallbackWorkersCache.map(w => {
    if (w.id === workerId) {
      const hasPhoto = Boolean(String(photoUrl || '').trim());
      const next = {
        ...w,
        updatedAt: now,
        hasPhoto,
        hr: { ...w.hr, photo: photoUrl, hasPhoto }
      };
      if (!fabricSaved) next._fabricPendingSync = true;
      else delete next._fabricPendingSync;
      return next;
    }
    return w;
  });
  saveJsonStore(WORKERS_STORE_PATH, fallbackWorkersCache);
  invalidateWorkersReadCache(fallbackWorkersCache);

  return { success: true, workerId, photo: photoUrl };
};

/**
 * Update Worker Aadhaar / Govt ID Document (Direct live update to Fabric SQL)
 */
export const dbUpdateWorkerAadhaarDoc = async (workerId, aadhaarCardUrl = '', aadhaarCardName = '') => {
  const now = new Date().toISOString();
  const cleanUrl = String(aadhaarCardUrl || '').trim();
  const cleanName = clipStr(aadhaarCardName, 200);
  const fabricSaved = await runFabricWriteWithRetry(`Update Aadhaar Doc ${workerId}`, async (targetPool) => {
    const request = new sql.Request(targetPool);
    await request
      .input('workerId', sql.VarChar(50), clipStr(workerId, 50))
      .input('aadhaarCardUrl', sql.VarChar(sql.MAX), cleanUrl)
      .input('aadhaarCardName', sql.VarChar(200), cleanName)
      .input('updatedAt', sql.VarChar(50), now)
      .query(`
        UPDATE dbo.WorkerHRData
        SET aadhaarCardUrl = @aadhaarCardUrl, aadhaarCardName = @aadhaarCardName
        WHERE workerId = @workerId;

        UPDATE dbo.WorkersMaster
        SET updatedAt = @updatedAt
        WHERE id = @workerId;
      `);
  });

  const hasAadhaarDoc = Boolean(cleanUrl);
  fallbackWorkersCache = fallbackWorkersCache.map(w => {
    if (w.id === workerId) {
      const next = {
        ...w,
        updatedAt: now,
        hasAadhaarDoc,
        hr: { ...w.hr, aadhaarCardUrl: cleanUrl, aadhaarCardName: cleanName, hasAadhaarDoc }
      };
      if (!fabricSaved) next._fabricPendingSync = true;
      else delete next._fabricPendingSync;
      return next;
    }
    return w;
  });
  saveJsonStore(WORKERS_STORE_PATH, fallbackWorkersCache);
  invalidateWorkersReadCache(fallbackWorkersCache);

  return { success: true, workerId, aadhaarCardUrl: cleanUrl, aadhaarCardName: cleanName, hasAadhaarDoc };
};

/**
 * Transfer worker to another contractor while retaining all stage progress, medical, safety, IT & camp records
 */
export const dbTransferWorker = async (updatedWorker, transferEntry) => {
  const now = transferEntry?.transferredAt || updatedWorker?.updatedAt || new Date().toISOString();
  const fabricSaved = await runFabricWriteWithRetry(`Transfer Worker ${updatedWorker.id}`, async (targetPool) => {
    const request = new sql.Request(targetPool);
    await request
      .input('workerId', sql.VarChar(50), clipStr(updatedWorker.id, 50))
      .input('assignedWorkerId', sql.VarChar(50), clipStr(updatedWorker.assignedWorkerId, 50))
      .input('contractorName', sql.VarChar(200), clipStr(updatedWorker.hr?.contractorName, 200))
      .input('contractorCode', sql.VarChar(50), clipStr(updatedWorker.hr?.contractorCode, 50))
      .input('contractorLicense', sql.VarChar(100), clipStr(updatedWorker.hr?.contractorLicense, 100))
      .input('locationCode', sql.VarChar(20), clipStr(updatedWorker.hr?.locationCode || '15', 20))
      .input('locationName', sql.VarChar(200), clipStr(updatedWorker.hr?.locationName, 200))
      .input('workingLocation', sql.VarChar(250), clipStr(updatedWorker.hr?.workingLocation, 250))
      .input('divisionCode', sql.VarChar(30), clipStr(updatedWorker.hr?.divisionCode, 30))
      .input('cwmsSite', sql.VarChar(20), clipStr(updatedWorker.hr?.cwmsSite, 20))
      .input('deptCode', sql.VarChar(30), clipStr(updatedWorker.hr?.deptCode, 30))
      .input('categoryCode', sql.VarChar(30), clipStr(updatedWorker.hr?.categoryCode, 30))
      .input('updatedAt', sql.VarChar(50), clipStr(now, 50))
      .query(`
        UPDATE dbo.WorkersMaster
        SET assignedWorkerId = @assignedWorkerId, contractorName = @contractorName, updatedAt = @updatedAt
        WHERE id = @workerId;

        UPDATE dbo.WorkerHRData
        SET contractorName = @contractorName,
            contractorCode = @contractorCode,
            contractorLicense = @contractorLicense,
            locationCode = @locationCode,
            locationName = @locationName,
            workingLocation = @workingLocation,
            divisionCode = @divisionCode,
            cwmsSite = @cwmsSite,
            deptCode = COALESCE(NULLIF(@deptCode, ''), deptCode),
            categoryCode = COALESCE(NULLIF(@categoryCode, ''), categoryCode)
        WHERE workerId = @workerId;

        UPDATE dbo.WorkerITBiometrics
        SET assignedWorkerId = @assignedWorkerId
        WHERE workerId = @workerId;
      `);

    await upsertTransferHistoryInFabric(targetPool, transferEntry);
    console.log(`[Microsoft Fabric] Worker Transfer persisted for ${updatedWorker.id} -> ${updatedWorker.assignedWorkerId}.`);
  });

  upsertFallbackWorker(updatedWorker.id, updatedWorker, !fabricSaved);
  return attachFabricSavedFlag(updatedWorker, fabricSaved);
};

/**
 * Update Medical Vitals (Step 2)
 */
export const dbUpdateMedical = async (workerId, medicalData, updatedWorker) => {
  const now = new Date().toISOString();
  const masterUpdatedAt = updatedWorker?.updatedAt || now;
  const examinedAt = medicalData.examinedAt || now;
  const historyJson = Array.isArray(medicalData.history) ? JSON.stringify(medicalData.history) : '[]';
  const fabricSaved = await runFabricWriteWithRetry(`Update Medical ${workerId}`, async (targetPool) => {
    const request = new sql.Request(targetPool);
    await request
      .input('workerId', sql.VarChar(50), clipStr(workerId, 50))
      .input('bloodGroup', sql.VarChar(20), clipStr(medicalData.bloodGroup, 20))
      .input('heightCm', sql.Int, Math.round(Number(medicalData.heightCm)) || null)
      .input('weightKg', sql.Int, Math.round(Number(medicalData.weightKg)) || null)
      .input('bmi', sql.VarChar(20), clipStr(medicalData.bmi, 20))
      .input('bmiCategory', sql.VarChar(50), clipStr(medicalData.bmiCategory, 50))
      .input('bpSystolic', sql.Int, parseInt(medicalData.bpSystolic, 10) || null)
      .input('bpDiastolic', sql.Int, parseInt(medicalData.bpDiastolic, 10) || null)
      .input('spo2', sql.Int, parseInt(medicalData.spo2, 10) || null)
      .input('pulseRate', sql.Int, parseInt(medicalData.pulseRate, 10) || null)
      .input('respirationRate', sql.Int, parseInt(medicalData.respirationRate, 10) || null)
      .input('rbs', sql.Int, parseInt(medicalData.rbs, 10) || null)
      .input('alcoholTest', sql.VarChar(20), clipStr(medicalData.alcoholTest, 20))
      .input('visionTest', sql.VarChar(50), clipStr(medicalData.visionTest, 50))
      .input('hearingTest', sql.VarChar(50), clipStr(medicalData.hearingTest, 50))
      .input('vertigoTest', sql.VarChar(50), clipStr(medicalData.vertigoTest, 50))
      .input('existingIllness', sql.VarChar(500), clipStr(medicalData.existingIllness, 500))
      .input('fitnessStatus', sql.VarChar(50), clipStr(medicalData.fitnessStatus, 50))
      .input('examinerName', sql.VarChar(200), clipStr(medicalData.examinerName, 200))
      .input('remarks', sql.VarChar(1000), clipStr(medicalData.remarks, 1000))
      .input('followUpDays', sql.Int, parseInt(medicalData.followUpDays, 10) || null)
      .input('followUpDate', sql.VarChar(50), clipStr(medicalData.followUpDate, 50))
      .input('followUpNotified', sql.Bit, medicalData.followUpNotified ? 1 : 0)
      .input('medicalHistoryJson', sql.VarChar(sql.MAX), historyJson)
      .input('stage', sql.Int, updatedWorker.stage)
      .input('status', sql.VarChar(50), clipStr(updatedWorker.status, 50))
      .input('assignedWorkerId', sql.VarChar(50), clipStr(updatedWorker.assignedWorkerId, 50))
      .input('fullName', sql.VarChar(200), clipStr(updatedWorker.hr?.fullName || 'Unnamed Candidate', 200))
      .input('contractorName', sql.VarChar(200), clipStr(updatedWorker.hr?.contractorName, 200))
      .input('trade', sql.VarChar(100), clipStr(updatedWorker.hr?.trade, 100))
      .input('mobileNumber', sql.VarChar(20), clipStr(updatedWorker.hr?.mobileNumber, 20))
      .input('createdAt', sql.VarChar(50), clipStr(updatedWorker.createdAt || now, 50))
      .input('updatedAt', sql.VarChar(50), examinedAt)
      .input('masterUpdatedAt', sql.VarChar(50), masterUpdatedAt)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM dbo.WorkerMedicalVitals WHERE workerId = @workerId)
        BEGIN
          INSERT INTO dbo.WorkerMedicalVitals (workerId, bloodGroup, heightCm, weightKg, bmi, bmiCategory, bpSystolic, bpDiastolic, spo2, pulseRate, respirationRate, rbs, alcoholTest, visionTest, hearingTest, vertigoTest, existingIllness, fitnessStatus, examinerName, remarks, followUpDays, followUpDate, followUpNotified, medicalHistoryJson, examinedAt)
          VALUES (@workerId, @bloodGroup, @heightCm, @weightKg, @bmi, @bmiCategory, @bpSystolic, @bpDiastolic, @spo2, @pulseRate, @respirationRate, @rbs, @alcoholTest, @visionTest, @hearingTest, @vertigoTest, @existingIllness, @fitnessStatus, @examinerName, @remarks, @followUpDays, @followUpDate, @followUpNotified, @medicalHistoryJson, @updatedAt);
        END
        ELSE
        BEGIN
          UPDATE dbo.WorkerMedicalVitals
          SET bloodGroup = @bloodGroup, heightCm = @heightCm, weightKg = @weightKg, bmi = @bmi, bmiCategory = @bmiCategory, bpSystolic = @bpSystolic, bpDiastolic = @bpDiastolic, spo2 = @spo2, pulseRate = @pulseRate, respirationRate = @respirationRate, rbs = @rbs, alcoholTest = @alcoholTest, visionTest = @visionTest, hearingTest = @hearingTest, vertigoTest = @vertigoTest, existingIllness = @existingIllness, fitnessStatus = @fitnessStatus, examinerName = @examinerName, remarks = @remarks, followUpDays = @followUpDays, followUpDate = @followUpDate, followUpNotified = @followUpNotified, medicalHistoryJson = @medicalHistoryJson, examinedAt = @updatedAt
          WHERE workerId = @workerId;
        END;

        IF NOT EXISTS (SELECT 1 FROM dbo.WorkersMaster WHERE id = @workerId)
        BEGIN
          INSERT INTO dbo.WorkersMaster (id, assignedWorkerId, stage, status, fullName, contractorName, trade, mobileNumber, createdAt, updatedAt)
          VALUES (@workerId, @assignedWorkerId, @stage, @status, @fullName, @contractorName, @trade, @mobileNumber, @createdAt, @masterUpdatedAt);
        END
        ELSE
        BEGIN
          UPDATE dbo.WorkersMaster SET stage = @stage, status = @status, updatedAt = @masterUpdatedAt WHERE id = @workerId;
        END;
      `);
    console.log(`[Microsoft Fabric] Medical update saved for ${workerId}`);
  });

  upsertFallbackWorker(workerId, { ...updatedWorker, updatedAt: masterUpdatedAt }, !fabricSaved);
  return attachFabricSavedFlag(updatedWorker, fabricSaved);
};

/**
 * Update Safety Induction (Step 3)
 */
export const dbUpdateSafety = async (workerId, safetyData, updatedWorker) => {
  const now = new Date().toISOString();
  const masterUpdatedAt = updatedWorker?.updatedAt || now;
  const inductedAt = safetyData.inductedAt || now;
  const fabricSaved = await runFabricWriteWithRetry(`Update Safety ${workerId}`, async (targetPool) => {
    const topicsStr = (safetyData.topicsCovered || []).join(' | ');
    const ppeStr = (safetyData.ppeIssued || []).join(' | ');

    const request = new sql.Request(targetPool);
    await request
      .input('workerId', sql.VarChar(50), clipStr(workerId, 50))
      .input('briefingDone', sql.Bit, safetyData.briefingDone ? 1 : 0)
      .input('topicsCovered', sql.VarChar(2000), clipStr(topicsStr, 2000))
      .input('ppeIssued', sql.VarChar(2000), clipStr(ppeStr, 2000))
      .input('ppeNotes', sql.VarChar(500), clipStr(safetyData.ppeNotes, 500))
      .input('safetyOfficerName', sql.VarChar(200), clipStr(safetyData.safetyOfficerName, 200))
      .input('safetyDate', sql.VarChar(50), clipStr(safetyData.safetyDate || now.slice(0, 10), 50))
      .input('stage', sql.Int, Number(updatedWorker.stage) || 4)
      .input('status', sql.VarChar(50), clipStr(updatedWorker.status || 'IN_PROGRESS', 50))
      .input('assignedWorkerId', sql.VarChar(50), clipStr(updatedWorker.assignedWorkerId, 50))
      .input('fullName', sql.VarChar(200), clipStr(updatedWorker.hr?.fullName || 'Unnamed Candidate', 200))
      .input('contractorName', sql.VarChar(200), clipStr(updatedWorker.hr?.contractorName, 200))
      .input('trade', sql.VarChar(100), clipStr(updatedWorker.hr?.trade, 100))
      .input('mobileNumber', sql.VarChar(20), clipStr(updatedWorker.hr?.mobileNumber, 20))
      .input('createdAt', sql.VarChar(50), clipStr(updatedWorker.createdAt || now, 50))
      .input('updatedAt', sql.VarChar(50), inductedAt)
      .input('masterUpdatedAt', sql.VarChar(50), masterUpdatedAt)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM dbo.WorkerSafetyInduction WHERE workerId = @workerId)
        BEGIN
          INSERT INTO dbo.WorkerSafetyInduction (workerId, briefingDone, topicsCovered, ppeIssued, ppeNotes, safetyOfficerName, safetyDate, inductedAt)
          VALUES (@workerId, @briefingDone, @topicsCovered, @ppeIssued, @ppeNotes, @safetyOfficerName, @safetyDate, @updatedAt);
        END
        ELSE
        BEGIN
          UPDATE dbo.WorkerSafetyInduction
          SET briefingDone = @briefingDone, topicsCovered = @topicsCovered, ppeIssued = @ppeIssued, ppeNotes = @ppeNotes, safetyOfficerName = @safetyOfficerName, safetyDate = @safetyDate, inductedAt = @updatedAt
          WHERE workerId = @workerId;
        END;

        IF NOT EXISTS (SELECT 1 FROM dbo.WorkersMaster WHERE id = @workerId)
        BEGIN
          INSERT INTO dbo.WorkersMaster (id, assignedWorkerId, stage, status, fullName, contractorName, trade, mobileNumber, createdAt, updatedAt)
          VALUES (@workerId, @assignedWorkerId, @stage, @status, @fullName, @contractorName, @trade, @mobileNumber, @createdAt, @masterUpdatedAt);
        END
        ELSE
        BEGIN
          UPDATE dbo.WorkersMaster SET stage = @stage, status = @status, updatedAt = @masterUpdatedAt WHERE id = @workerId;
        END;
      `);
    console.log(`[Microsoft Fabric] Safety induction saved for ${workerId}`);
  });

  upsertFallbackWorker(workerId, { ...updatedWorker, updatedAt: masterUpdatedAt }, !fabricSaved);
  return attachFabricSavedFlag(updatedWorker, fabricSaved);
};

/**
 * Update CWMS Data Entry (Step 4)
 */
export const dbUpdateCwmsData = async (workerId, cwmsData, updatedWorker) => {
  const now = new Date().toISOString();
  const submittedAt = cwmsData?.submittedAt || updatedWorker?.cwms?.submittedAt || now;
  const enteredBy = cwmsData?.enteredBy || updatedWorker?.hr?.cwmsEnteredBy || '';
  const tradeVal = cwmsData?.trade || updatedWorker?.hr?.trade || '';
  const fabricSaved = await runFabricWriteWithRetry(`Update CWMS Data ${workerId}`, async (targetPool) => {
    const request = new sql.Request(targetPool);
    await request
      .input('workerId', sql.VarChar(50), clipStr(workerId, 50))
      .input('stage', sql.Int, Number(updatedWorker.stage) || 5)
      .input('status', sql.VarChar(50), clipStr(updatedWorker.status || 'IN_PROGRESS', 50))
      .input('trade', sql.VarChar(100), clipStr(tradeVal, 100))
      .input('cwmsSite', sql.VarChar(20), clipStr(cwmsData.cwmsSite, 20))
      .input('deptCode', sql.VarChar(30), clipStr(cwmsData.deptCode, 30))
      .input('designationCode', sql.VarChar(30), clipStr(cwmsData.designationCode, 30))
      .input('areaCode', sql.VarChar(30), clipStr(cwmsData.areaCode || '601', 30))
      .input('categoryCode', sql.VarChar(30), clipStr(cwmsData.categoryCode, 30))
      .input('divisionCode', sql.VarChar(30), clipStr(cwmsData.divisionCode, 30))
      .input('cwmsEnteredBy', sql.VarChar(200), clipStr(enteredBy, 200))
      .input('cwmsEnteredAt', sql.VarChar(50), clipStr(submittedAt, 50))
      .input('updatedAt', sql.VarChar(50), now)
      .query(`
        UPDATE dbo.WorkerHRData
        SET cwmsSite = @cwmsSite,
            deptCode = @deptCode,
            designationCode = @designationCode,
            areaCode = @areaCode,
            categoryCode = @categoryCode,
            divisionCode = @divisionCode,
            cwmsEnteredBy = @cwmsEnteredBy,
            cwmsEnteredAt = @cwmsEnteredAt
        WHERE workerId = @workerId;

        UPDATE dbo.WorkersMaster
        SET stage = @stage,
            status = @status,
            trade = COALESCE(NULLIF(@trade, ''), trade),
            updatedAt = @updatedAt
        WHERE id = @workerId;
      `);
    console.log(`[Microsoft Fabric] CWMS Data saved for ${workerId}`);
  });

  upsertFallbackWorker(workerId, { ...updatedWorker, updatedAt: now }, !fabricSaved);
  return attachFabricSavedFlag(updatedWorker, fabricSaved);
};

/**
 * Update IT Biometrics (Step 4)
 */
export const dbUpdateIT = async (workerId, itData, updatedWorker) => {
  const now = new Date().toISOString();
  const masterUpdatedAt = updatedWorker?.updatedAt || now;
  const enrolledAt = itData.enrolledAt || now;
  const serializedCwmsResponse = itData.cwmsLastResponseJson
    ? String(itData.cwmsLastResponseJson)
    : (itData.cwmsLastResponse && typeof itData.cwmsLastResponse === 'object'
        ? JSON.stringify(itData.cwmsLastResponse)
        : '');
  const fabricSaved = await runFabricWriteWithRetry(`Update IT ${workerId}`, async (targetPool) => {
    const request = new sql.Request(targetPool);
    await request
      .input('workerId', sql.VarChar(50), clipStr(workerId, 50))
      .input('assignedWorkerId', sql.VarChar(50), clipStr(updatedWorker.assignedWorkerId, 50))
      .input('faceBiometricRegistered', sql.Bit, itData.faceBiometricRegistered ? 1 : 0)
      .input('cwmsRegistered', sql.Bit, itData.cwmsRegistered ? 1 : 0)
      .input('campusMasterUploaded', sql.Bit, itData.campusMasterUploaded ? 1 : 0)
      .input('undertakingAccepted', sql.Bit, itData.undertakingAccepted ? 1 : 0)
      .input('itAdminSignature', sql.VarChar(200), clipStr(itData.itAdminSignature, 200))
      .input('itDate', sql.VarChar(50), clipStr(itData.itDate || now.slice(0, 10), 50))
      .input('cwmsSyncStatus', sql.VarChar(30), clipStr(itData.cwmsSyncStatus || (itData.cwmsRegistered ? 'SYNCED' : ''), 30))
      .input('cwmsSyncedAt', sql.VarChar(50), clipStr(itData.cwmsSyncedAt, 50))
      .input('cwmsLastMessage', sql.VarChar(500), clipStr(itData.cwmsLastMessage, 500))
      .input('cwmsLastResponseJson', sql.VarChar(sql.MAX), serializedCwmsResponse)
      .input('stage', sql.Int, Number(updatedWorker.stage) || 6)
      .input('status', sql.VarChar(50), clipStr(updatedWorker.status || 'IN_PROGRESS', 50))
      .input('fullName', sql.VarChar(200), clipStr(updatedWorker.hr?.fullName || 'Unnamed Candidate', 200))
      .input('contractorName', sql.VarChar(200), clipStr(updatedWorker.hr?.contractorName, 200))
      .input('trade', sql.VarChar(100), clipStr(updatedWorker.hr?.trade, 100))
      .input('mobileNumber', sql.VarChar(20), clipStr(updatedWorker.hr?.mobileNumber, 20))
      .input('createdAt', sql.VarChar(50), clipStr(updatedWorker.createdAt || now, 50))
      .input('updatedAt', sql.VarChar(50), enrolledAt)
      .input('masterUpdatedAt', sql.VarChar(50), masterUpdatedAt)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM dbo.WorkerITBiometrics WHERE workerId = @workerId)
        BEGIN
          INSERT INTO dbo.WorkerITBiometrics (workerId, assignedWorkerId, faceBiometricRegistered, cwmsRegistered, campusMasterUploaded, undertakingAccepted, itAdminSignature, itDate, cwmsSyncStatus, cwmsSyncedAt, cwmsLastMessage, cwmsLastResponseJson, enrolledAt)
          VALUES (@workerId, @assignedWorkerId, @faceBiometricRegistered, @cwmsRegistered, @campusMasterUploaded, @undertakingAccepted, @itAdminSignature, @itDate, @cwmsSyncStatus, @cwmsSyncedAt, @cwmsLastMessage, @cwmsLastResponseJson, @updatedAt);
        END
        ELSE
        BEGIN
          UPDATE dbo.WorkerITBiometrics
          SET assignedWorkerId = @assignedWorkerId, faceBiometricRegistered = @faceBiometricRegistered, cwmsRegistered = @cwmsRegistered, campusMasterUploaded = @campusMasterUploaded, undertakingAccepted = @undertakingAccepted, itAdminSignature = @itAdminSignature, itDate = @itDate, cwmsSyncStatus = COALESCE(NULLIF(@cwmsSyncStatus, ''), cwmsSyncStatus), cwmsSyncedAt = COALESCE(NULLIF(@cwmsSyncedAt, ''), cwmsSyncedAt), cwmsLastMessage = COALESCE(NULLIF(@cwmsLastMessage, ''), cwmsLastMessage), cwmsLastResponseJson = COALESCE(NULLIF(@cwmsLastResponseJson, ''), cwmsLastResponseJson), enrolledAt = @updatedAt
          WHERE workerId = @workerId;
        END;

        IF NOT EXISTS (SELECT 1 FROM dbo.WorkersMaster WHERE id = @workerId)
        BEGIN
          INSERT INTO dbo.WorkersMaster (id, assignedWorkerId, stage, status, fullName, contractorName, trade, mobileNumber, createdAt, updatedAt)
          VALUES (@workerId, @assignedWorkerId, @stage, @status, @fullName, @contractorName, @trade, @mobileNumber, @createdAt, @masterUpdatedAt);
        END
        ELSE
        BEGIN
          UPDATE dbo.WorkersMaster SET assignedWorkerId = @assignedWorkerId, stage = @stage, status = @status, updatedAt = @masterUpdatedAt WHERE id = @workerId;
        END;
      `);
    console.log(`[Microsoft Fabric] IT Biometrics saved for ${workerId}`);
  });

  upsertFallbackWorker(workerId, { ...updatedWorker, updatedAt: masterUpdatedAt }, !fabricSaved);
  return attachFabricSavedFlag(updatedWorker, fabricSaved);
};

/**
 * Update Camp Housing (Step 5)
 */
export const dbUpdateCamp = async (workerId, campData, updatedWorker) => {
  const now = new Date().toISOString();
  const completedAt = updatedWorker.completedAt || now;
  const persistedWorker = { ...updatedWorker, updatedAt: now, completedAt };
  const fabricSaved = await runFabricWriteWithRetry(`Update Camp ${workerId}`, async (targetPool) => {
    const request = new sql.Request(targetPool);
    await request
      .input('workerId', sql.VarChar(50), clipStr(workerId, 50))
      .input('campName', sql.VarChar(100), clipStr(campData.campName, 100))
      .input('blockNo', sql.VarChar(50), clipStr(campData.blockNumber, 50))
      .input('roomNo', sql.VarChar(50), clipStr(campData.roomNumber, 50))
      .input('bedNo', sql.VarChar(50), clipStr(campData.bedNumber, 50))
      .input('gatePassActive', sql.Bit, campData.gatePassActive ? 1 : 0)
      .input('allocatedBy', sql.VarChar(200), clipStr(campData.allocatedBy, 200))
      .input('allocationDate', sql.VarChar(50), clipStr(campData.allocationDate || now.slice(0, 10), 50))
      .input('contractorSupervisor', sql.VarChar(200), clipStr(campData.contractorSupervisor, 200))
      .input('supervisorMobile', sql.VarChar(30), clipStr(campData.supervisorMobile, 30))
      .input('stage', sql.Int, persistedWorker.stage)
      .input('status', sql.VarChar(50), clipStr(persistedWorker.status || 'COMPLETED', 50))
      .input('assignedWorkerId', sql.VarChar(50), clipStr(persistedWorker.assignedWorkerId, 50))
      .input('fullName', sql.VarChar(200), clipStr(persistedWorker.hr?.fullName || 'Unnamed Candidate', 200))
      .input('contractorName', sql.VarChar(200), clipStr(persistedWorker.hr?.contractorName, 200))
      .input('trade', sql.VarChar(100), clipStr(persistedWorker.hr?.trade, 100))
      .input('mobileNumber', sql.VarChar(20), clipStr(persistedWorker.hr?.mobileNumber, 20))
      .input('createdAt', sql.VarChar(50), clipStr(persistedWorker.createdAt || now, 50))
      .input('updatedAt', sql.VarChar(50), now)
      .input('completedAt', sql.VarChar(50), completedAt)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM dbo.WorkerCampAllocation WHERE workerId = @workerId)
        BEGIN
          INSERT INTO dbo.WorkerCampAllocation (workerId, campName, blockNo, roomNo, bedNo, gatePassActive, allocatedBy, allocationDate, contractorSupervisor, supervisorMobile, allocatedAt)
          VALUES (@workerId, @campName, @blockNo, @roomNo, @bedNo, @gatePassActive, @allocatedBy, @allocationDate, @contractorSupervisor, @supervisorMobile, @updatedAt);
        END
        ELSE
        BEGIN
          UPDATE dbo.WorkerCampAllocation
          SET campName = @campName, blockNo = @blockNo, roomNo = @roomNo, bedNo = @bedNo, gatePassActive = @gatePassActive, allocatedBy = @allocatedBy, allocationDate = @allocationDate, contractorSupervisor = @contractorSupervisor, supervisorMobile = @supervisorMobile, allocatedAt = @updatedAt
          WHERE workerId = @workerId;
        END;

        IF NOT EXISTS (SELECT 1 FROM dbo.WorkersMaster WHERE id = @workerId)
        BEGIN
          INSERT INTO dbo.WorkersMaster (id, assignedWorkerId, stage, status, fullName, contractorName, trade, mobileNumber, createdAt, updatedAt, completedAt)
          VALUES (@workerId, @assignedWorkerId, @stage, @status, @fullName, @contractorName, @trade, @mobileNumber, @createdAt, @updatedAt, @completedAt);
        END
        ELSE
        BEGIN
          UPDATE dbo.WorkersMaster SET stage = @stage, status = @status, updatedAt = @updatedAt, completedAt = @completedAt WHERE id = @workerId;
        END;
      `);
    console.log(`[Microsoft Fabric] Camp allocation saved for ${workerId}`);
  });

  upsertFallbackWorker(workerId, persistedWorker, !fabricSaved);
  return attachFabricSavedFlag(persistedWorker, fabricSaved);
};

/**
 * Admin Stage Override
 */
export const dbOverrideWorkerStage = async (workerId, newStage, newStatus = null) => {
  const now = new Date().toISOString();
  const resolvedStatus = newStatus || (newStage === -1 ? 'FLAGGED' : (newStage === 7 ? 'COMPLETED' : 'IN_PROGRESS'));
  const completedAt = newStage === 7 ? now : null;

  const fabricSaved = await runFabricWriteWithRetry(`Stage Override ${workerId}`, async (targetPool) => {
    const request = new sql.Request(targetPool);
    await request
      .input('workerId', sql.VarChar(50), clipStr(workerId, 50))
      .input('stage', sql.Int, newStage)
      .input('status', sql.VarChar(50), clipStr(resolvedStatus, 50))
      .input('updatedAt', sql.VarChar(50), now)
      .input('completedAt', sql.VarChar(50), completedAt)
      .query(`
        UPDATE dbo.WorkersMaster
        SET stage = @stage, status = @status, updatedAt = @updatedAt, completedAt = @completedAt
        WHERE id = @workerId;
      `);
    console.log(`[Microsoft Fabric] Admin stage override saved for ${workerId} -> Stage ${newStage}`);
  });

  let updatedRecord = null;
  fallbackWorkersCache = fallbackWorkersCache.map(w => {
    if (w.id === workerId) {
      updatedRecord = { ...w, stage: newStage, status: resolvedStatus, updatedAt: now, completedAt };
      if (!fabricSaved) updatedRecord._fabricPendingSync = true;
      else delete updatedRecord._fabricPendingSync;
      return updatedRecord;
    }
    return w;
  });
  saveJsonStore(WORKERS_STORE_PATH, fallbackWorkersCache);
  invalidateWorkersReadCache(fallbackWorkersCache);

  return updatedRecord || { id: workerId, stage: newStage, status: resolvedStatus, updatedAt: now, completedAt };
};

const MAX_LOCAL_AUDIT_CACHE = 2000;

export const mapAuditSqlRow = (row = {}) => {
  const logId = String(row.logId || row.id || '').trim();
  const ipAddress = String(row.ipAddress || row.ip || '').trim();
  return {
    id: logId,
    logId,
    role: row.role || 'SYSTEM',
    action: row.action || 'UNKNOWN',
    workerId: row.workerId || '',
    workerName: row.workerName || '',
    details: row.details || '',
    userId: row.userId || '',
    userEmail: row.userEmail || '',
    ip: ipAddress,
    ipAddress,
    timestamp: row.timestamp || new Date().toISOString(),
    ...(row._fabricPendingSync ? { _fabricPendingSync: true } : {})
  };
};

export const mergeAuditLogs = (primary = [], secondary = []) => {
  const byId = new Map();
  [...(Array.isArray(secondary) ? secondary : []), ...(Array.isArray(primary) ? primary : [])].forEach((raw) => {
    if (!raw || typeof raw !== 'object') return;
    const item = mapAuditSqlRow(raw);
    const key = item.logId || `${item.timestamp}_${item.action}_${item.workerId}`;
    if (!key) return;
    const prev = byId.get(key);
    byId.set(key, prev ? { ...prev, ...item, _fabricPendingSync: Boolean(item._fabricPendingSync && !primary.includes(raw)) } : item);
  });
  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
  );
};

const upsertAuditLogWithPool = async (targetPool, entry) => {
  const req = new sql.Request(targetPool);
  await req
    .input('logId', sql.VarChar(50), clipStr(entry.logId, 50))
    .input('role', sql.VarChar(50), clipStr(entry.role || 'SYSTEM', 50))
    .input('action', sql.VarChar(100), clipStr(entry.action || 'UNKNOWN', 100))
    .input('workerId', sql.VarChar(50), clipStr(entry.workerId || '', 50))
    .input('workerName', sql.VarChar(200), clipStr(entry.workerName || '', 200))
    .input('details', sql.VarChar(2000), clipStr(entry.details || '', 2000))
    .input('userId', sql.VarChar(50), clipStr(entry.userId || '', 50))
    .input('userEmail', sql.VarChar(200), clipStr(entry.userEmail || '', 200))
    .input('ipAddress', sql.VarChar(60), clipStr(entry.ipAddress || '', 60))
    .input('timestamp', sql.VarChar(50), clipStr(entry.timestamp || new Date().toISOString(), 50))
    .query(`
      IF NOT EXISTS (SELECT 1 FROM dbo.AuditTrailLogs WHERE logId = @logId)
      INSERT INTO dbo.AuditTrailLogs (logId, role, action, workerId, workerName, details, userId, userEmail, ipAddress, timestamp)
      VALUES (@logId, @role, @action, @workerId, @workerName, @details, @userId, @userEmail, @ipAddress, @timestamp);
    `);
};

const trimLocalAuditCache = (list = []) => {
  if (list.length <= MAX_LOCAL_AUDIT_CACHE) return list;
  const pending = list.filter(item => item && item._fabricPendingSync);
  const synced = list.filter(item => item && !item._fabricPendingSync).slice(0, Math.max(0, MAX_LOCAL_AUDIT_CACHE - pending.length));
  return [...pending, ...synced].sort(
    (a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
  );
};

export const flushPendingAuditLogsToFabric = async () => {
  if (!pool || !pool.connected) return 0;
  const pending = (fallbackAuditLogs || []).filter(l => l && l._fabricPendingSync);
  if (pending.length === 0) return 0;
  let flushed = 0;
  const syncedIds = new Set();
  for (const raw of pending) {
    if (!pool || !pool.connected) break;
    try {
      const normalized = mapAuditSqlRow(raw);
      await ensureFabricSchema(pool);
      await upsertAuditLogWithPool(pool, normalized);
      syncedIds.add(normalized.logId);
      flushed += 1;
    } catch (err) {
      console.warn('[Microsoft Fabric] Pending audit sync notice:', err.message);
      break;
    }
  }
  if (syncedIds.size > 0) {
    fallbackAuditLogs = fallbackAuditLogs.map(item => {
      const id = String(item?.logId || item?.id || '').trim();
      if (!syncedIds.has(id)) return item;
      const clean = { ...item };
      delete clean._fabricPendingSync;
      return clean;
    });
    saveJsonStore(AUDIT_STORE_PATH, fallbackAuditLogs);
  }
  return flushed;
};

/**
 * Log Audit Trail Event (Persists immediately to Fabric SQL + local store, queues pending retry if Fabric offline)
 */
export const dbLogAudit = async (entry) => {
  const now = new Date().toISOString();
  const logId = clipStr(
    entry?.logId || entry?.id || `AUD-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    50
  );
  const ts = entry?.timestamp || now;
  const normalized = mapAuditSqlRow({
    ...entry,
    logId,
    id: logId,
    timestamp: ts
  });

  let fabricSaved = false;
  await connectToFabricFast(1500);
  if (pool && pool.connected) {
    try {
      await ensureFabricSchema(pool);
      await upsertAuditLogWithPool(pool, normalized);
      fabricSaved = true;
    } catch (err) {
      if (isTokenOrAuthFailure(err?.message)) {
        liveAccessToken = null;
        tokenExpiresAt = 0;
        pool = null;
      }
      console.error('[Microsoft Fabric] Audit log error:', err.message);
    }
  }

  const localRecord = fabricSaved ? normalized : { ...normalized, _fabricPendingSync: true };
  fallbackAuditLogs = trimLocalAuditCache([
    localRecord,
    ...fallbackAuditLogs.filter(x => String(x?.logId || x?.id || '') !== logId)
  ]);
  saveJsonStore(AUDIT_STORE_PATH, fallbackAuditLogs);
  if (!fabricSaved) {
    schedulePendingSyncFlush(15000);
  }
  return localRecord;
};

export const getAuditLedgerMeta = () => ({
  fabricConnected: Boolean(pool && pool.connected),
  pendingSyncCount: (fallbackAuditLogs || []).filter(l => l && l._fabricPendingSync).length,
  localCacheCount: (fallbackAuditLogs || []).length
});

const collectWorkerAuditIds = (worker) => {
  if (!worker || typeof worker !== 'object') return [];
  const raw = [
    worker.assignedWorkerId,
    worker.id,
    worker.it?.assignedWorkerId,
    worker.it?.cwmsEmpCode,
    worker.cwms?.empCode,
    worker.hr?.assignedWorkerId,
    worker.hr?.empCode,
    worker.hr?.employeeId,
    ...(Array.isArray(worker.transferHistory)
      ? worker.transferHistory.flatMap(h => [h?.previousEmployeeId, h?.newEmployeeId])
      : [])
  ];
  const seen = new Set();
  const out = [];
  for (const val of raw) {
    const clean = String(val || '').trim();
    if (!clean) continue;
    const key = clean.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
};

export const enrichAuditLogsWithEmployeeIds = (logs = [], workersList = null) => {
  const sourceWorkers = Array.isArray(workersList)
    ? workersList
    : (Array.isArray(workersMemoryCache) && workersMemoryCache.length > 0 ? workersMemoryCache : fallbackWorkersCache);

  const byKey = new Map();
  for (const w of sourceWorkers || []) {
    if (!w || typeof w !== 'object') continue;
    for (const keyId of collectWorkerAuditIds(w)) {
      const upper = keyId.toUpperCase();
      if (!byKey.has(upper)) byKey.set(upper, w);
    }
  }

  return (Array.isArray(logs) ? logs : []).map((log) => {
    if (!log || typeof log !== 'object') return log;
    const lookupKeys = [log.workerId, log.assignedWorkerId, log.employeeId]
      .map(v => String(v || '').trim().toUpperCase())
      .filter(Boolean);
    let matchedWorker = null;
    for (const k of lookupKeys) {
      if (byKey.has(k)) {
        matchedWorker = byKey.get(k);
        break;
      }
    }
    const existingIds = Array.isArray(log.allEmployeeIds) ? log.allEmployeeIds : [];
    const workerIds = matchedWorker ? collectWorkerAuditIds(matchedWorker) : [];
    const allIds = Array.from(new Set([...workerIds, ...existingIds, ...lookupKeys].filter(Boolean)));
    const primaryEmpId = String(
      matchedWorker?.assignedWorkerId || log.assignedWorkerId || log.employeeId || ''
    ).trim();

    return {
      ...log,
      ...(primaryEmpId ? { employeeId: primaryEmpId, assignedWorkerId: primaryEmpId } : {}),
      ...(allIds.length > 0 ? { allEmployeeIds: allIds } : {})
    };
  });
};

export const filterAuditLogs = (logs = [], options = {}) => {
  const {
    role = '',
    action = '',
    search = '',
    employeeId = '',
    fromDate = '',
    toDate = '',
    workersList = null
  } = options || {};

  let filtered = enrichAuditLogsWithEmployeeIds(logs, workersList);
  if (role && role !== 'ALL') {
    const cleanRole = String(role).trim().toUpperCase();
    filtered = filtered.filter(l => String(l.role || '').trim().toUpperCase() === cleanRole);
  }
  if (action && action !== 'ALL') {
    const cleanAction = String(action).trim().toUpperCase();
    filtered = filtered.filter(l => String(l.action || '').trim().toUpperCase() === cleanAction);
  }
  if (fromDate || toDate) {
    const cleanFrom = String(fromDate || '').trim();
    const cleanTo = String(toDate || '').trim();
    filtered = filtered.filter(l => {
      const key = String(l.timestamp || '').slice(0, 10);
      if (!key) return false;
      if (cleanFrom && key < cleanFrom) return false;
      if (cleanTo && key > cleanTo) return false;
      return true;
    });
  }
  if (employeeId && String(employeeId).trim()) {
    const empCompact = String(employeeId).trim().toLowerCase().replace(/\s+/g, '');
    filtered = filtered.filter(l => {
      const idCandidates = [
        l.employeeId,
        l.assignedWorkerId,
        l.workerId,
        ...(Array.isArray(l.allEmployeeIds) ? l.allEmployeeIds : [])
      ]
        .filter(Boolean)
        .map(v => String(v).toLowerCase().replace(/\s+/g, ''));
      if (idCandidates.some(v => v.includes(empCompact))) return true;
      return String(l.details || '').toLowerCase().replace(/\s+/g, '').includes(empCompact);
    });
  }
  if (search && String(search).trim()) {
    const q = String(search).trim().toLowerCase();
    const qCompact = q.replace(/\s+/g, '');
    filtered = filtered.filter(l => {
      const idStr = Array.isArray(l.allEmployeeIds) ? l.allEmployeeIds.join(' ') : '';
      const hay = `${l.logId} ${l.role} ${l.action} ${l.workerId} ${l.employeeId || ''} ${l.assignedWorkerId || ''} ${idStr} ${l.workerName} ${l.details} ${l.userEmail} ${l.ipAddress}`.toLowerCase();
      if (hay.includes(q)) return true;
      return qCompact && idStr.toLowerCase().replace(/\s+/g, '').includes(qCompact);
    });
  }
  return filtered;
};

export const dbGetAuditLogs = async (options = {}) => {
  const {
    role = '',
    action = '',
    search = '',
    employeeId = '',
    fromDate = '',
    toDate = '',
    limit = null,
    offset = 0
  } = options || {};

  let combined = (fallbackAuditLogs || []).map(mapAuditSqlRow);

  await connectToFabricFast(2000);
  if (pool && pool.connected) {
    schedulePendingSyncFlush(20000);
    try {
      const result = await pool.request().query('SELECT * FROM dbo.AuditTrailLogs ORDER BY timestamp DESC');
      const fabricRows = Array.isArray(result?.recordset) ? result.recordset.map(mapAuditSqlRow) : [];
      const fabricIdSet = new Set(fabricRows.map(r => r.logId));
      const unsyncedLocal = (fallbackAuditLogs || [])
        .map(mapAuditSqlRow)
        .filter(l => !fabricIdSet.has(l.logId));
      combined = [...unsyncedLocal, ...fabricRows].sort(
        (a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
      );
      if (combined.length > 0) {
        const syncedLocalSlice = trimLocalAuditCache(combined.map(r => {
          if (fabricIdSet.has(r.logId)) {
            const clean = { ...r };
            delete clean._fabricPendingSync;
            return clean;
          }
          return { ...r, _fabricPendingSync: true };
        }));
        fallbackAuditLogs = syncedLocalSlice;
        saveJsonStore(AUDIT_STORE_PATH, fallbackAuditLogs);
      }
    } catch (err) {
      if (isTokenOrAuthFailure(err?.message)) {
        liveAccessToken = null;
        tokenExpiresAt = 0;
        pool = null;
      }
      console.warn('[Microsoft Fabric] dbGetAuditLogs notice, using local store:', err.message);
    }
  }

  const filtered = filterAuditLogs(combined, {
    role,
    action,
    search,
    employeeId,
    fromDate,
    toDate
  });

  const parsedLimit = limit !== null && limit !== undefined && String(limit).toUpperCase() !== 'ALL'
    ? parseInt(String(limit), 10)
    : NaN;
  const parsedOffset = parseInt(String(offset || 0), 10) || 0;
  if (Number.isInteger(parsedLimit) && parsedLimit > 0) {
    return filtered.slice(Math.max(0, parsedOffset), Math.max(0, parsedOffset) + parsedLimit);
  }
  return filtered;
};

// ============================================================================
// CONTRACTOR MASTER REGISTER PERSISTENCE
// ============================================================================

let contractorsVerifiedAt = 0;

/**
 * Fetch all contractors from dbo.ContractorsMaster (or local JSON store)
 */
export const dbGetAllContractors = async ({ maxStaleMs = 0 } = {}) => {
  if (
    maxStaleMs > 0 &&
    Array.isArray(fallbackContractorsCache) &&
    fallbackContractorsCache.length > 0 &&
    (Date.now() - contractorsVerifiedAt) < maxStaleMs
  ) {
    return fallbackContractorsCache;
  }
  await connectToFabricFast(fallbackContractorsCache.length > 0 ? 1500 : 3000);
  if (pool && pool.connected) {
    try {
      const result = await pool.request().query('SELECT * FROM dbo.ContractorsMaster ORDER BY createdAt DESC');
      const rows = Array.isArray(result.recordset) ? result.recordset : [];
      if (rows.length > 0 || fallbackContractorsCache.length === 0) {
        fallbackContractorsCache = rows;
        contractorsVerifiedAt = Date.now();
        saveJsonStore(CONTRACTORS_STORE_PATH, rows);
        return rows;
      }
    } catch (err) {
      console.error('[Microsoft Fabric] Query error in dbGetAllContractors, using local store:', err.message);
    }
  }
  return fallbackContractorsCache;
};

const normalizeContractorRecord = (contractor = {}) => ({
  id: contractor.id || `CTR-${Date.now().toString().slice(-6)}`,
  contractorCode: String(contractor.contractorCode || '').trim().toUpperCase(),
  locationCode: String(contractor.locationCode || '15').trim().toUpperCase() || '15',
  locationName: contractor.locationName || '',
  companyName: String(contractor.companyName || '').trim(),
  licenseNo: contractor.licenseNo || '',
  department: contractor.department || 'Civil',
  contactPerson: contractor.contactPerson || '',
  contactMobile: contractor.contactMobile || '',
  email: contractor.email || '',
  address: contractor.address || '',
  registrationNo: contractor.registrationNo || '',
  labourLicenseNo: contractor.labourLicenseNo || '',
  pfCode: contractor.pfCode || '',
  esicCode: contractor.esicCode || '',
  gstNo: contractor.gstNo || '',
  panNo: contractor.panNo || '',
  validFrom: contractor.validFrom || '',
  validUpto: contractor.validUpto || '',
  status: contractor.status || 'ACTIVE',
  createdAt: contractor.createdAt || new Date().toISOString()
});

const upsertContractorInFabric = async (targetPool, normalized) => {
  const request = new sql.Request(targetPool);
  await request
    .input('id', sql.VarChar(50), clipStr(normalized.id, 50))
    .input('contractorCode', sql.VarChar(50), clipStr(normalized.contractorCode, 50))
    .input('locationCode', sql.VarChar(20), clipStr(normalized.locationCode, 20))
    .input('locationName', sql.VarChar(200), clipStr(normalized.locationName, 200))
    .input('companyName', sql.VarChar(200), clipStr(normalized.companyName || 'Unnamed Contractor', 200))
    .input('licenseNo', sql.VarChar(100), clipStr(normalized.licenseNo, 100))
    .input('department', sql.VarChar(100), clipStr(normalized.department, 100))
    .input('contactPerson', sql.VarChar(200), clipStr(normalized.contactPerson, 200))
    .input('contactMobile', sql.VarChar(30), clipStr(normalized.contactMobile, 30))
    .input('email', sql.VarChar(200), clipStr(normalized.email, 200))
    .input('address', sql.VarChar(500), clipStr(normalized.address, 500))
    .input('registrationNo', sql.VarChar(100), clipStr(normalized.registrationNo, 100))
    .input('labourLicenseNo', sql.VarChar(100), clipStr(normalized.labourLicenseNo, 100))
    .input('pfCode', sql.VarChar(100), clipStr(normalized.pfCode, 100))
    .input('esicCode', sql.VarChar(100), clipStr(normalized.esicCode, 100))
    .input('gstNo', sql.VarChar(50), clipStr(normalized.gstNo, 50))
    .input('panNo', sql.VarChar(50), clipStr(normalized.panNo, 50))
    .input('validFrom', sql.VarChar(50), clipStr(normalized.validFrom, 50))
    .input('validUpto', sql.VarChar(50), clipStr(normalized.validUpto, 50))
    .input('status', sql.VarChar(30), clipStr(normalized.status || 'ACTIVE', 30))
    .input('createdAt', sql.VarChar(50), clipStr(normalized.createdAt, 50))
    .query(`
      IF EXISTS (SELECT 1 FROM dbo.ContractorsMaster WHERE id = @id)
      BEGIN
        UPDATE dbo.ContractorsMaster SET
          contractorCode = @contractorCode,
          locationCode = @locationCode,
          locationName = @locationName,
          companyName = @companyName,
          licenseNo = @licenseNo,
          department = @department,
          contactPerson = @contactPerson,
          contactMobile = @contactMobile,
          email = @email,
          address = @address,
          registrationNo = @registrationNo,
          labourLicenseNo = @labourLicenseNo,
          pfCode = @pfCode,
          esicCode = @esicCode,
          gstNo = @gstNo,
          panNo = @panNo,
          validFrom = @validFrom,
          validUpto = @validUpto,
          status = @status
        WHERE id = @id;
      END
      ELSE
      BEGIN
        INSERT INTO dbo.ContractorsMaster (
          id, contractorCode, locationCode, locationName, companyName, licenseNo, department, contactPerson, contactMobile,
          email, address, registrationNo, labourLicenseNo, pfCode, esicCode,
          gstNo, panNo, validFrom, validUpto, status, createdAt
        ) VALUES (
          @id, @contractorCode, @locationCode, @locationName, @companyName, @licenseNo, @department, @contactPerson, @contactMobile,
          @email, @address, @registrationNo, @labourLicenseNo, @pfCode, @esicCode,
          @gstNo, @panNo, @validFrom, @validUpto, @status, @createdAt
        );
      END
    `);
};

/**
 * Create or update a contractor in dbo.ContractorsMaster (and local JSON store)
 */
export const dbSaveContractor = async (contractor) => {
  const normalized = normalizeContractorRecord(contractor);

  await connectToFabricFast(2000);
  if (pool && pool.connected) {
    try {
      await ensureFabricSchema(pool);
      await upsertContractorInFabric(pool, normalized);
      console.log(`[Microsoft Fabric] Saved contractor ${normalized.companyName} (${normalized.id})`);
    } catch (err) {
      console.error('[Microsoft Fabric] Contractor save error:', err.message);
    }
  }

  const existingIndex = fallbackContractorsCache.findIndex(c => c.id === normalized.id);
  if (existingIndex >= 0) {
    fallbackContractorsCache = fallbackContractorsCache.map(c =>
      c.id === normalized.id ? { ...c, ...normalized, createdAt: c.createdAt || normalized.createdAt } : c
    );
  } else {
    fallbackContractorsCache = [normalized, ...fallbackContractorsCache];
  }
  saveJsonStore(CONTRACTORS_STORE_PATH, fallbackContractorsCache);
  contractorsVerifiedAt = Date.now();
  return fallbackContractorsCache.find(c => c.id === normalized.id) || normalized;
};

/**
 * Permanently remove a contractor from dbo.ContractorsMaster (and local JSON store)
 */
export const dbDeleteContractor = async (id) => {
  await connectToFabricFast(2000);
  if (pool && pool.connected) {
    try {
      const request = new sql.Request(pool);
      await request
        .input('id', sql.VarChar(50), id)
        .query('DELETE FROM dbo.ContractorsMaster WHERE id = @id;');
      console.log(`[Microsoft Fabric] Deleted contractor ${id}`);
    } catch (err) {
      console.error('[Microsoft Fabric] Contractor delete error:', err.message);
    }
  }

  fallbackContractorsCache = fallbackContractorsCache.filter(c => c.id !== id);
  contractorsVerifiedAt = Date.now();
  saveJsonStore(CONTRACTORS_STORE_PATH, fallbackContractorsCache);
  return { deleted: true, id };
};

// ============================================================================
// PLANT / SITE LOCATION MASTER PERSISTENCE
// ============================================================================

export const dbGetAllLocations = async () => {
  await connectToFabricFast(fallbackLocationsCache.length > 0 ? 1500 : 3000);
  if (pool && pool.connected) {
    try {
      const result = await pool.request().query('SELECT * FROM dbo.LocationsMaster ORDER BY locationCode ASC');
      const rows = Array.isArray(result.recordset) ? result.recordset : [];
      if (rows.length > 0) {
        fallbackLocationsCache = rows;
        saveJsonStore(LOCATIONS_STORE_PATH, rows);
        return rows;
      }
    } catch (err) {
      console.error('[Microsoft Fabric] Query error in dbGetAllLocations, using local store:', err.message);
    }
  }
  return Array.isArray(fallbackLocationsCache) && fallbackLocationsCache.length > 0
    ? fallbackLocationsCache
    : DEFAULT_LOCATIONS;
};

export const dbSaveLocation = async (loc) => {
  const now = new Date().toISOString();
  const cleanCode = String(loc.locationCode || '').trim().toUpperCase();
  const normalized = {
    id: loc.id || `LOC-${cleanCode || Date.now().toString().slice(-6)}`,
    locationCode: cleanCode,
    locationName: String(loc.locationName || '').trim(),
    status: loc.status || 'ACTIVE',
    createdAt: loc.createdAt || now
  };

  await connectToFabricFast(2000);
  if (pool && pool.connected) {
    try {
      await ensureFabricSchema(pool);
      const request = new sql.Request(pool);
      await request
        .input('id', sql.VarChar(50), normalized.id)
        .input('locationCode', sql.VarChar(20), normalized.locationCode)
        .input('locationName', sql.VarChar(200), normalized.locationName)
        .input('status', sql.VarChar(30), normalized.status)
        .input('createdAt', sql.VarChar(50), normalized.createdAt)
        .query(`
          IF EXISTS (SELECT 1 FROM dbo.LocationsMaster WHERE id = @id)
          BEGIN
            UPDATE dbo.LocationsMaster SET
              locationCode = @locationCode,
              locationName = @locationName,
              status = @status
            WHERE id = @id;
          END
          ELSE
          BEGIN
            INSERT INTO dbo.LocationsMaster (id, locationCode, locationName, status, createdAt)
            VALUES (@id, @locationCode, @locationName, @status, @createdAt);
          END
        `);
    } catch (err) {
      console.error('[Microsoft Fabric] Location save error:', err.message);
    }
  }

  const idx = fallbackLocationsCache.findIndex(l => l.id === normalized.id || l.locationCode === normalized.locationCode);
  if (idx >= 0) {
    fallbackLocationsCache = fallbackLocationsCache.map((l, i) =>
      i === idx ? { ...l, ...normalized, id: l.id || normalized.id, createdAt: l.createdAt || normalized.createdAt } : l
    );
  } else {
    fallbackLocationsCache = [...fallbackLocationsCache, normalized];
  }
  saveJsonStore(LOCATIONS_STORE_PATH, fallbackLocationsCache);
  return fallbackLocationsCache.find(l => l.id === normalized.id || l.locationCode === normalized.locationCode) || normalized;
};

export const dbDeleteLocation = async (id) => {
  await connectToFabricFast(2000);
  if (pool && pool.connected) {
    try {
      const request = new sql.Request(pool);
      await request.input('id', sql.VarChar(50), id).query('DELETE FROM dbo.LocationsMaster WHERE id = @id;');
    } catch (err) {
      console.error('[Microsoft Fabric] Location delete error:', err.message);
    }
  }

  fallbackLocationsCache = fallbackLocationsCache.filter(l => l.id !== id);
  saveJsonStore(LOCATIONS_STORE_PATH, fallbackLocationsCache);
  return { deleted: true, id };
};

// ============================================================================
// CONFIGURABLE STAGE DROPDOWN MASTERS PERSISTENCE
// ============================================================================

let dropdownMastersVerifiedAt = 0;

export const dbGetDropdownMasters = async ({ maxStaleMs = 0 } = {}) => {
  if (
    maxStaleMs > 0 &&
    fallbackDropdownMastersCache &&
    (Date.now() - dropdownMastersVerifiedAt) < maxStaleMs
  ) {
    return fallbackDropdownMastersCache;
  }
  await connectToFabricFast(fallbackDropdownMastersCache ? 1500 : 3000);
  if (pool && pool.connected) {
    try {
      const result = await pool
        .request()
        .input('masterKey', sql.VarChar(80), 'STAGE_DROPDOWN_MASTERS')
        .query('SELECT configJson FROM dbo.DropdownMastersConfig WHERE masterKey = @masterKey;');
      const rawJson = result?.recordset?.[0]?.configJson;
      if (rawJson) {
        const parsed = JSON.parse(rawJson);
        if (parsed && typeof parsed === 'object') {
          fallbackDropdownMastersCache = parsed;
          dropdownMastersVerifiedAt = Date.now();
          saveJsonStore(DROPDOWN_MASTERS_STORE_PATH, parsed);
          return parsed;
        }
      }
    } catch (err) {
      console.error('[Microsoft Fabric] Query error in dbGetDropdownMasters, using local store:', err.message);
    }
  }
  return fallbackDropdownMastersCache || null;
};

export const dbSaveDropdownMasters = async (config) => {
  const now = new Date().toISOString();
  const payload = config && typeof config === 'object' ? config : {};
  const jsonStr = JSON.stringify(payload);

  await runFabricWriteWithRetry('Save Dropdown Masters', async (targetPool) => {
    const request = new sql.Request(targetPool);
    await request
      .input('masterKey', sql.VarChar(80), 'STAGE_DROPDOWN_MASTERS')
      .input('configJson', sql.VarChar(sql.MAX), jsonStr)
      .input('updatedAt', sql.VarChar(50), now)
      .query(`
        IF EXISTS (SELECT 1 FROM dbo.DropdownMastersConfig WHERE masterKey = @masterKey)
        BEGIN
          UPDATE dbo.DropdownMastersConfig
          SET configJson = @configJson, updatedAt = @updatedAt
          WHERE masterKey = @masterKey;
        END
        ELSE
        BEGIN
          INSERT INTO dbo.DropdownMastersConfig (masterKey, configJson, updatedAt)
          VALUES (@masterKey, @configJson, @updatedAt);
        END
      `);
    if (payload.campHierarchy && typeof payload.campHierarchy === 'object') {
      await syncCampHierarchyWithPool(targetPool, payload.campHierarchy);
    }
  });

  fallbackDropdownMastersCache = payload;
  dropdownMastersVerifiedAt = Date.now();
  saveJsonStore(DROPDOWN_MASTERS_STORE_PATH, payload);
  return payload;
};

// ============================================================================
// FULL FABRIC SYNCHRONIZATION HELPERS (Camps, Masters, Users, Audit, Emails)
// ============================================================================

const syncCampHierarchyWithPool = async (targetPool, campHierarchy) => {
  if (!targetPool || !targetPool.connected || !campHierarchy || typeof campHierarchy !== 'object') {
    return { facilities: 0, rooms: 0 };
  }
  const now = new Date().toISOString();
  const facilities = [];
  const rooms = [];
  for (const [campName, campMeta] of Object.entries(campHierarchy)) {
    const blocksObj = campMeta?.blocks && typeof campMeta.blocks === 'object' ? campMeta.blocks : {};
    const blockNames = Object.keys(blocksObj);
    let roomCount = 0;
    let computedCap = 0;
    for (const blockNo of blockNames) {
      const list = Array.isArray(blocksObj[blockNo]) ? blocksObj[blockNo] : [];
      for (const r of list) {
        const roomNo = String(r?.room ?? '').trim();
        if (!roomNo) continue;
        const cap = Number(r?.capacity || 0);
        roomCount += 1;
        computedCap += cap;
        rooms.push({
          id: `${campName}|${blockNo}|${roomNo}`,
          campName,
          blockNo,
          roomNo,
          bedQty: String(r?.bedQty || '').trim(),
          capacity: cap
        });
      }
    }
    facilities.push({
      campName,
      blockCount: blockNames.length,
      roomCount,
      totalCapacity: Number(campMeta?.totalCapacity ?? computedCap)
    });
  }

  await targetPool.request().query('DELETE FROM dbo.CampFacilities; DELETE FROM dbo.CampRoomsMaster;');

  for (const f of facilities) {
    await targetPool.request()
      .input('campName', sql.VarChar(120), clipStr(f.campName, 120))
      .input('blockCount', sql.Int, f.blockCount)
      .input('roomCount', sql.Int, f.roomCount)
      .input('totalCapacity', sql.Int, f.totalCapacity)
      .input('updatedAt', sql.VarChar(50), now)
      .query(`
        INSERT INTO dbo.CampFacilities (campName, blockCount, roomCount, totalCapacity, updatedAt)
        VALUES (@campName, @blockCount, @roomCount, @totalCapacity, @updatedAt);
      `);
  }

  for (let i = 0; i < rooms.length; i += 25) {
    const chunk = rooms.slice(i, i + 25);
    const req = targetPool.request().input('updatedAt', sql.VarChar(50), now);
    const valueClauses = chunk.map((rm, idx) => {
      req.input(`id${idx}`, sql.VarChar(160), clipStr(rm.id, 160));
      req.input(`c${idx}`, sql.VarChar(120), clipStr(rm.campName, 120));
      req.input(`b${idx}`, sql.VarChar(50), clipStr(rm.blockNo, 50));
      req.input(`r${idx}`, sql.VarChar(50), clipStr(rm.roomNo, 50));
      req.input(`q${idx}`, sql.VarChar(50), clipStr(rm.bedQty, 50));
      req.input(`cap${idx}`, sql.Int, rm.capacity);
      return `(@id${idx}, @c${idx}, @b${idx}, @r${idx}, @q${idx}, @cap${idx}, @updatedAt)`;
    });
    await req.query(`
      INSERT INTO dbo.CampRoomsMaster (id, campName, blockNo, roomNo, bedQty, capacity, updatedAt)
      VALUES ${valueClauses.join(', ')};
    `);
  }
  return { facilities: facilities.length, rooms: rooms.length };
};

export const dbSyncCampHierarchy = async (campHierarchy) => {
  await connectToFabricFast(3000);
  if (!pool || !pool.connected) return { facilities: 0, rooms: 0, synced: false };
  await ensureFabricSchema(pool);
  const res = await syncCampHierarchyWithPool(pool, campHierarchy);
  return { ...res, synced: true };
};

export const dbSyncAllContractors = async (contractors = []) => {
  await connectToFabricFast(3000);
  if (!pool || !pool.connected) return { count: 0, synced: false };
  await ensureFabricSchema(pool);
  const existingRes = await pool.request().query('SELECT id FROM dbo.ContractorsMaster;');
  const existingIds = new Set((existingRes?.recordset || []).map(r => String(r.id)));
  const toInsert = [];
  const toUpdate = [];
  for (const raw of contractors) {
    const c = normalizeContractorRecord(raw);
    if (existingIds.has(c.id)) toUpdate.push(c);
    else {
      existingIds.add(c.id);
      toInsert.push(c);
    }
  }
  for (let i = 0; i < toInsert.length; i += 20) {
    const chunk = toInsert.slice(i, i + 20);
    const req = pool.request();
    const values = chunk.map((c, idx) => {
      req
        .input(`id${idx}`, sql.VarChar(50), clipStr(c.id, 50))
        .input(`cc${idx}`, sql.VarChar(50), clipStr(c.contractorCode, 50))
        .input(`lc${idx}`, sql.VarChar(20), clipStr(c.locationCode, 20))
        .input(`ln${idx}`, sql.VarChar(200), clipStr(c.locationName, 200))
        .input(`cn${idx}`, sql.VarChar(200), clipStr(c.companyName, 200))
        .input(`lic${idx}`, sql.VarChar(100), clipStr(c.licenseNo, 100))
        .input(`dep${idx}`, sql.VarChar(100), clipStr(c.department, 100))
        .input(`cp${idx}`, sql.VarChar(200), clipStr(c.contactPerson, 200))
        .input(`cm${idx}`, sql.VarChar(30), clipStr(c.contactMobile, 30))
        .input(`em${idx}`, sql.VarChar(200), clipStr(c.email, 200))
        .input(`ad${idx}`, sql.VarChar(500), clipStr(c.address, 500))
        .input(`reg${idx}`, sql.VarChar(100), clipStr(c.registrationNo, 100))
        .input(`ll${idx}`, sql.VarChar(100), clipStr(c.labourLicenseNo, 100))
        .input(`pf${idx}`, sql.VarChar(100), clipStr(c.pfCode, 100))
        .input(`es${idx}`, sql.VarChar(100), clipStr(c.esicCode, 100))
        .input(`gst${idx}`, sql.VarChar(50), clipStr(c.gstNo, 50))
        .input(`pan${idx}`, sql.VarChar(50), clipStr(c.panNo, 50))
        .input(`vf${idx}`, sql.VarChar(50), clipStr(c.validFrom, 50))
        .input(`vu${idx}`, sql.VarChar(50), clipStr(c.validUpto, 50))
        .input(`st${idx}`, sql.VarChar(30), clipStr(c.status, 30))
        .input(`ca${idx}`, sql.VarChar(50), clipStr(c.createdAt, 50));
      return `(@id${idx}, @cc${idx}, @lc${idx}, @ln${idx}, @cn${idx}, @lic${idx}, @dep${idx}, @cp${idx}, @cm${idx}, @em${idx}, @ad${idx}, @reg${idx}, @ll${idx}, @pf${idx}, @es${idx}, @gst${idx}, @pan${idx}, @vf${idx}, @vu${idx}, @st${idx}, @ca${idx})`;
    });
    await req.query(`
      INSERT INTO dbo.ContractorsMaster (
        id, contractorCode, locationCode, locationName, companyName, licenseNo,
        department, contactPerson, contactMobile, email, address, registrationNo,
        labourLicenseNo, pfCode, esicCode, gstNo, panNo, validFrom, validUpto, status, createdAt
      ) VALUES ${values.join(', ')};
    `);
  }
  for (const c of toUpdate) {
    await upsertContractorInFabric(pool, c);
  }
  return { count: contractors.length, inserted: toInsert.length, updated: toUpdate.length, synced: true };
};

export const dbSyncAllLocations = async (locations = []) => {
  await connectToFabricFast(3000);
  if (!pool || !pool.connected) return { count: 0, synced: false };
  await ensureFabricSchema(pool);
  const now = new Date().toISOString();
  let count = 0;
  for (const loc of locations) {
    const cleanCode = String(loc.locationCode || '').trim().toUpperCase();
    const id = loc.id || `LOC-${cleanCode || Date.now().toString().slice(-6)}`;
    await pool.request()
      .input('id', sql.VarChar(50), clipStr(id, 50))
      .input('locationCode', sql.VarChar(20), clipStr(cleanCode, 20))
      .input('locationName', sql.VarChar(200), clipStr(loc.locationName || '', 200))
      .input('status', sql.VarChar(30), clipStr(loc.status || 'ACTIVE', 30))
      .input('createdAt', sql.VarChar(50), clipStr(loc.createdAt || now, 50))
      .query(`
        IF EXISTS (SELECT 1 FROM dbo.LocationsMaster WHERE id = @id)
          UPDATE dbo.LocationsMaster SET locationCode = @locationCode, locationName = @locationName, status = @status WHERE id = @id;
        ELSE
          INSERT INTO dbo.LocationsMaster (id, locationCode, locationName, status, createdAt) VALUES (@id, @locationCode, @locationName, @status, @createdAt);
      `);
    count += 1;
  }
  return { count, synced: true };
};

const upsertUserWithPool = async (targetPool, u) => {
  if (!targetPool || !targetPool.connected || !u?.id) return;
  const now = new Date().toISOString();
  await targetPool.request()
    .input('id', sql.VarChar(50), clipStr(u.id, 50))
    .input('name', sql.VarChar(200), clipStr(u.name || u.email || 'User', 200))
    .input('email', sql.VarChar(200), clipStr((u.email || '').toLowerCase(), 200))
    .input('role', sql.VarChar(50), clipStr(u.role || 'HR', 50))
    .input('designation', sql.VarChar(200), clipStr(u.designation || '', 200))
    .input('department', sql.VarChar(200), clipStr(u.department || '', 200))
    .input('status', sql.VarChar(20), clipStr(u.status || 'ACTIVE', 20))
    .input('aliasesJson', sql.VarChar(1000), clipStr(JSON.stringify(Array.isArray(u.aliases) ? u.aliases : []), 1000))
    .input('passwordHash', sql.VarChar(255), clipStr(u.passwordHash || '', 255))
    .input('locationCode', sql.VarChar(20), clipStr(u.locationCode || 'ALL', 20))
    .input('permissionsJson', sql.VarChar(1000), u.permissions ? clipStr(JSON.stringify(u.permissions), 1000) : '')
    .input('receiveEmails', sql.Bit, u.receiveEmails !== false ? 1 : 0)
    .input('signature', sql.VarChar(sql.MAX), u.signature ? String(u.signature) : '')
    .input('createdAt', sql.VarChar(50), clipStr(u.createdAt || now, 50))
    .input('updatedAt', sql.VarChar(50), now)
    .input('passwordUpdatedAt', sql.VarChar(50), clipStr(u.passwordUpdatedAt || '', 50))
    .input('signatureUpdatedAt', sql.VarChar(50), clipStr(u.signatureUpdatedAt || '', 50))
    .query(`
      IF EXISTS (SELECT 1 FROM dbo.SystemUsers WHERE id = @id)
      BEGIN
        UPDATE dbo.SystemUsers SET
          name = @name,
          email = @email,
          role = @role,
          designation = @designation,
          department = @department,
          status = @status,
          aliasesJson = @aliasesJson,
          passwordHash = CASE WHEN @passwordHash <> '' THEN @passwordHash ELSE passwordHash END,
          locationCode = @locationCode,
          permissionsJson = NULLIF(@permissionsJson, ''),
          receiveEmails = @receiveEmails,
          signature = NULLIF(@signature, ''),
          updatedAt = @updatedAt,
          passwordUpdatedAt = COALESCE(NULLIF(@passwordUpdatedAt, ''), passwordUpdatedAt),
          signatureUpdatedAt = COALESCE(NULLIF(@signatureUpdatedAt, ''), signatureUpdatedAt)
        WHERE id = @id;
      END
      ELSE
      BEGIN
        INSERT INTO dbo.SystemUsers (
          id, name, email, role, designation, department, status,
          aliasesJson, passwordHash, locationCode, permissionsJson,
          receiveEmails, signature, createdAt, updatedAt, passwordUpdatedAt, signatureUpdatedAt
        ) VALUES (
          @id, @name, @email, @role, @designation, @department, @status,
          @aliasesJson, NULLIF(@passwordHash, ''), @locationCode, NULLIF(@permissionsJson, ''),
          @receiveEmails, NULLIF(@signature, ''), @createdAt, @updatedAt, NULLIF(@passwordUpdatedAt, ''), NULLIF(@signatureUpdatedAt, '')
        );
      END
    `);
};

export const dbUpsertUser = async (userObj) => {
  await connectToFabricFast(2000);
  if (!pool || !pool.connected) return false;
  try {
    await ensureFabricSchema(pool);
    await upsertUserWithPool(pool, userObj);
    return true;
  } catch (err) {
    console.warn('[Microsoft Fabric] SystemUsers upsert error:', err.message);
    return false;
  }
};

export const dbDeleteUserById = async (userId) => {
  await connectToFabricFast(2000);
  if (!pool || !pool.connected || !userId) return false;
  try {
    await ensureFabricSchema(pool);
    await pool.request().input('id', sql.VarChar(50), clipStr(userId, 50)).query('DELETE FROM dbo.SystemUsers WHERE id = @id;');
    return true;
  } catch (err) {
    console.warn('[Microsoft Fabric] SystemUsers delete error:', err.message);
    return false;
  }
};

export const dbSyncAllUsers = async (accounts = [], removeMissing = false) => {
  await connectToFabricFast(3000);
  if (!pool || !pool.connected) return { count: 0, synced: false };
  await ensureFabricSchema(pool);
  const validIds = [];
  for (const acc of accounts) {
    if (!acc?.id) continue;
    validIds.push(acc.id);
    await upsertUserWithPool(pool, acc);
  }
  if (removeMissing && validIds.length > 0) {
    const req = pool.request();
    const params = validIds.map((id, idx) => {
      req.input(`uid${idx}`, sql.VarChar(50), clipStr(id, 50));
      return `@uid${idx}`;
    });
    await req.query(`DELETE FROM dbo.SystemUsers WHERE id NOT IN (${params.join(', ')});`);
  }
  return { count: validIds.length, synced: true };
};

export const dbSaveAppConfig = async (configKey, configObj) => {
  await connectToFabricFast(2000);
  if (!pool || !pool.connected || !configKey) return false;
  try {
    await ensureFabricSchema(pool);
    const now = new Date().toISOString();
    await pool.request()
      .input('configKey', sql.VarChar(100), clipStr(configKey, 100))
      .input('configJson', sql.VarChar(sql.MAX), JSON.stringify(configObj ?? {}))
      .input('updatedAt', sql.VarChar(50), now)
      .query(`
        IF EXISTS (SELECT 1 FROM dbo.AppConfigStore WHERE configKey = @configKey)
          UPDATE dbo.AppConfigStore SET configJson = @configJson, updatedAt = @updatedAt WHERE configKey = @configKey;
        ELSE
          INSERT INTO dbo.AppConfigStore (configKey, configJson, updatedAt) VALUES (@configKey, @configJson, @updatedAt);
      `);
    return true;
  } catch (err) {
    console.warn(`[Microsoft Fabric] AppConfigStore save error (${configKey}):`, err.message);
    return false;
  }
};

const upsertEmailLogWithPool = async (targetPool, logEntry) => {
  if (!targetPool || !targetPool.connected || !logEntry?.id) return;
  await targetPool.request()
    .input('id', sql.VarChar(80), clipStr(logEntry.id, 80))
    .input('timestamp', sql.VarChar(50), clipStr(logEntry.timestamp || new Date().toISOString(), 50))
    .input('transitionKey', sql.VarChar(80), clipStr(logEntry.transitionKey || '', 80))
    .input('workerId', sql.VarChar(50), clipStr(logEntry.workerId || '', 50))
    .input('assignedWorkerId', sql.VarChar(50), clipStr(logEntry.assignedWorkerId || '', 50))
    .input('workerName', sql.VarChar(200), clipStr(logEntry.workerName || '', 200))
    .input('nextRolesJson', sql.VarChar(300), clipStr(JSON.stringify(logEntry.nextRoles || []), 300))
    .input('recipientsJson', sql.VarChar(2000), clipStr(JSON.stringify(logEntry.recipients || []), 2000))
    .input('ccRecipientsJson', sql.VarChar(2000), clipStr(JSON.stringify(logEntry.ccRecipients || []), 2000))
    .input('subject', sql.VarChar(500), clipStr(logEntry.subject || '', 500))
    .input('status', sql.VarChar(40), clipStr(logEntry.status || '', 40))
    .input('messageId', sql.VarChar(200), clipStr(logEntry.messageId || '', 200))
    .input('error', sql.VarChar(1000), clipStr(logEntry.error || '', 1000))
    .query(`
      IF NOT EXISTS (SELECT 1 FROM dbo.EmailNotificationLogs WHERE id = @id)
      INSERT INTO dbo.EmailNotificationLogs (
        id, timestamp, transitionKey, workerId, assignedWorkerId, workerName,
        nextRolesJson, recipientsJson, ccRecipientsJson, subject, status, messageId, error
      ) VALUES (
        @id, @timestamp, @transitionKey, @workerId, @assignedWorkerId, @workerName,
        @nextRolesJson, @recipientsJson, @ccRecipientsJson, @subject, @status, @messageId, @error
      );
    `);
};

export const dbLogEmailNotification = async (logEntry) => {
  await connectToFabricFast(1500);
  if (!pool || !pool.connected) return false;
  try {
    await ensureFabricSchema(pool);
    await upsertEmailLogWithPool(pool, logEntry);
    return true;
  } catch (err) {
    console.warn('[Microsoft Fabric] Email log sync error:', err.message);
    return false;
  }
};

export const dbSyncEmailLogsBatch = async (logs = []) => {
  await connectToFabricFast(3000);
  if (!pool || !pool.connected) return { count: 0, inserted: 0, synced: false };
  await ensureFabricSchema(pool);
  const existingRes = await pool.request().query('SELECT id FROM dbo.EmailNotificationLogs;');
  const existingIds = new Set((existingRes?.recordset || []).map(r => String(r.id)));
  let inserted = 0;
  for (const item of logs) {
    if (!item?.id || existingIds.has(String(item.id))) continue;
    await upsertEmailLogWithPool(pool, item);
    existingIds.add(String(item.id));
    inserted += 1;
  }
  return { count: logs.length, inserted, synced: true };
};

export const dbSyncAuditLogsBatch = async (logs = []) => {
  await connectToFabricFast(3000);
  if (!pool || !pool.connected) return { count: 0, inserted: 0, synced: false };
  await ensureFabricSchema(pool);
  const existingRes = await pool.request().query('SELECT logId FROM dbo.AuditTrailLogs;');
  const existingIds = new Set((existingRes?.recordset || []).map(r => String(r.logId)));
  let inserted = 0;
  for (const raw of logs) {
    const entry = mapAuditSqlRow(raw);
    const logId = entry.logId;
    if (!logId || existingIds.has(logId)) continue;
    await upsertAuditLogWithPool(pool, entry);
    existingIds.add(logId);
    inserted += 1;
  }
  if (Array.isArray(fallbackAuditLogs) && fallbackAuditLogs.length > 0) {
    fallbackAuditLogs = fallbackAuditLogs.map(item => {
      const id = String(item?.logId || item?.id || '').trim();
      if (!existingIds.has(id)) return item;
      const clean = { ...item };
      delete clean._fabricPendingSync;
      return clean;
    });
    saveJsonStore(AUDIT_STORE_PATH, fallbackAuditLogs);
  }
  return { count: logs.length, inserted, synced: true };
};

const parseRawResponseSafe = (rawJson, fallbackObj = null) => {
  if (fallbackObj && typeof fallbackObj === 'object') return fallbackObj;
  if (!rawJson) return null;
  try { return JSON.parse(rawJson); } catch { return null; }
};

const upsertCwmsPushLogWithPool = async (targetPool, logEntry) => {
  if (!targetPool || !targetPool.connected || !logEntry?.id) return;
  const serializedRaw = typeof logEntry.rawResponseJson === 'string'
    ? logEntry.rawResponseJson
    : JSON.stringify(logEntry.rawResponse ?? null);
  await targetPool.request()
    .input('id', sql.VarChar(80), clipStr(logEntry.id, 80))
    .input('timestamp', sql.VarChar(50), clipStr(logEntry.timestamp || new Date().toISOString(), 50))
    .input('batchId', sql.VarChar(80), clipStr(logEntry.batchId || 'SINGLE', 80))
    .input('workerId', sql.VarChar(50), clipStr(logEntry.workerId || '', 50))
    .input('assignedWorkerId', sql.VarChar(50), clipStr(logEntry.assignedWorkerId || '', 50))
    .input('workerName', sql.VarChar(200), clipStr(logEntry.workerName || '', 200))
    .input('contractorName', sql.VarChar(200), clipStr(logEntry.contractorName || '', 200))
    .input('contractorCode', sql.VarChar(50), clipStr(logEntry.contractorCode || '', 50))
    .input('siteCode', sql.VarChar(20), clipStr(logEntry.siteCode || '', 20))
    .input('deptCode', sql.VarChar(30), clipStr(logEntry.deptCode || '', 30))
    .input('divisionCode', sql.VarChar(30), clipStr(logEntry.divisionCode || '', 30))
    .input('designationCode', sql.VarChar(30), clipStr(logEntry.designationCode || '', 30))
    .input('categoryCode', sql.VarChar(30), clipStr(logEntry.categoryCode || '', 30))
    .input('status', sql.VarChar(30), clipStr(logEntry.status || 'FAILED', 30))
    .input('apiStatus', sql.Int, Number.isFinite(Number(logEntry.apiStatus)) ? Number(logEntry.apiStatus) : null)
    .input('message', sql.VarChar(1000), clipStr(logEntry.message || '', 1000))
    .input('rawResponseJson', sql.VarChar(sql.MAX), serializedRaw || '')
    .input('pushedBy', sql.VarChar(200), clipStr(logEntry.pushedBy || '', 200))
    .input('pushedByEmail', sql.VarChar(200), clipStr(logEntry.pushedByEmail || '', 200))
    .input('pushedByRole', sql.VarChar(30), clipStr(logEntry.pushedByRole || 'IT', 30))
    .query(`
      IF NOT EXISTS (SELECT 1 FROM dbo.CwmsPushLogs WHERE id = @id)
      INSERT INTO dbo.CwmsPushLogs (
        id, timestamp, batchId, workerId, assignedWorkerId, workerName, contractorName, contractorCode,
        siteCode, deptCode, divisionCode, designationCode, categoryCode, status, apiStatus, message,
        rawResponseJson, pushedBy, pushedByEmail, pushedByRole
      ) VALUES (
        @id, @timestamp, @batchId, @workerId, @assignedWorkerId, @workerName, @contractorName, @contractorCode,
        @siteCode, @deptCode, @divisionCode, @designationCode, @categoryCode, @status, @apiStatus, @message,
        @rawResponseJson, @pushedBy, @pushedByEmail, @pushedByRole
      );
    `);
};

export const dbLogCwmsPushResult = async (entry) => {
  const now = entry?.timestamp || new Date().toISOString();
  const id = entry?.id || `CWMSLOG-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  const rawResponse = parseRawResponseSafe(entry?.rawResponseJson, entry?.rawResponse || null);
  const rawResponseJson = entry?.rawResponseJson || (rawResponse ? JSON.stringify(rawResponse) : '');
  const normalized = {
    id,
    timestamp: now,
    batchId: String(entry?.batchId || 'SINGLE').slice(0, 80),
    workerId: String(entry?.workerId || '').slice(0, 50),
    assignedWorkerId: String(entry?.assignedWorkerId || '').slice(0, 50),
    workerName: String(entry?.workerName || '').slice(0, 200),
    contractorName: String(entry?.contractorName || '').slice(0, 200),
    contractorCode: String(entry?.contractorCode || '').slice(0, 50),
    siteCode: String(entry?.siteCode || '').slice(0, 20),
    deptCode: String(entry?.deptCode || '').slice(0, 30),
    divisionCode: String(entry?.divisionCode || '').slice(0, 30),
    designationCode: String(entry?.designationCode || '').slice(0, 30),
    categoryCode: String(entry?.categoryCode || '').slice(0, 30),
    status: String(entry?.status || 'FAILED').toUpperCase(),
    apiStatus: Number.isFinite(Number(entry?.apiStatus)) ? Number(entry.apiStatus) : null,
    message: String(entry?.message || '').slice(0, 1000),
    rawResponse,
    rawResponseJson,
    pushedBy: String(entry?.pushedBy || '').slice(0, 200),
    pushedByEmail: String(entry?.pushedByEmail || '').slice(0, 200),
    pushedByRole: String(entry?.pushedByRole || 'IT').slice(0, 30)
  };

  fallbackCwmsPushLogs.unshift(normalized);
  if (fallbackCwmsPushLogs.length > 10000) {
    fallbackCwmsPushLogs = fallbackCwmsPushLogs.slice(0, 10000);
  }
  saveJsonStore(CWMS_PUSH_LOGS_STORE_PATH, fallbackCwmsPushLogs);

  await connectToFabricFast(1500);
  if (pool && pool.connected) {
    try {
      await ensureFabricSchema(pool);
      await upsertCwmsPushLogWithPool(pool, normalized);
    } catch (err) {
      console.warn('[Microsoft Fabric] CWMS push log sync error:', err.message);
    }
  }
  return normalized;
};

export const dbGetCwmsPushLogs = async ({ workerId = '', siteCode = '', status = '', batchId = '', search = '', limit = 500 } = {}) => {
  const safeLimit = Math.min(5000, Math.max(1, Number(limit) || 500));
  const byId = new Map();
  for (const item of fallbackCwmsPushLogs) {
    if (item?.id) {
      byId.set(item.id, {
        ...item,
        rawResponse: parseRawResponseSafe(item.rawResponseJson, item.rawResponse)
      });
    }
  }

  await connectToFabricFast(1500);
  if (pool && pool.connected) {
    try {
      await ensureFabricSchema(pool);
      const req = new sql.Request(pool);
      const clauses = [];
      if (workerId) {
        req.input('workerId', sql.VarChar(50), clipStr(workerId, 50));
        clauses.push('workerId = @workerId');
      }
      if (siteCode) {
        req.input('siteCode', sql.VarChar(20), clipStr(siteCode, 20));
        clauses.push('siteCode = @siteCode');
      }
      if (status) {
        req.input('status', sql.VarChar(30), clipStr(status.toUpperCase(), 30));
        clauses.push('status = @status');
      }
      if (batchId) {
        req.input('batchId', sql.VarChar(80), clipStr(batchId, 80));
        clauses.push('batchId = @batchId');
      }
      const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
      const qRes = await req.query(`SELECT TOP ${safeLimit} * FROM dbo.CwmsPushLogs ${whereSql} ORDER BY timestamp DESC;`);
      for (const row of qRes?.recordset || []) {
        byId.set(row.id, {
          id: row.id,
          timestamp: row.timestamp,
          batchId: row.batchId || 'SINGLE',
          workerId: row.workerId || '',
          assignedWorkerId: row.assignedWorkerId || '',
          workerName: row.workerName || '',
          contractorName: row.contractorName || '',
          contractorCode: row.contractorCode || '',
          siteCode: row.siteCode || '',
          deptCode: row.deptCode || '',
          divisionCode: row.divisionCode || '',
          designationCode: row.designationCode || '',
          categoryCode: row.categoryCode || '',
          status: row.status || 'FAILED',
          apiStatus: row.apiStatus ?? null,
          message: row.message || '',
          rawResponse: parseRawResponseSafe(row.rawResponseJson, null),
          pushedBy: row.pushedBy || '',
          pushedByEmail: row.pushedByEmail || '',
          pushedByRole: row.pushedByRole || 'IT'
        });
      }
    } catch (err) {
      console.warn('[Microsoft Fabric] dbGetCwmsPushLogs fallback notice:', err.message);
    }
  }

  const cleanWorkerId = String(workerId || '').trim();
  const cleanSite = String(siteCode || '').trim();
  const cleanStatus = String(status || '').trim().toUpperCase();
  const cleanBatch = String(batchId || '').trim();
  const cleanSearch = String(search || '').trim().toLowerCase();

  return Array.from(byId.values())
    .filter(item => {
      if (cleanWorkerId && item.workerId !== cleanWorkerId) return false;
      if (cleanSite && cleanSite !== 'ALL' && item.siteCode !== cleanSite) return false;
      if (cleanStatus && cleanStatus !== 'ALL' && String(item.status || '').toUpperCase() !== cleanStatus) return false;
      if (cleanBatch && item.batchId !== cleanBatch) return false;
      if (cleanSearch) {
        const hay = `${item.workerId} ${item.assignedWorkerId} ${item.workerName} ${item.contractorName} ${item.siteCode} ${item.message} ${item.batchId}`.toLowerCase();
        if (!hay.includes(cleanSearch)) return false;
      }
      return true;
    })
    .sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')))
    .slice(0, safeLimit);
};

export const dbSyncCwmsPushLogsBatch = async (logs = []) => {
  const source = Array.isArray(logs) && logs.length > 0 ? logs : fallbackCwmsPushLogs;
  await connectToFabricFast(3000);
  if (!pool || !pool.connected) return { count: source.length, inserted: 0, synced: false };
  await ensureFabricSchema(pool);
  const existingRes = await pool.request().query('SELECT id FROM dbo.CwmsPushLogs;');
  const existingIds = new Set((existingRes?.recordset || []).map(r => String(r.id)));
  let inserted = 0;
  for (const item of source) {
    if (!item?.id || existingIds.has(String(item.id))) continue;
    await upsertCwmsPushLogWithPool(pool, item);
    existingIds.add(String(item.id));
    inserted += 1;
  }
  return { count: source.length, inserted, synced: true };
};

export const getActiveFabricPool = async () => {
  await connectToFabricFast(5000);
  if (pool && pool.connected) {
    await ensureFabricSchema(pool, true);
  }
  return pool;
};

export const dbHydrateStoresFromFabricIfMissing = async ({ usersStorePath, dailyReportConfigPath } = {}) => {
  await connectToFabricFast(4000);
  if (!pool || !pool.connected) return { hydrated: false };
  await ensureFabricSchema(pool, true);
  const res = { hydrated: true, usersRestored: false, dailyConfigRestored: false };
  const restoreConfigFile = async (configKey, targetPath, mode = 0o600) => {
    if (!targetPath || fs.existsSync(targetPath)) return false;
    const q = await pool.request()
      .input('configKey', sql.VarChar(100), configKey)
      .query('SELECT configJson FROM dbo.AppConfigStore WHERE configKey = @configKey;');
    const raw = q?.recordset?.[0]?.configJson;
    if (!raw) return false;
    const dir = path.dirname(targetPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(targetPath, JSON.stringify(JSON.parse(raw), null, 2), { encoding: 'utf8', mode });
    return true;
  };
  if (usersStorePath) {
    res.usersRestored = await restoreConfigFile('USERS_STORE_RAW', usersStorePath, 0o600).catch(() => false);
    if (!res.usersRestored && !fs.existsSync(usersStorePath)) {
      const uRes = await pool.request().query('SELECT * FROM dbo.SystemUsers;');
      const rows = uRes?.recordset || [];
      if (rows.length > 0) {
        const customUsers = rows.map(r => ({
          id: r.id,
          name: r.name,
          email: r.email,
          aliases: (() => { try { return JSON.parse(r.aliasesJson || '[]'); } catch { return []; } })(),
          passwordHash: r.passwordHash || null,
          role: r.role,
          designation: r.designation || '',
          department: r.department || '',
          locationCode: r.locationCode || 'ALL',
          permissions: (() => { try { return r.permissionsJson ? JSON.parse(r.permissionsJson) : null; } catch { return null; } })(),
          receiveEmails: r.receiveEmails !== false && r.receiveEmails !== 0,
          signature: r.signature || null,
          status: r.status || 'ACTIVE',
          createdAt: r.createdAt || new Date().toISOString()
        }));
        const dir = path.dirname(usersStorePath);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(usersStorePath, JSON.stringify({ customUsers }, null, 2), { encoding: 'utf8', mode: 0o600 });
        res.usersRestored = true;
      }
    }
  }
  if (dailyReportConfigPath) {
    res.dailyConfigRestored = await restoreConfigFile('DAILY_REPORT_CONFIG', dailyReportConfigPath, 0o600).catch(() => false);
  }
  return res;
};

export const dbSyncMasterSnapshotToFabric = async ({ force = false } = {}) => {
  await connectToFabricFast(5000);
  if (!pool || !pool.connected) {
    return { synced: false, reason: 'Fabric offline' };
  }
  await ensureFabricSchema(pool, true);

  const countTable = async (tbl) => {
    const r = await pool.request().query(`SELECT COUNT(*) AS cnt FROM dbo.${tbl};`);
    return Number(r?.recordset?.[0]?.cnt || 0);
  };

  const contractors = Array.isArray(fallbackContractorsCache) && fallbackContractorsCache.length > 0
    ? fallbackContractorsCache
    : loadJsonStore(CONTRACTORS_STORE_PATH, []);
  const locations = Array.isArray(fallbackLocationsCache) && fallbackLocationsCache.length > 0
    ? fallbackLocationsCache
    : loadJsonStore(LOCATIONS_STORE_PATH, DEFAULT_LOCATIONS);
  const dropdowns = fallbackDropdownMastersCache && typeof fallbackDropdownMastersCache === 'object'
    ? fallbackDropdownMastersCache
    : loadJsonStore(DROPDOWN_MASTERS_STORE_PATH, null);
  const auditLogs = Array.isArray(fallbackAuditLogs) && fallbackAuditLogs.length > 0
    ? fallbackAuditLogs
    : loadJsonStore(AUDIT_STORE_PATH, []);

  const summary = {
    synced: true,
    contractors: 0,
    locations: 0,
    dropdownMastersSaved: false,
    campFacilities: 0,
    campRooms: 0,
    auditInserted: 0
  };

  if (contractors.length > 0 && (force || (await countTable('ContractorsMaster')) < contractors.length)) {
    const r = await dbSyncAllContractors(contractors);
    summary.contractors = r.count;
  }

  if (locations.length > 0 && (force || (await countTable('LocationsMaster')) < locations.length)) {
    const r = await dbSyncAllLocations(locations);
    summary.locations = r.count;
  }

  if (dropdowns && typeof dropdowns === 'object') {
    const dmCount = await countTable('DropdownMastersConfig');
    const crCount = await countTable('CampRoomsMaster');
    const expectedRooms = Object.values(dropdowns.campHierarchy || {}).reduce((acc, c) => {
      const blocks = c?.blocks && typeof c.blocks === 'object' ? Object.values(c.blocks) : [];
      return acc + blocks.reduce((bAcc, list) => bAcc + (Array.isArray(list) ? list.length : 0), 0);
    }, 0);
    if (force || dmCount === 0 || (expectedRooms > 0 && crCount !== expectedRooms)) {
      await dbSaveDropdownMasters(dropdowns);
      summary.dropdownMastersSaved = true;
      summary.campFacilities = await countTable('CampFacilities');
      summary.campRooms = await countTable('CampRoomsMaster');
    }
  }

  if (auditLogs.length > 0) {
    const r = await dbSyncAuditLogsBatch(auditLogs);
    summary.auditInserted = r.inserted || 0;
  }

  return summary;
};
