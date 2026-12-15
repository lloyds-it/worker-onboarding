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
  Filter,
  Eye,
  UploadCloud,
  RefreshCw
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useWorkers } from '../../context/WorkerContext';
import { STAGES, STAGE_META, ROLES } from '../../types/constants';
import { formatTimestamp, formatDuration, getMedicalFitnessMeta } from '../../services/validationService';
import { filterWorkersByDateRange } from '../../services/reportService';
import {
  doesWorkerMatchEmployeeId,
  doesWorkerMatchSearch,
  scoreWorkerSearchMatch
} from '../../services/workerSearchUtils';
import { WorkerQrCode } from '../common/WorkerQrCode';
import { WorkerPhotoLightbox } from '../common/WorkerPhotoLightbox';
import { AadhaarDocUpload } from '../common/AadhaarDocUpload';
import { ModalDialog } from '../common/ModalDialog';
import { DateFilterBar } from '../common/DateFilterBar';

export const WorkerTable = ({ onOpenProcessModal, onViewInductionDoc, onGenerateIdCard, onOpenAdminOverride }) => {
  const { currentRole } = useAuth();
  const { workers, searchQuery, setSearchQuery, selectedStageFilter, isSyncing, refreshWorkers, pushWorkerToCwms, ensureWorkerPhotos, ensureWorkerAadhaarDoc } = useWorkers();
  const [pushingCwmsId, setPushingCwmsId] = useState(null);
  const [lastCwmsPushResult, setLastCwmsPushResult] = useState(null);
  const getDefaultTab = (role) => (
    role === ROLES.MEDICAL || role === ROLES.SAFETY || role === ROLES.CWMS || role === ROLES.IT || role === ROLES.CAMP
      ? 'PENDING'
      : 'ALL'
  );
  const [stageQueueTab, setStageQueueTab] = useState(() => getDefaultTab(currentRole));
  const [searchInput, setSearchInput] = useState(searchQuery || '');
  const [selectedIdCardIds, setSelectedIdCardIds] = useState([]);
  const [qrModalWorker, setQrModalWorker] = useState(null);
  const [drawerWorker, setDrawerWorker] = useState(null);
  const [lightboxWorker, setLightboxWorker] = useState(null);
  const [showColumnFilters, setShowColumnFilters] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [dateBasis, setDateBasis] = useState('CREATED');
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

  const activeColFilterCount = Object.values(colFilters).filter(v => String(v || '').trim() !== '').length;
  const hasColFilters = activeColFilterCount > 0;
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

  const SortableTh = ({ sortKey, label, align = 'left' }) => {
    const isSorted = sortConfig.key === sortKey;
    const ariaSort = isSorted ? (sortConfig.direction === 'asc' ? 'ascending' : 'descending') : 'none';
    return (
      <th aria-sort={ariaSort} style={{ textAlign: align }}>
        <button
          type="button"
          onClick={() => toggleSort(sortKey)}
          title={`Sort by ${label}`}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.3rem',
            fontWeight: 'inherit',
            fontSize: 'inherit',
            color: 'inherit',
            textTransform: 'inherit',
            letterSpacing: 'inherit',
            cursor: 'pointer'
          }}
        >
          <span>{label}</span>
          {renderSortIcon(sortKey)}
        </button>
      </th>
    );
  };

  useEffect(() => {
    setStageQueueTab(getDefaultTab(currentRole));
    setCurrentPage(1);
    setFromDate('');
    setToDate('');
    setDateBasis('CREATED');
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
    if (role === ROLES.CWMS) return Boolean(w.cwms?.submittedAt || w.hr?.cwmsEnteredAt || (w.hr?.cwmsSite && w.hr?.deptCode && w.hr?.designationCode));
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
    if (currentRole === ROLES.CWMS) return worker.stage === STAGES.CWMS;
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
    if (currentRole === ROLES.CWMS) {
      return w.stage === STAGES.CWMS || Boolean(w.cwms?.submittedAt || w.hr?.cwmsEnteredAt || (w.hr?.cwmsSite && w.hr?.deptCode && w.hr?.designationCode));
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

  const dateScopedWorkers = filterWorkersByDateRange(scopedWorkers, fromDate, toDate, {
    dateBasis,
    role: currentRole
  });

  const pendingCount = dateScopedWorkers.filter(w => canProcessWorker(w)).length;
  const completedByStageCount = dateScopedWorkers.filter(w => isStageCompletedForRole(w, currentRole)).length;

  // 2. Match global search & column bar filters across date-scoped records first
  const activeQuery = (searchQuery || searchInput).trim();
  const activeIdColQuery = colFilters.workerId.trim();

  const matchesSearchAndColumns = (w) => {
    if (activeQuery && !doesWorkerMatchSearch(w, activeQuery)) {
      return false;
    }

    if (activeIdColQuery && !doesWorkerMatchEmployeeId(w, activeIdColQuery)) {
      return false;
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
      else if (currentRole === ROLES.CWMS) hay = `${w.hr?.cwmsSite || ''} ${w.hr?.categoryCode || ''}`;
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
      else if (currentRole === ROLES.CWMS) hay = `${w.hr?.deptCode || ''} ${w.hr?.divisionCode || ''} ${w.hr?.designationCode || ''}`;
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
      else if (currentRole === ROLES.CWMS) hay = `${(w.hr?.cwmsSite && w.hr?.deptCode && w.hr?.designationCode) ? 'CWMS DATA SAVED' : 'PENDING CWMS DATA'}`;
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
  };

  const searchAndColumnMatchedAll = dateScopedWorkers.filter(matchesSearchAndColumns);
  const tabFilteredWorkers = searchAndColumnMatchedAll.filter(w => {
    if (currentRole === ROLES.ADMIN) {
      if (selectedStageFilter !== 'ALL' && w.stage !== selectedStageFilter) return false;
    } else {
      if (stageQueueTab === 'PENDING' && !canProcessWorker(w)) return false;
      if (stageQueueTab === 'COMPLETED' && !isStageCompletedForRole(w, currentRole)) return false;
    }
    return true;
  });

  const isCrossTabSearchFallback = Boolean(
    (activeQuery || activeIdColQuery) &&
    tabFilteredWorkers.length === 0 &&
    searchAndColumnMatchedAll.length > 0 &&
    (currentRole === ROLES.ADMIN ? selectedStageFilter !== 'ALL' : stageQueueTab !== 'ALL')
  );
  const filteredWorkers = isCrossTabSearchFallback ? searchAndColumnMatchedAll : tabFilteredWorkers;
  const rankQuery = activeIdColQuery || activeQuery;

  const sortedWorkers = [...filteredWorkers].sort((a, b) => {
    if (rankQuery && sortConfig.key === 'createdAt' && sortConfig.direction === 'desc') {
      const scoreDiff = scoreWorkerSearchMatch(b, rankQuery) - scoreWorkerSearchMatch(a, rankQuery);
      if (scoreDiff !== 0) return scoreDiff;
    }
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
      case 'cwmsSite':
        return cmp(a.hr?.cwmsSite || '', b.hr?.cwmsSite || '');
      case 'cwmsDept':
        return cmp(`${a.hr?.deptCode || ''} ${a.hr?.designationCode || ''}`, `${b.hr?.deptCode || ''} ${b.hr?.designationCode || ''}`);
      case 'cwmsData':
        return (Number(Boolean(a.hr?.cwmsSite && a.hr?.deptCode)) - Number(Boolean(b.hr?.cwmsSite && b.hr?.deptCode))) * dir;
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

  const pageWorkerIdsKey = paginatedWorkers.map(w => w.id).join(',');
  useEffect(() => {
    if (ensureWorkerPhotos && paginatedWorkers.length > 0) {
      void ensureWorkerPhotos(paginatedWorkers.map(w => w.id));
    }
  }, [pageWorkerIdsKey, ensureWorkerPhotos]);

  useEffect(() => {
    if (ensureWorkerPhotos && drawerWorker?.id) {
      void ensureWorkerPhotos([drawerWorker.id]);
    }
  }, [drawerWorker?.id, ensureWorkerPhotos]);

  useEffect(() => {
    if (ensureWorkerPhotos && lightboxWorker?.id) {
      void ensureWorkerPhotos([lightboxWorker.id]);
    }
  }, [lightboxWorker?.id, ensureWorkerPhotos]);

  const liveDrawerWorker = drawerWorker ? (workers.find(w => w.id === drawerWorker.id) || drawerWorker) : null;
  const liveLightboxWorker = lightboxWorker ? (workers.find(w => w.id === lightboxWorker.id) || lightboxWorker) : null;

  useEffect(() => {
    setCurrentPage(1);
  }, [stageQueueTab, selectedStageFilter, searchQuery, searchInput, pageSize, colFilters, sortConfig, fromDate, toDate, dateBasis]);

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
    if (currentRole === ROLES.CWMS) return 'Enter CWMS Data';
    if (currentRole === ROLES.IT) return 'Enroll Face Biometrics';
    if (currentRole === ROLES.CAMP) return 'Allocate Camp Bed';
    return 'Process Stage';
  };

  const ROLE_STAGE_TITLE_MAP = {
    [ROLES.HR]: STAGES.HR,
    [ROLES.MEDICAL]: STAGES.MEDICAL,
    [ROLES.SAFETY]: STAGES.SAFETY,
    [ROLES.CWMS]: STAGES.CWMS,
    [ROLES.IT]: STAGES.IT,
    [ROLES.CAMP]: STAGES.CAMP
  };
  const canPrintIdCards = currentRole === ROLES.ADMIN || currentRole === ROLES.HR;
  const tableColCount = (currentRole === ROLES.HR ? 8 : 9) + (canPrintIdCards ? 1 : 0);

  const toggleSelectIdCardWorker = (workerId) => {
    setSelectedIdCardIds(prev => (
      prev.includes(workerId) ? prev.filter(id => id !== workerId) : [...prev, workerId]
    ));
  };

  const pageWorkerIds = paginatedWorkers.map(w => w.id);
  const allPageSelected = canPrintIdCards && pageWorkerIds.length > 0 && pageWorkerIds.every(id => selectedIdCardIds.includes(id));

  const toggleSelectPageIdCards = () => {
    if (!canPrintIdCards) return;
    if (allPageSelected) {
      setSelectedIdCardIds(prev => prev.filter(id => !pageWorkerIds.includes(id)));
    } else {
      setSelectedIdCardIds(prev => Array.from(new Set([...prev, ...pageWorkerIds])));
    }
  };

  const handleOpenBatchIdCards = () => {
    if (!canPrintIdCards || !onGenerateIdCard) return;
    const targetIds = selectedIdCardIds.length > 0
      ? selectedIdCardIds
      : paginatedWorkers.map(w => w.id);
    const firstWorker = workers.find(w => w.id === targetIds[0]) || paginatedWorkers[0] || workers[0] || null;
    onGenerateIdCard(firstWorker, targetIds);
  };

  const handleRowCwmsPush = async (worker) => {
    if (!worker?.id || pushingCwmsId || currentRole !== ROLES.IT || !pushWorkerToCwms) return;
    setPushingCwmsId(worker.id);
    try {
      const res = await pushWorkerToCwms(worker.id);
      const entry = {
        workerId: worker.id,
        workerName: worker.hr?.fullName || worker.assignedWorkerId || worker.id,
        empCode: res?.cwmsResult?.result?.emp_code || res?.cwmsResult?.emp_code || worker.assignedWorkerId || '',
        ok: Boolean(res?.ok),
        apiStatus: res?.apiStatus || (res?.ok ? 200 : 500),
        message: res?.ok ? (res?.message || 'Employee Record Saved.') : (res?.error || 'CWMS API push failed.'),
        rawJson: res?.cwmsResult || null,
        timestamp: new Date().toLocaleTimeString('en-IN')
      };
      setLastCwmsPushResult(entry);
      if (drawerWorker?.id === worker.id && res?.data) {
        setDrawerWorker(res.data);
      }
    } finally {
      setPushingCwmsId(null);
    }
  };

  return (
    <div className="table-card">
      <div className="table-header-toolbar">
        <div className="table-title-area">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
            <h2>
              {currentRole === ROLES.ADMIN
                ? 'Workforce Master Register'
                : `${STAGE_META[ROLE_STAGE_TITLE_MAP[currentRole]]?.label || 'Department'} Queue`}
            </h2>
            {isSyncing && workers.length > 0 && (
              <span className="badge badge-info" style={{ fontSize: '0.7rem' }}>
                Syncing...
              </span>
            )}
          </div>
          <p>
            Showing {filteredWorkers.length} candidate record{filteredWorkers.length === 1 ? '' : 's'} ({pendingCount} pending, {completedByStageCount} completed by your stage)
          </p>
        </div>

        {/* Unified Search Bar + Column Filters Toggle */}
        <form
          onSubmit={handleStageSearchSubmit}
          style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}
        >
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center', flex: '1 1 200px', maxWidth: '100%' }}>
            <Search
              size={15}
              style={{ position: 'absolute', left: '0.7rem', color: 'var(--text-muted)', pointerEvents: 'none' }}
            />
            <input
              id="stage-worker-search-input"
              type="text"
              aria-label="Search workers by name, token, employee ID, or Aadhaar"
              className="form-control"
              style={{ paddingLeft: '2.1rem', paddingRight: '0.75rem', width: 'min(100%, 255px)', fontSize: '0.82rem' }}
              placeholder="Name, Token, Emp ID, Aadhaar..."
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                setSearchQuery(e.target.value);
              }}
            />
          </div>
          <button
            type="button"
            className={`btn ${(showColumnFilters || hasColFilters) ? 'btn-primary' : 'btn-secondary'}`}
            style={{ padding: '0.45rem 0.75rem', fontSize: '0.78rem' }}
            onClick={() => setShowColumnFilters(prev => !prev)}
            title="Toggle per-column table filters"
          >
            <Filter size={13} />
            <span>Filters{hasColFilters ? ` (${activeColFilterCount})` : ''}</span>
          </button>
          {(searchInput || searchQuery || hasColFilters || fromDate || toDate) && (
            <button
              type="button"
              className="btn btn-secondary"
              style={{ padding: '0.45rem 0.7rem', fontSize: '0.78rem' }}
              onClick={() => {
                setSearchInput('');
                setSearchQuery('');
                setFromDate('');
                setToDate('');
                clearColFilters();
              }}
            >
              Clear
            </button>
          )}
          {canPrintIdCards && (
            <>
              <button
                type="button"
                id="btn-batch-print-id-cards"
                className={`btn ${selectedIdCardIds.length > 0 ? 'btn-primary' : 'btn-secondary'}`}
                style={{ padding: '0.45rem 0.8rem', fontSize: '0.78rem', fontWeight: 700 }}
                onClick={handleOpenBatchIdCards}
                title={selectedIdCardIds.length > 0 ? `Print ${selectedIdCardIds.length} selected Gate Pass ID Cards` : 'Open Multi-Card Batch ID Print View'}
              >
                <CreditCard size={14} />
                <span>
                  {selectedIdCardIds.length > 0
                    ? `Print ID Cards (${selectedIdCardIds.length})`
                    : 'Batch Print ID Cards'}
                </span>
              </button>
              {selectedIdCardIds.length > 0 && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.45rem 0.65rem', fontSize: '0.76rem' }}
                  onClick={() => setSelectedIdCardIds([])}
                  title="Clear ID card batch selection"
                >
                  Clear ({selectedIdCardIds.length})
                </button>
              )}
            </>
          )}
        </form>
      </div>

      {/* Stage Date Range Filter Bar (Available across Admin & every Department Stage) */}
      <DateFilterBar
        idPrefix="worker-table-date"
        fromDate={fromDate}
        toDate={toDate}
        onFromDateChange={setFromDate}
        onToDateChange={setToDate}
        onReset={() => {
          setFromDate('');
          setToDate('');
        }}
        dateBasis={dateBasis}
        onDateBasisChange={setDateBasis}
        stageLabel={`${STAGE_META[ROLE_STAGE_TITLE_MAP[currentRole]]?.dept || 'Stage'} Action Date`}
      />

      {/* Stage Queue Tabs: Pending vs Completed Lists */}
      {currentRole !== ROLES.ADMIN && (
        <div style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: '0.5rem',
          padding: '0.65rem 1.25rem',
          borderBottom: '1px solid var(--border-light)',
          backgroundColor: 'var(--bg-surface-subtle)'
        }}>
          {[
            { id: 'ALL', label: `All Records (${dateScopedWorkers.length})` },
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
                className={`pill-tab-btn ${active ? 'active' : ''}`}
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

      {/* Informative notice when Employee ID / search match falls outside Pending/Filtered tab */}
      {isCrossTabSearchFallback && (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.5rem',
          padding: '0.55rem 1.25rem',
          borderBottom: '1px solid var(--info-border)',
          backgroundColor: 'var(--info-bg)',
          color: 'var(--info-text)',
          fontSize: '0.78rem',
          fontWeight: 600
        }}>
          <span>
            Showing {filteredWorkers.length} matching worker{filteredWorkers.length === 1 ? '' : 's'} from <strong>All Records</strong> (outside your current stage tab filter).
          </span>
          {currentRole !== ROLES.ADMIN && (
            <button
              type="button"
              className="btn btn-secondary"
              style={{ padding: '0.25rem 0.65rem', fontSize: '0.74rem' }}
              onClick={() => setStageQueueTab('ALL')}
            >
              Switch to All Records
            </button>
          )}
        </div>
      )}

      {/* Latest IT CWMS Push Result Viewer Banner */}
      {currentRole === ROLES.IT && lastCwmsPushResult && (
        <div
          id="it-queue-cwms-result-viewer"
          style={{
            margin: '0.85rem 1.25rem 0',
            padding: '0.85rem 1rem',
            borderRadius: 'var(--radius-md)',
            border: `1px solid ${lastCwmsPushResult.ok ? 'var(--success-border)' : 'var(--danger-border)'}`,
            backgroundColor: lastCwmsPushResult.ok ? 'var(--success-bg)' : 'var(--danger-bg)',
            color: lastCwmsPushResult.ok ? 'var(--success-text)' : 'var(--danger-text)',
            fontSize: '0.8rem'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.3rem' }}>
            <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
              <UploadCloud size={15} />
              <span>
                CWMS API Result ({lastCwmsPushResult.workerName} • HTTP {lastCwmsPushResult.apiStatus}) — {lastCwmsPushResult.ok ? 'SUCCESS' : 'FAILED'}
              </span>
            </strong>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
              <span style={{ fontSize: '0.72rem', fontFamily: 'var(--font-family-mono)' }}>{lastCwmsPushResult.timestamp}</span>
              <button type="button" onClick={() => setLastCwmsPushResult(null)} aria-label="Close CWMS API result" style={{ color: 'inherit', padding: '2px' }}>
                <X size={14} />
              </button>
            </div>
          </div>
          <div style={{ fontWeight: 600 }}>{lastCwmsPushResult.message}</div>
          {lastCwmsPushResult.rawJson && (
            <pre style={{
              marginTop: '0.45rem',
              marginBottom: 0,
              padding: '0.5rem 0.65rem',
              borderRadius: '6px',
              backgroundColor: 'rgba(15, 23, 42, 0.08)',
              fontSize: '0.71rem',
              fontFamily: 'var(--font-family-mono)',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              maxHeight: '160px',
              overflowY: 'auto'
            }}>
              {JSON.stringify(lastCwmsPushResult.rawJson, null, 2)}
            </pre>
          )}
        </div>
      )}

      {/* QR Code Preview Modal */}
      {qrModalWorker && (
        <ModalDialog
          elevated={true}
          onClose={() => setQrModalWorker(null)}
          ariaLabelledBy="qr-modal-title"
          contentStyle={{
            padding: '1.5rem',
            maxWidth: '360px',
            borderRadius: 'var(--radius-lg)',
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '0.75rem'
          }}
        >
          <button
            type="button"
            className="modal-close-btn"
            onClick={() => setQrModalWorker(null)}
            aria-label="Close QR Modal"
            style={{
              position: 'absolute',
              top: '0.5rem',
              right: '0.5rem'
            }}
          >
            <X size={18} />
          </button>
          <h3 id="qr-modal-title" style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--text-primary)' }}>
            Worker Onboarding QR Code
          </h3>
          <WorkerQrCode worker={qrModalWorker} size={190} showActions={true} />
        </ModalDialog>
      )}

      <div className="data-table-wrapper desktop-worker-table">
        <table className="data-table">
          <thead>
            <tr>
              {canPrintIdCards && (
                <th style={{ width: '36px', textAlign: 'center', padding: '0.5rem 0.35rem' }}>
                  <input
                    type="checkbox"
                    aria-label="Select all workers on page for batch ID card print"
                    checked={allPageSelected}
                    onChange={toggleSelectPageIdCards}
                    style={{ width: '15px', height: '15px', cursor: 'pointer', accentColor: 'var(--brand-primary)' }}
                  />
                </th>
              )}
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

              {currentRole === ROLES.CWMS && (
                <>
                  <SortableTh sortKey="cwmsSite" label="Site & Category" />
                  <SortableTh sortKey="cwmsDept" label="Dept, Div & Designation" />
                  <SortableTh sortKey="cwmsData" label="CWMS Data Status" />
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

            {/* Searchable Column Filter Bar (Collapsible) */}
            {(showColumnFilters || hasColFilters) && (
            <tr style={{ backgroundColor: 'var(--bg-surface-subtle)' }}>
              {canPrintIdCards && <th style={{ padding: '0.35rem 0.35rem' }} />}
              <th style={{ padding: '0.35rem 0.5rem' }}>
                <input
                  type="text"
                  aria-label="Filter by worker ID"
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
                  aria-label="Filter by token number"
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
                  aria-label="Filter by candidate name or mobile"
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
                  aria-label="Filter by trade or contractor"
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
                  aria-label="Filter first stage column"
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
                  aria-label="Filter second stage column"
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
                    aria-label="Filter third stage column"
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
                  aria-label="Filter by timeline date or status"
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
            )}
          </thead>
          <tbody>
            {paginatedWorkers.length === 0 ? (
              <tr>
                <td colSpan={tableColCount} style={{ textAlign: 'center', padding: '2.5rem 1rem', color: 'var(--text-muted)' }}>
                  {isSyncing && workers.length === 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', maxWidth: '720px', margin: '0 auto' }}>
                      {[1, 2, 3, 4].map(n => (
                        <div key={n} style={{ display: 'grid', gridTemplateColumns: '1fr 2fr 1.5fr 1fr', gap: '0.85rem', alignItems: 'center', padding: '0.5rem 0' }}>
                          <div className="skeleton-line" />
                          <div className="skeleton-line" />
                          <div className="skeleton-line" />
                          <div className="skeleton-line" />
                        </div>
                      ))}
                      <div style={{ fontSize: '0.78rem', fontWeight: 600, marginTop: '0.35rem' }}>
                        Loading live records from database...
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
                        {(searchInput || searchQuery || hasColFilters || fromDate || toDate) && (
                          <button
                            type="button"
                            className="btn btn-primary"
                            style={{ padding: '0.35rem 0.75rem', fontSize: '0.78rem' }}
                            onClick={() => {
                              setSearchInput('');
                              setSearchQuery('');
                              setFromDate('');
                              setToDate('');
                              clearColFilters();
                            }}
                          >
                            Clear Search &amp; Filters
                          </button>
                        )}
                        {stageQueueTab === 'PENDING' && dateScopedWorkers.length > 0 && (
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ padding: '0.35rem 0.75rem', fontSize: '0.78rem' }}
                            onClick={() => setStageQueueTab('ALL')}
                          >
                            View All Records ({dateScopedWorkers.length})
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
                  <tr
                    key={worker.id}
                    onClick={() => setDrawerWorker(worker)}
                    style={{ cursor: 'pointer' }}
                    title="Click row to quick-preview full candidate profile"
                  >
                    {canPrintIdCards && (
                      <td
                        style={{ textAlign: 'center', padding: '0.5rem 0.35rem' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSelectIdCardWorker(worker.id);
                        }}
                      >
                        <input
                          type="checkbox"
                          aria-label={`Select ${worker.hr?.fullName || worker.id} for batch ID card printing`}
                          checked={selectedIdCardIds.includes(worker.id)}
                          onChange={() => toggleSelectIdCardWorker(worker.id)}
                          onClick={(e) => e.stopPropagation()}
                          style={{ width: '15px', height: '15px', cursor: 'pointer', accentColor: 'var(--brand-primary)' }}
                        />
                      </td>
                    )}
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

                    {/* CWMS DATA VIEW COLUMNS */}
                    {currentRole === ROLES.CWMS && (
                      <>
                        <td>
                          <div style={{ fontFamily: 'var(--font-family-mono)', fontWeight: 700, fontSize: '0.8rem' }}>
                            Site: {worker.hr?.cwmsSite || '—'}
                          </div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                            Cat: {worker.hr?.categoryCode || '—'}
                          </div>
                        </td>
                        <td>
                          <div style={{ fontFamily: 'var(--font-family-mono)', fontSize: '0.76rem', fontWeight: 600 }}>
                            Dept: {worker.hr?.deptCode || '—'} • Div: {worker.hr?.divisionCode || '—'}
                          </div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                            Desig: {worker.hr?.designationCode || '—'}
                          </div>
                        </td>
                        <td>
                          <span className={`badge badge-${(worker.hr?.cwmsSite && worker.hr?.deptCode && worker.hr?.designationCode) ? 'success' : 'warning'}`}>
                            {(worker.hr?.cwmsSite && worker.hr?.deptCode && worker.hr?.designationCode) ? 'CWMS DATA SAVED' : 'PENDING ENTRY'}
                          </span>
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
                    <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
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

                        {/* IT Role: One-Click Push to CWMS API button directly from queue */}
                        {currentRole === ROLES.IT && (
                          <button
                            id={`btn-push-cwms-row-${worker.id}`}
                            type="button"
                            className="btn btn-secondary"
                            style={{
                              padding: '0.35rem 0.7rem',
                              fontSize: '0.76rem',
                              borderColor: 'var(--info-border)',
                              color: 'var(--info-text)',
                              backgroundColor: 'var(--info-bg)',
                              fontWeight: 700,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.3rem'
                            }}
                            disabled={pushingCwmsId === worker.id}
                            onClick={() => handleRowCwmsPush(worker)}
                            title="Push Employee Master payload live to CWMS AtTrackPlus API and view result"
                          >
                            {pushingCwmsId === worker.id
                              ? <RefreshCw size={13} style={{ animation: 'spin 1s linear infinite' }} />
                              : <UploadCloud size={13} />}
                            <span>
                              {pushingCwmsId === worker.id
                                ? 'Pushing...'
                                : (worker.it?.cwmsSyncStatus === 'SYNCED' ? 'Re-Push CWMS' : 'Push CWMS')}
                            </span>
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

                        {/* Induction Form (Admin Only) & Gate Pass ID Card (Admin & HR) */}
                        {currentRole === ROLES.ADMIN && (
                          <button
                            className="btn btn-secondary"
                            style={{ padding: '0.35rem 0.55rem' }}
                            onClick={() => onViewInductionDoc(worker)}
                            title="Print / View Official Lloyd Enhanced Induction Form"
                          >
                            <Printer size={15} />
                          </button>
                        )}

                        {canPrintIdCards && (
                          <button
                            id={`btn-generate-id-card-${worker.id}`}
                            className="btn btn-secondary"
                            style={{
                              padding: '0.35rem 0.55rem',
                              color: 'var(--info-text)',
                              borderColor: 'var(--info-border)',
                              backgroundColor: 'var(--info-bg)',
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

      {/* Responsive Mobile Card Roster (<= 768px) */}
      <div className="mobile-worker-cards">
        {paginatedWorkers.map(worker => {
          const canProcess = canProcessWorker(worker);
          return (
            <article
              key={worker.id}
              className="mobile-worker-card"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem'
              }}
            >
              <button
                type="button"
                onClick={() => setDrawerWorker(worker)}
                aria-label={`Preview details for ${worker.hr?.fullName || 'Untitled Candidate'}`}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.35rem',
                  padding: 0,
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem', width: '100%' }}>
                  <div>
                    <div style={{ fontWeight: 800, color: 'var(--text-primary)' }}>{worker.hr?.fullName || 'Untitled'}</div>
                    <div style={{ fontSize: '0.75rem', fontFamily: 'var(--font-family-mono)', color: 'var(--text-muted)' }}>
                      {worker.assignedWorkerId || worker.id}{worker.hr?.tokenNumber ? ` • Token ${worker.hr.tokenNumber}` : ''}
                    </div>
                  </div>
                  {getStageBadge(worker.stage)}
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  {worker.hr?.trade || 'Trade N/A'} • {worker.hr?.contractorName || 'Contractor N/A'}
                </div>
              </button>
              <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                {canPrintIdCards && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{
                      padding: '0.35rem 0.65rem',
                      fontSize: '0.76rem',
                      color: 'var(--info-text)',
                      borderColor: 'var(--info-border)',
                      backgroundColor: 'var(--info-bg)'
                    }}
                    onClick={() => onGenerateIdCard && onGenerateIdCard(worker)}
                  >
                    <CreditCard size={13} />
                    <span>ID Card</span>
                  </button>
                )}
                {canProcess && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ padding: '0.35rem 0.7rem', fontSize: '0.76rem' }}
                    onClick={() => onOpenProcessModal(worker)}
                  >
                    <span>{getActionLabel()}</span>
                    <ArrowRight size={13} />
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.35rem 0.65rem', fontSize: '0.76rem' }}
                  onClick={() => setDrawerWorker(worker)}
                >
                  <Eye size={13} />
                  <span>Details</span>
                </button>
              </div>
            </article>
          );
        })}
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
          backgroundColor: 'var(--bg-surface-subtle)',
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
        isOpen={Boolean(liveLightboxWorker)}
        onClose={() => setLightboxWorker(null)}
        photo={liveLightboxWorker?.hr?.photo || liveLightboxWorker?.photo}
        worker={liveLightboxWorker}
      />

      {/* Slide-Over Candidate Preview Drawer */}
      {liveDrawerWorker && (
        <ModalDialog
          variant="drawer"
          onClose={() => setDrawerWorker(null)}
          ariaLabelledBy="candidate-drawer-title"
        >
          <div className="modal-header">
            <div>
              <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                Quick Candidate Overview
              </div>
              <h3 id="candidate-drawer-title" style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                {liveDrawerWorker.hr?.fullName || 'Untitled Candidate'}
              </h3>
            </div>
            <button
              type="button"
              className="modal-close-btn"
              aria-label="Close quick preview"
              onClick={() => setDrawerWorker(null)}
            >
              <X size={18} />
            </button>
          </div>

          <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
              <div style={{
                width: '60px',
                height: '68px',
                borderRadius: '8px',
                border: '1.5px solid var(--border-medium)',
                overflow: 'hidden',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: 'var(--bg-surface-subtle)',
                flexShrink: 0
              }}>
                {liveDrawerWorker.hr?.photo ? (
                  <img
                    src={liveDrawerWorker.hr.photo}
                    alt={`${liveDrawerWorker.hr?.fullName || 'Worker'} portrait`}
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                ) : (
                  <span style={{ fontWeight: 800, fontSize: '1.2rem', color: 'var(--brand-primary)' }}>
                    {liveDrawerWorker.hr?.fullName?.charAt(0) || 'W'}
                  </span>
                )}
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontFamily: 'var(--font-family-mono)', fontWeight: 800, fontSize: '0.9rem' }}>
                  {liveDrawerWorker.assignedWorkerId || liveDrawerWorker.id}
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                  {liveDrawerWorker.hr?.contractorName || '—'} • {liveDrawerWorker.hr?.trade || 'No Trade'}
                </div>
                {getStageBadge(liveDrawerWorker.stage)}
              </div>
            </div>

            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))',
              gap: '0.65rem',
              padding: '0.85rem',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--bg-surface-subtle)',
              border: '1px solid var(--border-light)',
              fontSize: '0.78rem'
            }}>
              <div><span style={{ color: 'var(--text-muted)' }}>Token:</span> <strong>{liveDrawerWorker.hr?.tokenNumber || '—'}</strong></div>
              <div><span style={{ color: 'var(--text-muted)' }}>Mobile:</span> <strong>{liveDrawerWorker.hr?.mobileNumber || '—'}</strong></div>
              <div><span style={{ color: 'var(--text-muted)' }}>CWMS Site:</span> <strong>{liveDrawerWorker.hr?.cwmsSite || '—'}</strong></div>
              <div><span style={{ color: 'var(--text-muted)' }}>Dept / Div:</span> <strong>{liveDrawerWorker.hr?.deptCode || '—'} / {liveDrawerWorker.hr?.divisionCode || '—'}</strong></div>
              <div><span style={{ color: 'var(--text-muted)' }}>Medical:</span> <strong>{liveDrawerWorker.medical?.fitnessStatus || 'Pending'}</strong></div>
              <div><span style={{ color: 'var(--text-muted)' }}>EHS Safety:</span> <strong>{liveDrawerWorker.safety?.briefingDone ? 'Briefed' : 'Pending'}</strong></div>
              <div><span style={{ color: 'var(--text-muted)' }}>IT Biometric:</span> <strong>{liveDrawerWorker.it?.faceBiometricRegistered ? 'Enrolled' : 'Pending'}</strong></div>
              <div><span style={{ color: 'var(--text-muted)' }}>CWMS Push:</span> <strong>{liveDrawerWorker.it?.cwmsSyncStatus || (liveDrawerWorker.it?.cwmsRegistered ? 'SYNCED' : 'PENDING')}</strong></div>
              <div><span style={{ color: 'var(--text-muted)' }}>Camp Bed:</span> <strong>{liveDrawerWorker.camp?.campName ? `${liveDrawerWorker.camp.campName} (${liveDrawerWorker.camp.bedNumber})` : 'Pending'}</strong></div>
              <div><span style={{ color: 'var(--text-muted)' }}>Started:</span> <strong>{formatTimestamp(liveDrawerWorker.createdAt)}</strong></div>
            </div>

            {(liveDrawerWorker.hasAadhaarDoc || liveDrawerWorker.hr?.hasAadhaarDoc || liveDrawerWorker.hr?.aadhaarCardUrl) && (
              <AadhaarDocUpload
                aadhaarCardUrl={liveDrawerWorker.hr?.aadhaarCardUrl}
                aadhaarCardName={liveDrawerWorker.hr?.aadhaarCardName}
                hasAadhaarDoc={Boolean(liveDrawerWorker.hasAadhaarDoc || liveDrawerWorker.hr?.hasAadhaarDoc || liveDrawerWorker.hr?.aadhaarCardUrl)}
                onFetchExisting={() => ensureWorkerAadhaarDoc?.(liveDrawerWorker.id)}
                isReadOnly={true}
                workerId={liveDrawerWorker.assignedWorkerId || liveDrawerWorker.id}
                workerName={liveDrawerWorker.hr?.fullName}
              />
            )}

            {Array.isArray(liveDrawerWorker.transferHistory) && liveDrawerWorker.transferHistory.length > 0 && (
              <div style={{
                padding: '0.75rem 0.85rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--info-border)',
                backgroundColor: 'var(--info-bg)',
                fontSize: '0.75rem'
              }}>
                <div style={{ fontWeight: 800, color: 'var(--info-text)', marginBottom: '0.35rem' }}>
                  Contractor Transfer History ({liveDrawerWorker.transferHistory.length})
                </div>
                {liveDrawerWorker.transferHistory.slice(0, 3).map((tr) => (
                  <div key={tr.transferId} style={{ marginTop: '0.25rem', color: 'var(--text-secondary)' }}>
                    <strong>{tr.previousContractorName || tr.previousContractorCode || '—'}</strong> ({tr.previousEmployeeId || '—'})
                    {' → '}
                    <strong>{tr.newContractorName || tr.newContractorCode || '—'}</strong> ({tr.newEmployeeId || '—'})
                    {' • '}{formatTimestamp(tr.transferredAt)}
                  </div>
                ))}
              </div>
            )}

            {(currentRole === ROLES.IT || liveDrawerWorker.it?.cwmsLastMessage) && (
              <div style={{
                padding: '0.75rem 0.85rem',
                borderRadius: 'var(--radius-sm)',
                border: `1px solid ${liveDrawerWorker.it?.cwmsSyncStatus === 'FAILED' ? 'var(--danger-border)' : liveDrawerWorker.it?.cwmsSyncStatus === 'SYNCED' ? 'var(--success-border)' : 'var(--border-medium)'}`,
                backgroundColor: liveDrawerWorker.it?.cwmsSyncStatus === 'FAILED' ? 'var(--danger-bg)' : liveDrawerWorker.it?.cwmsSyncStatus === 'SYNCED' ? 'var(--success-bg)' : 'var(--bg-surface-subtle)',
                fontSize: '0.76rem'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '0.3rem', fontWeight: 800 }}>
                  <span>CWMS API Result Block</span>
                  {currentRole === ROLES.IT && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ padding: '0.28rem 0.7rem', fontSize: '0.74rem' }}
                      disabled={pushingCwmsId === liveDrawerWorker.id}
                      onClick={() => handleRowCwmsPush(liveDrawerWorker)}
                    >
                      <UploadCloud size={12} />
                      <span>{pushingCwmsId === liveDrawerWorker.id ? 'Pushing...' : 'Push CWMS API'}</span>
                    </button>
                  )}
                </div>
                <div style={{ fontWeight: 600 }}>
                  {liveDrawerWorker.it?.cwmsLastMessage || 'No API response recorded yet. Click Push CWMS API to send and inspect the live result.'}
                </div>
              </div>
            )}
          </div>

          <div className="modal-footer">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                const target = liveDrawerWorker;
                setDrawerWorker(null);
                setQrModalWorker(target);
              }}
            >
              <QrCode size={14} />
              <span>QR Code</span>
            </button>
            {currentRole === ROLES.ADMIN && onGenerateIdCard && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  const target = liveDrawerWorker;
                  setDrawerWorker(null);
                  onGenerateIdCard(target);
                }}
              >
                <CreditCard size={14} />
                <span>ID Card</span>
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                const target = liveDrawerWorker;
                setDrawerWorker(null);
                onOpenProcessModal(target);
              }}
            >
              <span>Open Stage Workspace</span>
              <ArrowRight size={14} />
            </button>
          </div>
        </ModalDialog>
      )}
    </div>
  );
};
