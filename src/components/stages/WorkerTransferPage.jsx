import React, { useState, useMemo, useEffect } from 'react';
import {
  ArrowLeftRight,
  Building2,
  CheckCircle2,
  BadgeCheck,
  History,
  Search,
  ShieldCheck,
  Stethoscope,
  HardHat,
  Fingerprint,
  Home,
  FileCheck2,
  Download,
  RefreshCw,
  AlertCircle
} from 'lucide-react';
import { useWorkers } from '../../context/WorkerContext';
import { STAGES, STAGE_META } from '../../types/constants';
import {
  CWMS_DIVISIONS,
  CWMS_SITES,
  resolveCwmsCategorySkilled,
  resolveCwmsDeptFromContractor,
  resolveCwmsSiteFromLocation
} from '../../types/cwmsMasters';
import { generateEmployeeId, formatTimestamp, DEFAULT_LOCATION_CODE } from '../../services/validationService';
import { filterRecordsByDateRange } from '../../services/dateFilterUtils';
import { searchAndRankWorkers, buildWorkerSearchKeywords } from '../../services/workerSearchUtils';
import { exportAoaToExcelFile } from '../../services/excelExport';
import { SearchableSelect } from '../common/SearchableSelect';
import { DateFilterBar } from '../common/DateFilterBar';
import { ModalDialog } from '../common/ModalDialog';

const TRANSFER_REASONS = [
  'Contractor Change / Vendor Reallocation',
  'Contract Renewal Under New Agency',
  'Project / Department Transfer',
  'Site Reassignment',
  'Administrative Correction',
  'Other'
];

export const WorkerTransferPage = ({ onSelectWorkerForProcess }) => {
  const {
    workers = [],
    contractors = [],
    locations = [],
    dropdownMasters = {},
    transferWorker,
    ensureWorkerPhotos,
    refreshWorkers,
    isSyncing
  } = useWorkers();

  const [activeTab, setActiveTab] = useState('TRANSFER'); // 'TRANSFER' | 'HISTORY'
  const [workerSearch, setWorkerSearch] = useState('');
  const [selectedWorkerId, setSelectedWorkerId] = useState('');

  // New Contractor Assignment state
  const [targetContractorId, setTargetContractorId] = useState('');
  const [targetLocationCode, setTargetLocationCode] = useState('');
  const [targetWorkingLocation, setTargetWorkingLocation] = useState('');
  const [targetCwmsSite, setTargetCwmsSite] = useState('');
  const [targetDivisionCode, setTargetDivisionCode] = useState('');
  const [reason, setReason] = useState(TRANSFER_REASONS[0]);
  const [remarks, setRemarks] = useState('');

  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [transferError, setTransferError] = useState('');
  const [lastCompletedTransfer, setLastCompletedTransfer] = useState(null);

  // Transfer History filters
  const [historySearch, setHistorySearch] = useState('');
  const [historyFromDate, setHistoryFromDate] = useState('');
  const [historyToDate, setHistoryToDate] = useState('');

  const activeContractors = useMemo(
    () => (contractors || []).filter(c => c && c.companyName && c.status !== 'INACTIVE'),
    [contractors]
  );

  const activeLocations = useMemo(
    () => (locations || []).filter(l => l && l.locationCode && l.status !== 'INACTIVE'),
    [locations]
  );

  const cwmsDivisions = useMemo(
    () => (Array.isArray(dropdownMasters?.cwmsDivisions) && dropdownMasters.cwmsDivisions.length > 0
      ? dropdownMasters.cwmsDivisions
      : CWMS_DIVISIONS),
    [dropdownMasters]
  );

  const cwmsSites = useMemo(
    () => (Array.isArray(dropdownMasters?.cwmsSites) && dropdownMasters.cwmsSites.length > 0
      ? dropdownMasters.cwmsSites
      : CWMS_SITES),
    [dropdownMasters]
  );

  const matchingWorkers = useMemo(() => {
    if (!workerSearch.trim()) return workers;
    return searchAndRankWorkers(workers, workerSearch);
  }, [workers, workerSearch]);

  const selectedWorker = useMemo(() => {
    if (selectedWorkerId) {
      return workers.find(w => w.id === selectedWorkerId) || null;
    }
    return matchingWorkers[0] || workers[0] || null;
  }, [selectedWorkerId, workers, matchingWorkers]);

  useEffect(() => {
    if (!selectedWorkerId && workers.length > 0) {
      setSelectedWorkerId(workers[0].id);
    }
  }, [workers, selectedWorkerId]);

  useEffect(() => {
    if (selectedWorker?.id && selectedWorker.hasPhoto && !selectedWorker.hr?.photo) {
      void ensureWorkerPhotos?.([selectedWorker.id]);
    }
  }, [selectedWorker?.id, selectedWorker?.hasPhoto, selectedWorker?.hr?.photo, ensureWorkerPhotos]);

  // Pre-fill sensible alternative contractor & retain existing CWMS/working location defaults when worker changes
  useEffect(() => {
    if (!selectedWorker) return;
    setTransferError('');
    const currentCode = String(selectedWorker.hr?.contractorCode || '').trim().toUpperCase();
    const currentName = String(selectedWorker.hr?.contractorName || '').trim().toUpperCase();
    const alternative = activeContractors.find((c) => {
      const code = String(c.contractorCode || '').trim().toUpperCase();
      const name = String(c.companyName || '').trim().toUpperCase();
      return (code && code !== currentCode) || (name && name !== currentName);
    }) || activeContractors[0];

    setTargetContractorId(alternative?.id || '');
    setTargetLocationCode(alternative?.locationCode || selectedWorker.hr?.locationCode || DEFAULT_LOCATION_CODE);
    setTargetWorkingLocation(selectedWorker.hr?.workingLocation || '');
    setTargetCwmsSite(selectedWorker.hr?.cwmsSite || selectedWorker.cwms?.cwmsSite || '');
    setTargetDivisionCode(selectedWorker.hr?.divisionCode || selectedWorker.cwms?.divisionCode || '');
  }, [selectedWorker?.id]);

  const selectedTargetContractor = useMemo(
    () => activeContractors.find(c => c.id === targetContractorId) || {},
    [activeContractors, targetContractorId]
  );

  const resolvedLocationCode = String(
    targetLocationCode || selectedTargetContractor.locationCode || selectedWorker?.hr?.locationCode || DEFAULT_LOCATION_CODE
  ).trim().toUpperCase() || DEFAULT_LOCATION_CODE;

  const resolvedLocationName = useMemo(() => {
    const loc = activeLocations.find(l => String(l.locationCode || '').trim().toUpperCase() === resolvedLocationCode);
    return loc?.locationName || selectedTargetContractor.locationName || selectedWorker?.hr?.locationName || '';
  }, [activeLocations, resolvedLocationCode, selectedTargetContractor, selectedWorker]);

  // Preview new Employee ID excluding current ID and any historical IDs
  const previewNewEmployeeId = useMemo(() => {
    if (!selectedWorker) return '';
    const histExclusions = (selectedWorker.transferHistory || []).flatMap((h, idx) => [
      h.previousEmployeeId ? { id: `__HP_${idx}`, assignedWorkerId: h.previousEmployeeId } : null,
      h.newEmployeeId ? { id: `__HN_${idx}`, assignedWorkerId: h.newEmployeeId } : null
    ]).filter(Boolean);
    const exclusionList = [
      ...workers,
      ...(selectedWorker.assignedWorkerId ? [{ id: '__CURR_EMPID__', assignedWorkerId: selectedWorker.assignedWorkerId }] : []),
      ...histExclusions
    ];
    return generateEmployeeId(exclusionList, selectedTargetContractor.contractorCode || '', resolvedLocationCode);
  }, [selectedWorker, workers, selectedTargetContractor, resolvedLocationCode]);

  const previewCwmsSite = targetCwmsSite || selectedWorker?.hr?.cwmsSite || resolveCwmsSiteFromLocation(resolvedLocationCode);
  const previewDeptCode = resolveCwmsDeptFromContractor(selectedTargetContractor?.department || '', previewCwmsSite);
  const previewCategoryCode = resolveCwmsCategorySkilled(previewCwmsSite);

  const liveChangeRows = useMemo(() => {
    if (!selectedWorker) return [];
    const hr = selectedWorker.hr || {};
    const pairs = [
      { label: 'Employee ID', prev: selectedWorker.assignedWorkerId || '—', next: previewNewEmployeeId || '—' },
      { label: 'Contractor Agency', prev: hr.contractorName || '—', next: selectedTargetContractor.companyName || '—' },
      { label: 'Contractor Code', prev: hr.contractorCode || '—', next: selectedTargetContractor.contractorCode || '—' },
      { label: 'Contractor License', prev: hr.contractorLicense || '—', next: selectedTargetContractor.licenseNo || selectedTargetContractor.labourLicenseNo || '—' },
      { label: 'Location Code', prev: hr.locationCode || '—', next: resolvedLocationCode || '—' },
      { label: 'Location Name', prev: hr.locationName || '—', next: resolvedLocationName || '—' },
      { label: 'Working Location', prev: hr.workingLocation || '—', next: targetWorkingLocation || hr.workingLocation || '—' },
      { label: 'CWMS Site', prev: hr.cwmsSite || '—', next: previewCwmsSite || '—' },
      { label: 'CWMS Department', prev: hr.deptCode || '—', next: previewDeptCode || '—' },
      { label: 'CWMS Category', prev: hr.categoryCode || '—', next: previewCategoryCode || '—' },
      { label: 'CWMS Division', prev: hr.divisionCode || '—', next: targetDivisionCode || hr.divisionCode || '—' }
    ];
    return pairs.map(p => ({ ...p, changed: String(p.prev) !== String(p.next) }));
  }, [selectedWorker, previewNewEmployeeId, selectedTargetContractor, resolvedLocationCode, resolvedLocationName, targetWorkingLocation, previewCwmsSite, previewDeptCode, previewCategoryCode, targetDivisionCode]);

  const isSameContractorAndLoc = useMemo(() => {
    if (!selectedWorker || !selectedTargetContractor.companyName) return false;
    const prevCode = String(selectedWorker.hr?.contractorCode || '').trim().toUpperCase();
    const prevName = String(selectedWorker.hr?.contractorName || '').trim().toUpperCase();
    const nextCode = String(selectedTargetContractor.contractorCode || '').trim().toUpperCase();
    const nextName = String(selectedTargetContractor.companyName || '').trim().toUpperCase();
    const prevLoc = String(selectedWorker.hr?.locationCode || DEFAULT_LOCATION_CODE).trim().toUpperCase();
    const sameAgency = (nextCode && prevCode && nextCode === prevCode) || (!nextCode && !prevCode && nextName === prevName);
    return sameAgency && prevLoc === resolvedLocationCode;
  }, [selectedWorker, selectedTargetContractor, resolvedLocationCode]);

  const allTransferEntries = useMemo(() => {
    const rows = [];
    workers.forEach(w => {
      const history = Array.isArray(w.transferHistory) ? w.transferHistory : [];
      history.forEach(tr => {
        rows.push({
          ...tr,
          workerFullName: w.hr?.fullName || 'Unnamed Candidate',
          currentAssignedWorkerId: w.assignedWorkerId || w.id,
          currentStage: w.stage,
          currentStatus: w.status,
          mobileNumber: w.hr?.mobileNumber || '',
          idProofRef: w.hr?.idProofRef || ''
        });
      });
    });
    return rows.sort((a, b) => new Date(b.transferredAt || 0).getTime() - new Date(a.transferredAt || 0).getTime());
  }, [workers]);

  const transferredWorkersCount = useMemo(
    () => workers.filter(w => Array.isArray(w.transferHistory) && w.transferHistory.length > 0).length,
    [workers]
  );

  const filteredHistoryEntries = useMemo(() => {
    const byDate = filterRecordsByDateRange(allTransferEntries, historyFromDate, historyToDate, tr => tr.transferredAt);
    const q = historySearch.trim().toLowerCase();
    if (!q) return byDate;
    return byDate.filter(tr => {
      const hay = [
        tr.workerFullName,
        tr.workerId,
        tr.previousEmployeeId,
        tr.newEmployeeId,
        tr.previousContractorName,
        tr.previousContractorCode,
        tr.newContractorName,
        tr.newContractorCode,
        tr.reason,
        tr.transferredBy
      ].join(' ').toLowerCase();
      return hay.includes(q);
    });
  }, [allTransferEntries, historyFromDate, historyToDate, historySearch]);

  const handleOpenConfirm = (e) => {
    e.preventDefault();
    setTransferError('');
    if (!selectedWorker) {
      setTransferError('Select a worker to transfer.');
      return;
    }
    if (!selectedTargetContractor.companyName) {
      setTransferError('Select a target contractor / vendor.');
      return;
    }
    if (isSameContractorAndLoc) {
      setTransferError('Worker is already assigned to this contractor and location. Select another contractor or location.');
      return;
    }
    setIsConfirmOpen(true);
  };

  const handleExecuteTransfer = async () => {
    if (!selectedWorker || isSubmitting) return;
    setIsSubmitting(true);
    setTransferError('');
    try {
      const res = await transferWorker(selectedWorker.id, {
        targetContractorId: selectedTargetContractor.id || '',
        contractorCode: selectedTargetContractor.contractorCode || '',
        contractorName: selectedTargetContractor.companyName || '',
        contractorLicense: selectedTargetContractor.licenseNo || selectedTargetContractor.labourLicenseNo || '',
        locationCode: resolvedLocationCode,
        locationName: resolvedLocationName,
        workingLocation: targetWorkingLocation,
        divisionCode: targetDivisionCode,
        cwmsSite: previewCwmsSite,
        deptCode: previewDeptCode,
        categoryCode: previewCategoryCode,
        reason,
        remarks
      });
      if (res?.ok) {
        setIsConfirmOpen(false);
        setLastCompletedTransfer({
          worker: res.data,
          transfer: res.transfer
        });
        setRemarks('');
      } else {
        setTransferError(res?.error || 'Transfer failed.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleExportHistoryExcel = () => {
    const headers = [
      'Transfer ID',
      'Transfer Date',
      'Worker Ref ID',
      'Worker Name',
      'Previous Employee ID',
      'New Employee ID',
      'Previous Contractor',
      'Previous Contractor Code',
      'New Contractor',
      'New Contractor Code',
      'Previous Location',
      'New Location',
      'Carried-Forward Stage',
      'Carried-Forward Status',
      'Reason',
      'Remarks',
      'Changed Fields',
      'Transferred By'
    ];
    const rows = filteredHistoryEntries.map(tr => [
      tr.transferId,
      formatTimestamp(tr.transferredAt),
      tr.workerId,
      tr.workerFullName,
      tr.previousEmployeeId || '—',
      tr.newEmployeeId || '—',
      tr.previousContractorName || '—',
      tr.previousContractorCode || '—',
      tr.newContractorName || '—',
      tr.newContractorCode || '—',
      tr.previousLocationCode || '—',
      tr.newLocationCode || '—',
      STAGE_META[tr.carriedForwardStage]?.title || `Stage ${tr.carriedForwardStage}`,
      tr.carriedForwardStatus || '—',
      tr.reason || '—',
      tr.remarks || '—',
      (tr.changes || []).map(c => `${c.label}: ${c.from} -> ${c.to}`).join(' | '),
      tr.transferredBy || tr.transferredByEmail || '—'
    ]);
    exportAoaToExcelFile(
      headers,
      rows,
      'Transfer History',
      `Lloyds_Worker_Transfer_History_${new Date().toISOString().slice(0, 10)}.xlsx`
    );
  };

  const workerStageMeta = selectedWorker ? (STAGE_META[selectedWorker.stage] || STAGE_META[STAGES.HR]) : null;
  const retainedBadges = selectedWorker ? [
    { label: 'HR Profile', ok: true, icon: BadgeCheck },
    { label: 'Medical Exam', ok: Boolean(selectedWorker.medical), detail: selectedWorker.medical?.fitnessStatus, icon: Stethoscope },
    { label: 'Safety Induction', ok: Boolean(selectedWorker.safety?.briefingDone), detail: selectedWorker.safety?.safetyOfficerName, icon: HardHat },
    { label: 'CWMS Data', ok: Boolean(selectedWorker.cwms || selectedWorker.hr?.cwmsEnteredAt), icon: Building2 },
    { label: 'IT Biometric', ok: Boolean(selectedWorker.it?.faceBiometricRegistered || selectedWorker.it), detail: selectedWorker.it?.cwmsSyncStatus, icon: Fingerprint },
    { label: 'Camp Allocation', ok: Boolean(selectedWorker.camp?.campName), detail: selectedWorker.camp?.bedNumber, icon: Home },
    { label: 'Aadhaar / Photo', ok: Boolean(selectedWorker.hasPhoto || selectedWorker.hasAadhaarDoc || selectedWorker.hr?.photo || selectedWorker.hr?.aadhaarCardUrl), icon: FileCheck2 }
  ] : [];

  return (
    <div>
      {/* Header */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '1rem',
        marginBottom: '1.25rem'
      }}>
        <div>
          <div style={{ fontSize: '0.74rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)' }}>
            HR &amp; Compliance • Contractor Reallocation Without Record Loss
          </div>
          <h1 style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
            Worker Transfer Management
          </h1>
          <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
            Transfer workers to a new contractor with fresh Employee ID generation while retaining Medical, Safety, Biometrics, Camp &amp; all completed induction stages.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            id="btn-transfer-tab-execute"
            className={`btn ${activeTab === 'TRANSFER' ? 'btn-primary' : 'btn-secondary'}`}
            style={{ minHeight: '44px' }}
            onClick={() => setActiveTab('TRANSFER')}
          >
            <ArrowLeftRight size={16} />
            <span>New Transfer</span>
          </button>
          <button
            type="button"
            id="btn-transfer-tab-history"
            className={`btn ${activeTab === 'HISTORY' ? 'btn-primary' : 'btn-secondary'}`}
            style={{ minHeight: '44px' }}
            onClick={() => setActiveTab('HISTORY')}
          >
            <History size={16} />
            <span>Transfer History ({allTransferEntries.length})</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="dashboard-grid" style={{ marginBottom: '1.25rem' }}>
        <div className="stat-card">
          <div className="stat-info">
            <h3>Eligible Workforce</h3>
            <div className="stat-value">{workers.length}</div>
            <div className="stat-sub">Available for contractor transfer</div>
          </div>
          <div className="stat-icon" style={{ backgroundColor: 'var(--info-bg)', color: 'var(--info-solid)' }}>
            <Building2 size={22} />
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-info">
            <h3>Transferred Workers</h3>
            <div className="stat-value" style={{ color: 'var(--brand-primary)' }}>{transferredWorkersCount}</div>
            <div className="stat-sub">Unique employees transferred</div>
          </div>
          <div className="stat-icon" style={{ backgroundColor: 'rgba(211,47,47,0.1)', color: 'var(--brand-primary)' }}>
            <ArrowLeftRight size={22} />
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-info">
            <h3>Total Transfer Events</h3>
            <div className="stat-value" style={{ color: 'var(--success-solid)' }}>{allTransferEntries.length}</div>
            <div className="stat-sub">Complete immutable audit trail</div>
          </div>
          <div className="stat-icon" style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success-solid)' }}>
            <History size={22} />
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-info">
            <h3>Induction Carry-Forward</h3>
            <div className="stat-value" style={{ color: 'var(--success-solid)' }}>100%</div>
            <div className="stat-sub">Zero completed stages reset</div>
          </div>
          <div className="stat-icon" style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success-solid)' }}>
            <ShieldCheck size={22} />
          </div>
        </div>
      </div>

      {activeTab === 'TRANSFER' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
          {/* Completed Transfer Receipt Banner */}
          {lastCompletedTransfer?.transfer && (
            <div style={{
              backgroundColor: 'var(--success-bg)',
              border: '1.5px solid var(--success-solid)',
              borderRadius: 'var(--radius-md)',
              padding: '1rem 1.15rem'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.5rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 800, color: 'var(--success-text)' }}>
                  <CheckCircle2 size={20} />
                  <span>
                    Contractor Transfer Recorded ({lastCompletedTransfer.transfer.transferId}) — New Employee ID: {lastCompletedTransfer.transfer.newEmployeeId}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ fontSize: '0.76rem', padding: '0.35rem 0.7rem' }}
                  onClick={() => setActiveTab('HISTORY')}
                >
                  View in Transfer History
                </button>
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-primary)' }}>
                <strong>{lastCompletedTransfer.worker?.hr?.fullName}</strong> moved from{' '}
                <strong>{lastCompletedTransfer.transfer.previousContractorName}</strong> ({lastCompletedTransfer.transfer.previousEmployeeId || '—'}) to{' '}
                <strong>{lastCompletedTransfer.transfer.newContractorName}</strong> ({lastCompletedTransfer.transfer.newEmployeeId}).{' '}
                All prior induction records remained intact at <strong>{STAGE_META[lastCompletedTransfer.transfer.carriedForwardStage]?.title || `Stage ${lastCompletedTransfer.transfer.carriedForwardStage}`}</strong>.
              </div>
            </div>
          )}

          {/* Worker Picker Bar */}
          <div className="form-card" style={{ marginBottom: 0 }}>
            <div className="form-section-header">
              <h3>
                <Search size={18} color="var(--brand-primary)" />
                <span>Step 1: Select Worker to Transfer</span>
              </h3>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ minHeight: '38px', fontSize: '0.78rem' }}
                disabled={isSyncing}
                onClick={() => refreshWorkers?.(true)}
              >
                <RefreshCw size={14} style={{ animation: isSyncing ? 'spin 1s linear infinite' : 'none' }} />
                <span>Refresh Roster</span>
              </button>
            </div>

            <div className="form-grid">
              <div className="form-group">
                <label htmlFor="transfer-worker-search">Quick Filter Worker</label>
                <input
                  id="transfer-worker-search"
                  type="text"
                  className="form-input"
                  placeholder="Search by name, Employee ID, Aadhaar, mobile or contractor..."
                  value={workerSearch}
                  onChange={(e) => setWorkerSearch(e.target.value)}
                />
              </div>

              <div className="form-group" style={{ gridColumn: 'span 2' }}>
                <label htmlFor="transfer-worker-select">Selected Worker Record ({matchingWorkers.length} matched)</label>
                <SearchableSelect
                  id="transfer-worker-select"
                  className="form-select"
                  value={selectedWorker?.id || ''}
                  onChange={(e) => setSelectedWorkerId(e.target.value)}
                  searchPlaceholder="Type worker name or Employee ID..."
                >
                  {matchingWorkers.length === 0 ? (
                    <option value="">-- No Matching Workers --</option>
                  ) : (
                    matchingWorkers.map(w => (
                      <option key={w.id} value={w.id} data-keywords={buildWorkerSearchKeywords(w)}>
                        {(w.assignedWorkerId || w.id)} — {w.hr?.fullName || 'Unnamed'} ({w.hr?.contractorName || 'No Contractor'}) [{STAGE_META[w.stage]?.title || `Stage ${w.stage}`}]
                      </option>
                    ))
                  )}
                </SearchableSelect>
              </div>
            </div>
          </div>

          {selectedWorker && (
            <form onSubmit={handleOpenConfirm}>
              {/* Side-by-side Previous vs New Contractor Details */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 380px), 1fr))',
                gap: '1.15rem',
                marginBottom: '1.15rem'
              }}>
                {/* LEFT: Previous Contractor Details */}
                <div className="form-card" style={{ marginBottom: 0, borderTop: '3px solid var(--text-secondary)' }}>
                  <div className="form-section-header">
                    <h3>
                      <Building2 size={18} color="var(--text-secondary)" />
                      <span>Previous / Current Contractor Details</span>
                    </h3>
                    <span className="badge badge-neutral">Current Record</span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', marginBottom: '1rem', padding: '0.75rem', borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--bg-surface-subtle)', border: '1px solid var(--border-light)' }}>
                    <div style={{
                      width: '54px',
                      height: '62px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-medium)',
                      overflow: 'hidden',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: 'var(--bg-surface)',
                      flexShrink: 0
                    }}>
                      {selectedWorker.hr?.photo ? (
                        <img src={selectedWorker.hr.photo} alt={selectedWorker.hr?.fullName} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      ) : (
                        <span style={{ fontWeight: 800, color: 'var(--brand-primary)' }}>{selectedWorker.hr?.fullName?.charAt(0) || 'W'}</span>
                      )}
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 800, fontSize: '1rem', color: 'var(--text-primary)' }}>{selectedWorker.hr?.fullName || 'Unnamed'}</div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                        Ref: {selectedWorker.id} • Mobile: {selectedWorker.hr?.mobileNumber || '—'}
                      </div>
                      <div style={{ marginTop: '0.3rem', display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                        <span className="badge badge-info">{workerStageMeta?.title || `Stage ${selectedWorker.stage}`}</span>
                        <span className={`badge ${selectedWorker.stage >= 7 ? 'badge-success' : 'badge-warning'}`}>
                          {selectedWorker.status || 'IN_PROGRESS'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))', gap: '0.6rem', fontSize: '0.8rem' }}>
                    <div style={{ padding: '0.55rem', backgroundColor: 'var(--bg-surface-subtle)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-light)' }}>
                      <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>Previous Employee ID</div>
                      <div style={{ fontFamily: 'var(--font-family-mono)', fontWeight: 800, marginTop: '2px' }}>{selectedWorker.assignedWorkerId || '—'}</div>
                    </div>
                    <div style={{ padding: '0.55rem', backgroundColor: 'var(--bg-surface-subtle)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-light)' }}>
                      <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>Previous Contractor Code</div>
                      <div style={{ fontFamily: 'var(--font-family-mono)', fontWeight: 700, marginTop: '2px' }}>{selectedWorker.hr?.contractorCode || '—'}</div>
                    </div>
                    <div style={{ padding: '0.55rem', backgroundColor: 'var(--bg-surface-subtle)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-light)', gridColumn: '1 / -1' }}>
                      <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>Previous Contractor / Vendor Name</div>
                      <div style={{ fontWeight: 700, marginTop: '2px' }}>{selectedWorker.hr?.contractorName || '—'}</div>
                    </div>
                    <div style={{ padding: '0.55rem', backgroundColor: 'var(--bg-surface-subtle)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-light)' }}>
                      <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>License No.</div>
                      <div style={{ fontWeight: 600, marginTop: '2px' }}>{selectedWorker.hr?.contractorLicense || '—'}</div>
                    </div>
                    <div style={{ padding: '0.55rem', backgroundColor: 'var(--bg-surface-subtle)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-light)' }}>
                      <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>Location</div>
                      <div style={{ fontWeight: 600, marginTop: '2px' }}>{selectedWorker.hr?.locationCode || '15'} — {selectedWorker.hr?.locationName || '—'}</div>
                    </div>
                  </div>

                  {/* Retained Records Box */}
                  <div style={{ marginTop: '1rem', padding: '0.75rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--success-border)', backgroundColor: 'var(--success-bg)' }}>
                    <div style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--success-text)', marginBottom: '0.45rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                      <ShieldCheck size={15} />
                      <span>Carried Forward &amp; Retained Records (Not Marked Pending)</span>
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                      {retainedBadges.map(item => {
                        const IconComp = item.icon;
                        return (
                          <span
                            key={item.label}
                            className={`badge ${item.ok ? 'badge-success' : 'badge-neutral'}`}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.7rem' }}
                          >
                            <IconComp size={12} />
                            <span>{item.label}: {item.ok ? (item.detail || 'Retained') : 'None Yet'}</span>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* RIGHT: New Contractor Assignment */}
                <div className="form-card" style={{ marginBottom: 0, borderTop: '3px solid var(--brand-primary)' }}>
                  <div className="form-section-header">
                    <h3>
                      <ArrowLeftRight size={18} color="var(--brand-primary)" />
                      <span>New Contractor / Vendor Details</span>
                    </h3>
                    <span className="badge badge-info">Target Assignment</span>
                  </div>

                  <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
                    <div className="form-group">
                      <label htmlFor="transfer-new-contractor">New Contractor / Vendor <span className="required">*</span></label>
                      <SearchableSelect
                        id="transfer-new-contractor"
                        className="form-select"
                        value={targetContractorId}
                        onChange={(e) => {
                          const cId = e.target.value;
                          setTargetContractorId(cId);
                          const matched = activeContractors.find(c => c.id === cId);
                          if (matched?.locationCode) setTargetLocationCode(matched.locationCode);
                        }}
                        searchPlaceholder="Search target contractor code or name..."
                      >
                        <option value="">-- Select Target Contractor --</option>
                        {activeContractors.map(c => (
                          <option key={c.id} value={c.id}>
                            {c.contractorCode ? `${c.contractorCode} — ${c.companyName}` : c.companyName}
                          </option>
                        ))}
                      </SearchableSelect>
                    </div>

                    <div style={{
                      padding: '0.75rem 0.9rem',
                      borderRadius: 'var(--radius-sm)',
                      backgroundColor: 'rgba(211, 47, 47, 0.06)',
                      border: '1px dashed var(--brand-primary)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '0.5rem'
                    }}>
                      <div>
                        <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                          Auto-Generated New Employee ID
                        </div>
                        <div style={{ fontFamily: 'var(--font-family-mono)', fontSize: '1.1rem', fontWeight: 800, color: 'var(--brand-primary)' }}>
                          {previewNewEmployeeId || '—'}
                        </div>
                      </div>
                      <span className="badge badge-info">Auto-Allocated on Transfer</span>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))', gap: '0.75rem' }}>
                      <div className="form-group">
                        <label htmlFor="transfer-location">Plant Location</label>
                        <SearchableSelect
                          id="transfer-location"
                          className="form-select"
                          value={resolvedLocationCode}
                          onChange={(e) => setTargetLocationCode(e.target.value)}
                        >
                          {activeLocations.map(l => (
                            <option key={l.locationCode} value={l.locationCode}>
                              {l.locationCode} — {l.locationName}
                            </option>
                          ))}
                        </SearchableSelect>
                      </div>

                      <div className="form-group">
                        <label htmlFor="transfer-cwms-site">CWMS Site</label>
                        <SearchableSelect
                          id="transfer-cwms-site"
                          className="form-select"
                          value={targetCwmsSite}
                          onChange={(e) => setTargetCwmsSite(e.target.value)}
                        >
                          <option value="">-- Retain Current ({selectedWorker.hr?.cwmsSite || 'None'}) --</option>
                          {cwmsSites.map(s => (
                            <option key={s.value} value={s.value}>{s.value} — {s.label}</option>
                          ))}
                        </SearchableSelect>
                      </div>

                      <div className="form-group">
                        <label htmlFor="transfer-division">CWMS Division</label>
                        <SearchableSelect
                          id="transfer-division"
                          className="form-select"
                          value={targetDivisionCode}
                          onChange={(e) => setTargetDivisionCode(e.target.value)}
                        >
                          <option value="">-- Retain Current ({selectedWorker.hr?.divisionCode || 'None'}) --</option>
                          {cwmsDivisions.map(d => (
                            <option key={d.value} value={d.value}>{d.value} — {d.label}</option>
                          ))}
                        </SearchableSelect>
                      </div>

                      <div className="form-group">
                        <label htmlFor="transfer-working-loc">Working Location</label>
                        <input
                          id="transfer-working-loc"
                          type="text"
                          className="form-input"
                          value={targetWorkingLocation}
                          onChange={(e) => setTargetWorkingLocation(e.target.value.toUpperCase())}
                          placeholder="Enter working site / area"
                        />
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: '0.75rem' }}>
                      <div className="form-group">
                        <label htmlFor="transfer-reason">Transfer Reason</label>
                        <SearchableSelect
                          id="transfer-reason"
                          className="form-select"
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                        >
                          {TRANSFER_REASONS.map(r => (
                            <option key={r} value={r}>{r}</option>
                          ))}
                        </SearchableSelect>
                      </div>

                      <div className="form-group">
                        <label htmlFor="transfer-remarks">Audit Remarks (Optional)</label>
                        <input
                          id="transfer-remarks"
                          type="text"
                          className="form-input"
                          value={remarks}
                          onChange={(e) => setRemarks(e.target.value)}
                          placeholder="e.g. Approved via HR Transfer Memo #..."
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Record of All Changes Table */}
              <div className="form-card" style={{ marginBottom: 0 }}>
                <div className="form-section-header">
                  <h3>
                    <BadgeCheck size={18} color="var(--brand-primary)" />
                    <span>Clear Record of Transfer Changes</span>
                  </h3>
                  <span className="badge badge-info">
                    {liveChangeRows.filter(r => r.changed).length} Field(s) Updated • Stage {selectedWorker.stage} Carried Forward
                  </span>
                </div>

                <div className="table-container" style={{ marginBottom: '1rem' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Field</th>
                        <th>Previous Contractor Value</th>
                        <th>New Contractor Value</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {liveChangeRows.map(row => (
                        <tr key={row.label} style={{ backgroundColor: row.changed ? 'rgba(211, 47, 47, 0.03)' : 'transparent' }}>
                          <td style={{ fontWeight: 700 }}>{row.label}</td>
                          <td style={{ color: 'var(--text-secondary)' }}>{row.prev}</td>
                          <td style={{ fontWeight: row.changed ? 800 : 600, color: row.changed ? 'var(--brand-primary)' : 'var(--text-primary)' }}>
                            {row.next}
                          </td>
                          <td>
                            <span className={`badge ${row.changed ? 'badge-warning' : 'badge-neutral'}`}>
                              {row.changed ? 'Updated' : 'Unchanged'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {transferError && (
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    padding: '0.7rem 0.9rem',
                    borderRadius: 'var(--radius-sm)',
                    backgroundColor: 'var(--danger-bg)',
                    border: '1px solid var(--danger-border)',
                    color: 'var(--danger-text)',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    marginBottom: '0.85rem'
                  }}>
                    <AlertCircle size={16} />
                    <span>{transferError}</span>
                  </div>
                )}

                <div className="sticky-form-footer">
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                    Completed Medical, Safety, CWMS, Biometrics &amp; Camp records stay preserved; completed steps remain completed.
                  </div>
                  <button
                    type="submit"
                    id="btn-execute-worker-transfer"
                    className="btn btn-primary"
                    disabled={isSubmitting || isSameContractorAndLoc}
                    style={{ minHeight: '44px' }}
                  >
                    <ArrowLeftRight size={16} />
                    <span>Transfer Contractor &amp; Generate New Employee ID</span>
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      ) : (
        /* TRANSFER HISTORY REGISTER TAB */
        <div className="form-card" style={{ marginBottom: 0 }}>
          <div className="form-section-header" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
            <h3>
              <History size={18} color="var(--brand-primary)" />
              <span>Worker Contractor Transfer History ({filteredHistoryEntries.length})</span>
            </h3>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ minHeight: '40px', fontSize: '0.8rem' }}
              disabled={filteredHistoryEntries.length === 0}
              onClick={handleExportHistoryExcel}
            >
              <Download size={15} />
              <span>Export Transfer Audit (.xlsx)</span>
            </button>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center', marginBottom: '1rem' }}>
            <div style={{ flex: '1 1 260px', position: 'relative' }}>
              <input
                type="text"
                className="form-input"
                placeholder="Search worker name, old/new Employee ID, contractor, reason..."
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
              />
            </div>
            <DateFilterBar
              idPrefix="worker-transfer-history-date"
              fromDate={historyFromDate}
              toDate={historyToDate}
              onFromDateChange={setHistoryFromDate}
              onToDateChange={setHistoryToDate}
              onReset={() => {
                setHistoryFromDate('');
                setHistoryToDate('');
              }}
              showDateBasis={false}
              label="Transfer Date:"
            />
          </div>

          {filteredHistoryEntries.length === 0 ? (
            <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
              No contractor transfers recorded for the selected filters yet.
            </div>
          ) : (
            <div className="table-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Transfer Date</th>
                    <th>Worker</th>
                    <th>Previous Contractor &amp; ID</th>
                    <th>New Contractor &amp; ID</th>
                    <th>Carried-Forward Stage</th>
                    <th>Changes Recorded</th>
                    <th>Transferred By</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredHistoryEntries.map(tr => (
                    <tr key={tr.transferId}>
                      <td style={{ whiteSpace: 'nowrap', fontSize: '0.78rem' }}>
                        <div style={{ fontWeight: 700 }}>{formatTimestamp(tr.transferredAt)}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontFamily: 'var(--font-family-mono)' }}>{tr.transferId}</div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 800 }}>{tr.workerFullName}</div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Ref: {tr.workerId}</div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 700 }}>{tr.previousContractorName || '—'}</div>
                        <div style={{ fontSize: '0.74rem', fontFamily: 'var(--font-family-mono)', color: 'var(--text-secondary)' }}>
                          ID: {tr.previousEmployeeId || '—'} ({tr.previousLocationCode || '—'})
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 800, color: 'var(--brand-primary)' }}>{tr.newContractorName || '—'}</div>
                        <div style={{ fontSize: '0.74rem', fontFamily: 'var(--font-family-mono)', fontWeight: 700 }}>
                          New ID: {tr.newEmployeeId || '—'} ({tr.newLocationCode || '—'})
                        </div>
                      </td>
                      <td>
                        <span className="badge badge-success">
                          {STAGE_META[tr.carriedForwardStage]?.title || `Stage ${tr.carriedForwardStage}`} ({tr.carriedForwardStatus})
                        </span>
                        {onSelectWorkerForProcess && (
                          <div style={{ marginTop: '4px' }}>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ padding: '0.2rem 0.5rem', fontSize: '0.7rem' }}
                              onClick={() => {
                                const wObj = workers.find(w => w.id === tr.workerId);
                                if (wObj) onSelectWorkerForProcess(wObj);
                              }}
                            >
                              Open Worker
                            </button>
                          </div>
                        )}
                      </td>
                      <td style={{ fontSize: '0.75rem', maxWidth: '300px' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                          {(tr.changes || []).map(c => (
                            <div key={c.field}>
                              <strong>{c.label}:</strong> {c.from} → <span style={{ color: 'var(--brand-primary)', fontWeight: 700 }}>{c.to}</span>
                            </div>
                          ))}
                          {tr.reason && (
                            <div style={{ color: 'var(--text-muted)', marginTop: '2px' }}>
                              <em>Reason: {tr.reason}</em>
                            </div>
                          )}
                        </div>
                      </td>
                      <td style={{ fontSize: '0.78rem' }}>
                        <div style={{ fontWeight: 700 }}>{tr.transferredBy || 'HR Officer'}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{tr.transferredByRole || 'HR'}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Confirmation Modal */}
      {isConfirmOpen && selectedWorker && (
        <ModalDialog
          maxWidth="620px"
          onClose={() => !isSubmitting && setIsConfirmOpen(false)}
          ariaLabelledBy="confirm-transfer-title"
        >
          <div className="modal-header">
            <h3 id="confirm-transfer-title" style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>
              Confirm Worker Contractor Transfer
            </h3>
          </div>
          <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', fontSize: '0.84rem' }}>
            <div>
              You are transferring <strong>{selectedWorker.hr?.fullName}</strong>:
            </div>
            <div style={{ padding: '0.75rem', borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--bg-surface-subtle)', border: '1px solid var(--border-light)' }}>
              <div><strong>From:</strong> {selectedWorker.hr?.contractorName || '—'} ({selectedWorker.assignedWorkerId || '—'})</div>
              <div style={{ marginTop: '4px', color: 'var(--brand-primary)' }}>
                <strong>To:</strong> {selectedTargetContractor.companyName} (New Employee ID: <strong>{previewNewEmployeeId}</strong>)
              </div>
              <div style={{ marginTop: '4px', color: 'var(--success-text)' }}>
                <strong>Retained Stage:</strong> {workerStageMeta?.title} ({selectedWorker.status}) — all completed medical, safety, biometric, CWMS &amp; camp records remain active.
              </div>
            </div>
          </div>
          <div className="modal-footer">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={isSubmitting}
              onClick={() => setIsConfirmOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              id="btn-confirm-transfer-submit"
              className="btn btn-primary"
              disabled={isSubmitting}
              onClick={handleExecuteTransfer}
            >
              <CheckCircle2 size={15} />
              <span>{isSubmitting ? 'Processing Transfer...' : 'Confirm Transfer'}</span>
            </button>
          </div>
        </ModalDialog>
      )}
    </div>
  );
};
