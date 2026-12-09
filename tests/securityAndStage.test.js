import test from 'node:test';
import assert from 'node:assert/strict';

process.env.VITEST = 'true';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_jwt_secret_key_for_unit_suite_at_least_32_chars';

const {
  isWorkerVisibleToUser,
  sanitizeWorkerForRole,
  isSafePhotoDataUrl,
  validateClinicalVitals,
  computeStageTransition,
  resolvePortalUrl,
  resolveJwtSecret
} = await import('../server/server.js');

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
