import React, { useState, useEffect } from 'react';
import {
  FileText,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Home,
  ShieldAlert,
  ArrowRight,
  Printer,
  Stethoscope,
  HardHat,
  Fingerprint,
  UserCheck,
  CreditCard,
  Camera,
  Phone,
  Search,
  RotateCcw,
  QrCode,
  Pencil,
  X,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  UploadCloud
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useWorkers } from '../../context/WorkerContext';
import { STAGES, STAGE_META, ROLES } from '../../types/constants';
import { formatTimestamp, formatDuration, getMedicalFitnessMeta } from '../../services/validationService';
import { WorkerQrCode } from '../common/WorkerQrCode';
import { WorkerPhotoLightbox } from '../common/WorkerPhotoLightbox';

export const WorkerTable = ({ onOpenProcessModal, onViewInductionDoc, onGenerateIdCard, onOpenAdminOverride }) => {
  const { currentRole } = useAuth();
  const { workers, searchQuery, setSearchQuery, selectedStageFilter, isSyncing, refreshWorkers, pushWorkerToCwms } = useWorkers();
  const [pushingCwmsId, setPushingCwmsId] = useState(null);
  const [cwmsApiBanner, setCwmsApiBanner] = useState(null);
  const getDefaultTab = (role) => (
    role === ROLES.MEDICAL || role === ROLES.SAFETY || role === ROLES.IT || role === ROLES.CAMP
      ? 'PENDING'
      : 'ALL'
  );
  const [stageQueueTab, setStageQueueTab] = useState(() => getDefaultTab(currentRole));
  const [searchInput, setSearchInput] = useState(searchQuery || '');
  const [qrModalWorker, setQrModalWorker] = useState(null);
  const [lightboxWorker, setLightboxWorker] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [sortConfig, setSortConfig] = useState({ key: 'createdAt', direction: 'desc' });
  const [colFilters, setColFilters] = useState({
    workerId: '',
    tokenNumber: '',
    candidate: '',
    tradeContractor: '',
    col1: '',
    col2: '',
    col3: '',
    timeline: ''
  });

  const updateColFilter = (field, value) => {
    setColFilters(prev => ({ ...prev, [field]: value }));
  };

  const hasColFilters = Object.values(colFilters).some(v => String(v || '').trim() !== '');
  const clearColFilters = () => {
    setColFilters({
      workerId: '',
      tokenNumber: '',
      candidate: '',
      tradeContractor: '',
      col1: '',
      col2: '',
      col3: '',
      timeline: ''
    });
  };

  const toggleSort = (key) => {
    setSortConfig(prev =>
      prev.key === key
        ? { key, direction: prev.direction === 'asc' ? 'desc' : 'asc' }
        : { key, direction: 'asc' }
    );
  };

  const renderSortIcon = (key) => {
    if (sortConfig.key !== key) return <ArrowUpDown size={12} style={{ opacity: 0.45, flexShrink: 0 }} />;
    return sortConfig.direction === 'asc'
      ? <ArrowUp size={12} style={{ color: 'var(--brand-primary)', flexShrink: 0 }} />
      : <ArrowDown size={12} style={{ color: 'var(--brand-primary)', flexShrink: 0 }} />;
  };

  const SortableTh = ({ sortKey, label, align = 'left' }) => (
    <th
      onClick={() => toggleSort(sortKey)}
      style={{ cursor: 'pointer', userSelect: 'none', textAlign: align }}
      title={`Sort by ${label}`}
    >
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
        <span>{label}</span>
        {renderSortIcon(sortKey)}
      </span>
    </th>
  );

  useEffect(() => {
    setStageQueueTab(getDefaultTab(currentRole));
    setCurrentPage(1);
    clearColFilters();
  }, [currentRole]);

  useEffect(() => {
    setSearchInput(searchQuery || '');
  }, [searchQuery]);

  // Helper to identify whether the logged-in department has completed its own stage for a worker
  const isStageCompletedForRole = (w, role) => {
    if (role === ROLES.HR) return w.stage !== STAGES.HR;
    if (role === ROLES.MEDICAL) return Boolean(w.medical?.fitnessStatus);
    if (role === ROLES.SAFETY) return Boolean(w.safety?.briefingDone);
    if (role === ROLES.IT) return Boolean(w.it?.faceBiometricRegistered || w.it?.itAdminSignature);
    if (role === ROLES.CAMP) return w.stage === STAGES.COMPLETED || Boolean(w.camp?.campName);
    return w.stage === STAGES.COMPLETED;
  };

  // Helper to determine if current department has an active pending action on this worker
  const canProcessWorker = (worker) => {
    if (currentRole === ROLES.ADMIN) return worker.stage !== STAGES.COMPLETED;
    if (currentRole === ROLES.HR) return worker.stage === STAGES.HR;
    if (currentRole === ROLES.MEDICAL) return worker.stage === STAGES.MEDICAL;
    if (currentRole === ROLES.SAFETY) return worker.stage === STAGES.SAFETY;
    if (currentRole === ROLES.IT) return worker.stage === STAGES.IT;
    if (currentRole === ROLES.CAMP) return worker.stage === STAGES.CAMP;
    return false;
  };

  // 1. Strict Department Data Scoping (Each department sees pending + completed workers they handled)
  const scopedWorkers = workers.filter(w => {
    if (currentRole === ROLES.ADMIN) return true; // Admin sees all
    if (currentRole === ROLES.HR) {
      // HR sees workers in HR intake and all workers they registered
      return true;
    }
    if (currentRole === ROLES.MEDICAL) {
      // Medical sees workers waiting for Medical (Stage 2) or evaluated by Medical
      return w.stage === STAGES.MEDICAL || w.stage === STAGES.FLAGGED || Boolean(w.medical?.fitnessStatus);
    }
    if (currentRole === ROLES.SAFETY) {
      // Safety sees workers certified FIT by Medical and currently in Safety or briefed
      return w.stage === STAGES.SAFETY || Boolean(w.safety?.briefingDone);
    }
    if (currentRole === ROLES.IT) {
      // IT sees workers who passed Safety and need IT biometrics or are enrolled
      return w.stage === STAGES.IT || Boolean(w.it?.faceBiometricRegistered || w.it?.itAdminSignature);
    }
    if (currentRole === ROLES.CAMP) {
      // Camp sees workers who completed IT and need housing, or completed workers
      return w.stage === STAGES.CAMP || w.stage === STAGES.COMPLETED || Boolean(w.camp?.campName);
    }
    return false;
  });

  const pendingCount = scopedWorkers.filter(w => canProcessWorker(w)).length;
  const completedByStageCount = scopedWorkers.filter(w => isStageCompletedForRole(w, currentRole)).length;

  // 2. Filter by queue tab / Admin stage filter, global search, and column bar filters
  const filteredWorkers = scopedWorkers.filter(w => {
    if (currentRole === ROLES.ADMIN) {
      if (selectedStageFilter !== 'ALL' && w.stage !== selectedStageFilter) return false;
    } else {
      if (stageQueueTab === 'PENDING' && !canProcessWorker(w)) return false;
      if (stageQueueTab === 'COMPLETED' && !isStageCompletedForRole(w, currentRole)) return false;
    }

    const activeQuery = (searchQuery || searchInput).trim();
    if (activeQuery) {
      const q = activeQuery.toLowerCase();
      const qCompact = q.replace(/\s+/g, '');
      const matchName = w.hr?.fullName?.toLowerCase().includes(q);
      const matchId = w.assignedWorkerId?.toLowerCase().includes(q) || w.id?.toLowerCase().includes(q);
      const matchToken = String(w.hr?.tokenNumber || '').toLowerCase().includes(q);
      const matchAadhaar = qCompact
        ? String(w.hr?.idProofRef || '').toLowerCase().replace(/\s+/g, '').includes(qCompact)
        : false;
      const matchContractor = w.hr?.contractorName?.toLowerCase().includes(q);
      const matchTrade = w.hr?.trade?.toLowerCase().includes(q);
      const matchMobile = w.hr?.mobileNumber?.includes(q);
      if (!(matchName || matchId || matchToken || matchAadhaar || matchContractor || matchTrade || matchMobile)) {
        return false;
      }
    }

    if (colFilters.workerId.trim()) {
      const f = colFilters.workerId.trim().toLowerCase();
      const hay = `${w.assignedWorkerId || ''} ${w.id || ''}`.toLowerCase();
      if (!hay.includes(f)) return false;
    }
    if (colFilters.tokenNumber.trim()) {
      const f = colFilters.tokenNumber.trim().toLowerCase();
      const hay = String(w.hr?.tokenNumber || '').toLowerCase();
      if (!hay.includes(f)) return false;
    }
    if (colFilters.candidate.trim()) {
      const f = colFilters.candidate.trim().toLowerCase();
      const hay = `${w.hr?.fullName || ''} ${w.hr?.fatherHusbandName || ''} ${w.hr?.mobileNumber || ''} ${w.hr?.idProofRef || ''}`.toLowerCase();
      if (!hay.includes(f)) return false;
    }
    if (colFilters.tradeContractor.trim()) {
      const f = colFilters.tradeContractor.trim().toLowerCase();
      const hay = `${w.hr?.trade || ''} ${w.hr?.contractorCode || ''} ${w.hr?.contractorName || ''}`.toLowerCase();
      if (!hay.includes(f)) return false;
    }
    if (colFilters.col1.trim()) {
      const f = colFilters.col1.trim().toLowerCase();
      let hay = '';
      if (currentRole === ROLES.ADMIN) hay = `${STAGE_META[w.stage]?.label || ''} stage ${w.stage}`;
      else if (currentRole === ROLES.HR) hay = `${w.hr?.emergencyPerson || ''} ${w.hr?.emergencyMobile || ''}`;
      else if (currentRole === ROLES.MEDICAL) hay = `${w.medical?.bloodGroup || ''} ${w.medical?.bpSystolic || ''}/${w.medical?.bpDiastolic || ''} ${w.medical?.spo2 || ''}`;
      else if (currentRole === ROLES.SAFETY) hay = `${w.medical?.fitnessStatus || ''}`;
      else if (currentRole === ROLES.IT) hay = `${w.assignedWorkerId || 'TO BE GENERATED'}`;
      else if (currentRole === ROLES.CAMP) hay = `${w.assignedWorkerId || ''}`;
      if (!hay.toLowerCase().includes(f)) return false;
    }
    if (colFilters.col2.trim()) {
      const f = colFilters.col2.trim().toLowerCase();
      let hay = '';
      if (currentRole === ROLES.ADMIN) hay = `${w.medical?.fitnessStatus || 'Pending'}`;
      else if (currentRole === ROLES.HR) hay = `${STAGE_META[w.stage]?.label || ''} ${w.status || ''}`;
      else if (currentRole === ROLES.MEDICAL) hay = `${w.medical?.alcoholTest || ''}`;
      else if (currentRole === ROLES.SAFETY) hay = `${w.safety?.briefingDone ? 'BRIEFING COMPLETED' : 'PENDING BRIEFING'}`;
      else if (currentRole === ROLES.IT) hay = `${w.it?.faceBiometricRegistered ? 'ENROLLED YES' : 'PENDING NO'}`;
      else if (currentRole === ROLES.CAMP) hay = `${w.camp?.campName || 'Awaiting Housing'} ${w.camp?.blockNumber || ''} ${w.camp?.roomNumber || ''} ${w.camp?.bedNumber || ''}`;
      if (!hay.toLowerCase().includes(f)) return false;
    }
    if (colFilters.col3.trim()) {
      const f = colFilters.col3.trim().toLowerCase();
      let hay = '';
      if (currentRole === ROLES.ADMIN) hay = `${w.camp?.campName || 'Unallocated'} ${w.camp?.bedNumber || ''}`;
      else if (currentRole === ROLES.MEDICAL) hay = `${w.medical?.fitnessStatus || 'Exam Pending'}`;
      else if (currentRole === ROLES.SAFETY) hay = `${w.safety?.ppeIssued?.length || 0} items`;
      else if (currentRole === ROLES.IT) hay = `${w.it?.cwmsRegistered ? 'CWMS SYNCED' : 'PENDING SYNC'}`;
      else if (currentRole === ROLES.CAMP) hay = `${w.camp?.gatePassActive ? 'GATE PASS ACTIVE' : 'INACTIVE'}`;
      if (!hay.toLowerCase().includes(f)) return false;
    }
    if (colFilters.timeline.trim()) {
      const f = colFilters.timeline.trim().toLowerCase();
      const hay = `${formatTimestamp(w.createdAt)} ${w.completedAt ? formatTimestamp(w.completedAt) : 'In Progress'}`.toLowerCase();
      if (!hay.includes(f)) return false;
    }

    return true;
  });

  const sortedWorkers = [...filteredWorkers].sort((a, b) => {
    const dir = sortConfig.direction === 'asc' ? 1 : -1;
    const cmp = (va, vb) => String(va || '').localeCompare(String(vb || ''), undefined, { numeric: true, sensitivity: 'base' }) * dir;
    switch (sortConfig.key) {
      case 'workerId':
        return cmp(a.assignedWorkerId || a.id, b.assignedWorkerId || b.id);
      case 'tokenNumber':
        return cmp(a.hr?.tokenNumber || '', b.hr?.tokenNumber || '');
      case 'fullName':
        return cmp(a.hr?.fullName || '', b.hr?.fullName || '');
      case 'tradeContractor':
        return cmp(`${a.hr?.trade || ''} ${a.hr?.contractorName || ''}`, `${b.hr?.trade || ''} ${b.hr?.contractorName || ''}`);
      case 'stage':
        return (Number(a.stage || 0) - Number(b.stage || 0)) * dir;
      case 'medicalStatus':
        return cmp(a.medical?.fitnessStatus || '', b.medical?.fitnessStatus || '');
      case 'bloodGroup':
        return cmp(a.medical?.bloodGroup || '', b.medical?.bloodGroup || '');
      case 'alcoholTest':
        return cmp(a.medical?.alcoholTest || '', b.medical?.alcoholTest || '');
      case 'safetyBriefing':
        return (Number(Boolean(a.safety?.briefingDone)) - Number(Boolean(b.safety?.briefingDone))) * dir;
      case 'ppeCount':
        return ((a.safety?.ppeIssued?.length || 0) - (b.safety?.ppeIssued?.length || 0)) * dir;
      case 'faceBiometric':
        return (Number(Boolean(a.it?.faceBiometricRegistered)) - Number(Boolean(b.it?.faceBiometricRegistered))) * dir;
      case 'cwms':
        return (Number(Boolean(a.it?.cwmsRegistered)) - Number(Boolean(b.it?.cwmsRegistered))) * dir;
      case 'camp':
        return cmp(a.camp?.campName || '', b.camp?.campName || '');
      case 'gatePass':
        return (Number(Boolean(a.camp?.gatePassActive)) - Number(Boolean(b.camp?.gatePassActive))) * dir;
      case 'emergency':
        return cmp(a.hr?.emergencyPerson || '', b.hr?.emergencyPerson || '');
      case 'createdAt':
      default:
        return (new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()) * dir;
    }
  });

  const totalPages = pageSize === 'ALL' ? 1 : Math.max(1, Math.ceil(sortedWorkers.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedWorkers = pageSize === 'ALL'
    ? sortedWorkers
    : sortedWorkers.slice((safePage - 1) * pageSize, safePage * pageSize);

  useEffect(() => {
    setCurrentPage(1);
  }, [stageQueueTab, selectedStageFilter, searchQuery, searchInput, pageSize, colFilters, sortConfig]);

  const handleStageSearchSubmit = (e) => {
    e.preventDefault();
    setSearchQuery(searchInput);
  };

  const getStageBadge = (stage) => {
    const meta = STAGE_META[stage] || { label: 'Unknown', color: 'info' };
    return (
      <span className={`badge badge-${meta.color}`}>
        {stage === STAGES.COMPLETED && <CheckCircle2 size={12} />}
        {stage === STAGES.FLAGGED && <ShieldAlert size={12} />}
        {stage > 0 && stage < STAGES.COMPLETED && <Clock size={12} />}
        {meta.label}
      </span>
    );
  };

  const getActionLabel = () => {
    if (currentRole === ROLES.MEDICAL) return 'Perform Medical Exam';
    if (currentRole === ROLES.SAFETY) return 'Conduct EHS Briefing';
    if (currentRole === ROLES.IT) return 'Enroll Face Biometrics';
    if (currentRole === ROLES.CAMP) return 'Allocate Camp Bed';
    return 'Process Stage';
  };

  return (
    <div className="table-card">
      <div className="table-header-toolbar">
        <div className="table-title-area">
          <h2>
            {currentRole === ROLES.ADMIN ? 'Workforce Master Register' : `${STAGE_META[currentRole === ROLES.HR ? 1 : (currentRole === ROLES.MEDICAL ? 2 : (currentRole === ROLES.SAFETY ? 3 : (currentRole === ROLES.IT ? 4 : 5)))]?.label || 'Department'} Queue`}
          </h2>
          <p>
            Showing {filteredWorkers.length} candidate record{filteredWorkers.length === 1 ? '' : 's'} ({pendingCount} pending, {completedByStageCount} completed by your stage)
          </p>
        </div>

        {/* Dedicated Search Bar + Button (Search by Name, Employee ID, or Aadhaar Card) */}
        <form
          onSubmit={handleStageSearchSubmit}
          style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}
        >
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <Search
              size={15}
              style={{ position: 'absolute', left: '0.7rem', color: 'var(--text-muted)', pointerEvents: 'none' }}
            />
            <input
              id="stage-worker-search-input"
              type="text"
              className="form-control"
              style={{ paddingLeft: '2.1rem', paddingRight: '0.75rem', width: '275px', fontSize: '0.82rem' }}
              placeholder="Name, Token No., Emp ID, or Aadhaar..."
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                setSearchQuery(e.target.value);
              }}
            />
          </div>
          <button
            id="btn-stage-worker-search"
            type="submit"
            className="btn btn-primary"
            style={{ padding: '0.45rem 0.85rem', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
          >
            <Search size={14} />
            <span>Search</span>
          </button>
          {(searchInput || searchQuery) && (
            <button
              type="button"
              className="btn btn-secondary"
              style={{ padding: '0.45rem 0.7rem', fontSize: '0.78rem' }}
              onClick={() => {
                setSearchInput('');
                setSearchQuery('');
              }}
            >
              Clear
            </button>
          )}
        </form>
      </div>

      {/* IT CWMS API Push Response Banner */}
      {currentRole === ROLES.IT && cwmsApiBanner && (
        <div
          id="it-cwms-push-result-banner"
          style={{
            margin: '0.85rem 1.25rem 0',
            padding: '0.8rem 1rem',
            borderRadius: 'var(--radius-sm)',
            border: `1px solid ${cwmsApiBanner.ok ? 'var(--success-border)' : 'var(--danger-border)'}`,
            backgroundColor: cwmsApiBanner.ok ? 'var(--success-bg)' : 'var(--danger-bg)',
            color: cwmsApiBanner.ok ? 'var(--success-text)' : 'var(--danger-text)',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: '0.75rem',
            fontSize: '0.82rem'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.55rem' }}>
            {cwmsApiBanner.ok
              ? <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: '0.1rem' }} />
              : <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: '0.1rem' }} />}
            <div>
              <div style={{ fontWeight: 800, marginBottom: '0.15rem' }}>
                CWMS API {cwmsApiBanner.ok ? 'Success' : 'Error'} (Status {cwmsApiBanner.apiStatus || (cwmsApiBanner.ok ? 200 : 500)}) — {cwmsApiBanner.workerName} ({cwmsApiBanner.empCode})
              </div>
              <div style={{ fontWeight: 600 }}>{cwmsApiBanner.message}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setCwmsApiBanner(null)}
            aria-label="Dismiss CWMS API result"
            style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'inherit', padding: '0.15rem' }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Stage Queue Tabs: Pending vs Completed Lists */}
      {currentRole !== ROLES.ADMIN && (
        <div style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: '0.5rem',
          padding: '0.65rem 1.25rem',
          borderBottom: '1px solid var(--border-light)',
          backgroundColor: 'var(--bg-subtle, #F8FAFC)'
        }}>
          {[
            { id: 'ALL', label: `All Records (${scopedWorkers.length})` },
            { id: 'PENDING', label: `Pending Action (${pendingCount})` },
            { id: 'COMPLETED', label: `Completed (${completedByStageCount})` }
          ].map(tab => {
            const active = stageQueueTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                id={`btn-queue-tab-${tab.id.toLowerCase()}`}
                onClick={() => setStageQueueTab(tab.id)}
                style={{
                  padding: '0.38rem 0.85rem',
                  borderRadius: '999px',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  border: active ? '1.5px solid var(--brand-primary)' : '1px solid var(--border-medium)',
                  backgroundColor: active ? 'var(--brand-primary)' : '#FFFFFF',
                  color: active ? '#FFFFFF' : 'var(--text-secondary)'
                }}
              >
                {tab.label}
              </button>
            );
          })}
          {currentRole === ROLES.MEDICAL && (
            <span style={{ marginLeft: 'auto', fontSize: '0.74rem', color: 'var(--info-text)', fontWeight: 600 }}>
              Tip: Select &ldquo;Re-Perform Test&rdquo; on any completed worker to log a follow-up exam (all prior records stay archived).
            </span>
          )}
        </div>
      )}

      {/* QR Code Preview Modal */}
      {qrModalWorker && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            zIndex: 1200,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem'
          }}
          onClick={() => setQrModalWorker(null)}
        >
          <div
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: 'var(--radius-lg)',
              padding: '1.5rem',
              maxWidth: '360px',
              width: '100%',
              boxShadow: 'var(--shadow-lg)',
              position: 'relative',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '0.75rem'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setQrModalWorker(null)}
              aria-label="Close QR Modal"
              style={{
                position: 'absolute',
                top: '0.75rem',
                right: '0.75rem',
                border: 'none',
                background: 'transparent',
                cursor: 'pointer',
                color: 'var(--text-muted)'
              }}
            >
              <X size={18} />
            </button>
            <h3 style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--text-primary)' }}>
              Worker Onboarding QR Code
            </h3>
            <WorkerQrCode worker={qrModalWorker} size={190} showActions={true} />
          </div>
        </div>
      )}

      <div className="data-table-wrapper">
        <table className="data-table">
          <thead>
            <tr>
              <SortableTh sortKey="workerId" label="Worker ID / Ref" />
              <SortableTh sortKey="tokenNumber" label="Token No." />
              <SortableTh sortKey="fullName" label="Candidate Identity" />
              <SortableTh sortKey="tradeContractor" label="Trade & Contractor" />

              {/* Conditional columns per department */}
              {currentRole === ROLES.ADMIN && (
                <>
                  <SortableTh sortKey="stage" label="Current Stage" />
                  <SortableTh sortKey="medicalStatus" label="Medical Vitals" />
                  <SortableTh sortKey="camp" label="Living Quarters" />
                </>
              )}

              {currentRole === ROLES.HR && (
                <>
                  <SortableTh sortKey="emergency" label="Emergency Contact" />
                  <SortableTh sortKey="stage" label="Current Status" />
                </>
              )}

              {currentRole === ROLES.MEDICAL && (
                <>
                  <SortableTh sortKey="bloodGroup" label="Blood Group & Vitals" />
                  <SortableTh sortKey="alcoholTest" label="Alcohol Screening" />
                  <SortableTh sortKey="medicalStatus" label="Fitness Verdict" />
                </>
              )}

              {currentRole === ROLES.SAFETY && (
                <>
                  <SortableTh sortKey="medicalStatus" label="Medical Clearance" />
                  <SortableTh sortKey="safetyBriefing" label="EHS Induction Briefing" />
                  <SortableTh sortKey="ppeCount" label="PPE Kit Issuance" />
                </>
              )}

              {currentRole === ROLES.IT && (
                <>
                  <SortableTh sortKey="workerId" label="Assigned ID" />
                  <SortableTh sortKey="faceBiometric" label="Face Biometrics" />
                  <SortableTh sortKey="cwms" label="CWMS Integration" />
                </>
              )}

              {currentRole === ROLES.CAMP && (
                <>
                  <SortableTh sortKey="workerId" label="Assigned ID" />
                  <SortableTh sortKey="camp" label="Living Quarters" />
                  <SortableTh sortKey="gatePass" label="Gate Pass Status" />
                </>
              )}

              <SortableTh sortKey="createdAt" label="Process Timeline" />
              <th style={{ textAlign: 'right' }}>Department Action</th>
            </tr>

            {/* Searchable Column Filter Bar */}
            <tr style={{ backgroundColor: 'var(--bg-surface-subtle, #F8FAFC)' }}>
              <th style={{ padding: '0.35rem 0.5rem' }}>
                <input
                  type="text"
                  className="form-input"
                  style={{ padding: '0.25rem 0.45rem', fontSize: '0.72rem', minWidth: '95px' }}
                  placeholder="Search ID..."
                  value={colFilters.workerId}
                  onChange={e => updateColFilter('workerId', e.target.value)}
                />
              </th>
              <th style={{ padding: '0.35rem 0.5rem' }}>
                <input
                  id="col-search-token"
                  type="text"
                  className="form-input"
                  style={{ padding: '0.25rem 0.45rem', fontSize: '0.72rem', minWidth: '85px' }}
                  placeholder="Token..."
                  value={colFilters.tokenNumber}
                  onChange={e => updateColFilter('tokenNumber', e.target.value)}
                />
              </th>
              <th style={{ padding: '0.35rem 0.5rem' }}>
                <input
                  type="text"
                  className="form-input"
                  style={{ padding: '0.25rem 0.45rem', fontSize: '0.72rem', minWidth: '125px' }}
                  placeholder="Name / Mobile..."
                  value={colFilters.candidate}
                  onChange={e => updateColFilter('candidate', e.target.value)}
                />
              </th>
              <th style={{ padding: '0.35rem 0.5rem' }}>
                <input
                  type="text"
                  className="form-input"
                  style={{ padding: '0.25rem 0.45rem', fontSize: '0.72rem', minWidth: '125px' }}
                  placeholder="Trade / Agency..."
                  value={colFilters.tradeContractor}
                  onChange={e => updateColFilter('tradeContractor', e.target.value)}
                />
              </th>

              <th style={{ padding: '0.35rem 0.5rem' }}>
                <input
                  type="text"
                  className="form-input"
                  style={{ padding: '0.25rem 0.45rem', fontSize: '0.72rem', minWidth: '85px' }}
                  placeholder="Filter..."
                  value={colFilters.col1}
                  onChange={e => updateColFilter('col1', e.target.value)}
                />
              </th>
              <th style={{ padding: '0.35rem 0.5rem' }}>
                <input
                  type="text"
                  className="form-input"
                  style={{ padding: '0.25rem 0.45rem', fontSize: '0.72rem', minWidth: '85px' }}
                  placeholder="Filter..."
                  value={colFilters.col2}
                  onChange={e => updateColFilter('col2', e.target.value)}
                />
              </th>
              {currentRole !== ROLES.HR && (
                <th style={{ padding: '0.35rem 0.5rem' }}>
                  <input
                    type="text"
                    className="form-input"
                    style={{ padding: '0.25rem 0.45rem', fontSize: '0.72rem', minWidth: '85px' }}
                    placeholder="Filter..."
                    value={colFilters.col3}
                    onChange={e => updateColFilter('col3', e.target.value)}
                  />
                </th>
              )}

              <th style={{ padding: '0.35rem 0.5rem' }}>
                <input
                  type="text"
                  className="form-input"
                  style={{ padding: '0.25rem 0.45rem', fontSize: '0.72rem', minWidth: '95px' }}
                  placeholder="Date / Status..."
                  value={colFilters.timeline}
                  onChange={e => updateColFilter('timeline', e.target.value)}
                />
              </th>
              <th style={{ padding: '0.35rem 0.5rem', textAlign: 'right' }}>
                {hasColFilters && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ padding: '0.2rem 0.5rem', fontSize: '0.7rem' }}
                    onClick={clearColFilters}
                  >
                    Clear
                  </button>
                )}
              </th>
            </tr>
          </thead>
          <tbody>
            {paginatedWorkers.length === 0 ? (
              <tr>
                <td colSpan="9" style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--text-muted)' }}>
                  {isSyncing && workers.length === 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem' }}>
                      <div style={{
                        width: '28px',
                        height: '28px',
                        border: '3px solid var(--border-medium)',
                        borderTopColor: 'var(--brand-primary)',
                        borderRadius: '50%',
                        animation: 'spin 0.8s linear infinite'
                      }} />
                      <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                        Loading live records from database...
                      </div>
                      <div style={{ fontSize: '0.78rem' }}>
                        Connecting to Microsoft Fabric &amp; hydrating your stage queue.
                      </div>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.6rem' }}>
                      <span>
                        {stageQueueTab === 'PENDING' && scopedWorkers.length > 0
                          ? `All caught up! No pending candidates right now (${completedByStageCount} completed by your stage).`
                          : 'No candidates currently matching your department queue or search filter.'}
                      </span>
                      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', justifyContent: 'center' }}>
                        {stageQueueTab === 'PENDING' && scopedWorkers.length > 0 && (
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ padding: '0.35rem 0.75rem', fontSize: '0.78rem' }}
                            onClick={() => setStageQueueTab('ALL')}
                          >
                            View All Records ({scopedWorkers.length})
                          </button>
                        )}
                        {refreshWorkers && (
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ padding: '0.35rem 0.75rem', fontSize: '0.78rem' }}
                            onClick={() => refreshWorkers(false, true)}
                          >
                            Refresh Queue
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </td>
              </tr>
            ) : (
              paginatedWorkers.map(worker => {
                const canProcess = canProcessWorker(worker);
                const isFlagged = worker.stage === STAGES.FLAGGED;

                return (
                  <tr key={worker.id}>
                    <td>
                      <div style={{ fontFamily: 'var(--font-family-mono)', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {worker.assignedWorkerId || worker.id}
                      </div>
                      <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
                        Ref: {worker.id}
                      </div>
                    </td>

                    <td>
                      {worker.hr?.tokenNumber ? (
                        <span className="badge badge-info" style={{ fontFamily: 'var(--font-family-mono)', fontWeight: 800 }}>
                          {worker.hr.tokenNumber}
                        </span>
                      ) : (
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>—</span>
                      )}
                    </td>

                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                        {/* Worker Portrait Thumbnail for Gate Pass ID */}
                        <div
                          onClick={(e) => {
                            if (worker.hr?.photo) {
                              e.stopPropagation();
                              setLightboxWorker(worker);
                            }
                          }}
                          title={worker.hr?.photo ? 'Click to view larger photo or download by Worker ID' : undefined}
                          style={{
                            width: '38px',
                            height: '42px',
                            borderRadius: '4px',
                            border: '1.5px solid var(--border-medium)',
                            backgroundColor: '#FFFFFF',
                            overflow: 'hidden',
                            flexShrink: 0,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
                            cursor: worker.hr?.photo ? 'zoom-in' : 'default'
                          }}
                        >
                          {worker.hr?.photo ? (
                            <img src={worker.hr.photo} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          ) : (
                            <span style={{ fontSize: '0.9rem', fontWeight: 800, color: 'var(--brand-primary)' }}>
                              {worker.hr?.fullName?.charAt(0) || 'W'}
                            </span>
                          )}
                        </div>
                        <div>
                          <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                            {worker.hr?.fullName || 'Untitled Profile'}
                          </div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                            S/o: {worker.hr?.fatherHusbandName || 'N/A'} • {worker.hr?.age || '—'} yrs • {worker.hr?.gender || '—'}
                          </div>
                          <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '0.25rem', marginTop: '0.15rem' }}>
                            <Phone size={11} style={{ opacity: 0.7 }} /> {worker.hr?.mobileNumber || 'N/A'}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td>
                      <span className="badge badge-purple" style={{ marginBottom: '0.25rem' }}>
                        {worker.hr?.trade || 'Unassigned'}
                      </span>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
                        {worker.hr?.contractorCode ? `${worker.hr.contractorCode} — ` : ''}{worker.hr?.contractorName || 'N/A'}
                      </div>
                    </td>

                    {/* ADMIN VIEW COLUMNS */}
                    {currentRole === ROLES.ADMIN && (
                      <>
                        <td>{getStageBadge(worker.stage)}</td>
                        <td>
                          {worker.medical?.fitnessStatus ? (() => {
                            const fm = getMedicalFitnessMeta(worker.medical.fitnessStatus);
                            return (
                              <span className={`badge badge-${fm.badge}`}>
                                {fm.shortLabel}
                              </span>
                            );
                          })() : (
                            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Pending</span>
                          )}
                        </td>
                        <td>
                          {worker.camp?.campName ? (
                            <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>{worker.camp.campName} ({worker.camp.bedNumber})</span>
                          ) : (
                            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Unallocated</span>
                          )}
                        </td>
                      </>
                    )}

                    {/* HR VIEW COLUMNS */}
                    {currentRole === ROLES.HR && (
                      <>
                        <td>
                          <div style={{ fontSize: '0.8rem' }}>
                            {worker.hr?.emergencyPerson
                              ? `${worker.hr.emergencyPerson}${worker.hr?.emergencyRelationship ? ` (${worker.hr.emergencyRelationship})` : ''}`
                              : '—'}
                          </div>
                          <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '0.25rem', marginTop: '0.15rem' }}>
                            <Phone size={11} style={{ opacity: 0.7 }} /> {worker.hr?.emergencyMobile || '—'}
                          </div>
                        </td>
                        <td>{getStageBadge(worker.stage)}</td>
                      </>
                    )}

                    {/* MEDICAL VIEW COLUMNS */}
                    {currentRole === ROLES.MEDICAL && (
                      <>
                        <td>
                          {worker.medical?.bloodGroup ? (
                            <div>
                              <span className="badge badge-info">{worker.medical?.bloodGroup}</span>
                              <div style={{ fontSize: '0.75rem', marginTop: '0.2rem' }}>
                                BP: {worker.medical?.bpSystolic}/{worker.medical?.bpDiastolic} • SpO2: {worker.medical?.spo2}%
                              </div>
                            </div>
                          ) : (
                            <span className="badge badge-warning">Awaiting Vitals</span>
                          )}
                        </td>
                        <td>
                          {worker.medical?.alcoholTest ? (
                            <span className={`badge badge-${worker.medical?.alcoholTest === 'Pass' ? 'success' : 'danger'}`}>
                              {worker.medical?.alcoholTest}
                            </span>
                          ) : '—'}
                        </td>
                        <td>
                          {worker.medical?.fitnessStatus ? (() => {
                            const fm = getMedicalFitnessMeta(worker.medical.fitnessStatus);
                            return (
                              <span className={`badge badge-${fm.badge}`}>
                                {fm.shortLabel}
                              </span>
                            );
                          })() : (
                            <span className="badge badge-warning">Exam Pending</span>
                          )}
                        </td>
                      </>
                    )}

                    {/* SAFETY VIEW COLUMNS */}
                    {currentRole === ROLES.SAFETY && (
                      <>
                        <td>
                          {(() => {
                            const fm = getMedicalFitnessMeta(worker.medical?.fitnessStatus);
                            return (
                              <span className={`badge badge-${fm.badge}`}>
                                {fm.shortLabel}
                              </span>
                            );
                          })()}
                        </td>
                        <td>
                          <span className={`badge badge-${worker.safety?.briefingDone ? 'success' : 'warning'}`}>
                            {worker.safety?.briefingDone ? 'BRIEFING COMPLETED' : 'PENDING BRIEFING'}
                          </span>
                        </td>
                        <td>
                          {worker.safety?.ppeIssued?.length ? (
                            <span className="badge badge-purple">{worker.safety.ppeIssued.length} Items Dispatched</span>
                          ) : (
                            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Not Dispatched</span>
                          )}
                        </td>
                      </>
                    )}

                    {/* IT VIEW COLUMNS */}
                    {currentRole === ROLES.IT && (
                      <>
                        <td>
                          <span style={{ fontFamily: 'var(--font-family-mono)', fontWeight: 700, color: 'var(--brand-primary)' }}>
                            {worker.assignedWorkerId || 'TO BE GENERATED'}
                          </span>
                        </td>
                        <td>
                          <span className={`badge badge-${worker.it?.faceBiometricRegistered ? 'success' : 'danger'}`}>
                            {worker.it?.faceBiometricRegistered ? 'ENROLLED (YES)' : 'PENDING (NO)'}
                          </span>
                        </td>
                        <td>
                          {worker.it?.cwmsSyncStatus === 'SYNCED' || worker.it?.cwmsRegistered ? (
                            <span className="badge badge-success">CWMS SYNCED</span>
                          ) : worker.it?.cwmsSyncStatus === 'FAILED' ? (
                            <span className="badge badge-danger">PUSH FAILED</span>
                          ) : (
                            <span className="badge badge-info">PENDING SYNC</span>
                          )}
                          {worker.it?.cwmsLastMessage && (
                            <div
                              style={{
                                fontSize: '0.7rem',
                                marginTop: '0.2rem',
                                maxWidth: '210px',
                                color: worker.it?.cwmsSyncStatus === 'FAILED' ? 'var(--danger-text)' : 'var(--success-text)',
                                fontWeight: 600,
                                lineHeight: 1.3
                              }}
                              title={worker.it.cwmsLastMessage}
                            >
                              {worker.it.cwmsLastMessage}
                            </div>
                          )}
                        </td>
                      </>
                    )}

                    {/* CAMP VIEW COLUMNS */}
                    {currentRole === ROLES.CAMP && (
                      <>
                        <td>
                          <span style={{ fontFamily: 'var(--font-family-mono)', fontWeight: 700 }}>
                            {worker.assignedWorkerId}
                          </span>
                        </td>
                        <td>
                          {worker.camp?.campName ? (
                            <div>
                              <strong>{worker.camp.campName}</strong>
                              <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
                                {worker.camp.blockNumber} • {worker.camp.roomNumber} • {worker.camp.bedNumber}
                              </div>
                            </div>
                          ) : (
                            <span className="badge badge-warning">Awaiting Housing</span>
                          )}
                        </td>
                        <td>
                          <span className={`badge badge-${worker.camp?.gatePassActive ? 'success' : 'warning'}`}>
                            {worker.camp?.gatePassActive ? 'GATE PASS ACTIVE' : 'INACTIVE'}
                          </span>
                        </td>
                      </>
                    )}

                    {/* PROCESS TIMELINE COLUMN */}
                    <td>
                      <div style={{ fontSize: '0.73rem', lineHeight: 1.45, minWidth: '175px' }}>
                        <div>
                          <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>Start: </span>
                          <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{formatTimestamp(worker.createdAt)}</span>
                        </div>
                        <div>
                          <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>End: </span>
                          {worker.completedAt ? (
                            <span style={{ color: 'var(--success-text, #047857)', fontWeight: 600 }}>{formatTimestamp(worker.completedAt)}</span>
                          ) : (
                            <span style={{ color: 'var(--text-muted)' }}>In Progress</span>
                          )}
                        </div>
                        {worker.completedAt && formatDuration(worker.createdAt, worker.completedAt) && (
                          <div style={{ fontSize: '0.68rem', color: 'var(--brand-primary)', fontWeight: 700, marginTop: '1px' }}>
                            Duration: {formatDuration(worker.createdAt, worker.completedAt)}
                          </div>
                        )}
                      </div>
                    </td>

                    {/* ACTION COLUMN */}
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.45rem', flexWrap: 'wrap' }}>
                        {/* Process Button strictly if authorized to process this stage */}
                        {canProcess && (
                          <button
                            id={`btn-process-${worker.id}`}
                            className="btn btn-primary"
                            style={{ padding: '0.35rem 0.75rem', fontSize: '0.8rem' }}
                            onClick={() => onOpenProcessModal(worker)}
                            title={`Open dedicated processing workspace for ${worker.hr?.fullName}`}
                          >
                            <span>{getActionLabel()}</span>
                            <ArrowRight size={14} />
                          </button>
                        )}

                        {/* Medical Role: Re-Perform Medical Test on any completed or flagged worker */}
                        {currentRole === ROLES.MEDICAL && !canProcess && (
                          <button
                            id={`btn-reperform-medical-${worker.id}`}
                            className="btn btn-secondary"
                            style={{
                              padding: '0.35rem 0.7rem',
                              fontSize: '0.76rem',
                              borderColor: isFlagged ? 'var(--danger-border)' : 'var(--info-border)',
                              color: isFlagged ? 'var(--danger-text)' : 'var(--info-text)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.3rem'
                            }}
                            onClick={() => onOpenProcessModal(worker)}
                            title="Re-perform medical tests (previous and new records are both archived)"
                          >
                            <RotateCcw size={13} />
                            <span>{isFlagged ? 'Re-Test Unfit' : 'Re-Perform Test'}</span>
                          </button>
                        )}

                        {/* HR Role: Edit Registered Worker Information */}
                        {currentRole === ROLES.HR && !canProcess && (
                          <button
                            id={`btn-edit-hr-${worker.id}`}
                            className="btn btn-secondary"
                            style={{
                              padding: '0.35rem 0.7rem',
                              fontSize: '0.76rem',
                              borderColor: 'var(--info-border)',
                              color: 'var(--info-text)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.3rem',
                              fontWeight: 700
                            }}
                            onClick={() => onOpenProcessModal(worker)}
                            title="Edit worker personal, trade, or contractor details"
                          >
                            <Pencil size={13} />
                            <span>Edit Record</span>
                          </button>
                        )}

                        {/* Other Non-Medical Roles: Inspect Completed Stage Record */}
                        {currentRole !== ROLES.ADMIN && currentRole !== ROLES.MEDICAL && currentRole !== ROLES.HR && !canProcess && isStageCompletedForRole(worker, currentRole) && (
                          <button
                            id={`btn-view-completed-${worker.id}`}
                            className="btn btn-secondary"
                            style={{
                              padding: '0.35rem 0.65rem',
                              fontSize: '0.75rem',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.3rem'
                            }}
                            onClick={() => onOpenProcessModal(worker)}
                            title="View completed stage details"
                          >
                            <CheckCircle2 size={13} color="var(--success-solid)" />
                            <span>View Record</span>
                          </button>
                        )}

                        {/* IT Role Only: Push Employee Master directly to CWMS API */}
                        {currentRole === ROLES.IT && (
                          <button
                            id={`btn-push-cwms-${worker.id}`}
                            type="button"
                            className={`btn ${worker.it?.cwmsSyncStatus === 'SYNCED' ? 'btn-secondary' : 'btn-primary'}`}
                            style={{ padding: '0.35rem 0.65rem', fontSize: '0.74rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                            disabled={pushingCwmsId === worker.id}
                            onClick={async () => {
                              setPushingCwmsId(worker.id);
                              try {
                                const res = await pushWorkerToCwms(worker.id);
                                setCwmsApiBanner({
                                  ok: Boolean(res?.ok),
                                  apiStatus: res?.apiStatus || (res?.ok ? 200 : 500),
                                  workerName: worker.hr?.fullName || worker.id,
                                  empCode: res?.cwmsResult?.result?.emp_code || res?.cwmsResult?.emp_code || worker.assignedWorkerId || worker.id,
                                  message: res?.ok
                                    ? (res.message || 'Employee Record Saved.')
                                    : (res?.error || 'CWMS API push failed.')
                                });
                              } finally {
                                setPushingCwmsId(null);
                              }
                            }}
                            title="Push worker Employee Master data to CWMS AtTrackPlusAPI"
                          >
                            <UploadCloud size={13} />
                            <span>
                              {pushingCwmsId === worker.id
                                ? 'Pushing...'
                                : (worker.it?.cwmsSyncStatus === 'SYNCED' ? 'Re-Push CWMS' : 'Push CWMS')}
                            </span>
                          </button>
                        )}

                        {/* Quick QR Code View Button */}
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ padding: '0.35rem 0.5rem' }}
                          onClick={() => setQrModalWorker(worker)}
                          title="View / Download Worker QR Code"
                        >
                          <QrCode size={14} />
                        </button>

                        {/* If other department and worker is FLAGGED UNFIT, display clear status badge */}
                        {isFlagged && currentRole !== ROLES.ADMIN && currentRole !== ROLES.MEDICAL && (
                          <span
                            className="badge badge-danger"
                            style={{ fontSize: '0.72rem', padding: '0.3rem 0.6rem', cursor: 'help' }}
                            title="Candidate flagged medically UNFIT by Doctor. Workflow blocked pending Chief Medical Officer clearance or Executive Admin override."
                          >
                            ⚠️ Blocked (Unfit)
                          </span>
                        )}

                        {/* Only Chief Administrator can view/download Worker Induction Form & ID Card */}
                        {currentRole === ROLES.ADMIN && (
                          <>
                            <button
                              className="btn btn-secondary"
                              style={{ padding: '0.35rem 0.55rem' }}
                              onClick={() => onViewInductionDoc(worker)}
                              title="Print / View Official Lloyd Enhanced Induction Form"
                            >
                              <Printer size={15} />
                            </button>

                            <button
                              id={`btn-generate-id-card-${worker.id}`}
                              className="btn btn-secondary"
                              style={{
                                padding: '0.35rem 0.55rem',
                                color: '#1E3A8A',
                                borderColor: '#93C5FD',
                                backgroundColor: '#EFF6FF',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.25rem'
                              }}
                              onClick={() => onGenerateIdCard && onGenerateIdCard(worker)}
                              title="Generate Temporary Gate Pass ID Card"
                            >
                              <CreditCard size={15} />
                              <span style={{ fontSize: '0.72rem', fontWeight: 700 }}>ID Card</span>
                            </button>
                          </>
                        )}

                        {/* Admin Override Only for Admin */}
                        {currentRole === ROLES.ADMIN && (
                          <button
                            className="btn btn-secondary"
                            style={{ padding: '0.35rem 0.55rem', color: 'var(--purple-solid)' }}
                            onClick={() => onOpenAdminOverride(worker)}
                            title="Admin Stage Override"
                          >
                            <ShieldAlert size={15} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Bar */}
      {filteredWorkers.length > 0 && (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.75rem',
          padding: '0.85rem 1.25rem',
          borderTop: '1px solid var(--border-light)',
          backgroundColor: 'var(--bg-subtle, #F8FAFC)',
          fontSize: '0.8rem'
        }}>
          <div style={{ color: 'var(--text-muted)' }}>
            Showing{' '}
            <strong>
              {pageSize === 'ALL' ? 1 : (safePage - 1) * pageSize + 1}
              –
              {pageSize === 'ALL' ? filteredWorkers.length : Math.min(safePage * pageSize, filteredWorkers.length)}
            </strong>{' '}
            of <strong>{filteredWorkers.length}</strong> records
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <span style={{ color: 'var(--text-muted)' }}>Rows:</span>
            {[25, 50, 100, 'ALL'].map(sz => (
              <button
                key={String(sz)}
                type="button"
                className={`btn ${pageSize === sz ? 'btn-primary' : 'btn-secondary'}`}
                style={{ padding: '0.25rem 0.55rem', fontSize: '0.74rem' }}
                onClick={() => setPageSize(sz)}
              >
                {sz === 'ALL' ? 'All' : sz}
              </button>
            ))}

            {totalPages > 1 && (
              <>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.25rem 0.65rem', fontSize: '0.75rem' }}
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                >
                  Prev
                </button>
                <span style={{ fontWeight: 700, padding: '0 0.35rem' }}>
                  Page {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.25rem 0.65rem', fontSize: '0.75rem' }}
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                >
                  Next
                </button>
              </>
            )}
          </div>
        </div>
      )}

      <WorkerPhotoLightbox
        isOpen={Boolean(lightboxWorker)}
        onClose={() => setLightboxWorker(null)}
        photo={lightboxWorker?.hr?.photo || lightboxWorker?.photo}
        worker={lightboxWorker}
      />
    </div>
  );
};
