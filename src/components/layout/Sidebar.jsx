import React from 'react';
import {
  Users,
  ShieldCheck,
  FileText,
  Activity,
  BarChart3,
  UserPlus,
  Building2,
  RefreshCw,
  Printer,
  History,
  HardHat,
  Stethoscope,
  Fingerprint,
  Home,
  LogOut,
  UserCog,
  ChevronLeft,
  Sun,
  Moon,
  CreditCard,
  Briefcase,
  ClipboardCheck,
  X,
  Mail
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useWorkers } from '../../context/WorkerContext';
import { ROLES, STAGES } from '../../types/constants';

export const Sidebar = ({
  activeView,
  setActiveView,
  onOpenNewWorkerModal,
  isCollapsed = false,
  onToggleCollapse,
  isMobileOpen = false,
  onCloseMobile
}) => {
  const { currentRole, logout } = useAuth();
  const { theme, toggleTheme, isDark } = useTheme();
  const { workers, refreshWorkers, isSyncing } = useWorkers();

  const activeCount = workers.length;
  const pendingHrReviewCount = workers.filter(w => w.stage === STAGES.HR || w.status === 'PENDING_HR_REVIEW').length;
  const completedCount = workers.filter(w => w.stage === STAGES.COMPLETED).length;
  const inProgressCount = workers.filter(w => w.stage > 0 && w.stage < STAGES.COMPLETED).length;
  const flaggedCount = workers.filter(w => w.stage === STAGES.FLAGGED).length;

  const isAdmin = currentRole === ROLES.ADMIN;
  const isLeadership = currentRole === ROLES.LEADERSHIP;
  const isContractor = currentRole === ROLES.CONTRACTOR;
  const isHR = currentRole === ROLES.HR;
  const isMedical = currentRole === ROLES.MEDICAL;
  const isSafety = currentRole === ROLES.SAFETY;
  const isCWMS = currentRole === ROLES.CWMS;
  const isIT = currentRole === ROLES.IT;
  const isCamp = currentRole === ROLES.CAMP;

  return (
    <aside className={`sidebar ${isCollapsed ? 'collapsed' : ''} ${isMobileOpen ? 'mobile-open open' : ''}`}>
      {/* Clean Executive Brand Header (No squished logos - logos kept exclusively on page header) */}
      <div className="sidebar-brand">
        {isCollapsed ? (
          <button
            id="btn-sidebar-collapse"
            className="sidebar-collapse-btn collapsed-brand-toggle"
            onClick={onToggleCollapse}
            title="Expand Sidebar"
            aria-label="Expand Sidebar"
          >
            <div className="sidebar-brand-emblem-mini">
              <span>LM</span>
            </div>
          </button>
        ) : (
          <div className="sidebar-brand-expanded">
            <div className="sidebar-brand-identity">
              <div className="sidebar-brand-emblem">
                <ShieldCheck size={20} />
              </div>
              <div className="sidebar-brand-titles">
                <h1 className="sidebar-brand-name">LLOYDS</h1>
                <span className="sidebar-brand-desc">Worker Onboarding Portal</span>
              </div>
            </div>

            {onToggleCollapse && (
              <button
                id="btn-sidebar-collapse"
                className="sidebar-collapse-btn"
                onClick={onToggleCollapse}
                title="Collapse Sidebar"
                aria-label="Collapse Sidebar"
              >
                <ChevronLeft size={16} />
              </button>
            )}

            {onCloseMobile && (
              <button
                id="btn-sidebar-mobile-close"
                className="sidebar-collapse-btn sidebar-mobile-close-btn"
                onClick={onCloseMobile}
                title="Close Navigation Menu"
                aria-label="Close Navigation Menu"
              >
                <X size={16} />
              </button>
            )}
          </div>
        )}
      </div>

      <nav className="sidebar-nav">
        {/* ================= LEADERSHIP SPECIFIC NAVIGATION (KPI + REPORTS + AUDIT LOG) ================= */}
        {isLeadership && (
          <>
            <div className="nav-section-title">Executive Boardroom</div>

            <button
              id="nav-leadership-kpi"
              className={`nav-item ${activeView === 'leadership_kpi' ? 'active' : ''}`}
              onClick={() => setActiveView('leadership_kpi')}
              data-tooltip="Executive KPI Overview"
              title={isCollapsed ? "Executive KPI Overview" : undefined}
            >
              <BarChart3 size={18} />
              <span>Executive KPI Overview</span>
            </button>

            <button
              id="nav-reports"
              className={`nav-item ${activeView === 'reports' ? 'active' : ''}`}
              onClick={() => setActiveView('reports')}
              data-tooltip="Executive Reports & Excel"
              title={isCollapsed ? "Executive Reports & Excel" : undefined}
            >
              <FileText size={18} />
              <span>Executive Reports &amp; Excel</span>
            </button>

            <button
              id="nav-audit-trail"
              className={`nav-item ${activeView === 'audit_log' ? 'active' : ''}`}
              onClick={() => setActiveView('audit_log')}
              data-tooltip="System Compliance Audit"
              title={isCollapsed ? "System Compliance Audit" : undefined}
            >
              <History size={18} />
              <span>System Compliance Audit</span>
            </button>
          </>
        )}

        {/* ================= CONTRACTOR SPECIFIC NAVIGATION ================= */}
        {isContractor && (
          <>
            <div className="nav-section-title">Contractor Intake Portal</div>

            <button
              id="nav-contractor-portal"
              className={`nav-item ${activeView === 'contractor_portal' ? 'active' : ''}`}
              onClick={() => setActiveView('contractor_portal')}
              data-tooltip="Submit & Track Candidates"
              title={isCollapsed ? "Submit & Track Candidates" : undefined}
            >
              <Briefcase size={18} />
              <span>Contractor Worker Intake</span>
              {!isCollapsed && pendingHrReviewCount > 0 && (
                <span className="nav-counter">{pendingHrReviewCount}</span>
              )}
            </button>
          </>
        )}

        {/* ================= ADMIN SPECIFIC NAVIGATION ================= */}
        {isAdmin && (
          <>
            <div className="nav-section-title">Executive Governance</div>

            <button
              id="nav-admin-center"
              className={`nav-item ${activeView === 'admin_dashboard' ? 'active' : ''}`}
              onClick={() => setActiveView('admin_dashboard')}
              data-tooltip="Admin Command Center"
              title={isCollapsed ? "Admin Command Center" : undefined}
            >
              <ShieldCheck size={18} />
              <span>Admin Command Center</span>
            </button>

            <button
              id="nav-pipeline"
              className={`nav-item ${activeView === 'pipeline' ? 'active' : ''}`}
              onClick={() => setActiveView('pipeline')}
              data-tooltip={isCollapsed ? `Master Pipeline Roster (${activeCount})` : undefined}
              title={isCollapsed ? `Master Pipeline Roster (${activeCount})` : undefined}
            >
              <Users size={18} />
              <span>Master Pipeline Roster</span>
              {!isCollapsed && <span className="nav-counter">{activeCount}</span>}
            </button>

            <button
              id="nav-hr-review"
              className={`nav-item ${activeView === 'hr_review' ? 'active' : ''}`}
              onClick={() => setActiveView('hr_review')}
              data-tooltip={isCollapsed ? `Contractor Review (${pendingHrReviewCount})` : undefined}
              title={isCollapsed ? `Contractor Review (${pendingHrReviewCount})` : undefined}
            >
              <ClipboardCheck size={18} />
              <span>Contractor Review</span>
              {!isCollapsed && (
                <span className="nav-counter" style={{ backgroundColor: pendingHrReviewCount > 0 ? '#D97706' : undefined, color: pendingHrReviewCount > 0 ? '#FFF' : undefined }}>
                  {pendingHrReviewCount}
                </span>
              )}
            </button>

            <button
              id="nav-dept-dashboards"
              className={`nav-item ${activeView === 'dept_dashboards' ? 'active' : ''}`}
              onClick={() => setActiveView('dept_dashboards')}
              data-tooltip="All Department Dashboards"
              title={isCollapsed ? "All Department Dashboards" : undefined}
            >
              <Building2 size={18} />
              <span>All Department Dashboards</span>
            </button>

            <div className="nav-section-title">Reports, Security & Staff</div>

            <button
              id="nav-user-mgmt"
              className={`nav-item ${activeView === 'user_management' ? 'active' : ''}`}
              onClick={() => setActiveView('user_management')}
              data-tooltip="Staff, Roles & Enterprise SSO"
              title={isCollapsed ? "Staff, Roles & Enterprise SSO" : undefined}
            >
              <UserCog size={18} />
              <span>Staff, Roles &amp; SSO</span>
            </button>

            <button
              id="nav-reports"
              className={`nav-item ${activeView === 'reports' ? 'active' : ''}`}
              onClick={() => setActiveView('reports')}
              data-tooltip="Executive Reports & Excel"
              title={isCollapsed ? "Executive Reports & Excel" : undefined}
            >
              <BarChart3 size={18} />
              <span>Executive Reports & Excel</span>
            </button>

            <button
              id="nav-email-reports"
              className={`nav-item ${activeView === 'email_reports' ? 'active' : ''}`}
              onClick={() => setActiveView('email_reports')}
              data-tooltip="Daily Email Reports"
              title={isCollapsed ? "Daily Email Reports" : undefined}
            >
              <Mail size={18} />
              <span>Daily Email Reports</span>
            </button>

            <button
              id="nav-admin-id-cards"
              className={`nav-item ${activeView === 'id_card' ? 'active' : ''}`}
              onClick={() => setActiveView('id_card')}
              data-tooltip="Generate Gate Pass ID Cards"
              title={isCollapsed ? "Generate Gate Pass ID Cards" : undefined}
            >
              <CreditCard size={18} />
              <span>Gate Pass ID Cards</span>
            </button>

            <button
              id="nav-audit-trail"
              className={`nav-item ${activeView === 'audit_log' ? 'active' : ''}`}
              onClick={() => setActiveView('audit_log')}
              data-tooltip="System Compliance Audit"
              title={isCollapsed ? "System Compliance Audit" : undefined}
            >
              <History size={18} />
              <span>System Compliance Audit</span>
            </button>

            <div className="nav-section-title">Master Data</div>

            <button
              id="nav-contractors"
              className={`nav-item ${activeView === 'contractors' ? 'active' : ''}`}
              onClick={() => setActiveView('contractors')}
              data-tooltip="Contractor Master Register"
              title={isCollapsed ? "Contractor Master Register" : undefined}
            >
              <Briefcase size={18} />
              <span>Contractor &amp; Masters</span>
              {!isCollapsed && <span className="nav-counter" style={{ backgroundColor: 'var(--brand-primary)', color: '#FFF' }}>CONFIG</span>}
            </button>
          </>
        )}

        {/* ================= HR SPECIFIC NAVIGATION ================= */}
        {isHR && (
          <>
            <div className="nav-section-title">HR Operations (Step 1)</div>

            <button
              id="nav-pipeline"
              className={`nav-item ${activeView === 'pipeline' ? 'active' : ''}`}
              onClick={() => setActiveView('pipeline')}
              data-tooltip={isCollapsed ? `Worker Pipeline (${activeCount})` : undefined}
              title={isCollapsed ? `Worker Pipeline (${activeCount})` : undefined}
            >
              <Users size={18} />
              <span>Worker Pipeline</span>
              {!isCollapsed && <span className="nav-counter">{activeCount}</span>}
            </button>

            <button
              id="nav-new-worker"
              className={`nav-item ${activeView === 'register_worker' ? 'active' : ''}`}
              style={activeView === 'register_worker' ? undefined : { color: '#FDE68A', fontWeight: 700 }}
              onClick={onOpenNewWorkerModal}
              data-tooltip="Register Worker (Step 1)"
              title={isCollapsed ? "Register Worker (Step 1)" : undefined}
              aria-label="Register Worker (Step 1)"
            >
              <UserPlus size={18} />
              <span>+ Register Worker (Step 1)</span>
            </button>

            <button
              id="nav-hr-review"
              className={`nav-item ${activeView === 'hr_review' ? 'active' : ''}`}
              onClick={() => setActiveView('hr_review')}
              data-tooltip={isCollapsed ? `Contractor Review (${pendingHrReviewCount})` : undefined}
              title={isCollapsed ? `Contractor Review (${pendingHrReviewCount})` : undefined}
            >
              <ClipboardCheck size={18} />
              <span>Contractor Review</span>
              {!isCollapsed && (
                <span className="nav-counter" style={{ backgroundColor: pendingHrReviewCount > 0 ? '#D97706' : undefined, color: pendingHrReviewCount > 0 ? '#FFF' : undefined }}>
                  {pendingHrReviewCount}
                </span>
              )}
            </button>

            <button
              id="nav-dept-dashboards"
              className={`nav-item ${activeView === 'dept_dashboards' ? 'active' : ''}`}
              onClick={() => setActiveView('dept_dashboards')}
              data-tooltip="HR Department Dashboard"
              title={isCollapsed ? "HR Department Dashboard" : undefined}
            >
              <Building2 size={18} />
              <span>HR Department Dashboard</span>
            </button>

            <button
              id="nav-reports"
              className={`nav-item ${activeView === 'reports' ? 'active' : ''}`}
              onClick={() => setActiveView('reports')}
              data-tooltip="HR Reports & Export"
              title={isCollapsed ? "HR Reports & Export" : undefined}
            >
              <FileText size={18} />
              <span>HR Reports &amp; Export</span>
            </button>

            <button
              id="nav-hr-id-cards"
              className={`nav-item ${activeView === 'id_card' ? 'active' : ''}`}
              onClick={() => setActiveView('id_card')}
              data-tooltip="Gate Pass ID Cards"
              title={isCollapsed ? "Gate Pass ID Cards" : undefined}
            >
              <CreditCard size={18} />
              <span>Gate Pass ID Cards</span>
            </button>
          </>
        )}

        {/* ================= MEDICAL SPECIFIC NAVIGATION ================= */}
        {isMedical && (
          <>
            <div className="nav-section-title">Medical Health (Step 2)</div>

            <button
              id="nav-pipeline"
              className={`nav-item ${activeView === 'pipeline' ? 'active' : ''}`}
              onClick={() => setActiveView('pipeline')}
              data-tooltip={isCollapsed ? `Medical Screening Queue (${workers.filter(w => w.stage === STAGES.MEDICAL).length})` : undefined}
              title={isCollapsed ? `Medical Screening Queue (${workers.filter(w => w.stage === STAGES.MEDICAL).length})` : undefined}
            >
              <Stethoscope size={18} />
              <span>Medical Screening Queue</span>
              {!isCollapsed && (
                <span className="nav-counter">
                  {workers.filter(w => w.stage === STAGES.MEDICAL).length}
                </span>
              )}
            </button>

            <button
              id="nav-dept-dashboards"
              className={`nav-item ${activeView === 'dept_dashboards' ? 'active' : ''}`}
              onClick={() => setActiveView('dept_dashboards')}
              data-tooltip="Medical Vitals Dashboard"
              title={isCollapsed ? "Medical Vitals Dashboard" : undefined}
            >
              <Activity size={18} />
              <span>Medical Vitals Dashboard</span>
            </button>

            <button
              id="nav-reports"
              className={`nav-item ${activeView === 'reports' ? 'active' : ''}`}
              onClick={() => setActiveView('reports')}
              data-tooltip="Medical Reports & Export"
              title={isCollapsed ? "Medical Reports & Export" : undefined}
            >
              <FileText size={18} />
              <span>Medical Reports &amp; Export</span>
            </button>
          </>
        )}

        {/* ================= SAFETY SPECIFIC NAVIGATION ================= */}
        {isSafety && (
          <>
            <div className="nav-section-title">EHS Safety Induction (Step 3)</div>

            <button
              id="nav-pipeline"
              className={`nav-item ${activeView === 'pipeline' ? 'active' : ''}`}
              onClick={() => setActiveView('pipeline')}
              data-tooltip={isCollapsed ? `Safety Induction Queue (${workers.filter(w => w.stage === STAGES.SAFETY).length})` : undefined}
              title={isCollapsed ? `Safety Induction Queue (${workers.filter(w => w.stage === STAGES.SAFETY).length})` : undefined}
            >
              <HardHat size={18} />
              <span>Safety Induction Queue</span>
              {!isCollapsed && (
                <span className="nav-counter">
                  {workers.filter(w => w.stage === STAGES.SAFETY).length}
                </span>
              )}
            </button>

            <button
              id="nav-dept-dashboards"
              className={`nav-item ${activeView === 'dept_dashboards' ? 'active' : ''}`}
              onClick={() => setActiveView('dept_dashboards')}
              data-tooltip="PPE Equipment Ledger"
              title={isCollapsed ? "PPE Equipment Ledger" : undefined}
            >
              <ShieldCheck size={18} />
              <span>PPE Equipment Ledger</span>
            </button>

            <button
              id="nav-reports"
              className={`nav-item ${activeView === 'reports' ? 'active' : ''}`}
              onClick={() => setActiveView('reports')}
              data-tooltip="EHS Safety Reports & Export"
              title={isCollapsed ? "EHS Safety Reports & Export" : undefined}
            >
              <FileText size={18} />
              <span>EHS Reports &amp; Export</span>
            </button>
          </>
        )}

        {/* ================= CWMS DATA SPECIFIC NAVIGATION ================= */}
        {isCWMS && (
          <>
            <div className="nav-section-title">CWMS Data Entry (Step 4)</div>

            <button
              id="nav-pipeline"
              className={`nav-item ${activeView === 'pipeline' ? 'active' : ''}`}
              onClick={() => setActiveView('pipeline')}
              data-tooltip={isCollapsed ? `CWMS Data Queue (${workers.filter(w => w.stage === STAGES.CWMS).length})` : undefined}
              title={isCollapsed ? `CWMS Data Queue (${workers.filter(w => w.stage === STAGES.CWMS).length})` : undefined}
            >
              <Building2 size={18} />
              <span>CWMS Data Queue</span>
              {!isCollapsed && (
                <span className="nav-counter">
                  {workers.filter(w => w.stage === STAGES.CWMS).length}
                </span>
              )}
            </button>

            <button
              id="nav-dept-dashboards"
              className={`nav-item ${activeView === 'dept_dashboards' ? 'active' : ''}`}
              onClick={() => setActiveView('dept_dashboards')}
              data-tooltip="CWMS Master Overview"
              title={isCollapsed ? "CWMS Master Overview" : undefined}
            >
              <Activity size={18} />
              <span>CWMS Master Overview</span>
            </button>

            <button
              id="nav-reports"
              className={`nav-item ${activeView === 'reports' ? 'active' : ''}`}
              onClick={() => setActiveView('reports')}
              data-tooltip="CWMS Reports & Excel"
              title={isCollapsed ? "CWMS Reports & Excel" : undefined}
            >
              <FileText size={18} />
              <span>CWMS Reports &amp; Excel</span>
            </button>
          </>
        )}

        {/* ================= IT SPECIFIC NAVIGATION ================= */}
        {isIT && (
          <>
            <div className="nav-section-title">IT Biometrics (Step 5)</div>

            <button
              id="nav-pipeline"
              className={`nav-item ${activeView === 'pipeline' ? 'active' : ''}`}
              onClick={() => setActiveView('pipeline')}
              data-tooltip={isCollapsed ? `IT Enrollment Queue (${workers.filter(w => w.stage === STAGES.IT).length})` : undefined}
              title={isCollapsed ? `IT Enrollment Queue (${workers.filter(w => w.stage === STAGES.IT).length})` : undefined}
            >
              <Fingerprint size={18} />
              <span>IT Enrollment Queue</span>
              {!isCollapsed && (
                <span className="nav-counter">
                  {workers.filter(w => w.stage === STAGES.IT).length}
                </span>
              )}
            </button>

            <button
              id="nav-dept-dashboards"
              className={`nav-item ${activeView === 'dept_dashboards' ? 'active' : ''}`}
              onClick={() => setActiveView('dept_dashboards')}
              data-tooltip="IT Systems & CWMS Sync"
              title={isCollapsed ? "IT Systems & CWMS Sync" : undefined}
            >
              <Activity size={18} />
              <span>IT Systems & CWMS Sync</span>
            </button>

            <button
              id="nav-reports"
              className={`nav-item ${activeView === 'reports' ? 'active' : ''}`}
              onClick={() => setActiveView('reports')}
              data-tooltip="IT Reports & Export"
              title={isCollapsed ? "IT Reports & Export" : undefined}
            >
              <FileText size={18} />
              <span>IT Reports &amp; Export</span>
            </button>
          </>
        )}

        {/* ================= CAMP SPECIFIC NAVIGATION ================= */}
        {isCamp && (
          <>
            <div className="nav-section-title">Camp Housing (Step 6)</div>

            <button
              id="nav-pipeline"
              className={`nav-item ${activeView === 'pipeline' ? 'active' : ''}`}
              onClick={() => setActiveView('pipeline')}
              data-tooltip={isCollapsed ? `Accommodation Queue (${workers.filter(w => w.stage === STAGES.CAMP).length})` : undefined}
              title={isCollapsed ? `Accommodation Queue (${workers.filter(w => w.stage === STAGES.CAMP).length})` : undefined}
            >
              <Home size={18} />
              <span>Accommodation Queue</span>
              {!isCollapsed && (
                <span className="nav-counter">
                  {workers.filter(w => w.stage === STAGES.CAMP).length}
                </span>
              )}
            </button>

            <button
              id="nav-dept-dashboards"
              className={`nav-item ${activeView === 'dept_dashboards' ? 'active' : ''}`}
              onClick={() => setActiveView('dept_dashboards')}
              data-tooltip="Gondwana Bed Capacity"
              title={isCollapsed ? "Gondwana Bed Capacity" : undefined}
            >
              <Building2 size={18} />
              <span>Gondwana Bed Capacity</span>
            </button>

            <button
              id="nav-reports"
              className={`nav-item ${activeView === 'reports' ? 'active' : ''}`}
              onClick={() => setActiveView('reports')}
              data-tooltip="Camp Reports & Export"
              title={isCollapsed ? "Camp Reports & Export" : undefined}
            >
              <FileText size={18} />
              <span>Camp Reports &amp; Export</span>
            </button>
          </>
        )}

        {/* Footer info, Theme Toggle & Session Controls */}
        <div style={{ marginTop: 'auto', paddingTop: '1.25rem' }}>
          {/* Stats Box (Hidden when collapsed) */}
          <div className="sidebar-stat-box" style={{
            backgroundColor: 'rgba(255, 255, 255, 0.05)',
            borderRadius: '8px',
            padding: '0.85rem',
            marginBottom: '0.65rem'
          }}>
            <div style={{ fontSize: '0.7rem', color: '#94A3B8', fontWeight: 600, marginBottom: '0.4rem' }}>
              SITE GATE STATS
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', marginBottom: '0.2rem' }}>
              <span style={{ color: '#CBD5E1' }}>Active Gate Pass:</span>
              <span style={{ color: '#34D399', fontWeight: 700 }}>{completedCount}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem' }}>
              <span style={{ color: '#CBD5E1' }}>Medical Flagged:</span>
              <span style={{ color: '#F87171', fontWeight: 700 }}>{flaggedCount}</span>
            </div>
          </div>

          {/* Theme Mode Toggle (Day / Night) */}
          <button
            id="btn-sidebar-theme-toggle"
            type="button"
            className="sidebar-theme-btn"
            onClick={toggleTheme}
            data-tooltip={isCollapsed ? (isDark ? 'Day Mode' : 'Night Mode') : undefined}
            title={isDark ? "Switch to Day Mode (Light)" : "Switch to Night Mode (Dark)"}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.45rem',
              fontSize: '0.725rem',
              color: isDark ? '#F59E0B' : '#CBD5E1',
              width: '100%',
              padding: '0.5rem',
              borderRadius: '6px',
              border: '1px solid rgba(255,255,255,0.12)',
              marginBottom: '0.5rem',
              backgroundColor: isDark ? 'rgba(245, 158, 11, 0.12)' : 'rgba(255,255,255,0.06)',
              cursor: 'pointer'
            }}
          >
            {isDark ? <Sun size={15} color="#F59E0B" /> : <Moon size={15} color="#CBD5E1" />}
            {!isCollapsed && (
              <span style={{ fontWeight: 600 }}>{isDark ? 'Day Mode (Light)' : 'Night Mode (Dark)'}</span>
            )}
          </button>

          {/* Sync & Logout Buttons */}
          <div style={{ display: 'flex', gap: '0.5rem', flexDirection: isCollapsed ? 'column' : 'row' }}>
            <button
              onClick={() => refreshWorkers && refreshWorkers(false, true)}
              disabled={isSyncing}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.4rem',
                fontSize: '0.725rem',
                color: '#94A3B8',
                flex: 1,
                padding: '0.45rem',
                borderRadius: '6px',
                border: '1px solid rgba(255,255,255,0.1)'
              }}
              title="Synchronize live worker records from database"
            >
              <RefreshCw size={13} style={{ animation: isSyncing ? 'spin 1s linear infinite' : 'none' }} />
              {!isCollapsed && <span>{isSyncing ? 'Syncing...' : 'Sync DB'}</span>}
            </button>

            <button
              onClick={logout}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.4rem',
                fontSize: '0.725rem',
                color: '#F87171',
                padding: '0.45rem 0.65rem',
                borderRadius: '6px',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                backgroundColor: 'rgba(239, 68, 68, 0.1)'
              }}
              title="Sign out of current department session"
            >
              <LogOut size={13} />
              {!isCollapsed && <span>Logout</span>}
            </button>
          </div>
        </div>
      </nav>
    </aside>
  );
};
