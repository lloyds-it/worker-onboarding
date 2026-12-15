import React, { useState } from 'react';
import {
  Users,
  Stethoscope,
  HardHat,
  Building2,
  Fingerprint,
  Home,
  Activity,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Layers,
  BedDouble,
  FileSpreadsheet,
  Search,
  X
} from 'lucide-react';
import { useWorkers } from '../../context/WorkerContext';
import { useAuth } from '../../context/AuthContext';
import { getDepartmentStats, filterWorkersByDateRange } from '../../services/reportService';
import { searchAndRankWorkers } from '../../services/workerSearchUtils';
import { getMedicalFitnessMeta } from '../../services/validationService';
import { TRADES, PPE_ITEMS, CAMPS, BLOCKS, CAMP_HIERARCHY, ROLES } from '../../types/constants';
import { DateFilterBar } from '../common/DateFilterBar';

const ROLE_TAB_MAP = {
  [ROLES.HR]: 'hr',
  [ROLES.MEDICAL]: 'medical',
  [ROLES.SAFETY]: 'safety',
  [ROLES.CWMS]: 'cwms',
  [ROLES.IT]: 'it',
  [ROLES.CAMP]: 'camp'
};

export const DepartmentDashboards = ({ initialTab = 'hr' }) => {
  const { currentRole, users = [], currentUser } = useAuth();
  const isAdmin = currentRole === ROLES.ADMIN;
  const lockedTab = ROLE_TAB_MAP[currentRole] || initialTab;

  const [activeTab, setActiveTab] = useState(isAdmin ? initialTab : lockedTab);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [dateBasis, setDateBasis] = useState('CREATED');
  const [searchQuery, setSearchQuery] = useState('');
  const { workers, dropdownMasters } = useWorkers();
  const effectiveTab = isAdmin ? activeTab : lockedTab;
  const dateScopedOnly = filterWorkersByDateRange(workers, fromDate, toDate, {
    dateBasis,
    role: effectiveTab.toUpperCase()
  });
  const dateFilteredWorkers = searchQuery.trim()
    ? searchAndRankWorkers(dateScopedOnly, searchQuery)
    : dateScopedOnly;
  const isSearchActive = Boolean(searchQuery.trim());
  const rowRenderLimit = isSearchActive ? 500 : 100;
  const stats = getDepartmentStats(dateFilteredWorkers);
  const activePpeItems = dropdownMasters?.ppeItems?.length ? dropdownMasters.ppeItems : PPE_ITEMS;
  const activeCamps = dropdownMasters?.camps?.length ? dropdownMasters.camps : CAMPS;
  const activeSafetyUsers = (users || []).filter(u => u.role === ROLES.SAFETY && u.status !== 'INACTIVE');

  return (
    <div>
      {/* Department Date Range Filter Bar (All Stages) */}
      <div className="table-card" style={{ marginBottom: '1.25rem', overflow: 'hidden' }}>
        <DateFilterBar
          idPrefix="dept-dashboard-date"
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
          stageLabel={`${effectiveTab.toUpperCase()} Stage Date`}
          label="Filter Department Records by Date:"
          style={{ borderBottom: '1px solid var(--border-light)' }}
        />
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.65rem',
          padding: '0.65rem 1.25rem',
          backgroundColor: 'var(--bg-surface)'
        }}>
          <div style={{ position: 'relative', flex: '1 1 280px', maxWidth: '460px' }}>
            <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} aria-hidden="true" />
            <input
              id="dept-dashboard-empid-search"
              type="text"
              className="form-input"
              style={{ paddingLeft: '32px', paddingRight: searchQuery ? '32px' : '12px', fontSize: '0.82rem' }}
              placeholder="Search by Employee ID, previous ID, name, mobile, or contractor..."
              aria-label="Search department records by Employee ID, name, mobile, or contractor"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear department search"
                title="Clear search"
                style={{
                  position: 'absolute',
                  right: '4px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  padding: '6px'
                }}
              >
                <X size={14} />
              </button>
            )}
          </div>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
            Matched Records: <strong>{dateFilteredWorkers.length.toLocaleString()}</strong>{isSearchActive ? ` of ${dateScopedOnly.length.toLocaleString()}` : ''}
          </span>
        </div>
      </div>
      {/* Department Tabs (Multi-department switcher restricted strictly to Admin) */}
      {isAdmin && (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
          backgroundColor: 'var(--bg-surface)',
          padding: '0.5rem',
          borderRadius: 'var(--radius-lg)',
          border: '1px solid var(--border-light)',
          marginBottom: '1.75rem',
          overflowX: 'auto'
        }}>
          <button
            className={`btn ${effectiveTab === 'hr' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setActiveTab('hr')}
          >
            <Users size={16} />
            <span>HR Operations</span>
          </button>

          <button
            className={`btn ${effectiveTab === 'medical' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setActiveTab('medical')}
          >
            <Stethoscope size={16} />
            <span>Medical Screening</span>
          </button>

          <button
            className={`btn ${effectiveTab === 'safety' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setActiveTab('safety')}
          >
            <HardHat size={16} />
            <span>EHS Safety Induction</span>
          </button>

          <button
            className={`btn ${effectiveTab === 'cwms' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setActiveTab('cwms')}
          >
            <Building2 size={16} />
            <span>CWMS Data</span>
          </button>

          <button
            className={`btn ${effectiveTab === 'it' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setActiveTab('it')}
          >
            <Fingerprint size={16} />
            <span>IT Biometrics</span>
          </button>

          <button
            className={`btn ${effectiveTab === 'camp' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setActiveTab('camp')}
          >
            <Home size={16} />
            <span>Camp Accommodation</span>
          </button>
        </div>
      )}

      {/* TAB 1: HR DASHBOARD */}
      {effectiveTab === 'hr' && (
        <div>
          <div className="dashboard-grid">
            <div className="stat-card">
              <div className="stat-info">
                <h3>Total Registrations</h3>
                <div className="stat-value">{stats.total}</div>
                <div className="stat-sub">Across {Object.keys(stats.hr.contractorDistribution).length} site contractors</div>
              </div>
              <div className="stat-icon" style={{ backgroundColor: 'var(--info-bg)', color: 'var(--info-solid)' }}>
                <Users size={22} />
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-info">
                <h3>Contractor Agencies</h3>
                <div className="stat-value">{Object.keys(stats.hr.contractorDistribution).length}</div>
                <div className="stat-sub">Active site vendors</div>
              </div>
              <div className="stat-icon" style={{ backgroundColor: 'var(--purple-bg)', color: 'var(--purple-solid)' }}>
                <Layers size={22} />
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-info">
                <h3>Skill Categories</h3>
                <div className="stat-value">{Object.keys(stats.hr.tradeDistribution).length}</div>
                <div className="stat-sub">Specialized trades deployed</div>
              </div>
              <div className="stat-icon" style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success-solid)' }}>
                <CheckCircle2 size={22} />
              </div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: '1.5rem' }}>
            {/* Contractor Deployment Table */}
            <div className="table-card">
              <div style={{ padding: '1.25rem', borderBottom: '1px solid var(--border-light)' }}>
                <h4 style={{ fontWeight: 700, fontSize: '0.95rem' }}>Contractor Agency Workforce Share</h4>
              </div>
              <div className="data-table-wrapper">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Contractor / Vendor Agency</th>
                      <th style={{ textAlign: 'right' }}>Workers Deployed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.keys(stats.hr.contractorDistribution).length === 0 ? (
                      <tr>
                        <td colSpan="2" style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>
                          No contractor deployments recorded yet.
                        </td>
                      </tr>
                    ) : Object.entries(stats.hr.contractorDistribution).map(([name, count]) => (
                      <tr key={name}>
                        <td style={{ fontWeight: 600 }}>{name}</td>
                        <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--brand-primary)' }}>
                          {count}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Trade Distribution */}
            <div className="table-card">
              <div style={{ padding: '1.25rem', borderBottom: '1px solid var(--border-light)' }}>
                <h4 style={{ fontWeight: 700, fontSize: '0.95rem' }}>Skill Trade Classifications</h4>
              </div>
              <div style={{ padding: '1.25rem' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                  {Object.entries(stats.hr.tradeDistribution).map(([trade, count]) => {
                    const pct = Math.round((count / stats.total) * 100);
                    return (
                      <div key={trade}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.825rem', marginBottom: '0.3rem' }}>
                          <span style={{ fontWeight: 600 }}>{trade}</span>
                          <span style={{ color: 'var(--text-muted)' }}>{count} workers ({pct}%)</span>
                        </div>
                        <div style={{ height: '8px', backgroundColor: 'var(--bg-surface-subtle)', borderRadius: '4px', overflow: 'hidden' }}>
                          <div style={{ width: `${pct}%`, height: '100%', backgroundColor: 'var(--brand-primary)', borderRadius: '4px' }}></div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: MEDICAL DASHBOARD */}
      {effectiveTab === 'medical' && (
        <div>
          <div className="dashboard-grid">
            <div className="stat-card">
              <div className="stat-info">
                <h3>Total Examined</h3>
                <div className="stat-value">{stats.medical.totalExamined}</div>
                <div className="stat-sub">Medical screenings completed</div>
              </div>
              <div className="stat-icon" style={{ backgroundColor: 'var(--info-bg)', color: 'var(--info-solid)' }}>
                <Stethoscope size={22} />
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-info">
                <h3>Certified Fit</h3>
                <div className="stat-value" style={{ color: 'var(--success-solid)' }}>{stats.medical.medicalFit}</div>
                <div className="stat-sub">Cleared for industrial duty</div>
              </div>
              <div className="stat-icon" style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success-solid)' }}>
                <CheckCircle2 size={22} />
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-info">
                <h3>Flagged Unfit</h3>
                <div className="stat-value" style={{ color: 'var(--danger-solid)' }}>{stats.medical.medicalUnfit}</div>
                <div className="stat-sub">Halted for contraindications</div>
              </div>
              <div className="stat-icon" style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger-solid)' }}>
                <XCircle size={22} />
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-info">
                <h3>Alcohol Screening</h3>
                <div className="stat-value">{stats.medical.alcoholFails === 0 ? '0' : stats.medical.alcoholFails}</div>
                <div className="stat-sub">Breathalyzer fail incidents</div>
              </div>
              <div className="stat-icon" style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning-solid)' }}>
                <AlertTriangle size={22} />
              </div>
            </div>
          </div>

          {/* Medical Caselist */}
          <div className="table-card">
            <div style={{ padding: '1.25rem', borderBottom: '1px solid var(--border-light)' }}>
              <h4 style={{ fontWeight: 700, fontSize: '0.95rem' }}>Medical Examination Roster & Clinical Status</h4>
            </div>
            <div className="data-table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Worker</th>
                    <th>Blood Group</th>
                    <th>Vitals (Height/Weight/BMI)</th>
                    <th>BP (mmHg)</th>
                    <th>SpO2</th>
                    <th>RBS</th>
                    <th>Fitness Verdict</th>
                    <th>Clinical Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  {dateFilteredWorkers.filter(w => w.medical?.fitnessStatus).length === 0 ? (
                    <tr>
                      <td colSpan="8" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                        No medical screening records found for the selected criteria.
                      </td>
                    </tr>
                  ) : dateFilteredWorkers.filter(w => w.medical?.fitnessStatus).slice(0, rowRenderLimit).map(w => (
                    <tr key={w.id}>
                      <td>
                        <div style={{ fontWeight: 700 }}>{w.hr?.fullName}</div>
                        <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>{w.assignedWorkerId || w.id}</div>
                      </td>
                      <td><span className="badge badge-info">{w.medical?.bloodGroup}</span></td>
                      <td>
                        <div style={{ fontSize: '0.8rem' }}>{w.medical?.heightCm}cm / {w.medical?.weightKg}kg</div>
                        <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>BMI: {w.medical?.bmi} ({w.medical?.bmiCategory})</div>
                      </td>
                      <td>
                        <span style={{ fontWeight: 600, color: (w.medical?.bpSystolic > 140 || w.medical?.bpDiastolic > 90) ? 'var(--danger-solid)' : 'inherit' }}>
                          {w.medical?.bpSystolic}/{w.medical?.bpDiastolic}
                        </span>
                      </td>
                      <td>{w.medical?.spo2}%</td>
                      <td>{w.medical?.rbs} mg/dL</td>
                      <td>
                        {(() => {
                          const fm = getMedicalFitnessMeta(w.medical?.fitnessStatus);
                          return (
                            <span className={`badge badge-${fm.badge}`}>
                              {fm.shortLabel}
                            </span>
                          );
                        })()}
                      </td>
                      <td style={{ fontSize: '0.775rem', maxWidth: '280px', color: 'var(--text-secondary)' }}>
                        {w.medical?.remarks || 'N/A'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: SAFETY DASHBOARD */}
      {effectiveTab === 'safety' && (
        <div>
          <div className="dashboard-grid">
            <div className="stat-card">
              <div className="stat-info">
                <h3>Induction Briefings</h3>
                <div className="stat-value">{stats.safety.safetyBriefed}</div>
                <div className="stat-sub">Workers completed EHS training</div>
              </div>
              <div className="stat-icon" style={{ backgroundColor: 'var(--purple-bg)', color: 'var(--purple-solid)' }}>
                <HardHat size={22} />
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-info">
                <h3>Safety Officers</h3>
                <div className="stat-value">
                  {activeSafetyUsers.length || (currentRole === ROLES.SAFETY ? 1 : 0)} Active
                </div>
                <div className="stat-sub">
                  {activeSafetyUsers.length > 0
                    ? activeSafetyUsers.map(u => u.name).join(', ')
                    : (currentRole === ROLES.SAFETY && currentUser?.name ? currentUser.name : 'EHS Safety Team')}
                </div>
              </div>
              <div className="stat-icon" style={{ backgroundColor: 'var(--info-bg)', color: 'var(--info-solid)' }}>
                <Users size={22} />
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-info">
                <h3>PPE Kits Dispatched</h3>
                <div className="stat-value">
                  {Object.values(stats.safety.ppeTotals).reduce((a, b) => a + b, 0)}
                </div>
                <div className="stat-sub">Total safety gear items issued</div>
              </div>
              <div className="stat-icon" style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success-solid)' }}>
                <CheckCircle2 size={22} />
              </div>
            </div>
          </div>

          {/* PPE Consumption Ledger */}
          <div className="table-card">
            <div style={{ padding: '1.25rem', borderBottom: '1px solid var(--border-light)' }}>
              <h4 style={{ fontWeight: 700, fontSize: '0.95rem' }}>Mandatory PPE Equipment Issuance Ledger</h4>
            </div>
            <div style={{ padding: '1.25rem' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: '1rem' }}>
                {activePpeItems.map(item => {
                  const issuedCount = dateFilteredWorkers.filter(w => Array.isArray(w.safety?.ppeIssued) && w.safety.ppeIssued.includes(item.id)).length;
                  return (
                    <div
                      key={item.id}
                      style={{
                        padding: '1rem',
                        borderRadius: 'var(--radius-md)',
                        backgroundColor: 'var(--bg-surface-subtle)',
                        border: '1px solid var(--border-light)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between'
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.85rem', color: 'var(--text-primary)' }}>
                          {item.label}
                        </div>
                        <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
                          Verified upon gate entry
                        </div>
                      </div>
                      <div style={{
                        fontSize: '1.25rem',
                        fontWeight: 800,
                        color: 'var(--purple-solid)',
                        padding: '0.2rem 0.65rem',
                        borderRadius: 'var(--radius-sm)',
                        backgroundColor: 'var(--purple-bg)'
                      }}>
                        {issuedCount}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3.5: CWMS DATA DASHBOARD */}
      {effectiveTab === 'cwms' && (
        <div>
          <div className="dashboard-grid">
            <div className="stat-card">
              <div className="stat-info">
                <h3>Pending CWMS Data Entry</h3>
                <div className="stat-value">{stats.pipeline.cwmsCount || 0}</div>
                <div className="stat-sub">Awaiting CWMS Site/Dept/Desig</div>
              </div>
              <div className="stat-icon" style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning-solid)' }}>
                <Building2 size={22} />
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-info">
                <h3>CWMS Data Mapped</h3>
                <div className="stat-value">{stats.cwms?.cwmsDataEntered || 0}</div>
                <div className="stat-sub">{stats.cwms?.cwmsDataRatePct || '0.0'}% complete</div>
              </div>
              <div className="stat-icon" style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success-solid)' }}>
                <CheckCircle2 size={22} />
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-info">
                <h3>CWMS API Synced (IT)</h3>
                <div className="stat-value">{stats.it.cwmsSynced}</div>
                <div className="stat-sub">{stats.it.cwmsRatePct}% pushed live</div>
              </div>
              <div className="stat-icon" style={{ backgroundColor: 'var(--info-bg)', color: 'var(--info-solid)' }}>
                <Activity size={22} />
              </div>
            </div>
          </div>
          <div className="table-card">
            <div style={{ padding: '1.25rem', borderBottom: '1px solid var(--border-light)' }}>
              <h4 style={{ fontWeight: 700, fontSize: '0.95rem' }}>CWMS Data Mapping Register</h4>
            </div>
            <div className="data-table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Worker ID</th>
                    <th>Worker Name</th>
                    <th>CWMS Site</th>
                    <th>Department</th>
                    <th>Category</th>
                    <th>Division</th>
                    <th>Designation</th>
                  </tr>
                </thead>
                <tbody>
                  {dateFilteredWorkers.filter(w => w.hr?.cwmsSite || w.cwms).length === 0 ? (
                    <tr>
                      <td colSpan="7" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                        No CWMS data mapping entries found for the selected criteria.
                      </td>
                    </tr>
                  ) : dateFilteredWorkers.filter(w => w.hr?.cwmsSite || w.cwms).slice(0, rowRenderLimit).map(w => (
                    <tr key={w.id}>
                      <td style={{ fontFamily: 'var(--font-family-mono)', fontWeight: 700 }}>{w.assignedWorkerId || w.id}</td>
                      <td style={{ fontWeight: 700 }}>{w.hr?.fullName}</td>
                      <td>{w.hr?.cwmsSite || '—'}</td>
                      <td>{w.hr?.deptCode || '—'}</td>
                      <td>{w.hr?.categoryCode || '—'}</td>
                      <td>{w.hr?.divisionCode || '—'}</td>
                      <td>{w.hr?.designationCode || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: IT DASHBOARD */}
      {effectiveTab === 'it' && (
        <div>
          <div className="dashboard-grid">
            <div className="stat-card">
              <div className="stat-info">
                <h3>Biometrics Enrolled</h3>
                <div className="stat-value">{stats.it.biometricsDone}</div>
                <div className="stat-sub">Face punch attendance registered</div>
              </div>
              <div className="stat-icon" style={{ backgroundColor: 'var(--info-bg)', color: 'var(--info-solid)' }}>
                <Fingerprint size={22} />
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-info">
                <h3>Worker IDs Issued</h3>
                <div className="stat-value">{stats.it.idsGenerated}</div>
                <div className="stat-sub">Official LME-2026 codes</div>
              </div>
              <div className="stat-icon" style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success-solid)' }}>
                <CheckCircle2 size={22} />
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-info">
                <h3>CWMS Sync Status</h3>
                <div className="stat-value" style={{ color: 'var(--success-solid)' }}>{stats.it.cwmsRatePct}%</div>
                <div className="stat-sub">{stats.it.cwmsSynced} synced to AtTrackPlusAPI</div>
              </div>
              <div className="stat-icon" style={{ backgroundColor: 'var(--purple-bg)', color: 'var(--purple-solid)' }}>
                <Activity size={22} />
              </div>
            </div>
          </div>

          <div className="table-card">
            <div style={{ padding: '1.25rem', borderBottom: '1px solid var(--border-light)' }}>
              <h4 style={{ fontWeight: 700, fontSize: '0.95rem' }}>Digital Biometrics & Identity Master Roster</h4>
            </div>
            <div className="data-table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Worker Name</th>
                    <th>Official Worker ID</th>
                    <th>Face Biometric Status</th>
                    <th>CWMS Sync</th>
                    <th>Campus Master Upload</th>
                    <th>IT Admin Signature</th>
                  </tr>
                </thead>
                <tbody>
                  {dateFilteredWorkers.filter(w => w.it).length === 0 ? (
                    <tr>
                      <td colSpan="6" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                        No IT biometric enrollment records found for the selected criteria.
                      </td>
                    </tr>
                  ) : dateFilteredWorkers.filter(w => w.it).slice(0, rowRenderLimit).map(w => (
                    <tr key={w.id}>
                      <td style={{ fontWeight: 700 }}>{w.hr?.fullName}</td>
                      <td>
                        <span style={{ fontFamily: 'var(--font-family-mono)', fontWeight: 700, color: 'var(--brand-primary)' }}>
                          {w.assignedWorkerId || 'PENDING'}
                        </span>
                      </td>
                      <td>
                        <span className={`badge badge-${w.it?.faceBiometricRegistered ? 'success' : 'danger'}`}>
                          {w.it?.faceBiometricRegistered ? 'ENROLLED (YES)' : 'MISSING (NO)'}
                        </span>
                      </td>
                      <td>
                        <span className="badge badge-info">
                          {w.it?.cwmsRegistered ? 'SYNCHRONIZED' : 'PENDING'}
                        </span>
                      </td>
                      <td>
                        <span className="badge badge-success">
                          {w.it?.campusMasterUploaded ? 'UPLOADED' : 'PENDING'}
                        </span>
                      </td>
                      <td style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                        {w.it?.itAdminSignature || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: CAMP DASHBOARD */}
      {effectiveTab === 'camp' && (
        <div>
          <div className="dashboard-grid">
            {activeCamps.map(campName => {
              const occupiedCount = workers.filter(w => w.camp?.campName === campName).length;
              const hierarchyCap = dropdownMasters?.campHierarchy?.[campName]?.totalCapacity ?? CAMP_HIERARCHY?.[campName]?.totalCapacity ?? 0;
              const campData = stats.camp[campName] || { capacity: hierarchyCap, occupied: occupiedCount };
              const capacity = Number(campData.capacity || hierarchyCap || 0);
              const vacant = Math.max(0, capacity - campData.occupied);
              const occRate = capacity > 0 ? ((campData.occupied / capacity) * 100).toFixed(1) : '0.0';

              return (
                <div key={campName} className="stat-card" style={{ flexDirection: 'column', gap: '0.75rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
                    <div>
                      <h3 style={{ fontSize: '0.9rem', color: 'var(--text-primary)', fontWeight: 800 }}>{campName}</h3>
                      <div className="stat-value">{campData.occupied} <span style={{ fontSize: '1rem', color: 'var(--text-muted)' }}>/ {capacity} Beds</span></div>
                    </div>
                    <div className="stat-icon" style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning-solid)' }}>
                      <Home size={22} />
                    </div>
                  </div>

                  <div style={{ width: '100%' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', marginBottom: '0.25rem' }}>
                      <span>Occupancy Rate</span>
                      <span style={{ fontWeight: 700 }}>{occRate}% ({vacant} Vacant)</span>
                    </div>
                    <div style={{ height: '8px', backgroundColor: 'var(--bg-surface-subtle)', borderRadius: '4px', overflow: 'hidden' }}>
                      <div style={{ width: `${Math.min(100, Number(occRate))}%`, height: '100%', backgroundColor: 'var(--warning-solid)', borderRadius: '4px' }}></div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Block & Room Strength Master Summary */}
          <div className="table-card" style={{ marginBottom: '1.25rem' }}>
            <div style={{ padding: '1rem 1.25rem', borderBottom: '1px solid var(--border-light)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
              <h4 style={{ fontWeight: 700, fontSize: '0.95rem', margin: 0 }}>Camp Block &amp; Room Capacity Directory</h4>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                Total Capacity: {Object.values(dropdownMasters?.campHierarchy || CAMP_HIERARCHY).reduce((s, c) => s + Number(c?.totalCapacity || 0), 0)} Beds
              </span>
            </div>
            <div className="data-table-wrapper" style={{ maxHeight: '320px', overflowY: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Camp Facility</th>
                    <th>Block</th>
                    <th style={{ textAlign: 'right' }}>Rooms</th>
                    <th style={{ textAlign: 'right' }}>Bed Strength</th>
                    <th style={{ textAlign: 'right' }}>Allocated in Portal</th>
                  </tr>
                </thead>
                <tbody>
                  {activeCamps.flatMap(campName => {
                    const blocksMap = (dropdownMasters?.campHierarchy || CAMP_HIERARCHY)?.[campName]?.blocks || {};
                    return Object.entries(blocksMap).map(([blkName, roomsArr]) => {
                      const blkCap = (roomsArr || []).reduce((s, r) => s + Number(r?.capacity || 0), 0);
                      const blkOcc = workers.filter(w => w.camp?.campName === campName && w.camp?.blockNumber === blkName).length;
                      return (
                        <tr key={`${campName}-${blkName}`}>
                          <td style={{ fontWeight: 700 }}>{campName}</td>
                          <td><span className="badge badge-info">{blkName}</span></td>
                          <td style={{ textAlign: 'right' }}>{roomsArr.length}</td>
                          <td style={{ textAlign: 'right', fontWeight: 700 }}>{blkCap}</td>
                          <td style={{ textAlign: 'right' }}>{blkOcc}</td>
                        </tr>
                      );
                    });
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Bed Allocation Roster */}
          <div className="table-card">
            <div style={{ padding: '1.25rem', borderBottom: '1px solid var(--border-light)' }}>
              <h4 style={{ fontWeight: 700, fontSize: '0.95rem' }}>Camp Housing & Living Quarters Allocation Map</h4>
            </div>
            <div className="data-table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Worker Name</th>
                    <th>Worker ID</th>
                    <th>Camp Facility</th>
                    <th>Block / Wing</th>
                    <th>Room No.</th>
                    <th>Bed Assigned</th>
                    <th>Gate Pass Status</th>
                    <th>Allocated Date</th>
                  </tr>
                </thead>
                <tbody>
                  {dateFilteredWorkers.filter(w => w.camp?.campName).length === 0 ? (
                    <tr>
                      <td colSpan="8" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                        No camp accommodation allocations recorded for the selected criteria.
                      </td>
                    </tr>
                  ) : dateFilteredWorkers.filter(w => w.camp?.campName).slice(0, rowRenderLimit).map(w => (
                    <tr key={w.id}>
                      <td style={{ fontWeight: 700 }}>{w.hr?.fullName}</td>
                      <td style={{ fontFamily: 'var(--font-family-mono)', fontWeight: 700 }}>{w.assignedWorkerId}</td>
                      <td><strong>{w.camp.campName}</strong></td>
                      <td>{w.camp.blockNumber}</td>
                      <td>{w.camp.roomNumber}</td>
                      <td><span className="badge badge-purple">{w.camp.bedNumber}</span></td>
                      <td>
                        <span className="badge badge-success">ACTIVE GATE PASS</span>
                      </td>
                      <td style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                        {w.camp.allocationDate || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
