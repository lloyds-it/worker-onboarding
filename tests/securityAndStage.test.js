import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';

process.env.VITEST = 'true';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_jwt_secret_key_for_unit_suite_at_least_32_chars';

const {
  isWorkerVisibleToUser,
  sanitizeWorkerForRole,
  isSafePhotoDataUrl,
  isSafeDocumentDataUrl,
  validateClinicalVitals,
  computeStageTransition,
  resolvePortalUrl,
  resolveJwtSecret,
  findIdempotentRegistrationMatch,
  buildWorkerTransferState,
  isDuplicateRecentAuditLog
} = await import('../server/server.js');
const { mergeFallbackWorkerRecord, mapAuditSqlRow, mergeAuditLogs, filterAuditLogs, mapWorkerSqlRow, resolveEffectiveStageAndStatus } = await import('../server/fabricDb.js');
const {
  extractDriveFolderId,
  parsePhotoDataUrl,
  resolveDrivePhotoFilename,
  getDriveConfig,
  saveDriveOAuthConfig,
  buildDriveOAuthConsentUrl,
  exchangeAuthorizationCodeForTokens,
  createDriveSyncManager
} = await import('../server/googleDriveService.js');
const {
  resolveCwmsSiteFromLocation,
  resolveCwmsCategorySkilled,
  resolveCwmsDeptFromContractor,
  resolveWorkerCwmsFields
} = await import('../src/types/cwmsMasters.js');

test('isWorkerVisibleToUser enforces strict contractor agency scoping', () => {
  const ownWorker = { id: 'WRK-1', hr: { submittedByRole: 'CONTRACTOR', submittedByEmail: 'AgencyA@lloyds.in' } };
  const otherWorker = { id: 'WRK-2', hr: { submittedByRole: 'CONTRACTOR', submittedByEmail: 'agencyb@lloyds.in' } };
  const unownedContractorWorker = { id: 'WRK-3', hr: { submittedByRole: 'CONTRACTOR', submittedByEmail: '' } };

  // Happy path
  assert.equal(isWorkerVisibleToUser(ownWorker, { role: 'CONTRACTOR', email: 'agencya@lloyds.in' }), true);
  assert.equal(isWorkerVisibleToUser(otherWorker, { role: 'HR', email: 'hr@lloyds.in' }), true);

  // Failure / cross-tenant isolation
  assert.equal(isWorkerVisibleToUser(otherWorker, { role: 'CONTRACTOR', email: 'agencya@lloyds.in' }), false);
  assert.equal(isWorkerVisibleToUser(unownedContractorWorker, { role: 'CONTRACTOR', email: 'agencya@lloyds.in' }), false);
});

test('computeStageTransition enforces prerequisite stage ordering unless ADMIN', () => {
  const stage2Worker = { id: 'WRK-10', stage: 2, status: 'IN_PROGRESS' };
  const stage6Worker = { id: 'WRK-11', stage: 6, status: 'IN_PROGRESS' };

  // Happy path: Medical FIT advances Stage 2 -> 3
  const medOk = computeStageTransition('MEDICAL', stage2Worker, { fitnessStatus: 'FIT' }, 'MEDICAL');
  assert.equal(medOk.stage, 3);
  assert.equal(medOk.status, 'IN_PROGRESS');

  // Happy path: Safety skips Stage 4 (CWMS consolidated) and advances Stage 3 -> 5 (IT) directly
  const stage3Worker = { id: 'WRK-10S', stage: 3, status: 'IN_PROGRESS' };
  const safetyOk = computeStageTransition('SAFETY', stage3Worker, { briefingDone: true }, 'SAFETY');
  assert.equal(safetyOk.stage, 5);
  assert.equal(safetyOk.status, 'IN_PROGRESS');

  // Happy path: IT accepts Stage 4 (legacy migrated) and Stage 5 -> 6
  const stage4Worker = { id: 'WRK-10C', stage: 4, status: 'IN_PROGRESS' };
  const itFrom4 = computeStageTransition('IT', stage4Worker, { faceBiometricRegistered: true }, 'IT');
  assert.equal(itFrom4.stage, 6);

  // Happy path: Camp advances Stage 6 -> 7 COMPLETED
  const campOk = computeStageTransition('CAMP', stage6Worker, { campName: 'GONDWANA CAMP 3' }, 'CAMP');
  assert.equal(campOk.stage, 7);
  assert.equal(campOk.status, 'COMPLETED');

  // Failure / security edge case: non-ADMIN cannot skip from Stage 2 straight to Camp Stage 7
  const campSkipBlocked = computeStageTransition('CAMP', stage2Worker, { campName: 'GONDWANA CAMP 3' }, 'CAMP');
  assert.equal(campSkipBlocked.status, 409);
  assert.match(campSkipBlocked.error, /Invalid Camp allocation transition/i);

  // Idempotent edit on already completed worker stays at stage 7
  const medReedit = computeStageTransition('MEDICAL', { id: 'WRK-12', stage: 7, status: 'COMPLETED', completedAt: '2026-12-09T00:00:00Z' }, { fitnessStatus: 'FIT_WITH_FOLLOW_UP' }, 'MEDICAL');
  assert.equal(medReedit.stage, 7);
  assert.equal(medReedit.status, 'COMPLETED');
});

test('validateClinicalVitals catches zero, non-integer, and out-of-range blood pressures', () => {
  assert.equal(validateClinicalVitals({ bpSystolic: '120', bpDiastolic: '80' }), null);
  assert.equal(validateClinicalVitals({ bpSystolic: '', bpDiastolic: '' }), null);

  assert.match(validateClinicalVitals({ bpSystolic: '0', bpDiastolic: '80' }), /Systolic/i);
  assert.match(validateClinicalVitals({ bpSystolic: '49', bpDiastolic: '80' }), /Systolic/i);
  assert.match(validateClinicalVitals({ bpSystolic: '120.5', bpDiastolic: '80' }), /Systolic/i);
  assert.match(validateClinicalVitals({ bpSystolic: '120', bpDiastolic: 'abc' }), /Diastolic/i);
});

test('isSafePhotoDataUrl accepts raster images and rejects scripted SVG XSS', () => {
  assert.equal(isSafePhotoDataUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg=='), true);
  assert.equal(isSafePhotoDataUrl('data:image/svg+xml;utf8,<svg><rect width="10" height="10"/></svg>'), true);

  assert.equal(isSafePhotoDataUrl('data:image/svg+xml;utf8,<svg><script>alert(1)</script></svg>'), false);
  assert.equal(isSafePhotoDataUrl('data:image/svg+xml;utf8,<svg onload="alert(1)"></svg>'), false);
  assert.equal(isSafePhotoDataUrl('javascript:alert(1)'), false);
});

test('resolvePortalUrl blocks untrusted Host headers when APP_URL is unset', () => {
  const prevAppUrl = process.env.APP_URL;
  delete process.env.APP_URL;
  try {
    const cleanUrl = resolvePortalUrl({
      get: (h) => (h.toLowerCase() === 'host' ? 'localhost:5000' : ''),
      headers: {},
      protocol: 'http',
      originalUrl: '/api/auth/request-password-reset'
    });
    assert.equal(cleanUrl, 'http://localhost:5000/');

    const spoofedUrl = resolvePortalUrl({
      get: (h) => (h.toLowerCase() === 'host' ? 'evil.attacker.tld' : ''),
      headers: { 'x-forwarded-proto': 'https' },
      protocol: 'https',
      originalUrl: '/api/auth/request-password-reset'
    });
    assert.ok(!spoofedUrl.includes('evil.attacker.tld'));
  } finally {
    if (prevAppUrl !== undefined) process.env.APP_URL = prevAppUrl;
  }
});

test('resolveJwtSecret rejects weak short secrets in production', () => {
  const prevEnv = process.env.NODE_ENV;
  const prevSecret = process.env.JWT_SECRET;
  try {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'too-short';
    assert.throws(() => resolveJwtSecret(), /at least 32 characters/i);
  } finally {
    process.env.NODE_ENV = prevEnv;
    process.env.JWT_SECRET = prevSecret;
  }
});

test('sanitizeWorkerForRole redacts detailed vitals from non-medical operational roles', () => {
  const worker = {
    id: 'WRK-1',
    hr: { fullName: 'Test Worker' },
    medical: { bloodGroup: 'O+', fitnessStatus: 'FIT', bpSystolic: 120, existingIllness: 'Sensitive notes', examinedAt: '2026-12-09' }
  };
  const medView = sanitizeWorkerForRole(worker, 'MEDICAL');
  assert.equal(medView.medical.existingIllness, 'Sensitive notes');

  const safetyView = sanitizeWorkerForRole(worker, 'SAFETY');
  assert.equal(safetyView.medical.bloodGroup, 'O+');
  assert.equal(safetyView.medical.existingIllness, undefined);
});

test('mergeFallbackWorkerRecord clears stale _fabricPendingSync flag when Fabric sync succeeds', () => {
  const existingPending = {
    id: 'WRK-2026-2833',
    stage: 4,
    hr: { fullName: 'DHARMENDRA KUMAR', photo: 'data:image/jpeg;base64,abc' },
    _fabricPendingSync: true
  };
  const cleared = mergeFallbackWorkerRecord(existingPending, { id: 'WRK-2026-2833', stage: 4 }, false);
  assert.equal('_fabricPendingSync' in cleared, false);
  assert.equal(cleared.hr.photo, 'data:image/jpeg;base64,abc');

  const stillPending = mergeFallbackWorkerRecord(cleared, { id: 'WRK-2026-2833', stage: 5 }, true);
  assert.equal(stillPending._fabricPendingSync, true);
});

test('findIdempotentRegistrationMatch deduplicates timed-out retries even when server reallocated ID', () => {
  const nowIso = '2026-12-11T10:36:22.923Z';
  const existing = [
    {
      id: 'WRK-2026-2848',
      assignedWorkerId: 'MLM20807030027',
      createdAt: nowIso,
      hr: { fullName: 'SANJAY SINGH', idProofRef: '455622854672', clientSubmissionId: 'sub-uuid-1' }
    }
  ];
  const map = new Map([['sub-uuid-1', 'WRK-2026-2848']]);

  // Same clientSubmissionId with old tentative ID matches existing server worker
  const matchBySub = findIdempotentRegistrationMatch({
    existing,
    newWorker: { id: 'WRK-2026-2847', createdAt: nowIso, hr: { fullName: 'SANJAY SINGH', idProofRef: '4556 2285 4672', clientSubmissionId: 'sub-uuid-1' } },
    isOutboxRetry: true,
    recentMap: map
  });
  assert.equal(matchBySub?.id, 'WRK-2026-2848');

  // Legacy outbox retry (without clientSubmissionId) matches same Aadhaar + name within 10 min window
  const matchLegacyRetry = findIdempotentRegistrationMatch({
    existing,
    newWorker: { id: 'WRK-2026-2847', createdAt: '2026-12-11T10:37:00.000Z', hr: { fullName: 'SANJAY SINGH', idProofRef: '455622854672' } },
    isOutboxRetry: true,
    recentMap: new Map()
  });
  assert.equal(matchLegacyRetry?.id, 'WRK-2026-2848');

  // Fresh registration submission (not an outbox retry) with different worker ID must NOT falsely deduplicate
  const nonRetryFreshDup = findIdempotentRegistrationMatch({
    existing,
    newWorker: { id: 'WRK-2026-2899', createdAt: '2026-12-11T10:40:00.000Z', hr: { fullName: 'SANJAY SINGH', idProofRef: '455622854672' } },
    isOutboxRetry: false,
    recentMap: new Map()
  });
  assert.equal(nonRetryFreshDup, null);
});

test('isSafeDocumentDataUrl allows safe raster images and PDFs while blocking scripted SVGs and huge payloads', () => {
  assert.equal(isSafeDocumentDataUrl(''), true);
  assert.equal(isSafeDocumentDataUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg=='), true);
  assert.equal(isSafeDocumentDataUrl('data:application/pdf;base64,JVBERi0xLjQK'), true);

  assert.equal(isSafeDocumentDataUrl('data:image/svg+xml;utf8,<svg><script>alert(1)</script></svg>'), false);
  assert.equal(isSafeDocumentDataUrl('data:text/html;base64,PHNjcmlwdD4='), false);
  assert.equal(isSafeDocumentDataUrl(`data:image/jpeg;base64,${'A'.repeat(6000010)}`), false);
});

test('buildWorkerTransferState generates new Employee ID, carries forward completed stages, and logs transfer history', () => {
  const existingWorkers = [
    {
      id: 'WRK-2026-500',
      assignedWorkerId: 'OLDC150001',
      stage: 7,
      status: 'COMPLETED',
      completedAt: '2026-12-01T12:00:00.000Z',
      hasPhoto: true,
      hasAadhaarDoc: true,
      hr: {
        fullName: 'VIJAY SAHNI',
        contractorCode: 'OLDC',
        contractorName: 'OLD VENDOR INFRA',
        contractorLicense: 'LIC-100',
        locationCode: '15',
        locationName: 'HEDRI',
        workingLocation: 'PLANT 1',
        divisionCode: '604',
        cwmsSite: '5500',
        photo: 'data:image/jpeg;base64,abc',
        aadhaarCardUrl: 'data:application/pdf;base64,JVBERi0=',
        aadhaarCardName: 'vijay_aadhaar.pdf'
      },
      medical: { fitnessStatus: 'FIT', bloodGroup: 'O+', examinedAt: '2026-11-28T10:00:00.000Z' },
      safety: { briefingDone: true, safetyOfficerName: 'R. SHARMA', inductedAt: '2026-11-29T10:00:00.000Z' },
      cwms: { cwmsSite: '5500', divisionCode: '604', submittedAt: '2026-11-29T12:00:00.000Z' },
      it: { faceBiometricRegistered: true, assignedWorkerId: 'OLDC150001', enrolledAt: '2026-11-30T10:00:00.000Z' },
      camp: { campName: 'GD 4', blockNumber: 'BLOCK 1', roomNumber: '101', bedNumber: 'B2' }
    },
    {
      id: 'WRK-2026-501',
      assignedWorkerId: 'NEWC150002',
      stage: 3,
      status: 'IN_PROGRESS',
      hr: { contractorCode: 'NEWC', locationCode: '15' }
    }
  ];

  // Happy path: transfer to NEWC agency
  const res = buildWorkerTransferState({
    worker: existingWorkers[0],
    targetContractor: {
      companyName: 'NEW VENDOR PROJECTS',
      contractorCode: 'NEWC',
      licenseNo: 'LIC-200',
      locationCode: '15',
      locationName: 'HEDRI'
    },
    allWorkers: existingWorkers,
    actor: { name: 'HR Manager', email: 'hr@lloyds.in', role: 'HR' },
    reason: 'Contract Renewal Under New Agency',
    nowIso: '2026-12-11T12:30:00.000Z'
  });

  assert.equal(res.error, undefined);
  assert.equal(res.updatedWorker.assignedWorkerId, 'NEWC150003');
  assert.equal(res.updatedWorker.stage, 7);
  assert.equal(res.updatedWorker.status, 'COMPLETED');
  assert.equal(res.updatedWorker.completedAt, '2026-12-01T12:00:00.000Z');
  assert.equal(res.updatedWorker.medical.fitnessStatus, 'FIT');
  assert.equal(res.updatedWorker.safety.briefingDone, true);
  assert.equal(res.updatedWorker.it.faceBiometricRegistered, true);
  assert.equal(res.updatedWorker.it.assignedWorkerId, 'NEWC150003');
  assert.equal(res.updatedWorker.camp.bedNumber, 'B2');
  assert.equal(res.updatedWorker.transferHistory.length, 1);
  assert.equal(res.transferEntry.previousContractorName, 'OLD VENDOR INFRA');
  assert.equal(res.transferEntry.newContractorName, 'NEW VENDOR PROJECTS');
  assert.equal(res.transferEntry.previousEmployeeId, 'OLDC150001');
  assert.equal(res.transferEntry.newEmployeeId, 'NEWC150003');
  assert.ok(res.transferEntry.changes.some(c => c.field === 'assignedWorkerId' && c.from === 'OLDC150001' && c.to === 'NEWC150003'));

  // Failure path: transferring to same contractor + same location must reject with 400
  const sameRes = buildWorkerTransferState({
    worker: existingWorkers[0],
    targetContractor: { companyName: 'OLD VENDOR INFRA', contractorCode: 'OLDC', locationCode: '15' },
    allWorkers: existingWorkers
  });
  assert.equal(sameRes.status, 400);
  assert.match(sameRes.error, /already assigned/i);
});

test('mergeFallbackWorkerRecord retains Aadhaar doc and transferHistory across merges and supports explicit clear', () => {
  const existing = {
    id: 'WRK-1',
    hasAadhaarDoc: true,
    transferHistory: [{ transferId: 'TRF-1', transferredAt: '2026-12-10T10:00:00.000Z' }],
    hr: { fullName: 'TEST', aadhaarCardUrl: 'data:application/pdf;base64,JVBERi0=', aadhaarCardName: 'doc.pdf' }
  };

  const kept = mergeFallbackWorkerRecord(existing, { id: 'WRK-1', hr: { fullName: 'TEST UPDATED' } }, false);
  assert.equal(kept.hr.aadhaarCardUrl, 'data:application/pdf;base64,JVBERi0=');
  assert.equal(kept.transferHistory.length, 1);

  const cleared = mergeFallbackWorkerRecord(kept, { id: 'WRK-1', hr: { clearAadhaarDoc: true } }, false);
  assert.equal(cleared.hr.aadhaarCardUrl, '');
  assert.equal(cleared.hasAadhaarDoc, false);
});

test('isDuplicateRecentAuditLog prevents duplicate client/server audit writes within dedup window', () => {
  const baseNow = Date.parse('2026-12-15T12:00:00.000Z');
  const recentList = [
    {
      logId: 'AUD-1',
      role: 'HR',
      action: 'HR_WORKER_REGISTERED',
      workerId: 'WRK-101',
      userEmail: 'hr@lloyds.in',
      details: 'Registered Ram Kumar',
      timestamp: '2026-12-15T11:59:55.000Z'
    }
  ];

  const dup = isDuplicateRecentAuditLog(recentList, {
    role: 'HR',
    action: 'HR_WORKER_REGISTERED',
    workerId: 'WRK-101',
    userEmail: 'hr@lloyds.in',
    details: 'Registered Ram Kumar'
  }, 15000, baseNow);
  assert.equal(dup?.logId, 'AUD-1');

  // Different worker ID must not deduplicate
  assert.equal(
    isDuplicateRecentAuditLog(recentList, {
      role: 'HR',
      action: 'HR_WORKER_REGISTERED',
      workerId: 'WRK-102',
      userEmail: 'hr@lloyds.in',
      details: 'Registered Ram Kumar'
    }, 15000, baseNow),
    null
  );

  // Outside dedup window must not deduplicate
  assert.equal(
    isDuplicateRecentAuditLog(recentList, {
      role: 'HR',
      action: 'HR_WORKER_REGISTERED',
      workerId: 'WRK-101',
      userEmail: 'hr@lloyds.in',
      details: 'Registered Ram Kumar'
    }, 15000, baseNow + 30000),
    null
  );
});

test('mergeAuditLogs preserves all Fabric rows (>100), merges pending local logs, and clears synced flags', () => {
  const fabricRows = Array.from({ length: 250 }, (_, idx) => ({
    logId: `AUD-FAB-${idx + 1}`,
    role: 'MEDICAL',
    action: 'MEDICAL_SCREENING_UPDATED',
    workerId: `WRK-${idx + 1}`,
    workerName: `Worker ${idx + 1}`,
    details: 'Marked medically FIT',
    userEmail: 'medical@lloyds.in',
    ipAddress: '10.0.0.5',
    timestamp: new Date(Date.parse('2026-12-15T10:00:00.000Z') - idx * 60000).toISOString()
  }));

  const localPendingAndDup = [
    { ...fabricRows[0], _fabricPendingSync: true },
    mapAuditSqlRow({
      id: 'AUD-LOCAL-PENDING-1',
      role: 'ADMIN',
      action: 'USER_LOGOUT',
      workerId: 'N/A',
      workerName: 'Admin',
      details: 'Signed out while Fabric reconnecting',
      userEmail: 'admin@lloyds.in',
      timestamp: '2026-12-15T11:30:00.000Z',
      _fabricPendingSync: true
    })
  ];

  const merged = mergeAuditLogs(fabricRows, localPendingAndDup);
  assert.equal(merged.length, 251);
  assert.equal(merged[0].logId, 'AUD-LOCAL-PENDING-1');
  assert.equal(merged[0]._fabricPendingSync, true);

  const syncedRow = merged.find(r => r.logId === 'AUD-FAB-1');
  assert.ok(syncedRow);
  assert.ok(!syncedRow._fabricPendingSync);
});

test('filterAuditLogs resolves worker Employee IDs and historical transfer IDs from internal system workerId', () => {
  const workersList = [
    {
      id: 'WRK-2026-3529',
      assignedWorkerId: 'GRY1001150023',
      transferHistory: [{ previousEmployeeId: 'OLDC150009', newEmployeeId: 'GRY1001150023' }],
      hr: { fullName: 'Raju Kumar' }
    },
    {
      id: 'WRK-2026-9999',
      assignedWorkerId: 'XYZ150001',
      hr: { fullName: 'Suresh' }
    }
  ];
  const logs = [
    {
      logId: 'AUD-1',
      role: 'IT',
      action: 'IT_BIOMETRICS_REGISTERED',
      workerId: 'WRK-2026-3529',
      workerName: 'Raju Kumar',
      details: 'Biometrics enrolled (system ID only in details)',
      timestamp: '2026-12-15T10:40:52.365Z'
    },
    {
      logId: 'AUD-2',
      role: 'MEDICAL',
      action: 'MEDICAL_SCREENING_UPDATED',
      workerId: 'WRK-2026-9999',
      workerName: 'Suresh',
      details: 'Marked FIT',
      timestamp: '2026-12-15T10:30:00.000Z'
    }
  ];

  // Searching by current Employee ID matches audit row that only stored WRK-2026-3529
  const byCurrentEmpId = filterAuditLogs(logs, { employeeId: 'gry 1001150023', workersList });
  assert.equal(byCurrentEmpId.length, 1);
  assert.equal(byCurrentEmpId[0].logId, 'AUD-1');
  assert.equal(byCurrentEmpId[0].employeeId, 'GRY1001150023');

  // Searching by previous transferred Employee ID in general search also resolves the worker's logs
  const byPrevTransferEmpId = filterAuditLogs(logs, { search: 'OLDC150009', workersList });
  assert.equal(byPrevTransferEmpId.length, 1);
  assert.equal(byPrevTransferEmpId[0].logId, 'AUD-1');

  // Unmatched Employee ID returns 0 rows
  const missing = filterAuditLogs(logs, { employeeId: 'NOTPRESENT123', workersList });
  assert.equal(missing.length, 0);
});

test('googleDriveService extracts folder ID, names photos by Employee ID, and runs OAuth2 backfill + transfer sync', async () => {
  assert.equal(
    extractDriveFolderId('https://drive.google.com/drive/folders/1GaF8HGh9yrLBHi7AqLOPRHh2WK109YUm?usp=sharing'),
    '1GaF8HGh9yrLBHi7AqLOPRHh2WK109YUm'
  );

  const sampleJpg = `data:image/jpeg;base64,${Buffer.from('fake-jpeg-data').toString('base64')}`;
  const samplePng = `data:image/png;base64,${Buffer.from('fake-png-data').toString('base64')}`;
  assert.equal(parsePhotoDataUrl(sampleJpg)?.extension, 'jpg');
  assert.equal(parsePhotoDataUrl('data:image/svg+xml;base64,PHN2Zz4='), null);

  assert.equal(resolveDrivePhotoFilename({ id: 'WRK-1', assignedWorkerId: 'GRY1001150023' }, 'image/jpeg').fileName, 'GRY1001150023.jpg');
  assert.equal(resolveDrivePhotoFilename({ id: 'WRK-2' }, 'image/png').fileName, 'WRK-2.png');

  assert.equal(getDriveConfig({}).configured, false);
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const saCfg = getDriveConfig({
    GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      client_email: 'drive-sync@example.iam.gserviceaccount.com',
      private_key: privateKey.export({ type: 'pkcs8', format: 'pem' })
    })
  });
  assert.equal(saCfg.configured, true);
  assert.equal(saCfg.authMode, 'SERVICE_ACCOUNT');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lloyds-drive-test-'));
  try {
    let workerList = [
      { id: 'WRK-1', assignedWorkerId: 'MLM150001', hasPhoto: true, updatedAt: '2026-12-15T10:00:00.000Z' },
      { id: 'WRK-2', assignedWorkerId: 'MLM150002', hasPhoto: false }
    ];
    const uploadedRequests = [];
    const fetchMock = async (url, init = {}) => {
      if (String(url).includes('oauth2.googleapis.com/token')) {
        return { ok: true, status: 200, json: async () => ({ access_token: 'mock-access-token', expires_in: 3600 }) };
      }
      if (String(url).includes('/drive/v3/files?q=')) {
        return { ok: true, status: 200, json: async () => ({ files: [] }) };
      }
      if (String(url).includes('/upload/drive/v3/files')) {
        const bodyText = Buffer.isBuffer(init.body) ? init.body.toString('utf8') : String(init.body || '');
        uploadedRequests.push({ method: init.method, bodyText });
        return { ok: true, status: 200, json: async () => ({ id: `DRV-${uploadedRequests.length}`, name: 'UPLOADED' }) };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };

    const manager = createDriveSyncManager({
      dataDir: tmpDir,
      getWorkers: async () => workerList,
      getPhotosByIds: async (ids) => (ids.includes('WRK-1') ? { 'WRK-1': sampleJpg } : {}),
      fetchImpl: fetchMock,
      env: {
        GOOGLE_DRIVE_FOLDER_ID: '1GaF8HGh9yrLBHi7AqLOPRHh2WK109YUm',
        GOOGLE_DRIVE_CLIENT_ID: 'cid',
        GOOGLE_DRIVE_CLIENT_SECRET: 'csec',
        GOOGLE_DRIVE_REFRESH_TOKEN: 'rtok'
      }
    });

    const firstPass = await manager.runBackfill({ delayMs: 0 });
    assert.equal(firstPass.uploaded, 1);
    assert.equal(uploadedRequests.length, 1);
    assert.ok(uploadedRequests[0].bodyText.includes('"name":"MLM150001.jpg"'));

    // Second backfill without changes skips already synced workers
    const secondPass = await manager.runBackfill({ delayMs: 0 });
    assert.equal(secondPass.uploaded, 0);
    assert.equal(secondPass.skippedAlreadySynced, 1);

    // Contractor transfer assigns new Employee ID -> uploads under new Employee ID
    workerList = [
      { id: 'WRK-1', assignedWorkerId: 'NEWC150099', hasPhoto: true, updatedAt: '2026-12-15T11:00:00.000Z', hr: { photo: samplePng } }
    ];
    await manager.syncSingleWorkerNow(workerList[0], samplePng);
    assert.equal(uploadedRequests.length, 2);
    assert.ok(uploadedRequests[1].bodyText.includes('"name":"NEWC150099.png"'));
    assert.equal(manager.getStatus().syncedCount, 1);

    // OAuth URL builder, code exchange & persistent token store
    const consentUrl = buildDriveOAuthConsentUrl({
      clientId: 'cid-1',
      redirectUri: 'https://taskai.lloyds.in/onboarding/api/admin/drive-sync/oauth/callback',
      state: 'signed-state-123'
    });
    assert.match(consentUrl, /access_type=offline/);
    assert.match(consentUrl, /prompt=consent/);
    assert.match(consentUrl, /state=signed-state-123/);

    saveDriveOAuthConfig({
      dataDir: tmpDir,
      clientId: 'cid-1',
      refreshToken: 'saved-refresh-token',
      connectedEmail: 'drive-admin@lloyds.in'
    });
    const loadedCfg = getDriveConfig({ GOOGLE_DRIVE_CLIENT_ID: 'cid-1', GOOGLE_DRIVE_CLIENT_SECRET: 'csec-1' }, tmpDir);
    assert.equal(loadedCfg.configured, true);
    assert.equal(loadedCfg.refreshToken, 'saved-refresh-token');
    assert.equal(loadedCfg.connectedEmail, 'drive-admin@lloyds.in');

    const exchanged = await exchangeAuthorizationCodeForTokens({
      clientId: 'cid-1',
      clientSecret: 'csec-1',
      code: 'auth-code-123',
      redirectUri: 'https://taskai.lloyds.in/onboarding/api/admin/drive-sync/oauth/callback',
      fetchImpl: async (u) => {
        if (String(u).includes('oauth2.googleapis.com/token')) {
          return { ok: true, status: 200, json: async () => ({ access_token: 'acc-1', refresh_token: 'ref-1', expires_in: 3600 }) };
        }
        if (String(u).includes('/drive/v3/about')) {
          return { ok: true, status: 200, json: async () => ({ user: { emailAddress: 'owner@lloyds.in' } }) };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      }
    });
    assert.equal(exchanged.refreshToken, 'ref-1');
    assert.equal(exchanged.connectedEmail, 'owner@lloyds.in');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('CWMS contractor department mapping, Skilled default category, and worker transfer sync work across sites', () => {
  // Location -> Site mapping
  assert.equal(resolveCwmsSiteFromLocation('703', 'MALLAMPAHADI', ''), '2050');
  assert.equal(resolveCwmsSiteFromLocation('2207', 'ALDANDI', ''), '2207');
  assert.equal(resolveCwmsSiteFromLocation('15', 'HEDRI', ''), '5500');

  // Skilled default Category per site
  assert.equal(resolveCwmsCategorySkilled('5500'), '601');
  assert.equal(resolveCwmsCategorySkilled('2050'), '901');
  assert.equal(resolveCwmsCategorySkilled('2207'), '701');

  // Contractor department mapping across all contractor departments
  assert.equal(resolveCwmsDeptFromContractor('Civil', '5500'), '601');
  assert.equal(resolveCwmsDeptFromContractor('Electrical', '5500'), '602');
  assert.equal(resolveCwmsDeptFromContractor('Mechanical', '5500'), '603');
  assert.equal(resolveCwmsDeptFromContractor('Other', '5500'), '601');
  assert.equal(resolveCwmsDeptFromContractor('Electrical', '2050'), '902');
  assert.equal(resolveCwmsDeptFromContractor('Mechanical', '2050'), '903');
  assert.equal(resolveCwmsDeptFromContractor('Other', '2050'), '901');

  // Full worker field enrichment preserves explicit values when valid and fills contractor dept + Skilled category
  const contractors = [
    { contractorCode: 'EL01', companyName: 'Spark Electricals', department: 'Electrical', locationCode: '703' },
    { contractorCode: 'MC02', companyName: 'Heavy Mech Works', department: 'Mechanical', locationCode: '15' }
  ];
  const resolved = resolveWorkerCwmsFields({
    id: 'WRK-CWMS-1',
    hr: { contractorCode: 'EL01', contractorName: 'Spark Electricals', locationCode: '703', trade: 'Electrician' }
  }, contractors);
  assert.equal(resolved.cwmsSite, '2050');
  assert.equal(resolved.deptCode, '902');
  assert.equal(resolved.categoryCode, '901');
  assert.equal(resolved.designationCode, '126');

  // Worker transfer recalculates contractor-mapped department
  const transferRes = buildWorkerTransferState({
    worker: {
      id: 'WRK-TRF-CWMS',
      assignedWorkerId: 'EL017030001',
      stage: 5,
      status: 'IN_PROGRESS',
      hr: {
        fullName: 'RAJU KUMAR',
        contractorCode: 'EL01',
        contractorName: 'Spark Electricals',
        locationCode: '703',
        cwmsSite: '2050',
        deptCode: '902',
        categoryCode: '901'
      }
    },
    targetContractor: contractors[1],
    locations: [{ locationCode: '15', locationName: 'Hedri Project' }],
    overrides: { cwmsSite: '5500', locationCode: '15' },
    allWorkers: [],
    actor: { name: 'HR Admin', email: 'hr@lloyds.in', role: 'HR' }
  });
  assert.ok(!transferRes.error);
  assert.equal(transferRes.updatedWorker.hr.deptCode, '603');
  assert.equal(transferRes.updatedWorker.hr.categoryCode, '601');
});

test('findIdempotentRegistrationMatch deduplicates multi-hour outbox retries and mergeFallbackWorkerRecord cleans UI sync flags', () => {
  const existing = [
    {
      id: 'WRK-2026-4016',
      assignedWorkerId: 'JNDL17030474',
      createdAt: '2026-12-16T12:13:06.248Z',
      hr: { fullName: 'GAURAV KUMAR', idProofRef: '998877665544' }
    }
  ];

  // Offline HR outbox item retried 2 hours later still deduplicates cleanly instead of failing 400
  const delayedMatch = findIdempotentRegistrationMatch({
    existing,
    newWorker: {
      id: 'WRK-2026-4015',
      createdAt: '2026-12-16T10:15:00.000Z',
      hr: { fullName: 'GAURAV KUMAR', idProofRef: '9988 7766 5544' }
    },
    isOutboxRetry: true,
    recentMap: new Map()
  });
  assert.equal(delayedMatch?.id, 'WRK-2026-4016');

  const cleaned = mergeFallbackWorkerRecord(null, {
    id: 'WRK-2026-4016',
    stage: 2,
    _pendingLocalSync: true,
    _outboxQueueId: 'REGISTER_HR:WRK-2026-4016',
    _outboxError: 'Waiting for server sync'
  }, false);
  assert.equal('_pendingLocalSync' in cleaned, false);
  assert.equal('_outboxQueueId' in cleaned, false);
  assert.equal('_outboxError' in cleaned, false);
});

test('mapWorkerSqlRow preserves archived UNFIT medical history when active vitals are cleared for Stage 2 re-test and fabricDb has SQL/read-race locks', () => {
  const archivedHistory = [
    {
      fitnessStatus: 'UNFIT',
      examinerName: 'Dr. Rao',
      remarks: 'High BP',
      examinedAt: '2026-12-10T09:00:00.000Z',
      archivedAt: '2026-12-16T14:00:00.000Z'
    }
  ];

  // Even when bloodGroup, fitnessStatus, and examinerName are blank after requeue, medical.history must be retained
  const requeued = mapWorkerSqlRow({
    id: 'WRK-2026-3999',
    assignedWorkerId: 'MLM20127030999',
    stage: 2,
    status: 'IN_PROGRESS',
    fullName: 'TEST WORKER',
    contractorName: 'ABC',
    trade: 'FITTER',
    mobileNumber: '9876543210',
    bloodGroup: '',
    fitnessStatus: '',
    examinerName: '',
    medicalHistoryJson: JSON.stringify(archivedHistory),
    createdAt: '2026-12-10T08:00:00.000Z',
    updatedAt: '2026-12-16T14:00:00.000Z'
  });
  assert.ok(requeued.medical);
  assert.equal(requeued.medical.fitnessStatus, '');
  assert.equal(requeued.medical.history.length, 1);
  assert.equal(requeued.medical.history[0].fitnessStatus, 'UNFIT');
  assert.deepEqual(resolveEffectiveStageAndStatus(requeued), { stage: 2, status: 'IN_PROGRESS', completedAt: null });

  // Edge case: still FLAGGED (-1) if active fitnessStatus remains UNFIT
  const flagged = mapWorkerSqlRow({
    id: 'WRK-2026-3998',
    stage: 2,
    status: 'IN_PROGRESS',
    fullName: 'UNFIT WORKER',
    fitnessStatus: 'UNFIT'
  });
  assert.deepEqual(resolveEffectiveStageAndStatus(flagged), { stage: -1, status: 'FLAGGED', completedAt: null });

  // Verify SQL lock, transaction boundaries, and dbGetAllWorkers stale-read race guard in server/fabricDb.js
  const fabricDbSource = fs.readFileSync(path.join(process.cwd(), 'server', 'fabricDb.js'), 'utf8');
  assert.match(fabricDbSource, /withWorkerSqlWriteLock\(/);
  assert.match(fabricDbSource, /WITH \(UPDLOCK, HOLDLOCK\)/);
  assert.match(fabricDbSource, /workersLastMutationAt\s*>\s*readStartedAt/);
  assert.match(fabricDbSource, /isStrictlyNewerLocal/);
});
