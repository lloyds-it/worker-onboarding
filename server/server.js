// ============================================================================
// ENTERPRISE REST API BACKEND - MICROSOFT FABRIC GATEWAY
// Project: Lloyds Metals & Energy / Lloyds Infra - Worker Onboarding
// Server: 2xv4ddeoefeuhhgixzuzuy3udm-27j34hcgadaudjerknvakpsfle.database.fabric.microsoft.com
// Database: Worker_onboarding-44af8b36-2300-4f9e-a591-53248d3d454e
// Security: OWASP ASVS 5.0 Compliant (JWT, RBAC, Helmet, Bcrypt Hashing)
// ============================================================================

import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import os from 'os';
import dns from 'dns';
import crypto from 'crypto';
import zlib from 'zlib';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import helmet from 'helmet';

// Ensure IPv4 first on Linux servers to avoid AAAA/IPv6 connection timeouts
try {
  dns.setDefaultResultOrder('ipv4first');
} catch (e) { }

import {
  connectToFabric,
  getConnectionStatus,
  testFabricConnection,
  startDeviceCodeLogin,
  getAuthStatus,
  dbGetAllWorkers,
  dbGetWorkersSnapshot,
  dbGetWorkerById,
  dbGetDueMedicalFollowUpWorkers,
  dbGetWorkerPhotos,
  dbGetWorkerAadhaarDoc,
  dbReserveWorkerHR,
  dbRegisterWorkerHR,
  dbUpdateWorkerPhoto,
  dbUpdateWorkerAadhaarDoc,
  dbTransferWorker,
  dbUpdateMedical,
  dbUpdateSafety,
  dbUpdateCwmsData,
  dbUpdateIT,
  dbUpdateCamp,
  dbOverrideWorkerStage,
  reconcileWorkersInFabric,
  flushPendingSyncToFabric,
  schedulePendingSyncFlush,
  dbLogAudit,
  dbGetAuditLogs,
  getAuditLedgerMeta,
  dbLogCwmsPushResult,
  dbGetCwmsPushLogs,
  dbSyncCwmsPushLogsBatch,
  dbGetAllContractors,
  dbSaveContractor,
  dbDeleteContractor,
  dbGetAllLocations,
  dbSaveLocation,
  dbDeleteLocation,
  dbGetDropdownMasters,
  dbSaveDropdownMasters,
  dbSyncAllUsers,
  dbDeleteUserById,
  dbSaveAppConfig,
  dbSyncEmailLogsBatch,
  dbSyncMasterSnapshotToFabric,
  dbHydrateStoresFromFabricIfMissing,
  getActiveFabricPool,
  closeFabricPool,
  flushJsonStoresSync
} from './fabricDb.js';
import {
  notifyNextStageUsers,
  sendAccountCreatedEmail,
  sendPasswordResetEmail,
  sendMedicalFollowUpEmail,
  getEmailLogs,
  getSmtpStatus,
  sendTestEmail,
  getStageRecipientCoverage,
  getDailyReportConfig,
  updateDailyReportConfig,
  buildDailySummaryReport,
  sendDailySummaryReport,
  shouldTriggerAutoDailySummaryNow,
  getIstDateKey,
  normalizeEmailList
} from './emailService.js';
import { pushWorkerToCwms } from './cwmsService.js';
import {
  resolveWorkerCwmsFields,
  resolveCwmsCategorySkilled,
  resolveCwmsDeptFromContractor,
  resolveCwmsSiteFromLocation
} from '../src/types/cwmsMasters.js';
import {
  createDriveSyncManager,
  buildDriveOAuthConsentUrl,
  exchangeAuthorizationCodeForTokens,
  saveDriveOAuthConfig,
  getDriveConfig
} from './googleDriveService.js';

dotenv.config();

const driveSyncManager = createDriveSyncManager({
  getWorkers: dbGetAllWorkers,
  getPhotosByIds: dbGetWorkerPhotos
});

const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT || 5000;

export const resolveJwtSecret = () => {
  const fromEnv = (process.env.JWT_SECRET || '').trim();
  if (fromEnv) {
    if (process.env.NODE_ENV === 'production' && fromEnv.length < 32) {
      throw new Error('Fatal: JWT_SECRET must be at least 32 characters in production.');
    }
    return fromEnv;
  }
  const secretPath = path.join(process.cwd(), 'server', 'data', '.jwt_secret');
  try {
    if (fs.existsSync(secretPath)) {
      const existing = fs.readFileSync(secretPath, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    if (process.env.NODE_ENV === 'production' && process.env.VITEST !== 'true') {
      console.warn('[Security] Notice: JWT_SECRET missing from .env; generating persisted CSPRNG key in server/data/.jwt_secret.');
    }
    const dir = path.dirname(secretPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const generated = crypto.randomBytes(48).toString('hex');
    fs.writeFileSync(secretPath, generated, { mode: 0o600 });
    return generated;
  } catch (e) {
    if (process.env.NODE_ENV === 'production' && process.env.VITEST !== 'true') {
      throw new Error('Fatal: Unable to load or persist a >= 32-character JWT_SECRET in production.');
    }
    return crypto.randomBytes(48).toString('hex');
  }
};
const JWT_SECRET = resolveJwtSecret();

// 1. Enterprise Security Headers (Helmet)
const isProdEnv = process.env.NODE_ENV === 'production';
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
      imgSrc: ["'self'", "data:", "blob:", "https:"],
      connectSrc: isProdEnv
        ? ["'self'", process.env.APP_URL].filter(Boolean)
        : ["'self'", "http://localhost:3000", "http://127.0.0.1:3000", "http://localhost:5173", "http://127.0.0.1:5173", "ws://localhost:3000", "ws://localhost:5173"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'none'"],
      upgradeInsecureRequests: null
    }
  },
  crossOriginEmbedderPolicy: false,
  frameguard: { action: 'deny' }
}));

// 2. Strict CORS Configuration
const allowedOrigins = [
  'https://taskai.lloyds.in',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5000',
  'http://127.0.0.1:5000',
  'http://localhost:5050',
  'http://127.0.0.1:5050',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  process.env.APP_URL
].filter(Boolean);

const isLocalDevOrigin = (origin) =>
  !isProdEnv && /^https?:\/\/(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01]|52)\.\d+\.\d+|192\.168\.\d+\.\d+)(:\d+)?$/i.test(String(origin || ''));

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin) || isLocalDevOrigin(origin)) {
      return callback(null, true);
    }
    return callback(new Error('Blocked by CORS policy.'));
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true
}));

// Bounded sliding-window rate limiter (prevents brute force, email flooding & DoS)
const createRateLimiter = ({ windowMs = 15 * 60 * 1000, max = 60, message = 'Too many requests. Please slow down and try again shortly.' }) => {
  const buckets = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip || '127.0.0.1';
    if (buckets.size > 5000) {
      for (const [k, v] of buckets.entries()) {
        if (now - v.start >= windowMs) buckets.delete(k);
      }
    }
    const entry = buckets.get(key);
    if (!entry || now - entry.start >= windowMs) {
      buckets.set(key, { count: 1, start: now });
      return next();
    }
    entry.count += 1;
    if (entry.count > max) {
      return res.status(429).json({ success: false, error: message });
    }
    next();
  };
};

const resetRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 8,
  message: 'Too many password reset requests. Please wait 15 minutes before trying again.'
});
const workersReadLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 600,
  message: 'Worker roster refresh rate limit exceeded. Please wait a moment.'
});
const adminHeavyLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  max: 30,
  message: 'Too many heavy sync requests. Please wait before retrying.'
});

const cwmsPushLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  max: 600,
  message: 'CWMS push queue rate limit reached. Please pause briefly and resume.'
});

app.use(express.json({ limit: '10mb' }));

// Built-in lightweight gzip compression for JSON API payloads (cuts multi-MB photo rosters by 3x-5x)
app.use((req, res, next) => {
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (!acceptEncoding.includes('gzip')) return next();

  const origJson = res.json.bind(res);
  res.json = (body) => {
    try {
      const payload = Buffer.from(JSON.stringify(body));
      if (payload.length < 2048) {
        return origJson(body);
      }
      zlib.gzip(payload, { level: 6 }, (err, compressed) => {
        if (res.headersSent || res.writableEnded) {
          return;
        }
        if (err) {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          return res.end(payload);
        }
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(compressed);
      });
      return res;
    } catch (e) {
      return origJson(body);
    }
  };
  next();
});

// Resilient Subpath Normalization: seamlessly route requests with or without subpath prefix
app.use((req, res, next) => {
  if (req.url.startsWith('/workeronboarding/api')) {
    req.url = req.url.replace('/workeronboarding/api', '/api');
  } else if (req.url.startsWith('/onboarding/api')) {
    req.url = req.url.replace('/onboarding/api', '/api');
  }
  next();
});

// In-memory rate limiting map for login attempts
const loginAttempts = new Map();

// Default Account Seed Configurations (Reads from env; never falls back to hardcoded plaintext strings)
const DEFAULT_ACCOUNT_PASSWORDS = {
  'USR-ADMIN-01': process.env.ADMIN_PASSWORD || '',
  'USR-LEAD-01': process.env.LEADERSHIP_PASSWORD || '',
  'USR-CONT-01': process.env.CONTRACTOR_PASSWORD || '',
  'USR-CWMS-01': process.env.CWMS_PASSWORD || ''
};

const hashSeedPassword = (raw) => {
  const val = String(raw || '').trim();
  return val ? bcrypt.hashSync(val, 10) : null;
};

const SYSTEM_ACCOUNTS = [
  {
    id: 'USR-ADMIN-01',
    name: 'Kolli Hemanth',
    email: (process.env.ADMIN_EMAIL || 'hmk@lloyds.in').toLowerCase(),
    aliases: ['admin', 'hmk@lloyds.in', 'hmk', 'kolli', 'kolli.hemanth', 'admin@lloyds.in'],
    passwordHash: hashSeedPassword(DEFAULT_ACCOUNT_PASSWORDS['USR-ADMIN-01']),
    role: 'ADMIN',
    designation: 'Site Administrator & Chief Director',
    department: 'Site Administration & Master Control',
    receiveEmails: true
  },
  {
    id: 'USR-LEAD-01',
    name: 'Leadership',
    email: (process.env.LEADERSHIP_EMAIL || 'leadership@lloyds.in').toLowerCase(),
    aliases: ['leadership', 'president', 'director', 'leadership@lloyds.in', 'president@lloyds.in', 'director@lloyds.in'],
    passwordHash: hashSeedPassword(DEFAULT_ACCOUNT_PASSWORDS['USR-LEAD-01']),
    role: 'LEADERSHIP',
    designation: 'Leadership',
    department: 'Leadership',
    receiveEmails: true
  },
  {
    id: 'USR-CONT-01',
    name: 'Contractor Portal',
    email: (process.env.CONTRACTOR_EMAIL || 'contractor@lloyds.in').toLowerCase(),
    aliases: ['contractor', 'contractor@lloyds.in', 'agency', 'vendor'],
    passwordHash: hashSeedPassword(DEFAULT_ACCOUNT_PASSWORDS['USR-CONT-01']),
    role: 'CONTRACTOR',
    designation: 'Contractor Agency Representative',
    department: 'Contractor Agency Intake',
    receiveEmails: true
  },
  {
    id: 'USR-CWMS-01',
    name: 'CWMS Data Operator',
    email: (process.env.CWMS_EMAIL || 'cwms@lloyds.in').toLowerCase(),
    aliases: ['cwms', 'cwms@lloyds.in', 'cwms.data'],
    passwordHash: hashSeedPassword(DEFAULT_ACCOUNT_PASSWORDS['USR-CWMS-01']),
    role: 'CWMS',
    designation: 'CWMS Data Coordinator',
    department: 'CWMS Data Operations',
    receiveEmails: true
  }
];

// Persistent User Store (Stores custom changed passwords and uploaded digital signatures)
const USERS_STORE_PATH = path.join(process.cwd(), 'server', 'data', 'users_store.json');

const ensureDataDir = () => {
  try {
    const dir = path.dirname(USERS_STORE_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  } catch (e) {
    console.warn('[Store] Could not ensure data directory:', e.message);
  }
};

let userStoreCache = null;
let userStoreMtimeMs = -1;
let accountsSyncedVersion = -1;
let userStoreVersion = 0;
let allowUserFabricSync = false;
let userFabricSyncTimer = null;

const scheduleUserStoreFabricSync = () => {
  if (!allowUserFabricSync) return;
  if (userFabricSyncTimer) clearTimeout(userFabricSyncTimer);
  userFabricSyncTimer = setTimeout(() => {
    userFabricSyncTimer = null;
    try {
      syncAccountsWithStore();
      void dbSaveAppConfig('USERS_STORE_RAW', loadUserStore()).catch(() => {});
      void dbSyncAllUsers(SYSTEM_ACCOUNTS, true).catch(() => {});
    } catch (e) {
      console.warn('[Fabric Sync] Deferred user sync notice:', e.message);
    }
  }, 50);
};

const loadUserStore = () => {
  try {
    ensureDataDir();
    if (fs.existsSync(USERS_STORE_PATH)) {
      const stat = fs.statSync(USERS_STORE_PATH);
      if (userStoreCache && stat.mtimeMs === userStoreMtimeMs) {
        return userStoreCache;
      }
      const content = fs.readFileSync(USERS_STORE_PATH, 'utf8');
      userStoreCache = JSON.parse(content);
      userStoreMtimeMs = stat.mtimeMs;
      userStoreVersion += 1;
      return userStoreCache;
    }
  } catch (e) {
    console.warn('[Store] Could not read user store:', e.message);
  }
  return userStoreCache || {};
};

const saveUserStore = (store) => {
  try {
    ensureDataDir();
    fs.writeFileSync(USERS_STORE_PATH, JSON.stringify(store, null, 2), { encoding: 'utf8', mode: 0o600 });
    userStoreCache = store;
    try {
      userStoreMtimeMs = fs.statSync(USERS_STORE_PATH).mtimeMs;
    } catch (e) {
      userStoreMtimeMs = Date.now();
    }
    userStoreVersion += 1;
    scheduleUserStoreFabricSync();
  } catch (e) {
    console.error('[Store] Failed to write user store:', e.message);
  }
};

const TRUSTED_PORTAL_HOSTS = new Set(
  [
    ...allowedOrigins.map(u => {
      try { return new URL(u).host; } catch { return ''; }
    }),
    `localhost:${PORT}`,
    `127.0.0.1:${PORT}`
  ].filter(Boolean)
);

export const resolvePortalUrl = (req) => {
  const configured = (process.env.APP_URL || '').trim();
  if (configured) {
    return configured.endsWith('/') ? configured : `${configured}/`;
  }
  const rawHost = String(req?.get('host') || '').trim();
  const safeHost = TRUSTED_PORTAL_HOSTS.has(rawHost) ? rawHost : `localhost:${PORT}`;
  const rawProto = String(req?.headers['x-forwarded-proto'] || req?.protocol || 'http').toLowerCase();
  const safeProto = rawProto === 'https' && !safeHost.startsWith('localhost') && !safeHost.startsWith('127.0.0.1') ? 'https' : 'http';
  const sub = req?.originalUrl?.startsWith('/onboarding')
    ? '/onboarding/'
    : (req?.originalUrl?.startsWith('/workeronboarding') ? '/workeronboarding/' : '/');
  return `${safeProto}://${safeHost}${sub}`;
};

const createPasswordResetToken = (user, ttlMs = 60 * 60 * 1000) => {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const now = Date.now();
  const expiresAt = new Date(now + ttlMs).toISOString();

  const store = loadUserStore();
  const existingTokens = Array.isArray(store.resetTokens) ? store.resetTokens : [];
  store.resetTokens = existingTokens
    .filter(t => !t.used && new Date(t.expiresAt).getTime() > now)
    .concat([{
      tokenHash,
      userId: user.id,
      email: user.email.toLowerCase(),
      expiresAt,
      used: false,
      createdAt: new Date(now).toISOString()
    }]);
  saveUserStore(store);
  return { rawToken, expiresAt };
};

const findValidResetToken = (rawToken) => {
  if (!rawToken || typeof rawToken !== 'string') return null;
  const tokenHash = crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
  const store = loadUserStore();
  if (!Array.isArray(store.resetTokens)) return null;
  const now = Date.now();
  const entry = store.resetTokens.find(t => t.tokenHash === tokenHash && !t.used && new Date(t.expiresAt).getTime() > now);
  return entry ? { entry, store, tokenHash } : null;
};

const isBcryptHash = (val) => /^\$2[aby]\$\d{2}\$/.test(String(val || ''));

const isPasswordValid = (enteredPassword, storedHash) => {
  if (!enteredPassword || !isBcryptHash(storedHash)) return false;
  return bcrypt.compareSync(enteredPassword, storedHash);
};

const DEFAULT_USER_MASTER_CONFIG = {
  defaultPassword: process.env.DEFAULT_STAFF_PASSWORD || '',
  enforceDepartmentIsolation: true,
  allowSelfSignatureUpload: true,
  roles: {
    ADMIN: {
      label: 'Chief Administrator',
      department: 'Site Administration & Master Control',
      defaultDesignation: 'Site Administrator / Director',
      canViewAllStages: true,
      canExportReports: true,
      canManageMasters: true
    },
    HR: {
      label: 'HR Operations Team',
      department: 'Human Resources',
      defaultDesignation: 'HR Induction Officer',
      canViewAllStages: false,
      canExportReports: false,
      canManageMasters: false
    },
    MEDICAL: {
      label: 'Medical & Health Officer',
      department: 'Occupational Health & Medical Services',
      defaultDesignation: 'Medical Officer (CIH)',
      canViewAllStages: false,
      canExportReports: false,
      canManageMasters: false
    },
    SAFETY: {
      label: 'EHS Safety Officer',
      department: 'Environment, Health & Safety',
      defaultDesignation: 'EHS Safety Inspector',
      canViewAllStages: false,
      canExportReports: false,
      canManageMasters: false
    },
    CWMS: {
      label: 'CWMS Data Team',
      department: 'CWMS Data Operations',
      defaultDesignation: 'CWMS Data Coordinator',
      canViewAllStages: false,
      canExportReports: false,
      canManageMasters: false
    },
    IT: {
      label: 'IT Systems Specialist',
      department: 'Information Technology',
      defaultDesignation: 'IT Biometric Systems Lead',
      canViewAllStages: false,
      canExportReports: false,
      canManageMasters: false
    },
    CAMP: {
      label: 'Camp Accommodation Lead',
      department: 'Camp Administration (Gondwana)',
      defaultDesignation: 'Camp Housing Coordinator',
      canViewAllStages: false,
      canExportReports: false,
      canManageMasters: false
    },
    LEADERSHIP: {
      label: 'Leadership',
      department: 'Leadership',
      defaultDesignation: 'Leadership',
      canViewAllStages: false,
      canExportReports: false,
      canManageMasters: false
    },
    CONTRACTOR: {
      label: 'Contractor Agency Portal',
      department: 'Contractor Agency Intake',
      defaultDesignation: 'Contractor Agency Representative',
      canViewAllStages: false,
      canExportReports: false,
      canManageMasters: false
    }
  }
};

const mergeUserMasterConfig = (rawConfig) => {
  const incoming = rawConfig && typeof rawConfig === 'object' ? rawConfig : {};
  const mergedRoles = {};
  Object.keys(DEFAULT_USER_MASTER_CONFIG.roles).forEach(roleKey => {
    mergedRoles[roleKey] = {
      ...DEFAULT_USER_MASTER_CONFIG.roles[roleKey],
      ...(incoming.roles?.[roleKey] || {})
    };
  });
  return {
    ...DEFAULT_USER_MASTER_CONFIG,
    ...incoming,
    defaultPassword: (incoming.defaultPassword || DEFAULT_USER_MASTER_CONFIG.defaultPassword).trim() || DEFAULT_USER_MASTER_CONFIG.defaultPassword,
    roles: mergedRoles
  };
};

const getUserMasterConfig = () => {
  const store = loadUserStore();
  return mergeUserMasterConfig(store.userMasterConfig);
};

const syncAccountsWithStore = () => {
  const store = loadUserStore();
  if (accountsSyncedVersion === userStoreVersion) {
    return;
  }
  let modified = false;

  // 1. Sync custom passwords, signatures, status, and editable profile overrides for seed accounts
  SYSTEM_ACCOUNTS.forEach(acc => {
    if (store[acc.id]) {
      if (store[acc.id].password) {
        // Upgrade legacy plaintext passwords in store to bcrypt hash
        if (!store[acc.id].password.startsWith('$2a$') && !store[acc.id].password.startsWith('$2b$')) {
          store[acc.id].password = bcrypt.hashSync(store[acc.id].password, 10);
          modified = true;
        }
        acc.passwordHash = store[acc.id].password;
      }
      if (store[acc.id].signature !== undefined) acc.signature = store[acc.id].signature;
      if (store[acc.id].status) acc.status = store[acc.id].status;
      if (store[acc.id].name) acc.name = store[acc.id].name;
      if (store[acc.id].designation) acc.designation = store[acc.id].designation;
      if (store[acc.id].department) acc.department = store[acc.id].department;
      if (store[acc.id].locationCode !== undefined) acc.locationCode = store[acc.id].locationCode;
      if (store[acc.id].permissions !== undefined) acc.permissions = store[acc.id].permissions;
      if (store[acc.id].receiveEmails !== undefined) acc.receiveEmails = store[acc.id].receiveEmails !== false;
    }
  });

  // 2. Load custom users created via admin panel
  if (Array.isArray(store.customUsers)) {
    store.customUsers.forEach(customUser => {
      const idx = SYSTEM_ACCOUNTS.findIndex(a => a.id === customUser.id || a.email.toLowerCase() === customUser.email.toLowerCase());
      if (idx === -1) {
        SYSTEM_ACCOUNTS.push({
          id: customUser.id,
          name: customUser.name,
          email: customUser.email.toLowerCase(),
          aliases: customUser.aliases || [customUser.email.toLowerCase(), customUser.email.split('@')[0].toLowerCase()],
          passwordHash: customUser.passwordHash || (customUser.password ? bcrypt.hashSync(customUser.password, 10) : null),
          role: customUser.role,
          designation: customUser.designation,
          department: customUser.department,
          locationCode: customUser.locationCode || 'ALL',
          permissions: customUser.permissions || null,
          signature: customUser.signature || (store[customUser.id]?.signature || null),
          receiveEmails: customUser.receiveEmails !== false && store[customUser.id]?.receiveEmails !== false,
          status: customUser.status || 'ACTIVE'
        });
      } else {
        SYSTEM_ACCOUNTS[idx].name = customUser.name;
        SYSTEM_ACCOUNTS[idx].email = customUser.email.toLowerCase();
        SYSTEM_ACCOUNTS[idx].role = customUser.role || SYSTEM_ACCOUNTS[idx].role;
        SYSTEM_ACCOUNTS[idx].designation = customUser.designation;
        SYSTEM_ACCOUNTS[idx].department = customUser.department;
        SYSTEM_ACCOUNTS[idx].locationCode = customUser.locationCode || 'ALL';
        SYSTEM_ACCOUNTS[idx].permissions = customUser.permissions || null;
        if (customUser.aliases) SYSTEM_ACCOUNTS[idx].aliases = customUser.aliases;
        SYSTEM_ACCOUNTS[idx].status = customUser.status || 'ACTIVE';
        if (customUser.receiveEmails !== undefined) SYSTEM_ACCOUNTS[idx].receiveEmails = customUser.receiveEmails !== false;
        if (store[customUser.id]?.receiveEmails !== undefined) SYSTEM_ACCOUNTS[idx].receiveEmails = store[customUser.id].receiveEmails !== false;
        if (customUser.passwordHash) SYSTEM_ACCOUNTS[idx].passwordHash = customUser.passwordHash;
      }
    });
  }

  if (modified) {
    saveUserStore(store);
  }
  accountsSyncedVersion = userStoreVersion;
};

// Initial sync on startup
syncAccountsWithStore();

// ============================================================================
// AUTHENTICATION & AUTHORIZATION MIDDLEWARE
// ============================================================================

/**
 * Middleware: Verifies JWT Bearer Token on incoming API requests
 */
export const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

  if (!token) {
    return res.status(401).json({
      success: false,
      error: 'Authentication required. Authorization Bearer token missing.'
    });
  }

  jwt.verify(token, JWT_SECRET, (err, decodedUser) => {
    if (err) {
      return res.status(401).json({
        success: false,
        error: 'Invalid or expired session token. Please log in again.'
      });
    }
    syncAccountsWithStore();
    const matchedAcc = SYSTEM_ACCOUNTS.find(
      acc => acc.id === decodedUser.id || (decodedUser.email && acc.email.toLowerCase() === String(decodedUser.email).toLowerCase())
    );
    if (matchedAcc) {
      if (matchedAcc.status === 'INACTIVE') {
        return res.status(401).json({
          success: false,
          error: 'Session revoked: this user account has been deactivated.'
        });
      }
      req.user = {
        ...decodedUser,
        role: matchedAcc.role,
        locationCode: matchedAcc.locationCode || 'ALL'
      };
    } else {
      return res.status(401).json({
        success: false,
        error: 'Invalid session: user account no longer exists.'
      });
    }
    next();
  });
};

/**
 * Middleware: Enforces strict Role-Based Access Control (RBAC)
 */
export const requireRole = (allowedRoles) => {
  const roles = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        error: `Access denied. Insufficient permissions for role '${req.user?.role || 'ANONYMOUS'}'. Required: ${roles.join(', ')}.`
      });
    }
    next();
  };
};

/**
 * Dispatch next-stage notification without blocking HTTP writes on slow SMTP servers.
 * Waits up to 800ms so instant local/disabled SMTP status is still returned immediately.
 */
const dispatchStageNotification = async (payload, fastWaitMs = 800) => {
  const nextRoles = Array.isArray(payload?.nextRoles)
    ? payload.nextRoles
    : [payload?.nextRoles].filter(Boolean);
  const coverage = getStageRecipientCoverage(payload?.accounts || []);
  const recipients = normalizeEmailList(
    nextRoles.flatMap(r => coverage[r]?.recipients || [])
  );

  let settled = false;
  const mailPromise = notifyNextStageUsers(payload)
    .then((result) => {
      settled = true;
      return result;
    })
    .catch((err) => {
      settled = true;
      console.warn(`[Email] Background dispatch error (${payload?.transitionKey || 'STAGE'}):`, err.message);
      return { status: 'FAILED', error: err.message, nextRoles, recipients };
    });

  return Promise.race([
    mailPromise,
    new Promise((resolve) => setTimeout(() => {
      if (!settled) {
        resolve({
          status: 'DISPATCHING_ASYNC',
          nextRoles,
          recipients,
          message: 'Email notification dispatched in background.'
        });
      }
    }, fastWaitMs))
  ]);
};

const recentServerAuditEvents = [];

const getClientIp = (req) => {
  const fwd = req?.headers?.['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req?.ip || '127.0.0.1';
};

/**
 * Checks whether a matching audit event (same userEmail + action + workerId) was already persisted
 * within the dedup window so redundant client POST /api/audit-logs calls do not duplicate server logs.
 */
export const isDuplicateRecentAuditLog = (recentList = [], entry = {}, windowMs = 15000, nowMs = Date.now()) => {
  const cleanAction = String(entry?.action || '').trim().toUpperCase();
  const cleanWorkerId = String(entry?.workerId || '').trim();
  const cleanEmail = String(entry?.userEmail || '').trim().toLowerCase();
  if (!cleanAction) return null;
  return (recentList || []).find((item) => {
    if (!item) return false;
    const t = new Date(item.timestamp || 0).getTime();
    if (!Number.isFinite(t) || Math.abs(nowMs - t) > windowMs) return false;
    if (String(item.action || '').trim().toUpperCase() !== cleanAction) return false;
    if (String(item.workerId || '').trim() !== cleanWorkerId) return false;
    const itemEmail = String(item.userEmail || '').trim().toLowerCase();
    if (cleanEmail && itemEmail && itemEmail !== cleanEmail) return false;
    return true;
  }) || null;
};

const recordServerAudit = async (req, payload = {}) => {
  try {
    const saved = await dbLogAudit({
      role: payload.role || req?.user?.role || 'SYSTEM',
      action: payload.action || 'SYSTEM_ACTION',
      workerId: payload.workerId ?? 'N/A',
      workerName: payload.workerName ?? 'System',
      details: payload.details || '',
      userId: payload.userId ?? req?.user?.id ?? '',
      userEmail: payload.userEmail ?? req?.user?.email ?? '',
      ipAddress: payload.ipAddress || getClientIp(req)
    });
    recentServerAuditEvents.unshift(saved);
    if (recentServerAuditEvents.length > 250) recentServerAuditEvents.pop();
    return saved;
  } catch (err) {
    console.warn('[Audit] Server audit persistence notice:', err?.message || err);
    return null;
  }
};

// ============================================================================
// AUTHENTICATION ENDPOINTS
// ============================================================================

// Secure Multi-Department Authentication Endpoint (Validates credentials server-side)
app.post('/api/auth/login', async (req, res) => {
  syncAccountsWithStore();
  const ip = req.ip || '127.0.0.1';
  const now = Date.now();
  if (loginAttempts.size > 5000) {
    for (const [k, v] of loginAttempts.entries()) {
      if (now - v.lastAttempt >= 15 * 60 * 1000) loginAttempts.delete(k);
    }
  }

  const { username, password } = req.body || {};
  const cleanUser = (username || '').trim().toLowerCase();
  const attemptKey = cleanUser ? `${ip}:${cleanUser}` : ip;
  const accountKey = cleanUser ? `acct:${cleanUser}` : null;

  const attempt = loginAttempts.get(attemptKey) || { count: 0, lastAttempt: now };
  const acctAttempt = accountKey ? (loginAttempts.get(accountKey) || { count: 0, lastAttempt: now }) : null;
  if (
    (attempt.count >= 10 && now - attempt.lastAttempt < 15 * 60 * 1000) ||
    (acctAttempt && acctAttempt.count >= 25 && now - acctAttempt.lastAttempt < 15 * 60 * 1000)
  ) {
    const minutesLeft = Math.ceil((15 * 60 * 1000 - (now - Math.max(attempt.lastAttempt, acctAttempt?.lastAttempt || 0))) / 60000);
    return res.status(429).json({
      success: false,
      error: `Too many failed login attempts. Please wait ${minutesLeft} minutes before trying again.`
    });
  }

  const matched = SYSTEM_ACCOUNTS.find(acc =>
    acc.email.toLowerCase() === cleanUser ||
    acc.aliases.map(a => a.toLowerCase()).includes(cleanUser)
  );

  const passwordMatched = matched && isBcryptHash(matched.passwordHash)
    ? await bcrypt.compare(password || '', matched.passwordHash)
    : false;

  if (matched && passwordMatched) {
    if (matched.status === 'INACTIVE') {
      await recordServerAudit(req, {
        role: matched.role,
        action: 'USER_LOGIN_BLOCKED',
        workerId: 'N/A',
        workerName: matched.name,
        details: `Blocked login attempt for inactive account ${matched.email}.`,
        userId: matched.id,
        userEmail: matched.email
      });
      return res.status(403).json({
        success: false,
        error: 'This account has been deactivated. Please contact the Chief Administrator.'
      });
    }

    loginAttempts.delete(attemptKey);
    if (accountKey) loginAttempts.delete(accountKey);

    // Issue cryptographic, signed JWT token valid for 12 hours
    const token = jwt.sign(
      {
        id: matched.id,
        name: matched.name,
        email: matched.email,
        role: matched.role,
        designation: matched.designation,
        department: matched.department
      },
      JWT_SECRET,
      { expiresIn: '12h' }
    );

    await recordServerAudit(req, {
      role: matched.role,
      action: 'USER_LOGIN',
      workerId: 'N/A',
      workerName: matched.name,
      details: `${matched.name} (${matched.designation || matched.role}) signed in.`,
      userId: matched.id,
      userEmail: matched.email
    });

    return res.json({
      success: true,
      user: {
        id: matched.id,
        name: matched.name,
        email: matched.email,
        role: matched.role,
        designation: matched.designation,
        department: matched.department,
        locationCode: matched.locationCode || 'ALL',
        permissions: matched.permissions || null,
        receiveEmails: matched.receiveEmails !== false,
        signature: matched.signature || null
      },
      token
    });
  }

  // Increment failed attempts per IP+account and account-wide
  attempt.count += 1;
  attempt.lastAttempt = now;
  loginAttempts.set(attemptKey, attempt);
  if (accountKey) {
    acctAttempt.count += 1;
    acctAttempt.lastAttempt = now;
    loginAttempts.set(accountKey, acctAttempt);
  }

  await recordServerAudit(req, {
    role: matched?.role || 'SECURITY',
    action: 'USER_LOGIN_FAILED',
    workerId: 'N/A',
    workerName: cleanUser || 'Unknown',
    details: `Failed login attempt for identifier "${cleanUser || 'blank'}" (attempt #${attempt.count}).`,
    userId: matched?.id || '',
    userEmail: cleanUser
  });

  return res.status(401).json({
    success: false,
    error: 'Invalid credentials. Please verify your username or email and password.'
  });
});

// Authenticated Logout Audit Endpoint
app.post('/api/auth/logout', authenticateToken, async (req, res) => {
  await recordServerAudit(req, {
    role: req.user.role,
    action: 'USER_LOGOUT',
    workerId: 'N/A',
    workerName: req.user.name || req.user.email,
    details: `${req.user.name || req.user.email} signed out of ${req.user.role} portal.`
  });
  res.json({ success: true });
});

// Verify Current User Session Token
app.get('/api/auth/me', authenticateToken, (req, res) => {
  syncAccountsWithStore();
  const matched = SYSTEM_ACCOUNTS.find(acc => acc.id === req.user.id || acc.email.toLowerCase() === req.user.email.toLowerCase());
  if (!matched) {
    return res.status(404).json({ success: false, error: 'User profile not found.' });
  }
  return res.json({
    success: true,
    user: {
      id: matched.id,
      name: matched.name,
      email: matched.email,
      role: matched.role,
      designation: matched.designation,
      department: matched.department,
      locationCode: matched.locationCode || 'ALL',
      permissions: matched.permissions || null,
      receiveEmails: matched.receiveEmails !== false,
      signature: matched.signature || null
    }
  });
});

// Change Password Endpoint (Requires Authentication, verifies current password, Admin reset strictly guarded)
app.post('/api/auth/change-password', authenticateToken, async (req, res) => {
  syncAccountsWithStore();
  const { username, currentPassword, newPassword, isAdminReset, targetUserId } = req.body || {};

  if (!newPassword || String(newPassword).trim().length < 8) {
    return res.status(400).json({
      success: false,
      error: 'New password must be at least 8 characters long.'
    });
  }

  // Security Guard: Only verified ADMIN role can perform administrative password reset without current password
  if (isAdminReset && req.user.role !== 'ADMIN') {
    return res.status(403).json({
      success: false,
      error: 'Access denied: Only Chief Administrators can perform administrative password resets.'
    });
  }

  const cleanUser = (username || '').trim().toLowerCase();
  let matched = null;

  if (targetUserId) {
    matched = SYSTEM_ACCOUNTS.find(acc => acc.id === targetUserId);
  }
  if (!matched && cleanUser) {
    matched = SYSTEM_ACCOUNTS.find(acc =>
      acc.email.toLowerCase() === cleanUser ||
      acc.aliases.map(a => a.toLowerCase()).includes(cleanUser)
    );
  }
  if (!matched && !targetUserId && !cleanUser) {
    matched = SYSTEM_ACCOUNTS.find(acc => acc.id === req.user.id);
  }

  if (!matched) {
    return res.status(404).json({
      success: false,
      error: 'User account not found.'
    });
  }

  // If not admin reset, verify that caller is resetting their own password and current password matches
  if (!isAdminReset) {
    if (req.user.id !== matched.id && req.user.email.toLowerCase() !== matched.email.toLowerCase() && req.user.role !== 'ADMIN') {
      return res.status(403).json({
        success: false,
        error: 'You do not have permission to change another user\'s password.'
      });
    }

    if (!currentPassword || !isPasswordValid(currentPassword, matched.passwordHash)) {
      return res.status(401).json({
        success: false,
        error: 'Current password does not match.'
      });
    }
  }

  // Save new bcrypt-hashed password
  const newHash = bcrypt.hashSync(newPassword.trim(), 10);
  matched.passwordHash = newHash;

  const store = loadUserStore();
  if (!store[matched.id]) store[matched.id] = {};
  store[matched.id].password = newHash;
  store[matched.id].passwordUpdatedAt = new Date().toISOString();

  if (Array.isArray(store.customUsers)) {
    const cUser = store.customUsers.find(u => u.id === matched.id || u.email.toLowerCase() === matched.email.toLowerCase());
    if (cUser) {
      cUser.passwordHash = newHash;
      cUser.password = undefined;
    }
  }
  saveUserStore(store);

  console.log(`[Auth] Password updated for user ${matched.name} (${matched.email}) by ${req.user.name}`);
  await recordServerAudit(req, {
    role: req.user.role,
    action: isAdminReset ? 'ADMIN_PASSWORD_RESET' : 'USER_PASSWORD_CHANGED',
    workerId: matched.id,
    workerName: matched.name,
    details: `Password updated for ${matched.email} by ${req.user.email}.`
  });

  return res.json({
    success: true,
    message: `Password successfully updated for ${matched.name}.`
  });
});

// Upload / Update Digital Signature for User (Guarded to self or ADMIN)
app.post('/api/auth/users/:id/signature', authenticateToken, async (req, res) => {
  syncAccountsWithStore();
  const { id } = req.params;
  const { signature } = req.body || {};

  // Security Guard: Users can only upload their own signature unless they are ADMIN
  if (req.user.id !== id && req.user.role !== 'ADMIN') {
    return res.status(403).json({
      success: false,
      error: 'Access denied: You can only update your own digital signature.'
    });
  }

  let matched = SYSTEM_ACCOUNTS.find(acc => acc.id === id);
  const store = loadUserStore();
  if (!store[id]) store[id] = {};
  store[id].signature = signature || null;
  store[id].signatureUpdatedAt = new Date().toISOString();
  saveUserStore(store);

  if (matched) {
    matched.signature = signature || null;
  }

  console.log(`[Auth] Digital signature updated for user ID ${id} by ${req.user.name}`);
  await recordServerAudit(req, {
    role: req.user.role,
    action: 'USER_SIGNATURE_UPDATED',
    workerId: id,
    workerName: matched?.name || id,
    details: `Digital signature updated for ${matched?.email || id} by ${req.user.email}.`
  });

  return res.json({
    success: true,
    signature: signature || null,
    message: 'Digital signature successfully saved.'
  });
});

// Get User Directory with Signatures & Status (Restricted to internal staff; full directory/config strictly ADMIN)
app.get('/api/auth/users', authenticateToken, requireRole(['ADMIN', 'HR', 'LEADERSHIP', 'MEDICAL', 'SAFETY', 'CWMS', 'IT', 'CAMP']), (req, res) => {
  syncAccountsWithStore();
  const isAdmin = req.user.role === 'ADMIN';
  const safeUsers = SYSTEM_ACCOUNTS.map(acc => isAdmin ? ({
    id: acc.id,
    name: acc.name,
    email: acc.email,
    role: acc.role,
    designation: acc.designation,
    department: acc.department,
    locationCode: acc.locationCode || 'ALL',
    permissions: acc.permissions || null,
    receiveEmails: acc.receiveEmails !== false,
    signature: acc.signature || null,
    status: acc.status || 'ACTIVE'
  }) : ({
    id: acc.id,
    name: acc.name,
    role: acc.role,
    designation: acc.designation,
    department: acc.department,
    signature: acc.signature || null,
    status: acc.status || 'ACTIVE'
  }));
  if (!isAdmin) {
    return res.json({ success: true, users: safeUsers });
  }
  return res.json({ success: true, users: safeUsers, config: getUserMasterConfig() });
});

// Get & Update User Master Configuration (Strictly ADMIN)
app.get('/api/auth/user-config', authenticateToken, requireRole(['ADMIN']), (req, res) => {
  return res.json({ success: true, config: getUserMasterConfig() });
});

app.put('/api/auth/user-config', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  const store = loadUserStore();
  const updatedConfig = mergeUserMasterConfig(req.body || {});
  store.userMasterConfig = updatedConfig;
  saveUserStore(store);
  console.log(`[Auth] User Master configuration updated by Admin ${req.user.name}`);
  await recordServerAudit(req, {
    role: req.user.role,
    action: 'ADMIN_USER_CONFIG_UPDATED',
    workerId: 'N/A',
    workerName: req.user.name || 'Administrator',
    details: `Updated User Master Configuration (Default Password Configured: ${updatedConfig.defaultPassword ? 'Yes' : 'No'}, Department Isolation: ${updatedConfig.enforceDepartmentIsolation !== false ? 'Enabled' : 'Disabled'}).`
  });
  return res.json({ success: true, config: updatedConfig });
});

// Admin Create New Staff Account
app.post('/api/auth/users', authenticateToken, async (req, res) => {
  syncAccountsWithStore();
  if (req.user.role !== 'ADMIN') {
    return res.status(403).json({ success: false, error: 'Unauthorized: Only Chief Administrators can create user accounts.' });
  }

  const masterCfg = getUserMasterConfig();
  const { name, email, role, designation, department, password, locationCode, permissions, receiveEmails } = req.body || {};
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanName = (name || '').trim();

  if (!cleanName || !cleanEmail || !cleanEmail.includes('@')) {
    return res.status(400).json({ success: false, error: 'Staff name and valid work email are required.' });
  }

  // Check duplicate
  const exists = SYSTEM_ACCOUNTS.find(acc => acc.email.toLowerCase() === cleanEmail);
  if (exists) {
    return res.status(400).json({ success: false, error: 'A staff user with this email address already exists.' });
  }

  const rawPass = (password || '').trim() || masterCfg.defaultPassword || crypto.randomBytes(24).toString('base64url');
  const resolvedRole = role || 'HR';
  const roleCfg = masterCfg.roles?.[resolvedRole] || {};
  const newId = `USR-${resolvedRole}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const passHash = bcrypt.hashSync(rawPass, 10);

  const newUser = {
    id: newId,
    name: cleanName,
    email: cleanEmail,
    aliases: [cleanEmail, cleanEmail.split('@')[0], cleanName.toLowerCase().replace(/\s+/g, '.')],
    passwordHash: passHash,
    role: resolvedRole,
    designation: designation || roleCfg.defaultDesignation || 'Department Specialist',
    department: department || roleCfg.department || 'Operations',
    locationCode: locationCode || 'ALL',
    permissions: permissions || null,
    receiveEmails: receiveEmails !== false,
    status: 'ACTIVE',
    createdAt: new Date().toISOString()
  };

  SYSTEM_ACCOUNTS.push(newUser);

  const store = loadUserStore();
  if (!Array.isArray(store.customUsers)) store.customUsers = [];
  store.customUsers.push(newUser);
  saveUserStore(store);

  const portalUrl = resolvePortalUrl(req);
  const { rawToken } = createPasswordResetToken(newUser, 24 * 60 * 60 * 1000);
  const resetUrl = `${portalUrl}?resetToken=${rawToken}`;
  const emailNotification = await sendAccountCreatedEmail({
    user: newUser,
    rawPassword: rawPass,
    portalUrl,
    resetUrl,
    createdBy: req.user.name
  });

  console.log(`[Auth] New staff user ${cleanName} (${cleanEmail}) created by Admin ${req.user.name}`);
  await recordServerAudit(req, {
    role: req.user.role,
    action: 'USER_ACCOUNT_CREATED',
    workerId: newUser.id,
    workerName: newUser.name,
    details: `Created staff account ${newUser.email} with role ${newUser.role}.`
  });

  return res.json({
    success: true,
    emailNotification,
    user: {
      id: newUser.id,
      name: newUser.name,
      email: newUser.email,
      role: newUser.role,
      designation: newUser.designation,
      department: newUser.department,
      locationCode: newUser.locationCode,
      permissions: newUser.permissions,
      receiveEmails: newUser.receiveEmails !== false,
      status: newUser.status,
      signature: null
    }
  });
});

// Admin Update Staff Account Configuration
app.put('/api/auth/users/:id', authenticateToken, async (req, res) => {
  syncAccountsWithStore();
  if (req.user.role !== 'ADMIN') {
    return res.status(403).json({ success: false, error: 'Unauthorized: Only Chief Administrators can edit user accounts.' });
  }

  const { id } = req.params;
  const matched = SYSTEM_ACCOUNTS.find(acc => acc.id === id);
  if (!matched) {
    return res.status(404).json({ success: false, error: 'User account not found.' });
  }

  const { name, email, role, designation, department, locationCode, permissions, receiveEmails, status } = req.body || {};
  const nextEmail = email ? String(email).trim().toLowerCase() : matched.email.toLowerCase();
  if (!nextEmail || !nextEmail.includes('@')) {
    return res.status(400).json({ success: false, error: 'A valid work email address is required.' });
  }

  const emailTaken = SYSTEM_ACCOUNTS.find(acc => acc.id !== id && acc.email.toLowerCase() === nextEmail);
  if (emailTaken) {
    return res.status(400).json({ success: false, error: 'Another staff account already uses this email address.' });
  }

  const isPrimaryAdmin = id === 'USR-ADMIN-01';
  const nextRole = isPrimaryAdmin ? 'ADMIN' : (role || matched.role);
  const nextStatus = isPrimaryAdmin ? 'ACTIVE' : (status || matched.status || 'ACTIVE');
  const nextName = name ? String(name).trim() : matched.name;
  const nextAliases = [...new Set([
    ...(matched.aliases || []),
    nextEmail,
    nextEmail.split('@')[0],
    nextName.toLowerCase().replace(/\s+/g, '.')
  ])];

  matched.name = nextName;
  matched.email = nextEmail;
  matched.role = nextRole;
  matched.designation = designation !== undefined ? String(designation).trim() : matched.designation;
  matched.department = department !== undefined ? String(department).trim() : matched.department;
  matched.locationCode = locationCode !== undefined ? String(locationCode || 'ALL').trim().toUpperCase() : (matched.locationCode || 'ALL');
  matched.permissions = permissions !== undefined ? permissions : (matched.permissions || null);
  if (receiveEmails !== undefined) matched.receiveEmails = receiveEmails !== false;
  matched.status = nextStatus;
  matched.aliases = nextAliases;

  const store = loadUserStore();
  if (!store[id]) store[id] = {};
  store[id].name = matched.name;
  store[id].designation = matched.designation;
  store[id].department = matched.department;
  store[id].locationCode = matched.locationCode;
  store[id].permissions = matched.permissions;
  store[id].receiveEmails = matched.receiveEmails !== false;
  store[id].status = matched.status;

  if (Array.isArray(store.customUsers)) {
    const idx = store.customUsers.findIndex(u => u.id === id);
    if (idx !== -1) {
      store.customUsers[idx] = {
        ...store.customUsers[idx],
        name: matched.name,
        email: matched.email,
        role: matched.role,
        designation: matched.designation,
        department: matched.department,
        locationCode: matched.locationCode,
        permissions: matched.permissions,
        receiveEmails: matched.receiveEmails !== false,
        status: matched.status,
        aliases: matched.aliases
      };
    }
  }
  saveUserStore(store);

  console.log(`[Auth] User ${matched.name} (${id}) updated by Admin ${req.user.name}`);
  await recordServerAudit(req, {
    role: req.user.role,
    action: 'USER_ACCOUNT_UPDATED',
    workerId: matched.id,
    workerName: matched.name,
    details: `Updated staff account ${matched.email} (role: ${matched.role}, status: ${matched.status}, location: ${matched.locationCode}).`
  });
  return res.json({
    success: true,
    user: {
      id: matched.id,
      name: matched.name,
      email: matched.email,
      role: matched.role,
      designation: matched.designation,
      department: matched.department,
      locationCode: matched.locationCode,
      permissions: matched.permissions,
      receiveEmails: matched.receiveEmails !== false,
      status: matched.status,
      signature: matched.signature || null
    }
  });
});

// Admin Send Password Reset Link to a User's Email
app.post('/api/auth/users/:id/send-reset-link', authenticateToken, async (req, res) => {
  syncAccountsWithStore();
  if (req.user.role !== 'ADMIN') {
    return res.status(403).json({ success: false, error: 'Unauthorized: Only Chief Administrators can send password reset links.' });
  }

  const { id } = req.params;
  const matched = SYSTEM_ACCOUNTS.find(acc => acc.id === id);
  if (!matched) {
    return res.status(404).json({ success: false, error: 'User account not found.' });
  }
  if (matched.status === 'INACTIVE') {
    return res.status(400).json({ success: false, error: 'Cannot send reset link to a deactivated account.' });
  }

  const portalUrl = resolvePortalUrl(req);
  const { rawToken } = createPasswordResetToken(matched, 60 * 60 * 1000);
  const resetUrl = `${portalUrl}?resetToken=${rawToken}`;
  const emailNotification = await sendPasswordResetEmail({
    user: matched,
    portalUrl,
    resetUrl,
    requestedBy: req.user.name
  });

  await recordServerAudit(req, {
    role: req.user.role,
    action: 'PASSWORD_RESET_LINK_SENT',
    workerId: matched.id,
    workerName: matched.name,
    details: `Dispatched password reset link to ${matched.email} (${emailNotification.status}).`
  });

  return res.json({
    success: true,
    emailNotification,
    message: emailNotification.status === 'SENT'
      ? `Password reset link sent to ${matched.email}.`
      : `Reset link generated (${emailNotification.status}): ${emailNotification.error || matched.email}`
  });
});

// Public Request Password Reset Link (Forgot Password on Login Page)
app.post('/api/auth/request-password-reset', resetRateLimiter, async (req, res) => {
  syncAccountsWithStore();
  const { identifier, email, username } = req.body || {};
  const cleanInput = String(identifier || email || username || '').trim().toLowerCase();

  if (!cleanInput) {
    return res.status(400).json({ success: false, error: 'Please enter your work email or username.' });
  }

  const matched = SYSTEM_ACCOUNTS.find(acc =>
    acc.status !== 'INACTIVE' && (
      acc.email.toLowerCase() === cleanInput ||
      (Array.isArray(acc.aliases) && acc.aliases.map(a => a.toLowerCase()).includes(cleanInput))
    )
  );

  if (matched) {
    const portalUrl = resolvePortalUrl(req);
    const { rawToken } = createPasswordResetToken(matched, 60 * 60 * 1000);
    const resetUrl = `${portalUrl}?resetToken=${rawToken}`;
    const emailResult = await sendPasswordResetEmail({
      user: matched,
      portalUrl,
      resetUrl
    });
    await recordServerAudit(req, {
      role: matched.role,
      userEmail: matched.email,
      action: 'PASSWORD_RESET_REQUESTED',
      workerId: matched.id,
      workerName: matched.name,
      details: `Self-service password reset requested for ${matched.email} (${emailResult?.status || 'GENERATED'}).`
    });
  }

  return res.json({
    success: true,
    message: 'If an active account matches that email or username, a password reset link has been sent.'
  });
});

// Verify Password Reset Token Validity
app.get('/api/auth/reset-token/:token', (req, res) => {
  syncAccountsWithStore();
  const found = findValidResetToken(req.params.token);
  if (!found) {
    return res.status(400).json({ success: false, error: 'This password reset link is invalid or has expired.' });
  }
  const user = SYSTEM_ACCOUNTS.find(acc => acc.id === found.entry.userId || acc.email.toLowerCase() === found.entry.email);
  return res.json({
    success: true,
    email: found.entry.email,
    name: user?.name || found.entry.email
  });
});

// Complete Password Reset Using Email Token
app.post('/api/auth/reset-password-with-token', resetRateLimiter, async (req, res) => {
  syncAccountsWithStore();
  const { token, newPassword } = req.body || {};
  if (!newPassword || String(newPassword).trim().length < 8) {
    return res.status(400).json({ success: false, error: 'New password must be at least 8 characters long.' });
  }

  const found = findValidResetToken(token);
  if (!found) {
    return res.status(400).json({ success: false, error: 'This password reset link is invalid or has expired.' });
  }

  const matched = SYSTEM_ACCOUNTS.find(acc => acc.id === found.entry.userId || acc.email.toLowerCase() === found.entry.email);
  if (!matched) {
    return res.status(404).json({ success: false, error: 'User account no longer exists.' });
  }

  const newHash = bcrypt.hashSync(String(newPassword).trim(), 10);
  matched.passwordHash = newHash;

  const { store, tokenHash } = found;
  if (!store[matched.id]) store[matched.id] = {};
  store[matched.id].password = newHash;
  store[matched.id].passwordUpdatedAt = new Date().toISOString();

  if (Array.isArray(store.customUsers)) {
    const cUser = store.customUsers.find(u => u.id === matched.id || u.email.toLowerCase() === matched.email.toLowerCase());
    if (cUser) {
      cUser.passwordHash = newHash;
      cUser.password = undefined;
    }
  }
  if (Array.isArray(store.resetTokens)) {
    store.resetTokens = store.resetTokens.map(t =>
      t.tokenHash === tokenHash ? { ...t, used: true, usedAt: new Date().toISOString() } : t
    );
  }
  saveUserStore(store);

  console.log(`[Auth] Password reset completed via email token for ${matched.email}`);
  await recordServerAudit(req, {
    role: matched.role,
    action: 'PASSWORD_RESET_COMPLETED',
    workerId: matched.id,
    workerName: matched.name,
    details: `Password reset completed via recovery token for ${matched.email}.`,
    userId: matched.id,
    userEmail: matched.email
  });
  return res.json({
    success: true,
    message: `Password successfully reset for ${matched.email}. You can now sign in.`
  });
});

// Admin Delete Staff Account
app.delete('/api/auth/users/:id', authenticateToken, async (req, res) => {
  syncAccountsWithStore();
  if (req.user.role !== 'ADMIN') {
    return res.status(403).json({ success: false, error: 'Unauthorized: Only Chief Administrators can delete accounts.' });
  }

  const { id } = req.params;
  if (id === 'USR-ADMIN-01') {
    return res.status(400).json({ success: false, error: 'The primary Chief Administrator account cannot be deleted.' });
  }

  const idx = SYSTEM_ACCOUNTS.findIndex(acc => acc.id === id);
  if (idx !== -1) {
    SYSTEM_ACCOUNTS.splice(idx, 1);
  }

  const store = loadUserStore();
  if (Array.isArray(store.customUsers)) {
    store.customUsers = store.customUsers.filter(u => u.id !== id);
  }
  saveUserStore(store);
  void dbDeleteUserById(id).catch(() => {});

  console.log(`[Auth] User ${id} deleted by Admin ${req.user.name}`);
  await recordServerAudit(req, {
    role: req.user.role,
    action: 'USER_ACCOUNT_DELETED',
    workerId: id,
    workerName: id,
    details: `Deleted staff account ID ${id}.`
  });
  return res.json({ success: true, message: 'User account successfully deleted.' });
});

// Admin Toggle User Status
app.post('/api/auth/users/:id/status', authenticateToken, async (req, res) => {
  syncAccountsWithStore();
  if (req.user.role !== 'ADMIN') {
    return res.status(403).json({ success: false, error: 'Unauthorized: Only Chief Administrators can modify account status.' });
  }

  const { id } = req.params;
  const { status } = req.body || {};

  if (id === 'USR-ADMIN-01') {
    return res.status(400).json({ success: false, error: 'The primary Chief Administrator account cannot be deactivated.' });
  }

  const matched = SYSTEM_ACCOUNTS.find(acc => acc.id === id);
  if (!matched) {
    return res.status(404).json({ success: false, error: 'User account not found.' });
  }

  matched.status = status || (matched.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE');

  const store = loadUserStore();
  if (!store[id]) store[id] = {};
  store[id].status = matched.status;

  if (Array.isArray(store.customUsers)) {
    const cUser = store.customUsers.find(u => u.id === id);
    if (cUser) cUser.status = matched.status;
  }
  saveUserStore(store);

  await recordServerAudit(req, {
    role: req.user.role,
    action: 'USER_STATUS_UPDATED',
    workerId: matched.id,
    workerName: matched.name,
    details: `Account ${matched.email} status changed to ${matched.status}.`
  });

  return res.json({ success: true, status: matched.status });
});

// Admin Toggle Email Receiving Status for a Staff User
app.post('/api/auth/users/:id/receive-emails', authenticateToken, async (req, res) => {
  syncAccountsWithStore();
  if (req.user.role !== 'ADMIN') {
    return res.status(403).json({ success: false, error: 'Unauthorized: Only Chief Administrators can modify email notification preferences.' });
  }

  const { id } = req.params;
  const { receiveEmails } = req.body || {};

  const matched = SYSTEM_ACCOUNTS.find(acc => acc.id === id);
  if (!matched) {
    return res.status(404).json({ success: false, error: 'User account not found.' });
  }

  const nextVal = receiveEmails !== undefined ? Boolean(receiveEmails) : (matched.receiveEmails === false);
  matched.receiveEmails = nextVal;

  const store = loadUserStore();
  if (!store[id]) store[id] = {};
  store[id].receiveEmails = nextVal;

  if (Array.isArray(store.customUsers)) {
    const cUser = store.customUsers.find(u => u.id === id);
    if (cUser) cUser.receiveEmails = nextVal;
  }
  saveUserStore(store);

  console.log(`[Auth] Email notifications ${nextVal ? 'ACTIVATED' : 'DEACTIVATED'} for ${matched.email} by Admin ${req.user.name}`);
  await recordServerAudit(req, {
    role: req.user.role,
    action: 'USER_EMAIL_NOTIFY_UPDATED',
    workerId: matched.id,
    workerName: matched.name,
    details: `Email alerts ${nextVal ? 'enabled' : 'disabled'} for ${matched.email}.`
  });
  return res.json({ success: true, receiveEmails: nextVal });
});

// Enterprise SSO Authentication Endpoint (Cryptographically verified Google OIDC ID Token required)
app.post('/api/auth/sso', resetRateLimiter, async (req, res) => {
  if (process.env.ENABLE_GOOGLE_SSO !== 'true' || !process.env.GOOGLE_CLIENT_ID) {
    return res.status(403).json({
      success: false,
      error: 'Enterprise Single Sign-On is disabled or not configured by the site administrator.'
    });
  }

  const { email, token } = req.body || {};
  const cleanEmail = (email || '').trim().toLowerCase();
  const idToken = String(token || '').trim();

  if (!idToken || idToken.startsWith('token_')) {
    return res.status(401).json({
      success: false,
      error: 'A valid cryptographic Identity Provider ID token is required.'
    });
  }

  // Verify Google OIDC ID Token signature & claims against Google tokeninfo endpoint
  let verifiedClaims = null;
  try {
    const verifyRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`, {
      signal: AbortSignal.timeout(8000)
    });
    const info = await verifyRes.json().catch(() => ({}));
    const validIssuer = info.iss === 'https://accounts.google.com' || info.iss === 'accounts.google.com';
    const tokenExpMs = Number(info.exp || 0) * 1000;
    if (
      !verifyRes.ok ||
      !validIssuer ||
      (tokenExpMs > 0 && tokenExpMs <= Date.now()) ||
      info.aud !== process.env.GOOGLE_CLIENT_ID ||
      String(info.email_verified) !== 'true' ||
      !info.email ||
      info.hd !== 'lloyds.in'
    ) {
      return res.status(401).json({
        success: false,
        error: 'OIDC ID token verification failed or email is outside verified @lloyds.in domain.'
      });
    }
    if (cleanEmail && String(info.email).toLowerCase() !== cleanEmail) {
      return res.status(401).json({
        success: false,
        error: 'Email claim mismatch against verified Identity Provider token.'
      });
    }
    verifiedClaims = info;
  } catch (verifyErr) {
    return res.status(502).json({
      success: false,
      error: 'Unable to reach Identity Provider to verify SSO token.'
    });
  }

  const verifiedEmail = String(verifiedClaims.email).toLowerCase();
  syncAccountsWithStore();

  // Check against provisioned system accounts (never grant ADMIN via email substring)
  const matched = SYSTEM_ACCOUNTS.find(acc =>
    acc.email.toLowerCase() === verifiedEmail ||
    acc.aliases.map(a => a.toLowerCase()).includes(verifiedEmail)
  );

  if (matched) {
    if (matched.status === 'INACTIVE') {
      return res.status(403).json({
        success: false,
        error: 'This account has been deactivated. Please contact the Chief Administrator.'
      });
    }

    const ssoJwt = jwt.sign(
      {
        id: matched.id,
        name: matched.name,
        email: verifiedEmail,
        role: matched.role,
        designation: matched.designation,
        department: matched.department,
        authMethod: 'SSO',
        ssoProvider: 'GOOGLE'
      },
      JWT_SECRET,
      { expiresIn: '12h' }
    );

    await recordServerAudit(req, {
      role: matched.role,
      action: 'SSO_LOGIN',
      workerId: 'N/A',
      workerName: matched.name,
      details: `${matched.name} signed in via Google SSO (${verifiedEmail}).`,
      userId: matched.id,
      userEmail: verifiedEmail
    });

    return res.json({
      success: true,
      authMethod: 'SSO',
      ssoProvider: 'GOOGLE',
      tenantId: 'lloyds.in',
      user: {
        id: matched.id,
        name: matched.name,
        email: verifiedEmail,
        role: matched.role,
        designation: matched.designation,
        department: matched.department,
        authMethod: 'SSO',
        ssoProvider: 'GOOGLE',
        signature: matched.signature || null
      },
      token: ssoJwt
    });
  }

  if (process.env.SSO_ALLOW_JIT !== 'true') {
    return res.status(403).json({
      success: false,
      error: 'Your @lloyds.in account has not been provisioned by an Administrator yet.'
    });
  }

  // Least-privilege JIT provisioning (HR intake role only; persisted so deactivation revokes session)
  const namePart = verifiedEmail.split('@')[0].replace(/[._]/g, ' ');
  const formattedName = verifiedClaims.name || namePart.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  const jitUser = {
    id: `USR-SSO-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
    name: formattedName,
    email: verifiedEmail,
    aliases: [verifiedEmail, verifiedEmail.split('@')[0]],
    passwordHash: null,
    role: 'HR',
    designation: 'Enterprise Staff (Google SSO Verified)',
    department: 'Corporate Operations',
    locationCode: 'ALL',
    receiveEmails: true,
    status: 'ACTIVE',
    createdAt: new Date().toISOString(),
    authMethod: 'SSO',
    ssoProvider: 'GOOGLE'
  };
  SYSTEM_ACCOUNTS.push(jitUser);
  const store = loadUserStore();
  if (!Array.isArray(store.customUsers)) store.customUsers = [];
  store.customUsers.push(jitUser);
  saveUserStore(store);

  const ssoJwt = jwt.sign(
    {
      id: jitUser.id,
      name: jitUser.name,
      email: jitUser.email,
      role: jitUser.role,
      designation: jitUser.designation,
      department: jitUser.department,
      authMethod: 'SSO',
      ssoProvider: 'GOOGLE'
    },
    JWT_SECRET,
    { expiresIn: '12h' }
  );

  return res.json({
    success: true,
    authMethod: 'SSO',
    ssoProvider: 'GOOGLE',
    tenantId: 'lloyds.in',
    isJITProvisioned: true,
    user: jitUser,
    token: ssoJwt
  });
});

// ============================================================================
// SYSTEM HEALTH & DIAGNOSTIC ENDPOINTS
// ============================================================================

// Health Check Endpoint
app.get('/api/health', (req, res) => {
  const status = getConnectionStatus();
  res.json({
    status: 'ONLINE',
    system: 'Lloyds Metals & Energy - Worker Onboarding System',
    fabric: status,
    smtp: getSmtpStatus(),
    timestamp: new Date().toISOString()
  });
});

// Email Notification Logs & SMTP Diagnostics (Admin Only)
app.get('/api/notifications/emails', authenticateToken, requireRole(['ADMIN']), (req, res) => {
  syncAccountsWithStore();
  res.json({
    success: true,
    smtp: getSmtpStatus(),
    count: getEmailLogs().length,
    data: getEmailLogs(),
    stageCoverage: getStageRecipientCoverage(SYSTEM_ACCOUNTS),
    dailyConfig: getDailyReportConfig()
  });
});

app.post('/api/notifications/test-email', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  try {
    const targetEmail = (req.body?.to || req.user?.email || '').trim();
    if (!targetEmail) {
      return res.status(400).json({ success: false, error: 'Recipient email is required.' });
    }
    const result = await sendTestEmail(targetEmail);
    res.status(result.success ? 200 : 400).json(result);
  } catch (err) {
    console.error('[API POST /api/notifications/test-email] Error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// End-of-Day Daily Summary Report Settings, Preview & Manual Trigger (Admin Only)
app.get('/api/notifications/daily-report/config', authenticateToken, requireRole(['ADMIN']), (req, res) => {
  syncAccountsWithStore();
  res.json({
    success: true,
    config: getDailyReportConfig(),
    smtp: getSmtpStatus(),
    stageCoverage: getStageRecipientCoverage(SYSTEM_ACCOUNTS)
  });
});

app.put('/api/notifications/daily-report/config', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  try {
    syncAccountsWithStore();
    const {
      enabled,
      sendTimeIst,
      recipients,
      ccRecipients,
      subjectPrefix,
      stageFallbackRecipients
    } = req.body || {};

    if (sendTimeIst !== undefined && !/^\d{1,2}:\d{2}$/.test(String(sendTimeIst).trim())) {
      return res.status(400).json({ success: false, error: 'Schedule time must use 24-hour HH:MM format (IST).' });
    }

    const updated = updateDailyReportConfig({
      ...(enabled !== undefined ? { enabled: Boolean(enabled) } : {}),
      ...(sendTimeIst !== undefined ? { sendTimeIst: String(sendTimeIst).trim() } : {}),
      ...(recipients !== undefined ? { recipients } : {}),
      ...(ccRecipients !== undefined ? { ccRecipients } : {}),
      ...(subjectPrefix !== undefined ? { subjectPrefix } : {}),
      ...(stageFallbackRecipients !== undefined ? { stageFallbackRecipients } : {})
    });

    await dbLogAudit({
      role: req.user.role,
      action: 'ADMIN_DAILY_REPORT_CONFIG_UPDATED',
      workerId: 'N/A',
      workerName: 'Daily Report Config',
      details: `Updated EOD Daily Report settings: enabled=${updated.enabled}, time=${updated.sendTimeIst} IST, recipients=${updated.recipients.length} (${updated.recipients.join(', ') || 'none'})`,
      userId: req.user.id,
      userEmail: req.user.email,
      ipAddress: req.ip || req.headers['x-forwarded-for'] || '127.0.0.1'
    });

    res.json({
      success: true,
      config: updated,
      stageCoverage: getStageRecipientCoverage(SYSTEM_ACCOUNTS)
    });
  } catch (err) {
    console.error('[API PUT /api/notifications/daily-report/config] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to save daily report configuration.' });
  }
});

app.get('/api/notifications/daily-report/preview', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  try {
    const [workers, contractors] = await Promise.all([dbGetAllWorkers(), dbGetAllContractors()]);
    const dateParam = req.query?.date ? String(req.query.date).trim() : null;
    const summary = buildDailySummaryReport(workers, contractors, dateParam);
    res.json({ success: true, summary });
  } catch (err) {
    console.error('[API GET /api/notifications/daily-report/preview] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to generate daily report preview.' });
  }
});

app.post('/api/notifications/daily-report/send-now', authenticateToken, requireRole(['ADMIN']), adminHeavyLimiter, async (req, res) => {
  try {
    const cfg = getDailyReportConfig();
    const overrideRecipients = req.body?.recipients !== undefined ? normalizeEmailList(req.body.recipients) : null;
    const targetRecipients = overrideRecipients && overrideRecipients.length > 0 ? overrideRecipients : cfg.recipients;
    const targetCc = req.body?.ccRecipients !== undefined ? normalizeEmailList(req.body.ccRecipients) : cfg.ccRecipients;

    if (!targetRecipients || targetRecipients.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Please add at least one recipient email address before sending the daily summary report.'
      });
    }

    const [workers, contractors] = await Promise.all([dbGetAllWorkers(), dbGetAllContractors()]);
    const dateParam = req.body?.date ? String(req.body.date).trim() : null;
    const result = await sendDailySummaryReport({
      workers,
      contractors,
      recipients: targetRecipients,
      ccRecipients: targetCc,
      date: dateParam,
      isAuto: false
    });

    await dbLogAudit({
      role: req.user.role,
      action: 'ADMIN_DAILY_REPORT_SENT',
      workerId: 'N/A',
      workerName: `Daily Report ${result.summary.reportDateIst}`,
      details: `Manual EOD Summary triggered by ${req.user.email} -> ${targetRecipients.join(', ')} (status: ${result.logEntry.status})`,
      userId: req.user.id,
      userEmail: req.user.email,
      ipAddress: req.ip || req.headers['x-forwarded-for'] || '127.0.0.1'
    });

    const delivered = result.logEntry.status === 'SENT';
    res.status(delivered ? 200 : 400).json({
      success: delivered,
      status: result.logEntry.status,
      error: result.logEntry.error,
      logEntry: result.logEntry,
      config: result.config,
      summary: result.summary
    });
  } catch (err) {
    console.error('[API POST /api/notifications/daily-report/send-now] Error:', err.message);
    res.status(500).json({ success: false, error: err.message || 'Failed to send daily summary report.' });
  }
});

// Fabric Live Status & Realtime Diagnostic Ping (Restricted to ADMIN)
app.get('/api/fabric-status', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  try {
    const testResult = await testFabricConnection();
    res.json(testResult);
  } catch (err) {
    console.error('[Diagnostic /api/fabric-status] Error:', err.message);
    res.status(500).json({ success: false, error: 'Database diagnostics unavailable.' });
  }
});

// Start Microsoft Entra ID Device Code Authentication (Admin Only)
app.post('/api/fabric/auth/start', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  try {
    const session = await startDeviceCodeLogin();
    res.json({ success: true, ...session });
  } catch (err) {
    console.error('[API POST /api/fabric/auth/start] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to initiate Entra ID Device Code login.' });
  }
});

// Check Microsoft Entra ID Device Code Authentication Status (Admin Only)
app.get('/api/fabric/auth/status', authenticateToken, requireRole(['ADMIN']), (req, res) => {
  res.json({ success: true, ...getAuthStatus() });
});

// Trigger Full Synchronization of All Workers, Masters, Camps, Users, and Logs to Fabric SQL (Admin Only)
app.post('/api/fabric/sync-all', authenticateToken, requireRole(['ADMIN']), adminHeavyLimiter, async (req, res) => {
  try {
    const force = req.body?.force !== false;
    const result = await syncAllLocalStoresToFabric({ force });
    await dbLogAudit({
      role: req.user.role,
      action: 'FABRIC_FULL_SYNC',
      workerId: 'ALL',
      workerName: 'All Tables',
      details: `Admin ${req.user.email} triggered full Fabric SQL sync: ${JSON.stringify(result)}`,
      userId: req.user.id,
      userEmail: req.user.email,
      ipAddress: req.ip || req.headers['x-forwarded-for'] || '127.0.0.1'
    });
    res.json({ success: Boolean(result.synced), result });
  } catch (err) {
    console.error('[API POST /api/fabric/sync-all] Error:', err.message);
    res.status(500).json({ success: false, error: err.message || 'Full Fabric sync failed.' });
  }
});

// ============================================================================
// WORKFORCE ONBOARDING WORKFLOW ENDPOINTS (AUTHENTICATED & RBAC ENFORCED)
// ============================================================================

export const sanitizeWorkerForRole = (worker, role) => {
  if (!worker || typeof worker !== 'object') return worker;
  if (role === 'ADMIN' || role === 'LEADERSHIP' || role === 'HR' || role === 'MEDICAL') {
    return worker;
  }
  // Redact clinical measurements/remarks/history for non-medical operational & contractor roles
  const sanitizedMedical = worker.medical ? {
    bloodGroup: worker.medical.bloodGroup || '',
    fitnessStatus: worker.medical.fitnessStatus || '',
    examinedAt: worker.medical.examinedAt || null
  } : null;
  return {
    ...worker,
    medical: sanitizedMedical
  };
};

export const isWorkerVisibleToUser = (worker, user) => {
  if (!worker || !user) return false;
  if (user.role !== 'CONTRACTOR') return true;
  const userEmail = String(user.email || '').trim().toLowerCase();
  const subEmail = String(worker?.hr?.submittedByEmail || '').trim().toLowerCase();
  if (!subEmail) return false;
  return subEmail === userEmail;
};

export const isSafePhotoDataUrl = (raw) => {
  if (raw === undefined || raw === null || raw === '') return true;
  const str = String(raw).trim();
  if (!str) return true;
  if (str.length > 1600000) return false;
  if (/^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(str)) {
    return true;
  }
  if (/^data:image\/svg\+xml/i.test(str)) {
    const decoded = (() => {
      try { return decodeURIComponent(str); } catch { return str; }
    })().toLowerCase();
    return !(/<script|<foreignobject|on[a-z]+\s*=|javascript:/i.test(decoded));
  }
  return false;
};

export const isSafeDocumentDataUrl = (raw) => {
  if (raw === undefined || raw === null || raw === '') return true;
  const str = String(raw).trim();
  if (!str) return true;
  if (str.length > 6000000) return false;
  if (/^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(str)) {
    return true;
  }
  if (/^data:application\/pdf;base64,[A-Za-z0-9+/=]+$/i.test(str)) {
    return true;
  }
  return false;
};

export const validateClinicalVitals = (medical = {}) => {
  const hasSystolic = medical.bpSystolic !== undefined && medical.bpSystolic !== null && String(medical.bpSystolic).trim() !== '';
  const hasDiastolic = medical.bpDiastolic !== undefined && medical.bpDiastolic !== null && String(medical.bpDiastolic).trim() !== '';
  const systolic = Number(medical.bpSystolic);
  const diastolic = Number(medical.bpDiastolic);
  if (hasSystolic && (!Number.isInteger(systolic) || systolic < 50 || systolic > 260)) {
    return 'Systolic blood pressure must be an integer between 50 and 260.';
  }
  if (hasDiastolic && (!Number.isInteger(diastolic) || diastolic < 30 || diastolic > 180)) {
    return 'Diastolic blood pressure must be an integer between 30 and 180.';
  }
  return null;
};

export const computeStageTransition = (targetStep, currentWorker, stepPayload = {}, role = 'HR', nowIso = new Date().toISOString()) => {
  const curStage = Number(currentWorker?.stage ?? 0);
  const isAdmin = role === 'ADMIN';
  switch (targetStep) {
    case 'MEDICAL': {
      if (!isAdmin && curStage < 2 && curStage !== -1) {
        return { error: `Invalid medical stage transition from stage ${curStage}.`, status: 409 };
      }
      const fit = stepPayload.fitnessStatus;
      const isFit = fit === 'FIT' || fit === 'FIT_WITH_PRECAUTIONS' || fit === 'FIT_WITH_FOLLOW_UP';
      const isHold = fit === 'HOLD';
      const isUnfit = fit === 'UNFIT';
      const nextStage = isUnfit ? -1 : (isHold ? 2 : (isFit && curStage >= 3 ? curStage : (isFit ? 3 : 2)));
      const nextStatus = isUnfit ? 'FLAGGED' : (isHold ? 'HOLD' : (curStage === 7 && isFit ? 'COMPLETED' : 'IN_PROGRESS'));
      return { stage: nextStage, status: nextStatus, completedAt: curStage === 7 && isFit ? (currentWorker.completedAt || nowIso) : null };
    }
    case 'SAFETY': {
      if (!isAdmin && curStage < 3) {
        return { error: `Invalid safety stage transition from stage ${curStage}. Medical clearance required first.`, status: 409 };
      }
      const nextStage = curStage >= 5 ? curStage : 5;
      return { stage: nextStage, status: curStage === 7 ? 'COMPLETED' : 'IN_PROGRESS', completedAt: curStage === 7 ? (currentWorker.completedAt || nowIso) : null };
    }
    case 'CWMS': {
      if (!isAdmin && curStage < 3) {
        return { error: `Invalid CWMS transition from stage ${curStage}. Safety induction required first.`, status: 409 };
      }
      const nextStage = curStage >= 5 ? curStage : 5;
      return { stage: nextStage, status: curStage === 7 ? 'COMPLETED' : 'IN_PROGRESS', completedAt: curStage === 7 ? (currentWorker.completedAt || nowIso) : null };
    }
    case 'IT': {
      if (!isAdmin && curStage < 4) {
        return { error: `Invalid IT biometric transition from stage ${curStage}. Safety induction required first.`, status: 409 };
      }
      const enrolled = Boolean(stepPayload.faceBiometricRegistered || stepPayload.itAdminSignature);
      const nextStage = curStage >= 6 ? curStage : (enrolled ? 6 : 5);
      return { stage: nextStage, status: curStage === 7 ? 'COMPLETED' : 'IN_PROGRESS', completedAt: curStage === 7 ? (currentWorker.completedAt || nowIso) : null };
    }
    case 'CAMP': {
      if (!isAdmin && curStage < 6) {
        return { error: `Invalid Camp allocation transition from stage ${curStage}. IT biometrics required first.`, status: 409 };
      }
      return { stage: 7, status: 'COMPLETED', completedAt: currentWorker.completedAt || nowIso };
    }
    default:
      return { error: 'Unsupported stage transition.', status: 400 };
  }
};

const stripWorkerPhotoForList = (worker) => {
  if (!worker || typeof worker !== 'object') return worker;
  const hasPhoto = Boolean(String(worker?.hr?.photo || worker?.photo || '').trim() || worker?.hr?.hasPhoto || worker?.hasPhoto);
  const hasAadhaarDoc = Boolean(String(worker?.hr?.aadhaarCardUrl || '').trim() || worker?.hr?.hasAadhaarDoc || worker?.hasAadhaarDoc);
  if (!worker.hr) {
    return { ...worker, photo: '', hasPhoto, hasAadhaarDoc };
  }
  return {
    ...worker,
    photo: '',
    hasPhoto,
    hasAadhaarDoc,
    hr: {
      ...worker.hr,
      photo: '',
      hasPhoto,
      aadhaarCardUrl: '',
      hasAadhaarDoc
    }
  };
};

// GET all workers (Authenticated + Role-Scoped PHI Protection; supports optional ?limit, ?offset, ?updatedSince, ?includePhotos=1)
app.get('/api/workers', authenticateToken, workersReadLimiter, async (req, res) => {
  try {
    const allWorkers = await dbGetAllWorkers();
    let visibleWorkers = req.user.role === 'CONTRACTOR'
      ? allWorkers.filter(w => isWorkerVisibleToUser(w, req.user))
      : allWorkers;
    const updatedSince = req.query?.updatedSince ? new Date(String(req.query.updatedSince)).getTime() : NaN;
    if (Number.isFinite(updatedSince)) {
      visibleWorkers = visibleWorkers.filter(w => new Date(w?.updatedAt || w?.createdAt || 0).getTime() >= updatedSince);
    }
    const totalCount = visibleWorkers.length;
    const rawLimit = req.query?.limit !== undefined ? parseInt(String(req.query.limit), 10) : NaN;
    const rawOffset = req.query?.offset !== undefined ? parseInt(String(req.query.offset), 10) : 0;
    if (Number.isInteger(rawLimit) && rawLimit > 0) {
      const safeLimit = Math.min(rawLimit, 2000);
      const safeOffset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0;
      visibleWorkers = visibleWorkers.slice(safeOffset, safeOffset + safeLimit);
    }
    const includePhotos = req.query?.includePhotos === '1' || req.query?.includePhotos === 'true';
    const scoped = visibleWorkers.map(w => {
      const sanitized = sanitizeWorkerForRole(w, req.user.role);
      return includePhotos ? sanitized : stripWorkerPhotoForList(sanitized);
    });
    res.json({ success: true, count: scoped.length, total: totalCount, data: scoped });
  } catch (err) {
    console.error('[API /api/workers] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to retrieve worker roster from database.' });
  }
});

// POST Batch Fetch Worker Photos (Authenticated + Role-Scoped)
app.post('/api/workers/photos', authenticateToken, workersReadLimiter, async (req, res) => {
  try {
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const requestedIds = Array.from(new Set(rawIds.map(id => String(id || '').trim()).filter(Boolean))).slice(0, 150);
    if (requestedIds.length === 0) {
      return res.json({ success: true, photos: {} });
    }
    let allowedIds = requestedIds;
    if (req.user.role === 'CONTRACTOR') {
      const allWorkers = await dbGetAllWorkers();
      const visibleMap = new Map(
        allWorkers.filter(w => isWorkerVisibleToUser(w, req.user)).map(w => [w.id, true])
      );
      allowedIds = requestedIds.filter(id => visibleMap.has(id));
    }
    const photos = await dbGetWorkerPhotos(allowedIds);
    res.json({ success: true, photos });
  } catch (err) {
    console.error('[API POST /api/workers/photos] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to fetch worker photographs.' });
  }
});

// GET Single Worker Photo (Authenticated + Role-Scoped)
app.get('/api/workers/:id/photo', authenticateToken, workersReadLimiter, async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    if (!id) return res.status(400).json({ success: false, error: 'Worker ID is required.' });
    if (req.user.role === 'CONTRACTOR') {
      const allWorkers = await dbGetAllWorkers();
      const target = allWorkers.find(w => w.id === id);
      if (!isWorkerVisibleToUser(target, req.user)) {
        return res.status(403).json({ success: false, error: 'Access denied.' });
      }
    }
    const photos = await dbGetWorkerPhotos([id]);
    res.json({ success: true, id, photo: photos[id] || '' });
  } catch (err) {
    console.error('[API GET /api/workers/:id/photo] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to fetch worker photograph.' });
  }
});

// GET Single Worker Aadhaar / Govt ID Document (Authenticated + Role-Scoped)
app.get('/api/workers/:id/aadhaar-doc', authenticateToken, workersReadLimiter, async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    if (!id) return res.status(400).json({ success: false, error: 'Worker ID is required.' });
    if (req.user.role === 'CONTRACTOR') {
      const worker = await dbGetWorkerById(id);
      if (!isWorkerVisibleToUser(worker, req.user)) {
        return res.status(403).json({ success: false, error: 'Access denied.' });
      }
    }
    const doc = await dbGetWorkerAadhaarDoc(id);
    res.json({ success: true, id, ...doc });
  } catch (err) {
    console.error('[API GET /api/workers/:id/aadhaar-doc] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to fetch Aadhaar / Govt ID document.' });
  }
});

// POST Reconcile & Repair Missing / Out-of-Sync Worker Stage Records in Database (Restricted to ADMIN)
app.post('/api/workers/reconcile', authenticateToken, requireRole(['ADMIN']), adminHeavyLimiter, async (req, res) => {
  try {
    const pendingFlushed = await flushPendingSyncToFabric();
    const report = await reconcileWorkersInFabric();
    const workers = await dbGetAllWorkers();
    res.json({
      success: true,
      report: { ...report, pendingFlushed, totalWorkers: workers.length },
      data: workers
    });
  } catch (err) {
    console.error('[API POST /api/workers/reconcile] Error:', err.message);
    res.status(500).json({ success: false, error: 'Database reconciliation failed.' });
  }
});

// POST new worker (Step 1: HR Registration - Restricted to ADMIN and HR)
// Serialized FIFO lock protecting Worker ID / Employee ID sequence allocation against concurrent HR desks
let _workerRegistrationLock = Promise.resolve();
const withWorkerRegistrationLock = (taskFn) => {
  const next = _workerRegistrationLock.then(() => taskFn(), () => taskFn());
  _workerRegistrationLock = next.catch(() => {});
  return next;
};

const normalizeGovIdServer = (value) =>
  String(value || '').replace(/[\s-]+/g, '').trim().toUpperCase();

const recentClientSubmissions = new Map();
const recordClientSubmission = (clientSubmissionId, workerId) => {
  const key = String(clientSubmissionId || '').trim();
  if (!key || !workerId) return;
  recentClientSubmissions.set(key, workerId);
  if (recentClientSubmissions.size > 2000) {
    const oldestKey = recentClientSubmissions.keys().next().value;
    if (oldestKey) recentClientSubmissions.delete(oldestKey);
  }
};

/**
 * Matches a duplicate POST /api/workers submission back to its already-persisted worker
 * when an earlier request succeeded on the server after client timeout or concurrent ID reallocation.
 */
export const findIdempotentRegistrationMatch = ({
  existing = [],
  newWorker = {},
  isOutboxRetry = false,
  recentMap = recentClientSubmissions
} = {}) => {
  const normGovId = normalizeGovIdServer(newWorker?.hr?.idProofRef);
  const clientSubId = String(newWorker?.hr?.clientSubmissionId || '').trim();

  if (clientSubId) {
    const mappedId = recentMap instanceof Map ? recentMap.get(clientSubId) : null;
    const bySubId = existing.find(
      w => w && ((mappedId && w.id === mappedId) || (w.hr?.clientSubmissionId && w.hr.clientSubmissionId === clientSubId))
    );
    if (bySubId) return bySubId;
  }

  if (!normGovId) return null;
  const dupGov = existing.find(w => w && normalizeGovIdServer(w.hr?.idProofRef) === normGovId);
  if (!dupGov) return null;

  if (dupGov.id === newWorker.id) return dupGov;

  if (isOutboxRetry) {
    const reqName = String(newWorker?.hr?.fullName || '').trim().toUpperCase();
    const existName = String(dupGov?.hr?.fullName || '').trim().toUpperCase();
    const tReq = new Date(newWorker?.createdAt || 0).getTime();
    const tExist = new Date(dupGov?.createdAt || 0).getTime();
    if (
      reqName &&
      reqName === existName &&
      !Number.isNaN(tReq) &&
      !Number.isNaN(tExist) &&
      Math.abs(tExist - tReq) < 24 * 60 * 60 * 1000
    ) {
      return dupGov;
    }
  }
  return null;
};

const allocateUniqueWorkerIds = (existingWorkers, requestedWorker, { isUpdate = false } = {}) => {
  const year = new Date().getFullYear();
  const usedIds = new Set(existingWorkers.map(w => String(w.id || '').trim()).filter(Boolean));

  let refId = String(requestedWorker.id || '').trim();
  if (!isUpdate && (!refId || usedIds.has(refId))) {
    let maxRef = 0;
    existingWorkers.forEach(w => {
      const m = String(w.id || '').match(/-(\d+)$/);
      if (m) {
        const n = parseInt(m[1], 10);
        if (n > maxRef) maxRef = n;
      }
    });
    do {
      maxRef += 1;
      refId = `WRK-${year}-${String(maxRef).padStart(3, '0')}`;
    } while (usedIds.has(refId));
  }

  const usedEmpIds = new Set(
    existingWorkers
      .filter(w => w.id !== refId)
      .map(w => String(w.assignedWorkerId || '').trim().toUpperCase())
      .filter(Boolean)
  );

  let empId = String(requestedWorker.assignedWorkerId || '').trim().toUpperCase();
  if (!empId || usedEmpIds.has(empId)) {
    const cleanContractor = String(requestedWorker.hr?.contractorCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const cleanLocation = String(requestedWorker.hr?.locationCode || '15').trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || '15';
    if (cleanContractor) {
      const prefix = `${cleanContractor}${cleanLocation}`;
      let maxSeq = 0;
      existingWorkers.forEach(w => {
        const raw = String(w.assignedWorkerId || '').trim().toUpperCase();
        if (raw.startsWith(prefix)) {
          const suffix = raw.slice(prefix.length);
          if (/^\d+$/.test(suffix)) {
            const n = parseInt(suffix, 10);
            if (n > maxSeq) maxSeq = n;
          }
        }
      });
      do {
        maxSeq += 1;
        empId = `${prefix}${String(maxSeq).padStart(4, '0')}`;
      } while (usedEmpIds.has(empId));
    } else {
      let maxNum = 1000;
      existingWorkers.forEach(w => {
        const match = String(w.assignedWorkerId || '').match(/-(\d+)$/);
        if (match) {
          const n = parseInt(match[1], 10);
          if (n > maxNum) maxNum = n;
        }
      });
      do {
        maxNum += 1;
        empId = `LME-${year}-${maxNum}`;
      } while (usedEmpIds.has(empId));
    }
  }

  return { id: refId, assignedWorkerId: empId };
};

// POST Register New Worker (Step 1: HR -> Medical Queue, or Contractor -> HR Review Queue)
app.post('/api/workers', authenticateToken, requireRole(['ADMIN', 'HR', 'CONTRACTOR']), async (req, res) => {
  try {
    const {
      _isUpdate,
      _acceptReview,
      _isOutboxRetry,
      _pendingLocalSync,
      _outboxQueueId,
      _outboxError,
      _fabricPendingSync,
      _fabricSaved,
      _emailNotification,
      _cwmsPushResult,
      ...newWorker
    } = req.body || {};
    if (!newWorker || !newWorker.id || !newWorker.hr) {
      return res.status(400).json({ success: false, error: 'Invalid worker registration payload: Missing worker ID or HR object.' });
    }
    if (!newWorker.hr.fullName || !String(newWorker.hr.fullName).trim()) {
      newWorker.hr.fullName = newWorker.assignedWorkerId ? `Candidate (${newWorker.assignedWorkerId})` : 'Unnamed Candidate';
    }

    const isContractorUser = req.user.role === 'CONTRACTOR';
    const nowIso = new Date().toISOString();

    if (!isSafePhotoDataUrl(newWorker.hr.photo)) {
      return res.status(400).json({ success: false, error: 'Invalid or unsafe photograph data URL format.' });
    }
    if (!isSafeDocumentDataUrl(newWorker.hr.aadhaarCardUrl)) {
      return res.status(400).json({ success: false, error: 'Invalid or oversized Aadhaar / Govt ID document (allowed: JPEG, PNG, WEBP, GIF, PDF up to 4MB).' });
    }

    const txResult = await withWorkerRegistrationLock(async () => {
      if (req.aborted || res.destroyed || res.writableEnded) {
        return {
          status: 499,
          aborted: true,
          body: { success: false, error: 'Client disconnected before registration lock acquired.' }
        };
      }

      const existing = await dbGetWorkersSnapshot();
      const targetIdForMatch = _isUpdate ? newWorker.id : null;
      const existingRecord = _isUpdate ? existing.find(w => w.id === newWorker.id) : null;

      if (_isUpdate && !existingRecord) {
        return {
          status: 404,
          body: { success: false, error: 'Worker record not found for update.' }
        };
      }

      if (isContractorUser && _isUpdate && existingRecord) {
        if (!isWorkerVisibleToUser(existingRecord, req.user)) {
          return {
            status: 403,
            body: { success: false, error: 'Access denied: cannot modify another contractor agency candidate.' }
          };
        }
        if (existingRecord.stage !== 1) {
          return {
            status: 403,
            body: { success: false, error: 'This candidate has already been accepted by HR and can no longer be modified from Contractor login.' }
          };
        }
      }

      // 1. Strict Backend Govt ID / Aadhaar Mandatory & Uniqueness Validation
      const idType = String(newWorker.hr.idProofType || 'Aadhaar').trim();
      const normGovId = normalizeGovIdServer(newWorker.hr.idProofRef);
      if (!normGovId) {
        return {
          status: 400,
          body: { success: false, error: `${idType} / Govt ID reference number is mandatory and cannot be blank.` }
        };
      }
      if (idType.toLowerCase().includes('aadhaar') && !/^\d{12}$/.test(normGovId)) {
        return {
          status: 400,
          body: { success: false, error: 'Aadhaar reference number must be exactly 12 digits.' }
        };
      }
      if (!idType.toLowerCase().includes('aadhaar') && normGovId.length < 5) {
        return {
          status: 400,
          body: { success: false, error: `${idType} reference number must be at least 5 characters.` }
        };
      }

      if (!_isUpdate) {
        const idempotentMatch = findIdempotentRegistrationMatch({
          existing,
          newWorker,
          isOutboxRetry: Boolean(_isOutboxRetry)
        });
        if (idempotentMatch) {
          if (newWorker.hr?.clientSubmissionId) {
            recordClientSubmission(newWorker.hr.clientSubmissionId, idempotentMatch.id);
          }
          return {
            status: 200,
            body: { success: true, data: idempotentMatch, deduplicated: true, emailNotification: null }
          };
        }
      }

      const dupGov = existing.find(
        w => w && w.id !== targetIdForMatch && normalizeGovIdServer(w.hr?.idProofRef) === normGovId
      );
      if (dupGov) {
        return {
          status: 400,
          body: {
            success: false,
            error: `Duplicate Govt ID: ${dupGov.hr?.idProofType || idType} (${newWorker.hr.idProofRef}) is already registered to ${dupGov.hr?.fullName || 'another worker'} (${dupGov.assignedWorkerId || dupGov.id}).`
          }
        };
      }

      // 2. Portrait Photo & Aadhaar Document (preserve unchanged blobs without re-uploading over WAN on updates)
      const incomingPhoto = String(newWorker.hr.photo || '').trim();
      const existingPhoto = String(existingRecord?.hr?.photo || '').trim();
      const photoChanged = !_isUpdate ? Boolean(incomingPhoto) : Boolean(incomingPhoto && incomingPhoto !== existingPhoto);
      const effectivePhoto = incomingPhoto || existingPhoto;
      newWorker.hr.photo = effectivePhoto;
      newWorker.hr.hasPhoto = Boolean(effectivePhoto);
      newWorker.hasPhoto = newWorker.hr.hasPhoto;

      const clearAadhaarDoc = Boolean(newWorker.hr.clearAadhaarDoc);
      const incomingAadhaarUrl = clearAadhaarDoc ? '' : String(newWorker.hr.aadhaarCardUrl || '').trim();
      const existingAadhaarUrl = String(existingRecord?.hr?.aadhaarCardUrl || '').trim();
      const aadhaarChanged = clearAadhaarDoc || (!_isUpdate
        ? Boolean(incomingAadhaarUrl)
        : Boolean(incomingAadhaarUrl && incomingAadhaarUrl !== existingAadhaarUrl));
      const effectiveAadhaarUrl = clearAadhaarDoc ? '' : (incomingAadhaarUrl || existingAadhaarUrl);
      const effectiveAadhaarName = clearAadhaarDoc
        ? ''
        : String(newWorker.hr.aadhaarCardName || existingRecord?.hr?.aadhaarCardName || '').trim();
      newWorker.hr.aadhaarCardUrl = effectiveAadhaarUrl;
      newWorker.hr.aadhaarCardName = effectiveAadhaarName;
      newWorker.hr.hasAadhaarDoc = Boolean(effectiveAadhaarUrl || (!clearAadhaarDoc && (newWorker.hr.hasAadhaarDoc || existingRecord?.hasAadhaarDoc)));
      newWorker.hasAadhaarDoc = newWorker.hr.hasAadhaarDoc;
      if (Array.isArray(existingRecord?.transferHistory) && existingRecord.transferHistory.length > 0) {
        newWorker.transferHistory = existingRecord.transferHistory;
        newWorker.lastTransfer = existingRecord.lastTransfer || existingRecord.transferHistory[0];
      }

      // 3. Concurrency-Safe Server ID Allocation (prevents duplicate Worker / Employee IDs across parallel HR desks)
      const allocated = allocateUniqueWorkerIds(existing, newWorker, { isUpdate: Boolean(_isUpdate) });
      newWorker.id = allocated.id;
      newWorker.assignedWorkerId = allocated.assignedWorkerId;

      if (isContractorUser) {
        newWorker.stage = 1;
        newWorker.status = 'PENDING_HR_REVIEW';
        newWorker.hr.submittedByRole = 'CONTRACTOR';
        newWorker.hr.submittedBy = existingRecord?.hr?.submittedBy || req.user.name || 'Contractor';
        newWorker.hr.submittedByEmail = existingRecord?.hr?.submittedByEmail || req.user.email || '';
        newWorker.hr.submittedAt = existingRecord?.hr?.submittedAt || nowIso;
        newWorker.stageTimestamps = {
          ...(existingRecord?.stageTimestamps || {}),
          submittedAt: newWorker.hr.submittedAt
        };
      } else if (!_isUpdate) {
        newWorker.stage = 2;
        newWorker.status = 'IN_PROGRESS';
        newWorker.stageTimestamps = {
          ...(newWorker.stageTimestamps || {}),
          hrAt: newWorker.stageTimestamps?.hrAt || nowIso
        };
      } else if (existingRecord) {
        const promotePendingHrToMedical =
          existingRecord.stage === 1 &&
          (_acceptReview || String(existingRecord.hr?.submittedByRole || '').toUpperCase() !== 'CONTRACTOR');
        newWorker.stage = promotePendingHrToMedical ? 2 : existingRecord.stage;
        newWorker.status = promotePendingHrToMedical ? 'IN_PROGRESS' : (existingRecord.status || 'IN_PROGRESS');
        if (_acceptReview) {
          if (Number(existingRecord.stage) > 2) {
            return {
              status: 409,
              body: { success: false, error: `Candidate is already past HR Review (Stage ${existingRecord.stage}).` }
            };
          }
          newWorker.stage = 2;
          newWorker.status = 'IN_PROGRESS';
          newWorker.hr.hrReviewedBy = req.user.name || req.user.email || 'HR Officer';
          newWorker.hr.hrReviewedAt = nowIso;
          newWorker.hr.submittedByRole = existingRecord?.hr?.submittedByRole || newWorker.hr.submittedByRole || 'CONTRACTOR';
          newWorker.hr.submittedBy = existingRecord?.hr?.submittedBy || newWorker.hr.submittedBy || '';
          newWorker.hr.submittedByEmail = existingRecord?.hr?.submittedByEmail || newWorker.hr.submittedByEmail || '';
          newWorker.hr.submittedAt = existingRecord?.hr?.submittedAt || newWorker.hr.submittedAt || existingRecord?.createdAt || nowIso;
          newWorker.stageTimestamps = {
            ...(existingRecord?.stageTimestamps || {}),
            ...(newWorker.stageTimestamps || {}),
            submittedAt: newWorker.hr.submittedAt,
            hrReviewedAt: nowIso,
            hrAt: nowIso
          };
        }
      } else {
        newWorker.stage = 2;
        newWorker.status = 'IN_PROGRESS';
      }

      const [contractorsForHr, mastersForHr] = await Promise.all([
        dbGetAllContractors({ maxStaleMs: 30000 }).catch(() => []),
        dbGetDropdownMasters({ maxStaleMs: 30000 }).catch(() => ({}))
      ]);
      const resolvedHrCwms = resolveWorkerCwmsFields(newWorker, contractorsForHr, mastersForHr || {});
      newWorker.hr = {
        ...newWorker.hr,
        cwmsSite: resolvedHrCwms.cwmsSite,
        deptCode: resolvedHrCwms.deptCode,
        categoryCode: resolvedHrCwms.categoryCode,
        divisionCode: resolvedHrCwms.divisionCode,
        designationCode: resolvedHrCwms.designationCode,
        areaCode: resolvedHrCwms.areaCode
      };
      newWorker.updatedAt = nowIso;

      // Reserve worker in memory + fallback store synchronously BEFORE releasing the lock (~2ms lock hold)
      dbReserveWorkerHR(newWorker, true);
      if (!_isUpdate && newWorker.hr?.clientSubmissionId) {
        recordClientSubmission(newWorker.hr.clientSubmissionId, newWorker.id);
      }

      return {
        status: _isUpdate ? 200 : 201,
        needsPersist: true,
        workerToPersist: newWorker,
        skipUnchangedMedia: Boolean(_isUpdate && !photoChanged && !aadhaarChanged)
      };
    });

    if (!txResult?.needsPersist) {
      if (!res.writableEnded && !res.destroyed) {
        res.status(txResult.status || 200).json(txResult.body);
      }
      return;
    }

    // Persist to Fabric SQL outside the global registration lock with bounded wait so HR never hangs >25s
    const saved = await dbRegisterWorkerHR(txResult.workerToPersist, {
      skipUnchangedMedia: txResult.skipUnchangedMedia,
      fastReturnTimeoutMs: 6000
    });

    // Omit heavy unchanged Aadhaar data URL from _isUpdate echo to avoid 400KB+ redundant responses
    const responseData = (txResult.skipUnchangedMedia && _isUpdate && saved?.hr?.aadhaarCardUrl)
      ? {
          ...saved,
          hr: {
            ...saved.hr,
            aadhaarCardUrl: '',
            hasAadhaarDoc: Boolean(saved.hasAadhaarDoc)
          }
        }
      : saved;

    if (!res.writableEnded && !res.destroyed) {
      res.status(txResult.status).json({
        success: true,
        data: responseData,
        emailNotification: null
      });
    }

    const auditActor = { ...req.user };
    const auditIp = getClientIp(req);
    setImmediate(() => {
      void (async () => {
        try {
          const hrAuditAction = isContractorUser
            ? (_isUpdate ? 'CONTRACTOR_WORKER_UPDATED' : 'CONTRACTOR_WORKER_SUBMITTED')
            : (_acceptReview
              ? 'HR_CONTRACTOR_SUBMISSION_ACCEPTED'
              : (_isUpdate ? 'HR_WORKER_UPDATED' : 'HR_WORKER_REGISTERED'));
          await recordServerAudit({ user: auditActor, ip: auditIp, headers: {} }, {
            role: auditActor.role,
            action: hrAuditAction,
            workerId: saved.id,
            workerName: saved.hr?.fullName || saved.assignedWorkerId,
            details: _isUpdate
              ? (_acceptReview
                ? `HR accepted contractor submission (${saved.assignedWorkerId || saved.id}) and routed to Medical.`
                : `Updated HR profile (${saved.assignedWorkerId || saved.id}).`)
              : `Registered worker (${saved.assignedWorkerId || saved.id}) under ${saved.hr?.contractorName || 'N/A'}.`
          });
        } catch (auditErr) {
          console.warn('[API POST /api/workers] Background audit error:', auditErr.message);
        }

        try {
          syncAccountsWithStore();
          if (isContractorUser && !_isUpdate) {
            await dispatchStageNotification({
              transitionKey: 'CONTRACTOR_TO_HR_REVIEW',
              nextRoles: ['HR'],
              worker: saved,
              accounts: SYSTEM_ACCOUNTS,
              actor: auditActor,
              extraDetails: `Submitted by Contractor (${auditActor.name}) | Contractor: ${saved.hr?.contractorName || 'N/A'} | Trade: ${saved.hr?.trade || 'N/A'}`
            });
          } else if ((!_isUpdate || _acceptReview) && saved.stage === 2) {
            await dispatchStageNotification({
              transitionKey: 'STEP_1_TO_MEDICAL',
              nextRoles: ['MEDICAL'],
              worker: saved,
              accounts: SYSTEM_ACCOUNTS,
              actor: auditActor,
              extraDetails: `Contractor: ${saved.hr?.contractorName || 'N/A'} | Trade: ${saved.hr?.trade || 'N/A'}`
            });
          }
        } catch (emailErr) {
          console.warn('[API POST /api/workers] Background notification error:', emailErr.message);
        }

        try {
          driveSyncManager.enqueueWorkerPhotoSync(saved);
        } catch (driveErr) {
          console.warn('[API POST /api/workers] Background Drive enqueue error:', driveErr.message);
        }
      })();
    });
  } catch (err) {
    console.error('[API POST /api/workers] Error:', err.message);
    if (!res.writableEnded && !res.destroyed) {
      res.status(500).json({ success: false, error: 'Database write error during candidate registration.' });
    }
  }
});

// PATCH Worker Photo (Direct to Fabric SQL - Restricted to ADMIN, HR, IT, CAMP)
app.patch('/api/workers/:id/photo', authenticateToken, requireRole(['ADMIN', 'HR', 'IT', 'CAMP']), async (req, res) => {
  try {
    const { id } = req.params;
    const { photo } = req.body || {};
    if (!photo) {
      return res.status(400).json({ success: false, error: 'Photograph data URL is required.' });
    }
    if (!isSafePhotoDataUrl(photo)) {
      return res.status(400).json({ success: false, error: 'Unsupported or unsafe photograph format/size.' });
    }
    const updated = await dbUpdateWorkerPhoto(id, photo);
    driveSyncManager.enqueueWorkerPhotoSync({
      ...(updated || { id }),
      hr: { ...(updated?.hr || {}), photo, hasPhoto: true },
      hasPhoto: true
    });
    await recordServerAudit(req, {
      role: req.user.role,
      action: 'WORKER_PHOTO_UPDATED',
      workerId: id,
      workerName: id,
      details: `Updated worker portrait photograph.`
    });
    res.json({ success: true, data: updated });
  } catch (err) {
    console.error('[API PATCH /api/workers/:id/photo] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to update candidate photograph.' });
  }
});

// PATCH Worker Aadhaar / Govt ID Document (Restricted to ADMIN, HR, CONTRACTOR for own pending Stage 1 candidates)
app.patch('/api/workers/:id/aadhaar-doc', authenticateToken, requireRole(['ADMIN', 'HR', 'CONTRACTOR']), async (req, res) => {
  try {
    const { id } = req.params;
    const { aadhaarCardUrl = '', aadhaarCardName = '' } = req.body || {};
    if (!isSafeDocumentDataUrl(aadhaarCardUrl)) {
      return res.status(400).json({ success: false, error: 'Unsupported or oversized Aadhaar / Govt ID file (allowed: JPEG, PNG, WEBP, GIF, PDF up to 4MB).' });
    }
    const existingWorker = await dbGetWorkerById(id);
    if (!existingWorker) {
      return res.status(404).json({ success: false, error: 'Worker record not found.' });
    }
    if (req.user.role === 'CONTRACTOR') {
      if (!isWorkerVisibleToUser(existingWorker, req.user) || Number(existingWorker.stage) > 1) {
        return res.status(403).json({ success: false, error: 'Access denied.' });
      }
    }
    const updated = await dbUpdateWorkerAadhaarDoc(id, aadhaarCardUrl, aadhaarCardName);
    await recordServerAudit(req, {
      role: req.user.role,
      action: aadhaarCardUrl ? 'WORKER_AADHAAR_DOC_UPDATED' : 'WORKER_AADHAAR_DOC_REMOVED',
      workerId: id,
      workerName: existingWorker.hr?.fullName || id,
      details: aadhaarCardUrl
        ? `Uploaded Aadhaar/Govt ID document (${aadhaarCardName || 'document'}).`
        : 'Removed uploaded Aadhaar/Govt ID document.'
    });
    res.json({ success: true, data: updated });
  } catch (err) {
    console.error('[API PATCH /api/workers/:id/aadhaar-doc] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to update Aadhaar / Govt ID document.' });
  }
});

/**
 * Pure state-builder for Worker Contractor Transfer.
 * Generates a unique Employee ID under the target contractor, preserves all prior Medical / Safety /
 * CWMS / IT / Camp records and documents, carries forward active induction stage without resetting,
 * and records an immutable before/after field diff in transferHistory.
 */
export const buildWorkerTransferState = ({
  worker,
  targetContractor = {},
  locations = [],
  overrides = {},
  allWorkers = [],
  actor = {},
  reason = '',
  remarks = '',
  nowIso = new Date().toISOString()
} = {}) => {
  if (!worker || !worker.id) {
    return { error: 'Worker record is required.', status: 400 };
  }
  const prevHr = worker.hr || {};
  const nextContractorName = String(targetContractor.companyName || overrides.contractorName || '').trim();
  const nextContractorCode = String(targetContractor.contractorCode || overrides.contractorCode || '').trim().toUpperCase();
  if (!nextContractorName && !nextContractorCode) {
    return { error: 'Target contractor agency is required.', status: 400 };
  }

  const prevContractorCode = String(prevHr.contractorCode || '').trim().toUpperCase();
  const prevContractorName = String(prevHr.contractorName || '').trim();
  const prevLocationCode = String(prevHr.locationCode || '15').trim().toUpperCase() || '15';
  const requestedLocationCode = String(
    overrides.locationCode || targetContractor.locationCode || prevLocationCode || '15'
  ).trim().toUpperCase() || '15';

  const isSameContractor =
    (nextContractorCode && prevContractorCode && nextContractorCode === prevContractorCode) ||
    (!nextContractorCode && !prevContractorCode && nextContractorName.toUpperCase() === prevContractorName.toUpperCase());
  if (isSameContractor && requestedLocationCode === prevLocationCode) {
    return {
      error: 'Worker is already assigned to this contractor and location. Select a different target contractor or location.',
      status: 400
    };
  }

  const locMatch = (locations || []).find(
    (l) => String(l.locationCode || '').trim().toUpperCase() === requestedLocationCode
  );
  const nextLocationName = String(
    overrides.locationName || targetContractor.locationName || locMatch?.locationName || prevHr.locationName || ''
  ).trim();
  const nextContractorLicense = String(
    overrides.contractorLicense !== undefined && overrides.contractorLicense !== ''
      ? overrides.contractorLicense
      : (targetContractor.licenseNo || targetContractor.labourLicenseNo || '')
  ).trim();
  const nextWorkingLocation = String(
    overrides.workingLocation !== undefined && overrides.workingLocation !== ''
      ? overrides.workingLocation
      : (prevHr.workingLocation || '')
  ).trim();
  const nextDivisionCode = String(
    overrides.divisionCode !== undefined && overrides.divisionCode !== ''
      ? overrides.divisionCode
      : (prevHr.divisionCode || worker.cwms?.divisionCode || '')
  ).trim();
  const nextCwmsSite = String(
    overrides.cwmsSite !== undefined && overrides.cwmsSite !== ''
      ? overrides.cwmsSite
      : (prevHr.cwmsSite || worker.cwms?.cwmsSite || resolveCwmsSiteFromLocation(requestedLocationCode, nextLocationName, nextWorkingLocation))
  ).trim();
  const nextDeptCode = String(
    overrides.deptCode !== undefined && overrides.deptCode !== ''
      ? overrides.deptCode
      : resolveCwmsDeptFromContractor(targetContractor?.department || '', nextCwmsSite)
  ).trim();
  const nextCategoryCode = String(
    overrides.categoryCode !== undefined && overrides.categoryCode !== ''
      ? overrides.categoryCode
      : ((prevHr.cwmsSite && prevHr.cwmsSite === nextCwmsSite && prevHr.categoryCode)
        ? prevHr.categoryCode
        : resolveCwmsCategorySkilled(nextCwmsSite))
  ).trim();

  const prevEmployeeId = String(worker.assignedWorkerId || '').trim();
  const existingHistory = Array.isArray(worker.transferHistory) ? worker.transferHistory : [];
  const excludedIds = [
    ...(Array.isArray(allWorkers) ? allWorkers : []),
    ...(prevEmployeeId ? [{ id: '__PREV_EMPID__', assignedWorkerId: prevEmployeeId }] : []),
    ...existingHistory
      .filter(h => h?.previousEmployeeId || h?.newEmployeeId)
      .flatMap((h, i) => [
        h.previousEmployeeId ? { id: `__HIST_PREV_${i}`, assignedWorkerId: h.previousEmployeeId } : null,
        h.newEmployeeId ? { id: `__HIST_NEW_${i}`, assignedWorkerId: h.newEmployeeId } : null
      ])
      .filter(Boolean)
  ];

  const allocated = allocateUniqueWorkerIds(
    excludedIds,
    {
      id: worker.id,
      assignedWorkerId: '',
      hr: {
        ...prevHr,
        contractorCode: nextContractorCode,
        contractorName: nextContractorName,
        locationCode: requestedLocationCode
      }
    },
    { isUpdate: true }
  );
  const newEmployeeId = allocated.assignedWorkerId;

  const carriedForwardStage = Number(worker.stage || 1);
  const carriedForwardStatus = worker.status || (carriedForwardStage >= 7 ? 'COMPLETED' : 'IN_PROGRESS');
  const retainedRecords = {
    hrProfileRetained: true,
    photoRetained: Boolean(worker.hasPhoto || prevHr.hasPhoto || prevHr.photo),
    aadhaarDocRetained: Boolean(worker.hasAadhaarDoc || prevHr.hasAadhaarDoc || prevHr.aadhaarCardUrl),
    medicalRetained: Boolean(worker.medical),
    safetyRetained: Boolean(worker.safety),
    cwmsRetained: Boolean(worker.cwms || prevHr.cwmsEnteredAt),
    itBiometricsRetained: Boolean(worker.it),
    campRetained: Boolean(worker.camp)
  };

  const diffCandidates = [
    { field: 'assignedWorkerId', label: 'Employee ID', from: prevEmployeeId || '—', to: newEmployeeId || '—' },
    { field: 'contractorName', label: 'Contractor Agency', from: prevContractorName || '—', to: nextContractorName || '—' },
    { field: 'contractorCode', label: 'Contractor Code', from: prevContractorCode || '—', to: nextContractorCode || '—' },
    { field: 'contractorLicense', label: 'Contractor License', from: String(prevHr.contractorLicense || '') || '—', to: nextContractorLicense || '—' },
    { field: 'locationCode', label: 'Location Code', from: prevLocationCode || '—', to: requestedLocationCode || '—' },
    { field: 'locationName', label: 'Location Name', from: String(prevHr.locationName || '') || '—', to: nextLocationName || '—' },
    { field: 'workingLocation', label: 'Working Location', from: String(prevHr.workingLocation || '') || '—', to: nextWorkingLocation || '—' },
    { field: 'divisionCode', label: 'CWMS Division', from: String(prevHr.divisionCode || '') || '—', to: nextDivisionCode || '—' },
    { field: 'cwmsSite', label: 'CWMS Site', from: String(prevHr.cwmsSite || '') || '—', to: nextCwmsSite || '—' },
    { field: 'deptCode', label: 'CWMS Department', from: String(prevHr.deptCode || '') || '—', to: nextDeptCode || '—' },
    { field: 'categoryCode', label: 'CWMS Category', from: String(prevHr.categoryCode || '') || '—', to: nextCategoryCode || '—' }
  ];
  const changes = diffCandidates.filter((c) => c.from !== c.to);

  const transferEntry = {
    transferId: `TRF-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    workerId: worker.id,
    previousEmployeeId: prevEmployeeId,
    newEmployeeId,
    previousContractorCode: prevContractorCode,
    previousContractorName: prevContractorName,
    previousContractorLicense: String(prevHr.contractorLicense || ''),
    previousLocationCode: prevLocationCode,
    previousLocationName: String(prevHr.locationName || ''),
    previousWorkingLocation: String(prevHr.workingLocation || ''),
    previousDivisionCode: String(prevHr.divisionCode || ''),
    previousCwmsSite: String(prevHr.cwmsSite || ''),
    newContractorCode: nextContractorCode,
    newContractorName: nextContractorName,
    newContractorLicense: nextContractorLicense,
    newLocationCode: requestedLocationCode,
    newLocationName: nextLocationName,
    newWorkingLocation: nextWorkingLocation,
    newDivisionCode: nextDivisionCode,
    newCwmsSite: nextCwmsSite,
    previousDeptCode: String(prevHr.deptCode || ''),
    newDeptCode: nextDeptCode,
    previousCategoryCode: String(prevHr.categoryCode || ''),
    newCategoryCode: nextCategoryCode,
    carriedForwardStage,
    carriedForwardStatus,
    retainedRecords,
    changes,
    reason: String(reason || '').trim(),
    remarks: String(remarks || '').trim(),
    transferredBy: String(actor.name || actor.email || 'HR Officer').trim(),
    transferredByEmail: String(actor.email || '').trim(),
    transferredByRole: String(actor.role || 'HR').trim(),
    transferredAt: nowIso
  };

  const transferHistory = [transferEntry, ...existingHistory];

  const updatedWorker = {
    ...worker,
    assignedWorkerId: newEmployeeId,
    stage: carriedForwardStage,
    status: carriedForwardStatus,
    completedAt: worker.completedAt || null,
    updatedAt: nowIso,
    transferHistory,
    lastTransfer: transferEntry,
    hr: {
      ...prevHr,
      contractorName: nextContractorName,
      contractorCode: nextContractorCode,
      contractorLicense: nextContractorLicense,
      locationCode: requestedLocationCode,
      locationName: nextLocationName,
      workingLocation: nextWorkingLocation,
      divisionCode: nextDivisionCode,
      cwmsSite: nextCwmsSite,
      deptCode: nextDeptCode,
      categoryCode: nextCategoryCode
    },
    cwms: worker.cwms ? {
      ...worker.cwms,
      divisionCode: nextDivisionCode,
      cwmsSite: nextCwmsSite,
      deptCode: nextDeptCode,
      categoryCode: nextCategoryCode
    } : worker.cwms,
    it: worker.it ? {
      ...worker.it,
      assignedWorkerId: newEmployeeId
    } : worker.it,
    medical: worker.medical || null,
    safety: worker.safety || null,
    camp: worker.camp || null,
    stageTimestamps: worker.stageTimestamps ? { ...worker.stageTimestamps } : {}
  };

  return { updatedWorker, transferEntry };
};

// POST Transfer Worker to Another Contractor (Retains Stage, Medical, Safety, IT & Camp records)
app.post('/api/workers/:id/transfer', authenticateToken, requireRole(['ADMIN', 'HR']), async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const {
      targetContractorId = '',
      contractorCode = '',
      contractorName = '',
      contractorLicense = '',
      locationCode = '',
      locationName = '',
      workingLocation = '',
      divisionCode = '',
      cwmsSite = '',
      deptCode = '',
      categoryCode = '',
      reason = '',
      remarks = ''
    } = req.body || {};

    const txResult = await withWorkerRegistrationLock(async () => {
      const [allWorkers, contractors, locations] = await Promise.all([
        dbGetAllWorkers(),
        dbGetAllContractors(),
        dbGetAllLocations()
      ]);
      const worker = allWorkers.find(w => w.id === id);
      if (!worker) {
        return { status: 404, body: { success: false, error: 'Worker record not found.' } };
      }

      const normTargetCode = String(contractorCode || '').trim().toUpperCase();
      const normTargetName = String(contractorName || '').trim().toUpperCase();
      const matchedContractor = (contractors || []).find((c) =>
        (targetContractorId && c.id === targetContractorId) ||
        (normTargetCode && String(c.contractorCode || '').trim().toUpperCase() === normTargetCode) ||
        (normTargetName && String(c.companyName || '').trim().toUpperCase() === normTargetName)
      ) || {};

      const transferOutcome = buildWorkerTransferState({
        worker,
        targetContractor: matchedContractor,
        locations,
        overrides: {
          contractorCode: contractorCode || matchedContractor.contractorCode,
          contractorName: contractorName || matchedContractor.companyName,
          contractorLicense,
          locationCode,
          locationName,
          workingLocation,
          divisionCode,
          cwmsSite,
          deptCode,
          categoryCode
        },
        allWorkers,
        actor: req.user,
        reason,
        remarks
      });

      if (transferOutcome.error) {
        return {
          status: transferOutcome.status || 400,
          body: { success: false, error: transferOutcome.error }
        };
      }

      const { updatedWorker, transferEntry } = transferOutcome;
      const saved = await dbTransferWorker(updatedWorker, transferEntry);

      await dbLogAudit({
        role: req.user.role,
        action: 'WORKER_CONTRACTOR_TRANSFER',
        workerId: worker.id,
        workerName: worker.hr?.fullName || '',
        details: `Contractor transfer ${transferEntry.previousContractorName || transferEntry.previousContractorCode} (${transferEntry.previousEmployeeId || '—'}) -> ${transferEntry.newContractorName || transferEntry.newContractorCode} (${transferEntry.newEmployeeId}) | Stage carried forward: ${transferEntry.carriedForwardStage} (${transferEntry.carriedForwardStatus})${transferEntry.reason ? ` | Reason: ${transferEntry.reason}` : ''}`,
        userId: req.user.id,
        userEmail: req.user.email,
        ipAddress: req.ip || req.headers['x-forwarded-for'] || '127.0.0.1'
      });

      return {
        status: 200,
        saved,
        body: {
          success: true,
          data: stripWorkerPhotoForList(saved),
          transfer: transferEntry
        }
      };
    });

    if (txResult?.saved) {
      driveSyncManager.enqueueWorkerPhotoSync(txResult.saved);
    }

    res.status(txResult.status).json(txResult.body);
  } catch (err) {
    console.error('[API POST /api/workers/:id/transfer] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to complete worker contractor transfer.' });
  }
});

// PATCH Step 2: Medical (Restricted to ADMIN and MEDICAL)
app.patch('/api/workers/:id/medical', authenticateToken, requireRole(['ADMIN', 'MEDICAL']), async (req, res) => {
  try {
    const { id } = req.params;
    const { medical, worker } = req.body || {};
    if (!medical || typeof medical !== 'object') {
      return res.status(400).json({ success: false, error: 'Invalid medical payload.' });
    }

    const vitalsErr = validateClinicalVitals(medical);
    if (vitalsErr) {
      return res.status(400).json({ success: false, error: vitalsErr });
    }

    const existingWorker = await dbGetWorkerById(id);
    if (!existingWorker) {
      return res.status(404).json({ success: false, error: 'Worker record not found.' });
    }
    const now = new Date().toISOString();
    const transition = computeStageTransition('MEDICAL', existingWorker, medical, req.user.role, now);
    if (transition.error) {
      return res.status(transition.status).json({ success: false, error: transition.error });
    }

    const serverMedical = { ...(existingWorker.medical || {}), ...medical };
    const serverWorker = {
      ...existingWorker,
      stage: transition.stage,
      status: transition.status,
      completedAt: transition.completedAt,
      updatedAt: now,
      stageTimestamps: {
        ...(existingWorker.stageTimestamps || {}),
        ...(worker?.stageTimestamps || {}),
        medicalAt: serverMedical.examinedAt || now
      },
      medical: serverMedical
    };

    const updated = await dbUpdateMedical(id, serverMedical, serverWorker);
    const fitVal = serverMedical.fitnessStatus || '';
    const medAuditAction = fitVal === 'UNFIT'
      ? 'MEDICAL_UNFIT_FLAGGED'
      : fitVal === 'HOLD'
        ? 'MEDICAL_ON_HOLD'
        : fitVal === 'FIT_WITH_PRECAUTIONS'
          ? 'MEDICAL_FIT_WITH_PRECAUTIONS'
          : fitVal === 'FIT_WITH_FOLLOW_UP'
            ? 'MEDICAL_FIT_WITH_FOLLOW_UP'
            : 'MEDICAL_FIT_APPROVED';
    await recordServerAudit(req, {
      role: req.user.role,
      action: medAuditAction,
      workerId: id,
      workerName: updated.hr?.fullName || existingWorker.hr?.fullName || id,
      details: `Medical screening: ${fitVal || 'RECORDED'}${serverMedical.remarks ? ` | Remarks: ${serverMedical.remarks}` : ''}`
    });
    syncAccountsWithStore();
    const isFit = serverMedical.fitnessStatus === 'FIT' || serverMedical.fitnessStatus === 'FIT_WITH_PRECAUTIONS' || serverMedical.fitnessStatus === 'FIT_WITH_FOLLOW_UP';
    const isHold = serverMedical.fitnessStatus === 'HOLD';
    const followUpNote = serverMedical.fitnessStatus === 'FIT_WITH_FOLLOW_UP' && serverMedical.followUpDate
      ? ` | Follow-Up: ${serverMedical.followUpDays} day(s) (Due ${serverMedical.followUpDate})`
      : '';
    const emailNotification = await dispatchStageNotification({
      transitionKey: isFit ? 'STEP_2_TO_SAFETY' : (isHold ? 'STEP_2_HOLD_ALERT' : 'STEP_2_UNFIT_ALERT'),
      nextRoles: isFit ? ['SAFETY'] : ['ADMIN', 'HR'],
      worker: updated,
      accounts: SYSTEM_ACCOUNTS,
      actor: req.user,
      extraDetails: `Fitness: ${serverMedical.fitnessStatus || 'N/A'}${followUpNote} | Examiner: ${serverMedical.examinerName || req.user?.name || 'Medical Officer'} | Remarks: ${serverMedical.remarks || '—'}`
    });
    res.json({ success: true, data: updated, emailNotification });
  } catch (err) {
    console.error('[API PATCH /api/workers/:id/medical] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to record medical clearance.' });
  }
});

/**
 * Shared helper that enriches missing CWMS HR codes (contractor-mapped Department, Skilled default Category,
 * Site, Division, Designation), pushes the worker record to the external CWMS Employee Master API,
 * persists result metadata onto worker.it, and appends a durable audit/API call log entry in CwmsPushLogs.
 */
export const executeAndPersistCwmsPush = async ({
  worker,
  actor = {},
  batchId = 'SINGLE',
  ipAddress = '127.0.0.1',
  forceTargetStage = null,
  forceContractorDeptAndSkilled = false,
  contractorsCache = null,
  mastersCache = null
} = {}) => {
  const [contractorsList, mastersData] = await Promise.all([
    contractorsCache ? Promise.resolve(contractorsCache) : dbGetAllContractors().catch(() => []),
    mastersCache ? Promise.resolve(mastersCache) : dbGetDropdownMasters().catch(() => ({}))
  ]);
  const resolutionSeed = forceContractorDeptAndSkilled
    ? {
        ...worker,
        hr: { ...(worker.hr || {}), deptCode: '', categoryCode: '' },
        cwms: worker.cwms ? { ...worker.cwms, deptCode: '', categoryCode: '' } : worker.cwms
      }
    : worker;
  const resolved = resolveWorkerCwmsFields(resolutionSeed, contractorsList, mastersData || {});
  const prevHr = worker.hr || {};
  const targetStage = forceTargetStage !== null ? Number(forceTargetStage) : worker.stage;
  const needsCwmsHrSync = (
    (targetStage && Number(worker.stage) !== targetStage) ||
    String(prevHr.cwmsSite || '').trim() !== resolved.cwmsSite ||
    String(prevHr.deptCode || '').trim() !== resolved.deptCode ||
    String(prevHr.categoryCode || '').trim() !== resolved.categoryCode ||
    String(prevHr.divisionCode || '').trim() !== resolved.divisionCode ||
    String(prevHr.designationCode || '').trim() !== resolved.designationCode ||
    String(prevHr.areaCode || '').trim() !== resolved.areaCode
  );
  const now = new Date().toISOString();
  let workingRecord = worker;
  if (needsCwmsHrSync) {
    const enrichedCwms = {
      ...(worker.cwms || {}),
      cwmsSite: resolved.cwmsSite,
      deptCode: resolved.deptCode,
      categoryCode: resolved.categoryCode,
      divisionCode: resolved.divisionCode,
      designationCode: resolved.designationCode,
      areaCode: resolved.areaCode,
      trade: prevHr.trade || worker.cwms?.trade || '',
      enteredBy: prevHr.cwmsEnteredBy || actor?.name || actor?.email || 'Auto CWMS Resolver',
      submittedAt: prevHr.cwmsEnteredAt || now
    };
    workingRecord = {
      ...worker,
      stage: targetStage || worker.stage,
      status: Number(targetStage) >= 7 ? 'COMPLETED' : (worker.status || 'IN_PROGRESS'),
      updatedAt: now,
      hr: {
        ...prevHr,
        cwmsSite: resolved.cwmsSite,
        deptCode: resolved.deptCode,
        categoryCode: resolved.categoryCode,
        divisionCode: resolved.divisionCode,
        designationCode: resolved.designationCode,
        areaCode: resolved.areaCode,
        cwmsEnteredBy: enrichedCwms.enteredBy,
        cwmsEnteredAt: enrichedCwms.submittedAt
      },
      cwms: enrichedCwms
    };
    await dbUpdateCwmsData(worker.id, enrichedCwms, workingRecord);
  }

  const pushResult = await pushWorkerToCwms(workingRecord);
  const pushNow = new Date().toISOString();
  const apiStatus = pushResult.apiStatus || pushResult.status || (pushResult.success ? 200 : 400);
  const rawCwmsObj = pushResult.rawResponse || pushResult.result || {
    status: apiStatus,
    ...(pushResult.success ? { message: pushResult.message } : { error: pushResult.error })
  };
  const statusLabel = pushResult.success ? 'SYNCED' : 'FAILED';
  const resultMsg = pushResult.success ? pushResult.message : pushResult.error;

  const updatedIt = {
    ...(workingRecord.it || {}),
    assignedWorkerId: workingRecord.assignedWorkerId,
    cwmsRegistered: pushResult.success ? true : Boolean(workingRecord.it?.cwmsRegistered),
    cwmsSyncStatus: statusLabel,
    cwmsSyncedAt: pushResult.success ? pushNow : (workingRecord.it?.cwmsSyncedAt || null),
    cwmsLastMessage: resultMsg,
    cwmsLastResponse: rawCwmsObj,
    cwmsLastResponseJson: JSON.stringify(rawCwmsObj),
    itDate: workingRecord.it?.itDate || pushNow.slice(0, 10),
    enrolledAt: workingRecord.it?.enrolledAt || pushNow
  };

  const updatedWorker = {
    ...workingRecord,
    updatedAt: pushNow,
    it: updatedIt
  };

  await dbUpdateIT(workingRecord.id, updatedIt, updatedWorker);

  const logEntry = await dbLogCwmsPushResult({
    timestamp: pushNow,
    batchId,
    workerId: workingRecord.id,
    assignedWorkerId: workingRecord.assignedWorkerId || '',
    workerName: workingRecord.hr?.fullName || '',
    contractorName: workingRecord.hr?.contractorName || '',
    contractorCode: workingRecord.hr?.contractorCode || '',
    siteCode: workingRecord.hr?.cwmsSite || '',
    deptCode: workingRecord.hr?.deptCode || '',
    divisionCode: workingRecord.hr?.divisionCode || '',
    designationCode: workingRecord.hr?.designationCode || '',
    categoryCode: workingRecord.hr?.categoryCode || '',
    status: statusLabel,
    apiStatus,
    message: resultMsg,
    rawResponse: rawCwmsObj,
    pushedBy: actor?.name || actor?.email || 'Safety Auto-Sync / IT',
    pushedByEmail: actor?.email || '',
    pushedByRole: actor?.role || 'IT'
  });

  await dbLogAudit({
    role: actor?.role || 'SYSTEM',
    action: pushResult.success ? 'IT_CWMS_EMPLOYEE_PUSHED' : 'IT_CWMS_PUSH_FAILED',
    workerId: workingRecord.id,
    workerName: workingRecord.hr?.fullName || workingRecord.assignedWorkerId,
    details: pushResult.success
      ? `Pushed Employee Master (${workingRecord.assignedWorkerId}) to CWMS Site ${workingRecord.hr?.cwmsSite} [${batchId}]: ${pushResult.message}`
      : `CWMS push failed for ${workingRecord.assignedWorkerId} [${batchId}]: ${pushResult.error}`,
    userId: actor?.id || '',
    userEmail: actor?.email || '',
    ipAddress
  });

  return {
    pushResult,
    apiStatus,
    statusLabel,
    resultMsg,
    rawCwmsObj,
    logEntry,
    updatedWorker
  };
};

// PATCH Step 3: Safety (Restricted to ADMIN and SAFETY) — saves Safety immediately and runs CWMS push + IT email in background
app.patch('/api/workers/:id/safety', authenticateToken, requireRole(['ADMIN', 'SAFETY']), async (req, res) => {
  try {
    const { id } = req.params;
    const { safety, worker } = req.body || {};
    if (!safety || typeof safety !== 'object') {
      return res.status(400).json({ success: false, error: 'Invalid safety payload.' });
    }
    const existingWorker = await dbGetWorkerById(id);
    if (!existingWorker) {
      return res.status(404).json({ success: false, error: 'Worker record not found.' });
    }
    const now = new Date().toISOString();
    const transition = computeStageTransition('SAFETY', existingWorker, safety, req.user.role, now);
    if (transition.error) {
      return res.status(transition.status).json({ success: false, error: transition.error });
    }
    const serverSafety = { ...(existingWorker.safety || {}), ...safety };
    const serverWorker = {
      ...existingWorker,
      stage: transition.stage,
      status: transition.status,
      completedAt: transition.completedAt,
      updatedAt: now,
      stageTimestamps: {
        ...(existingWorker.stageTimestamps || {}),
        ...(worker?.stageTimestamps || {}),
        safetyAt: serverSafety.inductedAt || now
      },
      safety: serverSafety
    };
    const updated = await dbUpdateSafety(id, serverSafety, serverWorker);

    syncAccountsWithStore();
    const coverage = getStageRecipientCoverage(SYSTEM_ACCOUNTS);
    const itRecipients = normalizeEmailList(coverage?.IT?.recipients || []);
    const immediateWorker = (updated?.it?.cwmsSyncStatus === 'SYNCED')
      ? updated
      : {
          ...updated,
          it: {
            ...(updated.it || {}),
            assignedWorkerId: updated.assignedWorkerId,
            cwmsRegistered: Boolean(updated.it?.cwmsRegistered),
            cwmsSyncStatus: 'QUEUED',
            cwmsLastMessage: 'CWMS API push queued in background after Safety submission.'
          }
        };

    const actorSnapshot = { ...req.user };
    const ipSnapshot = getClientIp(req);

    // Return immediately so Safety operator does not wait on external CWMS API or SMTP latency
    res.json({
      success: true,
      data: immediateWorker,
      cwmsPushResult: {
        success: true,
        queued: true,
        status: 'QUEUED',
        message: 'Safety saved. CWMS API push triggered in background.'
      },
      cwmsLogEntry: null,
      emailNotification: {
        status: itRecipients.length > 0 ? 'DISPATCHING_ASYNC' : 'NO_ACTIVE_RECIPIENTS',
        nextRoles: ['IT'],
        recipients: itRecipients,
        message: itRecipients.length > 0 ? 'IT notification & CWMS push running in background.' : ''
      }
    });

    setImmediate(() => {
      void (async () => {
        let cwmsOutcome = null;
        try {
          await recordServerAudit({ user: actorSnapshot, ip: ipSnapshot, headers: {} }, {
            role: actorSnapshot.role,
            action: 'SAFETY_INDUCTION_COMPLETED',
            workerId: id,
            workerName: updated.hr?.fullName || existingWorker.hr?.fullName || id,
            details: `EHS Safety induction saved (${(serverSafety.topicsCovered || []).length} topics, ${(serverSafety.ppeIssued || []).length} PPE items) by ${serverSafety.safetyOfficerName || actorSnapshot.name}. Background CWMS API push triggered & routed to IT.`,
            ipAddress: ipSnapshot
          });
        } catch (auditErr) {
          console.warn(`[API PATCH /api/workers/${id}/safety] Background audit error:`, auditErr.message);
        }

        try {
          cwmsOutcome = await executeAndPersistCwmsPush({
            worker: updated,
            actor: actorSnapshot,
            batchId: 'SAFETY_AUTO',
            ipAddress: ipSnapshot
          });
        } catch (cwmsErr) {
          console.error(`[API PATCH /api/workers/${id}/safety] Background CWMS push exception:`, cwmsErr.message);
          cwmsOutcome = {
            pushResult: { success: false, status: 500, error: cwmsErr.message || 'CWMS auto-push exception.' },
            apiStatus: 500,
            statusLabel: 'FAILED',
            resultMsg: cwmsErr.message || 'CWMS auto-push exception.',
            logEntry: null,
            updatedWorker: updated
          };
        }

        try {
          syncAccountsWithStore();
          await notifyNextStageUsers({
            transitionKey: 'STEP_3_TO_IT',
            nextRoles: ['IT'],
            worker: cwmsOutcome?.updatedWorker || updated,
            accounts: SYSTEM_ACCOUNTS,
            actor: actorSnapshot,
            extraDetails: `Topics: ${(serverSafety.topicsCovered || []).length} | PPE Items: ${(serverSafety.ppeIssued || []).length} | Officer: ${serverSafety.safetyOfficerName || 'EHS Lead'} | CWMS Auto-Push: ${cwmsOutcome?.statusLabel || 'FAILED'} (${cwmsOutcome?.resultMsg || ''})`
          });
        } catch (emailErr) {
          console.warn(`[API PATCH /api/workers/${id}/safety] Background IT email error:`, emailErr.message);
        }
      })();
    });
  } catch (err) {
    console.error('[API PATCH /api/workers/:id/safety] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to record EHS safety briefing.' });
  }
});

// PATCH Legacy CWMS Data Entry endpoint (retained for backward compatibility)
app.patch('/api/workers/:id/cwms', authenticateToken, requireRole(['ADMIN', 'IT', 'CWMS']), async (req, res) => {
  try {
    const { id } = req.params;
    const { cwms, worker } = req.body || {};
    if (!cwms || typeof cwms !== 'object') {
      return res.status(400).json({ success: false, error: 'Invalid CWMS data payload.' });
    }
    const existingWorker = await dbGetWorkerById(id);
    if (!existingWorker) {
      return res.status(404).json({ success: false, error: 'Worker record not found.' });
    }
    const now = new Date().toISOString();
    const transition = computeStageTransition('CWMS', existingWorker, cwms, req.user.role, now);
    if (transition.error) {
      return res.status(transition.status).json({ success: false, error: transition.error });
    }
    const serverCwms = { ...(existingWorker.cwms || {}), ...cwms };
    const serverWorker = {
      ...existingWorker,
      stage: transition.stage,
      status: transition.status,
      completedAt: transition.completedAt,
      updatedAt: now,
      hr: {
        ...(existingWorker.hr || {}),
        cwmsSite: serverCwms.cwmsSite ?? existingWorker.hr?.cwmsSite ?? '',
        deptCode: serverCwms.deptCode ?? existingWorker.hr?.deptCode ?? '',
        designationCode: serverCwms.designationCode ?? existingWorker.hr?.designationCode ?? '',
        areaCode: serverCwms.areaCode ?? existingWorker.hr?.areaCode ?? '601',
        categoryCode: serverCwms.categoryCode ?? existingWorker.hr?.categoryCode ?? '',
        divisionCode: serverCwms.divisionCode ?? existingWorker.hr?.divisionCode ?? '',
        trade: serverCwms.trade || existingWorker.hr?.trade || '',
        cwmsEnteredBy: serverCwms.enteredBy ?? existingWorker.hr?.cwmsEnteredBy ?? '',
        cwmsEnteredAt: serverCwms.submittedAt || existingWorker.hr?.cwmsEnteredAt || now
      },
      stageTimestamps: {
        ...(existingWorker.stageTimestamps || {}),
        ...(worker?.stageTimestamps || {}),
        cwmsAt: serverCwms.submittedAt || now
      },
      cwms: serverCwms
    };
    const updated = await dbUpdateCwmsData(id, serverCwms, serverWorker);
    await recordServerAudit(req, {
      role: req.user.role,
      action: 'CWMS_DATA_COMPLETED',
      workerId: id,
      workerName: updated.hr?.fullName || existingWorker.hr?.fullName || id,
      details: `CWMS Data mapped: Site ${serverCwms.cwmsSite}, Dept ${serverCwms.deptCode}, Div ${serverCwms.divisionCode}, Desig ${serverCwms.designationCode}.`
    });
    syncAccountsWithStore();
    const emailNotification = await dispatchStageNotification({
      transitionKey: 'STEP_4_CWMS_TO_IT',
      nextRoles: ['IT'],
      worker: updated,
      accounts: SYSTEM_ACCOUNTS,
      actor: req.user,
      extraDetails: `CWMS Site: ${serverCwms.cwmsSite || 'N/A'} | Dept: ${serverCwms.deptCode || 'N/A'} | Desig: ${serverCwms.designationCode || 'N/A'} | Entered By: ${serverCwms.enteredBy || req.user?.name || 'CWMS Team'}`
    });
    res.json({ success: true, data: updated, emailNotification });
  } catch (err) {
    console.error('[API PATCH /api/workers/:id/cwms] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to save CWMS data entry.' });
  }
});

// GET Persistent CWMS API Push Logs (IT & Admin visibility)
app.get('/api/cwms/logs', authenticateToken, requireRole(['IT', 'ADMIN']), async (req, res) => {
  try {
    const { workerId, siteCode, status, batchId, search, limit } = req.query || {};
    const logs = await dbGetCwmsPushLogs({ workerId, siteCode, status, batchId, search, limit });
    res.json({ success: true, count: logs.length, data: logs });
  } catch (err) {
    console.error('[API GET /api/cwms/logs] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to retrieve CWMS API push logs.' });
  }
});

// POST Push / Re-Push Worker Employee Master to CWMS (Strictly Restricted to IT Login)
app.post('/api/workers/:id/push-cwms', authenticateToken, requireRole(['IT']), cwmsPushLimiter, async (req, res) => {
  try {
    const { id } = req.params;
    const batchId = String(req.body?.batchId || 'SINGLE').trim().slice(0, 80) || 'SINGLE';
    const worker = await dbGetWorkerById(id);
    if (!worker) {
      return res.status(404).json({ success: false, error: 'Worker record not found.' });
    }

    const {
      pushResult,
      apiStatus,
      rawCwmsObj,
      logEntry,
      updatedWorker
    } = await executeAndPersistCwmsPush({
      worker,
      actor: req.user,
      batchId,
      ipAddress: req.ip || req.headers['x-forwarded-for'] || '127.0.0.1'
    });

    if (!pushResult.success) {
      return res.status(pushResult.status >= 400 && pushResult.status < 600 ? pushResult.status : 400).json({
        success: false,
        apiStatus,
        error: pushResult.error,
        cwmsResult: rawCwmsObj,
        logEntry,
        data: updatedWorker
      });
    }

    return res.json({
      success: true,
      apiStatus,
      message: pushResult.message,
      cwmsResult: rawCwmsObj,
      logEntry,
      data: updatedWorker
    });
  } catch (err) {
    console.error('[API POST /api/workers/:id/push-cwms] Error:', err.message);
    res.status(500).json({ success: false, error: err.message || 'Failed to push worker master to CWMS.' });
  }
});

// One-time / idempotent Admin runner to populate Contractor-mapped Department + Skilled Category,
// push all legacy Stage-4 CWMS-block workers live to CWMS Employee Master API, save logs in IT, and advance to Stage 5 (IT).
const cwmsBlockMigrationState = {
  running: false,
  startedAt: null,
  finishedAt: null,
  batchId: '',
  total: 0,
  processed: 0,
  synced: 0,
  failed: 0,
  skipped: 0,
  currentWorkerId: '',
  lastError: '',
  sampleFailures: []
};

export const startCwmsBlockMigrationJob = async ({
  actor = { name: 'System Stage-4 Migration', email: '', role: 'SYSTEM' },
  ipAddress = '127.0.0.1',
  limit = 0
} = {}) => {
  if (cwmsBlockMigrationState.running) {
    return { started: false, alreadyRunning: true, state: cwmsBlockMigrationState };
  }
  const allWorkers = await dbGetAllWorkers();
  let targets = allWorkers.filter(w => Number(w.stage) === 4);
  if (limit > 0) {
    targets = targets.slice(0, limit);
  }
  if (targets.length === 0) {
    cwmsBlockMigrationState.running = false;
    cwmsBlockMigrationState.total = 0;
    cwmsBlockMigrationState.processed = 0;
    cwmsBlockMigrationState.synced = 0;
    cwmsBlockMigrationState.failed = 0;
    console.log('[Migration] No Stage-4 CWMS-block workers found; nothing to migrate.');
    return { started: false, empty: true, state: cwmsBlockMigrationState };
  }

  const batchId = `CWMS_BLOCK_MIG_${Date.now()}`;
  Object.assign(cwmsBlockMigrationState, {
    running: true,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    batchId,
    total: targets.length,
    processed: 0,
    synced: 0,
    failed: 0,
    skipped: 0,
    currentWorkerId: '',
    lastError: '',
    sampleFailures: []
  });

  console.log(`[Migration] Starting ${batchId} for ${targets.length} Stage-4 CWMS-block workers (Contractor Dept + Skilled Category -> Live CWMS Push -> IT Stage 5)...`);

  void (async () => {
    try {
      const [contractorsCache, mastersCache] = await Promise.all([
        dbGetAllContractors().catch(() => []),
        dbGetDropdownMasters().catch(() => ({}))
      ]);
      const queue = [...targets];
      const concurrency = 2;

      const runWorker = async () => {
        while (queue.length > 0) {
          const target = queue.shift();
          if (!target) break;
          cwmsBlockMigrationState.currentWorkerId = target.assignedWorkerId || target.id;
          try {
            const outcome = await executeAndPersistCwmsPush({
              worker: target,
              actor,
              batchId,
              ipAddress,
              forceTargetStage: 5,
              forceContractorDeptAndSkilled: true,
              contractorsCache,
              mastersCache
            });
            if (outcome.pushResult?.success) {
              cwmsBlockMigrationState.synced += 1;
            } else {
              cwmsBlockMigrationState.failed += 1;
              if (cwmsBlockMigrationState.sampleFailures.length < 50) {
                cwmsBlockMigrationState.sampleFailures.push({
                  workerId: target.id,
                  assignedWorkerId: target.assignedWorkerId || '',
                  error: outcome.resultMsg || 'CWMS push failed'
                });
              }
            }
          } catch (wErr) {
            cwmsBlockMigrationState.failed += 1;
            cwmsBlockMigrationState.lastError = wErr.message || String(wErr);
            if (cwmsBlockMigrationState.sampleFailures.length < 50) {
              cwmsBlockMigrationState.sampleFailures.push({
                workerId: target.id,
                assignedWorkerId: target.assignedWorkerId || '',
                error: wErr.message || String(wErr)
              });
            }
          } finally {
            cwmsBlockMigrationState.processed += 1;
            if (
              cwmsBlockMigrationState.processed % 100 === 0 ||
              cwmsBlockMigrationState.processed === cwmsBlockMigrationState.total
            ) {
              console.log(
                `[Migration] Progress ${batchId}: ${cwmsBlockMigrationState.processed}/${cwmsBlockMigrationState.total} (synced=${cwmsBlockMigrationState.synced}, failed=${cwmsBlockMigrationState.failed})`
              );
            }
            await new Promise(r => setTimeout(r, 25));
          }
        }
      };

      await Promise.all(Array.from({ length: concurrency }, () => runWorker()));
      const postWorkers = await dbGetAllWorkers().catch(() => []);
      const remainingStage4 = postWorkers.filter(w => Number(w.stage) === 4).length;
      console.log(
        `[Migration] COMPLETE ${batchId}: total=${cwmsBlockMigrationState.total}, synced=${cwmsBlockMigrationState.synced}, failed=${cwmsBlockMigrationState.failed}, remainingStage4=${remainingStage4}`
      );
    } catch (outerErr) {
      cwmsBlockMigrationState.lastError = outerErr.message || String(outerErr);
      console.error('[Migration] Fatal batch error:', outerErr);
    } finally {
      cwmsBlockMigrationState.currentWorkerId = '';
      cwmsBlockMigrationState.finishedAt = new Date().toISOString();
      cwmsBlockMigrationState.running = false;
    }
  })();

  return { started: true, state: cwmsBlockMigrationState };
};

app.get('/api/admin/migrate-cwms-block/status', authenticateToken, requireRole(['ADMIN']), (req, res) => {
  res.json({ success: true, data: cwmsBlockMigrationState });
});

app.post('/api/admin/migrate-cwms-block', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  try {
    if (cwmsBlockMigrationState.running) {
      return res.json({ success: true, alreadyRunning: true, data: cwmsBlockMigrationState });
    }
    const dryRun = Boolean(req.body?.dryRun);
    const limit = Number(req.body?.limit || 0) || 0;
    if (dryRun) {
      const allWorkers = await dbGetAllWorkers();
      const stage4Count = allWorkers.filter(w => Number(w.stage) === 4).length;
      return res.json({
        success: true,
        dryRun: true,
        stage4Count,
        targetCount: limit > 0 ? Math.min(limit, stage4Count) : stage4Count
      });
    }

    const result = await startCwmsBlockMigrationJob({
      actor: req.user,
      ipAddress: req.ip || req.headers['x-forwarded-for'] || '127.0.0.1',
      limit
    });
    if (result.empty) {
      return res.json({
        success: true,
        message: 'No Stage-4 CWMS-block workers remaining.',
        data: result.state
      });
    }
    return res.status(202).json({
      success: true,
      started: true,
      message: `Started background migration & live CWMS push for ${result.state.total} Stage-4 workers.`,
      data: result.state
    });
  } catch (err) {
    console.error('[API POST /api/admin/migrate-cwms-block] Error:', err.message);
    res.status(500).json({ success: false, error: err.message || 'Failed to start CWMS block migration.' });
  }
});

// PATCH Step 4: IT Biometrics (Restricted to ADMIN and IT)
app.patch('/api/workers/:id/it', authenticateToken, requireRole(['ADMIN', 'IT']), async (req, res) => {
  try {
    const { id } = req.params;
    const { it, worker } = req.body || {};
    if (!it || typeof it !== 'object') {
      return res.status(400).json({ success: false, error: 'Invalid IT biometrics payload.' });
    }
    const existingWorker = await dbGetWorkerById(id);
    if (!existingWorker) {
      return res.status(404).json({ success: false, error: 'Worker record not found.' });
    }
    const now = new Date().toISOString();
    const transition = computeStageTransition('IT', existingWorker, it, req.user.role, now);
    if (transition.error) {
      return res.status(transition.status).json({ success: false, error: transition.error });
    }
    const serverIt = { ...(existingWorker.it || {}), ...it };
    const serverWorker = {
      ...existingWorker,
      stage: transition.stage,
      status: transition.status,
      completedAt: transition.completedAt,
      updatedAt: now,
      stageTimestamps: {
        ...(existingWorker.stageTimestamps || {}),
        ...(worker?.stageTimestamps || {}),
        itAt: serverIt.enrolledAt || now
      },
      it: serverIt
    };
    const updated = await dbUpdateIT(id, serverIt, serverWorker);
    driveSyncManager.enqueueWorkerPhotoSync(updated);
    await recordServerAudit(req, {
      role: req.user.role,
      action: 'IT_BIOMETRICS_REGISTERED',
      workerId: id,
      workerName: updated.hr?.fullName || existingWorker.hr?.fullName || id,
      details: `Face biometric ${serverIt.faceBiometricRegistered ? 'enrolled' : 'updated'}; CWMS registered: ${Boolean(serverIt.cwmsRegistered)}.`
    });
    syncAccountsWithStore();
    const emailNotification = await dispatchStageNotification({
      transitionKey: 'STEP_4_TO_CAMP',
      nextRoles: ['CAMP'],
      worker: updated,
      accounts: SYSTEM_ACCOUNTS,
      actor: req.user,
      extraDetails: `Face Biometric: ${serverIt.faceBiometricRegistered ? 'Enrolled' : 'Pending'} | CWMS: ${serverIt.cwmsRegistered ? 'Synced' : 'Pending'}`
    });
    res.json({ success: true, data: updated, emailNotification });
  } catch (err) {
    console.error('[API PATCH /api/workers/:id/it] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to update IT biometric enrollment.' });
  }
});

// PATCH Step 5: Camp Housing (Restricted to ADMIN and CAMP)
app.patch('/api/workers/:id/camp', authenticateToken, requireRole(['ADMIN', 'CAMP']), async (req, res) => {
  try {
    const { id } = req.params;
    const { camp, worker } = req.body || {};
    if (!camp || typeof camp !== 'object') {
      return res.status(400).json({ success: false, error: 'Invalid camp accommodation payload.' });
    }
    const existingWorker = await dbGetWorkerById(id);
    if (!existingWorker) {
      return res.status(404).json({ success: false, error: 'Worker record not found.' });
    }
    const now = new Date().toISOString();
    const transition = computeStageTransition('CAMP', existingWorker, camp, req.user.role, now);
    if (transition.error) {
      return res.status(transition.status).json({ success: false, error: transition.error });
    }
    let hasPhoto = Boolean(
      String(worker?.hr?.photo || worker?.photo || existingWorker?.hr?.photo || '').trim() ||
      existingWorker?.hasPhoto ||
      existingWorker?.hr?.hasPhoto
    );
    if (!hasPhoto) {
      const photosMap = await dbGetWorkerPhotos([id]);
      hasPhoto = Boolean(String(photosMap?.[id] || '').trim());
    }
    if (!hasPhoto) {
      return res.status(400).json({
        success: false,
        error: 'Worker portrait photograph is required before completing induction and activating the Gate Pass.'
      });
    }
    const serverCamp = { ...(existingWorker.camp || {}), ...camp, gatePassActive: true };
    const serverWorker = {
      ...existingWorker,
      stage: transition.stage,
      status: transition.status,
      completedAt: transition.completedAt,
      updatedAt: now,
      stageTimestamps: {
        ...(existingWorker.stageTimestamps || {}),
        ...(worker?.stageTimestamps || {}),
        campAt: serverCamp.allocatedAt || now
      },
      camp: serverCamp
    };
    const updated = await dbUpdateCamp(id, serverCamp, serverWorker);
    await recordServerAudit(req, {
      role: req.user.role,
      action: 'CAMP_BED_ALLOCATED_COMPLETED',
      workerId: id,
      workerName: updated.hr?.fullName || existingWorker.hr?.fullName || id,
      details: `Camp housing allocated: ${serverCamp.campName}, ${serverCamp.blockNumber || ''}, Room ${serverCamp.roomNumber || ''}, Bed ${serverCamp.bedNumber || ''}. Gate Pass ACTIVE.`
    });
    syncAccountsWithStore();
    const emailNotification = await dispatchStageNotification({
      transitionKey: 'STEP_5_COMPLETED',
      nextRoles: ['ADMIN', 'HR'],
      worker: updated,
      accounts: SYSTEM_ACCOUNTS,
      actor: req.user,
      extraDetails: `Camp: ${serverCamp.campName || 'N/A'}, ${serverCamp.blockNumber || ''}, Room ${serverCamp.roomNumber || ''}, ${serverCamp.bedNumber || ''} — Gate Pass ACTIVE`
    });
    res.json({ success: true, data: updated, emailNotification });
  } catch (err) {
    console.error('[API PATCH /api/workers/:id/camp] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to update camp accommodation record.' });
  }
});

// PATCH Admin Stage Override (Restricted to ADMIN)
app.patch('/api/workers/:id/override', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  try {
    const { id } = req.params;
    const { stage, status } = req.body || {};
    if (stage === undefined || stage === null) {
      return res.status(400).json({ success: false, error: 'Target stage is required.' });
    }
    const updated = await dbOverrideWorkerStage(id, Number(stage), status);
    await recordServerAudit(req, {
      role: 'ADMIN_OVERRIDE',
      action: 'STAGE_OVERRIDE_APPLIED',
      workerId: id,
      workerName: updated?.hr?.fullName || id,
      details: `Admin force transitioned worker to Stage ${stage}${status ? ` (${status})` : ''}.`
    });
    res.json({ success: true, data: updated });
  } catch (err) {
    console.error('[API PATCH /api/workers/:id/override] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to apply admin stage override.' });
  }
});

// ============================================================================
// AUDIT LOGGING ENDPOINTS (IMMUTABLE AUDIT TRAIL)
// ============================================================================

// GET Audit Trail (Restricted to ADMIN and LEADERSHIP - returns full Fabric SQL ledger + pending local entries)
app.get('/api/audit-logs', authenticateToken, requireRole(['ADMIN', 'LEADERSHIP']), async (req, res) => {
  try {
    const { limit, offset, role, action, search, employeeId, fromDate, toDate } = req.query || {};
    const allLogs = await dbGetAuditLogs({ role, action, search, employeeId, fromDate, toDate });
    const parsedLimit = limit !== undefined && String(limit).toUpperCase() !== 'ALL' ? parseInt(String(limit), 10) : NaN;
    const parsedOffset = parseInt(String(offset || 0), 10) || 0;
    const logs = Number.isInteger(parsedLimit) && parsedLimit > 0
      ? allLogs.slice(Math.max(0, parsedOffset), Math.max(0, parsedOffset) + parsedLimit)
      : allLogs;
    const meta = getAuditLedgerMeta();
    res.json({
      success: true,
      count: logs.length,
      total: allLogs.length,
      pendingSyncCount: meta.pendingSyncCount,
      source: meta.fabricConnected ? 'FABRIC_SQL' : 'LOCAL_STORE',
      data: logs
    });
  } catch (err) {
    console.error('[API GET /api/audit-logs] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to retrieve compliance audit logs.' });
  }
});

// POST Audit Trail Event (Authenticated - strictly whitelisted schema + short-window dedup)
app.post('/api/audit-logs', authenticateToken, async (req, res) => {
  try {
    const raw = req.body && typeof req.body === 'object' ? req.body : {};
    const clip = (val, n) => String(val === null || val === undefined ? '' : val).slice(0, n);
    const entry = {
      role: req.user.role,
      action: clip(raw.action || 'USER_ACTION', 80),
      workerId: clip(raw.workerId || 'N/A', 50),
      workerName: clip(raw.workerName || '', 200),
      details: clip(raw.details || '', 2000),
      ipAddress: getClientIp(req),
      userId: req.user.id,
      userEmail: req.user.email
    };
    const dup = isDuplicateRecentAuditLog(recentServerAuditEvents, entry);
    if (dup) {
      return res.status(200).json({ success: true, deduplicated: true, data: dup });
    }
    const logged = await dbLogAudit(entry);
    recentServerAuditEvents.unshift(logged);
    if (recentServerAuditEvents.length > 250) recentServerAuditEvents.pop();
    res.status(201).json({ success: true, data: logged });
  } catch (err) {
    console.error('[API POST /api/audit-logs] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to record audit event.' });
  }
});

// ============================================================================
// CONTRACTOR MASTER REGISTER ENDPOINTS
// ============================================================================

// GET All Contractors (Authenticated)
app.get('/api/contractors', authenticateToken, async (req, res) => {
  try {
    const contractors = await dbGetAllContractors();
    res.json({ success: true, count: contractors.length, data: contractors });
  } catch (err) {
    console.error('[API GET /api/contractors] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to retrieve contractors master list.' });
  }
});

// POST Create Contractor (Restricted to ADMIN and HR)
app.post('/api/contractors', authenticateToken, requireRole(['ADMIN', 'HR']), async (req, res) => {
  try {
    const payload = req.body || {};
    if (!payload.companyName || !String(payload.companyName).trim()) {
      return res.status(400).json({ success: false, error: 'Company / Agency name is required.' });
    }
    const saved = await dbSaveContractor({
      ...payload,
      companyName: String(payload.companyName).trim(),
      id: payload.id || `CTR-${Date.now().toString().slice(-6)}`,
      createdAt: payload.createdAt || new Date().toISOString()
    });
    await recordServerAudit(req, {
      role: req.user.role,
      action: 'CONTRACTOR_CREATED',
      workerId: saved.id,
      workerName: saved.companyName,
      details: `Added Contractor ${saved.companyName} (${saved.contractorCode || '—'}, Location: ${saved.locationCode || '15'}).`
    });
    res.status(201).json({ success: true, data: saved });
  } catch (err) {
    console.error('[API POST /api/contractors] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to create contractor record.' });
  }
});

// PUT Update Contractor (Restricted to ADMIN and HR)
app.put('/api/contractors/:id', authenticateToken, requireRole(['ADMIN', 'HR']), async (req, res) => {
  try {
    const { id } = req.params;
    const payload = req.body || {};
    if (!payload.companyName || !String(payload.companyName).trim()) {
      return res.status(400).json({ success: false, error: 'Company / Agency name is required.' });
    }
    const saved = await dbSaveContractor({
      ...payload,
      id,
      companyName: String(payload.companyName).trim()
    });
    await recordServerAudit(req, {
      role: req.user.role,
      action: 'CONTRACTOR_UPDATED',
      workerId: saved.id,
      workerName: saved.companyName,
      details: `Updated Contractor ${saved.companyName} (${saved.contractorCode || '—'}, Status: ${saved.status}).`
    });
    res.json({ success: true, data: saved });
  } catch (err) {
    console.error('[API PUT /api/contractors/:id] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to update contractor record.' });
  }
});

// DELETE Contractor (Restricted to ADMIN)
app.delete('/api/contractors/:id', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  try {
    const { id } = req.params;
    const result = await dbDeleteContractor(id);
    await recordServerAudit(req, {
      role: req.user.role,
      action: 'CONTRACTOR_DELETED',
      workerId: id,
      workerName: id,
      details: `Removed Contractor ID ${id}.`
    });
    res.json({ success: true, data: result });
  } catch (err) {
    console.error('[API DELETE /api/contractors/:id] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to delete contractor record.' });
  }
});

// ============================================================================
// PLANT / SITE LOCATION MASTER ENDPOINTS
// ============================================================================

app.get('/api/locations', authenticateToken, async (req, res) => {
  try {
    const locations = await dbGetAllLocations();
    res.json({ success: true, count: locations.length, data: locations });
  } catch (err) {
    console.error('[API GET /api/locations] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to retrieve location master list.' });
  }
});

app.post('/api/locations', authenticateToken, requireRole(['ADMIN', 'HR']), async (req, res) => {
  try {
    const payload = req.body || {};
    if (!payload.locationCode || !String(payload.locationCode).trim() || !payload.locationName || !String(payload.locationName).trim()) {
      return res.status(400).json({ success: false, error: 'Both Location Code and Location Name are required.' });
    }
    const saved = await dbSaveLocation(payload);
    await recordServerAudit(req, {
      role: req.user.role,
      action: 'LOCATION_CREATED',
      workerId: saved.locationCode || saved.id,
      workerName: saved.locationName,
      details: `Added Plant Location ${saved.locationCode} — ${saved.locationName}.`
    });
    res.status(201).json({ success: true, data: saved });
  } catch (err) {
    console.error('[API POST /api/locations] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to save location record.' });
  }
});

app.put('/api/locations/:id', authenticateToken, requireRole(['ADMIN', 'HR']), async (req, res) => {
  try {
    const { id } = req.params;
    const payload = req.body || {};
    if (!payload.locationCode || !String(payload.locationCode).trim() || !payload.locationName || !String(payload.locationName).trim()) {
      return res.status(400).json({ success: false, error: 'Both Location Code and Location Name are required.' });
    }
    const saved = await dbSaveLocation({ ...payload, id });
    await recordServerAudit(req, {
      role: req.user.role,
      action: 'LOCATION_UPDATED',
      workerId: saved.locationCode || id,
      workerName: saved.locationName,
      details: `Updated Plant Location ${saved.locationCode} — ${saved.locationName}.`
    });
    res.json({ success: true, data: saved });
  } catch (err) {
    console.error('[API PUT /api/locations/:id] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to update location record.' });
  }
});

app.delete('/api/locations/:id', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  try {
    const { id } = req.params;
    const result = await dbDeleteLocation(id);
    await recordServerAudit(req, {
      role: req.user.role,
      action: 'LOCATION_DELETED',
      workerId: id,
      workerName: id,
      details: `Removed Plant Location ID ${id}.`
    });
    res.json({ success: true, data: result });
  } catch (err) {
    console.error('[API DELETE /api/locations/:id] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to delete location record.' });
  }
});

// ============================================================================
// CONFIGURABLE STAGE DROPDOWN MASTERS ENDPOINTS
// ============================================================================

app.get('/api/masters/dropdowns', authenticateToken, async (req, res) => {
  try {
    const config = await dbGetDropdownMasters();
    res.json({ success: true, data: config });
  } catch (err) {
    console.error('[API GET /api/masters/dropdowns] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to retrieve dropdown masters configuration.' });
  }
});

app.put('/api/masters/dropdowns', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  try {
    const payload = req.body || {};
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return res.status(400).json({ success: false, error: 'Invalid dropdown masters payload.' });
    }
    const saved = await dbSaveDropdownMasters(payload);
    await recordServerAudit(req, {
      role: req.user.role,
      action: 'DROPDOWN_MASTERS_UPDATED',
      workerId: 'MASTERS',
      workerName: 'Dropdown & Camp Masters',
      details: `Updated configurable portal dropdown & camp room masters.`
    });
    res.json({ success: true, data: saved });
  } catch (err) {
    console.error('[API PUT /api/masters/dropdowns] Error:', err.message);
    res.status(500).json({ success: false, error: 'Failed to save dropdown masters configuration.' });
  }
});

// Helper to find local IPv4 network address
function getLocalNetworkIp() {
  try {
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
      for (const iface of interfaces[name]) {
        if (iface.family === 'IPv4' && !iface.internal) {
          return iface.address;
        }
      }
    }
  } catch (e) {
    // fallback
  }
  return '127.0.0.1';
}

// Serve static React production build if available
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distPath = path.join(__dirname, '../dist');

const validateAllowedOAuthRedirectUri = (rawUri, portalUrl) => {
  const clean = String(rawUri || '').trim();
  if (!clean) return `${portalUrl.replace(/\/+$/, '')}/api/admin/drive-sync/oauth/callback`;
  try {
    const parsed = new URL(clean);
    const portalParsed = new URL(portalUrl);
    if (clean === 'https://developers.google.com/oauthplayground') return clean;
    if (parsed.origin === portalParsed.origin) return clean;
    if (['http://localhost', 'http://127.0.0.1'].includes(`${parsed.protocol}//${parsed.hostname}`)) return clean;
  } catch {
    // invalid url
  }
  return null;
};

const escapeDriveHtml = (val) =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

app.get('/api/admin/drive-sync/status', authenticateToken, requireRole(['ADMIN']), (req, res) => {
  res.json({ success: true, ...driveSyncManager.getStatus() });
});

app.get('/api/admin/drive-sync/oauth/url', authenticateToken, requireRole(['ADMIN']), (req, res) => {
  const cfg = getDriveConfig();
  if (!cfg.clientId || !cfg.clientSecret) {
    return res.status(400).json({
      success: false,
      error: 'GOOGLE_DRIVE_CLIENT_ID and GOOGLE_DRIVE_CLIENT_SECRET are required on the server first.'
    });
  }
  const portalUrl = resolvePortalUrl(req);
  const redirectUri = validateAllowedOAuthRedirectUri(req.query?.redirectUri, portalUrl);
  if (!redirectUri) {
    return res.status(400).json({ success: false, error: 'Unsupported OAuth redirect URI.' });
  }
  const state = jwt.sign(
    { purpose: 'gdrive_oauth', adminId: req.user.id, adminEmail: req.user.email, redirectUri },
    JWT_SECRET,
    { expiresIn: '20m' }
  );
  const authUrl = buildDriveOAuthConsentUrl({ clientId: cfg.clientId, redirectUri, state });
  res.json({ success: true, authUrl, redirectUri, folderId: cfg.folderId });
});

app.get('/api/admin/drive-sync/oauth/callback', async (req, res) => {
  const { code, state, error } = req.query || {};
  const portalUrl = resolvePortalUrl(req);
  const renderPage = (title, message, ok = true) => res.status(ok ? 200 : 400).type('html').send(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeDriveHtml(title)}</title>` +
    `<style>body{font-family:system-ui,sans-serif;background:#f8fafc;color:#0f172a;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:16px}` +
    `.card{max-width:520px;background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:28px;box-shadow:0 10px 25px rgba(15,23,42,.08);text-align:center}` +
    `h1{font-size:1.25rem;margin:0 0 10px;color:${ok ? '#059669' : '#dc2626'}}p{font-size:.92rem;line-height:1.5;color:#475569;margin:0 0 20px}` +
    `a{display:inline-block;padding:10px 18px;border-radius:8px;background:#e82329;color:#fff;text-decoration:none;font-weight:700;font-size:.88rem}</style></head>` +
    `<body><div class="card"><h1>${escapeDriveHtml(title)}</h1><p>${escapeDriveHtml(message)}</p><a href="${escapeDriveHtml(portalUrl)}">Return to Portal</a></div></body></html>`
  );

  if (error) {
    return renderPage('Google Drive Authorization Cancelled', `Google returned: ${error}`, false);
  }
  if (!code || !state) {
    return renderPage('Missing OAuth Parameters', 'Missing authorization code or security state parameter.', false);
  }
  let verified;
  try {
    verified = jwt.verify(String(state), JWT_SECRET);
    if (!verified || verified.purpose !== 'gdrive_oauth' || !verified.redirectUri) {
      throw new Error('Invalid OAuth state');
    }
  } catch {
    return renderPage('Session Expired or Invalid State', 'Please initiate Google Drive authorization again from the Admin Dashboard.', false);
  }

  try {
    const cfg = getDriveConfig();
    if (!cfg.clientId || !cfg.clientSecret) {
      return renderPage('OAuth Client Missing', 'GOOGLE_DRIVE_CLIENT_ID and GOOGLE_DRIVE_CLIENT_SECRET are not configured on the server.', false);
    }
    const tokens = await exchangeAuthorizationCodeForTokens({
      clientId: cfg.clientId,
      clientSecret: cfg.clientSecret,
      code: String(code),
      redirectUri: verified.redirectUri
    });
    if (!tokens.refreshToken) {
      return renderPage(
        'No Refresh Token Issued',
        'Google did not return an offline refresh token. Remove prior app access in your Google Account security settings and re-authorize.',
        false
      );
    }
    saveDriveOAuthConfig({
      clientId: cfg.clientId,
      refreshToken: tokens.refreshToken,
      connectedEmail: tokens.connectedEmail
    });
    process.env.GOOGLE_DRIVE_REFRESH_TOKEN = tokens.refreshToken;
    void driveSyncManager.runBackfill({ force: false }).catch(err => {
      console.warn('[Google Drive] Post-OAuth backfill notice:', err.message);
    });
    await dbLogAudit({
      role: 'ADMIN',
      action: 'GOOGLE_DRIVE_OAUTH_CONNECTED',
      workerId: 'ALL',
      workerName: 'Google Drive Photo Sync',
      details: `Connected Google Drive OAuth2 (${tokens.connectedEmail || 'Authorized User'}) and initiated background photo backfill to folder ${cfg.folderId}.`,
      userId: verified.adminId || 'USR-ADMIN-01',
      userEmail: verified.adminEmail || 'admin@lloyds.in',
      ipAddress: getClientIp(req)
    });
    return renderPage(
      'Google Drive Connected Successfully',
      `Authorized ${tokens.connectedEmail ? `(${tokens.connectedEmail}) ` : ''}and started background upload of all worker photos into folder ${cfg.folderId}.`,
      true
    );
  } catch (err) {
    return renderPage('Google Drive Token Exchange Failed', err.message || 'OAuth exchange failed.', false);
  }
});

app.post('/api/admin/drive-sync/oauth/exchange', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  try {
    const cfg = getDriveConfig();
    if (!cfg.clientId || !cfg.clientSecret) {
      return res.status(400).json({
        success: false,
        error: 'GOOGLE_DRIVE_CLIENT_ID and GOOGLE_DRIVE_CLIENT_SECRET are not configured on the server.'
      });
    }
    const { refreshToken: rawRefresh, code, redirectUri } = req.body || {};
    let finalRefreshToken = String(rawRefresh || '').trim();
    let connectedEmail = cfg.connectedEmail || '';

    if (!finalRefreshToken && code) {
      const portalUrl = resolvePortalUrl(req);
      const resolvedRedirect = validateAllowedOAuthRedirectUri(redirectUri, portalUrl);
      if (!resolvedRedirect) {
        return res.status(400).json({ success: false, error: 'Unsupported redirect URI for OAuth code exchange.' });
      }
      const tokens = await exchangeAuthorizationCodeForTokens({
        clientId: cfg.clientId,
        clientSecret: cfg.clientSecret,
        code: String(code),
        redirectUri: resolvedRedirect
      });
      if (!tokens.refreshToken) {
        return res.status(400).json({
          success: false,
          error: 'Google did not issue a refresh token for that code. Re-run consent with access_type=offline and prompt=consent.'
        });
      }
      finalRefreshToken = tokens.refreshToken;
      connectedEmail = tokens.connectedEmail || '';
    }

    if (!finalRefreshToken) {
      return res.status(400).json({
        success: false,
        error: 'Provide either a Google OAuth refreshToken or authorization code.'
      });
    }

    saveDriveOAuthConfig({
      clientId: cfg.clientId,
      refreshToken: finalRefreshToken,
      connectedEmail
    });
    process.env.GOOGLE_DRIVE_REFRESH_TOKEN = finalRefreshToken;
    void driveSyncManager.runBackfill({ force: false }).catch(err => {
      console.warn('[Google Drive] Post-exchange backfill notice:', err.message);
    });
    await recordServerAudit(req, {
      role: req.user.role,
      action: 'GOOGLE_DRIVE_OAUTH_CONNECTED',
      workerId: 'ALL',
      workerName: 'Google Drive Photo Sync',
      details: `Saved Google Drive OAuth2 refresh token (${connectedEmail || 'Authorized User'}) and started background backfill for folder ${cfg.folderId}.`
    });
    res.json({ success: true, started: true, ...driveSyncManager.getStatus() });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message || 'Failed to connect Google Drive OAuth credentials.' });
  }
});

app.post('/api/admin/drive-sync/backfill', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  const force = Boolean(req.body?.force);
  const currentStatus = driveSyncManager.getStatus();
  if (!currentStatus.configured) {
    return res.status(400).json({
      success: false,
      error: 'Google Drive credentials are not configured yet (set OAuth2 or Service Account credentials in server .env).',
      ...currentStatus
    });
  }
  void driveSyncManager.runBackfill({ force }).catch(err => {
    console.warn('[Google Drive] Manual backfill error:', err.message);
  });
  await recordServerAudit(req, {
    role: req.user.role,
    action: 'GOOGLE_DRIVE_PHOTO_BACKFILL_TRIGGERED',
    workerId: 'ALL',
    workerName: 'All Workers',
    details: `Triggered background Google Drive worker photo sync (folder ${currentStatus.folderId}, force=${force}).`
  });
  res.json({ success: true, started: true, ...driveSyncManager.getStatus() });
});

if (fs.existsSync(distPath)) {
  app.use('/workeronboarding', express.static(distPath));
  app.use('/onboarding', express.static(distPath));
  app.use(express.static(distPath));
  // Client SPA routing: any non-API request serves index.html (Express 5 compatible)
  app.use((req, res) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/workeronboarding/api') || req.path.startsWith('/onboarding/api')) {
      return res.status(404).json({ error: 'Endpoint not found' });
    }
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

// Global express error handler to prevent stack traces from leaking
app.use((err, req, res, next) => {
  console.error('[Unhandled Error]:', err.stack);
  res.status(500).json({
    success: false,
    error: 'An internal server error occurred. Please contact the site system administrator.'
  });
});

// Background Scheduler: Notify Medical/HR/Admin when FIT_WITH_FOLLOW_UP relative date completes
let medicalFollowUpInFlight = false;
const processDueMedicalFollowUps = async () => {
  if (medicalFollowUpInFlight) return;
  medicalFollowUpInFlight = true;
  try {
    syncAccountsWithStore();
    const today = getIstDateKey();
    const dueWorkers = await dbGetDueMedicalFollowUpWorkers(today);
    for (const w of dueWorkers) {
      const mailRes = await sendMedicalFollowUpEmail({ worker: w, accounts: SYSTEM_ACCOUNTS });
      if (mailRes?.status === 'SENT') {
        const updatedMedical = {
          ...w.medical,
          followUpNotified: true,
          followUpNotifiedAt: new Date().toISOString()
        };
        const updatedWorker = {
          ...w,
          medical: updatedMedical
        };
        await dbUpdateMedical(w.id, updatedMedical, updatedWorker);
      }
      console.log(`[Medical Follow-Up] Notification processed for ${w.id} (${w.hr?.fullName}) — status: ${mailRes?.status}`);
    }
  } catch (err) {
    console.warn('[Medical Follow-Up Scheduler] Notice:', err.message);
  } finally {
    medicalFollowUpInFlight = false;
  }
};

// Background Scheduler: Auto-trigger End-of-Day Summary Report at configured IST time
let dailySummaryInFlight = false;
const processAutoDailySummary = async () => {
  if (dailySummaryInFlight) return;
  if (!shouldTriggerAutoDailySummaryNow()) return;
  dailySummaryInFlight = true;
  try {
    const [workers, contractors] = await Promise.all([dbGetAllWorkers(), dbGetAllContractors()]);
    const result = await sendDailySummaryReport({ workers, contractors, isAuto: true });
    console.log(`[Daily EOD Report] Auto-triggered for ${result.summary.reportDateIst} -> ${result.logEntry.recipients.join(', ')} (${result.logEntry.status})`);
  } catch (err) {
    console.warn('[Daily EOD Report Scheduler] Notice:', err.message);
  } finally {
    dailySummaryInFlight = false;
  }
};

// Background Synchronization: Hydrate empty container stores from Fabric first, then mirror updates back
const syncAllLocalStoresToFabric = async ({ force = false } = {}) => {
  const activePool = await getActiveFabricPool();
  if (!activePool || !activePool.connected) {
    return { synced: false, reason: 'Fabric pool not connected' };
  }
  await dbHydrateStoresFromFabricIfMissing({ usersStorePath: USERS_STORE_PATH }).catch(() => {});
  userStoreCache = null;
  userStoreMtimeMs = -1;
  accountsSyncedVersion = -1;
  syncAccountsWithStore();
  const masterSync = await dbSyncMasterSnapshotToFabric({ force });
  const usersRes = await dbSyncAllUsers(SYSTEM_ACCOUNTS, force);
  await dbSaveAppConfig('USERS_STORE_RAW', loadUserStore());
  await dbSaveAppConfig('DAILY_REPORT_CONFIG', getDailyReportConfig());
  const emailRes = await dbSyncEmailLogsBatch(getEmailLogs());
  const cwmsLogsRes = await dbSyncCwmsPushLogsBatch();
  let flushRes = null;
  let reconRes = null;
  if (force) {
    flushRes = await flushPendingSyncToFabric();
    reconRes = await reconcileWorkersInFabric();
  }
  return {
    synced: true,
    masters: masterSync,
    users: usersRes,
    emails: emailRes,
    cwmsLogs: cwmsLogsRes,
    pendingFlush: flushRes,
    reconcile: reconRes
  };
};

let httpServer = null;
const activeIntervals = [];
const activeTimeouts = [];

// One-shot data-driven background IT -> Camp batch runner (archived to .done.json once finished)
let pendingItToCampInFlight = false;
const processPendingItToCampBatch = async () => {
  if (pendingItToCampInFlight) return;
  const batchPath = path.join(path.dirname(USERS_STORE_PATH), 'pending_it_to_camp_batch.json');
  if (!fs.existsSync(batchPath)) return;
  pendingItToCampInFlight = true;
  try {
    const cfg = JSON.parse(fs.readFileSync(batchPath, 'utf8'));
    const targetIdSet = new Set((cfg?.employeeIds || []).map(s => String(s || '').trim().toUpperCase()).filter(Boolean));
    if (targetIdSet.size === 0) {
      fs.renameSync(batchPath, `${batchPath}.done.${Date.now()}.json`);
      return;
    }
    const actor = {
      id: cfg.actorId || 'USR-IT-2076',
      email: cfg.actorEmail || 'vay@lloyds.in',
      role: cfg.actorRole || 'ADMIN'
    };
    const itSig = String(cfg.signature || 'VASANT (SITE ADMINISTRATOR / DIRECTOR)').toUpperCase();
    const nowIso = new Date().toISOString();
    const todayIst = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

    const [allWorkers, contractors, masters] = await Promise.all([
      dbGetAllWorkers(),
      dbGetAllContractors().catch(() => []),
      dbGetDropdownMasters().catch(() => ({}))
    ]);

    const targets = allWorkers.filter(w => {
      const emp = String(w.assignedWorkerId || '').trim().toUpperCase();
      if (!emp || !targetIdSet.has(emp)) return false;
      const st = Number(w.stage);
      if (st === 4 || st === 5) return true;
      if (st === 6 && (!w.it?.cwmsRegistered || !w.it?.faceBiometricRegistered || !w.it?.undertakingAccepted)) return true;
      return false;
    });

    console.log(`[IT Batch -> Camp] Starting background clearance for ${targets.length} remaining cleared workers under ${actor.email}...`);
    let ok = 0;
    let err = 0;
    const queue = [...targets];
    const runWorker = async () => {
      while (queue.length > 0) {
        const w = queue.shift();
        if (!w) break;
        try {
          let current = w;
          const prevHr = current.hr || {};
          const st = Number(current.stage);
          const needsCwmsHr = (
            st === 4 ||
            !String(prevHr.cwmsSite || '').trim() ||
            !String(prevHr.deptCode || '').trim() ||
            !String(prevHr.categoryCode || '').trim() ||
            !String(prevHr.divisionCode || '').trim() ||
            !String(prevHr.designationCode || '').trim()
          );
          if ((st === 4 || st === 5) && needsCwmsHr) {
            const seed = st === 4
              ? { ...current, hr: { ...prevHr, deptCode: '', categoryCode: '' }, cwms: current.cwms ? { ...current.cwms, deptCode: '', categoryCode: '' } : current.cwms }
              : current;
            const resolved = resolveWorkerCwmsFields(seed, contractors, masters || {});
            const enrichedCwms = {
              ...(current.cwms || {}),
              cwmsSite: resolved.cwmsSite,
              deptCode: resolved.deptCode,
              categoryCode: resolved.categoryCode,
              divisionCode: resolved.divisionCode,
              designationCode: resolved.designationCode,
              areaCode: resolved.areaCode,
              trade: prevHr.trade || current.cwms?.trade || '',
              enteredBy: prevHr.cwmsEnteredBy || actor.email,
              submittedAt: prevHr.cwmsEnteredAt || nowIso
            };
            current = {
              ...current,
              stage: 6,
              status: 'IN_PROGRESS',
              updatedAt: nowIso,
              hr: {
                ...prevHr,
                cwmsSite: resolved.cwmsSite,
                deptCode: resolved.deptCode,
                categoryCode: resolved.categoryCode,
                divisionCode: resolved.divisionCode,
                designationCode: resolved.designationCode,
                areaCode: resolved.areaCode,
                cwmsEnteredBy: enrichedCwms.enteredBy,
                cwmsEnteredAt: enrichedCwms.submittedAt
              },
              cwms: enrichedCwms
            };
            await dbUpdateCwmsData(current.id, enrichedCwms, current);
          }

          const prevIt = current.it || {};
          const nextIt = {
            ...prevIt,
            assignedWorkerId: current.assignedWorkerId,
            faceBiometricRegistered: true,
            cwmsRegistered: true,
            campusMasterUploaded: Boolean(prevIt.campusMasterUploaded),
            undertakingAccepted: true,
            itAdminSignature: prevIt.itAdminSignature || itSig,
            itDate: prevIt.itDate || todayIst,
            enrolledAt: prevIt.enrolledAt || nowIso,
            cwmsSyncStatus: prevIt.cwmsSyncStatus || 'SYNCED',
            cwmsLastMessage: prevIt.cwmsLastMessage || `CWMS & Biometrics verified and pushed to Camp Housing under ${actor.email}.`
          };
          const nextStage = (st === 4 || st === 5) ? 6 : st;
          const nextWorker = {
            ...current,
            stage: nextStage,
            status: nextStage >= 7 ? 'COMPLETED' : 'IN_PROGRESS',
            completedAt: nextStage >= 7 ? (current.completedAt || nowIso) : null,
            updatedAt: nowIso,
            stageTimestamps: {
              ...(current.stageTimestamps || {}),
              itAt: current.stageTimestamps?.itAt || nowIso
            },
            it: nextIt
          };
          await dbUpdateIT(current.id, nextIt, nextWorker);
          await dbLogAudit({
            role: actor.role,
            action: 'IT_BIOMETRICS_REGISTERED',
            workerId: current.id,
            workerName: current.hr?.fullName || current.assignedWorkerId,
            details: `Face biometrics & CWMS marked completed and routed to Camp Housing under ${actor.email}.`,
            userId: actor.id,
            userEmail: actor.email,
            ipAddress: '127.0.0.1'
          });
          ok += 1;
        } catch (wErr) {
          err += 1;
          console.warn(`[IT Batch -> Camp] Error for ${w.assignedWorkerId || w.id}:`, wErr.message);
        }
      }
    };
    await Promise.all(Array.from({ length: 3 }, () => runWorker()));
    console.log(`[IT Batch -> Camp] Completed: total=${targets.length}, ok=${ok}, err=${err}`);
    if (err === 0) {
      fs.renameSync(batchPath, `${batchPath}.done.${Date.now()}.json`);
    }
  } catch (outerErr) {
    console.warn('[IT Batch -> Camp] Notice:', outerErr.message);
  } finally {
    pendingItToCampInFlight = false;
  }
};

// Initialize Fabric and Start Server immediately
export const startServer = () => {
  const localIp = getLocalNetworkIp();
  httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`\n======================================================`);
    console.log(`⚡ WORKER ONBOARDING APPLICATION HOSTED LOCALLY`);
    console.log(`======================================================`);
    console.log(`> Local:            http://localhost:${PORT}`);
    console.log(`> On Your Network:  http://${localIp}:${PORT}`);
    console.log(`> REST API Base:    http://localhost:${PORT}/api`);
    console.log(`> Security:         JWT + RBAC + Helmet + Bcrypt Enabled`);
    console.log(`> Fabric Endpoint:  ${process.env.FABRIC_SERVER || 'Fabric SQL Database'}`);
    console.log(`======================================================\n`);
    console.log('[Server] Connecting to Microsoft Fabric SQL Gateway in background...');
    connectToFabric()
      .then(async (connected) => {
        allowUserFabricSync = true;
        if (connected) {
          await processPendingItToCampBatch();
          const syncRes = await syncAllLocalStoresToFabric({ force: false });
          console.log('[Server] Initial Fabric master/users/logs sync completed:', JSON.stringify(syncRes));
          schedulePendingSyncFlush(0);
          activeTimeouts.push(setTimeout(() => {
            void startCwmsBlockMigrationJob({
              actor: { name: 'System Stage-4 Migration', email: '', role: 'SYSTEM' }
            }).catch(err => console.warn('[Migration] Auto startup hook notice:', err.message));
          }, 5000));
        }
      })
      .catch(err => {
        allowUserFabricSync = true;
        console.warn('[Server] Initial Fabric connection attempt:', err.message);
      });
    // Keep Fabric SQL connection warm across shift idle gaps and flush any deferred writes
    activeIntervals.push(setInterval(() => {
      testFabricConnection()
        .then(res => {
          if (res?.success) schedulePendingSyncFlush(30000);
        })
        .catch(() => {});
    }, 10 * 60 * 1000));
    activeIntervals.push(setInterval(() => {
      schedulePendingSyncFlush(45000);
    }, 60 * 1000));
    activeTimeouts.push(setTimeout(() => { processDueMedicalFollowUps(); }, 15000));
    activeIntervals.push(setInterval(() => { processDueMedicalFollowUps(); }, 15 * 60 * 1000));
    activeTimeouts.push(setTimeout(() => { processAutoDailySummary(); }, 25000));
    activeIntervals.push(setInterval(() => { processAutoDailySummary(); }, 60 * 1000));
    activeTimeouts.push(setTimeout(() => { void driveSyncManager.runBackfill().catch(() => {}); }, 20000));
    activeIntervals.push(setInterval(() => { void driveSyncManager.runBackfill().catch(() => {}); }, 10 * 60 * 1000));
  });
  return httpServer;
};

let shutdownInProgress = false;
const handleGracefulShutdown = async (signal) => {
  if (shutdownInProgress) return;
  shutdownInProgress = true;
  console.log(`[Server] Received ${signal}, closing HTTP server & flushing stores before exit...`);
  activeTimeouts.forEach(t => clearTimeout(t));
  activeIntervals.forEach(i => clearInterval(i));
  const finalizeExit = async () => {
    await closeFabricPool();
    flushJsonStoresSync();
    process.exit(0);
  };
  if (httpServer) {
    const forceTimer = setTimeout(() => { void finalizeExit(); }, 4000);
    forceTimer.unref?.();
    httpServer.close(() => {
      clearTimeout(forceTimer);
      void finalizeExit();
    });
  } else {
    await finalizeExit();
  }
};

const isDirectExecution = (() => {
  try {
    return Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isDirectExecution && process.env.VITEST !== 'true' && process.env.NODE_ENV !== 'test') {
  process.on('SIGINT', () => { void handleGracefulShutdown('SIGINT'); });
  process.on('SIGTERM', () => { void handleGracefulShutdown('SIGTERM'); });
  startServer();
}

export { app };
