import test from 'node:test';
import assert from 'node:assert/strict';
import { validateHRStep, generateEmployeeId } from '../src/services/validationService.js';
import { buildCwmsEmployeePayload, validateWorkerForCwms, getSiteCredentials } from '../server/cwmsService.js';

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
