import React, { useState, useRef, useMemo, useEffect } from 'react';
import { User, Briefcase, Phone, AlertCircle, CheckCircle2, MapPin, Wrench, RefreshCw, BadgeCheck, ArrowLeft } from 'lucide-react';
import { ID_TYPES } from '../../types/constants';
import {
  CWMS_SITES,
  CWMS_CATEGORIES,
  CWMS_DEPTS,
  CWMS_DIVISIONS,
  CWMS_DESIGNATIONS,
  resolveCwmsSiteFromLocation,
  resolveCwmsCategorySkilled,
  resolveCwmsDeptFromContractor
} from '../../types/cwmsMasters';
import { validateHRStep, normalizeGovId, calculateAge, generateEmployeeId, resolveAutoWorkingLocation, DEFAULT_LOCATION_CODE } from '../../services/validationService';
import { useWorkers } from '../../context/WorkerContext';
import { WorkerPhotoUpload } from '../common/WorkerPhotoUpload';
import { AadhaarDocUpload } from '../common/AadhaarDocUpload';
import { SubmittedHrSummary } from './SubmittedHrSummary';
import { SearchableSelect } from '../common/SearchableSelect';
import { saveHrFormDraft, loadHrFormDraft, clearHrFormDraft } from '../../services/outboxService';
import { useSubmitGuard } from '../../hooks/useSubmitGuard';

export const Step1HR = ({ initialData, onSave, isReadOnly, submitLabel = null, onContinueInBackground = null }) => {
  const { workers = [], contractors = [], locations = [], dropdownMasters = {}, ensureWorkerAadhaarDoc } = useWorkers();

  const idTypeOptions = useMemo(() => {
    const base = Array.isArray(dropdownMasters?.idTypes) && dropdownMasters.idTypes.length > 0 ? dropdownMasters.idTypes : ID_TYPES;
    return initialData?.idProofType && !base.includes(initialData.idProofType) ? [...base, initialData.idProofType] : base;
  }, [dropdownMasters, initialData]);

  const genderOptions = useMemo(() => {
    const base = Array.isArray(dropdownMasters?.genders) && dropdownMasters.genders.length > 0
      ? dropdownMasters.genders
      : [{ value: 'M', label: 'Male (M)' }, { value: 'F', label: 'Female (F)' }, { value: 'O', label: 'Other (O)' }];
    return initialData?.gender && !base.some(g => g.value === initialData.gender)
      ? [...base, { value: initialData.gender, label: initialData.gender }]
      : base;
  }, [dropdownMasters, initialData]);

  const cwmsSiteOptions = useMemo(() => {
    const base = Array.isArray(dropdownMasters?.cwmsSites) && dropdownMasters.cwmsSites.length > 0
      ? dropdownMasters.cwmsSites
      : CWMS_SITES;
    return initialData?.cwmsSite && !base.some(s => String(s.value) === String(initialData.cwmsSite))
      ? [...base, { value: initialData.cwmsSite, label: initialData.cwmsSite }]
      : base;
  }, [dropdownMasters, initialData]);

  const cwmsCategoryOptions = useMemo(() => (
    Array.isArray(dropdownMasters?.cwmsCategories) && dropdownMasters.cwmsCategories.length > 0
      ? dropdownMasters.cwmsCategories
      : CWMS_CATEGORIES
  ), [dropdownMasters]);

  const cwmsDeptOptions = useMemo(() => (
    Array.isArray(dropdownMasters?.cwmsDepts) && dropdownMasters.cwmsDepts.length > 0
      ? dropdownMasters.cwmsDepts
      : CWMS_DEPTS
  ), [dropdownMasters]);

  const cwmsDivisionOptions = useMemo(() => {
    const base = Array.isArray(dropdownMasters?.cwmsDivisions) && dropdownMasters.cwmsDivisions.length > 0
      ? dropdownMasters.cwmsDivisions
      : CWMS_DIVISIONS;
    return initialData?.divisionCode && !base.some(d => String(d.value) === String(initialData.divisionCode))
      ? [...base, { value: initialData.divisionCode, label: initialData.divisionCode }]
      : base;
  }, [dropdownMasters, initialData]);

  const cwmsDesignationOptions = useMemo(() => {
    const base = Array.isArray(dropdownMasters?.cwmsDesignations) && dropdownMasters.cwmsDesignations.length > 0
      ? dropdownMasters.cwmsDesignations
      : CWMS_DESIGNATIONS;
    return initialData?.designationCode && !base.some(d => String(d.value) === String(initialData.designationCode))
      ? [...base, { value: initialData.designationCode, label: initialData.trade || initialData.designationCode }]
      : base;
  }, [dropdownMasters, initialData]);

  const availableLocations = useMemo(() => {
    const activeLocs = (locations || []).filter(l => l && l.locationCode && l.status !== 'INACTIVE');
    const code = initialData?.locationCode;
    if (code && !activeLocs.some(l => l.locationCode === code)) {
      return [
        ...activeLocs,
        {
          id: `LOC-LEGACY-${code}`,
          locationCode: code,
          locationName: initialData?.locationName || `Location ${code}`,
          status: 'ACTIVE'
        }
      ];
    }
    return activeLocs;
  }, [locations, initialData]);

  const resolveLocationName = (locCode, fallbackName = '') => {
    const matched = availableLocations.find(l => l.locationCode === locCode);
    return matched?.locationName || fallbackName || '';
  };

  const availableContractors = useMemo(() => {
    const active = contractors.filter(c => c && c.companyName && c.status === 'ACTIVE');
    if (
      initialData?.contractorName &&
      !active.some(c => c.companyName === initialData.contractorName)
    ) {
      return [
        ...active,
        {
          id: 'LEGACY',
          companyName: initialData.contractorName,
          contractorCode: initialData.contractorCode || '',
          locationCode: initialData.locationCode || DEFAULT_LOCATION_CODE,
          locationName: initialData.locationName || '',
          licenseNo: initialData.contractorLicense || ''
        }
      ];
    }
    return active;
  }, [contractors, initialData]);

  const initialContractor = availableContractors[0];

  const [isIdManuallyEdited, setIsIdManuallyEdited] = useState(Boolean(initialData?.assignedWorkerId));
  const [isEmergencySynced, setIsEmergencySynced] = useState(() => {
    if (!initialData) return true;
    const mob = (initialData.mobileNumber || '').trim();
    const em = (initialData.emergencyMobile || '').trim();
    return !em || em === mob;
  });

  const buildInitialForm = (data) => {
    const matchedCtr = (data?.contractorName && availableContractors.find(c => c.companyName === data.contractorName)) || initialContractor;
    const code = data?.contractorCode || matchedCtr?.contractorCode || '';
    const loc = data?.locationCode || matchedCtr?.locationCode || availableLocations[0]?.locationCode || DEFAULT_LOCATION_CODE;
    const locName = data?.locationName || resolveLocationName(loc, matchedCtr?.locationName || '');
    const mob = data?.mobileNumber || '';
    const resolvedSite = data?.cwmsSite || resolveCwmsSiteFromLocation(loc, locName, '');
    const defaultCategory = data?.categoryCode || resolveCwmsCategorySkilled(resolvedSite, cwmsCategoryOptions);
    const defaultDept = data?.deptCode || resolveCwmsDeptFromContractor(matchedCtr?.department || '', resolvedSite, cwmsDeptOptions);
    const autoWorkLoc = resolveAutoWorkingLocation({
      divisionCode: data?.divisionCode || '',
      cwmsSite: data?.cwmsSite || '',
      locationName: locName,
      cwmsDivisions: cwmsDivisionOptions,
      cwmsSites: cwmsSiteOptions
    });
    return {
      assignedWorkerId: data?.assignedWorkerId || generateEmployeeId(workers, code, loc),
      tokenNumber: data?.tokenNumber || '',
      fullName: data?.fullName || '',
      fatherHusbandName: data?.fatherHusbandName || '',
      dob: data?.dob || '',
      age: data?.age || (data?.dob ? calculateAge(data.dob) : ''),
      gender: data?.gender || genderOptions[0]?.value || 'M',
      mobileNumber: mob,
      idProofType: data?.idProofType || idTypeOptions[0] || ID_TYPES[0],
      idProofRef: data?.idProofRef || '',
      contractorName: data?.contractorName || matchedCtr?.companyName || '',
      contractorCode: code,
      contractorDepartment: data?.contractorDepartment || matchedCtr?.department || '',
      locationCode: loc,
      locationName: locName,
      contractorLicense: data?.contractorLicense || matchedCtr?.licenseNo || '',
      trade: data?.trade || '',
      photo: data?.photo || '',
      aadhaarCardUrl: data?.aadhaarCardUrl || '',
      aadhaarCardName: data?.aadhaarCardName || '',
      hasAadhaarDoc: Boolean(data?.aadhaarCardUrl || data?.hasAadhaarDoc),
      clearAadhaarDoc: false,
      address: data?.address || '',
      workingLocation: data?.workingLocation || autoWorkLoc,
      workingLocationCustom: Boolean(data?.workingLocationCustom),
      activity: data?.activity || (data?.trade ? `${data.trade} & Plant Operations` : 'Plant Operations'),
      emergencyPerson: data?.emergencyPerson || '',
      emergencyRelationship: data?.emergencyRelationship || '',
      emergencyMobile: data?.emergencyMobile || mob,
      formLanguage: data?.formLanguage || 'EN_HI',
      cwmsSite: resolvedSite,
      categoryCode: defaultCategory,
      deptCode: defaultDept,
      divisionCode: data?.divisionCode || '',
      designationCode: data?.designationCode || '',
      areaCode: data?.areaCode || '601',
      esicNo: data?.esicNo || '',
      uanNo: data?.uanNo || '',
      functionCode: data?.functionCode || '',
      leaveGroup: data?.leaveGroup || '',
      emailId: data?.emailId || '',
      declarationAccepted: true
    };
  };

  const [formData, setFormData] = useState(() => buildInitialForm(initialData));

  const [errors, setErrors] = useState({});
  const [isReviewing, setIsReviewing] = useState(false);
  const formCardRef = useRef(null);
  const {
    isSubmitting,
    elapsedSeconds,
    isMountedRef,
    activeRunIdRef,
    startSubmit,
    finishSubmit,
    cancelSubmitUi
  } = useSubmitGuard({ maxLockMs: 38000 });
  const [hasRestoredDraft, setHasRestoredDraft] = useState(false);
  const isDirtyRef = useRef(false);
  const lastInitialJsonRef = useRef(JSON.stringify(initialData || null));

  // Restore any unsaved new-registration draft (protects against tab closes, timeouts, or refreshes)
  useEffect(() => {
    if (initialData || isReadOnly) return;
    let cancelled = false;
    loadHrFormDraft().then(draft => {
      if (cancelled || !draft?.formData || isDirtyRef.current) return;
      const df = draft.formData;
      const hasMeaningfulContent = Boolean(df.fullName || df.idProofRef || df.mobileNumber || df.photo || df.aadhaarCardUrl);
      if (!hasMeaningfulContent) return;
      isDirtyRef.current = true;
      setHasRestoredDraft(true);
      setFormData(prev => ({
        ...prev,
        ...df,
        workingLocation: df.workingLocationCustom
          ? df.workingLocation
          : resolveAutoWorkingLocation({
              divisionCode: df.divisionCode ?? prev.divisionCode,
              cwmsSite: df.cwmsSite ?? prev.cwmsSite,
              locationName: df.locationName ?? prev.locationName,
              cwmsDivisions: cwmsDivisionOptions,
              cwmsSites: cwmsSiteOptions
            }),
        assignedWorkerId: prev.assignedWorkerId || df.assignedWorkerId
      }));
    }).catch(() => { });
    return () => { cancelled = true; };
  }, [initialData, isReadOnly]);

  // Debounced auto-save of in-progress HR registration form
  useEffect(() => {
    if (initialData || isReadOnly || !isDirtyRef.current) return undefined;
    const timer = setTimeout(() => {
      void saveHrFormDraft(formData);
    }, 500);
    return () => clearTimeout(timer);
  }, [formData, initialData, isReadOnly]);

  useEffect(() => {
    const serialized = JSON.stringify(initialData || null);
    if (serialized === lastInitialJsonRef.current) return;
    lastInitialJsonRef.current = serialized;
    if (isDirtyRef.current) return;
    if (initialData) {
      setIsIdManuallyEdited(Boolean(initialData?.assignedWorkerId));
      const mob = (initialData.mobileNumber || '').trim();
      const em = (initialData.emergencyMobile || '').trim();
      setIsEmergencySynced(!em || em === mob);
      setFormData(buildInitialForm(initialData));
      setErrors({});
      setIsReviewing(false);
    }
  }, [initialData]);

  // Keep selected contractor & auto-generated Employee Code synced with live Contractor & Location Masters
  useEffect(() => {
    if (initialData) return;
    setFormData(prev => {
      if (isDirtyRef.current && prev.contractorName) return prev;
      const matched = (prev.contractorName && availableContractors.find(c => c.companyName === prev.contractorName)) || availableContractors[0];
      if (!matched) return prev;

      const nextName = matched.companyName || '';
      const nextCode = matched.contractorCode || '';
      const nextLicense = matched.licenseNo || '';
      const nextCtrDept = matched.department || '';
      const nextLocation = prev.contractorName === nextName && prev.locationCode
        ? prev.locationCode
        : (matched.locationCode || availableLocations[0]?.locationCode || DEFAULT_LOCATION_CODE);
      const nextLocationName = resolveLocationName(nextLocation, matched.locationName || '');
      const nextSite = prev.cwmsSite || resolveCwmsSiteFromLocation(nextLocation, nextLocationName, '');
      const nextCategory = prev.categoryCode || resolveCwmsCategorySkilled(nextSite, cwmsCategoryOptions);
      const nextDept = prev.deptCode || resolveCwmsDeptFromContractor(nextCtrDept, nextSite, cwmsDeptOptions);
      const nextEmployeeId = !isIdManuallyEdited
        ? generateEmployeeId(workers, nextCode, nextLocation)
        : prev.assignedWorkerId;
      const nextWorkingLocation = !prev.workingLocationCustom
        ? resolveAutoWorkingLocation({
            divisionCode: prev.divisionCode,
            cwmsSite: '',
            locationName: nextLocationName,
            cwmsDivisions: cwmsDivisionOptions,
            cwmsSites: cwmsSiteOptions
          })
        : prev.workingLocation;

      if (
        prev.contractorName === nextName &&
        prev.contractorCode === nextCode &&
        prev.contractorDepartment === nextCtrDept &&
        prev.contractorLicense === nextLicense &&
        prev.locationCode === nextLocation &&
        prev.locationName === nextLocationName &&
        prev.cwmsSite === nextSite &&
        prev.categoryCode === nextCategory &&
        prev.deptCode === nextDept &&
        prev.workingLocation === nextWorkingLocation &&
        prev.assignedWorkerId === nextEmployeeId
      ) {
        return prev;
      }

      return {
        ...prev,
        contractorName: nextName,
        contractorCode: nextCode,
        contractorDepartment: nextCtrDept,
        contractorLicense: nextLicense,
        locationCode: nextLocation,
        locationName: nextLocationName,
        cwmsSite: nextSite,
        categoryCode: nextCategory,
        deptCode: nextDept,
        workingLocation: nextWorkingLocation,
        assignedWorkerId: nextEmployeeId
      };
    });
  }, [availableContractors, availableLocations, initialData, isIdManuallyEdited, cwmsDivisionOptions, cwmsSiteOptions, workers]);

  const UPPERCASE_HR_FIELDS = new Set([
    'assignedWorkerId',
    'locationCode',
    'locationName',
    'tokenNumber',
    'fullName',
    'fatherHusbandName',
    'idProofRef',
    'contractorCode',
    'contractorLicense',
    'trade',
    'address',
    'workingLocation',
    'activity',
    'emergencyPerson',
    'emergencyRelationship',
    'esicNo',
    'uanNo',
    'functionCode',
    'leaveGroup'
  ]);

  const handleChange = (field, value) => {
    if (isReadOnly) return;
    isDirtyRef.current = true;
    const normalizedValue = (typeof value === 'string' && UPPERCASE_HR_FIELDS.has(field))
      ? value.toUpperCase()
      : value;

    setFormData(prev => {
      const next = { ...prev, [field]: normalizedValue };
      if (field === 'dob') {
        next.age = calculateAge(value);
      }
      if (field === 'assignedWorkerId') {
        setIsIdManuallyEdited(true);
      }
      if (field === 'mobileNumber' && isEmergencySynced) {
        next.emergencyMobile = normalizedValue;
      }
      if (field === 'emergencyMobile') {
        if (!normalizedValue) {
          setIsEmergencySynced(true);
          next.emergencyMobile = prev.mobileNumber;
        } else {
          setIsEmergencySynced(normalizedValue === prev.mobileNumber);
        }
      }
      if (field === 'workingLocation') {
        next.workingLocationCustom = Boolean(String(normalizedValue || '').trim());
      }
      if (field === 'contractorName') {
        const match = availableContractors.find(c => c.companyName === value);
        next.contractorCode = match ? (match.contractorCode || '') : '';
        next.contractorDepartment = match ? (match.department || '') : '';
        next.contractorLicense = match ? (match.licenseNo || '') : '';
        next.locationCode = match ? (match.locationCode || availableLocations[0]?.locationCode || DEFAULT_LOCATION_CODE) : DEFAULT_LOCATION_CODE;
        next.locationName = resolveLocationName(next.locationCode, match?.locationName || '');
        const resolvedSite = resolveCwmsSiteFromLocation(next.locationCode, next.locationName, '');
        next.cwmsSite = resolvedSite;
        next.deptCode = resolveCwmsDeptFromContractor(next.contractorDepartment, resolvedSite, cwmsDeptOptions);
        next.categoryCode = resolveCwmsCategorySkilled(resolvedSite, cwmsCategoryOptions);
        if (!prev.workingLocationCustom) {
          next.workingLocation = resolveAutoWorkingLocation({
            divisionCode: next.divisionCode,
            cwmsSite: '',
            locationName: next.locationName,
            cwmsDivisions: cwmsDivisionOptions,
            cwmsSites: cwmsSiteOptions
          });
        }
        if (!initialData && !isIdManuallyEdited) {
          next.assignedWorkerId = generateEmployeeId(workers, next.contractorCode, next.locationCode);
        }
      }
      if (field === 'locationCode') {
        next.locationName = resolveLocationName(normalizedValue, '');
        const resolvedSite = resolveCwmsSiteFromLocation(normalizedValue, next.locationName, '');
        next.cwmsSite = resolvedSite;
        next.deptCode = resolveCwmsDeptFromContractor(next.contractorDepartment, resolvedSite, cwmsDeptOptions);
        next.categoryCode = resolveCwmsCategorySkilled(resolvedSite, cwmsCategoryOptions);
        if (!prev.workingLocationCustom) {
          next.workingLocation = resolveAutoWorkingLocation({
            divisionCode: next.divisionCode,
            cwmsSite: '',
            locationName: next.locationName,
            cwmsDivisions: cwmsDivisionOptions,
            cwmsSites: cwmsSiteOptions
          });
        }
        if (!initialData && !isIdManuallyEdited) {
          next.assignedWorkerId = generateEmployeeId(workers, next.contractorCode, normalizedValue);
        }
      }
      if (field === 'cwmsSite') {
        const prevCatLabel = cwmsCategoryOptions.find(c => String(c.value) === String(prev.categoryCode))?.label;
        const siteCats = cwmsCategoryOptions.filter(c => !c.site || String(c.site) === String(value));
        const matchedCat = prevCatLabel
          ? siteCats.find(c => String(c.label || '').toLowerCase() === String(prevCatLabel).toLowerCase())
          : null;
        next.categoryCode = matchedCat ? String(matchedCat.value) : resolveCwmsCategorySkilled(value, cwmsCategoryOptions);
        next.deptCode = resolveCwmsDeptFromContractor(next.contractorDepartment, value, cwmsDeptOptions);
      }
      if ((field === 'divisionCode' || field === 'cwmsSite') && !prev.workingLocationCustom) {
        next.workingLocation = resolveAutoWorkingLocation({
          divisionCode: next.divisionCode,
          cwmsSite: next.cwmsSite,
          locationName: next.locationName,
          cwmsDivisions: cwmsDivisionOptions,
          cwmsSites: cwmsSiteOptions
        });
      }
      if (field === 'designationCode') {
        const matchedDesig = cwmsDesignationOptions.find(d => String(d.value) === String(normalizedValue));
        next.trade = matchedDesig?.label || '';
      }
      return next;
    });
    if (errors[field]) {
      setErrors(prev => ({ ...prev, [field]: null }));
    }
  };

  const handleAadhaarChange = (aadhaarCardUrl, aadhaarCardName = '', clearFlag = false) => {
    if (isReadOnly) return;
    isDirtyRef.current = true;
    setFormData(prev => ({
      ...prev,
      aadhaarCardUrl: aadhaarCardUrl || '',
      aadhaarCardName: aadhaarCardName || '',
      hasAadhaarDoc: clearFlag ? false : Boolean(aadhaarCardUrl || prev.hasAadhaarDoc),
      clearAadhaarDoc: Boolean(clearFlag)
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isReadOnly || isSubmitting) return;

    const validation = validateHRStep(formData, {
      existingWorkers: workers,
      currentWorkerId: initialData?.id || null,
      requireCwms: false
    });
    if (!validation.isValid) {
      setIsReviewing(false);
      setErrors(validation.errors);
      setTimeout(() => {
        const firstErrorEl = document.querySelector('.form-input.error, .form-select.error');
        if (firstErrorEl) {
          firstErrorEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 20);
      return;
    }

    if (!isReviewing) {
      setIsReviewing(true);
      setTimeout(() => {
        formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 20);
      return;
    }

    const submissionSnapshot = { ...formData };
    // Clear draft as soon as submission is dispatched so navigating back and reopening registration never restores an in-progress candidate
    if (!initialData) {
      isDirtyRef.current = false;
      setHasRestoredDraft(false);
      void clearHrFormDraft();
    }

    const runId = startSubmit();
    try {
      const saveResult = await onSave(submissionSnapshot);
      const isOk = Boolean(saveResult) && saveResult?.ok !== false;
      if (!isOk && !initialData && isMountedRef.current && activeRunIdRef.current === runId) {
        isDirtyRef.current = true;
        void saveHrFormDraft(submissionSnapshot);
      }
    } finally {
      finishSubmit(runId);
    }
  };

  const handleBackgroundNext = () => {
    cancelSubmitUi();
    setIsReviewing(false);
    isDirtyRef.current = false;
    setHasRestoredDraft(false);
    void clearHrFormDraft();
    if (onContinueInBackground) {
      onContinueInBackground();
    } else if (!initialData) {
      setIsIdManuallyEdited(false);
      setIsEmergencySynced(true);
      setErrors({});
      setFormData(buildInitialForm(null));
    }
  };

  if (isReviewing && !isReadOnly) {
    return (
      <form ref={formCardRef} onSubmit={handleSubmit} className="form-card" style={{ marginBottom: 0 }}>
        <div className="form-section-header">
          <h3>
            <CheckCircle2 size={20} color="var(--brand-primary)" />
            <span>Review Submitted HR Information Before Saving</span>
          </h3>
          <span className="badge badge-warning">Verification Step</span>
        </div>

        <div style={{
          padding: '0.75rem 0.9rem',
          borderRadius: 'var(--radius-sm)',
          backgroundColor: 'var(--info-bg)',
          border: '1px solid var(--info-border)',
          color: 'var(--info-text)',
          fontSize: '0.82rem',
          fontWeight: 600,
          marginBottom: '1rem'
        }}>
          Verify all worker details, contractor assignment, residential address, and uploaded Aadhaar / Govt ID document below before confirming submission.
        </div>

        <SubmittedHrSummary
          data={formData}
          assignedWorkerId={formData.assignedWorkerId}
          divisionMasters={cwmsDivisionOptions}
          siteMasters={cwmsSiteOptions}
        />

        {formData.aadhaarCardUrl && (
          <div style={{ marginTop: '0.85rem' }}>
            <AadhaarDocUpload
              aadhaarCardUrl={formData.aadhaarCardUrl}
              aadhaarCardName={formData.aadhaarCardName}
              hasAadhaarDoc={formData.hasAadhaarDoc}
              isReadOnly={true}
              workerId={formData.assignedWorkerId}
              workerName={formData.fullName}
            />
          </div>
        )}

        <div className="sticky-form-footer" style={{ marginTop: '1rem' }}>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600 }}>
            {isSubmitting && elapsedSeconds >= 4
              ? `Still waiting on server (${elapsedSeconds}s). Your data will sync safely even if you start the next worker.`
              : 'Click "Edit Details" to modify any entry, or confirm below to save.'}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              id="btn-step1-review-back"
              disabled={isSubmitting}
              onClick={() => setIsReviewing(false)}
              className="btn btn-secondary"
              style={{ minHeight: '44px' }}
            >
              <ArrowLeft size={15} />
              <span>Edit Details</span>
            </button>
            {isSubmitting && elapsedSeconds >= 4 && !initialData && (
              <button
                type="button"
                id="btn-step1-background-next"
                onClick={handleBackgroundNext}
                className="btn btn-secondary"
                style={{ minHeight: '44px' }}
              >
                <RefreshCw size={14} />
                <span>Start Next Registration</span>
              </button>
            )}
            <button id="btn-confirm-step1" type="submit" disabled={isSubmitting} className="btn btn-primary" style={{ minHeight: '44px' }}>
              <span>
                {isSubmitting
                  ? (initialData ? 'Saving Changes...' : (elapsedSeconds >= 4 ? `Submitting Candidate (${elapsedSeconds}s)...` : 'Submitting Candidate...'))
                  : (submitLabel ? `Confirm & ${submitLabel}` : (initialData ? 'Confirm & Update HR Details' : 'Confirm & Final Submit'))}
              </span>
              <CheckCircle2 size={16} />
            </button>
          </div>
        </div>
      </form>
    );
  }

  return (
    <form ref={formCardRef} onSubmit={handleSubmit} className="form-card" style={{ marginBottom: 0 }}>
      <div className="form-section-header">
        <h3>
          <User size={20} color="var(--brand-primary)" />
          <span>Step 1: HR & Worker Personal Registration</span>
        </h3>
        {isReadOnly ? (
          <span className="badge badge-info">Read-Only Mode (Completed by HR)</span>
        ) : initialData ? (
          <span className="badge badge-info">Editable HR Record</span>
        ) : hasRestoredDraft ? (
          <button
            type="button"
            className="btn btn-secondary"
            style={{ padding: '0.25rem 0.65rem', fontSize: '0.75rem' }}
            onClick={() => {
              isDirtyRef.current = false;
              setHasRestoredDraft(false);
              void clearHrFormDraft();
              setFormData(buildInitialForm(null));
            }}
          >
            Draft Restored • Clear Draft
          </button>
        ) : null}
      </div>

      {Object.keys(errors).length > 0 && (
        <div style={{
          backgroundColor: 'rgba(239, 68, 68, 0.08)',
          border: '1px solid var(--danger-solid, #EF4444)',
          borderRadius: '8px',
          padding: '0.85rem 1rem',
          marginBottom: '1.25rem',
          display: 'flex',
          alignItems: 'flex-start',
          gap: '0.75rem'
        }}>
          <AlertCircle size={20} color="var(--danger-solid, #EF4444)" style={{ flexShrink: 0, marginTop: '2px' }} />
          <div>
            <div style={{ fontWeight: 700, color: 'var(--danger-solid, #EF4444)', fontSize: '0.88rem', marginBottom: '0.25rem' }}>
              Please correct the following {Object.keys(errors).length} required field(s):
            </div>
            <ul style={{ margin: 0, paddingLeft: '1.2rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              {Object.entries(errors).map(([field, msg]) => (
                <li key={field} style={{ marginBottom: '2px' }}>{msg}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Worker Image Upload Section (Required for ID Card / Gate Pass) */}
      <WorkerPhotoUpload
        photo={formData.photo}
        onChange={(photoDataUrl) => handleChange('photo', photoDataUrl)}
        isReadOnly={isReadOnly}
        required={false}
        workerId={formData.assignedWorkerId}
        workerName={formData.fullName}
        label="Worker Portrait Photograph (Optional in HR — For Gate Pass ID Card)"
      />
      {errors.photo && (
        <div className="error-text" style={{ marginTop: '-0.75rem', marginBottom: '1rem', fontWeight: 600 }}>
          {errors.photo}
        </div>
      )}

      {/* Optional Aadhaar / Govt ID Document Upload */}
      <AadhaarDocUpload
        aadhaarCardUrl={formData.aadhaarCardUrl}
        aadhaarCardName={formData.aadhaarCardName}
        hasAadhaarDoc={formData.hasAadhaarDoc}
        onChange={handleAadhaarChange}
        onFetchExisting={initialData?.id ? async () => {
          const fetched = await ensureWorkerAadhaarDoc?.(initialData.id);
          if (fetched?.aadhaarCardUrl) {
            setFormData(prev => ({
              ...prev,
              aadhaarCardUrl: prev.aadhaarCardUrl || fetched.aadhaarCardUrl,
              aadhaarCardName: prev.aadhaarCardName || fetched.aadhaarCardName || '',
              hasAadhaarDoc: true
            }));
          }
        } : null}
        isReadOnly={isReadOnly}
        workerId={formData.assignedWorkerId}
        workerName={formData.fullName}
      />

      <div className="form-grid">
        {/* Employee ID & Optional Token Number */}
        <div className="form-group">
          <label htmlFor="worker-employee-id" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <BadgeCheck size={15} color="var(--brand-primary)" />
            <span>Employee ID (Assigned at HR Intake) <span className="required">*</span></span>
          </label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
            <input
              id="worker-employee-id"
              type="text"
              className={`form-input ${errors.assignedWorkerId ? 'error' : ''}`}
              placeholder="e.g. GRY1001150001"
              value={formData.assignedWorkerId}
              onChange={(e) => handleChange('assignedWorkerId', e.target.value)}
              disabled={isReadOnly}
              style={{
                flex: '1 1 180px',
                minWidth: 0,
                fontFamily: 'var(--font-family-mono)',
                fontWeight: 800,
                letterSpacing: '0.03em',
                color: 'var(--brand-primary)'
              }}
            />
            {!isReadOnly && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setIsIdManuallyEdited(false);
                  const nextId = generateEmployeeId(workers, formData.contractorCode, formData.locationCode);
                  setFormData(prev => ({ ...prev, assignedWorkerId: nextId }));
                }}
                title="Generate next sequential Employee ID"
                style={{ flex: '0 0 auto', whiteSpace: 'nowrap', padding: '0.55rem 0.85rem' }}
              >
                <RefreshCw size={14} />
                <span>Regenerate ID</span>
              </button>
            )}
          </div>
          {errors.assignedWorkerId && <span className="error-text">{errors.assignedWorkerId}</span>}
        </div>

        {/* Token Number (Optional, shown fixed across all stages) */}
        <div className="form-group">
          <label htmlFor="worker-token-number">
            Token Number <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 500 }}>(Optional)</span>
          </label>
          <input
            id="worker-token-number"
            type="text"
            className="form-input"
            placeholder="e.g. TKN-104 (Optional)"
            value={formData.tokenNumber || ''}
            onChange={(e) => handleChange('tokenNumber', e.target.value.toUpperCase())}
            disabled={isReadOnly}
            style={{
              fontFamily: 'var(--font-family-mono)',
              fontWeight: 700
            }}
          />
        </div>

        {/* Worker Full Name */}
        <div className="form-group">
          <label htmlFor="worker-full-name">
            Worker Full Name <span className="required">*</span>
          </label>
          <input
            id="worker-full-name"
            type="text"
            className={`form-input ${errors.fullName ? 'error' : ''}`}
            placeholder="e.g. Rajeshwar Kumar Gond"
            value={formData.fullName}
            onChange={(e) => handleChange('fullName', e.target.value)}
            disabled={isReadOnly}
          />
          {errors.fullName && <span className="error-text">{errors.fullName}</span>}
        </div>

        {/* Father/Husband Name */}
        <div className="form-group">
          <label htmlFor="father-husband-name">
            Father's / Husband's Name
          </label>
          <input
            id="father-husband-name"
            type="text"
            className={`form-input ${errors.fatherHusbandName ? 'error' : ''}`}
            placeholder="e.g. Sohan Lal Gond"
            value={formData.fatherHusbandName}
            onChange={(e) => handleChange('fatherHusbandName', e.target.value)}
            disabled={isReadOnly}
          />
          {errors.fatherHusbandName && <span className="error-text">{errors.fatherHusbandName}</span>}
        </div>

        {/* DOB & Age */}
        <div className="form-group">
          <label htmlFor="worker-dob">
            Date of Birth
          </label>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <input
              id="worker-dob"
              type="date"
              className={`form-input ${errors.dob ? 'error' : ''}`}
              value={formData.dob}
              onChange={(e) => handleChange('dob', e.target.value)}
              disabled={isReadOnly}
              style={{ flex: 2 }}
            />
            <div style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: 'var(--bg-surface-subtle)',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-medium)',
              fontSize: '0.85rem',
              fontWeight: 700,
              color: 'var(--text-secondary)'
            }}>
              {formData.age ? `${formData.age} yrs` : 'Age'}
            </div>
          </div>
          {errors.dob && <span className="error-text">{errors.dob}</span>}
        </div>

        {/* Gender */}
        <div className="form-group">
          <label htmlFor="worker-gender">
            Gender
          </label>
          <SearchableSelect
            id="worker-gender"
            className="form-select"
            value={formData.gender}
            onChange={(e) => handleChange('gender', e.target.value)}
            disabled={isReadOnly}
          >
            {genderOptions.map(g => (
              <option key={g.value} value={g.value}>{g.label}</option>
            ))}
          </SearchableSelect>
        </div>

        {/* Mobile Number */}
        <div className="form-group">
          <label htmlFor="worker-mobile">
            Mobile Number (10 Digits)
          </label>
          <input
            id="worker-mobile"
            type="tel"
            maxLength={10}
            className={`form-input ${errors.mobileNumber ? 'error' : ''}`}
            placeholder="e.g. 9823456712"
            value={formData.mobileNumber}
            onChange={(e) => handleChange('mobileNumber', e.target.value.replace(/\D/g, ''))}
            disabled={isReadOnly}
          />
          {errors.mobileNumber && <span className="error-text">{errors.mobileNumber}</span>}
        </div>

        {/* ID Proof Type */}
        <div className="form-group">
          <label htmlFor="worker-id-type">
            Government ID Type
          </label>
          <SearchableSelect
            id="worker-id-type"
            className="form-select"
            value={formData.idProofType}
            onChange={(e) => handleChange('idProofType', e.target.value)}
            disabled={isReadOnly}
          >
            {idTypeOptions.map(type => (
              <option key={type} value={type}>{type}</option>
            ))}
          </SearchableSelect>
        </div>

        {/* ID Proof Reference */}
        <div className="form-group">
          <label htmlFor="worker-id-ref">
            ID Proof Reference No. <span className="required">*</span>
          </label>
          <input
            id="worker-id-ref"
            type="text"
            className={`form-input ${errors.idProofRef ? 'error' : ''}`}
            placeholder="e.g. 8821 4452 9012 (Mandatory & Unique)"
            value={formData.idProofRef}
            onChange={(e) => handleChange('idProofRef', e.target.value)}
            disabled={isReadOnly}
          />
          {errors.idProofRef && <span className="error-text">{errors.idProofRef}</span>}
          {!errors.idProofRef && (() => {
            const norm = normalizeGovId(formData.idProofRef);
            if (norm.length < 5) return null;
            const dup = workers.find(w => w && w.id !== (initialData?.id || null) && normalizeGovId(w.hr?.idProofRef) === norm);
            if (!dup) return null;
            return (
              <span className="error-text" style={{ fontWeight: 700 }}>
                Already registered: {dup.hr?.fullName || 'Worker'} ({dup.assignedWorkerId || dup.id})
              </span>
            );
          })()}
        </div>

        {/* Contractor Name */}
        <div className="form-group">
          <label htmlFor="contractor-name">
            Contractor / Agency
          </label>
          <SearchableSelect
            id="contractor-name"
            className={`form-select ${errors.contractorName ? 'error' : ''}`}
            value={formData.contractorName}
            onChange={(e) => handleChange('contractorName', e.target.value)}
            disabled={isReadOnly}
            searchPlaceholder="Search contractor code or name..."
          >
            {availableContractors.length === 0 ? (
              <option value="">-- No Active Contractors (Add in Contractor Master) --</option>
            ) : (
              availableContractors.map(c => (
                <option key={c.id || c.companyName} value={c.companyName}>
                  {c.contractorCode ? `${c.contractorCode} — ${c.companyName}` : c.companyName}
                </option>
              ))
            )}
          </SearchableSelect>
          {errors.contractorName && <span className="error-text">{errors.contractorName}</span>}
        </div>

        {/* Contractor Code */}
        <div className="form-group">
          <label htmlFor="contractor-code">Contractor Code</label>
          <input
            id="contractor-code"
            type="text"
            className="form-input"
            value={formData.contractorCode || ''}
            readOnly
            placeholder="Auto-filled from Contractor Master"
            style={{ backgroundColor: 'var(--bg-surface-subtle)' }}
          />
        </div>

        {/* Contractor License */}
        <div className="form-group">
          <label htmlFor="contractor-license">Contractor License No.</label>
          <input
            id="contractor-license"
            type="text"
            className="form-input"
            value={formData.contractorLicense}
            readOnly
            style={{ backgroundColor: 'var(--bg-surface-subtle)' }}
          />
        </div>

        {/* CWMS Site Code */}
        <div className="form-group">
          <label htmlFor="hr-cwms-site">Site (CWMS Site Code)</label>
          <SearchableSelect
            id="hr-cwms-site"
            className={`form-select ${errors.cwmsSite ? 'error' : ''}`}
            value={formData.cwmsSite || ''}
            onChange={(e) => handleChange('cwmsSite', e.target.value)}
            disabled={isReadOnly}
            searchPlaceholder="Search CWMS site..."
          >
            <option value="">-- Select Site --</option>
            {cwmsSiteOptions.map(s => (
              <option key={s.value} value={s.value}>{s.value} — {s.label}</option>
            ))}
          </SearchableSelect>
          {errors.cwmsSite && <span className="error-text">{errors.cwmsSite}</span>}
        </div>

        {/* Division */}
        <div className="form-group">
          <label htmlFor="hr-cwms-division">Division</label>
          <SearchableSelect
            id="hr-cwms-division"
            className={`form-select ${errors.divisionCode ? 'error' : ''}`}
            value={formData.divisionCode || ''}
            onChange={(e) => handleChange('divisionCode', e.target.value)}
            disabled={isReadOnly}
            searchPlaceholder="Search division..."
          >
            <option value="">-- Select Division --</option>
            {cwmsDivisionOptions.map(d => (
              <option key={d.value} value={d.value}>{d.value} — {d.label}</option>
            ))}
          </SearchableSelect>
          {errors.divisionCode && <span className="error-text">{errors.divisionCode}</span>}
        </div>

        {/* Designation */}
        <div className="form-group">
          <label htmlFor="hr-cwms-designation">Designation</label>
          <SearchableSelect
            id="hr-cwms-designation"
            className={`form-select ${errors.designationCode ? 'error' : ''}`}
            value={formData.designationCode || ''}
            onChange={(e) => handleChange('designationCode', e.target.value)}
            disabled={isReadOnly}
            searchPlaceholder="Search designation..."
          >
            <option value="">-- Select Designation --</option>
            {cwmsDesignationOptions.map(d => (
              <option key={d.value} value={d.value}>{d.value} — {d.label}</option>
            ))}
          </SearchableSelect>
          {errors.designationCode && <span className="error-text">{errors.designationCode}</span>}
        </div>

        {/* Working Location (Auto-synced from Division / Site / Contractor, Editable) */}
        <div className="form-group">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
            <label htmlFor="worker-working-location" style={{ marginBottom: 0 }}>
              Working Location
            </label>
            {!isReadOnly && formData.workingLocationCustom && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '0.15rem 0.45rem', fontSize: '0.68rem', minHeight: 'auto' }}
                onClick={() => {
                  setFormData(prev => ({
                    ...prev,
                    workingLocationCustom: false,
                    workingLocation: resolveAutoWorkingLocation({
                      divisionCode: prev.divisionCode,
                      cwmsSite: prev.cwmsSite,
                      locationName: prev.locationName,
                      cwmsDivisions: cwmsDivisionOptions,
                      cwmsSites: cwmsSiteOptions
                    })
                  }));
                }}
              >
                Auto-Sync
              </button>
            )}
          </div>
          <input
            id="worker-working-location"
            type="text"
            className="form-input"
            placeholder="Auto-filled from Division / Site (Editable)"
            value={formData.workingLocation || ''}
            onChange={(e) => handleChange('workingLocation', e.target.value)}
            disabled={isReadOnly}
          />
        </div>

        {/* Worker Residential Address (Printed on Back of Gate Pass ID Card) */}
        <div className="form-group" style={{ gridColumn: '1 / -1' }}>
          <label htmlFor="worker-address">
            Worker Permanent / Residential Address (Printed on Back of ID Card)
          </label>
          <input
            id="worker-address"
            type="text"
            className="form-input"
            placeholder="e.g. At Post Konsari, Tahsil Chamorshi, Dist: Gadchiroli, Maharashtra - 442603"
            value={formData.address}
            onChange={(e) => handleChange('address', e.target.value)}
            disabled={isReadOnly}
          />
        </div>

        {/* Preferred Worker Form Language */}
        <div className="form-group">
          <label htmlFor="worker-form-language">
            Worker Form Language (Induction Form &amp; Declaration)
          </label>
          <SearchableSelect
            id="worker-form-language"
            className="form-select"
            value={formData.formLanguage || 'EN_HI'}
            onChange={(e) => handleChange('formLanguage', e.target.value)}
            disabled={isReadOnly}
          >
            <option value="EN_HI">Bilingual — English + Hindi (हिन्दी)</option>
            <option value="EN_MR">Bilingual — English + Marathi (मराठी)</option>
            <option value="EN">English Only</option>
            <option value="HI">Hindi Only (हिन्दी)</option>
            <option value="MR">Marathi Only (मराठी)</option>
          </SearchableSelect>
        </div>

        {/* CWMS Department (Auto-mapped from Contractor Master) */}
        <div className="form-group">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
            <label htmlFor="hr-cwms-dept" style={{ marginBottom: 0 }}>Department (CWMS)</label>
            {formData.contractorDepartment && (
              <span style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--brand-primary)' }}>
                Contractor: {formData.contractorDepartment}
              </span>
            )}
          </div>
          <SearchableSelect
            id="hr-cwms-dept"
            className={`form-select ${errors.deptCode ? 'error' : ''}`}
            value={formData.deptCode || ''}
            onChange={(e) => handleChange('deptCode', e.target.value)}
            disabled={isReadOnly}
            searchPlaceholder="Search CWMS department..."
          >
            <option value="">-- Select Department --</option>
            {(() => {
              const site = String(formData.cwmsSite || '').trim();
              const siteDepts = site ? cwmsDeptOptions.filter(d => !d.site || String(d.site) === site) : cwmsDeptOptions;
              const list = formData.deptCode && !siteDepts.some(d => String(d.value) === String(formData.deptCode))
                ? [...siteDepts, { site, value: formData.deptCode, label: formData.deptCode }]
                : siteDepts;
              return list.map(d => (
                <option key={`${d.site || 'ALL'}-${d.value}`} value={d.value}>{d.value} — {d.label}</option>
              ));
            })()}
          </SearchableSelect>
          {errors.deptCode && <span className="error-text">{errors.deptCode}</span>}
        </div>

        {/* CWMS Category (Default: Skilled) */}
        <div className="form-group">
          <label htmlFor="hr-cwms-category">Category (Default: Skilled)</label>
          <SearchableSelect
            id="hr-cwms-category"
            className={`form-select ${errors.categoryCode ? 'error' : ''}`}
            value={formData.categoryCode || ''}
            onChange={(e) => handleChange('categoryCode', e.target.value)}
            disabled={isReadOnly}
            searchPlaceholder="Search category..."
          >
            <option value="">-- Select Category --</option>
            {(() => {
              const site = String(formData.cwmsSite || '').trim();
              const siteCats = site ? cwmsCategoryOptions.filter(c => !c.site || String(c.site) === site) : cwmsCategoryOptions;
              const list = formData.categoryCode && !siteCats.some(c => String(c.value) === String(formData.categoryCode))
                ? [...siteCats, { site, value: formData.categoryCode, label: formData.categoryCode }]
                : siteCats;
              return list.map(c => (
                <option key={`${c.site || 'ALL'}-${c.value}`} value={c.value}>{c.value} — {c.label}</option>
              ));
            })()}
          </SearchableSelect>
          {errors.categoryCode && <span className="error-text">{errors.categoryCode}</span>}
        </div>
      </div>

      <div style={{ marginTop: '1.5rem', paddingTop: '1rem', borderTop: '1px solid var(--border-light)' }}>
        <h4 style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '1rem' }}>
          Emergency Contact Information
        </h4>
        <div className="form-grid">
          <div className="form-group">
            <label htmlFor="emergency-person">Contact Person Name</label>
            <input
              id="emergency-person"
              type="text"
              className={`form-input ${errors.emergencyPerson ? 'error' : ''}`}
              placeholder="e.g. Sunita Gond"
              value={formData.emergencyPerson}
              onChange={(e) => handleChange('emergencyPerson', e.target.value)}
              disabled={isReadOnly}
            />
            {errors.emergencyPerson && <span className="error-text">{errors.emergencyPerson}</span>}
          </div>

          <div className="form-group">
            <label htmlFor="emergency-rel">Relationship</label>
            <input
              id="emergency-rel"
              type="text"
              className={`form-input ${errors.emergencyRelationship ? 'error' : ''}`}
              placeholder="e.g. Wife / Father / Brother"
              value={formData.emergencyRelationship}
              onChange={(e) => handleChange('emergencyRelationship', e.target.value)}
              disabled={isReadOnly}
            />
            {errors.emergencyRelationship && <span className="error-text">{errors.emergencyRelationship}</span>}
          </div>

          <div className="form-group">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
              <label htmlFor="emergency-mobile" style={{ marginBottom: 0 }}>
                Emergency Mobile
              </label>
              {!isReadOnly && (
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.72rem', fontWeight: 600, color: 'var(--brand-primary)', cursor: 'pointer', marginBottom: 0 }}>
                  <input
                    type="checkbox"
                    checked={isEmergencySynced}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setIsEmergencySynced(checked);
                      if (checked) {
                        setFormData(prev => ({ ...prev, emergencyMobile: prev.mobileNumber }));
                      }
                    }}
                  />
                  <span>Same as Mobile</span>
                </label>
              )}
            </div>
            <input
              id="emergency-mobile"
              type="tel"
              maxLength={10}
              className={`form-input ${errors.emergencyMobile ? 'error' : ''}`}
              placeholder="Auto-filled from Mobile Number"
              value={formData.emergencyMobile}
              onChange={(e) => handleChange('emergencyMobile', e.target.value.replace(/\D/g, ''))}
              disabled={isReadOnly}
            />
            {errors.emergencyMobile && <span className="error-text">{errors.emergencyMobile}</span>}
          </div>
        </div>
      </div>

      {!isReadOnly && (
        <div className="sticky-form-footer">
          <div style={{ fontSize: '0.8rem', color: Object.keys(errors).length > 0 ? 'var(--danger-solid, #EF4444)' : 'var(--text-muted)', fontWeight: 600 }}>
            {Object.keys(errors).length > 0
              ? `* Please resolve ${Object.keys(errors).length} required field(s) above before submitting.`
              : isSubmitting && elapsedSeconds >= 4
                ? `Still waiting on server (${elapsedSeconds}s). Your data will sync safely even if you start the next worker.`
                : 'All mandatory checks can be reviewed before saving.'}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            {isSubmitting && elapsedSeconds >= 4 && !initialData && (
              <button
                type="button"
                id="btn-step1-background-next"
                onClick={handleBackgroundNext}
                className="btn btn-secondary"
              >
                <RefreshCw size={14} />
                <span>Start Next Registration</span>
              </button>
            )}
            <button id="btn-save-step1" type="submit" disabled={isSubmitting} className="btn btn-primary">
              <span>
                {isSubmitting
                  ? (initialData ? 'Saving Changes...' : (elapsedSeconds >= 4 ? `Submitting Candidate (${elapsedSeconds}s)...` : 'Submitting Candidate...'))
                  : (submitLabel || (initialData ? 'Update HR Details' : 'Save & Route to Medical Team'))}
              </span>
              <CheckCircle2 size={16} />
            </button>
          </div>
        </div>
      )}
    </form>
  );
};
