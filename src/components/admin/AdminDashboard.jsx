import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  Users,
  Activity,
  Home,
  AlertTriangle,
  CheckCircle2,
  Clock,
  TrendingUp,
  ArrowUpRight,
  HardHat,
  Stethoscope,
  Fingerprint,
  Building2,
  UserCog,
  CreditCard,
  Briefcase,
  Calendar,
  Camera,
  MapPin,
  RotateCcw,
  Crown,
  Mail,
  RefreshCw,
  ExternalLink
} from 'lucide-react';
import { useWorkers } from '../../context/WorkerContext';
import { getDepartmentStats, filterWorkersByDateRange } from '../../services/reportService';
import {
  apiGetDriveSyncStatus,
  apiGetDriveOAuthUrl,
  apiExchangeDriveOAuth,
  apiTriggerDriveBackfill
} from '../../services/apiService';
import { STAGES, TRADES } from '../../types/constants';
import { SearchableSelect } from '../common/SearchableSelect';

export const AdminDashboard = ({
  isLeadershipView = false,
  onNavigateToDept,
  onNavigateToReports,
  onNavigateToAudit,
  onNavigateToUsers,
  onNavigateToIdCard,
  onNavigateToContractors,
  onNavigateToEmailReports
}) => {
  const { workers = [], contractors = [], locations = [], isSyncing, fabricStatus } = useWorkers();
  const isFabricOnline = Boolean(fabricStatus?.isConnected || fabricStatus?.fabric?.isConnected);

  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [selectedContractor, setSelectedContractor] = useState('ALL');
  const [selectedTrade, setSelectedTrade] = useState('ALL');
  const [selectedLocation, setSelectedLocation] = useState('ALL');
  const [dashboardTab, setDashboardTab] = useState('OVERVIEW'); // 'OVERVIEW' | 'ANALYTICS' | 'HUBS' | 'ALL'
  const [driveStatus, setDriveStatus] = useState(null);
  const [driveBusy, setDriveBusy] = useState(false);
  const [driveMsg, setDriveMsg] = useState('');
  const [driveTokenInput, setDriveTokenInput] = useState('');

  const refreshDriveStatus = useCallback(async () => {
    if (isLeadershipView) return;
    try {
      const res = await apiGetDriveSyncStatus();
      setDriveStatus(res);
    } catch {
      // ignore if user role or network unavailable
    }
  }, [isLeadershipView]);

  useEffect(() => {
    refreshDriveStatus();
  }, [refreshDriveStatus]);

  useEffect(() => {
    if (isLeadershipView || !driveStatus?.isBackfillRunning) return undefined;
    const timer = setInterval(() => {
      void refreshDriveStatus();
    }, 5000);
    return () => clearInterval(timer);
  }, [isLeadershipView, driveStatus?.isBackfillRunning, refreshDriveStatus]);

  const handleConnectGoogleDrive = async () => {
    setDriveBusy(true);
    setDriveMsg('');
    try {
      const { authUrl, redirectUri } = await apiGetDriveOAuthUrl();
      setDriveMsg(`Authorized Redirect URI: ${redirectUri}`);
      window.open(authUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setDriveMsg(err.message || 'Unable to generate Google authorization link.');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleSaveManualDriveToken = async (e) => {
    e.preventDefault();
    const clean = driveTokenInput.trim();
    if (!clean) return;
    setDriveBusy(true);
    setDriveMsg('');
    try {
      const res = await apiExchangeDriveOAuth({ refreshToken: clean });
      setDriveStatus(res);
      setDriveTokenInput('');
      setDriveMsg('Google Drive connected! Background photo backfill started.');
    } catch (err) {
      setDriveMsg(err.message || 'Failed to save Google Drive refresh token.');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleRunDriveBackfill = async () => {
    setDriveBusy(true);
    setDriveMsg('');
    try {
      const res = await apiTriggerDriveBackfill(false);
      setDriveStatus(res);
      setDriveMsg('Background backfill scan started for all pending worker photos.');
    } catch (err) {
      setDriveMsg(err.message || 'Could not start Google Drive photo backfill.');
    } finally {
      setDriveBusy(false);
    }
  };

  const toLocalDateStr = (d) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const getPresetRange = (daysBack) => {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - daysBack);
    return { startStr: toLocalDateStr(start), endStr: toLocalDateStr(end) };
  };

  const isDatePresetActive = (daysBack) => {
    const { startStr, endStr } = getPresetRange(daysBack);
    return fromDate === startStr && toDate === endStr;
  };

  const applyDatePreset = (daysBack) => {
    const { startStr, endStr } = getPresetRange(daysBack);
    if (fromDate === startStr && toDate === endStr) {
      setFromDate('');
      setToDate('');
      return;
    }
    setFromDate(startStr);
    setToDate(endStr);
  };

  const toggleSingleDateFilter = (dateStr) => {
    if (!dateStr || dateStr === 'Unknown') return;
    if (fromDate === dateStr && toDate === dateStr) {
      setFromDate('');
      setToDate('');
    } else {
      setFromDate(dateStr);
      setToDate(dateStr);
    }
  };

  const contractorOptions = useMemo(() => {
    const set = new Set();
    contractors.forEach(c => { if (c?.companyName) set.add(c.companyName); });
    workers.forEach(w => { if (w.hr?.contractorName) set.add(w.hr.contractorName); });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [contractors, workers]);

  const tradeOptions = useMemo(() => {
    const set = new Set(TRADES);
    workers.forEach(w => { if (w.hr?.trade) set.add(w.hr.trade); });
    return Array.from(set);
  }, [workers]);

  const locationOptions = useMemo(() => {
    const map = new Map();
    (locations || []).forEach(l => {
      if (l?.locationCode) map.set(String(l.locationCode), `${l.locationCode} — ${l.locationName || l.locationCode}`);
    });
    workers.forEach(w => {
      const code = w.hr?.locationCode;
      if (code && !map.has(String(code))) {
        map.set(String(code), `${code} — ${w.hr?.locationName || w.hr?.workingLocation || `Site ${code}`}`);
      }
    });
    return Array.from(map.entries()).map(([code, label]) => ({ code, label }));
  }, [locations, workers]);

  const hasActiveFilters = Boolean(
    fromDate || toDate || selectedContractor !== 'ALL' || selectedTrade !== 'ALL' || selectedLocation !== 'ALL'
  );

  const resetAllFilters = () => {
    setFromDate('');
    setToDate('');
    setSelectedContractor('ALL');
    setSelectedTrade('ALL');
    setSelectedLocation('ALL');
  };

  const filteredWorkers = useMemo(() => {
    const dateScoped = filterWorkersByDateRange(workers, fromDate, toDate);
    return dateScoped.filter(w => {
      if (selectedContractor !== 'ALL' && w.hr?.contractorName !== selectedContractor) return false;
      if (selectedTrade !== 'ALL' && w.hr?.trade !== selectedTrade) return false;
      if (selectedLocation !== 'ALL' && String(w.hr?.locationCode || '') !== String(selectedLocation)) return false;
      return true;
    });
  }, [workers, fromDate, toDate, selectedContractor, selectedTrade, selectedLocation]);

  const stats = useMemo(() => getDepartmentStats(filteredWorkers), [filteredWorkers]);

  const completedRate = stats.total > 0
    ? ((stats.pipeline.completedCount / stats.total) * 100).toFixed(1)
    : '0.0';

  const inProgressTotal = stats.pipeline.inProgressTotal;
  const maxTrendTotal = Math.max(1, ...stats.dailyTrend.map(d => d.total));

  const funnelStages = [
    { label: '1. HR Intake', count: stats.pipeline.hrCount, color: '#0284C7' },
    { label: '2. Medical', count: stats.pipeline.medicalCount, color: '#EA580C' },
    { label: '3. EHS Safety', count: stats.pipeline.safetyCount, color: '#8B5CF6' },
    { label: '4. CWMS Data', count: stats.pipeline.cwmsCount || 0, color: '#0EA5E9' },
    { label: '5. IT Biometric', count: stats.pipeline.itCount, color: '#2563EB' },
    { label: '6. Camp Alloc', count: stats.pipeline.campCount, color: '#D97706' },
    { label: 'Completed', count: stats.pipeline.completedCount, color: '#10B981' },
    { label: 'Unfit Halted', count: stats.pipeline.flaggedCount, color: '#EF4444' }
  ];

  return (
    <div>
      {/* Executive Header Banner */}
      <div style={{
        background: isLeadershipView
          ? 'linear-gradient(135deg, #0F172A 0%, #1E293B 60%, #78350F 100%)'
          : 'var(--brand-navy)',
        color: '#FFFFFF',
        borderRadius: 'var(--radius-lg)',
        padding: '1.65rem 2rem',
        marginBottom: '1.5rem',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '1rem',
        boxShadow: 'var(--shadow-md)'
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', marginBottom: '0.45rem', flexWrap: 'wrap' }}>
            <span
              className="badge"
              style={{
                backgroundColor: isLeadershipView ? 'rgba(245, 158, 11, 0.22)' : 'rgba(255,255,255,0.15)',
                color: isLeadershipView ? '#FDE68A' : '#FFFFFF',
                border: isLeadershipView ? '1px solid rgba(245, 158, 11, 0.45)' : 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem'
              }}
            >
              {isLeadershipView ? <Crown size={12} /> : <ShieldCheck size={12} />}
              {isLeadershipView ? 'LEADERSHIP KPI PORTAL (READ-ONLY)' : 'CHIEF ADMINISTRATOR CONTROL CENTER'}
            </span>
            <span style={{ fontSize: '0.75rem', color: '#CBD5E1' }}>
              {isSyncing && workers.length === 0
                ? 'Syncing live database records...'
                : isLeadershipView
                  ? 'Leadership Real-Time Workforce Telemetry'
                  : (isFabricOnline ? 'Database Connection: Fabric SQL Live' : 'Database Connection: Hybrid Local Fallback')}
            </span>
          </div>
          <h2 style={{ fontSize: '1.6rem', fontWeight: 800, letterSpacing: '-0.02em' }}>
            {isLeadershipView
              ? 'Leadership Workforce Induction & Site Readiness Overview'
              : 'Worker Induction & Camp Operations Oversight'}
          </h2>
          <p style={{ color: '#CBD5E1', fontSize: '0.875rem', maxWidth: '680px', marginTop: '0.25rem' }}>
            {isLeadershipView
              ? 'Live executive KPIs across HR intake, medical clearance, EHS safety compliance, IT biometrics, contractor throughput, and camp utilization.'
              : 'Unified real-time visibility across HR, Medical, EHS Safety, CWMS Data, IT Biometrics, and Gondwana Camp Accommodation.'}
          </p>
        </div>

        {!isLeadershipView && (
          <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap', alignItems: 'center' }}>
            {onNavigateToReports && (
              <button type="button" className="btn btn-primary" onClick={onNavigateToReports}>
                Executive Reports &amp; Excel
              </button>
            )}
            {onNavigateToIdCard && (
              <button
                id="btn-admin-goto-idcards"
                type="button"
                className="btn btn-secondary"
                style={{ backgroundColor: 'rgba(255,255,255,0.14)', color: '#FFF', borderColor: 'rgba(255,255,255,0.32)', display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 600 }}
                onClick={onNavigateToIdCard}
                title="Generate Official Temporary Gate Pass ID Cards (Front & Back)"
              >
                <CreditCard size={16} />
                <span>Generate ID Cards</span>
              </button>
            )}
            {onNavigateToUsers && (
              <button
                id="btn-admin-goto-users"
                type="button"
                className="btn btn-secondary"
                style={{ backgroundColor: 'rgba(255,255,255,0.1)', color: '#FFF', borderColor: 'rgba(255,255,255,0.22)', display: 'flex', alignItems: 'center', gap: '0.45rem' }}
                onClick={onNavigateToUsers}
              >
                <UserCog size={16} />
                <span>Staff &amp; SSO</span>
              </button>
            )}
            {onNavigateToEmailReports && (
              <button
                id="btn-admin-goto-email-reports"
                type="button"
                className="btn btn-secondary"
                style={{ backgroundColor: 'rgba(255,255,255,0.1)', color: '#FFF', borderColor: 'rgba(255,255,255,0.22)', display: 'flex', alignItems: 'center', gap: '0.45rem' }}
                onClick={onNavigateToEmailReports}
              >
                <Mail size={16} />
                <span>Daily Emails</span>
              </button>
            )}
            {onNavigateToAudit && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ backgroundColor: 'rgba(255,255,255,0.08)', color: '#FFF', borderColor: 'rgba(255,255,255,0.18)' }}
                onClick={onNavigateToAudit}
              >
                Audit Trail
              </button>
            )}
          </div>
        )}
      </div>

      {/* Dynamic Multi-Dimensional KPI Filter Bar */}
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '0.85rem',
        padding: '1rem 1.25rem',
        marginBottom: '1.35rem',
        backgroundColor: 'var(--bg-surface)',
        border: '1px solid var(--border-light)',
        borderRadius: 'var(--radius-lg)',
        boxShadow: 'var(--shadow-xs)'
      }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
            <Calendar size={18} color="var(--brand-primary)" />
            <div>
              <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                Dynamic KPI Scope &amp; Date Filter
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                {hasActiveFilters
                  ? `Showing KPIs for ${filteredWorkers.length} of ${workers.length} total workers`
                  : `Live across all ${workers.length} workers, ${contractorOptions.length} contractors & ${locationOptions.length} sites`}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
            <button
              type="button"
              className={`btn ${isDatePresetActive(0) ? 'btn-primary' : 'btn-secondary'}`}
              style={{ padding: '0.35rem 0.65rem', fontSize: '0.75rem' }}
              onClick={() => applyDatePreset(0)}
              title="Click again to clear Today filter"
            >
              Today
            </button>
            <button
              type="button"
              className={`btn ${isDatePresetActive(6) ? 'btn-primary' : 'btn-secondary'}`}
              style={{ padding: '0.35rem 0.65rem', fontSize: '0.75rem' }}
              onClick={() => applyDatePreset(6)}
              title="Click again to clear Last 7 Days filter"
            >
              Last 7 Days
            </button>
            <button
              type="button"
              className={`btn ${isDatePresetActive(29) ? 'btn-primary' : 'btn-secondary'}`}
              style={{ padding: '0.35rem 0.65rem', fontSize: '0.75rem' }}
              onClick={() => applyDatePreset(29)}
              title="Click again to clear Last 30 Days filter"
            >
              Last 30 Days
            </button>
            <input
              id="admin-filter-from-date"
              type="date"
              className="form-control"
              style={{ width: 'auto', padding: '0.32rem 0.55rem', fontSize: '0.78rem' }}
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              aria-label="Filter registrations from date"
            />
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>to</span>
            <input
              id="admin-filter-to-date"
              type="date"
              className="form-control"
              style={{ width: 'auto', padding: '0.32rem 0.55rem', fontSize: '0.78rem' }}
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              aria-label="Filter registrations to date"
            />
            {hasActiveFilters && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '0.35rem 0.65rem', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                onClick={resetAllFilters}
              >
                <RotateCcw size={13} />
                <span>Reset All</span>
              </button>
            )}
          </div>
        </div>

        {/* Dynamic Site / Contractor / Trade Filters */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.75rem', paddingTop: '0.7rem', borderTop: '1px solid var(--border-light)' }}>
          <div>
            <label htmlFor="admin-filter-location" style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--text-muted)', display: 'block', marginBottom: '0.2rem' }}>
              PLANT LOCATION / SITE
            </label>
            <SearchableSelect
              id="admin-filter-location"
              aria-label="Filter by plant location or site"
              className="filter-select"
              value={selectedLocation}
              onChange={(e) => setSelectedLocation(e.target.value)}
            >
              <option value="ALL">All Plant Sites ({locationOptions.length})</option>
              {locationOptions.map(l => (
                <option key={l.code} value={l.code}>{l.label}</option>
              ))}
            </SearchableSelect>
          </div>

          <div>
            <label htmlFor="admin-filter-contractor" style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--text-muted)', display: 'block', marginBottom: '0.2rem' }}>
              CONTRACTOR / AGENCY
            </label>
            <SearchableSelect
              id="admin-filter-contractor"
              aria-label="Filter by contractor or agency"
              className="filter-select"
              value={selectedContractor}
              onChange={(e) => setSelectedContractor(e.target.value)}
            >
              <option value="ALL">All Contractors ({contractorOptions.length})</option>
              {contractorOptions.map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </SearchableSelect>
          </div>

          <div>
            <label htmlFor="admin-filter-trade" style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--text-muted)', display: 'block', marginBottom: '0.2rem' }}>
              SKILL / TRADE CATEGORY
            </label>
            <SearchableSelect
              id="admin-filter-trade"
              aria-label="Filter by skill or trade category"
              className="filter-select"
              value={selectedTrade}
              onChange={(e) => setSelectedTrade(e.target.value)}
            >
              <option value="ALL">All Trades ({tradeOptions.length})</option>
              {tradeOptions.map(t => (
                <option key={t} value={t}>{t}</option>
              ))}
            </SearchableSelect>
          </div>
        </div>
      </div>

      {/* Clean Segmented Section Tabs (Progressive Disclosure) */}
      <div style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '0.75rem',
        marginBottom: '1.25rem'
      }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }} role="tablist" aria-label="Dashboard sections">
          {[
            { id: 'OVERVIEW', label: 'Overview & Pipeline' },
            { id: 'ANALYTICS', label: 'Stage Timing & Contractors' },
            { id: 'HUBS', label: isLeadershipView ? 'Department Snapshots' : 'Department Hubs' },
            { id: 'ALL', label: 'Show All Sections' }
          ].map(tab => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={dashboardTab === tab.id}
              className={`pill-tab-btn ${dashboardTab === tab.id ? 'active' : ''}`}
              onClick={() => setDashboardTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {hasActiveFilters && (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.35rem', fontSize: '0.72rem' }}>
            {(fromDate || toDate) && (
              <span className="badge badge-info">
                Date: {fromDate || '...'} to {toDate || '...'}
              </span>
            )}
            {selectedLocation !== 'ALL' && (
              <span className="badge badge-info">Site: {selectedLocation}</span>
            )}
            {selectedContractor !== 'ALL' && (
              <span className="badge badge-purple">Agency: {selectedContractor}</span>
            )}
            {selectedTrade !== 'ALL' && (
              <span className="badge badge-warning">Trade: {selectedTrade}</span>
            )}
          </div>
        )}
      </div>

      {(dashboardTab === 'OVERVIEW' || dashboardTab === 'ALL') && (
        <>
          {/* Primary KPI Cards Grid */}
          <div className="dashboard-grid" style={{ marginBottom: '1.5rem' }}>
        {/* KPI 1: Total Registered & Avg Onboarding Cycle */}
        <div className="stat-card">
          <div className="stat-info">
            <h3>Total Registered</h3>
            <div className="stat-value">{stats.total}</div>
            <div className="stat-sub">
              <span style={{ color: 'var(--info-solid)', fontWeight: 700 }}>
                +{stats.todayRegistrations} today
              </span>
              <span>
                • Avg {stats.timing.full.label} full cycle
              </span>
            </div>
          </div>
          <div className="stat-icon" style={{ backgroundColor: 'var(--info-bg)', color: 'var(--info-solid)' }}>
            <Users size={22} />
          </div>
        </div>

        {/* KPI 2: Active In Pipeline & Bottleneck */}
        <div className="stat-card">
          <div className="stat-info">
            <h3>Active In Pipeline</h3>
            <div className="stat-value">{inProgressTotal}</div>
            <div className="stat-sub">
              <span style={{ color: 'var(--warning-solid)', fontWeight: 700 }}>
                {inProgressTotal > 0 ? `Bottleneck: ${stats.bottleneck.label.split(': ')[1] || stats.bottleneck.label}` : 'Zero Backlog'}
              </span>
              <span>
                {inProgressTotal > 0 ? `(${stats.bottleneck.count} • ${stats.bottleneck.pctOfActive}%)` : 'All cleared'}
              </span>
            </div>
          </div>
          <div className="stat-icon" style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning-solid)' }}>
            <Clock size={22} />
          </div>
        </div>

        {/* KPI 3: Gate Passes Active & Velocity */}
        <div className="stat-card">
          <div className="stat-info">
            <h3>Gate Passes Active</h3>
            <div className="stat-value">{stats.pipeline.completedCount}</div>
            <div className="stat-sub">
              <span style={{ color: 'var(--success-solid)', fontWeight: 700 }}>{completedRate}% completion</span>
              <span>• +{stats.todayCompleted} today</span>
            </div>
          </div>
          <div className="stat-icon" style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success-solid)' }}>
            <CheckCircle2 size={22} />
          </div>
        </div>

        {/* KPI 4: Medical Clearance & Follow-Up Risk */}
        <div className="stat-card">
          <div className="stat-info">
            <h3>Medical Fitness Rate</h3>
            <div className="stat-value">{stats.medical.fitRate}%</div>
            <div className="stat-sub">
              <span style={{ color: 'var(--success-solid)', fontWeight: 700 }}>{stats.medical.medicalFit} FIT</span>
              <span>
                • {stats.medical.medicalUnfit} Unfit • {stats.medical.followUpsDue > 0 ? `${stats.medical.followUpsDue} Follow-up Due` : `${stats.medical.followUpsScheduled} Follow-ups`}
              </span>
            </div>
          </div>
          <div className="stat-icon" style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success-solid)' }}>
            <Activity size={22} />
          </div>
        </div>

        {/* KPI 5: EHS Safety & PPE Compliance */}
        <div className="stat-card">
          <div className="stat-info">
            <h3>EHS Safety Compliance</h3>
            <div className="stat-value">{stats.safety.safetyRatePct}%</div>
            <div className="stat-sub">
              <span style={{ color: 'var(--purple-solid)', fontWeight: 700 }}>{stats.safety.safetyBriefed} Briefed</span>
              <span>• Avg {stats.safety.avgPpePerWorker} PPE items/worker</span>
            </div>
          </div>
          <div className="stat-icon" style={{ backgroundColor: 'var(--purple-bg)', color: 'var(--purple-solid)' }}>
            <HardHat size={22} />
          </div>
        </div>

        {/* KPI 6: IT Biometrics & CWMS Sync Rate */}
        <div className="stat-card">
          <div className="stat-info">
            <h3>IT Biometrics &amp; CWMS</h3>
            <div className="stat-value">{stats.it.biometricRatePct}%</div>
            <div className="stat-sub">
              <span style={{ color: 'var(--info-solid)', fontWeight: 700 }}>{stats.it.biometricsDone} Face Enrolled</span>
              <span>• {stats.it.cwmsSynced} CWMS ({stats.it.cwmsRatePct}%)</span>
            </div>
          </div>
          <div className="stat-icon" style={{ backgroundColor: 'var(--info-bg)', color: 'var(--info-solid)' }}>
            <Fingerprint size={22} />
          </div>
        </div>

        {/* KPI 7: Camp Bed Utilization */}
        <div className="stat-card">
          <div className="stat-info">
            <h3>Camp Bed Utilization</h3>
            <div className="stat-value">{stats.campSummary.utilizationPct}%</div>
            <div className="stat-sub">
              <span style={{ color: 'var(--warning-solid)', fontWeight: 700 }}>
                {stats.campSummary.totalOccupied} / {stats.campSummary.totalCapacity} Beds
              </span>
              <span>occupied across camps</span>
            </div>
          </div>
          <div className="stat-icon" style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning-solid)' }}>
            <Home size={22} />
          </div>
        </div>

        {/* KPI 8: ID & Photo Readiness */}
        <div className="stat-card">
          <div className="stat-info">
            <h3>Photo &amp; ID Readiness</h3>
            <div className="stat-value">{stats.hr.photoCompliancePct}%</div>
            <div className="stat-sub">
              <span style={{ color: 'var(--success-solid)', fontWeight: 700 }}>
                {stats.hr.photoComplianceCount} With Photo
              </span>
              <span>• {stats.hr.idCompliancePct}% Emp ID assigned</span>
            </div>
          </div>
          <div className="stat-icon" style={{ backgroundColor: 'rgba(16, 185, 129, 0.12)', color: '#059669' }}>
            <Camera size={22} />
          </div>
        </div>
      </div>

      {/* Interactive Pipeline Funnel + 14-Day Trend Bar Chart */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))',
        gap: '1.25rem',
        marginBottom: '1.5rem'
      }}>
        {/* Live Stage Distribution Funnel */}
        <div style={{
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-light)',
          borderRadius: 'var(--radius-lg)',
          padding: '1.25rem',
          boxShadow: 'var(--shadow-xs)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.9rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <TrendingUp size={18} color="var(--brand-primary)" />
              <h3 style={{ fontSize: '0.98rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                Live Workforce Funnel Breakdown
              </h3>
            </div>
            {stats.pipeline.flaggedCount > 0 && (
              <span className="badge badge-danger" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                <AlertTriangle size={11} /> {stats.pipeline.flaggedCount} Flagged Unfit
              </span>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            {funnelStages.map(item => {
              const pct = stats.total > 0 ? Math.round((item.count / stats.total) * 100) : 0;
              return (
                <div key={item.label}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', marginBottom: '0.2rem' }}>
                    <span style={{ fontWeight: 700, color: 'var(--text-secondary)' }}>{item.label}</span>
                    <span style={{ fontWeight: 800, color: 'var(--text-primary)' }}>
                      {item.count} <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>({pct}%)</span>
                    </span>
                  </div>
                  <div style={{ width: '100%', height: '8px', backgroundColor: 'var(--bg-surface-subtle)', borderRadius: '999px', overflow: 'hidden' }}>
                    <div style={{ width: `${pct}%`, height: '100%', backgroundColor: item.color, borderRadius: '999px', transition: 'width 0.3s ease' }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 14-Day Intake vs Gate Pass Completion Trend */}
        <div style={{
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-light)',
          borderRadius: 'var(--radius-lg)',
          padding: '1.25rem',
          boxShadow: 'var(--shadow-xs)',
          display: 'flex',
          flexDirection: 'column'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.9rem', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Activity size={18} color="var(--info-solid)" />
              <h3 style={{ fontSize: '0.98rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                Daily Intake vs Completion Trend (Last {stats.dailyTrend.length || 0} Days)
              </h3>
            </div>
            <div style={{ display: 'flex', gap: '0.75rem', fontSize: '0.7rem', fontWeight: 700 }}>
              <span style={{ color: '#3B82F6' }}>■ Registered</span>
              <span style={{ color: '#10B981' }}>■ Completed</span>
            </div>
          </div>

          {stats.dailyTrend.length === 0 ? (
            <div style={{ padding: '2.5rem 1rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.82rem' }}>
              No daily registration records in the current filter scope.
            </div>
          ) : (
            <div style={{
              display: 'flex',
              alignItems: 'flex-end',
              gap: '0.5rem',
              height: '185px',
              paddingTop: '1rem',
              borderBottom: '1px solid var(--border-light)',
              overflowX: 'auto'
            }}>
              {stats.dailyTrend.map(day => {
                const totalHeightPct = Math.max(8, Math.round((day.total / maxTrendTotal) * 100));
                const compHeightPct = day.total > 0 ? Math.round((day.completed / maxTrendTotal) * 100) : 0;
                const isSelectedDay = fromDate === day.date && toDate === day.date;
                return (
                  <div
                    key={day.date}
                    onClick={() => toggleSingleDateFilter(day.date)}
                    title={`${day.date}: ${day.total} registered, ${day.completed} completed, ${day.flagged} unfit (${isSelectedDay ? 'Click again to clear filter' : 'Click to filter'})`}
                    style={{
                      flex: '1 1 28px',
                      minWidth: '28px',
                      height: '100%',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'flex-end',
                      alignItems: 'center',
                      cursor: 'pointer',
                      gap: '3px',
                      borderRadius: '6px 6px 0 0',
                      backgroundColor: isSelectedDay ? 'rgba(232, 35, 41, 0.08)' : 'transparent',
                      outline: isSelectedDay ? '1.5px solid var(--brand-primary)' : 'none'
                    }}
                  >
                    <div style={{ fontSize: '0.65rem', fontWeight: 700, color: 'var(--text-muted)' }}>
                      {day.total}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'flex-end', gap: '2px', height: '125px', width: '100%', justifyContent: 'center' }}>
                      <div style={{ width: '9px', height: `${totalHeightPct}%`, backgroundColor: '#3B82F6', borderRadius: '3px 3px 0 0' }} />
                      <div style={{ width: '9px', height: `${Math.max(day.completed > 0 ? 6 : 0, compHeightPct)}%`, backgroundColor: '#10B981', borderRadius: '3px 3px 0 0' }} />
                    </div>
                    <div style={{ fontSize: '0.62rem', color: 'var(--text-muted)', fontFamily: 'var(--font-family-mono)', paddingBottom: '4px' }}>
                      {day.date.slice(5)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
      </>
      )}

      {(dashboardTab === 'ANALYTICS' || dashboardTab === 'ALL') && (
        <>
      {/* Stage-Wise Average Submission Time & Date-Wise Registrations */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))',
        gap: '1.25rem',
        marginBottom: '1.5rem'
      }}>
        {/* Stage-Wise Average Time Taken to Submit */}
        <div style={{
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-light)',
          borderRadius: 'var(--radius-lg)',
          padding: '1.25rem',
          boxShadow: 'var(--shadow-xs)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.85rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Clock size={18} color="var(--brand-primary)" />
              <h3 style={{ fontSize: '0.98rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                Stage-Wise Average Submission Time
              </h3>
            </div>
            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>
              Full Avg: {stats.timing.full.label}
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.75rem' }}>
            {[
              { label: 'Step 1: HR Review', stat: stats.timing.stages.hr, color: 'var(--info-text)', bg: 'var(--info-bg)', border: 'var(--info-border)' },
              { label: 'Step 2: Medical Exam', stat: stats.timing.stages.medical, color: 'var(--warning-text)', bg: 'var(--warning-bg)', border: 'var(--warning-border)' },
              { label: 'Step 3: EHS Safety', stat: stats.timing.stages.safety, color: 'var(--purple-text)', bg: 'var(--purple-bg)', border: 'var(--purple-border)' },
              { label: 'Step 4: CWMS Data', stat: stats.timing.stages.cwms, color: 'var(--info-text)', bg: 'var(--info-bg)', border: 'var(--info-border)' },
              { label: 'Step 5: IT Biometrics', stat: stats.timing.stages.it, color: 'var(--info-text)', bg: 'var(--bg-surface-subtle)', border: 'var(--border-medium)' },
              { label: 'Step 6: Camp Allocation', stat: stats.timing.stages.camp, color: 'var(--success-text)', bg: 'var(--success-bg)', border: 'var(--success-border)' }
            ].map(item => (
              <div
                key={item.label}
                style={{
                  padding: '0.8rem',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: item.bg,
                  border: `1px solid ${item.border}`
                }}
              >
                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
                  {item.label}
                </div>
                <div style={{ fontSize: '1.15rem', fontWeight: 800, color: item.color }}>
                  {item.stat?.label || '—'}
                </div>
                <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', marginTop: '0.2rem', lineHeight: 1.35 }}>
                  {item.stat?.submittedCount || 0} submitted • {item.stat?.activeCount || 0} staying
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Date-Wise Registrations Breakdown */}
        <div style={{
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-light)',
          borderRadius: 'var(--radius-lg)',
          padding: '1.25rem',
          boxShadow: 'var(--shadow-xs)',
          display: 'flex',
          flexDirection: 'column'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.85rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Calendar size={18} color="var(--info-solid)" />
              <h3 style={{ fontSize: '0.98rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                Date-Wise Registrations
              </h3>
            </div>
            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>
              {stats.hr.dateWiseRegistrations.length} day{stats.hr.dateWiseRegistrations.length === 1 ? '' : 's'}
            </span>
          </div>

          <div style={{ maxHeight: '215px', overflowY: 'auto' }}>
            {stats.hr.dateWiseRegistrations.length === 0 ? (
              <div style={{ padding: '1.5rem', textAlign: 'center', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                No registrations found in the selected scope.
              </div>
            ) : (
              <table className="data-table" style={{ fontSize: '0.78rem' }}>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Registered</th>
                    <th>Completed</th>
                    <th>In Progress</th>
                    <th>Unfit</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.hr.dateWiseRegistrations.map(row => {
                    const isSelectedRow = row.date !== 'Unknown' && fromDate === row.date && toDate === row.date;
                    return (
                      <tr
                        key={row.date}
                        style={{
                          cursor: row.date !== 'Unknown' ? 'pointer' : 'default',
                          backgroundColor: isSelectedRow ? 'rgba(232, 35, 41, 0.08)' : undefined
                        }}
                        onClick={() => toggleSingleDateFilter(row.date)}
                        title={row.date !== 'Unknown' ? (isSelectedRow ? `Click again to clear ${row.date} filter` : `Click to filter KPIs to ${row.date}`) : undefined}
                      >
                        <td style={{ fontWeight: 700, fontFamily: 'var(--font-family-mono)', color: isSelectedRow ? 'var(--brand-primary)' : undefined }}>{row.date}</td>
                        <td style={{ fontWeight: 700 }}>{row.total}</td>
                        <td style={{ color: 'var(--success-solid)', fontWeight: 700 }}>{row.completed}</td>
                        <td style={{ color: 'var(--warning-solid)', fontWeight: 600 }}>{row.inProgress}</td>
                        <td style={{ color: 'var(--danger-solid)', fontWeight: 600 }}>{row.flagged}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      {/* Dynamic Contractor Leaderboard & Site / Trade Breakdown */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))',
        gap: '1.25rem',
        marginBottom: '1.75rem'
      }}>
        {/* Top Contractors Deployment & Completion SLA */}
        <div style={{
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-light)',
          borderRadius: 'var(--radius-lg)',
          padding: '1.25rem',
          boxShadow: 'var(--shadow-xs)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.85rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Briefcase size={18} color="var(--brand-primary)" />
              <h3 style={{ fontSize: '0.98rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                Contractor Workforce Throughput (Click to Filter)
              </h3>
            </div>
            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>
              {stats.hr.topContractors.length} agencies
            </span>
          </div>

          <div style={{ maxHeight: '240px', overflowY: 'auto' }}>
            {stats.hr.topContractors.length === 0 ? (
              <div style={{ padding: '1.5rem', textAlign: 'center', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                No contractor deployments matching current filters.
              </div>
            ) : (
              <table className="data-table" style={{ fontSize: '0.76rem' }}>
                <thead>
                  <tr>
                    <th>Contractor / Agency</th>
                    <th>Total</th>
                    <th>Active</th>
                    <th>Completed</th>
                    <th>SLA %</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.hr.topContractors.slice(0, 10).map(c => (
                    <tr
                      key={c.name}
                      onClick={() => setSelectedContractor(prev => (prev === c.name ? 'ALL' : c.name))}
                      style={{
                        cursor: 'pointer',
                        backgroundColor: selectedContractor === c.name ? 'rgba(232, 35, 41, 0.06)' : undefined
                      }}
                      title="Click to filter entire KPI dashboard to this contractor"
                    >
                      <td style={{ fontWeight: 700 }}>{c.name}</td>
                      <td style={{ fontWeight: 700 }}>{c.total}</td>
                      <td style={{ color: 'var(--warning-solid)', fontWeight: 600 }}>{c.inProgress}</td>
                      <td style={{ color: 'var(--success-solid)', fontWeight: 700 }}>{c.completed}</td>
                      <td style={{ minWidth: '85px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                          <div style={{ flex: 1, height: '6px', backgroundColor: 'var(--bg-surface-subtle)', borderRadius: '999px', overflow: 'hidden' }}>
                            <div style={{ width: `${c.completionPct}%`, height: '100%', backgroundColor: '#10B981' }} />
                          </div>
                          <span style={{ fontWeight: 700 }}>{c.completionPct}%</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Plant Locations & Top Skill Trades Mix */}
        <div style={{
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-light)',
          borderRadius: 'var(--radius-lg)',
          padding: '1.25rem',
          boxShadow: 'var(--shadow-xs)',
          display: 'flex',
          flexDirection: 'column',
          gap: '1rem'
        }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.65rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <MapPin size={17} color="var(--info-solid)" />
                <h3 style={{ fontSize: '0.95rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                  Plant Site Distribution
                </h3>
              </div>
              <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Click chip to filter</span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              {stats.hr.locationBreakdown.length === 0 ? (
                <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>No site data in scope.</span>
              ) : stats.hr.locationBreakdown.map(loc => {
                const isActive = selectedLocation === loc.code;
                return (
                  <button
                    key={loc.code}
                    type="button"
                    onClick={() => setSelectedLocation(prev => (prev === loc.code ? 'ALL' : loc.code))}
                    style={{
                      padding: '0.45rem 0.75rem',
                      borderRadius: '8px',
                      border: isActive ? '1.5px solid var(--brand-primary)' : '1px solid var(--border-medium)',
                      backgroundColor: isActive ? 'rgba(232, 35, 41, 0.08)' : 'var(--bg-surface-subtle)',
                      cursor: 'pointer',
                      textAlign: 'left',
                      fontSize: '0.74rem'
                    }}
                  >
                    <div style={{ fontWeight: 800, color: 'var(--text-primary)' }}>Site {loc.code}: {loc.total} workers</div>
                    <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                      {loc.completed} Active Gate Passes • {loc.inProgress} In Queue
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ borderTop: '1px solid var(--border-light)', paddingTop: '0.85rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.6rem' }}>
              <h4 style={{ fontSize: '0.85rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                Top Skill Trades Breakdown
              </h4>
              <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Top 6 trades</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              {stats.hr.topTrades.slice(0, 6).map(t => (
                <div
                  key={t.trade}
                  onClick={() => setSelectedTrade(prev => (prev === t.trade ? 'ALL' : t.trade))}
                  style={{ cursor: 'pointer' }}
                  title="Click to filter dashboard to this trade"
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', marginBottom: '2px' }}>
                    <span style={{ fontWeight: selectedTrade === t.trade ? 800 : 600, color: selectedTrade === t.trade ? 'var(--brand-primary)' : 'var(--text-secondary)' }}>
                      {t.trade}
                    </span>
                    <span style={{ fontWeight: 700 }}>{t.count} ({t.pct}%)</span>
                  </div>
                  <div style={{ width: '100%', height: '6px', backgroundColor: 'var(--bg-surface-subtle)', borderRadius: '999px', overflow: 'hidden' }}>
                    <div style={{ width: `${t.pct}%`, height: '100%', backgroundColor: '#6366F1' }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      </>
      )}

      {(dashboardTab === 'HUBS' || dashboardTab === 'ALL') && (
        <>
      {/* Department KPI Summary Hubs (Clickable for Admin, Read-Only KPI Summary for Leadership) */}
      <h3 style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--text-primary)', marginBottom: '1rem' }}>
        {isLeadershipView ? 'Department Readiness Snapshots' : 'Department Operational Hubs'}
      </h3>

      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))',
        gap: '1.25rem',
        marginBottom: '2rem'
      }}>
        {/* HR Hub */}
        <div
          onClick={() => (!isLeadershipView && onNavigateToDept ? onNavigateToDept('hr') : null)}
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-light)',
            borderRadius: 'var(--radius-lg)',
            padding: '1.25rem',
            cursor: isLeadershipView ? 'default' : 'pointer',
            transition: 'all var(--transition-fast)',
            boxShadow: 'var(--shadow-xs)'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <div style={{ padding: '0.5rem', borderRadius: '8px', backgroundColor: 'var(--info-bg)', color: 'var(--info-solid)' }}>
                <Users size={18} />
              </div>
              <h4 style={{ fontWeight: 700, fontSize: '0.95rem' }}>HR Operations</h4>
            </div>
            {!isLeadershipView && <ArrowUpRight size={18} color="var(--text-muted)" />}
          </div>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
            Candidate intake, contractor deployment licensing, and trade distribution tracking.
          </p>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', borderTop: '1px solid var(--border-light)', paddingTop: '0.5rem' }}>
            <span style={{ color: 'var(--text-muted)' }}>Pending in HR:</span>
            <span style={{ fontWeight: 700 }}>{stats.pipeline.hrCount} Workers</span>
          </div>
        </div>

        {/* Medical Hub */}
        <div
          onClick={() => (!isLeadershipView && onNavigateToDept ? onNavigateToDept('medical') : null)}
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-light)',
            borderRadius: 'var(--radius-lg)',
            padding: '1.25rem',
            cursor: isLeadershipView ? 'default' : 'pointer',
            transition: 'all var(--transition-fast)',
            boxShadow: 'var(--shadow-xs)'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <div style={{ padding: '0.5rem', borderRadius: '8px', backgroundColor: 'var(--warning-bg)', color: 'var(--warning-solid)' }}>
                <Stethoscope size={18} />
              </div>
              <h4 style={{ fontWeight: 700, fontSize: '0.95rem' }}>Medical &amp; Health</h4>
            </div>
            {!isLeadershipView && <ArrowUpRight size={18} color="var(--text-muted)" />}
          </div>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
            Clinical examinations, vitals tracking, alcohol tests, and FIT/UNFIT stage routing.
          </p>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', borderTop: '1px solid var(--border-light)', paddingTop: '0.5rem' }}>
            <span style={{ color: 'var(--text-muted)' }}>Waiting / Unfit:</span>
            <span style={{ fontWeight: 700, color: 'var(--danger-solid)' }}>
              {stats.pipeline.medicalCount} Queue • {stats.pipeline.flaggedCount} Unfit
            </span>
          </div>
        </div>

        {/* Safety Hub */}
        <div
          onClick={() => (!isLeadershipView && onNavigateToDept ? onNavigateToDept('safety') : null)}
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-light)',
            borderRadius: 'var(--radius-lg)',
            padding: '1.25rem',
            cursor: isLeadershipView ? 'default' : 'pointer',
            transition: 'all var(--transition-fast)',
            boxShadow: 'var(--shadow-xs)'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <div style={{ padding: '0.5rem', borderRadius: '8px', backgroundColor: 'var(--purple-bg)', color: 'var(--purple-solid)' }}>
                <HardHat size={18} />
              </div>
              <h4 style={{ fontWeight: 700, fontSize: '0.95rem' }}>EHS Safety Team</h4>
            </div>
            {!isLeadershipView && <ArrowUpRight size={18} color="var(--text-muted)" />}
          </div>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
            Site hazards briefing, mandatory PPE kit dispatch, and safety officer certifications.
          </p>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', borderTop: '1px solid var(--border-light)', paddingTop: '0.5rem' }}>
            <span style={{ color: 'var(--text-muted)' }}>Briefings Certified:</span>
            <span style={{ fontWeight: 700, color: 'var(--purple-solid)' }}>
              {stats.safety.safetyBriefed} Inducted ({stats.safety.totalPpeDispatched} PPE)
            </span>
          </div>
        </div>

        {/* CWMS Data Hub (Step 4) */}
        <div
          onClick={() => (!isLeadershipView && onNavigateToDept ? onNavigateToDept('cwms') : null)}
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-light)',
            borderRadius: 'var(--radius-lg)',
            padding: '1.25rem',
            cursor: isLeadershipView ? 'default' : 'pointer',
            transition: 'all var(--transition-fast)',
            boxShadow: 'var(--shadow-xs)'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <div style={{ padding: '0.5rem', borderRadius: '8px', backgroundColor: 'var(--info-bg)', color: 'var(--info-solid)' }}>
                <Building2 size={18} />
              </div>
              <h4 style={{ fontWeight: 700, fontSize: '0.95rem' }}>CWMS Data Mapping</h4>
            </div>
            {!isLeadershipView && <ArrowUpRight size={18} color="var(--text-muted)" />}
          </div>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
            Site code, category, department, division, and designation assignment for CWMS sync.
          </p>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', borderTop: '1px solid var(--border-light)', paddingTop: '0.5rem' }}>
            <span style={{ color: 'var(--text-muted)' }}>CWMS Mapped / Queue:</span>
            <span style={{ fontWeight: 700, color: 'var(--info-solid)' }}>
              {stats.cwms?.cwmsDataEntered || 0} Mapped • {stats.pipeline.cwmsCount || 0} Queue
            </span>
          </div>
        </div>

        {/* IT Hub */}
        <div
          onClick={() => (!isLeadershipView && onNavigateToDept ? onNavigateToDept('it') : null)}
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-light)',
            borderRadius: 'var(--radius-lg)',
            padding: '1.25rem',
            cursor: isLeadershipView ? 'default' : 'pointer',
            transition: 'all var(--transition-fast)',
            boxShadow: 'var(--shadow-xs)'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <div style={{ padding: '0.5rem', borderRadius: '8px', backgroundColor: 'var(--info-bg)', color: 'var(--info-solid)' }}>
                <Fingerprint size={18} />
              </div>
              <h4 style={{ fontWeight: 700, fontSize: '0.95rem' }}>IT Biometrics</h4>
            </div>
            {!isLeadershipView && <ArrowUpRight size={18} color="var(--text-muted)" />}
          </div>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
            Face punch attendance setup, CWMS master synchronization, and worker ID generation.
          </p>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', borderTop: '1px solid var(--border-light)', paddingTop: '0.5rem' }}>
            <span style={{ color: 'var(--text-muted)' }}>Face Biometrics / CWMS:</span>
            <span style={{ fontWeight: 700, color: 'var(--info-solid)' }}>
              {stats.it.biometricsDone} / {stats.it.cwmsSynced}
            </span>
          </div>
        </div>

        {/* Camp Hub */}
        <div
          onClick={() => (!isLeadershipView && onNavigateToDept ? onNavigateToDept('camp') : null)}
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-light)',
            borderRadius: 'var(--radius-lg)',
            padding: '1.25rem',
            cursor: isLeadershipView ? 'default' : 'pointer',
            transition: 'all var(--transition-fast)',
            boxShadow: 'var(--shadow-xs)'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <div style={{ padding: '0.5rem', borderRadius: '8px', backgroundColor: 'var(--warning-bg)', color: 'var(--warning-solid)' }}>
                <Home size={18} />
              </div>
              <h4 style={{ fontWeight: 700, fontSize: '0.95rem' }}>Camp Management</h4>
            </div>
            {!isLeadershipView && <ArrowUpRight size={18} color="var(--text-muted)" />}
          </div>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
            Gondwana Phase 3 &amp; 4 room and bed allocations, block occupancy, and gate pass release.
          </p>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', borderTop: '1px solid var(--border-light)', paddingTop: '0.5rem' }}>
            <span style={{ color: 'var(--text-muted)' }}>Beds Occupied:</span>
            <span style={{ fontWeight: 700, color: 'var(--success-solid)' }}>
              {stats.campSummary.totalOccupied} / {stats.campSummary.totalCapacity} Beds
            </span>
          </div>
        </div>

        {/* Contractor Master Hub (Admin only) */}
        {!isLeadershipView && onNavigateToContractors && (
          <div
            onClick={onNavigateToContractors}
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-light)',
              borderRadius: 'var(--radius-lg)',
              padding: '1.25rem',
              cursor: 'pointer',
              transition: 'all var(--transition-fast)',
              boxShadow: 'var(--shadow-xs)'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <div style={{ padding: '0.5rem', borderRadius: '8px', backgroundColor: 'var(--brand-primary)', color: '#FFF' }}>
                  <Briefcase size={18} />
                </div>
                <h4 style={{ fontWeight: 700, fontSize: '0.95rem' }}>Contractor &amp; Stage Masters</h4>
              </div>
              <ArrowUpRight size={18} color="var(--text-muted)" />
            </div>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
              Manage contractors, plant location codes, and configurable dropdown options for every onboarding stage.
            </p>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', borderTop: '1px solid var(--border-light)', paddingTop: '0.5rem' }}>
              <span style={{ color: 'var(--text-muted)' }}>Configurable:</span>
              <span style={{ fontWeight: 700, color: 'var(--brand-primary)' }}>Manage All Masters →</span>
            </div>
          </div>
        )}
      </div>

      {/* Google Drive Automated Photo Sync Card (Admin Only) */}
      {!isLeadershipView && driveStatus && (
        <div
          id="admin-google-drive-sync-card"
          style={{
            marginTop: '1.25rem',
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-light)',
            borderRadius: 'var(--radius-lg)',
            padding: '1.25rem',
            boxShadow: 'var(--shadow-xs)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <div style={{ padding: '0.5rem', borderRadius: '8px', backgroundColor: driveStatus.configured ? 'var(--success-bg)' : 'var(--warning-bg)', color: driveStatus.configured ? 'var(--success-solid)' : 'var(--warning-solid)' }}>
                <Camera size={18} />
              </div>
              <div>
                <h4 style={{ fontWeight: 700, fontSize: '0.95rem', margin: 0 }}>
                  Google Drive Auto-Photo Sync (Named by Employee ID)
                </h4>
                <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                  Folder: <span style={{ fontFamily: 'var(--font-family-mono)' }}>{driveStatus.folderId}</span> • Status:{' '}
                  <strong style={{ color: driveStatus.configured ? 'var(--success-solid)' : 'var(--warning-text)' }}>
                    {driveStatus.configured ? `Connected${driveStatus.connectedEmail ? ` (${driveStatus.connectedEmail})` : ''}` : (driveStatus.hasOAuthClient ? 'Awaiting Google Sign-In Consent' : 'Unconfigured')}
                  </strong>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <span className="badge badge-success">Synced: {driveStatus.syncedCount || 0}</span>
              {driveStatus.failedCount > 0 && (
                <span className="badge badge-danger">Failed: {driveStatus.failedCount}</span>
              )}
              {driveStatus.isBackfillRunning && (
                <span className="badge badge-info">Syncing in Background...</span>
              )}
              <button type="button" className="btn btn-secondary" onClick={refreshDriveStatus} disabled={driveBusy} style={{ fontSize: '0.76rem', padding: '0.35rem 0.65rem' }}>
                <RefreshCw size={13} />
                <span>Refresh</span>
              </button>
              {driveStatus.hasOAuthClient && (
                <button type="button" className="btn btn-primary" onClick={handleConnectGoogleDrive} disabled={driveBusy} style={{ fontSize: '0.76rem', padding: '0.38rem 0.75rem' }}>
                  <ExternalLink size={13} />
                  <span>{driveStatus.configured ? 'Reconnect Google Drive' : 'Connect Google Drive'}</span>
                </button>
              )}
              {driveStatus.configured && (
                <button type="button" className="btn btn-secondary" onClick={handleRunDriveBackfill} disabled={driveBusy || driveStatus.isBackfillRunning} style={{ fontSize: '0.76rem', padding: '0.38rem 0.75rem' }}>
                  <span>Sync All Previous Photos</span>
                </button>
              )}
            </div>
          </div>

          {!driveStatus.configured && (
            <form onSubmit={handleSaveManualDriveToken} style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center', paddingTop: '0.65rem', borderTop: '1px solid var(--border-light)' }}>
              <input
                type="password"
                className="form-input"
                style={{ flex: '1 1 280px', fontSize: '0.78rem' }}
                placeholder="Or paste Google OAuth2 Refresh Token directly (if obtained via OAuth Playground)..."
                value={driveTokenInput}
                onChange={(e) => setDriveTokenInput(e.target.value)}
              />
              <button type="submit" className="btn btn-secondary" disabled={driveBusy || !driveTokenInput.trim()} style={{ fontSize: '0.76rem', padding: '0.4rem 0.85rem' }}>
                Save Token &amp; Start Upload
              </button>
            </form>
          )}

          {(driveMsg || driveStatus.lastError) && (
            <div style={{ marginTop: '0.55rem', fontSize: '0.76rem', color: driveStatus.lastError && !driveMsg ? 'var(--danger-text)' : 'var(--text-secondary)' }}>
              {driveMsg || driveStatus.lastError}
            </div>
          )}
        </div>
      )}
      </>
      )}
    </div>
  );
};
