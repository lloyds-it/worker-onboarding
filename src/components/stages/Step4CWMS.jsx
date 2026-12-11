import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Building2, CheckCircle2, AlertCircle } from 'lucide-react';
import {
  CWMS_SITES,
  CWMS_CATEGORIES,
  CWMS_DEPTS,
  CWMS_DIVISIONS,
  CWMS_DESIGNATIONS,
  TRADE_TO_CWMS_DESIGNATION
} from '../../types/cwmsMasters';
import { validateCwmsDataStep } from '../../services/validationService';
import { useAuth } from '../../context/AuthContext';
import { useWorkers } from '../../context/WorkerContext';
import { SearchableSelect } from '../common/SearchableSelect';
import { useSubmitGuard } from '../../hooks/useSubmitGuard';

export const Step4CWMS = ({ initialData, worker, onSave, isReadOnly }) => {
  const { currentUser } = useAuth();
  const { dropdownMasters = {} } = useWorkers();

  const cwmsSiteOptions = useMemo(() => (
    dropdownMasters?.cwmsSites?.length ? dropdownMasters.cwmsSites : CWMS_SITES
  ), [dropdownMasters]);

  const cwmsAllCategories = useMemo(() => (
    dropdownMasters?.cwmsCategories?.length ? dropdownMasters.cwmsCategories : CWMS_CATEGORIES
  ), [dropdownMasters]);

  const cwmsAllDepts = useMemo(() => (
    dropdownMasters?.cwmsDepts?.length ? dropdownMasters.cwmsDepts : CWMS_DEPTS
  ), [dropdownMasters]);

  const cwmsDivisionOptions = useMemo(() => (
    dropdownMasters?.cwmsDivisions?.length ? dropdownMasters.cwmsDivisions : CWMS_DIVISIONS
  ), [dropdownMasters]);

  const cwmsDesignationOptions = useMemo(() => (
    dropdownMasters?.cwmsDesignations?.length ? dropdownMasters.cwmsDesignations : CWMS_DESIGNATIONS
  ), [dropdownMasters]);

  const loggedInOperator = currentUser?.name
    ? `${currentUser.name}${currentUser.designation ? ` (${currentUser.designation})` : ''}`
    : '';

  const buildInitialForm = (data, hrData) => {
    const defaultSite = data?.cwmsSite || hrData?.cwmsSite || cwmsSiteOptions[0]?.value || '5500';
    const siteCategories = cwmsAllCategories.filter(c => !c.site || String(c.site) === String(defaultSite));
    const siteDepts = cwmsAllDepts.filter(d => !d.site || String(d.site) === String(defaultSite));
    const defaultDesignation =
      data?.designationCode ||
      hrData?.designationCode ||
      (hrData?.trade && TRADE_TO_CWMS_DESIGNATION[hrData.trade]) ||
      cwmsDesignationOptions[0]?.value ||
      '';

    return {
      cwmsSite: defaultSite,
      categoryCode: data?.categoryCode || hrData?.categoryCode || siteCategories[0]?.value || '',
      deptCode: data?.deptCode || hrData?.deptCode || siteDepts[0]?.value || '',
      divisionCode: data?.divisionCode || hrData?.divisionCode || cwmsDivisionOptions[0]?.value || '',
      designationCode: defaultDesignation,
      areaCode: data?.areaCode || hrData?.areaCode || '601',
      enteredBy: (data?.enteredBy || hrData?.cwmsEnteredBy || loggedInOperator || '').toUpperCase()
    };
  };

  const [formData, setFormData] = useState(() => buildInitialForm(initialData, worker?.hr));
  const [errors, setErrors] = useState({});
  const { isSubmitting, startSubmit, finishSubmit } = useSubmitGuard({ maxLockMs: 28000 });
  const isDirtyRef = useRef(false);
  const hrSyncSnapshot = (hrData) => ({
    hrSite: hrData?.cwmsSite || '',
    hrDivision: hrData?.divisionCode || '',
    hrDesignation: hrData?.designationCode || '',
    hrCategory: hrData?.categoryCode || '',
    hrDept: hrData?.deptCode || ''
  });

  const lastInitialJsonRef = useRef(JSON.stringify({ cwms: initialData || null, ...hrSyncSnapshot(worker?.hr) }));

  useEffect(() => {
    const serialized = JSON.stringify({ cwms: initialData || null, ...hrSyncSnapshot(worker?.hr) });
    if (serialized === lastInitialJsonRef.current) return;
    lastInitialJsonRef.current = serialized;
    if (isDirtyRef.current) return;
    setFormData(buildInitialForm(initialData, worker?.hr));
    setErrors({});
  }, [initialData, worker?.hr]);

  useEffect(() => {
    if (!formData.enteredBy && loggedInOperator && !isDirtyRef.current) {
      setFormData(prev => (prev.enteredBy ? prev : { ...prev, enteredBy: loggedInOperator.toUpperCase() }));
    }
  }, [loggedInOperator, formData.enteredBy]);

  const handleChange = (field, value) => {
    if (isReadOnly) return;
    isDirtyRef.current = true;
    const normalizedValue = (typeof value === 'string' && field === 'enteredBy')
      ? value.toUpperCase()
      : value;
    setFormData(prev => {
      const next = { ...prev, [field]: normalizedValue };
      if (field === 'cwmsSite') {
        const nextCats = cwmsAllCategories.filter(c => !c.site || String(c.site) === String(value));
        const nextDepts = cwmsAllDepts.filter(d => !d.site || String(d.site) === String(value));
        next.categoryCode = nextCats.some(c => c.value === prev.categoryCode) ? prev.categoryCode : (nextCats[0]?.value || '');
        next.deptCode = nextDepts.some(d => d.value === prev.deptCode) ? prev.deptCode : (nextDepts[0]?.value || '');
      }
      return next;
    });
    if (errors[field]) {
      setErrors(prev => ({ ...prev, [field]: null }));
    }
  };

  const filteredCategories = useMemo(() => {
    const site = String(formData.cwmsSite || '').trim();
    const list = site ? cwmsAllCategories.filter(c => !c.site || String(c.site) === site) : cwmsAllCategories;
    if (formData.categoryCode && !list.some(c => c.value === formData.categoryCode)) {
      return [...list, { site, value: formData.categoryCode, label: formData.categoryCode }];
    }
    return list;
  }, [cwmsAllCategories, formData.cwmsSite, formData.categoryCode]);

  const filteredDepts = useMemo(() => {
    const site = String(formData.cwmsSite || '').trim();
    const list = site ? cwmsAllDepts.filter(d => !d.site || String(d.site) === site) : cwmsAllDepts;
    if (formData.deptCode && !list.some(d => d.value === formData.deptCode)) {
      return [...list, { site, value: formData.deptCode, label: formData.deptCode }];
    }
    return list;
  }, [cwmsAllDepts, formData.cwmsSite, formData.deptCode]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isReadOnly || isSubmitting) return;

    const validation = validateCwmsDataStep(formData);
    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }

    const desigMatch = cwmsDesignationOptions.find(d => String(d.value) === String(formData.designationCode));
    const designationLabel = desigMatch?.label || '';

    const runId = startSubmit();
    isDirtyRef.current = false;
    try {
      await onSave({
        ...formData,
        designationLabel,
        trade: designationLabel || worker?.hr?.trade || '',
        enteredBy: formData.enteredBy || loggedInOperator || 'CWMS Data Team'
      });
    } finally {
      finishSubmit(runId);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="form-card" style={{ marginBottom: 0 }}>
      <div className="form-section-header">
        <h3>
          <Building2 size={20} color="var(--brand-primary)" />
          <span>Step 4: CWMS Data Entry (Employee Master Mapping)</span>
        </h3>
        {isReadOnly ? (
          <span className="badge badge-info">Completed by CWMS Data Team</span>
        ) : (
          <span className="badge badge-info">Establishment: 101 • Grade: 100 • Area: 601</span>
        )}
      </div>

      {Object.keys(errors).length > 0 && (
        <div style={{
          backgroundColor: 'var(--danger-bg)',
          color: 'var(--danger-text)',
          border: '1px solid var(--danger-border)',
          borderRadius: 'var(--radius-sm)',
          padding: '0.75rem 1rem',
          marginBottom: '1.25rem',
          fontSize: '0.84rem',
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
          fontWeight: 600
        }}>
          <AlertCircle size={16} />
          <span>Please select all mandatory CWMS master fields below before proceeding.</span>
        </div>
      )}

      <div style={{
        padding: '0.85rem 1rem',
        borderRadius: 'var(--radius-sm)',
        backgroundColor: 'var(--bg-surface-subtle)',
        border: '1px solid var(--border-light)',
        marginBottom: '1.25rem',
        display: 'flex',
        flexWrap: 'wrap',
        gap: '1.25rem',
        fontSize: '0.8rem'
      }}>
        <div>
          <span style={{ color: 'var(--text-muted)' }}>Emp Code:</span>{' '}
          <strong style={{ fontFamily: 'var(--font-family-mono)' }}>{worker?.assignedWorkerId || 'Pending'}</strong>
        </div>
        <div>
          <span style={{ color: 'var(--text-muted)' }}>Contractor:</span>{' '}
          <strong>{worker?.hr?.contractorCode ? `${worker.hr.contractorCode} — ` : ''}{worker?.hr?.contractorName || '—'}</strong>
        </div>
        <div>
          <span style={{ color: 'var(--text-muted)' }}>Mobile:</span>{' '}
          <strong>{worker?.hr?.mobileNumber || '—'}</strong>
        </div>
        <div>
          <span style={{ color: 'var(--text-muted)' }}>Aadhaar / ID:</span>{' '}
          <strong style={{ fontFamily: 'var(--font-family-mono)' }}>{worker?.hr?.idProofRef || '—'}</strong>
        </div>
      </div>

      {(worker?.hr?.cwmsSite || worker?.hr?.divisionCode || worker?.hr?.designationCode) && !isReadOnly && (
        <div style={{
          padding: '0.6rem 0.9rem',
          borderRadius: 'var(--radius-sm)',
          backgroundColor: 'rgba(14, 165, 233, 0.08)',
          border: '1px solid rgba(14, 165, 233, 0.28)',
          color: 'var(--text-primary)',
          fontSize: '0.8rem',
          marginBottom: '1rem'
        }}>
          <strong>Pre-filled from HR Stage:</strong>{' '}
          {[
            worker?.hr?.cwmsSite ? `Site (${worker.hr.cwmsSite})` : null,
            worker?.hr?.divisionCode ? `Division (${worker.hr.divisionCode})` : null,
            worker?.hr?.designationCode ? `Designation (${worker.hr.designationCode})` : null
          ].filter(Boolean).join(' • ')}
          {' — review or update if needed before saving.'}
        </div>
      )}

      <div className="form-grid">
        <div className="form-group">
          <label htmlFor="cwms-site">
            CWMS Site Code <span className="required">*</span>
          </label>
          <SearchableSelect
            id="cwms-site"
            className={`form-select ${errors.cwmsSite ? 'error' : ''}`}
            value={formData.cwmsSite || ''}
            onChange={(e) => handleChange('cwmsSite', e.target.value)}
            disabled={isReadOnly}
            searchPlaceholder="Search CWMS site..."
          >
            <option value="">-- Select Site Code --</option>
            {cwmsSiteOptions.map(s => (
              <option key={s.value} value={s.value}>{s.value} — {s.label}</option>
            ))}
          </SearchableSelect>
          {errors.cwmsSite && <span className="error-text">{errors.cwmsSite}</span>}
        </div>

        <div className="form-group">
          <label htmlFor="cwms-category">
            Category Code <span className="required">*</span>
          </label>
          <SearchableSelect
            id="cwms-category"
            className={`form-select ${errors.categoryCode ? 'error' : ''}`}
            value={formData.categoryCode || ''}
            onChange={(e) => handleChange('categoryCode', e.target.value)}
            disabled={isReadOnly}
            searchPlaceholder="Search category..."
          >
            <option value="">-- Select Category --</option>
            {filteredCategories.map(c => (
              <option key={`${c.site || 'ALL'}-${c.value}`} value={c.value}>{c.value} — {c.label}</option>
            ))}
          </SearchableSelect>
          {errors.categoryCode && <span className="error-text">{errors.categoryCode}</span>}
        </div>

        <div className="form-group">
          <label htmlFor="cwms-dept">
            Department Code <span className="required">*</span>
          </label>
          <SearchableSelect
            id="cwms-dept"
            className={`form-select ${errors.deptCode ? 'error' : ''}`}
            value={formData.deptCode || ''}
            onChange={(e) => handleChange('deptCode', e.target.value)}
            disabled={isReadOnly}
            searchPlaceholder="Search department..."
          >
            <option value="">-- Select Department --</option>
            {filteredDepts.map(d => (
              <option key={`${d.site || 'ALL'}-${d.value}`} value={d.value}>{d.value} — {d.label}</option>
            ))}
          </SearchableSelect>
          {errors.deptCode && <span className="error-text">{errors.deptCode}</span>}
        </div>

        <div className="form-group">
          <label htmlFor="cwms-division">
            Division Code <span className="required">*</span>
          </label>
          <SearchableSelect
            id="cwms-division"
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

        <div className="form-group">
          <label htmlFor="cwms-designation">
            Designation Code <span className="required">*</span>
          </label>
          <SearchableSelect
            id="cwms-designation"
            className={`form-select ${errors.designationCode ? 'error' : ''}`}
            value={formData.designationCode || ''}
            onChange={(e) => handleChange('designationCode', e.target.value)}
            disabled={isReadOnly}
            searchPlaceholder="Search designation code or name..."
          >
            <option value="">-- Select Designation --</option>
            {cwmsDesignationOptions.map(d => (
              <option key={d.value} value={d.value}>{d.value} — {d.label}</option>
            ))}
          </SearchableSelect>
          {errors.designationCode && <span className="error-text">{errors.designationCode}</span>}
        </div>

        <div className="form-group">
          <label htmlFor="cwms-entered-by">CWMS Data Operator / Confirmation</label>
          <input
            id="cwms-entered-by"
            type="text"
            className="form-input"
            value={formData.enteredBy || ''}
            onChange={(e) => handleChange('enteredBy', e.target.value)}
            disabled={isReadOnly}
          />
        </div>
      </div>

      {!isReadOnly && (
        <div className="sticky-form-footer">
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600 }}>
            Site {formData.cwmsSite || '—'} • Dept {formData.deptCode || '—'} • Desig {formData.designationCode || '—'}
          </span>
          <button id="btn-save-step4-cwms" type="submit" disabled={isSubmitting} className="btn btn-primary">
            <span>{isSubmitting ? 'Saving CWMS Data...' : 'Save CWMS Data & Route to IT Biometrics'}</span>
            <CheckCircle2 size={16} />
          </button>
        </div>
      )}
    </form>
  );
};
