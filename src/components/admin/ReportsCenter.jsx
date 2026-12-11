import React, { useState, useMemo, useEffect } from 'react';
import {
  Download,
  Printer,
  Filter,
  Search,
  Calendar,
  RotateCcw
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useWorkers } from '../../context/WorkerContext';
import {
  exportStageReportToCSV,
  filterWorkersForStageReport,
  getStageActivityDate,
  CWMS_EMPLOYEE_API_COLUMNS,
  buildCwmsEmployeeMasterRow
} from '../../services/reportService';
import { CWMS_SITES } from '../../types/cwmsMasters';
import {
  formatTimestamp,
  formatDuration,
  getMedicalFitnessMeta,
  hasWorkerPhoto
} from '../../services/validationService';
import {
  ROLES,
  STAGES,
  STAGE_META,
  TRADES,
  CAMPS,
  BLOCKS,
  PPE_ITEMS,
  DEFAULT_DROPDOWN_MASTERS
} from '../../types/constants';
import { SearchableSelect } from '../common/SearchableSelect';
import { HseSafetyTrainingSheet } from '../reports/HseSafetyTrainingSheet';

const STAGE_REPORT_META = {
  ALL: {
    title: 'Executive Reports & Analytics Center',
    subtitle: 'Generate compliant master worker rosters, medical clearance summaries, and equipment logs.',
    tableTitle: 'Master Workforce Onboarding & Accommodation Register'
  },
  HR: {
    title: 'HR Intake & Registration Report (Step 1)',
    subtitle: 'Detailed log of all candidate profiles, identity proofs, contractor deployments, and photos entered by HR.',
    tableTitle: 'HR Candidate Entry Register'
  },
  EMPLOYEE_MASTER: {
    title: 'Employee Master Report (CWMS API Columns)',
    subtitle: 'Exact Employee Master payload columns transmitted to the CWMS AtTrackPlusAPI (/employee/save), for HR and Administrator review & export.',
    tableTitle: 'CWMS Employee Master API Register'
  },
  MEDICAL: {
    title: 'Medical & Fitness Screening Report (Step 2)',
    subtitle: 'Clinical vitals, blood group, alcohol screening, follow-up schedule, and fitness verdicts recorded by Medical Officers.',
    tableTitle: 'Medical Examination & Fitness Register'
  },
  SAFETY: {
    title: 'EHS Safety Induction & PPE Report (Step 3)',
    subtitle: 'Safety briefing topics covered, PPE items dispatched, notes, and certifying Safety Officer records.',
    tableTitle: 'EHS Induction & PPE Dispatch Register'
  },
  CWMS: {
    title: 'CWMS Data Mapping Report (Step 4)',
    subtitle: 'Site, category, department, division, designation codes, and operator audit records entered in Step 4 CWMS Data stage.',
    tableTitle: 'CWMS Data Mapping Register'
  },
  IT: {
    title: 'IT Biometrics & System Sync Report (Step 5)',
    subtitle: 'Face biometric enrollment, CWMS & Campus Master sync, worker undertaking, and IT Admin verification records.',
    tableTitle: 'IT Biometric & CWMS Enrollment Register'
  },
  CAMP: {
    title: 'Camp Housing & Gate Pass Report (Step 6)',
    subtitle: 'Facility, block, room, bed allocations, contractor supervisor details, and Gate Pass activation records.',
    tableTitle: 'Camp Accommodation & Gate Pass Register'
  }
};

const getRoleDefaultReportStage = (role) => {
  if (role === ROLES.HR) return 'HR';
  if (role === ROLES.MEDICAL) return 'MEDICAL';
  if (role === ROLES.SAFETY) return 'SAFETY';
  if (role === ROLES.CWMS) return 'CWMS';
  if (role === ROLES.IT) return 'IT';
  if (role === ROLES.CAMP) return 'CAMP';
  return 'ALL';
};

const getLocalTodayStr = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const getDaysAgoStr = (days) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export const ReportsCenter = () => {
  const { currentRole } = useAuth();
  const { workers = [], contractors = [], locations = [], dropdownMasters = {} } = useWorkers();
  const isAdmin = currentRole === ROLES.ADMIN || currentRole === ROLES.LEADERSHIP;
  const isHR = currentRole === ROLES.HR;
  const isCWMS = currentRole === ROLES.CWMS;

  const [reportStage, setReportStage] = useState(() => getRoleDefaultReportStage(currentRole));
  useEffect(() => {
    setReportStage(getRoleDefaultReportStage(currentRole));
  }, [currentRole]);

  // Shared Date + Text + Core filters
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedContractor, setSelectedContractor] = useState('ALL');
  const [selectedTrade, setSelectedTrade] = useState('ALL');

  // Stage-specific filters
  const [selectedLocation, setSelectedLocation] = useState('ALL');
  const [selectedStageStatus, setSelectedStageStatus] = useState('ALL');
  const [selectedFitness, setSelectedFitness] = useState('ALL');
  const [selectedBloodGroup, setSelectedBloodGroup] = useState('ALL');
  const [selectedAlcoholTest, setSelectedAlcoholTest] = useState('ALL');
  const [selectedPpeItem, setSelectedPpeItem] = useState('ALL');
  const [selectedSafetyOfficer, setSelectedSafetyOfficer] = useState('ALL');
  const [selectedBiometricStatus, setSelectedBiometricStatus] = useState('ALL');
  const [selectedCwmsStatus, setSelectedCwmsStatus] = useState('ALL');
  const [selectedCwmsSite, setSelectedCwmsSite] = useState('ALL');
  const [selectedCampName, setSelectedCampName] = useState('ALL');
  const [selectedBlockNumber, setSelectedBlockNumber] = useState('ALL');
  const [selectedGatePassStatus, setSelectedGatePassStatus] = useState('ALL');
  const [safetyViewMode, setSafetyViewMode] = useState('SHEET'); // 'SHEET' | 'TABLE'

  const activeStage = isAdmin
    ? reportStage
    : (isHR && reportStage === 'EMPLOYEE_MASTER'
      ? 'EMPLOYEE_MASTER'
      : (isCWMS && (reportStage === 'CWMS' || reportStage === 'EMPLOYEE_MASTER') ? reportStage : getRoleDefaultReportStage(currentRole)));
  const isSafetySheetView = activeStage === 'SAFETY' && safetyViewMode === 'SHEET';
  const meta = STAGE_REPORT_META[activeStage] || STAGE_REPORT_META.ALL;

  const resetAllFilters = () => {
    setFromDate('');
    setToDate('');
    setSearchQuery('');
    setSelectedContractor('ALL');
    setSelectedTrade('ALL');
    setSelectedLocation('ALL');
    setSelectedStageStatus('ALL');
    setSelectedFitness('ALL');
    setSelectedBloodGroup('ALL');
    setSelectedAlcoholTest('ALL');
    setSelectedPpeItem('ALL');
    setSelectedSafetyOfficer('ALL');
    setSelectedBiometricStatus('ALL');
    setSelectedCwmsStatus('ALL');
    setSelectedCwmsSite('ALL');
    setSelectedCampName('ALL');
    setSelectedBlockNumber('ALL');
    setSelectedGatePassStatus('ALL');
  };

  // Dynamic dropdown option lists merging Admin Masters + existing worker values
  const contractorOptions = useMemo(() => {
    const names = new Set();
    contractors.forEach(c => { if (c?.companyName) names.add(c.companyName); });
    workers.forEach(w => { if (w.hr?.contractorName) names.add(w.hr.contractorName); });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [contractors, workers]);

  const tradeOptions = useMemo(() => {
    const base = dropdownMasters?.trades?.length ? dropdownMasters.trades : TRADES;
    const set = new Set(base);
    workers.forEach(w => { if (w.hr?.trade) set.add(w.hr.trade); });
    return Array.from(set);
  }, [dropdownMasters, workers]);

  const bloodGroupOptions = useMemo(() => {
    const base = dropdownMasters?.bloodGroups?.length ? dropdownMasters.bloodGroups : DEFAULT_DROPDOWN_MASTERS.bloodGroups;
    const set = new Set(base);
    workers.forEach(w => { if (w.medical?.bloodGroup) set.add(w.medical.bloodGroup); });
    return Array.from(set);
  }, [dropdownMasters, workers]);

  const ppeOptions = useMemo(() => {
    const base = dropdownMasters?.ppeItems?.length ? dropdownMasters.ppeItems : PPE_ITEMS;
    const set = new Set(base);
    workers.forEach(w => (w.safety?.ppeIssued || []).forEach(item => set.add(item)));
    return Array.from(set);
  }, [dropdownMasters, workers]);

  const safetyOfficerOptions = useMemo(() => {
    const set = new Set();
    workers.forEach(w => { if (w.safety?.safetyOfficerName) set.add(w.safety.safetyOfficerName); });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [workers]);

  const campOptions = useMemo(() => {
    const base = dropdownMasters?.camps?.length ? dropdownMasters.camps : CAMPS;
    const set = new Set(base);
    workers.forEach(w => { if (w.camp?.campName) set.add(w.camp.campName); });
    return Array.from(set);
  }, [dropdownMasters, workers]);

  const blockOptions = useMemo(() => {
    const base = dropdownMasters?.blocks?.length ? dropdownMasters.blocks : BLOCKS;
    const set = new Set(base);
    workers.forEach(w => { if (w.camp?.blockNumber) set.add(w.camp.blockNumber); });
    return Array.from(set);
  }, [dropdownMasters, workers]);

  const locationOptions = useMemo(() => {
    const map = new Map();
    (locations || []).forEach(l => {
      if (l?.locationCode) map.set(String(l.locationCode), `${l.locationCode} — ${l.locationName || l.locationCode}`);
    });
    workers.forEach(w => {
      const c = w.hr?.locationCode;
      if (c && !map.has(String(c))) {
        map.set(String(c), `${c} — ${w.hr?.locationName || w.hr?.workingLocation || c}`);
      }
    });
    return Array.from(map.entries()).map(([code, label]) => ({ code, label }));
  }, [locations, workers]);

  const filtered = useMemo(() => {
    return filterWorkersForStageReport(workers, activeStage, {
      fromDate,
      toDate,
      searchQuery,
      contractor: selectedContractor,
      trade: selectedTrade,
      location: selectedLocation,
      stageStatus: selectedStageStatus,
      fitness: selectedFitness,
      bloodGroup: selectedBloodGroup,
      alcoholTest: selectedAlcoholTest,
      ppeItem: selectedPpeItem,
      safetyOfficer: selectedSafetyOfficer,
      biometricStatus: selectedBiometricStatus,
      cwmsStatus: selectedCwmsStatus,
      cwmsSite: selectedCwmsSite,
      campName: selectedCampName,
      blockNumber: selectedBlockNumber,
      gatePassStatus: selectedGatePassStatus
    });
  }, [
    workers,
    activeStage,
    fromDate,
    toDate,
    searchQuery,
    selectedContractor,
    selectedTrade,
    selectedLocation,
    selectedStageStatus,
    selectedFitness,
    selectedBloodGroup,
    selectedAlcoholTest,
    selectedPpeItem,
    selectedSafetyOfficer,
    selectedBiometricStatus,
    selectedCwmsStatus,
    selectedCwmsSite,
    selectedCampName,
    selectedBlockNumber,
    selectedGatePassStatus
  ]);

  const today = getLocalTodayStr();
  const isTodaySelected = fromDate === today && toDate === today;
  const is7DaysSelected = fromDate === getDaysAgoStr(6) && toDate === today;
  const is30DaysSelected = fromDate === getDaysAgoStr(29) && toDate === today;

  const [reportPage, setReportPage] = useState(1);
  const [reportPageSize, setReportPageSize] = useState(50);

  useEffect(() => {
    setReportPage(1);
  }, [
    activeStage,
    fromDate,
    toDate,
    searchQuery,
    selectedContractor,
    selectedTrade,
    selectedLocation,
    selectedStageStatus,
    selectedFitness,
    selectedBloodGroup,
    selectedAlcoholTest,
    selectedPpeItem,
    selectedSafetyOfficer,
    selectedBiometricStatus,
    selectedCwmsStatus,
    selectedCwmsSite,
    selectedCampName,
    selectedBlockNumber,
    selectedGatePassStatus,
    reportPageSize
  ]);

  const totalReportPages = reportPageSize === 'ALL' ? 1 : Math.max(1, Math.ceil(filtered.length / reportPageSize));
  const safeReportPage = Math.min(reportPage, totalReportPages);
  const paginatedFiltered = useMemo(() => {
    if (reportPageSize === 'ALL') return filtered;
    const start = (safeReportPage - 1) * reportPageSize;
    return filtered.slice(start, start + reportPageSize);
  }, [filtered, reportPageSize, safeReportPage]);

  const stageColumnCount = activeStage === 'EMPLOYEE_MASTER'
    ? CWMS_EMPLOYEE_API_COLUMNS.length + 1
    : activeStage === 'SAFETY' || activeStage === 'CWMS'
      ? 7
      : activeStage === 'HR' || activeStage === 'MEDICAL' || activeStage === 'IT' || activeStage === 'CAMP'
        ? 8
        : 11;

  return (
    <div>
      {/* Header */}
      <div className={isSafetySheetView ? 'no-print' : ''} style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: '1.25rem',
        flexWrap: 'wrap',
        gap: '1rem'
      }}>
        <div>
          <h2 style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--text-primary)' }}>
            {meta.title}
          </h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
            {meta.subtitle}
          </p>
        </div>

        <div className="no-print" style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          <button
            id="btn-export-csv"
            className="btn btn-primary"
            onClick={() => exportStageReportToCSV(filtered, activeStage)}
          >
            <Download size={16} />
            <span>
              Export {activeStage === 'ALL' ? 'Master' : (activeStage === 'EMPLOYEE_MASTER' ? 'Employee Master' : activeStage)} Excel ({filtered.length})
            </span>
          </button>
          <button
            className="btn btn-secondary"
            onClick={() => window.print()}
          >
            <Printer size={16} />
            <span>Print Report</span>
          </button>
        </div>
      </div>

      {/* Report Switcher (Admin/Leadership: All Reports; HR & CWMS: Stage + Employee Master CWMS API) */}
      {(isAdmin || isHR || isCWMS) && (
        <div className="no-print" style={{
          display: 'flex',
          gap: '0.5rem',
          flexWrap: 'wrap',
          marginBottom: '1rem',
          padding: '0.45rem',
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-light)',
          borderRadius: 'var(--radius-md)'
        }}>
          {(isAdmin ? [
            { id: 'ALL', label: 'Master Combined' },
            { id: 'HR', label: 'HR Stage Report' },
            { id: 'EMPLOYEE_MASTER', label: 'Employee Master (CWMS API)' },
            { id: 'MEDICAL', label: 'Medical Stage Report' },
            { id: 'SAFETY', label: 'EHS Safety Report' },
            { id: 'CWMS', label: 'CWMS Data Report' },
            { id: 'IT', label: 'IT Biometrics Report' },
            { id: 'CAMP', label: 'Camp Housing Report' }
          ] : isCWMS ? [
            { id: 'CWMS', label: 'CWMS Data Report' },
            { id: 'EMPLOYEE_MASTER', label: 'Employee Master (CWMS API)' }
          ] : [
            { id: 'HR', label: 'HR Stage Report' },
            { id: 'EMPLOYEE_MASTER', label: 'Employee Master (CWMS API)' }
          ]).map(tab => (
            <button
              key={tab.id}
              id={`btn-report-tab-${tab.id.toLowerCase()}`}
              type="button"
              onClick={() => setReportStage(tab.id)}
              style={{
                padding: '0.45rem 0.9rem',
                borderRadius: '6px',
                border: activeStage === tab.id ? '1px solid var(--brand-primary)' : '1px solid transparent',
                backgroundColor: activeStage === tab.id ? 'var(--brand-primary)' : 'transparent',
                color: activeStage === tab.id ? '#FFFFFF' : 'var(--text-secondary)',
                fontWeight: 700,
                fontSize: '0.78rem',
                cursor: 'pointer'
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {/* Filter Toolbar (Date Filter + Search + Stage-Specific Searchable Dropdowns) */}
      <div className="no-print" style={{
        backgroundColor: 'var(--bg-surface)',
        border: '1px solid var(--border-light)',
        borderRadius: 'var(--radius-lg)',
        padding: '1.15rem 1.25rem',
        marginBottom: '1.25rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '1rem'
      }}>
        {/* Row 1: Date Range + Quick Presets + Search + Reset */}
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: '0.85rem', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: '150px' }}>
            <label style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
              <Calendar size={12} /> FROM DATE
            </label>
            <input
              id="report-from-date"
              type="date"
              className="form-input"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              style={{ height: '38px', fontSize: '0.82rem' }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: '150px' }}>
            <label style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
              <Calendar size={12} /> TO DATE
            </label>
            <input
              id="report-to-date"
              type="date"
              className="form-input"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              style={{ height: '38px', fontSize: '0.82rem' }}
            />
          </div>

          <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
            <button
              type="button"
              className={`btn ${isTodaySelected ? 'btn-primary' : 'btn-secondary'}`}
              style={{ padding: '0.45rem 0.7rem', fontSize: '0.75rem' }}
              onClick={() => { setFromDate(today); setToDate(today); }}
            >
              Today
            </button>
            <button
              type="button"
              className={`btn ${is7DaysSelected ? 'btn-primary' : 'btn-secondary'}`}
              style={{ padding: '0.45rem 0.7rem', fontSize: '0.75rem' }}
              onClick={() => { setFromDate(getDaysAgoStr(6)); setToDate(today); }}
            >
              Last 7 Days
            </button>
            <button
              type="button"
              className={`btn ${is30DaysSelected ? 'btn-primary' : 'btn-secondary'}`}
              style={{ padding: '0.45rem 0.7rem', fontSize: '0.75rem' }}
              onClick={() => { setFromDate(getDaysAgoStr(29)); setToDate(today); }}
            >
              Last 30 Days
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', flex: '1 1 240px', minWidth: '220px' }}>
            <label style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700 }}>
              SEARCH WORKER / EMP ID / AADHAAR / MOBILE
            </label>
            <div style={{ position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
              <input
                id="report-search-input"
                type="text"
                className="form-input"
                placeholder="Type worker name, ID, Aadhaar or mobile..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{ paddingLeft: '30px', height: '38px', fontSize: '0.82rem' }}
              />
            </div>
          </div>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={resetAllFilters}
            style={{ height: '38px', padding: '0 0.85rem', fontSize: '0.78rem' }}
            title="Clear all date and stage filters"
          >
            <RotateCcw size={14} />
            <span>Reset</span>
          </button>
        </div>

        {/* Row 2: Stage-Specific Searchable Dropdown Filters */}
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: '0.85rem', flexWrap: 'wrap', paddingTop: '0.65rem', borderTop: '1px solid var(--border-light)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: 'var(--text-secondary)', fontWeight: 700, fontSize: '0.8rem', paddingBottom: '0.5rem' }}>
            <Filter size={15} />
            <span>{activeStage} Filters:</span>
          </div>

          {/* Contractor Filter (All stages) */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: '205px' }}>
            <label style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700 }}>CONTRACTOR</label>
            <SearchableSelect
              className="filter-select"
              value={selectedContractor}
              onChange={(e) => setSelectedContractor(e.target.value)}
            >
              <option value="ALL">All Contractors ({contractorOptions.length})</option>
              {contractorOptions.map(name => (
                <option key={name} value={name}>{name}</option>
              ))}
            </SearchableSelect>
          </div>

          {/* Trade Filter (All stages) */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: '175px' }}>
            <label style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700 }}>SKILL TRADE</label>
            <SearchableSelect
              className="filter-select"
              value={selectedTrade}
              onChange={(e) => setSelectedTrade(e.target.value)}
            >
              <option value="ALL">All Skill Trades</option>
              {tradeOptions.map(t => (
                <option key={t} value={t}>{t}</option>
              ))}
            </SearchableSelect>
          </div>

          {/* HR Specific Filters */}
          {activeStage === 'HR' && (
            <>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: '190px' }}>
                <label style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700 }}>PLANT LOCATION</label>
                <SearchableSelect
                  className="filter-select"
                  value={selectedLocation}
                  onChange={(e) => setSelectedLocation(e.target.value)}
                >
                  <option value="ALL">All Locations</option>
                  {locationOptions.map(loc => (
                    <option key={loc.code} value={loc.code}>{loc.label}</option>
                  ))}
                </SearchableSelect>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: '185px' }}>
                <label style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700 }}>PIPELINE STAGE</label>
                <SearchableSelect
                  className="filter-select"
                  value={selectedStageStatus}
                  onChange={(e) => setSelectedStageStatus(e.target.value)}
                >
                  <option value="ALL">All Current Stages</option>
                  <option value={String(STAGES.HR)}>At HR / Contractor Intake (Step 1)</option>
                  <option value={String(STAGES.MEDICAL)}>At Medical (Step 2)</option>
                  <option value={String(STAGES.SAFETY)}>At EHS Safety (Step 3)</option>
                  <option value={String(STAGES.CWMS)}>At CWMS Data (Step 4)</option>
                  <option value={String(STAGES.IT)}>At IT Biometrics (Step 5)</option>
                  <option value={String(STAGES.CAMP)}>At Camp Housing (Step 6)</option>
                  <option value={String(STAGES.COMPLETED)}>Completed</option>
                  <option value={String(STAGES.FLAGGED)}>Flagged / Unfit</option>
                </SearchableSelect>
              </div>
            </>
          )}

          {/* Medical / All Specific Filters */}
          {(activeStage === 'MEDICAL' || activeStage === 'ALL') && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: '195px' }}>
              <label style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700 }}>MEDICAL VERDICT</label>
              <SearchableSelect
                className="filter-select"
                value={selectedFitness}
                onChange={(e) => setSelectedFitness(e.target.value)}
              >
                <option value="ALL">All Verdicts</option>
                <option value="FIT">Certified FIT</option>
                <option value="FIT_WITH_PRECAUTIONS">FIT With Precautions</option>
                <option value="FIT_WITH_FOLLOW_UP">FIT With Follow-Up</option>
                <option value="HOLD">Medical HOLD</option>
                <option value="UNFIT">Flagged UNFIT</option>
                {activeStage === 'ALL' && <option value="PENDING">Pending Medical Exam</option>}
              </SearchableSelect>
            </div>
          )}

          {activeStage === 'MEDICAL' && (
            <>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: '160px' }}>
                <label style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700 }}>BLOOD GROUP</label>
                <SearchableSelect
                  className="filter-select"
                  value={selectedBloodGroup}
                  onChange={(e) => setSelectedBloodGroup(e.target.value)}
                >
                  <option value="ALL">All Blood Groups</option>
                  {bloodGroupOptions.map(bg => (
                    <option key={bg} value={bg}>{bg}</option>
                  ))}
                </SearchableSelect>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: '165px' }}>
                <label style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700 }}>ALCOHOL TEST</label>
                <SearchableSelect
                  className="filter-select"
                  value={selectedAlcoholTest}
                  onChange={(e) => setSelectedAlcoholTest(e.target.value)}
                >
                  <option value="ALL">All Results</option>
                  <option value="Pass">Pass (0.00% BAC)</option>
                  <option value="Fail">Fail (Detected)</option>
                </SearchableSelect>
              </div>
            </>
          )}

          {/* Safety Specific Filters */}
          {activeStage === 'SAFETY' && (
            <>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: '215px' }}>
                <label style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700 }}>PPE ISSUED FILTER</label>
                <SearchableSelect
                  className="filter-select"
                  value={selectedPpeItem}
                  onChange={(e) => setSelectedPpeItem(e.target.value)}
                >
                  <option value="ALL">Any PPE Item</option>
                  {ppeOptions.map(item => (
                    <option key={item} value={item}>{item}</option>
                  ))}
                </SearchableSelect>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: '195px' }}>
                <label style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700 }}>SAFETY OFFICER</label>
                <SearchableSelect
                  className="filter-select"
                  value={selectedSafetyOfficer}
                  onChange={(e) => setSelectedSafetyOfficer(e.target.value)}
                >
                  <option value="ALL">All Safety Officers</option>
                  {safetyOfficerOptions.map(off => (
                    <option key={off} value={off}>{off}</option>
                  ))}
                </SearchableSelect>
              </div>
            </>
          )}

          {/* CWMS Data & Employee Master (CWMS API) Specific Filters */}
          {(activeStage === 'EMPLOYEE_MASTER' || activeStage === 'CWMS') && (
            <>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: '185px' }}>
                <label style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700 }}>CWMS SITE</label>
                <SearchableSelect
                  className="filter-select"
                  value={selectedCwmsSite}
                  onChange={(e) => setSelectedCwmsSite(e.target.value)}
                >
                  <option value="ALL">All CWMS Sites</option>
                  {(dropdownMasters?.cwmsSites?.length ? dropdownMasters.cwmsSites : CWMS_SITES).map(s => (
                    <option key={s.value} value={s.value}>{s.value} — {s.label}</option>
                  ))}
                </SearchableSelect>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: '175px' }}>
                <label style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700 }}>CWMS API STATUS</label>
                <SearchableSelect
                  className="filter-select"
                  value={selectedCwmsStatus}
                  onChange={(e) => setSelectedCwmsStatus(e.target.value)}
                >
                  <option value="ALL">All Sync States</option>
                  <option value="SYNCED">Synced (200 OK)</option>
                  <option value="FAILED">Failed</option>
                  <option value="PENDING">Pending Push</option>
                </SearchableSelect>
              </div>
            </>
          )}

          {/* IT Specific Filters */}
          {activeStage === 'IT' && (
            <>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: '180px' }}>
                <label style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700 }}>FACE BIOMETRIC</label>
                <SearchableSelect
                  className="filter-select"
                  value={selectedBiometricStatus}
                  onChange={(e) => setSelectedBiometricStatus(e.target.value)}
                >
                  <option value="ALL">All Biometric States</option>
                  <option value="ENROLLED">Enrolled</option>
                  <option value="PENDING">Pending</option>
                </SearchableSelect>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: '175px' }}>
                <label style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700 }}>CWMS SYNC</label>
                <SearchableSelect
                  className="filter-select"
                  value={selectedCwmsStatus}
                  onChange={(e) => setSelectedCwmsStatus(e.target.value)}
                >
                  <option value="ALL">All CWMS States</option>
                  <option value="SYNCED">Synced</option>
                  <option value="PENDING">Pending</option>
                </SearchableSelect>
              </div>
            </>
          )}

          {/* Camp Specific Filters */}
          {activeStage === 'CAMP' && (
            <>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: '195px' }}>
                <label style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700 }}>CAMP FACILITY</label>
                <SearchableSelect
                  className="filter-select"
                  value={selectedCampName}
                  onChange={(e) => setSelectedCampName(e.target.value)}
                >
                  <option value="ALL">All Camp Facilities</option>
                  {campOptions.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </SearchableSelect>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: '155px' }}>
                <label style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700 }}>BLOCK / WING</label>
                <SearchableSelect
                  className="filter-select"
                  value={selectedBlockNumber}
                  onChange={(e) => setSelectedBlockNumber(e.target.value)}
                >
                  <option value="ALL">All Blocks</option>
                  {blockOptions.map(b => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </SearchableSelect>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: '165px' }}>
                <label style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700 }}>GATE PASS</label>
                <SearchableSelect
                  className="filter-select"
                  value={selectedGatePassStatus}
                  onChange={(e) => setSelectedGatePassStatus(e.target.value)}
                >
                  <option value="ALL">All Gate Passes</option>
                  <option value="ACTIVE">Active Only</option>
                  <option value="INACTIVE">Inactive Only</option>
                </SearchableSelect>
              </div>
            </>
          )}

          {activeStage === 'SAFETY' && (
            <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
              <button
                type="button"
                id="btn-safety-view-sheet"
                className={`btn ${safetyViewMode === 'SHEET' ? 'btn-primary' : 'btn-secondary'}`}
                style={{ padding: '0.45rem 0.75rem', fontSize: '0.78rem' }}
                onClick={() => setSafetyViewMode('SHEET')}
              >
                HSE Sheet Format
              </button>
              <button
                type="button"
                id="btn-safety-view-table"
                className={`btn ${safetyViewMode === 'TABLE' ? 'btn-primary' : 'btn-secondary'}`}
                style={{ padding: '0.45rem 0.75rem', fontSize: '0.78rem' }}
                onClick={() => setSafetyViewMode('TABLE')}
              >
                Tabular Register
              </button>
            </div>
          )}

          <div style={{ marginLeft: 'auto', fontSize: '0.85rem', color: 'var(--text-muted)', paddingBottom: '0.45rem' }}>
            Showing <strong>{filtered.length}</strong> records
          </div>
        </div>
      </div>

      {isSafetySheetView ? (
        <HseSafetyTrainingSheet
          workers={filtered}
          selectedContractor={selectedContractor}
          fromDate={fromDate}
          toDate={toDate}
          onSwitchToTabular={() => setSafetyViewMode('TABLE')}
        />
      ) : (
        <div className="table-card">
        <div style={{ padding: '1.15rem 1.25rem', borderBottom: '1px solid var(--border-light)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          <h3 style={{ fontSize: '1rem', fontWeight: 800 }}>
            {meta.tableTitle}
          </h3>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            Lloyds Metals &amp; Energy Limited • {activeStage} Stage Records ({filtered.length})
          </span>
        </div>

        <div className="data-table-wrapper">
          <table className="data-table">
            <thead>
              {activeStage === 'HR' && (
                <tr>
                  <th>Employee / Ref ID</th>
                  <th>Candidate Identity</th>
                  <th>Mobile &amp; Emergency</th>
                  <th>Govt ID Verification</th>
                  <th>Contractor &amp; Location</th>
                  <th>Trade &amp; Activity</th>
                  <th>Photo</th>
                  <th>Current Stage</th>
                  <th>HR Registered At</th>
                </tr>
              )}
              {activeStage === 'EMPLOYEE_MASTER' && (
                <tr>
                  <th>cwms_sync_status</th>
                  {CWMS_EMPLOYEE_API_COLUMNS.map(col => (
                    <th key={col} style={{ fontFamily: 'var(--font-family-mono)', fontSize: '0.72rem', whiteSpace: 'nowrap' }}>
                      {col}
                    </th>
                  ))}
                </tr>
              )}
              {activeStage === 'MEDICAL' && (
                <tr>
                  <th>Employee / Ref ID</th>
                  <th>Worker Details</th>
                  <th>Blood Group &amp; BMI</th>
                  <th>BP / SpO2 / Pulse / RBS</th>
                  <th>Vision / Hearing / Alcohol</th>
                  <th>Verdict &amp; Follow-Up</th>
                  <th>Examiner &amp; Remarks</th>
                  <th>Examined At</th>
                </tr>
              )}
              {activeStage === 'SAFETY' && (
                <tr>
                  <th>Employee / Ref ID</th>
                  <th>Worker Details</th>
                  <th>Briefing Topics Covered</th>
                  <th>PPE Items Dispatched</th>
                  <th>PPE Notes</th>
                  <th>Safety Officer</th>
                  <th>Induction Date</th>
                </tr>
              )}
              {activeStage === 'CWMS' && (
                <tr>
                  <th>Employee / Ref ID</th>
                  <th>Worker Details</th>
                  <th>CWMS Site</th>
                  <th>Category &amp; Dept</th>
                  <th>Division &amp; Designation</th>
                  <th>CWMS Operator</th>
                  <th>CWMS Entered At</th>
                </tr>
              )}
              {activeStage === 'IT' && (
                <tr>
                  <th>Employee / Ref ID</th>
                  <th>Worker Details</th>
                  <th>Face Biometrics</th>
                  <th>CWMS Sync</th>
                  <th>Campus Master</th>
                  <th>Undertaking</th>
                  <th>IT Admin Signature</th>
                  <th>Enrollment Date</th>
                </tr>
              )}
              {activeStage === 'CAMP' && (
                <tr>
                  <th>Employee / Ref ID</th>
                  <th>Worker Details</th>
                  <th>Camp &amp; Block</th>
                  <th>Room &amp; Bed</th>
                  <th>Contractor Supervisor</th>
                  <th>Gate Pass Status</th>
                  <th>Allocated By</th>
                  <th>Allocation Date</th>
                </tr>
              )}
              {activeStage === 'ALL' && (
                <tr>
                  <th>Worker ID</th>
                  <th>Worker Full Name</th>
                  <th>Trade</th>
                  <th>Contractor Agency</th>
                  <th>Stage &amp; Pipeline</th>
                  <th>Medical Fitness</th>
                  <th>Vitals (BP/SpO2)</th>
                  <th>EHS Briefing</th>
                  <th>Biometrics</th>
                  <th>Camp Housing</th>
                  <th>Process Timeline</th>
                </tr>
              )}
            </thead>

            <tbody>
              {paginatedFiltered.length === 0 ? (
                <tr>
                  <td
                    colSpan={stageColumnCount}
                    style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-muted)' }}
                  >
                    No matching records found for the selected {activeStage} stage and date/attribute filters.
                  </td>
                </tr>
              ) : paginatedFiltered.map(w => {
                if (activeStage === 'HR') {
                  const hasPhoto = hasWorkerPhoto(w);
                  return (
                    <tr key={w.id}>
                      <td>
                        <div style={{ fontFamily: 'var(--font-family-mono)', fontWeight: 700 }}>{w.assignedWorkerId || 'PENDING'}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{w.id}</div>
                        {w.hr?.tokenNumber && <div style={{ fontSize: '0.7rem', color: '#0369A1', fontWeight: 700 }}>Token: {w.hr.tokenNumber}</div>}
                      </td>
                      <td>
                        <div style={{ fontWeight: 700 }}>{w.hr?.fullName}</div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                          S/o {w.hr?.fatherHusbandName || '—'} • {w.hr?.age || '—'} yrs • {w.hr?.gender || '—'}
                        </div>
                        {w.hr?.address && (
                          <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', maxWidth: '220px' }}>{w.hr.address}</div>
                        )}
                      </td>
                      <td style={{ fontSize: '0.76rem' }}>
                        <div><strong>Ph:</strong> {w.hr?.mobileNumber || '—'}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                          Emg: {w.hr?.emergencyPerson || '—'} ({w.hr?.emergencyMobile || '—'})
                        </div>
                      </td>
                      <td style={{ fontSize: '0.78rem' }}>
                        <div style={{ fontWeight: 600 }}>{w.hr?.idProofType || 'Aadhaar'}</div>
                        <div style={{ fontFamily: 'var(--font-family-mono)', fontSize: '0.75rem' }}>{w.hr?.idProofRef || '—'}</div>
                      </td>
                      <td style={{ fontSize: '0.78rem' }}>
                        <div style={{ fontWeight: 600 }}>{w.hr?.contractorName || '—'}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                          Code: {w.hr?.contractorCode || '—'} • Loc: {w.hr?.locationCode || '15'} ({w.hr?.workingLocation || w.hr?.locationName || '—'})
                        </div>
                      </td>
                      <td style={{ fontSize: '0.76rem' }}>
                        <span className="badge badge-purple">{w.hr?.trade || '—'}</span>
                        {w.hr?.activity && <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '2px' }}>{w.hr.activity}</div>}
                      </td>
                      <td>
                        <span className={`badge badge-${hasPhoto ? 'success' : 'danger'}`}>
                          {hasPhoto ? 'Uploaded' : 'Missing'}
                        </span>
                      </td>
                      <td>
                        <span className={`badge badge-${STAGE_META[w.stage]?.color || 'info'}`}>
                          {STAGE_META[w.stage]?.label || 'Unknown'}
                        </span>
                      </td>
                      <td style={{ fontSize: '0.74rem' }}>
                        {formatTimestamp(getStageActivityDate(w, 'HR'))}
                      </td>
                    </tr>
                  );
                }

                if (activeStage === 'EMPLOYEE_MASTER') {
                  const apiRow = buildCwmsEmployeeMasterRow(w);
                  const syncState = (w.it?.cwmsSyncStatus === 'SYNCED' || w.it?.cwmsRegistered)
                    ? 'SYNCED'
                    : (w.it?.cwmsSyncStatus === 'FAILED' ? 'FAILED' : 'PENDING');
                  return (
                    <tr key={w.id}>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <span className={`badge badge-${syncState === 'SYNCED' ? 'success' : (syncState === 'FAILED' ? 'danger' : 'warning')}`}>
                          {syncState}
                        </span>
                      </td>
                      {CWMS_EMPLOYEE_API_COLUMNS.map(col => (
                        <td
                          key={col}
                          style={{
                            fontSize: '0.75rem',
                            whiteSpace: 'nowrap',
                            fontFamily: ['emp_code', 'enrollment_no', 'cont_code', 'dept_code', 'designation_code', 'area_code', 'category_code', 'division_code', 'site', 'site_code', 'id_no', 'mobile_no', 'alternate_mobile_no', 'dob', 'doj', 'shift_applicable_date'].includes(col)
                              ? 'var(--font-family-mono)'
                              : undefined
                          }}
                        >
                          {apiRow[col] || '—'}
                        </td>
                      ))}
                    </tr>
                  );
                }

                if (activeStage === 'MEDICAL') {
                  const fm = getMedicalFitnessMeta(w.medical?.fitnessStatus);
                  return (
                    <tr key={w.id}>
                      <td>
                        <div style={{ fontFamily: 'var(--font-family-mono)', fontWeight: 700 }}>{w.assignedWorkerId || 'PENDING'}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{w.id}</div>
                        {w.hr?.tokenNumber && <div style={{ fontSize: '0.7rem', color: '#0369A1', fontWeight: 700 }}>Token: {w.hr.tokenNumber}</div>}
                      </td>
                      <td>
                        <div style={{ fontWeight: 700 }}>{w.hr?.fullName}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{w.hr?.trade} • {w.hr?.contractorName}</div>
                      </td>
                      <td style={{ fontSize: '0.76rem' }}>
                        <div><strong>{w.medical?.bloodGroup || '—'}</strong></div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                          {w.medical?.heightCm || '—'}cm / {w.medical?.weightKg || '—'}kg • BMI: {w.medical?.bmi || '—'} ({w.medical?.bmiCategory || '—'})
                        </div>
                      </td>
                      <td style={{ fontSize: '0.75rem' }}>
                        <div><strong>BP:</strong> {w.medical?.bpSystolic ? `${w.medical.bpSystolic}/${w.medical.bpDiastolic}` : '—'} • <strong>SpO2:</strong> {w.medical?.spo2 || '—'}%</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                          Pulse: {w.medical?.pulseRate || '—'} • Resp: {w.medical?.respirationRate || '—'} • RBS: {w.medical?.rbs || '—'}
                        </div>
                      </td>
                      <td style={{ fontSize: '0.74rem' }}>
                        <div>Vis: {w.medical?.visionTest || '—'} • Vertigo: {w.medical?.vertigoTest || '—'}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                          Ear: {w.medical?.hearingTest || '—'} • Alcohol: <strong>{w.medical?.alcoholTest || '—'}</strong>
                        </div>
                      </td>
                      <td style={{ fontSize: '0.75rem' }}>
                        <span className={`badge badge-${fm.badge}`}>{fm.shortLabel}</span>
                        {w.medical?.followUpDate && (
                          <div style={{ fontSize: '0.68rem', color: 'var(--warning-text)', marginTop: '2px' }}>
                            Follow-Up: {w.medical.followUpDate} ({w.medical.followUpDays || '—'}d)
                          </div>
                        )}
                        {Array.isArray(w.medical?.history) && w.medical.history.length > 0 && (
                          <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                            Prior exams: {w.medical.history.length}
                          </div>
                        )}
                      </td>
                      <td style={{ fontSize: '0.75rem' }}>
                        <div style={{ fontWeight: 600 }}>{w.medical?.examinerName || '—'}</div>
                        {w.medical?.remarks && (
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', maxWidth: '180px' }}>{w.medical.remarks}</div>
                        )}
                      </td>
                      <td style={{ fontSize: '0.74rem' }}>
                        {formatTimestamp(getStageActivityDate(w, 'MEDICAL'))}
                      </td>
                    </tr>
                  );
                }

                if (activeStage === 'SAFETY') {
                  const topics = w.safety?.topicsCovered || [];
                  const ppes = w.safety?.ppeIssued || [];
                  return (
                    <tr key={w.id}>
                      <td>
                        <div style={{ fontFamily: 'var(--font-family-mono)', fontWeight: 700 }}>{w.assignedWorkerId || 'PENDING'}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{w.id}</div>
                        {w.hr?.tokenNumber && <div style={{ fontSize: '0.7rem', color: '#0369A1', fontWeight: 700 }}>Token: {w.hr.tokenNumber}</div>}
                      </td>
                      <td>
                        <div style={{ fontWeight: 700 }}>{w.hr?.fullName}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{w.hr?.trade} • {w.hr?.contractorName}</div>
                      </td>
                      <td style={{ fontSize: '0.74rem', maxWidth: '250px' }}>
                        <span className={`badge badge-${w.safety?.briefingDone ? 'success' : 'warning'}`}>
                          {w.safety?.briefingDone ? `${topics.length} Topics Briefed` : 'Pending'}
                        </span>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '3px' }}>
                          {topics.join(', ') || '—'}
                        </div>
                      </td>
                      <td style={{ fontSize: '0.74rem', maxWidth: '250px' }}>
                        <strong>{ppes.length} items:</strong>{' '}
                        <span style={{ color: 'var(--text-secondary)' }}>{ppes.join(', ') || 'None'}</span>
                      </td>
                      <td style={{ fontSize: '0.74rem', maxWidth: '180px' }}>
                        {w.safety?.ppeNotes || '—'}
                      </td>
                      <td style={{ fontSize: '0.76rem', fontWeight: 600 }}>
                        {w.safety?.safetyOfficerName || '—'}
                      </td>
                      <td style={{ fontSize: '0.74rem' }}>
                        {w.safety?.safetyDate || formatTimestamp(getStageActivityDate(w, 'SAFETY'))}
                      </td>
                    </tr>
                  );
                }

                if (activeStage === 'CWMS') {
                  return (
                    <tr key={w.id}>
                      <td>
                        <div style={{ fontFamily: 'var(--font-family-mono)', fontWeight: 700 }}>{w.assignedWorkerId || 'PENDING'}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{w.id}</div>
                        {w.hr?.tokenNumber && <div style={{ fontSize: '0.7rem', color: '#0369A1', fontWeight: 700 }}>Token: {w.hr.tokenNumber}</div>}
                      </td>
                      <td>
                        <div style={{ fontWeight: 700 }}>{w.hr?.fullName}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{w.hr?.contractorName}</div>
                      </td>
                      <td style={{ fontFamily: 'var(--font-family-mono)', fontWeight: 700 }}>
                        {w.hr?.cwmsSite || '—'}
                      </td>
                      <td style={{ fontFamily: 'var(--font-family-mono)', fontSize: '0.76rem' }}>
                        <div>Cat: {w.hr?.categoryCode || '—'}</div>
                        <div>Dept: {w.hr?.deptCode || '—'}</div>
                      </td>
                      <td style={{ fontFamily: 'var(--font-family-mono)', fontSize: '0.76rem' }}>
                        <div>Div: {w.hr?.divisionCode || '—'}</div>
                        <div>Desig: {w.hr?.designationCode || '—'}</div>
                      </td>
                      <td style={{ fontSize: '0.76rem', fontWeight: 600 }}>
                        {w.hr?.cwmsEnteredBy || w.cwms?.enteredBy || '—'}
                      </td>
                      <td style={{ fontSize: '0.74rem' }}>
                        {formatTimestamp(getStageActivityDate(w, 'CWMS'))}
                      </td>
                    </tr>
                  );
                }

                if (activeStage === 'IT') {
                  return (
                    <tr key={w.id}>
                      <td>
                        <div style={{ fontFamily: 'var(--font-family-mono)', fontWeight: 700 }}>{w.assignedWorkerId || 'PENDING'}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{w.id}</div>
                        {w.hr?.tokenNumber && <div style={{ fontSize: '0.7rem', color: '#0369A1', fontWeight: 700 }}>Token: {w.hr.tokenNumber}</div>}
                      </td>
                      <td>
                        <div style={{ fontWeight: 700 }}>{w.hr?.fullName}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{w.hr?.trade} • {w.hr?.contractorName}</div>
                      </td>
                      <td>
                        <span className={`badge badge-${w.it?.faceBiometricRegistered ? 'success' : 'danger'}`}>
                          {w.it?.faceBiometricRegistered ? 'ENROLLED' : 'PENDING'}
                        </span>
                      </td>
                      <td>
                        <span className={`badge badge-${w.it?.cwmsRegistered ? 'success' : 'warning'}`}>
                          {w.it?.cwmsRegistered ? 'SYNCED' : 'PENDING'}
                        </span>
                      </td>
                      <td>
                        <span className={`badge badge-${w.it?.campusMasterUploaded ? 'success' : 'warning'}`}>
                          {w.it?.campusMasterUploaded ? 'UPLOADED' : 'PENDING'}
                        </span>
                      </td>
                      <td>
                        <span className={`badge badge-${w.it?.undertakingAccepted ? 'success' : 'warning'}`}>
                          {w.it?.undertakingAccepted ? 'ACCEPTED' : 'PENDING'}
                        </span>
                      </td>
                      <td style={{ fontSize: '0.76rem', fontWeight: 600 }}>
                        {w.it?.itAdminSignature || '—'}
                      </td>
                      <td style={{ fontSize: '0.74rem' }}>
                        {w.it?.itDate || formatTimestamp(getStageActivityDate(w, 'IT'))}
                      </td>
                    </tr>
                  );
                }

                if (activeStage === 'CAMP') {
                  return (
                    <tr key={w.id}>
                      <td>
                        <div style={{ fontFamily: 'var(--font-family-mono)', fontWeight: 700 }}>{w.assignedWorkerId || 'PENDING'}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{w.id}</div>
                        {w.hr?.tokenNumber && <div style={{ fontSize: '0.7rem', color: '#0369A1', fontWeight: 700 }}>Token: {w.hr.tokenNumber}</div>}
                      </td>
                      <td>
                        <div style={{ fontWeight: 700 }}>{w.hr?.fullName}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{w.hr?.trade} • {w.hr?.contractorName}</div>
                      </td>
                      <td style={{ fontSize: '0.78rem' }}>
                        <div style={{ fontWeight: 700 }}>{w.camp?.campName || '—'}</div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{w.camp?.blockNumber || '—'}</div>
                      </td>
                      <td style={{ fontSize: '0.78rem' }}>
                        <strong>Room {w.camp?.roomNumber || '—'}</strong> • {w.camp?.bedNumber || '—'}
                      </td>
                      <td style={{ fontSize: '0.75rem' }}>
                        <div>{w.camp?.contractorSupervisor || '—'}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{w.camp?.supervisorMobile || '—'}</div>
                      </td>
                      <td>
                        <span className={`badge badge-${w.camp?.gatePassActive ? 'success' : 'warning'}`}>
                          {w.camp?.gatePassActive ? 'ACTIVE' : 'INACTIVE'}
                        </span>
                      </td>
                      <td style={{ fontSize: '0.75rem' }}>
                        {w.camp?.allocatedBy || '—'}
                      </td>
                      <td style={{ fontSize: '0.74rem' }}>
                        {w.camp?.allocationDate || formatTimestamp(getStageActivityDate(w, 'CAMP'))}
                      </td>
                    </tr>
                  );
                }

                // Master combined table (activeStage === 'ALL')
                return (
                  <tr key={w.id}>
                    <td style={{ fontFamily: 'var(--font-family-mono)', fontWeight: 700 }}>
                      <div>{w.assignedWorkerId || w.id}</div>
                      {w.hr?.tokenNumber && <div style={{ fontSize: '0.7rem', color: '#0369A1', fontWeight: 700 }}>Token: {w.hr.tokenNumber}</div>}
                    </td>
                    <td>
                      <div style={{ fontWeight: 700 }}>{w.hr?.fullName}</div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Age: {w.hr?.age} • Ph: {w.hr?.mobileNumber}</div>
                    </td>
                    <td><span className="badge badge-purple">{w.hr?.trade}</span></td>
                    <td style={{ fontSize: '0.8rem' }}>{w.hr?.contractorName}</td>
                    <td>
                      <span className={`badge badge-${STAGE_META[w.stage]?.color || 'info'}`}>
                        {STAGE_META[w.stage]?.label || 'Unknown'}
                      </span>
                    </td>
                    <td>
                      {w.medical?.fitnessStatus ? (() => {
                        const fm = getMedicalFitnessMeta(w.medical.fitnessStatus);
                        return (
                          <span className={`badge badge-${fm.badge}`}>
                            {fm.shortLabel}
                          </span>
                        );
                      })() : (
                        <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>Pending</span>
                      )}
                    </td>
                    <td style={{ fontSize: '0.75rem' }}>
                      {w.medical?.bpSystolic ? `${w.medical.bpSystolic}/${w.medical?.bpDiastolic} mmHg` : '—'}
                    </td>
                    <td>
                      <span className={`badge badge-${w.safety?.briefingDone ? 'success' : 'warning'}`}>
                        {w.safety?.briefingDone ? 'COMPLETE' : 'PENDING'}
                      </span>
                    </td>
                    <td>
                      <span className={`badge badge-${w.it?.faceBiometricRegistered ? 'success' : 'danger'}`}>
                        {w.it?.faceBiometricRegistered ? 'ENROLLED' : 'NO'}
                      </span>
                    </td>
                    <td style={{ fontSize: '0.8rem' }}>
                      {w.camp?.campName ? (
                        <div>
                          <strong>{w.camp.campName}</strong>
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{w.camp.roomNumber} ({w.camp.bedNumber})</div>
                        </div>
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>Unallocated</span>
                      )}
                    </td>
                    <td style={{ fontSize: '0.74rem', lineHeight: 1.45, minWidth: '175px' }}>
                      <div><strong>Start:</strong> {formatTimestamp(w.createdAt)}</div>
                      <div>
                        <strong>End:</strong>{' '}
                        {w.completedAt ? (
                          <span style={{ color: 'var(--success-text, #047857)', fontWeight: 600 }}>{formatTimestamp(w.completedAt)}</span>
                        ) : (
                          <span style={{ color: 'var(--text-muted)' }}>In Progress</span>
                        )}
                      </div>
                      {w.completedAt && formatDuration(w.createdAt, w.completedAt) && (
                        <div style={{ fontSize: '0.68rem', color: 'var(--brand-primary)', fontWeight: 700 }}>
                          Duration: {formatDuration(w.createdAt, w.completedAt)}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {filtered.length > 0 && (
          <div className="no-print" style={{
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
                {reportPageSize === 'ALL' ? 1 : (safeReportPage - 1) * reportPageSize + 1}
                –
                {reportPageSize === 'ALL' ? filtered.length : Math.min(safeReportPage * reportPageSize, filtered.length)}
              </strong>{' '}
              of <strong>{filtered.length}</strong> records
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
              <span style={{ color: 'var(--text-muted)' }}>Rows:</span>
              {[50, 100, 250, 'ALL'].map(sz => (
                <button
                  key={String(sz)}
                  type="button"
                  className={`btn ${reportPageSize === sz ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ padding: '0.25rem 0.55rem', fontSize: '0.74rem' }}
                  onClick={() => setReportPageSize(sz)}
                >
                  {sz === 'ALL' ? 'All' : sz}
                </button>
              ))}
              {totalReportPages > 1 && (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ padding: '0.25rem 0.65rem', fontSize: '0.75rem' }}
                    disabled={safeReportPage <= 1}
                    onClick={() => setReportPage(p => Math.max(1, p - 1))}
                  >
                    Prev
                  </button>
                  <span style={{ fontWeight: 700, padding: '0 0.35rem' }}>
                    Page {safeReportPage} / {totalReportPages}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ padding: '0.25rem 0.65rem', fontSize: '0.75rem' }}
                    disabled={safeReportPage >= totalReportPages}
                    onClick={() => setReportPage(p => Math.min(totalReportPages, p + 1))}
                  >
                    Next
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
      )}
    </div>
  );
};
