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

test('cwmsService maps worker address and never falls back to hardcoded passwords', () => {
  assert.equal(getSiteCredentials('5500'), null);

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
