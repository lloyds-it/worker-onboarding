import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_DATA_DIR = path.join(__dirname, 'data');

export const DEFAULT_GOOGLE_DRIVE_FOLDER_ID = '1GaF8HGh9yrLBHi7AqLOPRHh2WK109YUm';

const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';

const MIME_TO_EXT = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/bmp': 'bmp'
};

export const extractDriveFolderId = (rawValue) => {
  const clean = String(rawValue || '').trim();
  if (!clean) return DEFAULT_GOOGLE_DRIVE_FOLDER_ID;
  const match = clean.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (match && match[1]) return match[1];
  return clean;
};

export const loadDriveOAuthConfig = (dataDir = DEFAULT_DATA_DIR) => {
  const oauthPath = path.join(dataDir, 'drive_oauth_config.json');
  try {
    if (fs.existsSync(oauthPath)) {
      const parsed = JSON.parse(fs.readFileSync(oauthPath, 'utf8'));
      if (parsed && typeof parsed === 'object' && parsed.refreshToken) {
        return {
          clientId: String(parsed.clientId || '').trim(),
          refreshToken: String(parsed.refreshToken || '').trim(),
          connectedEmail: String(parsed.connectedEmail || '').trim(),
          updatedAt: String(parsed.updatedAt || '').trim()
        };
      }
    }
  } catch {
    // ignore corrupt oauth store
  }
  return null;
};

export const saveDriveOAuthConfig = ({
  dataDir = DEFAULT_DATA_DIR,
  clientId = '',
  refreshToken = '',
  connectedEmail = ''
} = {}) => {
  const oauthPath = path.join(dataDir, 'drive_oauth_config.json');
  const dir = path.dirname(oauthPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const payload = {
    clientId: String(clientId || '').trim(),
    refreshToken: String(refreshToken || '').trim(),
    connectedEmail: String(connectedEmail || '').trim(),
    updatedAt: new Date().toISOString()
  };
  const tmp = `${oauthPath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, oauthPath);
  return payload;
};

export const buildDriveOAuthConsentUrl = ({ clientId, redirectUri, state }) => {
  const params = new URLSearchParams({
    client_id: String(clientId || '').trim(),
    redirect_uri: String(redirectUri || '').trim(),
    response_type: 'code',
    scope: 'https://www.googleapis.com/auth/drive',
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    ...(state ? { state: String(state) } : {})
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
};

export const exchangeAuthorizationCodeForTokens = async ({
  clientId,
  clientSecret,
  code,
  redirectUri,
  fetchImpl = fetch
}) => {
  const params = new URLSearchParams({
    code: String(code || '').trim(),
    client_id: String(clientId || '').trim(),
    client_secret: String(clientSecret || '').trim(),
    redirect_uri: String(redirectUri || '').trim(),
    grant_type: 'authorization_code'
  });

  const res = await fetchImpl(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
    signal: AbortSignal.timeout(15000)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) {
    const errMsg = json.error_description || json.error || `HTTP ${res.status}`;
    throw new Error(`Google OAuth token exchange failed: ${errMsg}`);
  }

  let connectedEmail = '';
  try {
    const aboutRes = await fetchImpl('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)', {
      headers: { Authorization: `Bearer ${json.access_token}` },
      signal: AbortSignal.timeout(8000)
    });
    if (aboutRes.ok) {
      const aboutJson = await aboutRes.json().catch(() => ({}));
      connectedEmail = String(aboutJson?.user?.emailAddress || '').trim();
    }
  } catch {
    // non-fatal user lookup
  }

  return {
    accessToken: json.access_token,
    refreshToken: String(json.refresh_token || '').trim(),
    expiresIn: Number(json.expires_in) || 3500,
    scope: String(json.scope || '').trim(),
    connectedEmail
  };
};

export const parsePhotoDataUrl = (rawDataUrl) => {
  const str = String(rawDataUrl || '').trim();
  if (!str) return null;
  const match = str.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  if (!MIME_TO_EXT[mimeType]) return null;
  const base64Clean = match[2].replace(/\s+/g, '');
  if (!base64Clean) return null;
  const buffer = Buffer.from(base64Clean, 'base64');
  if (!buffer || buffer.length === 0) return null;
  return {
    mimeType,
    extension: MIME_TO_EXT[mimeType] || 'jpg',
    buffer,
    hash: crypto.createHash('sha256').update(buffer).digest('hex')
  };
};

export const resolveDrivePhotoFilename = (worker = {}, mimeType = 'image/jpeg') => {
  const rawEmployeeId = String(
    worker?.assignedWorkerId ||
    worker?.it?.assignedWorkerId ||
    worker?.it?.cwmsEmpCode ||
    worker?.cwms?.empCode ||
    worker?.id ||
    'WORKER'
  ).trim();
  const safeBase = rawEmployeeId.replace(/[^A-Za-z0-9_-]/g, '_') || 'WORKER';
  const ext = MIME_TO_EXT[String(mimeType || '').toLowerCase()] || 'jpg';
  return {
    employeeId: rawEmployeeId,
    baseName: safeBase,
    fileName: `${safeBase}.${ext}`
  };
};

const tryParseServiceAccount = (rawJson, keyFilePath) => {
  const candidates = [];
  if (rawJson && String(rawJson).trim()) {
    const trimmed = String(rawJson).trim();
    candidates.push(trimmed);
    if (!trimmed.startsWith('{')) {
      try {
        candidates.push(Buffer.from(trimmed, 'base64').toString('utf8'));
      } catch {
        // ignore base64 decode errors
      }
    }
  }
  if (keyFilePath && fs.existsSync(keyFilePath)) {
    try {
      candidates.push(fs.readFileSync(keyFilePath, 'utf8'));
    } catch {
      // ignore read errors
    }
  }
  for (const text of candidates) {
    try {
      const parsed = JSON.parse(text);
      if (parsed && parsed.client_email && parsed.private_key) {
        return {
          clientEmail: String(parsed.client_email).trim(),
          privateKey: String(parsed.private_key).replace(/\\n/g, '\n'),
          tokenUri: String(parsed.token_uri || TOKEN_ENDPOINT).trim()
        };
      }
    } catch {
      // try next candidate
    }
  }
  return null;
};

export const getDriveConfig = (env = process.env, dataDir = DEFAULT_DATA_DIR) => {
  const folderId = extractDriveFolderId(env.GOOGLE_DRIVE_FOLDER_ID || DEFAULT_GOOGLE_DRIVE_FOLDER_ID);
  const clientId = String(env.GOOGLE_DRIVE_CLIENT_ID || '').trim();
  const clientSecret = String(env.GOOGLE_DRIVE_CLIENT_SECRET || '').trim();
  const storedOAuth = loadDriveOAuthConfig(dataDir);
  const storedMatchesClient = !storedOAuth?.clientId || !clientId || storedOAuth.clientId === clientId;
  const refreshToken = String(
    env.GOOGLE_DRIVE_REFRESH_TOKEN ||
    (storedMatchesClient ? storedOAuth?.refreshToken : '') ||
    ''
  ).trim();

  if (clientId && clientSecret && refreshToken) {
    return {
      configured: true,
      hasOAuthClient: true,
      authMode: 'OAUTH2_REFRESH_TOKEN',
      folderId,
      clientId,
      clientSecret,
      refreshToken,
      connectedEmail: storedOAuth?.connectedEmail || ''
    };
  }

  const keyFile = String(
    env.GOOGLE_DRIVE_SERVICE_ACCOUNT_KEY_FILE ||
    path.join(dataDir, 'google-drive-service-account.json')
  ).trim();
  const serviceAccount = tryParseServiceAccount(env.GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON, keyFile);
  if (serviceAccount) {
    return {
      configured: true,
      hasOAuthClient: Boolean(clientId && clientSecret),
      authMode: 'SERVICE_ACCOUNT',
      folderId,
      serviceAccount,
      impersonateEmail: String(env.GOOGLE_DRIVE_IMPERSONATE_EMAIL || '').trim(),
      connectedEmail: serviceAccount.clientEmail
    };
  }

  return {
    configured: false,
    hasOAuthClient: Boolean(clientId && clientSecret),
    authMode: clientId && clientSecret ? 'OAUTH2_NEEDS_CONSENT' : 'UNCONFIGURED',
    folderId,
    clientId,
    clientSecret,
    connectedEmail: ''
  };
};

const toBase64Url = (input) =>
  Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');

export const buildServiceAccountJwtAssertion = (serviceAccount, scope = 'https://www.googleapis.com/auth/drive', impersonateEmail = '', nowSec = Math.floor(Date.now() / 1000)) => {
  const header = toBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = {
    iss: serviceAccount.clientEmail,
    scope,
    aud: serviceAccount.tokenUri || TOKEN_ENDPOINT,
    iat: nowSec,
    exp: nowSec + 3600,
    ...(impersonateEmail ? { sub: impersonateEmail } : {})
  };
  const payload = toBase64Url(JSON.stringify(claims));
  const signingInput = `${header}.${payload}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = signer
    .sign(serviceAccount.privateKey)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
  return `${signingInput}.${signature}`;
};

export const buildMultipartDriveBody = (metadata, mediaBuffer, mimeType, boundary = `lloyds_drive_${crypto.randomBytes(8).toString('hex')}`) => {
  const metaPart = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\nContent-Type: ${mimeType}\r\nContent-Transfer-Encoding: binary\r\n\r\n`,
    'utf8'
  );
  const closingPart = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  return {
    boundary,
    contentType: `multipart/related; boundary=${boundary}`,
    body: Buffer.concat([metaPart, mediaBuffer, closingPart])
  };
};

const createTokenProvider = ({ getConfig, fetchImpl = fetch }) => {
  let cachedToken = '';
  let cachedExpiresAt = 0;
  let cachedModeKey = '';

  const invalidate = () => {
    cachedToken = '';
    cachedExpiresAt = 0;
  };

  const getToken = async (forceRefresh = false) => {
    const cfg = getConfig();
    if (!cfg.configured) {
      throw new Error('Google Drive credentials are not configured.');
    }
    const modeKey = cfg.authMode === 'OAUTH2_REFRESH_TOKEN'
      ? `oauth:${cfg.clientId}:${cfg.refreshToken.slice(-8)}`
      : `sa:${cfg.serviceAccount.clientEmail}:${cfg.impersonateEmail || ''}`;

    if (!forceRefresh && cachedToken && cachedModeKey === modeKey && Date.now() < cachedExpiresAt - 60000) {
      return cachedToken;
    }

    const params = new URLSearchParams();
    let tokenUrl = TOKEN_ENDPOINT;
    if (cfg.authMode === 'OAUTH2_REFRESH_TOKEN') {
      params.set('client_id', cfg.clientId);
      params.set('client_secret', cfg.clientSecret);
      params.set('refresh_token', cfg.refreshToken);
      params.set('grant_type', 'refresh_token');
    } else {
      tokenUrl = cfg.serviceAccount.tokenUri || TOKEN_ENDPOINT;
      params.set('grant_type', 'urn:ietf:params:oauth:grant-type:jwt-bearer');
      params.set(
        'assertion',
        buildServiceAccountJwtAssertion(
          cfg.serviceAccount,
          'https://www.googleapis.com/auth/drive',
          cfg.impersonateEmail
        )
      );
    }

    const res = await fetchImpl(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
      signal: AbortSignal.timeout(15000)
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.access_token) {
      const reason = json.error_description || json.error || `HTTP ${res.status}`;
      throw new Error(`Google Drive OAuth token error: ${reason}`);
    }

    cachedToken = json.access_token;
    cachedModeKey = modeKey;
    cachedExpiresAt = Date.now() + (Number(json.expires_in) || 3500) * 1000;
    return cachedToken;
  };

  return { getToken, invalidate };
};

const findExistingDriveFileId = async ({ token, folderId, fileName, fetchImpl }) => {
  const escapedName = String(fileName).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const q = `name = '${escapedName}' and '${folderId}' in parents and trashed = false`;
  const url = `${DRIVE_FILES_API}?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=5&supportsAllDrives=true&includeItemsFromAllDrives=true`;
  const res = await fetchImpl(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15000)
  });
  if (res.status === 401) {
    const err = new Error('UNAUTHORIZED');
    err.status = 401;
    throw err;
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = json?.error?.message || `HTTP ${res.status}`;
    const err = new Error(`Google Drive search failed: ${msg}`);
    err.status = res.status;
    throw err;
  }
  return Array.isArray(json.files) && json.files[0]?.id ? json.files[0].id : null;
};

export const upsertPhotoToGoogleDrive = async ({
  worker,
  photoDataUrl,
  config,
  tokenProvider,
  fetchImpl = fetch
}) => {
  if (!config?.configured) {
    return { ok: false, skipped: true, error: 'Google Drive credentials not configured.' };
  }
  const parsed = parsePhotoDataUrl(photoDataUrl ?? worker?.hr?.photo ?? worker?.photo);
  if (!parsed) {
    return { ok: false, skipped: true, error: 'No valid raster worker photograph available.' };
  }
  const { employeeId, baseName, fileName } = resolveDrivePhotoFilename(worker, parsed.mimeType);
  const folderId = config.folderId || DEFAULT_GOOGLE_DRIVE_FOLDER_ID;

  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const token = await tokenProvider.getToken(attempt > 0);
      const existingFileId = await findExistingDriveFileId({
        token,
        folderId,
        fileName,
        fetchImpl
      });

      const metadata = existingFileId
        ? { name: fileName }
        : { name: fileName, parents: [folderId] };
      const { contentType, body } = buildMultipartDriveBody(metadata, parsed.buffer, parsed.mimeType);

      const uploadUrl = existingFileId
        ? `${DRIVE_UPLOAD_API}/${encodeURIComponent(existingFileId)}?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink`
        : `${DRIVE_UPLOAD_API}?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink`;

      const res = await fetchImpl(uploadUrl, {
        method: existingFileId ? 'PATCH' : 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': contentType
        },
        body,
        signal: AbortSignal.timeout(30000)
      });

      if (res.status === 401 && attempt === 0) {
        tokenProvider.invalidate();
        continue;
      }

      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const reason = json?.error?.errors?.[0]?.reason || '';
        const msg = json?.error?.message || `HTTP ${res.status}`;
        const err = new Error(
          reason === 'storageQuotaExceeded'
            ? 'Service Account lacks personal My Drive storage quota; configure OAuth2 refresh token or a Workspace Shared Drive.'
            : `Google Drive upload failed (${res.status}): ${msg}`
        );
        err.status = res.status;
        err.reason = reason;
        throw err;
      }

      return {
        ok: true,
        skipped: false,
        updated: Boolean(existingFileId),
        fileId: json.id || existingFileId || '',
        fileName: json.name || fileName,
        baseName,
        employeeId,
        hash: parsed.hash,
        webViewLink: json.webViewLink || ''
      };
    } catch (err) {
      lastErr = err;
      if (err?.status === 401 && attempt === 0) {
        tokenProvider.invalidate();
        continue;
      }
      break;
    }
  }

  return {
    ok: false,
    skipped: false,
    employeeId,
    baseName,
    fileName,
    hash: parsed.hash,
    status: lastErr?.status || 500,
    reason: lastErr?.reason || '',
    error: lastErr?.message || 'Google Drive upload failed.'
  };
};

const loadManifestSafe = (manifestPath) => {
  try {
    if (fs.existsSync(manifestPath)) {
      const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore corrupt manifest and rebuild cleanly
  }
  return {};
};

const saveManifestAtomic = (manifestPath, manifest) => {
  try {
    const dir = path.dirname(manifestPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${manifestPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(manifest, null, 2), { encoding: 'utf8', mode: 0o640 });
    fs.renameSync(tmp, manifestPath);
  } catch (err) {
    console.warn('[Google Drive] Failed to persist sync manifest:', err.message);
  }
};

export const createDriveSyncManager = ({
  dataDir = DEFAULT_DATA_DIR,
  getWorkers,
  getPhotosByIds,
  fetchImpl = fetch,
  env = process.env
} = {}) => {
  const manifestPath = path.join(dataDir, 'drive_photo_sync.json');
  let manifest = loadManifestSafe(manifestPath);
  const queuedWorkers = new Map();
  let queueDrainPromise = null;
  let backfillPromise = null;
  let isBackfillRunning = false;
  let lastBackfillAt = null;
  let lastBackfillSummary = null;
  let lastError = null;

  const getConfig = () => getDriveConfig(env, dataDir);
  const tokenProvider = createTokenProvider({ getConfig, fetchImpl });

  const needsSyncForWorker = (worker, parsedPhoto = null) => {
    if (!worker || !worker.id) return false;
    const hasPhoto = Boolean(parsedPhoto || worker.hasPhoto || worker.hr?.hasPhoto || worker.hr?.photo || worker.photo);
    if (!hasPhoto) return false;
    const { employeeId, baseName } = resolveDrivePhotoFilename(worker, parsedPhoto?.mimeType || 'image/jpeg');
    const prev = manifest[worker.id];
    if (!prev || prev.status !== 'SYNCED') return true;
    if (String(prev.employeeId || '') !== employeeId || String(prev.baseName || '') !== baseName) return true;
    if (parsedPhoto && prev.hash && prev.hash !== parsedPhoto.hash) return true;
    if (!parsedPhoto && worker.updatedAt && prev.workerUpdatedAt && worker.updatedAt !== prev.workerUpdatedAt) return true;
    return false;
  };

  const syncSingleWorkerNow = async (worker, inlinePhoto = '') => {
    const config = getConfig();
    if (!config.configured || !worker || !worker.id) {
      return { ok: false, skipped: true };
    }

    let photoStr = String(inlinePhoto || worker.hr?.photo || worker.photo || '').trim();
    if (!photoStr && typeof getPhotosByIds === 'function') {
      const map = await getPhotosByIds([worker.id]).catch(() => ({}));
      photoStr = String(map?.[worker.id] || '').trim();
    }
    const parsed = parsePhotoDataUrl(photoStr);
    if (!parsed) {
      return { ok: false, skipped: true };
    }

    if (!needsSyncForWorker(worker, parsed)) {
      return { ok: true, skipped: true, fileName: manifest[worker.id]?.fileName };
    }

    const res = await upsertPhotoToGoogleDrive({
      worker,
      photoDataUrl: photoStr,
      config,
      tokenProvider,
      fetchImpl
    });

    const now = new Date().toISOString();
    if (res.ok) {
      manifest[worker.id] = {
        workerId: worker.id,
        employeeId: res.employeeId,
        baseName: res.baseName,
        fileName: res.fileName,
        fileId: res.fileId,
        hash: res.hash,
        workerUpdatedAt: worker.updatedAt || '',
        status: 'SYNCED',
        syncedAt: now,
        lastAttemptAt: now,
        lastError: ''
      };
      lastError = null;
    } else if (!res.skipped) {
      manifest[worker.id] = {
        ...(manifest[worker.id] || {}),
        workerId: worker.id,
        employeeId: res.employeeId || worker.assignedWorkerId || '',
        baseName: res.baseName || '',
        fileName: res.fileName || '',
        hash: res.hash || '',
        status: 'FAILED',
        lastAttemptAt: now,
        lastError: res.error || 'Upload failed'
      };
      lastError = res.error || 'Upload failed';
    }
    saveManifestAtomic(manifestPath, manifest);
    return res;
  };

  const drainQueue = async () => {
    while (queuedWorkers.size > 0) {
      const config = getConfig();
      if (!config.configured) {
        queuedWorkers.clear();
        break;
      }
      const nextEntry = queuedWorkers.entries().next().value;
      if (!nextEntry) break;
      const [workerId, workerObj] = nextEntry;
      queuedWorkers.delete(workerId);
      try {
        let resolvedWorker = workerObj;
        if ((!resolvedWorker || !resolvedWorker.assignedWorkerId) && typeof getWorkers === 'function') {
          const all = await getWorkers().catch(() => []);
          resolvedWorker = (all || []).find(w => w.id === workerId) || resolvedWorker;
        }
        await syncSingleWorkerNow(resolvedWorker, resolvedWorker?.hr?.photo || resolvedWorker?.photo || '');
      } catch (err) {
        lastError = err.message;
        console.warn(`[Google Drive] Background queue error for ${workerId}:`, err.message);
      }
    }
  };

  const enqueueWorkerPhotoSync = (workerOrId) => {
    const config = getConfig();
    if (!config.configured) return false;
    const workerId = typeof workerOrId === 'string' ? workerOrId : workerOrId?.id;
    if (!workerId) return false;
    const workerObj = typeof workerOrId === 'object' ? workerOrId : { id: workerId };
    queuedWorkers.set(workerId, workerObj);
    if (!queueDrainPromise) {
      queueDrainPromise = new Promise((resolve) => {
        setImmediate(async () => {
          try {
            await drainQueue();
          } finally {
            queueDrainPromise = null;
            resolve();
          }
        });
      });
    }
    return true;
  };

  const runBackfill = async ({ force = false, batchSize = 15, delayMs = 150 } = {}) => {
    if (backfillPromise) return backfillPromise;
    const config = getConfig();
    if (!config.configured) {
      return { started: false, configured: false, reason: 'Google Drive credentials not configured.' };
    }
    if (typeof getWorkers !== 'function') {
      return { started: false, configured: true, reason: 'Worker provider unavailable.' };
    }

    backfillPromise = (async () => {
      isBackfillRunning = true;
      const stats = {
        configured: true,
        folderId: config.folderId,
        totalWithPhoto: 0,
        uploaded: 0,
        skippedAlreadySynced: 0,
        failed: 0,
        abortedReason: ''
      };
      try {
        const allWorkers = (await getWorkers()) || [];
        const candidates = allWorkers.filter(w => w && w.id && (w.hasPhoto || w.hr?.hasPhoto || w.hr?.photo || w.photo));
        stats.totalWithPhoto = candidates.length;

        const pendingList = force
          ? candidates
          : candidates.filter(w => needsSyncForWorker(w));
        stats.skippedAlreadySynced = Math.max(0, candidates.length - pendingList.length);

        for (let i = 0; i < pendingList.length; i += batchSize) {
          const batch = pendingList.slice(i, i + batchSize);
          const idsNeedingFetch = batch
            .filter(w => !String(w.hr?.photo || w.photo || '').trim())
            .map(w => w.id);
          const photoMap = idsNeedingFetch.length > 0 && typeof getPhotosByIds === 'function'
            ? await getPhotosByIds(idsNeedingFetch).catch(() => ({}))
            : {};

          for (const w of batch) {
            const photoStr = String(w.hr?.photo || w.photo || photoMap?.[w.id] || '').trim();
            if (!photoStr) continue;
            const parsed = parsePhotoDataUrl(photoStr);
            if (!parsed) continue;
            if (!force && !needsSyncForWorker(w, parsed)) {
              stats.skippedAlreadySynced += 1;
              continue;
            }
            const res = await syncSingleWorkerNow(w, photoStr);
            if (res.ok && !res.skipped) {
              stats.uploaded += 1;
            } else if (!res.ok && !res.skipped) {
              stats.failed += 1;
              if (res.reason === 'storageQuotaExceeded' || String(res.error || '').includes('OAuth token error')) {
                stats.abortedReason = res.error;
                break;
              }
            }
            if (delayMs > 0) {
              await new Promise(r => setTimeout(r, delayMs));
            }
          }
          if (stats.abortedReason) break;
        }
      } catch (err) {
        lastError = err.message;
        stats.abortedReason = err.message;
      } finally {
        isBackfillRunning = false;
        lastBackfillAt = new Date().toISOString();
        lastBackfillSummary = stats;
        backfillPromise = null;
      }
      return { started: true, ...stats };
    })();

    return backfillPromise;
  };

  const getStatus = () => {
    const config = getConfig();
    const entries = Object.values(manifest);
    const syncedCount = entries.filter(e => e?.status === 'SYNCED').length;
    const failedEntries = entries.filter(e => e?.status === 'FAILED');
    return {
      configured: config.configured,
      hasOAuthClient: Boolean(config.hasOAuthClient),
      authMode: config.authMode,
      connectedEmail: config.connectedEmail || '',
      folderId: config.folderId,
      queuedCount: queuedWorkers.size,
      manifestCount: entries.length,
      syncedCount,
      failedCount: failedEntries.length,
      isBackfillRunning,
      lastBackfillAt,
      lastBackfillSummary,
      lastError,
      recentErrors: failedEntries.slice(0, 10).map(e => ({
        workerId: e.workerId,
        employeeId: e.employeeId,
        fileName: e.fileName,
        error: e.lastError,
        lastAttemptAt: e.lastAttemptAt
      }))
    };
  };

  return {
    enqueueWorkerPhotoSync,
    syncSingleWorkerNow,
    runBackfill,
    getStatus,
    getManifest: () => ({ ...manifest })
  };
};
