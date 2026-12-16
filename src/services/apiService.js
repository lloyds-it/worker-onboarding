// ============================================================================
// CLIENT-SIDE API SERVICE - ENTERPRISE DATA GATEWAY
// Handles real-time communication with secure backend gateway
// OWASP ASVS Compliant: Includes JWT Authorization Headers on all API calls
// Includes automatic resilient fallback to local storage
// ============================================================================

import { getStoredWorkers, saveWorkers } from './storageService';
import { getAuditLogs as getLocalAuditLogs, logAuditEvent as logLocalAudit } from './auditService';

const AUTH_SESSION_KEY = 'lloyd_auth_session_v3';

const resolveApiBase = () => {
  if (import.meta.env?.VITE_API_BASE) {
    return import.meta.env.VITE_API_BASE.replace(/\/$/, '');
  }
  if (typeof window !== 'undefined' && window.location?.pathname) {
    const segments = window.location.pathname.split('/').filter(Boolean);
    if (segments.length > 0 && ['workeronboarding', 'onboarding'].includes(segments[0])) {
      return `/${segments[0]}/api`;
    }
  }
  return '/api';
};

const API_BASE = resolveApiBase();

let backendAvailable = null;

/**
 * Retrieve cached JWT session token from browser secure storage
 */
export const getAuthToken = () => {
  try {
    const raw = localStorage.getItem(AUTH_SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return parsed.token || null;
    }
  } catch (e) { }
  return null;
};

/**
 * Helper to construct authorized request headers with JWT Bearer Token
 */
export const getAuthHeaders = (extraHeaders = {}) => {
  const token = getAuthToken();
  const headers = { ...extraHeaders };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
};

const isRequestTimeoutOrNetworkError = (err) => {
  const msg = String(err?.message || '').toLowerCase();
  return (
    err?.name === 'AbortError' ||
    err?.name === 'TimeoutError' ||
    err instanceof TypeError ||
    msg.includes('timed out') ||
    msg.includes('failed to fetch')
  );
};

/**
 * Authenticate credentials against backend
 */
export const apiLogin = async (username, password) => {
  try {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
      signal: AbortSignal.timeout(15000)
    });
    const data = await res.json();
    return data;
  } catch (err) {
    return {
      success: false,
      error: isRequestTimeoutOrNetworkError(err)
        ? 'Authentication request timed out or server unreachable. Please check your connection and retry.'
        : 'Unable to connect to authentication server. Please check your network connection.'
    };
  }
};

/**
 * Verify current active session token with backend gateway
 */
export const apiVerifySession = async () => {
  try {
    const res = await fetch(`${API_BASE}/auth/me`, {
      headers: getAuthHeaders()
    });
    if (res.ok) {
      return await res.json();
    }
    return { success: false, error: 'Session expired or invalid.' };
  } catch (err) {
    return { success: false, error: err.message };
  }
};

/**
 * Notify backend of explicit user logout so the event is recorded in Fabric AuditTrailLogs
 */
export const apiLogout = async () => {
  try {
    const headers = getAuthHeaders({ 'Content-Type': 'application/json' });
    if (!headers.Authorization) return { success: true };
    const res = await fetch(`${API_BASE}/auth/logout`, {
      method: 'POST',
      headers,
      keepalive: true,
      signal: AbortSignal.timeout(8000)
    });
    return await res.json().catch(() => ({ success: res.ok }));
  } catch (err) {
    return { success: false, error: err?.message };
  }
};

/**
 * Authenticate via Enterprise Single Sign-On (Google Workspace @lloyds.in)
 */
export const apiSSOLogin = async (provider, email, token, tenantId = 'lloyds.in') => {
  try {
    const res = await fetch(`${API_BASE}/auth/sso`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider, email, token, tenantId }),
      signal: AbortSignal.timeout(15000)
    });
    const data = await res.json();
    return data;
  } catch (err) {
    return {
      success: false,
      error: 'SSO Identity Provider service unavailable. Resuming local federation fallback.'
    };
  }
};

/**
 * Change password for user login (Authorized)
 */
export const apiChangePassword = async ({ username, currentPassword, newPassword, isAdminReset = false, targetUserId = null }) => {
  try {
    const res = await fetch(`${API_BASE}/auth/change-password`, {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ username, currentPassword, newPassword, isAdminReset, targetUserId })
    });
    return await res.json();
  } catch (err) {
    return {
      success: false,
      error: 'Unable to connect to authentication server to change password.'
    };
  }
};

/**
 * Upload and save digital signature for user (Authorized)
 */
export const apiUploadUserSignature = async (userId, signature) => {
  try {
    const res = await fetch(`${API_BASE}/auth/users/${userId}/signature`, {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ signature })
    });
    return await res.json();
  } catch (err) {
    return {
      success: false,
      error: 'Unable to connect to server to save digital signature.'
    };
  }
};

/**
 * Fetch system users with their digital signatures and designations (Authorized)
 */
export const apiGetUsers = async () => {
  try {
    const res = await fetch(`${API_BASE}/auth/users`, {
      headers: getAuthHeaders()
    });
    return await res.json();
  } catch (err) {
    return { success: false, users: [] };
  }
};

/**
 * Create a new staff user (Authorized Admin)
 */
export const apiCreateUser = async (userData) => {
  try {
    const res = await fetch(`${API_BASE}/auth/users`, {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(userData)
    });
    return await res.json();
  } catch (err) {
    return { success: false, error: 'Unable to connect to server to create user.' };
  }
};

/**
 * Update a staff user configuration (Authorized Admin)
 */
export const apiUpdateUser = async (userId, userData) => {
  try {
    const res = await fetch(`${API_BASE}/auth/users/${encodeURIComponent(userId)}`, {
      method: 'PUT',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(userData)
    });
    return await res.json();
  } catch (err) {
    return { success: false, error: 'Unable to connect to server to update user.' };
  }
};

/**
 * Fetch User Master Configuration
 */
export const apiGetUserConfig = async () => {
  try {
    const res = await fetch(`${API_BASE}/auth/user-config`, {
      headers: getAuthHeaders()
    });
    return await res.json();
  } catch (err) {
    return { success: false, error: 'Unable to fetch user configuration.' };
  }
};

/**
 * Update User Master Configuration (Authorized Admin)
 */
export const apiUpdateUserConfig = async (config) => {
  try {
    const res = await fetch(`${API_BASE}/auth/user-config`, {
      method: 'PUT',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(config)
    });
    return await res.json();
  } catch (err) {
    return { success: false, error: 'Unable to save user configuration.' };
  }
};

/**
 * Delete a staff user (Authorized Admin)
 */
export const apiDeleteUser = async (userId) => {
  try {
    const res = await fetch(`${API_BASE}/auth/users/${userId}`, {
      method: 'DELETE',
      headers: getAuthHeaders()
    });
    return await res.json();
  } catch (err) {
    return { success: false, error: 'Unable to connect to server to delete user.' };
  }
};

/**
 * Toggle user active/inactive status (Authorized Admin)
 */
export const apiToggleUserStatus = async (userId, status) => {
  try {
    const res = await fetch(`${API_BASE}/auth/users/${userId}/status`, {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ status })
    });
    return await res.json();
  } catch (err) {
    return { success: false, error: 'Unable to connect to server to update user status.' };
  }
};

/**
 * Toggle email receiving status for a staff user (Authorized Admin)
 */
export const apiToggleReceiveEmails = async (userId, receiveEmails) => {
  try {
    const res = await fetch(`${API_BASE}/auth/users/${encodeURIComponent(userId)}/receive-emails`, {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ receiveEmails })
    });
    return await res.json();
  } catch (err) {
    return { success: false, error: 'Unable to connect to server to update email notification preference.' };
  }
};

/**
 * Admin: Send password reset link to a staff user's email
 */
export const apiSendAdminResetLink = async (userId) => {
  try {
    const res = await fetch(`${API_BASE}/auth/users/${encodeURIComponent(userId)}/send-reset-link`, {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' })
    });
    return await res.json();
  } catch (err) {
    return { success: false, error: 'Unable to connect to server to send password reset email.' };
  }
};

/**
 * Public: Request a password reset link by email or username
 */
export const apiRequestPasswordReset = async (identifier) => {
  try {
    const res = await fetch(`${API_BASE}/auth/request-password-reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier })
    });
    return await res.json();
  } catch (err) {
    return { success: false, error: 'Unable to connect to authentication server.' };
  }
};

/**
 * Public: Verify a password reset token from email link
 */
export const apiVerifyResetToken = async (token) => {
  try {
    const res = await fetch(`${API_BASE}/auth/reset-token/${encodeURIComponent(token)}`);
    return await res.json();
  } catch (err) {
    return { success: false, error: 'Unable to verify password reset link.' };
  }
};

/**
 * Public: Set a new password using a valid reset token
 */
export const apiCompletePasswordReset = async (token, newPassword) => {
  try {
    const res = await fetch(`${API_BASE}/auth/reset-password-with-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, newPassword })
    });
    return await res.json();
  } catch (err) {
    return { success: false, error: 'Unable to reset password right now.' };
  }
};

/**
 * Check backend and Fabric connectivity
 */
export const checkFabricHealth = async () => {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3000);

    const res = await fetch(`${API_BASE}/health`, { signal: controller.signal });
    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      backendAvailable = true;
      return {
        isAvailable: true,
        fabric: data.fabric,
        mode: data.fabric?.mode || 'FABRIC_ONLINE'
      };
    }
  } catch (err) {
    backendAvailable = false;
  }

  return {
    isAvailable: false,
    fabric: {
      isConnected: false,
      mode: 'FALLBACK_MODE',
      server: '2xv4ddeoefeuhhgixzuzuy3udm-27j34hcgadaudjerknvakpsfle.database.fabric.microsoft.com',
      database: 'Worker_onboarding-44af8b36-2300-4f9e-a591-53248d3d454e'
    },
    mode: 'FALLBACK_MODE'
  };
};

/**
 * Test Fabric connection diagnostics on demand (Authorized)
 */
export const testFabricDiagnostics = async () => {
  try {
    const res = await fetch(`${API_BASE}/fabric-status`, {
      headers: getAuthHeaders()
    });
    if (res.ok) {
      return await res.json();
    }
  } catch (err) {
    return {
      success: false,
      error: 'Backend API service is not reachable on http://localhost:5000.',
      mode: 'FALLBACK_MODE'
    };
  }
};

/**
 * Start Entra ID Device Code Authentication
 */
export const startFabricAuth = async () => {
  try {
    const res = await fetch(`${API_BASE}/fabric/auth/start`, {
      method: 'POST',
      headers: getAuthHeaders()
    });
    if (res.ok) {
      return await res.json();
    }
  } catch (err) {
    return { success: false, error: err.message };
  }
};

/**
 * Check Entra ID Authentication Status
 */
export const checkAuthStatus = async () => {
  try {
    const res = await fetch(`${API_BASE}/fabric/auth/status`, {
      headers: getAuthHeaders()
    });
    if (res.ok) {
      return await res.json();
    }
  } catch (err) {
    return { success: false, error: err.message };
  }
};

/**
 * Get all workers (Fabric live or fallback - Authorized)
 */
export const apiGetWorkers = async (options = {}) => {
  const { allowCacheFallback = true } = options;
  try {
    const res = await fetch(`${API_BASE}/workers`, {
      headers: getAuthHeaders({ 'Cache-Control': 'no-cache' }),
      cache: 'no-store',
      signal: AbortSignal.timeout(45000)
    });
    if (res.status === 401 || res.status === 403) {
      const errJson = await res.json().catch(() => ({}));
      const err = new Error(errJson.error || `Session unauthorized (HTTP ${res.status})`);
      err.status = res.status;
      throw err;
    }
    if (res.ok) {
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        backendAvailable = true;
        saveWorkers(json.data);
        return json.data;
      }
    } else if (!allowCacheFallback) {
      const errJson = await res.json().catch(() => ({}));
      throw new Error(errJson.error || `Failed to refresh workers (HTTP ${res.status})`);
    }
  } catch (err) {
    if (!allowCacheFallback || err?.status === 401 || err?.status === 403) {
      throw err;
    }
    console.warn('[API] Could not fetch remote workers, falling back to local cache:', err);
  }

  return getStoredWorkers();
};

const attachEmailNotification = (data, emailNotification) => {
  if (data && typeof data === 'object' && emailNotification) {
    try {
      Object.defineProperty(data, '_emailNotification', {
        value: emailNotification,
        enumerable: false,
        configurable: true
      });
    } catch (e) {}
  }
  return data;
};

const WRITE_TIMEOUT_MS = 35000;

const fetchWithTimeout = async (url, options = {}, timeoutMs = WRITE_TIMEOUT_MS) => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort(new DOMException(`Request timed out after ${timeoutMs}ms`, 'TimeoutError'));
  }, timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal
    });
  } finally {
    clearTimeout(timeoutId);
  }
};

const makeTransientError = (message) => {
  const err = new Error(message);
  err.isTransient = true;
  return err;
};

const parseWriteResponse = async (res, fallbackMessage) => {
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    const err = new Error(json.error || fallbackMessage || `Server rejected request (HTTP ${res.status})`);
    err.status = res.status;
    if (res.status >= 500 || res.status === 408 || res.status === 429) {
      err.isTransient = true;
    }
    throw err;
  }
  const parsed = attachEmailNotification(json.data, json.emailNotification);
  if (parsed && typeof parsed === 'object' && json.cwmsPushResult) {
    return { ...parsed, _cwmsPushResult: json.cwmsPushResult };
  }
  return parsed;
};

/**
 * Register worker (Step 1: HR - Authorized)
 */
export const apiRegisterWorker = async (newWorker) => {
  try {
    const res = await fetchWithTimeout(`${API_BASE}/workers`, {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(newWorker)
    }, WRITE_TIMEOUT_MS);
    return await parseWriteResponse(res, 'Failed to save worker HR registration.');
  } catch (err) {
    if (isRequestTimeoutOrNetworkError(err)) {
      throw makeTransientError('Server connection timed out or unreachable while saving registration. Saved to local retry queue.');
    }
    throw err;
  }
};

/**
 * Update Worker Photograph (Direct to Fabric SQL - Authorized)
 */
export const apiUpdateWorkerPhoto = async (workerId, photoUrl) => {
  try {
    const res = await fetchWithTimeout(`${API_BASE}/workers/${workerId}/photo`, {
      method: 'PATCH',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ photo: photoUrl })
    }, WRITE_TIMEOUT_MS);
    return await parseWriteResponse(res, 'Failed to save candidate photograph.');
  } catch (err) {
    if (isRequestTimeoutOrNetworkError(err)) {
      throw makeTransientError('Server connection timed out while saving candidate photograph.');
    }
    throw err;
  }
};

/**
 * Fetch worker photos on demand for visible rows/cards/modals
 */
export const apiGetWorkerPhotos = async (workerIds = []) => {
  const cleanIds = Array.from(new Set((workerIds || []).map(id => String(id || '').trim()).filter(Boolean)));
  if (cleanIds.length === 0) return {};
  try {
    const res = await fetch(`${API_BASE}/workers/photos`, {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ ids: cleanIds }),
      signal: AbortSignal.timeout(20000)
    });
    if (!res.ok) return {};
    const json = await res.json().catch(() => ({}));
    return (json && json.success && json.photos && typeof json.photos === 'object') ? json.photos : {};
  } catch (e) {
    return {};
  }
};

/**
 * Fetch Worker Aadhaar / Govt ID document on demand
 */
export const apiGetWorkerAadhaarDoc = async (workerId) => {
  const cleanId = String(workerId || '').trim();
  if (!cleanId) return { workerId: '', aadhaarCardUrl: '', aadhaarCardName: '', hasAadhaarDoc: false };
  try {
    const res = await fetch(`${API_BASE}/workers/${encodeURIComponent(cleanId)}/aadhaar-doc`, {
      method: 'GET',
      headers: getAuthHeaders(),
      signal: AbortSignal.timeout(20000)
    });
    if (!res.ok) return { workerId: cleanId, aadhaarCardUrl: '', aadhaarCardName: '', hasAadhaarDoc: false };
    const json = await res.json().catch(() => ({}));
    return {
      workerId: cleanId,
      aadhaarCardUrl: json?.aadhaarCardUrl || '',
      aadhaarCardName: json?.aadhaarCardName || '',
      hasAadhaarDoc: Boolean(json?.hasAadhaarDoc || json?.aadhaarCardUrl)
    };
  } catch (e) {
    return { workerId: cleanId, aadhaarCardUrl: '', aadhaarCardName: '', hasAadhaarDoc: false };
  }
};

/**
 * Update Worker Aadhaar / Govt ID Document
 */
export const apiUpdateWorkerAadhaarDoc = async (workerId, { aadhaarCardUrl = '', aadhaarCardName = '' } = {}) => {
  try {
    const res = await fetchWithTimeout(`${API_BASE}/workers/${encodeURIComponent(workerId)}/aadhaar-doc`, {
      method: 'PATCH',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ aadhaarCardUrl, aadhaarCardName })
    }, WRITE_TIMEOUT_MS);
    return await parseWriteResponse(res, 'Failed to save Aadhaar / Govt ID document.');
  } catch (err) {
    if (isRequestTimeoutOrNetworkError(err)) {
      throw makeTransientError('Server connection timed out while saving Aadhaar document.');
    }
    throw err;
  }
};

/**
 * Transfer Worker to a different Contractor while retaining Stage, Medical, Safety, IT & Camp records
 */
export const apiTransferWorker = async (workerId, payload = {}) => {
  try {
    const res = await fetchWithTimeout(`${API_BASE}/workers/${encodeURIComponent(workerId)}/transfer`, {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    }, WRITE_TIMEOUT_MS);
    return await parseWriteResponse(res, 'Failed to complete worker contractor transfer.');
  } catch (err) {
    if (isRequestTimeoutOrNetworkError(err)) {
      throw makeTransientError('Server connection timed out while processing worker transfer.');
    }
    throw err;
  }
};

/**
 * Update Medical screening (Step 2 - Authorized)
 */
export const apiUpdateMedical = async (workerId, medicalData, updatedWorker) => {
  try {
    const res = await fetchWithTimeout(`${API_BASE}/workers/${workerId}/medical`, {
      method: 'PATCH',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ medical: medicalData, worker: updatedWorker })
    }, WRITE_TIMEOUT_MS);
    return await parseWriteResponse(res, 'Failed to save medical examination.');
  } catch (err) {
    if (isRequestTimeoutOrNetworkError(err)) {
      throw makeTransientError('Server connection timed out or unreachable while saving medical examination. Saved to local retry queue.');
    }
    throw err;
  }
};

/**
 * Update Safety Induction (Step 3 - Authorized)
 */
export const apiUpdateSafety = async (workerId, safetyData, updatedWorker) => {
  try {
    const res = await fetchWithTimeout(`${API_BASE}/workers/${workerId}/safety`, {
      method: 'PATCH',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ safety: safetyData, worker: updatedWorker })
    }, WRITE_TIMEOUT_MS);
    return await parseWriteResponse(res, 'Failed to save EHS safety induction.');
  } catch (err) {
    if (isRequestTimeoutOrNetworkError(err)) {
      throw makeTransientError('Server connection timed out or unreachable while saving EHS safety induction. Saved to local retry queue.');
    }
    throw err;
  }
};

/**
 * Update CWMS Data Entry (Step 4 - Authorized)
 */
export const apiUpdateCwmsData = async (workerId, cwmsData, updatedWorker) => {
  try {
    const res = await fetchWithTimeout(`${API_BASE}/workers/${workerId}/cwms`, {
      method: 'PATCH',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ cwms: cwmsData, worker: updatedWorker })
    }, WRITE_TIMEOUT_MS);
    return await parseWriteResponse(res, 'Failed to save CWMS data entry.');
  } catch (err) {
    if (isRequestTimeoutOrNetworkError(err)) {
      throw makeTransientError('Server connection timed out or unreachable while saving CWMS data. Saved to local retry queue.');
    }
    throw err;
  }
};

/**
 * Update IT Biometrics (Step 5 - Authorized)
 */
export const apiUpdateIT = async (workerId, itData, updatedWorker) => {
  try {
    const res = await fetchWithTimeout(`${API_BASE}/workers/${workerId}/it`, {
      method: 'PATCH',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ it: itData, worker: updatedWorker })
    }, WRITE_TIMEOUT_MS);
    return await parseWriteResponse(res, 'Failed to save IT biometric enrollment.');
  } catch (err) {
    if (isRequestTimeoutOrNetworkError(err)) {
      throw makeTransientError('Server connection timed out or unreachable while saving IT biometrics. Saved to local retry queue.');
    }
    throw err;
  }
};

/**
 * Push Worker Employee Master to CWMS AtTrackPlusAPI (Strictly IT Login)
 */
export const apiPushWorkerToCwms = async (workerId, options = {}) => {
  try {
    const res = await fetch(`${API_BASE}/workers/${encodeURIComponent(workerId)}/push-cwms`, {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ batchId: options?.batchId || 'SINGLE' }),
      signal: AbortSignal.timeout(25000)
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.success === false) {
      const err = new Error(json.error || `CWMS push failed (HTTP ${res.status})`);
      err.workerData = json.data || null;
      err.apiStatus = json.apiStatus || res.status;
      err.cwmsResult = json.cwmsResult || null;
      err.logEntry = json.logEntry || null;
      throw err;
    }
    return json;
  } catch (err) {
    if (isRequestTimeoutOrNetworkError(err)) {
      throw new Error('Request to local/CWMS API server timed out or failed to connect.');
    }
    throw err;
  }
};

/**
 * Fetch Persistent CWMS API Push Result Logs (IT & Admin)
 */
export const apiGetCwmsLogs = async ({ workerId = '', siteCode = '', status = '', batchId = '', search = '', limit = 500 } = {}) => {
  const qs = new URLSearchParams();
  if (workerId) qs.set('workerId', workerId);
  if (siteCode && siteCode !== 'ALL') qs.set('siteCode', siteCode);
  if (status && status !== 'ALL') qs.set('status', status);
  if (batchId) qs.set('batchId', batchId);
  if (search) qs.set('search', search);
  if (limit) qs.set('limit', String(limit));

  const res = await fetch(`${API_BASE}/cwms/logs${qs.toString() ? `?${qs.toString()}` : ''}`, {
    headers: getAuthHeaders(),
    cache: 'no-store',
    signal: AbortSignal.timeout(15000)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    throw new Error(json.error || `Failed to load CWMS logs (HTTP ${res.status})`);
  }
  return Array.isArray(json.data) ? json.data : [];
};

/**
 * Update Camp Housing (Step 5 - Authorized)
 */
export const apiUpdateCamp = async (workerId, campData, updatedWorker) => {
  try {
    const res = await fetchWithTimeout(`${API_BASE}/workers/${workerId}/camp`, {
      method: 'PATCH',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ camp: campData, worker: updatedWorker })
    }, WRITE_TIMEOUT_MS);
    return await parseWriteResponse(res, 'Failed to save camp allocation.');
  } catch (err) {
    if (isRequestTimeoutOrNetworkError(err)) {
      throw makeTransientError('Server connection timed out or unreachable while saving camp allocation. Saved to local retry queue.');
    }
    throw err;
  }
};

/**
 * Admin Stage Override (Authorized Admin)
 */
export const apiOverrideWorker = async (workerId, stage, status = null) => {
  const res = await fetchWithTimeout(`${API_BASE}/workers/${workerId}/override`, {
    method: 'PATCH',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ stage, status })
  }, WRITE_TIMEOUT_MS);
  return await parseWriteResponse(res, 'Failed to apply admin stage override.');
};

/**
 * Log audit trail event (Authorized)
 */
export const apiLogAudit = async (entry) => {
  try {
    fetch(`${API_BASE}/audit-logs`, {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(entry)
    }).catch(() => { });
  } catch (err) {
    // non-blocking
  }
  return logLocalAudit(entry);
};

/**
 * Fetch immutable compliance audit logs from server (Authorized)
 */
export const apiGetAuditLogsWithMeta = async ({
  role = '',
  action = '',
  search = '',
  employeeId = '',
  fromDate = '',
  toDate = '',
  limit = 0,
  offset = 0
} = {}) => {
  try {
    const qs = new URLSearchParams();
    if (role && role !== 'ALL') qs.set('role', role);
    if (action && action !== 'ALL') qs.set('action', action);
    if (search) qs.set('search', search);
    if (employeeId) qs.set('employeeId', employeeId);
    if (fromDate) qs.set('fromDate', fromDate);
    if (toDate) qs.set('toDate', toDate);
    if (limit > 0) qs.set('limit', String(limit));
    if (offset > 0) qs.set('offset', String(offset));

    const res = await fetch(`${API_BASE}/audit-logs${qs.toString() ? `?${qs.toString()}` : ''}`, {
      headers: getAuthHeaders(),
      cache: 'no-store',
      signal: AbortSignal.timeout(25000)
    });
    if (res.ok) {
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        return {
          logs: json.data,
          total: Number(json.total ?? json.data.length),
          pendingSyncCount: Number(json.pendingSyncCount || 0),
          source: json.source || 'FABRIC_SQL'
        };
      }
    }
  } catch (err) {
    console.warn('[API] Could not fetch remote audit logs, using local cache.');
  }
  const localLogs = getLocalAuditLogs();
  return {
    logs: localLogs,
    total: localLogs.length,
    pendingSyncCount: localLogs.length,
    source: 'LOCAL_BROWSER_CACHE'
  };
};

export const apiGetAuditLogs = async (params = {}) => {
  const result = await apiGetAuditLogsWithMeta(params);
  return result.logs;
};

// ============================================================================
// CONTRACTOR MASTER API GATEWAY
// ============================================================================

/**
 * Fetch all registered contractors from backend / Microsoft Fabric
 */
export const apiGetContractors = async () => {
  const res = await fetch(`${API_BASE}/contractors`, {
    headers: getAuthHeaders(),
    signal: AbortSignal.timeout(15000)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) {
    throw new Error(json.error || `Failed to fetch contractors (HTTP ${res.status})`);
  }
  return Array.isArray(json.data) ? json.data : [];
};

/**
 * Create or update a contractor record in backend / Microsoft Fabric
 */
export const apiSaveContractor = async (contractor, isEdit = false) => {
  const url = isEdit && contractor.id
    ? `${API_BASE}/contractors/${encodeURIComponent(contractor.id)}`
    : `${API_BASE}/contractors`;
  const res = await fetch(url, {
    method: isEdit ? 'PUT' : 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(contractor),
    signal: AbortSignal.timeout(5000)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) {
    throw new Error(json.error || `Failed to ${isEdit ? 'update' : 'create'} contractor (HTTP ${res.status})`);
  }
  return json.data;
};

/**
 * Delete a contractor record permanently from backend / Microsoft Fabric
 */
export const apiDeleteContractor = async (contractorId) => {
  const res = await fetch(`${API_BASE}/contractors/${encodeURIComponent(contractorId)}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
    signal: AbortSignal.timeout(5000)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) {
    throw new Error(json.error || `Failed to delete contractor (HTTP ${res.status})`);
  }
  return json.data;
};

// ============================================================================
// PLANT / SITE LOCATION MASTER API GATEWAY
// ============================================================================

export const apiGetLocations = async () => {
  const res = await fetch(`${API_BASE}/locations`, {
    headers: getAuthHeaders(),
    signal: AbortSignal.timeout(15000)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) {
    throw new Error(json.error || `Failed to fetch locations (HTTP ${res.status})`);
  }
  return Array.isArray(json.data) ? json.data : [];
};

export const apiSaveLocation = async (location, isEdit = false) => {
  const url = isEdit && location.id
    ? `${API_BASE}/locations/${encodeURIComponent(location.id)}`
    : `${API_BASE}/locations`;
  const res = await fetch(url, {
    method: isEdit ? 'PUT' : 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(location),
    signal: AbortSignal.timeout(10000)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) {
    throw new Error(json.error || `Failed to save location (HTTP ${res.status})`);
  }
  return json.data;
};

export const apiDeleteLocation = async (locationId) => {
  const res = await fetch(`${API_BASE}/locations/${encodeURIComponent(locationId)}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
    signal: AbortSignal.timeout(10000)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) {
    throw new Error(json.error || `Failed to delete location (HTTP ${res.status})`);
  }
  return json.data;
};

// ============================================================================
// CONFIGURABLE STAGE DROPDOWN MASTERS API GATEWAY
// ============================================================================

export const apiGetDropdownMasters = async () => {
  const res = await fetch(`${API_BASE}/masters/dropdowns`, {
    headers: getAuthHeaders({ 'Cache-Control': 'no-cache' }),
    cache: 'no-store',
    signal: AbortSignal.timeout(15000)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) {
    throw new Error(json.error || `Failed to fetch dropdown masters (HTTP ${res.status})`);
  }
  return json.data || null;
};

export const apiSaveDropdownMasters = async (config) => {
  const res = await fetch(`${API_BASE}/masters/dropdowns`, {
    method: 'PUT',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(config),
    signal: AbortSignal.timeout(10000)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) {
    throw new Error(json.error || `Failed to save dropdown masters (HTTP ${res.status})`);
  }
  return json.data;
};

// ============================================================================
// EMAIL NOTIFICATIONS, SMTP DIAGNOSTICS & END-OF-DAY DAILY REPORT API
// ============================================================================

export const apiGetEmailNotificationDiagnostics = async () => {
  const res = await fetch(`${API_BASE}/notifications/emails`, {
    headers: getAuthHeaders({ 'Cache-Control': 'no-cache' }),
    cache: 'no-store',
    signal: AbortSignal.timeout(15000)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) {
    throw new Error(json.error || `Failed to load email notification logs (HTTP ${res.status})`);
  }
  return json;
};

export const apiSendTestEmail = async (to) => {
  const res = await fetch(`${API_BASE}/notifications/test-email`, {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ to }),
    signal: AbortSignal.timeout(30000)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) {
    throw new Error(json.error || `Failed to send test email (HTTP ${res.status})`);
  }
  return json;
};

export const apiGetDailyReportConfig = async () => {
  const res = await fetch(`${API_BASE}/notifications/daily-report/config`, {
    headers: getAuthHeaders({ 'Cache-Control': 'no-cache' }),
    cache: 'no-store',
    signal: AbortSignal.timeout(15000)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) {
    throw new Error(json.error || `Failed to load daily report configuration (HTTP ${res.status})`);
  }
  return json;
};

export const apiUpdateDailyReportConfig = async (payload) => {
  const res = await fetch(`${API_BASE}/notifications/daily-report/config`, {
    method: 'PUT',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) {
    throw new Error(json.error || `Failed to update daily report configuration (HTTP ${res.status})`);
  }
  return json;
};

export const apiGetDailyReportPreview = async (date = '') => {
  const query = date ? `?date=${encodeURIComponent(date)}` : '';
  const res = await fetch(`${API_BASE}/notifications/daily-report/preview${query}`, {
    headers: getAuthHeaders({ 'Cache-Control': 'no-cache' }),
    cache: 'no-store',
    signal: AbortSignal.timeout(20000)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) {
    throw new Error(json.error || `Failed to build daily summary preview (HTTP ${res.status})`);
  }
  return json.summary;
};

export const apiSendDailyReportNow = async (payload = {}) => {
  const res = await fetch(`${API_BASE}/notifications/daily-report/send-now`, {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(35000)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) {
    throw new Error(json.error || `Failed to dispatch daily summary report (HTTP ${res.status})`);
  }
  return json;
};

export const apiGetDriveSyncStatus = async () => {
  const res = await fetch(`${API_BASE}/admin/drive-sync/status`, {
    headers: getAuthHeaders({ 'Cache-Control': 'no-cache' }),
    cache: 'no-store',
    signal: AbortSignal.timeout(15000)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) {
    throw new Error(json.error || `Failed to load Google Drive sync status (HTTP ${res.status})`);
  }
  return json;
};

export const apiGetDriveOAuthUrl = async (redirectUri = '') => {
  const qs = redirectUri ? `?redirectUri=${encodeURIComponent(redirectUri)}` : '';
  const res = await fetch(`${API_BASE}/admin/drive-sync/oauth/url${qs}`, {
    headers: getAuthHeaders(),
    signal: AbortSignal.timeout(15000)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) {
    throw new Error(json.error || `Failed to generate Google Drive authorization URL (HTTP ${res.status})`);
  }
  return json;
};

export const apiExchangeDriveOAuth = async (payload) => {
  const res = await fetch(`${API_BASE}/admin/drive-sync/oauth/exchange`, {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) {
    throw new Error(json.error || `Failed to connect Google Drive OAuth token (HTTP ${res.status})`);
  }
  return json;
};

export const apiTriggerDriveBackfill = async (force = false) => {
  const res = await fetch(`${API_BASE}/admin/drive-sync/backfill`, {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ force }),
    signal: AbortSignal.timeout(15000)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) {
    throw new Error(json.error || `Failed to start Google Drive photo backfill (HTTP ${res.status})`);
  }
  return json;
};
