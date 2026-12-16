import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  UploadCloud,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Search,
  History,
  Square,
  Download,
  ChevronDown,
  ChevronUp,
  Clock,
  CheckSquare,
  ListChecks
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useWorkers } from '../../context/WorkerContext';
import { ROLES, STAGES, STAGE_META } from '../../types/constants';
import { CWMS_SITES } from '../../types/cwmsMasters';
import { filterWorkersByDateRange, filterRecordsByDateRange } from '../../services/reportService';
import { doesWorkerMatchSearch } from '../../services/workerSearchUtils';
import { SearchableSelect } from '../common/SearchableSelect';
import { DateFilterBar } from '../common/DateFilterBar';

const getMissingCwmsFields = (worker) => {
  const hr = worker?.hr || {};
  const missing = [];
  if (!String(worker?.assignedWorkerId || '').trim()) missing.push('Employee ID');
  if (!String(hr.contractorCode || '').trim()) missing.push('Contractor Code');
  if (!String(hr.fullName || '').trim()) missing.push('Full Name');
  if (!String(hr.cwmsSite || '').trim()) missing.push('Site Code');
  if (!String(hr.deptCode || '').trim()) missing.push('Dept Code');
  if (!String(hr.designationCode || '').trim()) missing.push('Designation Code');
  if (!String(hr.categoryCode || '').trim()) missing.push('Category Code');
  if (!String(hr.divisionCode || '').trim()) missing.push('Division Code');
  if (!String(hr.mobileNumber || '').trim()) missing.push('Mobile');
  if (!String(hr.dob || '').trim()) missing.push('DOB');
  if (!String(hr.idProofRef || '').trim()) missing.push('Aadhaar/ID');
  return missing;
};

const getWorkerSyncState = (worker) => {
  const raw = String(worker?.it?.cwmsSyncStatus || '').toUpperCase();
  if (raw === 'SYNCED' || worker?.it?.cwmsRegistered) return 'SYNCED';
  if (raw === 'FAILED') return 'FAILED';
  return 'PENDING';
};

const csvCell = (val) => {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
};

export const CwmsPushCenter = () => {
  const { currentRole } = useAuth();
  const {
    workers = [],
    pushWorkerToCwms,
    fetchCwmsLogs,
    refreshWorkers,
    showToast
  } = useWorkers();

  const isITRole = currentRole === ROLES.IT;

  const [activeTab, setActiveTab] = useState('QUEUE'); // 'QUEUE' | 'LOGS'
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [siteFilter, setSiteFilter] = useState('ALL');
  const [stageFilter, setStageFilter] = useState('IT_ONWARD'); // 'ALL' | 'IT_ONWARD' | 'IT_ONLY'
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [dateBasis, setDateBasis] = useState('CREATED');

  const [selectedIds, setSelectedIds] = useState([]);
  const [stopOnError, setStopOnError] = useState(false);

  // Sequential queue runtime state
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [currentPushWorkerId, setCurrentPushWorkerId] = useState(null);
  const [singlePushWorkerId, setSinglePushWorkerId] = useState(null);
  const [batchProgress, setBatchProgress] = useState({
    batchId: '',
    total: 0,
    processed: 0,
    synced: 0,
    failed: 0,
    stoppedEarly: false
  });
  const [batchResults, setBatchResults] = useState([]);
  const [expandedJsonId, setExpandedJsonId] = useState(null);
  const stopRequestedRef = useRef(false);

  // Saved historical logs from backend/Fabric SQL
  const [savedLogs, setSavedLogs] = useState([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);
  const [logsError, setLogsError] = useState('');
  const [logSearch, setLogSearch] = useState('');
  const [logStatusFilter, setLogStatusFilter] = useState('ALL');
  const [logSiteFilter, setLogSiteFilter] = useState('ALL');
  const [logFromDate, setLogFromDate] = useState('');
  const [logToDate, setLogToDate] = useState('');
  const [expandedLogJsonId, setExpandedLogJsonId] = useState(null);

  const loadSavedLogs = useCallback(async () => {
    if (!fetchCwmsLogs) return;
    setIsLoadingLogs(true);
    setLogsError('');
    try {
      const rows = await fetchCwmsLogs({ limit: 500 });
      setSavedLogs(Array.isArray(rows) ? rows : []);
    } catch (err) {
      setLogsError(err?.message || 'Unable to load saved CWMS API logs.');
    } finally {
      setIsLoadingLogs(false);
    }
  }, [fetchCwmsLogs]);

  useEffect(() => {
    loadSavedLogs();
  }, [loadSavedLogs]);

  const dateScopedQueueWorkers = useMemo(() => {
    return filterWorkersByDateRange(workers, fromDate, toDate, {
      dateBasis,
      role: 'IT'
    });
  }, [workers, fromDate, toDate, dateBasis]);

  const queueScopedWorkers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dateScopedQueueWorkers.filter(w => {
      if (w.stage === STAGES.FLAGGED) return false;
      if (stageFilter === 'IT_ONLY' && w.stage !== STAGES.IT) return false;
      if (stageFilter === 'IT_ONWARD' && w.stage < STAGES.IT) return false;

      const syncState = getWorkerSyncState(w);
      if (statusFilter !== 'ALL' && syncState !== statusFilter) return false;

      const wSite = String(w.hr?.cwmsSite || '').trim();
      if (siteFilter !== 'ALL' && wSite !== siteFilter) return false;

      if (q) {
        const matchWorker = doesWorkerMatchSearch(w, q);
        const matchMsg = String(w.it?.cwmsLastMessage || '').toLowerCase().includes(q);
        if (!matchWorker && !matchMsg) return false;
      }
      return true;
    });
  }, [dateScopedQueueWorkers, searchQuery, statusFilter, siteFilter, stageFilter]);

  const stats = useMemo(() => {
    const eligible = dateScopedQueueWorkers.filter(w => w.stage >= STAGES.IT && w.stage !== STAGES.FLAGGED);
    let synced = 0;
    let failed = 0;
    let pending = 0;
    for (const w of eligible) {
      const s = getWorkerSyncState(w);
      if (s === 'SYNCED') synced++;
      else if (s === 'FAILED') failed++;
      else pending++;
    }
    return { total: eligible.length, synced, failed, pending };
  }, [dateScopedQueueWorkers]);

  const filteredLogs = useMemo(() => {
    const dateScoped = filterRecordsByDateRange(savedLogs, logFromDate, logToDate, r => r.timestamp);
    const q = logSearch.trim().toLowerCase();
    return dateScoped.filter(item => {
      if (logStatusFilter !== 'ALL' && String(item.status || '').toUpperCase() !== logStatusFilter) return false;
      if (logSiteFilter !== 'ALL' && String(item.siteCode || '').trim() !== logSiteFilter) return false;
      if (q) {
        const hay = `${item.workerId} ${item.assignedWorkerId} ${item.workerName} ${item.contractorName} ${item.siteCode} ${item.message} ${item.batchId} ${item.pushedBy}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [savedLogs, logSearch, logStatusFilter, logSiteFilter, logFromDate, logToDate]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const toggleSelectWorker = (workerId) => {
    if (isBatchRunning) return;
    setSelectedIds(prev => (
      prev.includes(workerId) ? prev.filter(id => id !== workerId) : [...prev, workerId]
    ));
  };

  const selectPendingAndFailedVisible = () => {
    if (isBatchRunning) return;
    const ids = queueScopedWorkers
      .filter(w => getWorkerSyncState(w) !== 'SYNCED')
      .map(w => w.id);
    setSelectedIds(ids);
  };

  const selectFailedVisible = () => {
    if (isBatchRunning) return;
    const ids = queueScopedWorkers
      .filter(w => getWorkerSyncState(w) === 'FAILED')
      .map(w => w.id);
    setSelectedIds(ids);
  };

  const allVisibleSelected = queueScopedWorkers.length > 0 && queueScopedWorkers.every(w => selectedSet.has(w.id));

  const toggleSelectAllVisible = () => {
    if (isBatchRunning) return;
    if (allVisibleSelected) {
      const visibleSet = new Set(queueScopedWorkers.map(w => w.id));
      setSelectedIds(prev => prev.filter(id => !visibleSet.has(id)));
    } else {
      const merged = new Set(selectedIds);
      for (const w of queueScopedWorkers) merged.add(w.id);
      setSelectedIds(Array.from(merged));
    }
  };

  const handleSinglePush = async (worker) => {
    if (!worker?.id || !isITRole || isBatchRunning || singlePushWorkerId) return;
    setSinglePushWorkerId(worker.id);
    try {
      const res = await pushWorkerToCwms(worker.id, { batchId: 'SINGLE', silentToast: false });
      if (res?.logEntry) {
        setSavedLogs(prev => [res.logEntry, ...prev.filter(x => x.id !== res.logEntry.id)]);
      } else {
        await loadSavedLogs();
      }
    } finally {
      setSinglePushWorkerId(null);
    }
  };

  const handleRunSequentialBatch = async () => {
    if (!isITRole || isBatchRunning || singlePushWorkerId || selectedIds.length === 0) return;

    // Preserve visible table order so user watches items execute cleanly top-to-bottom
    const selectedLookup = new Set(selectedIds);
    const orderedTargets = [
      ...queueScopedWorkers.filter(w => selectedLookup.has(w.id)),
      ...workers.filter(w => selectedLookup.has(w.id) && !queueScopedWorkers.some(q => q.id === w.id))
    ];
    if (orderedTargets.length === 0) return;

    const batchId = `CWMSBATCH-${new Date().toISOString().replace(/[:.TZ-]/g, '').slice(0, 14)}`;
    stopRequestedRef.current = false;
    setIsBatchRunning(true);
    setCurrentPushWorkerId(null);
    setBatchResults([]);
    setBatchProgress({
      batchId,
      total: orderedTargets.length,
      processed: 0,
      synced: 0,
      failed: 0,
      stoppedEarly: false
    });

    let syncedCount = 0;
    let failedCount = 0;
    let processedCount = 0;
    let stoppedEarly = false;

    try {
      for (let i = 0; i < orderedTargets.length; i++) {
        if (stopRequestedRef.current) {
          stoppedEarly = true;
          break;
        }
        const target = orderedTargets[i];
        setCurrentPushWorkerId(target.id);

        const res = await pushWorkerToCwms(target.id, {
          batchId,
          silentToast: true,
          skipBackgroundSync: true
        });

        processedCount += 1;
        const ok = Boolean(res?.ok);
        if (ok) syncedCount += 1;
        else failedCount += 1;

        const rowResult = {
          index: i + 1,
          workerId: target.id,
          assignedWorkerId: target.assignedWorkerId || target.id,
          fullName: target.hr?.fullName || 'Unnamed Candidate',
          siteCode: target.hr?.cwmsSite || '—',
          ok,
          apiStatus: res?.apiStatus || (ok ? 200 : 400),
          message: ok ? (res?.message || 'Employee Record Saved.') : (res?.error || 'CWMS API push failed.'),
          rawJson: res?.cwmsResult || null,
          timestamp: new Date().toLocaleTimeString('en-IN'),
          logId: res?.logEntry?.id || `${batchId}-${i + 1}`
        };

        setBatchResults(prev => [rowResult, ...prev]);
        if (res?.logEntry) {
          setSavedLogs(prev => [res.logEntry, ...prev.filter(x => x.id !== res.logEntry.id)]);
        }
        setBatchProgress({
          batchId,
          total: orderedTargets.length,
          processed: processedCount,
          synced: syncedCount,
          failed: failedCount,
          stoppedEarly: false
        });

        if (ok) {
          // Deselect synced items automatically so retrying failed rows takes one click
          setSelectedIds(prev => prev.filter(id => id !== target.id));
        } else if (stopOnError) {
          stoppedEarly = true;
          break;
        }
      }
    } finally {
      setCurrentPushWorkerId(null);
      setIsBatchRunning(false);
      setBatchProgress(prev => ({ ...prev, stoppedEarly }));
      await loadSavedLogs();
      if (refreshWorkers) {
        void refreshWorkers(true, true).catch(() => { });
      }
      if (showToast) {
        showToast(
          stoppedEarly
            ? `CWMS Batch paused/stopped (${syncedCount} synced, ${failedCount} failed out of ${orderedTargets.length}).`
            : `CWMS Sequential Push Complete: ${syncedCount} synced, ${failedCount} failed.`,
          failedCount > 0 ? 'warning' : 'success'
        );
      }
    }
  };

  const handleExportLogsCsv = () => {
    const headers = [
      'Timestamp',
      'Batch ID',
      'Worker Ref ID',
      'Employee ID',
      'Worker Name',
      'Contractor Code',
      'Contractor Name',
      'Site Code',
      'Dept',
      'Division',
      'Designation',
      'Category',
      'Result Status',
      'HTTP / API Status',
      'API Message',
      'Pushed By',
      'Raw JSON'
    ];
    const rows = filteredLogs.map(item => [
      item.timestamp || '',
      item.batchId || 'SINGLE',
      item.workerId || '',
      item.assignedWorkerId || '',
      item.workerName || '',
      item.contractorCode || '',
      item.contractorName || '',
      item.siteCode || '',
      item.deptCode || '',
      item.divisionCode || '',
      item.designationCode || '',
      item.categoryCode || '',
      item.status || '',
      item.apiStatus ?? '',
      item.message || '',
      item.pushedBy || '',
      item.rawResponse ? JSON.stringify(item.rawResponse) : (item.rawResponseJson || '')
    ]);
    const csv = [headers.map(csvCell).join(','), ...rows.map(r => r.map(csvCell).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `CWMS_API_Push_Logs_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const pct = batchProgress.total > 0
    ? Math.round((batchProgress.processed / batchProgress.total) * 100)
    : 0;

  return (
    <div>
      {/* Page Header */}
      <div style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: '1rem',
        marginBottom: '1.25rem'
      }}>
        <div>
          <h1 style={{ fontSize: '1.55rem', fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.02em', margin: 0 }}>
            CWMS Employee Master Batch Push &amp; API Logs
          </h1>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginTop: '0.25rem' }}>
            Select multiple employees to push sequentially one by one to CWMS (AtTrackPlusAPI). Every attempt and JSON response is persisted permanently.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            id="btn-tab-cwms-queue"
            type="button"
            className={`pill-tab-btn ${activeTab === 'QUEUE' ? 'active' : ''}`}
            onClick={() => setActiveTab('QUEUE')}
          >
            <ListChecks size={14} aria-hidden="true" />
            <span>Batch Push Queue ({queueScopedWorkers.length})</span>
          </button>
          <button
            id="btn-tab-cwms-logs"
            type="button"
            className={`pill-tab-btn ${activeTab === 'LOGS' ? 'active' : ''}`}
            onClick={() => setActiveTab('LOGS')}
          >
            <History size={14} aria-hidden="true" />
            <span>Saved API Result Logs ({savedLogs.length})</span>
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="dashboard-grid" style={{ marginBottom: '1.25rem' }}>
        <div className="stat-card">
          <div className="stat-label">IT &amp; Post-IT Workforce</div>
          <div className="stat-value">{stats.total}</div>
          <div className="stat-sub">Eligible candidates in Step 5–7</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">CWMS Pending Push</div>
          <div className="stat-value" style={{ color: 'var(--warning-solid)' }}>{stats.pending}</div>
          <div className="stat-sub">Awaiting first API push</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">CWMS Push Failed</div>
          <div className="stat-value" style={{ color: 'var(--danger-solid)' }}>{stats.failed}</div>
          <div className="stat-sub">Requires fix or retry</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">CWMS Synced</div>
          <div className="stat-value" style={{ color: 'var(--success-solid)' }}>{stats.synced}</div>
          <div className="stat-sub">{selectedIds.length} currently selected</div>
        </div>
      </div>

      {!isITRole && (
        <div
          role="status"
          style={{
            marginBottom: '1rem',
            padding: '0.75rem 1rem',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--warning-bg)',
            color: 'var(--warning-text)',
            border: '1px solid var(--warning-border)',
            fontSize: '0.82rem',
            fontWeight: 600
          }}
        >
          Read-Only View: Live CWMS API pushes require an IT Operations login. You can still inspect saved CWMS API push logs below.
        </div>
      )}

      {activeTab === 'QUEUE' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
          {/* Filters & Batch Controls Card */}
          <div className="table-card" style={{ padding: '1rem 1.25rem' }}>
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))',
              gap: '0.75rem',
              marginBottom: '0.9rem'
            }}>
              <div>
                <label htmlFor="cwms-queue-search" style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)', display: 'block', marginBottom: '0.25rem' }}>
                  SEARCH EMPLOYEE
                </label>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <Search size={14} color="var(--text-muted)" aria-hidden="true" style={{ position: 'absolute', left: '0.65rem', pointerEvents: 'none' }} />
                  <input
                    id="cwms-queue-search"
                    type="text"
                    className="form-input"
                    style={{ paddingLeft: '2rem', fontSize: '0.82rem' }}
                    placeholder="Name, Emp ID, Token, Contractor..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="cwms-queue-site-filter" style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)', display: 'block', marginBottom: '0.25rem' }}>
                  CWMS SITE
                </label>
                <SearchableSelect
                  id="cwms-queue-site-filter"
                  aria-label="Filter by CWMS site"
                  className="filter-select"
                  value={siteFilter}
                  onChange={(e) => setSiteFilter(e.target.value)}
                >
                  <option value="ALL">All CWMS Sites</option>
                  {CWMS_SITES.map(s => (
                    <option key={s.value} value={s.value}>{s.label}</option>
                  ))}
                </SearchableSelect>
              </div>

              <div>
                <label htmlFor="cwms-queue-status-filter" style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)', display: 'block', marginBottom: '0.25rem' }}>
                  SYNC STATUS
                </label>
                <select
                  id="cwms-queue-status-filter"
                  className="form-select"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="ALL">All Statuses</option>
                  <option value="PENDING">Pending Only</option>
                  <option value="FAILED">Failed Only</option>
                  <option value="SYNCED">Already Synced</option>
                </select>
              </div>

              <div>
                <label htmlFor="cwms-queue-stage-filter" style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)', display: 'block', marginBottom: '0.25rem' }}>
                  PIPELINE SCOPE
                </label>
                <select
                  id="cwms-queue-stage-filter"
                  className="form-select"
                  value={stageFilter}
                  onChange={(e) => setStageFilter(e.target.value)}
                >
                  <option value="IT_ONWARD">Step 5 (IT) &amp; Later Stages</option>
                  <option value="IT_ONLY">Currently in Step 5 (IT Queue Only)</option>
                  <option value="ALL">All Pipeline Stages (Incl. Earlier)</option>
                </select>
              </div>
            </div>

            <DateFilterBar
              idPrefix="cwms-queue-date"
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
              stageLabel="IT / CWMS Sync Date"
              style={{ padding: '0.65rem 0', backgroundColor: 'transparent', borderBottom: 'none', borderTop: '1px solid var(--border-light)' }}
            />

            {/* Batch Action Toolbar */}
            <div style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.75rem',
              paddingTop: '0.85rem',
              borderTop: '1px solid var(--border-light)'
            }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ fontSize: '0.76rem', padding: '0.4rem 0.75rem' }}
                  disabled={isBatchRunning}
                  onClick={selectPendingAndFailedVisible}
                >
                  <CheckSquare size={14} aria-hidden="true" />
                  <span>Select Pending &amp; Failed</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ fontSize: '0.76rem', padding: '0.4rem 0.75rem' }}
                  disabled={isBatchRunning}
                  onClick={selectFailedVisible}
                >
                  <span>Select Failed</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ fontSize: '0.76rem', padding: '0.4rem 0.75rem' }}
                  disabled={isBatchRunning}
                  onClick={toggleSelectAllVisible}
                >
                  <span>{allVisibleSelected ? 'Unselect Visible' : 'Select All Visible'}</span>
                </button>
                {selectedIds.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ fontSize: '0.76rem', padding: '0.4rem 0.75rem' }}
                    disabled={isBatchRunning}
                    onClick={() => setSelectedIds([])}
                  >
                    Clear ({selectedIds.length})
                  </button>
                )}
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.76rem', color: 'var(--text-secondary)', cursor: 'pointer', marginLeft: '0.25rem' }}>
                  <input
                    type="checkbox"
                    checked={stopOnError}
                    disabled={isBatchRunning}
                    onChange={(e) => setStopOnError(e.target.checked)}
                    style={{ accentColor: 'var(--brand-primary)' }}
                  />
                  <span>Pause batch on first error</span>
                </label>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
                {isBatchRunning ? (
                  <button
                    id="btn-cwms-stop-batch"
                    type="button"
                    className="btn btn-secondary"
                    style={{ color: 'var(--danger-text)', borderColor: 'var(--danger-border)', backgroundColor: 'var(--danger-bg)' }}
                    onClick={() => { stopRequestedRef.current = true; }}
                  >
                    <Square size={14} aria-hidden="true" />
                    <span>Stop After Current Employee</span>
                  </button>
                ) : isITRole ? (
                  <button
                    id="btn-cwms-start-batch"
                    type="button"
                    className="btn btn-primary"
                    disabled={selectedIds.length === 0 || Boolean(singlePushWorkerId)}
                    onClick={handleRunSequentialBatch}
                  >
                    <UploadCloud size={15} aria-hidden="true" />
                    <span>Push Selected One by One ({selectedIds.length})</span>
                  </button>
                ) : (
                  <span className="badge badge-info" style={{ fontSize: '0.75rem' }}>
                    IT Login Required for Live CWMS Push
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Sequential Queue Execution Monitor */}
          {(isBatchRunning || batchResults.length > 0) && (
            <div
              className="table-card"
              role="region"
              aria-label="Sequential CWMS batch execution progress"
              style={{
                padding: '1rem 1.25rem',
                border: `1.5px solid ${isBatchRunning ? 'var(--info-border)' : (batchProgress.failed > 0 ? 'var(--warning-border)' : 'var(--success-border)')}`
              }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '0.65rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  {isBatchRunning ? (
                    <RefreshCw size={16} color="var(--info-solid)" style={{ animation: 'spin 1s linear infinite' }} aria-hidden="true" />
                  ) : (
                    <CheckCircle2 size={16} color={batchProgress.failed > 0 ? 'var(--warning-solid)' : 'var(--success-solid)'} aria-hidden="true" />
                  )}
                  <strong style={{ fontSize: '0.92rem', color: 'var(--text-primary)' }}>
                    {isBatchRunning
                      ? `Sequential Queue Running (${batchProgress.processed} / ${batchProgress.total})`
                      : batchProgress.stoppedEarly
                        ? `Sequential Batch Stopped Early (${batchProgress.processed} / ${batchProgress.total})`
                        : `Sequential Batch Finished (${batchProgress.processed} / ${batchProgress.total})`}
                  </strong>
                  <span className="badge badge-info" style={{ fontFamily: 'var(--font-family-mono)', fontSize: '0.68rem' }}>
                    {batchProgress.batchId}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '0.6rem', fontSize: '0.78rem', fontWeight: 700 }}>
                  <span style={{ color: 'var(--success-solid)' }}>Synced: {batchProgress.synced}</span>
                  <span style={{ color: 'var(--danger-solid)' }}>Failed: {batchProgress.failed}</span>
                  <span style={{ color: 'var(--text-muted)' }}>{pct}%</span>
                </div>
              </div>

              {/* Progress Bar */}
              <div style={{
                width: '100%',
                height: '8px',
                borderRadius: '999px',
                backgroundColor: 'var(--bg-surface-subtle)',
                overflow: 'hidden',
                marginBottom: '0.75rem'
              }}>
                <div style={{
                  width: `${pct}%`,
                  height: '100%',
                  backgroundColor: batchProgress.failed > 0 && !isBatchRunning ? 'var(--warning-solid)' : 'var(--info-solid)',
                  transition: 'width 200ms ease'
                }} />
              </div>

              {currentPushWorkerId && (
                <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--info-text)', marginBottom: '0.6rem' }}>
                  Currently pushing to CWMS API: {(() => {
                    const active = workers.find(w => w.id === currentPushWorkerId);
                    return active ? `${active.hr?.fullName || active.id} (${active.assignedWorkerId || active.id})` : currentPushWorkerId;
                  })()}
                </div>
              )}

              {/* Live One-by-One Result Rows */}
              {batchResults.length > 0 && (
                <div style={{
                  maxHeight: '280px',
                  overflowY: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.45rem'
                }}>
                  {batchResults.map((item) => {
                    const isOpenJson = expandedJsonId === item.logId;
                    return (
                      <div
                        key={item.logId}
                        style={{
                          padding: '0.55rem 0.75rem',
                          borderRadius: 'var(--radius-sm)',
                          border: `1px solid ${item.ok ? 'var(--success-border)' : 'var(--danger-border)'}`,
                          backgroundColor: item.ok ? 'var(--success-bg)' : 'var(--danger-bg)',
                          color: item.ok ? 'var(--success-text)' : 'var(--danger-text)',
                          fontSize: '0.77rem'
                        }}
                      >
                        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.45rem' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                            <span style={{ fontFamily: 'var(--font-family-mono)', fontWeight: 800 }}>#{item.index}</span>
                            <strong>{item.fullName}</strong>
                            <span style={{ fontFamily: 'var(--font-family-mono)', fontSize: '0.72rem' }}>({item.assignedWorkerId})</span>
                            <span>• Site {item.siteCode}</span>
                            <span className={`badge ${item.ok ? 'badge-success' : 'badge-danger'}`} style={{ fontSize: '0.66rem' }}>
                              {item.ok ? 'SYNCED' : 'FAILED'} ({item.apiStatus})
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <span style={{ fontSize: '0.7rem', fontFamily: 'var(--font-family-mono)' }}>{item.timestamp}</span>
                            {item.rawJson && (
                              <button
                                type="button"
                                className="btn btn-secondary"
                                style={{ padding: '0.18rem 0.45rem', fontSize: '0.68rem', minHeight: '28px' }}
                                onClick={() => setExpandedJsonId(isOpenJson ? null : item.logId)}
                              >
                                {isOpenJson ? 'Hide JSON' : 'JSON'}
                              </button>
                            )}
                          </div>
                        </div>
                        <div style={{ marginTop: '0.2rem', fontWeight: 600 }}>{item.message}</div>
                        {isOpenJson && item.rawJson && (
                          <pre style={{
                            marginTop: '0.4rem',
                            marginBottom: 0,
                            padding: '0.45rem 0.6rem',
                            borderRadius: '6px',
                            backgroundColor: 'rgba(15, 23, 42, 0.08)',
                            fontSize: '0.7rem',
                            fontFamily: 'var(--font-family-mono)',
                            whiteSpace: 'pre-wrap',
                            wordBreak: 'break-word'
                          }}>
                            {JSON.stringify(item.rawJson, null, 2)}
                          </pre>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Employee Selection Table */}
          <div className="table-card">
            <div className="data-table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: '40px', textAlign: 'center' }}>
                      <input
                        type="checkbox"
                        aria-label="Select all visible employees for CWMS push"
                        checked={allVisibleSelected}
                        disabled={isBatchRunning || queueScopedWorkers.length === 0}
                        onChange={toggleSelectAllVisible}
                        style={{ width: '16px', height: '16px', cursor: 'pointer', accentColor: 'var(--brand-primary)' }}
                      />
                    </th>
                    <th>Employee ID</th>
                    <th>Worker &amp; Contractor</th>
                    <th>CWMS Mapping</th>
                    <th>Stage</th>
                    <th>CWMS Push Status &amp; Saved Response</th>
                    <th style={{ textAlign: 'right' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {queueScopedWorkers.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                        No employees match the current CWMS filters.
                      </td>
                    </tr>
                  ) : queueScopedWorkers.map(w => {
                    const syncState = getWorkerSyncState(w);
                    const missing = getMissingCwmsFields(w);
                    const isChecked = selectedSet.has(w.id);
                    const isCurrentlyPushing = currentPushWorkerId === w.id || singlePushWorkerId === w.id;

                    return (
                      <tr key={w.id} style={isChecked ? { backgroundColor: 'var(--info-bg)' } : undefined}>
                        <td style={{ textAlign: 'center' }}>
                          <input
                            type="checkbox"
                            aria-label={`Select ${w.hr?.fullName || w.assignedWorkerId || w.id}`}
                            checked={isChecked}
                            disabled={isBatchRunning}
                            onChange={() => toggleSelectWorker(w.id)}
                            style={{ width: '16px', height: '16px', cursor: 'pointer', accentColor: 'var(--brand-primary)' }}
                          />
                        </td>
                        <td>
                          <div style={{ fontFamily: 'var(--font-family-mono)', fontWeight: 800, fontSize: '0.8rem', color: 'var(--text-primary)' }}>
                            {w.assignedWorkerId || '—'}
                          </div>
                          <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', fontFamily: 'var(--font-family-mono)' }}>
                            {w.id}
                          </div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{w.hr?.fullName || 'Unnamed'}</div>
                          <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                            {w.hr?.contractorName || '—'} ({w.hr?.contractorCode || 'No Code'})
                          </div>
                        </td>
                        <td>
                          <div style={{ fontSize: '0.76rem', fontWeight: 700 }}>Site: {w.hr?.cwmsSite || 'Missing'}</div>
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontFamily: 'var(--font-family-mono)' }}>
                            Dept {w.hr?.deptCode || '—'} • Div {w.hr?.divisionCode || '—'} • Cat {w.hr?.categoryCode || '—'} • Desig {w.hr?.designationCode || '—'}
                          </div>
                          {missing.length > 0 && (
                            <div style={{ fontSize: '0.68rem', color: 'var(--danger-solid)', fontWeight: 600, marginTop: '2px' }}>
                              Missing: {missing.slice(0, 3).join(', ')}{missing.length > 3 ? ` +${missing.length - 3}` : ''}
                            </div>
                          )}
                        </td>
                        <td>
                          <span className={`badge badge-${STAGE_META[w.stage]?.color || 'info'}`} style={{ fontSize: '0.68rem' }}>
                            {STAGE_META[w.stage]?.label || `Stage ${w.stage}`}
                          </span>
                        </td>
                        <td style={{ maxWidth: '300px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap', marginBottom: '2px' }}>
                            {isCurrentlyPushing ? (
                              <span className="badge badge-info" style={{ fontSize: '0.68rem' }}>⟳ PUSHING NOW...</span>
                            ) : syncState === 'SYNCED' ? (
                              <span className="badge badge-success" style={{ fontSize: '0.68rem' }}>SYNCED</span>
                            ) : syncState === 'FAILED' ? (
                              <span className="badge badge-danger" style={{ fontSize: '0.68rem' }}>FAILED</span>
                            ) : (
                              <span className="badge badge-warning" style={{ fontSize: '0.68rem' }}>PENDING</span>
                            )}
                            {w.it?.cwmsSyncedAt && (
                              <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                                {new Date(w.it.cwmsSyncedAt).toLocaleString('en-IN')}
                              </span>
                            )}
                          </div>
                          {w.it?.cwmsLastMessage && (
                            <div style={{ fontSize: '0.72rem', color: syncState === 'FAILED' ? 'var(--danger-text)' : 'var(--text-secondary)', wordBreak: 'break-word' }}>
                              {w.it.cwmsLastMessage}
                            </div>
                          )}
                        </td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'inline-flex', gap: '0.35rem', alignItems: 'center' }}>
                            {isITRole && (
                              <button
                                type="button"
                                className={`btn ${syncState === 'SYNCED' ? 'btn-secondary' : 'btn-primary'}`}
                                style={{ padding: '0.32rem 0.65rem', fontSize: '0.74rem' }}
                                disabled={isBatchRunning || Boolean(singlePushWorkerId)}
                                onClick={() => handleSinglePush(w)}
                              >
                                {isCurrentlyPushing ? <RefreshCw size={12} style={{ animation: 'spin 1s linear infinite' }} /> : <UploadCloud size={12} />}
                                <span>{(syncState === 'SYNCED' || syncState === 'FAILED') ? 'Re-Push' : 'Push'}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ padding: '0.32rem 0.55rem', fontSize: '0.74rem' }}
                              title="View API push history for this worker"
                              aria-label={`View CWMS push history for ${w.hr?.fullName || w.assignedWorkerId || w.id}`}
                              onClick={() => {
                                setLogSearch(w.assignedWorkerId || w.id);
                                setLogStatusFilter('ALL');
                                setLogSiteFilter('ALL');
                                setActiveTab('LOGS');
                              }}
                            >
                              <History size={12} aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'LOGS' && (
        <div className="table-card" style={{ padding: '1rem 1.25rem' }}>
          <div style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.75rem',
            marginBottom: '1rem'
          }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.6rem', flex: 1 }}>
              <div style={{ position: 'relative', minWidth: '220px', flex: '1 1 240px', maxWidth: '340px' }}>
                <Search size={14} color="var(--text-muted)" aria-hidden="true" style={{ position: 'absolute', left: '0.65rem', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                <input
                  id="cwms-logs-search"
                  type="text"
                  aria-label="Search saved CWMS API logs"
                  className="form-input"
                  style={{ paddingLeft: '2rem', fontSize: '0.8rem' }}
                  placeholder="Search Emp ID, name, batch ID, message..."
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                />
              </div>

              <select
                aria-label="Filter logs by result status"
                className="form-select"
                style={{ width: 'auto', fontSize: '0.8rem' }}
                value={logStatusFilter}
                onChange={(e) => setLogStatusFilter(e.target.value)}
              >
                <option value="ALL">All Outcomes</option>
                <option value="SYNCED">SYNCED Only</option>
                <option value="FAILED">FAILED Only</option>
              </select>

              <select
                aria-label="Filter logs by CWMS site"
                className="form-select"
                style={{ width: 'auto', fontSize: '0.8rem' }}
                value={logSiteFilter}
                onChange={(e) => setLogSiteFilter(e.target.value)}
              >
                <option value="ALL">All Sites</option>
                {CWMS_SITES.map(s => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </select>
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ fontSize: '0.78rem' }}
                disabled={isLoadingLogs}
                onClick={loadSavedLogs}
              >
                <RefreshCw size={14} style={{ animation: isLoadingLogs ? 'spin 1s linear infinite' : 'none' }} />
                <span>Refresh Logs</span>
              </button>
              <button
                type="button"
                className="btn btn-primary"
                style={{ fontSize: '0.78rem' }}
                disabled={filteredLogs.length === 0}
                onClick={handleExportLogsCsv}
              >
                <Download size={14} />
                <span>Export CSV ({filteredLogs.length})</span>
              </button>
            </div>
          </div>

          <DateFilterBar
            idPrefix="cwms-logs-date"
            fromDate={logFromDate}
            toDate={logToDate}
            onFromDateChange={setLogFromDate}
            onToDateChange={setLogToDate}
            onReset={() => {
              setLogFromDate('');
              setLogToDate('');
            }}
            showDateBasis={false}
            label="Log Date Filter:"
            style={{ padding: '0.6rem 0', marginBottom: '0.85rem', borderTop: '1px solid var(--border-light)', borderBottom: '1px solid var(--border-light)' }}
          />

          {logsError && (
            <div
              role="alert"
              style={{
                padding: '0.65rem 0.85rem',
                marginBottom: '0.85rem',
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--danger-bg)',
                color: 'var(--danger-text)',
                border: '1px solid var(--danger-border)',
                fontSize: '0.8rem',
                fontWeight: 600
              }}
            >
              {logsError}
            </div>
          )}

          <div className="data-table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Timestamp &amp; Batch</th>
                  <th>Employee</th>
                  <th>Site &amp; Mapping</th>
                  <th>Outcome</th>
                  <th>API Message &amp; Payload</th>
                  <th>Pushed By</th>
                </tr>
              </thead>
              <tbody>
                {isLoadingLogs && savedLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                      Loading persisted CWMS API call logs...
                    </td>
                  </tr>
                ) : filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                      No CWMS API push attempts logged matching current filters.
                    </td>
                  </tr>
                ) : filteredLogs.map(log => {
                  const isOk = String(log.status || '').toUpperCase() === 'SYNCED';
                  const isJsonOpen = expandedLogJsonId === log.id;
                  const parsedJson = log.rawResponse || (() => {
                    if (!log.rawResponseJson) return null;
                    try { return JSON.parse(log.rawResponseJson); } catch { return null; }
                  })();

                  return (
                    <React.Fragment key={log.id}>
                      <tr>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.76rem', fontWeight: 700 }}>
                            <Clock size={12} color="var(--text-muted)" aria-hidden="true" />
                            <span>{log.timestamp ? new Date(log.timestamp).toLocaleString('en-IN') : '—'}</span>
                          </div>
                          <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', fontFamily: 'var(--font-family-mono)' }}>
                            {log.batchId || 'SINGLE'}
                          </div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 700, fontSize: '0.82rem' }}>{log.workerName || '—'}</div>
                          <div style={{ fontSize: '0.72rem', fontFamily: 'var(--font-family-mono)', color: 'var(--text-muted)' }}>
                            {log.assignedWorkerId || log.workerId}
                          </div>
                          {log.contractorName && (
                            <div style={{ fontSize: '0.69rem', color: 'var(--text-muted)' }}>{log.contractorName}</div>
                          )}
                        </td>
                        <td>
                          <div style={{ fontSize: '0.78rem', fontWeight: 700 }}>Site {log.siteCode || '—'}</div>
                          <div style={{ fontSize: '0.69rem', color: 'var(--text-muted)', fontFamily: 'var(--font-family-mono)' }}>
                            D:{log.deptCode || '—'} / Div:{log.divisionCode || '—'} / Des:{log.designationCode || '—'}
                          </div>
                        </td>
                        <td>
                          <span className={`badge ${isOk ? 'badge-success' : 'badge-danger'}`} style={{ fontSize: '0.69rem' }}>
                            {log.status} {log.apiStatus ? `(${log.apiStatus})` : ''}
                          </span>
                        </td>
                        <td style={{ maxWidth: '340px' }}>
                          <div style={{ fontSize: '0.78rem', fontWeight: 600, color: isOk ? 'var(--text-primary)' : 'var(--danger-text)', wordBreak: 'break-word' }}>
                            {log.message || '—'}
                          </div>
                          {parsedJson && (
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ marginTop: '0.35rem', padding: '0.2rem 0.5rem', fontSize: '0.68rem', minHeight: '28px' }}
                              onClick={() => setExpandedLogJsonId(isJsonOpen ? null : log.id)}
                            >
                              {isJsonOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                              <span>{isJsonOpen ? 'Hide API JSON' : 'View API JSON'}</span>
                            </button>
                          )}
                        </td>
                        <td>
                          <div style={{ fontSize: '0.76rem', fontWeight: 600 }}>{log.pushedBy || 'IT'}</div>
                          {log.pushedByEmail && (
                            <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>{log.pushedByEmail}</div>
                          )}
                        </td>
                      </tr>
                      {isJsonOpen && parsedJson && (
                        <tr>
                          <td colSpan={6} style={{ backgroundColor: 'var(--bg-surface-subtle)', padding: '0.65rem 1rem' }}>
                            <pre style={{
                              margin: 0,
                              padding: '0.6rem 0.75rem',
                              borderRadius: '6px',
                              backgroundColor: 'rgba(15, 23, 42, 0.08)',
                              border: '1px solid var(--border-medium)',
                              fontSize: '0.72rem',
                              fontFamily: 'var(--font-family-mono)',
                              whiteSpace: 'pre-wrap',
                              wordBreak: 'break-word'
                            }}>
                              {JSON.stringify(parsedJson, null, 2)}
                            </pre>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
