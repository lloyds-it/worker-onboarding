import test from 'node:test';
import assert from 'node:assert/strict';
import { validateHRStep, generateEmployeeId, resolveAutoWorkingLocation } from '../src/services/validationService.js';
import { buildCwmsEmployeePayload, validateWorkerForCwms, getSiteCredentials } from '../server/cwmsService.js';
import { filterWorkersByDateRange, filterRecordsByDateRange } from '../src/services/dateFilterUtils.js';
import {
  findMatchingServerWorkerForOutboxItem,
  computeNextOutboxRetryAt,
  isOutboxItemRelevantToRole,
  stripTransientOutboxFields
} from '../src/services/outboxService.js';
import { buildWorkerQrPayload } from '../src/services/qrService.js';
import { buildZipBytes, computeCrc32 } from '../src/services/zipExport.js';
import {
  getWorkerEmployeeIds,
  doesWorkerMatchEmployeeId,
  doesWorkerMatchSearch,
  getMatchedPreviousEmployeeId,
  searchAndRankWorkers
} from '../src/services/workerSearchUtils.js';

test('generateEmployeeId increments sequence per contractor + location prefix', () => {
  const workers = [
    { id: 'WRK-1', assignedWorkerId: 'CTR150001' },
    { id: 'WRK-2', assignedWorkerId: 'CTR150009' }
  ];
  assert.equal(generateEmployeeId(workers, 'ctr', '15'), 'CTR150010');
});

test('validateHRStep accepts formatted unique Aadhaar and blocks duplicates or invalid lengths', () => {
  const existing = [{ id: 'WRK-1', assignedWorkerId: 'LME-2026-1001', hr: { idProofRef: '123456789012', fullName: 'Existing Worker' } }];

  const validRes = validateHRStep(
    {
      fullName: 'Ramesh Verma',
      idProofType: 'Aadhaar',
      idProofRef: '9988 7766 5544',
      contractorName: 'ABC Infra',
      trade: 'Welder',
      declarationAccepted: true
    },
    { existingWorkers: existing }
  );
  assert.equal(validRes.isValid, true);

  // Edge case failure: normalized Aadhaar collision with spaces
  const dupRes = validateHRStep(
    {
      fullName: 'Another Person',
      idProofType: 'Aadhaar',
      idProofRef: '1234-5678-9012',
      contractorName: 'ABC Infra',
      trade: 'Welder',
      declarationAccepted: true
    },
    { existingWorkers: existing }
  );
  assert.equal(dupRes.isValid, false);
  assert.match(dupRes.errors.idProofRef, /Duplicate ID/i);

  // Edge case failure: short Aadhaar
  const badLen = validateHRStep(
    { fullName: 'Short ID', idProofType: 'Aadhaar', idProofRef: '12345', declarationAccepted: true },
    { existingWorkers: [] }
  );
  assert.equal(badLen.isValid, false);
  assert.match(badLen.errors.idProofRef, /12 digits/i);
});

test('cwmsService maps worker address, supports all-site env credentials, and never hardcodes passwords', () => {
  const savedKeys = Object.keys(process.env).filter(k => k.startsWith('CWMS_'));
  const snapshot = Object.fromEntries(savedKeys.map(k => [k, process.env[k]]));
  for (const k of savedKeys) delete process.env[k];

  try {
    assert.equal(getSiteCredentials('5500'), null);
    assert.equal(getSiteCredentials('2050'), null);

    process.env.CWMS_USER = 'admin';
    process.env.CWMS_PASS = 'test-global-secret';
    assert.deepEqual(getSiteCredentials('2050'), { userid: 'admin', password: 'test-global-secret' });
    assert.deepEqual(getSiteCredentials('5500'), { userid: 'admin', password: 'test-global-secret' });

    process.env.CWMS_USER_2050 = 'site2050user';
    process.env.CWMS_PASS_2050 = 'site2050pass';
    assert.deepEqual(getSiteCredentials('2050'), { userid: 'site2050user', password: 'site2050pass' });
    assert.deepEqual(getSiteCredentials('2207'), { userid: 'admin', password: 'test-global-secret' });
    assert.equal(getSiteCredentials(''), null);
  } finally {
    for (const k of Object.keys(process.env).filter(k => k.startsWith('CWMS_'))) delete process.env[k];
    Object.assign(process.env, snapshot);
  }

  const worker = {
    assignedWorkerId: 'EMP001',
    hr: {
      contractorCode: 'C001',
      fullName: 'Sunil Patil',
      cwmsSite: '5500',
      deptCode: 'D01',
      designationCode: 'DG1',
      categoryCode: 'CAT1',
      divisionCode: 'DIV1',
      mobileNumber: '9876543210',
      dob: '1995-04-12',
      idProofRef: '998877665544',
      address: 'Hedri Camp Block A',
      workingLocation: 'Hedri SMS'
    },
    medical: { bloodGroup: 'B+', heightCm: 170, weightKg: 65 }
  };

  assert.deepEqual(validateWorkerForCwms(worker), []);
  const payload = buildCwmsEmployeePayload(worker, { userId: 'test-api', siteCode: '5500' });
  assert.equal(payload.present_address1, 'Hedri Camp Block A');
  assert.equal(payload.permanent_address1, 'Hedri Camp Block A');
  assert.equal(payload.present_city, 'Hedri SMS');
});

test('filterWorkersByDateRange and filterRecordsByDateRange filter accurately by CREATED, STAGE, and UPDATED dates', () => {
  const sample = [
    {
      id: 'W1',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-10T06:00:00.000Z',
      medical: { examinedAt: '2026-12-09T09:00:00.000Z' }
    },
    {
      id: 'W2',
      createdAt: '2026-12-10T04:00:00.000Z',
      updatedAt: '2026-12-10T05:00:00.000Z',
      safety: { safetyDate: '2026-12-10' }
    }
  ];

  assert.deepEqual(
    filterWorkersByDateRange(sample, '2026-12-10', '2026-12-10').map(w => w.id),
    ['W2']
  );
  assert.deepEqual(
    filterWorkersByDateRange(sample, '2026-12-09', '2026-12-09', { dateBasis: 'STAGE', role: 'MEDICAL' }).map(w => w.id),
    ['W1']
  );
  assert.deepEqual(
    filterWorkersByDateRange(sample, '2026-12-10', '2026-12-10', { dateBasis: 'STAGE', role: 'SAFETY' }).map(w => w.id),
    ['W2']
  );
  assert.deepEqual(
    filterWorkersByDateRange(sample, '2026-12-10', '2026-12-10', { dateBasis: 'UPDATED' }).map(w => w.id),
    ['W1', 'W2']
  );
  assert.deepEqual(
    filterRecordsByDateRange([{ id: 'L1', timestamp: '2026-12-08T12:00:00Z' }, { id: 'L2', timestamp: '2026-12-10T08:00:00Z' }], '2026-12-10', '2026-12-10').map(r => r.id),
    ['L2']
  );
  assert.deepEqual(
    filterRecordsByDateRange([{ id: 'TR1', transferredAt: '2026-12-15T09:16:40Z' }], '', '', r => r.transferredAt).map(r => r.id),
    ['TR1']
  );
  assert.deepEqual(
    filterRecordsByDateRange([{ id: 'TR1', transferredAt: '2026-12-15T09:16:40Z' }], '2026-12-15', '2026-12-15', r => r.transferredAt).map(r => r.id),
    ['TR1']
  );
});

test('outbox reconciliation matches server-confirmed registrations and computes exponential retry backoff', () => {
  const remoteWorkers = [
    {
      id: 'WRK-2026-2848',
      assignedWorkerId: 'MLM20807030026',
      stage: 3,
      hr: { fullName: 'SANJAY SINGH', idProofRef: '455622854672', clientSubmissionId: 'sub-999' }
    },
    {
      id: 'WRK-2026-2849',
      stage: 2,
      _pendingLocalSync: true,
      hr: { fullName: 'LOCAL ONLY', idProofRef: '111122223333' }
    }
  ];

  // Reallocated ID on server still reconciles cleanly by clientSubmissionId or normalized Aadhaar + Name
  const matchedBySub = findMatchingServerWorkerForOutboxItem(remoteWorkers, {
    kind: 'REGISTER_HR',
    workerId: 'WRK-2026-2847',
    stepPayload: { id: 'WRK-2026-2847', hr: { fullName: 'SANJAY SINGH', idProofRef: '4556 2285 4672', clientSubmissionId: 'sub-999' } }
  });
  assert.equal(matchedBySub?.id, 'WRK-2026-2848');

  const notMatchedPending = findMatchingServerWorkerForOutboxItem(remoteWorkers, {
    kind: 'REGISTER_HR',
    workerId: 'WRK-2026-2849',
    stepPayload: { id: 'WRK-2026-2849', hr: { fullName: 'LOCAL ONLY', idProofRef: '111122223333' } }
  });
  assert.equal(notMatchedPending, null);

  assert.equal(computeNextOutboxRetryAt(1, 1000), 16000);
  assert.equal(computeNextOutboxRetryAt(2, 1000), 31000);
  assert.equal(computeNextOutboxRetryAt(3, 1000), 61000);
  assert.equal(computeNextOutboxRetryAt(6, 1000), 121000);
});

test('buildWorkerQrPayload outputs employee details only (no portal URLs) and includes Skilled, Division, and Bed No', () => {
  const qrText = buildWorkerQrPayload({
    id: 'WRK-2026-009',
    assignedWorkerId: 'MLM150009',
    status: 'COMPLETED',
    hr: {
      fullName: 'VIJAY SAHNI',
      contractorName: 'VISHAL CONSTRUCTION',
      contractorCode: 'VCON',
      trade: 'MASON',
      divisionCode: '604',
      address: 'GHUGGUS',
      mobileNumber: '9876543210'
    },
    camp: {
      campName: 'GD 4',
      blockNumber: 'BLOCK A',
      roomNumber: '12',
      bedNumber: 'B-04'
    }
  });

  assert.doesNotMatch(qrText, /https?:\/\//i);
  assert.doesNotMatch(qrText, /^Link:/im);
  assert.match(qrText, /Emp ID:\s*MLM150009/);
  assert.match(qrText, /Name:\s*VIJAY SAHNI/);
  assert.match(qrText, /Category:\s*SKILLED/);
  assert.match(qrText, /Division:\s*Garotary/i);
  assert.match(qrText, /Bed No:\s*B-04/);
});

test('buildZipBytes packages multiple worker photos into valid PKZIP archive with unique filenames', () => {
  const sampleB64 = Buffer.from('fake-jpeg-bytes').toString('base64');
  const zipBytes = buildZipBytes([
    { name: 'EMP001_VIJAY_SAHNI', dataUrl: `data:image/jpeg;base64,${sampleB64}` },
    { name: 'EMP001_VIJAY_SAHNI', dataUrl: `data:image/jpeg;base64,${sampleB64}` }
  ]);
  const view = new DataView(zipBytes.buffer);
  assert.equal(view.getUint32(0, true), 0x04034b50); // Local file header signature PK\x03\x04
  assert.equal(view.getUint32(zipBytes.length - 22, true), 0x06054b50); // End of central directory
  assert.equal(view.getUint16(zipBytes.length - 14, true), 2); // 2 entries packed

  const text = Buffer.from(zipBytes).toString('utf8');
  assert.ok(text.includes('EMP001_VIJAY_SAHNI.jpg'));
  assert.ok(text.includes('EMP001_VIJAY_SAHNI_2.jpg'));
  assert.equal(view.getUint32(14, true), computeCrc32(Buffer.from('fake-jpeg-bytes')));
});

test('resolveAutoWorkingLocation prioritizes selected Division, then CWMS Site, then Contractor Location', () => {
  const divisions = [{ value: '608', label: 'MALLAMPAHADI' }, { value: '604', label: 'Garotary' }];
  const sites = [{ value: '2050', label: 'Mallampahadi / MP Site (2050)' }, { value: '5500', label: 'Hedri Plant (5500)' }];

  // Selected Division 608 overrides generic contractor locationName
  assert.equal(
    resolveAutoWorkingLocation({
      divisionCode: '608',
      cwmsSite: '2050',
      locationName: 'BHQ MALLAMPAHADI',
      cwmsDivisions: divisions,
      cwmsSites: sites
    }),
    'MALLAMPAHADI'
  );

  // Without division, selected CWMS site resolves clean site name without trailing numeric code
  assert.equal(
    resolveAutoWorkingLocation({
      divisionCode: '',
      cwmsSite: '2050',
      locationName: 'Garotary',
      cwmsDivisions: divisions,
      cwmsSites: sites
    }),
    'MALLAMPAHADI / MP SITE'
  );

  // Without division or site, uses contractor locationName
  assert.equal(
    resolveAutoWorkingLocation({
      divisionCode: '',
      cwmsSite: '',
      locationName: 'BHQ MALLAMPAHADI',
      cwmsDivisions: divisions,
      cwmsSites: sites
    }),
    'BHQ MALLAMPAHADI'
  );
});

test('workerSearchUtils matches current, CWMS, system, and historical transfer Employee IDs and ranks exact matches first', () => {
  const transferredWorker = {
    id: 'WRK-2026-101',
    assignedWorkerId: 'NEWC150025',
    it: { cwmsEmpCode: 'CWMS9981' },
    transferHistory: [
      { previousEmployeeId: 'OLDC150009', newEmployeeId: 'NEWC150025' }
    ],
    hr: { fullName: 'Raju Kumar', mobileNumber: '9876543210', contractorName: 'New Vendor' }
  };
  const prefixWorker = {
    id: 'WRK-2026-102',
    assignedWorkerId: 'OLDC1500091',
    hr: { fullName: 'Prefix Candidate', contractorName: 'Old Vendor' }
  };
  const unrelatedWorker = {
    id: 'WRK-2026-103',
    assignedWorkerId: 'XYZ150003',
    hr: { fullName: 'Other Worker', contractorName: 'Third Vendor' }
  };

  const allIds = getWorkerEmployeeIds(transferredWorker);
  assert.deepEqual(allIds, ['NEWC150025', 'WRK-2026-101', 'CWMS9981', 'OLDC150009']);

  // Space- and case-insensitive Employee ID match + CWMS code + historical ID match
  assert.equal(doesWorkerMatchEmployeeId(transferredWorker, 'newc 150025'), true);
  assert.equal(doesWorkerMatchEmployeeId(transferredWorker, 'cwms9981'), true);
  assert.equal(doesWorkerMatchEmployeeId(transferredWorker, 'OLDC150009'), true);
  assert.equal(doesWorkerMatchEmployeeId(transferredWorker, 'NOTFOUND999'), false);
  assert.equal(getMatchedPreviousEmployeeId(transferredWorker, 'OLDC150009'), 'OLDC150009');
  assert.equal(getMatchedPreviousEmployeeId(transferredWorker, 'NEWC150025'), '');

  // Ranking puts exact match (historical or current) ahead of longer prefix ID
  const ranked = searchAndRankWorkers([prefixWorker, unrelatedWorker, transferredWorker], 'oldc150009');
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].id, 'WRK-2026-101');
  assert.equal(ranked[1].id, 'WRK-2026-102');

  // Empty search does not filter out records
  assert.equal(doesWorkerMatchSearch(unrelatedWorker, ''), true);
});

test('outboxService reconciles UPDATE_HR progress, scopes retries by role, and strips transient flags', () => {
  const remoteWorkers = [
    {
      id: 'WRK-2026-1953',
      assignedWorkerId: 'MLM20907030023',
      stage: 5,
      updatedAt: '2026-12-16T06:44:01.318Z',
      hr: { fullName: 'Sunil Mahto', mobileNumber: '8234483420', contractorCode: 'MLM2090', trade: 'HELPER', address: 'Raini' }
    },
    {
      id: 'WRK-2026-4020',
      assignedWorkerId: 'MLM20907030099',
      stage: 2,
      updatedAt: '2026-12-16T12:00:00.000Z',
      hr: { fullName: 'Old Name', mobileNumber: '9999999999', contractorCode: 'MLM2090', trade: 'MASON', address: 'Old Addr' }
    }
  ];

  // UPDATE_HR is cleared once worker has progressed past HR (even if server updatedAt is older) or updatedAt >= snapshot
  const matchedProgressed = findMatchingServerWorkerForOutboxItem(remoteWorkers, {
    kind: 'UPDATE_HR',
    workerId: 'WRK-2026-1953',
    workerSnapshot: {
      id: 'WRK-2026-1953',
      stage: 2,
      updatedAt: '2026-12-16T13:35:00.000Z',
      hr: { fullName: 'Sunil Mahto' }
    }
  });
  assert.equal(matchedProgressed?.id, 'WRK-2026-1953');

  // Unsynced newer local edit on a Stage-2 worker stays queued until server reflects the update
  const pendingNewEdit = findMatchingServerWorkerForOutboxItem(remoteWorkers, {
    kind: 'UPDATE_HR',
    workerId: 'WRK-2026-4020',
    workerSnapshot: {
      id: 'WRK-2026-4020',
      assignedWorkerId: 'MLM20907030099',
      stage: 2,
      updatedAt: '2026-12-16T12:05:00.000Z',
      hr: { fullName: 'New Name', mobileNumber: '9999999999', contractorCode: 'MLM2090', trade: 'MASON', address: 'New Addr' }
    }
  });
  assert.equal(pendingNewEdit, null);

  // Role relevance prevents Medical/IT sessions from spamming HR outbox retries (403 storm)
  const hrQueueItem = {
    kind: 'REGISTER_HR',
    workerId: 'WRK-2026-5000',
    actorRole: 'HR',
    workerSnapshot: { id: 'WRK-2026-5000', stage: 2, hr: {} }
  };
  assert.equal(isOutboxItemRelevantToRole(hrQueueItem, 'HR'), true);
  assert.equal(isOutboxItemRelevantToRole(hrQueueItem, 'ADMIN'), true);
  assert.equal(isOutboxItemRelevantToRole(hrQueueItem, 'MEDICAL'), false);
  assert.equal(isOutboxItemRelevantToRole(hrQueueItem, 'IT'), false);

  const cleaned = stripTransientOutboxFields({
    id: 'WRK-2026-5000',
    stage: 2,
    _pendingLocalSync: true,
    _outboxQueueId: 'REGISTER_HR:WRK-2026-5000',
    _outboxError: 'timeout',
    _fabricPendingSync: true
  });
  assert.deepEqual(cleaned, { id: 'WRK-2026-5000', stage: 2 });
});
