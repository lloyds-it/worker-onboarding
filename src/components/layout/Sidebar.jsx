import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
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
  Mail,
  UploadCloud,
  ArrowLeftRight,
  Camera
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useWorkers } from '../../context/WorkerContext';
import { ROLES, STAGES } from '../../types/constants';

const SidebarNavItem = ({
  id,
  active,
  onClick,
  icon: Icon,
  label,
  tooltip,
  counter,
  counterStyle,
  isCollapsed,
  onShowTooltip,
  onHideTooltip,
  style,
  ariaLabel
}) => {
  const tipText = tooltip || label;
  const showTip = (e) => {
    if (!isCollapsed || !tipText) return;
    const rect = e.currentTarget.getBoundingClientRect();
    onShowTooltip({
      text: tipText,
      top: rect.top + rect.height / 2,
      left: rect.right + 12
    });
  };

  return (
    <button
      id={id}
      type="button"
      className={`nav-item ${active ? 'active' : ''}`}
      onClick={(e) => {
        onHideTooltip();
        onClick(e);
      }}
      onMouseEnter={showTip}
      onMouseLeave={onHideTooltip}
      onFocus={showTip}
      onBlur={onHideTooltip}
      aria-current={active ? 'page' : undefined}
      aria-label={ariaLabel || label}
      title={isCollapsed ? tipText : undefined}
      style={style}
    >
      <Icon size={18} aria-hidden="true" />
      <span>{label}</span>
      {!isCollapsed && counter !== undefined && counter !== null && (
        <span className="nav-counter" style={counterStyle}>
          {counter}
        </span>
      )}
    </button>
  );
};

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
  const { toggleTheme, isDark } = useTheme();
  const { workers, refreshWorkers, isSyncing } = useWorkers();
  const [tooltipState, setTooltipState] = useState(null);

  useEffect(() => {
    if (!isCollapsed) {
      setTooltipState(null);
    }
  }, [isCollapsed]);

  const activeCount = workers.length;
  const pendingHrReviewCount = workers.filter(w => w.stage === STAGES.HR || w.status === 'PENDING_HR_REVIEW').length;
  const completedCount = workers.filter(w => w.stage === STAGES.COMPLETED).length;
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

  const navProps = (id, view, icon, label, extra = {}) => ({
    id,
    active: activeView === view,
    onClick: () => setActiveView(view),
    icon,
    label,
    isCollapsed,
    onShowTooltip: setTooltipState,
    onHideTooltip: () => setTooltipState(null),
    ...extra
  });

  return (
    <aside
      aria-label="Primary Sidebar Navigation"
      className={`sidebar ${isCollapsed ? 'collapsed' : ''} ${isMobileOpen ? 'mobile-open open' : ''}`}
    >
      {/* Clean Executive Brand Header (No squished logos - logos kept exclusively on page header) */}
      <div className="sidebar-brand">
        {isCollapsed ? (
          <button
            id="btn-sidebar-collapse"
            type="button"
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
                <ShieldCheck size={20} aria-hidden="true" />
              </div>
              <div className="sidebar-brand-titles">
                <h1 className="sidebar-brand-name">LLOYDS</h1>
                <span className="sidebar-brand-desc">Worker Onboarding Portal</span>
              </div>
            </div>

            {onToggleCollapse && (
              <button
                id="btn-sidebar-collapse"
                type="button"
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
                type="button"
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

      <nav className="sidebar-nav" onScroll={() => setTooltipState(null)}>
        {/* ================= LEADERSHIP SPECIFIC NAVIGATION (KPI + REPORTS + AUDIT LOG) ================= */}
        {isLeadership && (
          <>
            <div className="nav-section-title">Executive Boardroom</div>
            <SidebarNavItem {...navProps('nav-leadership-kpi', 'leadership_kpi', BarChart3, 'Executive KPI Overview')} />
            <SidebarNavItem {...navProps('nav-reports', 'reports', FileText, 'Executive Reports & Excel')} />
            <SidebarNavItem {...navProps('nav-audit-trail', 'audit_log', History, 'System Compliance Audit')} />
          </>
        )}

        {/* ================= CONTRACTOR SPECIFIC NAVIGATION ================= */}
        {isContractor && (
          <>
            <div className="nav-section-title">Contractor Intake Portal</div>
            <SidebarNavItem
              {...navProps('nav-contractor-portal', 'contractor_portal', Briefcase, 'Contractor Worker Intake', {
                tooltip: 'Submit & Track Candidates',
                counter: pendingHrReviewCount > 0 ? pendingHrReviewCount : null
              })}
            />
          </>
        )}

        {/* ================= ADMIN SPECIFIC NAVIGATION ================= */}
        {isAdmin && (
          <>
            <div className="nav-section-title">Executive Governance</div>
            <SidebarNavItem {...navProps('nav-admin-center', 'admin_dashboard', ShieldCheck, 'Admin Command Center')} />
            <SidebarNavItem
              {...navProps('nav-pipeline', 'pipeline', Users, 'Master Pipeline Roster', {
                tooltip: `Master Pipeline Roster (${activeCount})`,
                counter: activeCount
              })}
            />
            <SidebarNavItem
              {...navProps('nav-hr-review', 'hr_review', ClipboardCheck, 'Contractor Review', {
                tooltip: `Contractor Review (${pendingHrReviewCount})`,
                counter: pendingHrReviewCount,
                counterStyle: pendingHrReviewCount > 0 ? { backgroundColor: '#D97706', color: '#FFF' } : undefined
              })}
            />
            <SidebarNavItem {...navProps('nav-dept-dashboards', 'dept_dashboards', Building2, 'All Department Dashboards')} />

            <div className="nav-section-title">Reports, Security &amp; Staff</div>
            <SidebarNavItem {...navProps('nav-user-mgmt', 'user_management', UserCog, 'Staff, Roles & SSO', { tooltip: 'Staff, Roles & Enterprise SSO' })} />
            <SidebarNavItem {...navProps('nav-reports', 'reports', BarChart3, 'Executive Reports & Excel')} />
            <SidebarNavItem {...navProps('nav-email-reports', 'email_reports', Mail, 'Daily Email Reports')} />
            <SidebarNavItem {...navProps('nav-cwms-push', 'cwms_push', UploadCloud, 'CWMS Push & API Logs')} />
            <SidebarNavItem {...navProps('nav-admin-transfer', 'worker_transfer', ArrowLeftRight, 'Worker Transfer', { tooltip: 'Contractor Transfer & History' })} />
            <SidebarNavItem {...navProps('nav-admin-hr-photos', 'hr_photos', Camera, 'Bulk Photos Download', { tooltip: 'Multiple Photos & Aadhaar ZIP' })} />
            <SidebarNavItem {...navProps('nav-admin-id-cards', 'id_card', CreditCard, 'Gate Pass ID Cards', { tooltip: 'Generate Gate Pass ID Cards' })} />
            <SidebarNavItem {...navProps('nav-audit-trail', 'audit_log', History, 'System Compliance Audit')} />

            <div className="nav-section-title">Master Data</div>
            <SidebarNavItem
              {...navProps('nav-contractors', 'contractors', Briefcase, 'Contractor & Masters', {
                tooltip: 'Contractor Master Register',
                counter: 'CONFIG',
                counterStyle: { backgroundColor: 'var(--brand-primary)', color: '#FFF' }
              })}
            />
          </>
        )}

        {/* ================= HR SPECIFIC NAVIGATION ================= */}
        {isHR && (
          <>
            <div className="nav-section-title">HR Operations (Step 1)</div>
            <SidebarNavItem
              {...navProps('nav-pipeline', 'pipeline', Users, 'Worker Pipeline', {
                tooltip: `Worker Pipeline (${activeCount})`,
                counter: activeCount
              })}
            />
            <SidebarNavItem
              id="nav-new-worker"
              active={activeView === 'register_worker'}
              onClick={onOpenNewWorkerModal}
              icon={UserPlus}
              label="+ Register Worker (Step 1)"
              tooltip="Register Worker (Step 1)"
              ariaLabel="Register Worker (Step 1)"
              isCollapsed={isCollapsed}
              onShowTooltip={setTooltipState}
              onHideTooltip={() => setTooltipState(null)}
              style={activeView === 'register_worker' ? undefined : { color: '#FDE68A', fontWeight: 700 }}
            />
            <SidebarNavItem
              {...navProps('nav-hr-review', 'hr_review', ClipboardCheck, 'Contractor Review', {
                tooltip: `Contractor Review (${pendingHrReviewCount})`,
                counter: pendingHrReviewCount,
                counterStyle: pendingHrReviewCount > 0 ? { backgroundColor: '#D97706', color: '#FFF' } : undefined
              })}
            />
            <SidebarNavItem {...navProps('nav-dept-dashboards', 'dept_dashboards', Building2, 'HR Department Dashboard')} />
            <SidebarNavItem {...navProps('nav-reports', 'reports', FileText, 'HR Reports & Export')} />
            <SidebarNavItem {...navProps('nav-hr-transfer', 'worker_transfer', ArrowLeftRight, 'Worker Transfer', { tooltip: 'Contractor Transfer & History' })} />
            <SidebarNavItem {...navProps('nav-hr-photos', 'hr_photos', Camera, 'Bulk Photos Download', { tooltip: 'Multiple Photos & Aadhaar ZIP' })} />
            <SidebarNavItem {...navProps('nav-hr-id-cards', 'id_card', CreditCard, 'Gate Pass ID Cards')} />
          </>
        )}

        {/* ================= MEDICAL SPECIFIC NAVIGATION ================= */}
        {isMedical && (
          <>
            <div className="nav-section-title">Medical Health (Step 2)</div>
            <SidebarNavItem
              {...navProps('nav-pipeline', 'pipeline', Stethoscope, 'Medical Screening Queue', {
                tooltip: `Medical Screening Queue (${workers.filter(w => w.stage === STAGES.MEDICAL).length})`,
                counter: workers.filter(w => w.stage === STAGES.MEDICAL).length
              })}
            />
            <SidebarNavItem {...navProps('nav-dept-dashboards', 'dept_dashboards', Activity, 'Medical Vitals Dashboard')} />
            <SidebarNavItem {...navProps('nav-reports', 'reports', FileText, 'Medical Reports & Export')} />
          </>
        )}

        {/* ================= SAFETY SPECIFIC NAVIGATION ================= */}
        {isSafety && (
          <>
            <div className="nav-section-title">EHS Safety Induction (Step 3)</div>
            <SidebarNavItem
              {...navProps('nav-pipeline', 'pipeline', HardHat, 'Safety Induction Queue', {
                tooltip: `Safety Induction Queue (${workers.filter(w => w.stage === STAGES.SAFETY).length})`,
                counter: workers.filter(w => w.stage === STAGES.SAFETY).length
              })}
            />
            <SidebarNavItem {...navProps('nav-dept-dashboards', 'dept_dashboards', ShieldCheck, 'PPE Equipment Ledger')} />
            <SidebarNavItem {...navProps('nav-reports', 'reports', FileText, 'EHS Reports & Export', { tooltip: 'EHS Safety Reports & Export' })} />
          </>
        )}

        {/* ================= CWMS DATA SPECIFIC NAVIGATION ================= */}
        {isCWMS && (
          <>
            <div className="nav-section-title">CWMS Data Entry (Step 4)</div>
            <SidebarNavItem
              {...navProps('nav-pipeline', 'pipeline', Building2, 'CWMS Data Queue', {
                tooltip: `CWMS Data Queue (${workers.filter(w => w.stage === STAGES.CWMS).length})`,
                counter: workers.filter(w => w.stage === STAGES.CWMS).length
              })}
            />
            <SidebarNavItem {...navProps('nav-dept-dashboards', 'dept_dashboards', Activity, 'CWMS Master Overview')} />
            <SidebarNavItem {...navProps('nav-reports', 'reports', FileText, 'CWMS Reports & Excel')} />
          </>
        )}

        {/* ================= IT SPECIFIC NAVIGATION ================= */}
        {isIT && (
          <>
            <div className="nav-section-title">IT Biometrics (Step 5)</div>
            <SidebarNavItem
              {...navProps('nav-pipeline', 'pipeline', Fingerprint, 'IT Enrollment Queue', {
                tooltip: `IT Enrollment Queue (${workers.filter(w => w.stage === STAGES.IT).length})`,
                counter: workers.filter(w => w.stage === STAGES.IT).length
              })}
            />
            <SidebarNavItem
              {...navProps('nav-cwms-push', 'cwms_push', UploadCloud, 'CWMS Batch Push & Logs', {
                tooltip: 'Sequential CWMS Push & Saved API Logs',
                counter: workers.filter(w => w.stage >= STAGES.IT && w.stage !== STAGES.FLAGGED && !w.it?.cwmsRegistered && w.it?.cwmsSyncStatus !== 'SYNCED').length || null
              })}
            />
            <SidebarNavItem {...navProps('nav-dept-dashboards', 'dept_dashboards', Activity, 'IT Systems & CWMS Sync')} />
            <SidebarNavItem {...navProps('nav-reports', 'reports', FileText, 'IT Reports & Export')} />
          </>
        )}

        {/* ================= CAMP SPECIFIC NAVIGATION ================= */}
        {isCamp && (
          <>
            <div className="nav-section-title">Camp Housing (Step 6)</div>
            <SidebarNavItem
              {...navProps('nav-pipeline', 'pipeline', Home, 'Accommodation Queue', {
                tooltip: `Accommodation Queue (${workers.filter(w => w.stage === STAGES.CAMP).length})`,
                counter: workers.filter(w => w.stage === STAGES.CAMP).length
              })}
            />
            <SidebarNavItem {...navProps('nav-dept-dashboards', 'dept_dashboards', Building2, 'Gondwana Bed Capacity')} />
            <SidebarNavItem {...navProps('nav-reports', 'reports', FileText, 'Camp Reports & Export')} />
          </>
        )}

        {/* Footer info, Theme Toggle & Session Controls */}
        <div className="sidebar-footer">
          {/* Stats Box (Hidden when collapsed) */}
          <div className="sidebar-stat-box" style={{
            backgroundColor: 'rgba(255, 255, 255, 0.05)',
            borderRadius: '8px',
            padding: '0.85rem',
            marginBottom: '0.25rem'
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
            onMouseEnter={(e) => {
              if (!isCollapsed) return;
              const rect = e.currentTarget.getBoundingClientRect();
              setTooltipState({
                text: isDark ? 'Day Mode' : 'Night Mode',
                top: rect.top + rect.height / 2,
                left: rect.right + 12
              });
            }}
            onMouseLeave={() => setTooltipState(null)}
            onFocus={(e) => {
              if (!isCollapsed) return;
              const rect = e.currentTarget.getBoundingClientRect();
              setTooltipState({
                text: isDark ? 'Day Mode' : 'Night Mode',
                top: rect.top + rect.height / 2,
                left: rect.right + 12
              });
            }}
            onBlur={() => setTooltipState(null)}
            aria-label={isDark ? 'Switch to Day Mode' : 'Switch to Night Mode'}
            title={isDark ? "Switch to Day Mode (Light)" : "Switch to Night Mode (Dark)"}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.45rem',
              fontSize: '0.725rem',
              color: isDark ? '#F59E0B' : '#CBD5E1',
              width: '100%',
              minHeight: '36px',
              padding: '0.5rem',
              borderRadius: '6px',
              border: '1px solid rgba(255,255,255,0.12)',
              backgroundColor: isDark ? 'rgba(245, 158, 11, 0.12)' : 'rgba(255,255,255,0.06)',
              cursor: 'pointer'
            }}
          >
            {isDark ? <Sun size={15} color="#F59E0B" aria-hidden="true" /> : <Moon size={15} color="#CBD5E1" aria-hidden="true" />}
            {!isCollapsed && (
              <span style={{ fontWeight: 600 }}>{isDark ? 'Day Mode (Light)' : 'Night Mode (Dark)'}</span>
            )}
          </button>

          {/* Sync & Logout Buttons */}
          <div style={{ display: 'flex', gap: '0.5rem', flexDirection: isCollapsed ? 'column' : 'row' }}>
            <button
              type="button"
              onClick={() => refreshWorkers && refreshWorkers(false, true)}
              disabled={isSyncing}
              aria-label="Synchronize live worker records from database"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.4rem',
                fontSize: '0.725rem',
                color: '#CBD5E1',
                flex: 1,
                minHeight: '36px',
                padding: '0.45rem',
                borderRadius: '6px',
                border: '1px solid rgba(255,255,255,0.12)'
              }}
              title="Synchronize live worker records from database"
            >
              <RefreshCw size={13} style={{ animation: isSyncing ? 'spin 1s linear infinite' : 'none' }} aria-hidden="true" />
              {!isCollapsed && <span>{isSyncing ? 'Syncing...' : 'Sync DB'}</span>}
            </button>

            <button
              type="button"
              onClick={logout}
              aria-label="Sign out of current department session"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.4rem',
                fontSize: '0.725rem',
                color: '#F87171',
                minHeight: '36px',
                padding: '0.45rem 0.65rem',
                borderRadius: '6px',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                backgroundColor: 'rgba(239, 68, 68, 0.1)'
              }}
              title="Sign out of current department session"
            >
              <LogOut size={13} aria-hidden="true" />
              {!isCollapsed && <span>Logout</span>}
            </button>
          </div>
        </div>
      </nav>

      {isCollapsed && tooltipState && typeof document !== 'undefined' && createPortal(
        <div
          role="tooltip"
          className="sidebar-portal-tooltip"
          style={{ top: `${tooltipState.top}px`, left: `${tooltipState.left}px` }}
        >
          {tooltipState.text}
        </div>,
        document.body
      )}
    </aside>
  );
};
