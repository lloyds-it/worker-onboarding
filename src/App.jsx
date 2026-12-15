import React, { useState, useEffect, lazy, Suspense } from 'react';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { WorkerProvider, useWorkers } from './context/WorkerContext';
import { LoginPage } from './components/auth/LoginPage';
import { Header } from './components/layout/Header';
import { Sidebar } from './components/layout/Sidebar';
import { PipelineOverview } from './components/dashboard/PipelineOverview';
import { StageKPICards } from './components/dashboard/StageKPICards';
import { WorkerTable } from './components/dashboard/WorkerTable';
import { AdminDashboard } from './components/admin/AdminDashboard';
import { Toast } from './components/common/Toast';
import { ROLES, ROLE_LABELS, STAGES } from './types/constants';
import { getWorkerEmployeeIds } from './services/workerSearchUtils';

// Lazily-loaded views for zero-latency initial bundle
const DepartmentDashboards = lazy(() => import('./components/admin/DepartmentDashboards').then(m => ({ default: m.DepartmentDashboards })));
const ReportsCenter = lazy(() => import('./components/admin/ReportsCenter').then(m => ({ default: m.ReportsCenter })));
const AuditLogViewer = lazy(() => import('./components/admin/AuditLogViewer').then(m => ({ default: m.AuditLogViewer })));
const PrintableInductionDoc = lazy(() => import('./components/induction/PrintableInductionDoc').then(m => ({ default: m.PrintableInductionDoc })));
const DedicatedStageProcessPage = lazy(() => import('./components/stages/DedicatedStageProcessPage').then(m => ({ default: m.DedicatedStageProcessPage })));
const DedicatedRegistrationPage = lazy(() => import('./components/stages/DedicatedRegistrationPage').then(m => ({ default: m.DedicatedRegistrationPage })));
const ContractorPortalPage = lazy(() => import('./components/stages/ContractorPortalPage').then(m => ({ default: m.ContractorPortalPage })));
const ContractorReviewPage = lazy(() => import('./components/stages/ContractorReviewPage').then(m => ({ default: m.ContractorReviewPage })));
const AdminOverrideModal = lazy(() => import('./components/admin/AdminOverrideModal').then(m => ({ default: m.AdminOverrideModal })));
const UserManagement = lazy(() => import('./components/admin/UserManagement').then(m => ({ default: m.UserManagement })));
const TemporaryGatePassIdCard = lazy(() => import('./components/induction/TemporaryGatePassIdCard').then(m => ({ default: m.default || m.TemporaryGatePassIdCard })));
const ContractorMaster = lazy(() => import('./components/admin/ContractorMaster').then(m => ({ default: m.ContractorMaster })));
const EmailNotificationsCenter = lazy(() => import('./components/admin/EmailNotificationsCenter').then(m => ({ default: m.EmailNotificationsCenter })));
const CwmsPushCenter = lazy(() => import('./components/stages/CwmsPushCenter').then(m => ({ default: m.CwmsPushCenter })));
const WorkerTransferPage = lazy(() => import('./components/stages/WorkerTransferPage').then(m => ({ default: m.WorkerTransferPage })));
const HrPhotoDownloadsPage = lazy(() => import('./components/stages/HrPhotoDownloadsPage').then(m => ({ default: m.HrPhotoDownloadsPage })));

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidCatch(error, errorInfo) {
    console.error('ErrorBoundary caught view error:', error, errorInfo);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          padding: '2.5rem',
          textAlign: 'center',
          backgroundColor: 'var(--bg-surface, #FFFFFF)',
          borderRadius: '12px',
          border: '1px solid var(--border-medium, #E2E8F0)',
          maxWidth: '620px',
          margin: '2rem auto',
          boxShadow: '0 4px 20px rgba(0,0,0,0.08)'
        }}>
          <h2 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--danger-text, #DC2626)', marginBottom: '0.75rem' }}>
            View Loading Notice
          </h2>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary, #64748B)', marginBottom: '1.5rem', lineHeight: 1.5 }}>
            {this.state.error?.message || 'An unexpected rendering issue occurred in this section.'}
          </p>
          <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center' }}>
            <button
              className="btn btn-secondary"
              onClick={() => {
                this.setState({ hasError: false, error: null });
                window.location.hash = '';
                window.location.reload();
              }}
            >
              Refresh App
            </button>
            <button
              className="btn btn-primary"
              onClick={() => {
                this.setState({ hasError: false, error: null });
                if (this.props.onReset) this.props.onReset();
              }}
            >
              Return to Pipeline Roster
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const ViewSuspenseFallback = () => (
  <div style={{
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: '320px',
    gap: '0.85rem',
    color: 'var(--text-muted)'
  }}>
    <div style={{
      width: '32px',
      height: '32px',
      border: '3px solid var(--border-medium)',
      borderTopColor: 'var(--brand-primary, #E82329)',
      borderRadius: '50%',
      animation: 'spin 0.8s linear infinite'
    }} />
    <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>Loading view...</span>
  </div>
);

const VIEW_TO_HASH = {
  admin_dashboard: 'admin',
  leadership_kpi: 'leadership',
  contractor_portal: 'contractor',
  hr_review: 'hr-review',
  pipeline: 'pipeline',
  register_worker: 'register',
  process_worker: 'process',
  dept_dashboards: 'departments',
  reports: 'reports',
  audit_log: 'audit',
  induction_doc: 'induction',
  id_card: 'idcard',
  user_management: 'users',
  contractors: 'contractors',
  email_reports: 'daily-report',
  cwms_push: 'cwms-push',
  worker_transfer: 'transfer',
  hr_photos: 'hr-photos'
};

const HASH_TO_VIEW = {
  admin: 'admin_dashboard',
  leadership: 'leadership_kpi',
  contractor: 'contractor_portal',
  'hr-review': 'hr_review',
  pipeline: 'pipeline',
  register: 'register_worker',
  process: 'process_worker',
  departments: 'dept_dashboards',
  reports: 'reports',
  audit: 'audit_log',
  induction: 'induction_doc',
  idcard: 'id_card',
  users: 'user_management',
  contractors: 'contractors',
  'daily-report': 'email_reports',
  'cwms-push': 'cwms_push',
  transfer: 'worker_transfer',
  'hr-photos': 'hr_photos'
};

const ROLE_STAGE_DEFAULTS = {
  [ROLES.ADMIN]: { stage: 'ALL', dept: 'hr' },
  [ROLES.LEADERSHIP]: { stage: 'ALL', dept: 'hr' },
  [ROLES.CONTRACTOR]: { stage: 'ALL', dept: 'hr' },
  [ROLES.HR]: { stage: 'ALL', dept: 'hr' },
  [ROLES.MEDICAL]: { stage: STAGES.MEDICAL, dept: 'medical' },
  [ROLES.SAFETY]: { stage: STAGES.SAFETY, dept: 'safety' },
  [ROLES.CWMS]: { stage: STAGES.CWMS, dept: 'cwms' },
  [ROLES.IT]: { stage: STAGES.IT, dept: 'it' },
  [ROLES.CAMP]: { stage: STAGES.CAMP, dept: 'camp' }
};

const getDefaultViewForRole = (role) => {
  if (role === ROLES.ADMIN) return 'admin_dashboard';
  if (role === ROLES.LEADERSHIP) return 'leadership_kpi';
  if (role === ROLES.CONTRACTOR) return 'contractor_portal';
  return 'pipeline';
};

const canRoleAccessView = (role, view) => {
  if (!view || !VIEW_TO_HASH[view]) return false;
  if (role === ROLES.ADMIN) return true;
  if (role === ROLES.CONTRACTOR) return view === 'contractor_portal';
  if (role === ROLES.LEADERSHIP) return ['leadership_kpi', 'reports', 'audit_log'].includes(view);

  const stageAllowed = new Set(['pipeline', 'process_worker', 'dept_dashboards', 'reports', 'induction_doc']);
  if (role === ROLES.HR) {
    stageAllowed.add('register_worker');
    stageAllowed.add('hr_review');
    stageAllowed.add('id_card');
    stageAllowed.add('worker_transfer');
    stageAllowed.add('hr_photos');
  }
  if (role === ROLES.IT) {
    stageAllowed.add('cwms_push');
  }
  return stageAllowed.has(view);
};

const AppContent = () => {
  const { isAuthenticated, currentRole } = useAuth();
  const { workers, toasts, toastMessage, dismissToast, activeWorker, setSelectedStageFilter } = useWorkers();

  // Collapsible sidebar state with local storage persistence
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem('lloyd_sidebar_collapsed_v1') === 'true';
    } catch {
      return false;
    }
  });
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth > 1024) {
        setIsMobileSidebarOpen(false);
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const handleToggleSidebarCollapse = () => {
    setIsSidebarCollapsed(prev => {
      const next = !prev;
      try {
        localStorage.setItem('lloyd_sidebar_collapsed_v1', String(next));
      } catch (err) { }
      return next;
    });
  };

  // Primary active views
  const [activeView, setActiveView] = useState(() => getDefaultViewForRole(currentRole));
  const [selectedDeptTab, setSelectedDeptTab] = useState('hr');

  // Workflows state
  const [processingWorker, setProcessingWorker] = useState(null);
  const [overrideWorker, setOverrideWorker] = useState(null);
  const [documentWorker, setDocumentWorker] = useState(null);
  const [idCardWorker, setIdCardWorker] = useState(null);
  const [idCardBatchIds, setIdCardBatchIds] = useState([]);

  // Synchronize URL Hash with activeView and browser history
  useEffect(() => {
    if (!isAuthenticated) return;

    const handleHashChange = () => {
      const defaultView = getDefaultViewForRole(currentRole);
      const defaultHash = `#${VIEW_TO_HASH[defaultView] || 'pipeline'}`;
      const rawHash = window.location.hash.replace(/^#\/?/, '').trim();
      if (!rawHash) {
        setActiveView(defaultView);
        return;
      }

      const [route, param] = rawHash.split('/');
      const targetView = HASH_TO_VIEW[route];

      if (!targetView || !canRoleAccessView(currentRole, targetView)) {
        if (window.location.hash !== defaultHash) {
          window.location.hash = defaultHash;
        }
        setActiveView(defaultView);
        return;
      }

      const findWorkerByRouteParam = (targetParam) => {
        if (!targetParam) return null;
        const cleanParam = decodeURIComponent(String(targetParam)).trim().toUpperCase();
        return workers.find(w =>
          getWorkerEmployeeIds(w).some(idVal => idVal.toUpperCase() === cleanParam)
        ) || null;
      };

      setActiveView(targetView);
      if (route === 'process' && workers && workers.length > 0) {
        const match = param
          ? findWorkerByRouteParam(param)
          : (processingWorker || activeWorker || workers[0]);
        if (match) setProcessingWorker(match);
      } else if (route === 'induction' && workers && workers.length > 0) {
        const match = param
          ? findWorkerByRouteParam(param)
          : (documentWorker || activeWorker || workers[0]);
        if (match) setDocumentWorker(match);
      } else if (route === 'idcard' && workers && workers.length > 0) {
        const match = param
          ? findWorkerByRouteParam(param)
          : (idCardWorker || activeWorker || workers[0]);
        if (match) setIdCardWorker(match);
      } else if (route === 'departments' && param && currentRole === ROLES.ADMIN) {
        setSelectedDeptTab(param);
      }
    };

    handleHashChange();
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [isAuthenticated, currentRole, workers]);

  // Department-specific default view setting on login
  useEffect(() => {
    if (!isAuthenticated) return;

    const defaultView = getDefaultViewForRole(currentRole);
    const defaultHash = `#${VIEW_TO_HASH[defaultView] || 'pipeline'}`;
    const currentRoute = window.location.hash.replace(/^#\/?/, '').trim().split('/')[0];
    const mappedView = HASH_TO_VIEW[currentRoute];

    if (!currentRoute || !mappedView || !canRoleAccessView(currentRole, mappedView)) {
      if (currentRoute && window.location.hash !== defaultHash) {
        window.location.hash = defaultHash;
      }
      setActiveView(defaultView);
    }

    const roleDefaults = ROLE_STAGE_DEFAULTS[currentRole] || { stage: 'ALL', dept: 'hr' };
    setSelectedStageFilter(roleDefaults.stage);
    setSelectedDeptTab(roleDefaults.dept);
  }, [currentRole, isAuthenticated, setSelectedStageFilter]);

  const hasResetToken = typeof window !== 'undefined' && Boolean(new URLSearchParams(window.location.search).get('resetToken'));

  if (!isAuthenticated || hasResetToken) {
    if (typeof window !== 'undefined' && window.location.hash) {
      try {
        if (window.history && window.history.replaceState) {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
        } else {
          window.location.hash = '';
        }
      } catch (e) { }
    }
    return <LoginPage />;
  }

  const renderedView = canRoleAccessView(currentRole, activeView)
    ? activeView
    : getDefaultViewForRole(currentRole);

  // Navigation router helper
  const navigate = (viewName, param = null) => {
    setIsMobileSidebarOpen(false);
    const safeView = canRoleAccessView(currentRole, viewName)
      ? viewName
      : getDefaultViewForRole(currentRole);
    setActiveView(safeView);
    const hash = VIEW_TO_HASH[safeView] || VIEW_TO_HASH[getDefaultViewForRole(currentRole)] || 'pipeline';
    const finalHash = param && safeView === viewName ? `#${hash}/${param}` : `#${hash}`;
    if (window.location.hash !== finalHash) {
      window.location.hash = finalHash;
    }
  };

  // Full-page workflow handlers
  const handleStartProcessWorker = (worker) => {
    setProcessingWorker(worker);
    navigate('process_worker', worker.id);
  };

  const handleStartRegisterWorker = () => {
    navigate('register_worker');
  };

  const handleOpenInductionDoc = (worker) => {
    if (currentRole !== ROLES.ADMIN) return;
    setDocumentWorker(worker);
    navigate('induction_doc', worker?.id);
  };

  const handleOpenIdCard = (worker, batchIds = null) => {
    if (currentRole !== ROLES.ADMIN && currentRole !== ROLES.HR) return;
    if (Array.isArray(batchIds) && batchIds.length > 0) {
      setIdCardBatchIds(batchIds);
      setIdCardWorker(worker || workers.find(w => batchIds.includes(w.id)) || null);
    } else {
      setIdCardBatchIds([]);
      setIdCardWorker(worker);
    }
    navigate('id_card', worker?.id);
  };

  const handleNavigateToDept = (deptKey) => {
    setSelectedDeptTab(deptKey);
    navigate('dept_dashboards', deptKey);
  };

  const getPageTitle = () => {
    if (currentRole === ROLES.ADMIN) return 'Executive Workforce Pipeline & Control Center';
    if (currentRole === ROLES.LEADERSHIP) return 'Leadership KPI Overview';
    if (currentRole === ROLES.CONTRACTOR) return 'Contractor Worker Submission Portal';
    if (currentRole === ROLES.HR) return 'HR Candidate Registration & Intake (Step 1)';
    if (currentRole === ROLES.MEDICAL) return 'Medical Screening & Fitness Verification Queue (Step 2)';
    if (currentRole === ROLES.SAFETY) return 'EHS Safety Briefing & PPE Kit Issuance (Step 3)';
    if (currentRole === ROLES.CWMS) return 'CWMS Data Mapping Queue (Step 4)';
    if (currentRole === ROLES.IT) return 'IT Biometrics & CWMS Push (Step 5)';
    if (currentRole === ROLES.CAMP) return 'Camp Housing & Gate Pass Activation (Step 6)';
    return 'Worker Onboarding Pipeline';
  };

  return (
    <div className="app-container">
      {isMobileSidebarOpen && (
        <div
          className="sidebar-mobile-backdrop"
          onClick={() => setIsMobileSidebarOpen(false)}
          aria-hidden="true"
        />
      )}
      <Sidebar
        activeView={renderedView}
        setActiveView={(view) => navigate(view)}
        onOpenNewWorkerModal={handleStartRegisterWorker}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={handleToggleSidebarCollapse}
        isMobileOpen={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
      />

      <div className="main-content">
        <Header
          isSidebarCollapsed={isSidebarCollapsed}
          onToggleSidebarCollapse={handleToggleSidebarCollapse}
          onToggleMobileSidebar={() => setIsMobileSidebarOpen(prev => !prev)}
          activeView={renderedView}
          onNavigateToPipeline={() => navigate(currentRole === ROLES.CONTRACTOR ? 'contractor_portal' : 'pipeline')}
          onOpenProcessWorker={canRoleAccessView(currentRole, 'process_worker') ? handleStartProcessWorker : null}
          onOpenIdCard={(currentRole === ROLES.ADMIN || currentRole === ROLES.HR) ? handleOpenIdCard : null}
        />

        <main className="page-body">
          <ErrorBoundary onReset={() => navigate('pipeline')}>
            <Suspense fallback={<ViewSuspenseFallback />}>
              {/* VIEW 1: DEDICATED FULL-PAGE STAGE PROCESSING */}
              {renderedView === 'process_worker' && (
                <DedicatedStageProcessPage
                  worker={
                    processingWorker ||
                    (workers && workers.length > 0 ? (
                      workers.find(w => w.id === (window.location.hash.split('/')[1] || '') || w.assignedWorkerId === (window.location.hash.split('/')[1] || '')) ||
                      activeWorker ||
                      workers[0]
                    ) : null)
                  }
                  onSelectWorker={(w) => {
                    setProcessingWorker(w);
                    navigate('process_worker', w.id);
                  }}
                  onBack={() => {
                    setProcessingWorker(null);
                    navigate('pipeline');
                  }}
                />
              )}

              {/* VIEW 2: DEDICATED FULL-PAGE HR INTAKE REGISTRATION */}
              {renderedView === 'register_worker' && (
                <DedicatedRegistrationPage
                  onBack={() => navigate('pipeline')}
                />
              )}

              {/* VIEW 2A: CONTRACTOR SUBMISSION PORTAL */}
              {renderedView === 'contractor_portal' && (currentRole === ROLES.CONTRACTOR || currentRole === ROLES.ADMIN) && (
                <ContractorPortalPage />
              )}

              {/* VIEW 2B: HR REVIEW OF CONTRACTOR SUBMISSIONS */}
              {renderedView === 'hr_review' && (currentRole === ROLES.HR || currentRole === ROLES.ADMIN) && (
                <ContractorReviewPage onBack={() => navigate('pipeline')} />
              )}

              {/* VIEW 3: MAIN WORKER PIPELINE TABLE */}
              {renderedView === 'pipeline' && (
                <div>
                  <div style={{ marginBottom: '1.5rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem' }}>
                    <div>
                      <h1 style={{ fontSize: '1.6rem', fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.02em' }}>
                        {getPageTitle()}
                      </h1>
                      <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                        Workflow: HR Profile → Medical Exam → EHS Safety → CWMS Data → IT Biometrics → Camp Housing.
                      </p>
                    </div>
                    {(currentRole === ROLES.HR || currentRole === ROLES.ADMIN) && (
                      <button
                        id="btn-register-header"
                        className="btn btn-primary"
                        onClick={handleStartRegisterWorker}
                      >
                        <span>+ Register New Worker (Step 1)</span>
                      </button>
                    )}
                  </div>

                  {currentRole === ROLES.ADMIN ? <PipelineOverview /> : <StageKPICards />}

                  <WorkerTable
                    onOpenProcessModal={handleStartProcessWorker}
                    onViewInductionDoc={handleOpenInductionDoc}
                    onGenerateIdCard={handleOpenIdCard}
                    onOpenAdminOverride={(w) => setOverrideWorker(w)}
                  />
                </div>
              )}

              {/* VIEW 4: ADMIN COMMAND CENTER */}
              {renderedView === 'admin_dashboard' && currentRole === ROLES.ADMIN && (
                <AdminDashboard
                  onNavigateToDept={handleNavigateToDept}
                  onNavigateToReports={() => navigate('reports')}
                  onNavigateToAudit={() => navigate('audit_log')}
                  onNavigateToUsers={() => navigate('user_management')}
                  onNavigateToIdCard={() => {
                    const target = workers.find(w => w.stage === STAGES.COMPLETED) || workers[0];
                    if (target) handleOpenIdCard(target);
                  }}
                  onNavigateToContractors={() => navigate('contractors')}
                  onNavigateToEmailReports={() => navigate('email_reports')}
                />
              )}

              {/* VIEW 4A: LEADERSHIP READ-ONLY KPI COMMAND (Presidents / Directors) */}
              {renderedView === 'leadership_kpi' && (currentRole === ROLES.LEADERSHIP || currentRole === ROLES.ADMIN) && (
                <AdminDashboard isLeadershipView={true} />
              )}

              {/* VIEW 4B: USER & DEPARTMENT ACCESS MANAGEMENT (Admin Only) */}
              {renderedView === 'user_management' && currentRole === ROLES.ADMIN && (
                <UserManagement />
              )}

              {/* VIEW 5: MULTI-DEPARTMENT DASHBOARDS */}
              {renderedView === 'dept_dashboards' && (
                <div>
                  <div style={{ marginBottom: '1.25rem' }}>
                    <h1 style={{ fontSize: '1.6rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                      {currentRole === ROLES.ADMIN ? 'Department Operational Dashboards' : `${ROLE_LABELS[currentRole]} Dashboard`}
                    </h1>
                    <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                      {currentRole === ROLES.ADMIN
                        ? 'Granular drilldown metrics across HR, Medical, Safety, CWMS Data, IT Biometrics, and Camp Living Quarters.'
                        : 'Operational metrics and logs scoped strictly to your department.'}
                    </p>
                  </div>
                  <DepartmentDashboards key={currentRole} initialTab={selectedDeptTab} />
                </div>
              )}

              {/* VIEW 6: STAGE-WISE & MASTER REPORTS + CSV EXPORT */}
              {renderedView === 'reports' && (
                <ReportsCenter />
              )}

              {/* VIEW 7: AUDIT LOG VIEWER (Admin & Leadership) */}
              {renderedView === 'audit_log' && (currentRole === ROLES.ADMIN || currentRole === ROLES.LEADERSHIP) && (
                <AuditLogViewer />
              )}

              {/* VIEW 10: CONTRACTOR MASTER REGISTER (Admin Only) */}
              {renderedView === 'contractors' && currentRole === ROLES.ADMIN && (
                <ContractorMaster />
              )}

              {/* VIEW 11: DAILY EOD SUMMARY & EMAIL NOTIFICATION CENTER (Admin Only) */}
              {renderedView === 'email_reports' && currentRole === ROLES.ADMIN && (
                <EmailNotificationsCenter />
              )}

              {/* VIEW 12: CWMS SEQUENTIAL BATCH PUSH & PERSISTENT LOGS (IT & Admin) */}
              {renderedView === 'cwms_push' && (currentRole === ROLES.IT || currentRole === ROLES.ADMIN) && (
                <CwmsPushCenter />
              )}

              {/* VIEW 8: PRINTABLE INDUCTION DOCUMENT (Admin Only) */}
              {renderedView === 'induction_doc' && (
                currentRole === ROLES.ADMIN ? (
                  <PrintableInductionDoc
                    worker={documentWorker || activeWorker || (workers && workers.length > 0 ? workers[0] : null)}
                    onSelectWorker={(w) => {
                      setDocumentWorker(w);
                      navigate('induction_doc', w.id);
                    }}
                    onBack={() => navigate('pipeline')}
                    onGenerateIdCard={handleOpenIdCard}
                  />
                ) : (
                  <div style={{ padding: '3rem', textAlign: 'center', backgroundColor: 'var(--bg-surface)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-light)' }}>
                    <h3 style={{ color: 'var(--danger-solid)' }}>Access Restricted</h3>
                    <p style={{ color: 'var(--text-muted)', marginTop: '0.5rem' }}>Only the Chief Administrator is authorized to view or print official Worker Induction Dossiers.</p>
                    <button className="btn btn-primary" onClick={() => navigate('pipeline')} style={{ marginTop: '1rem' }}>Back to Pipeline</button>
                  </div>
                )
              )}

              {/* VIEW 9: TEMPORARY GATE PASS ID CARD GENERATOR (Admin & HR) */}
              {renderedView === 'id_card' && (
                (currentRole === ROLES.ADMIN || currentRole === ROLES.HR) ? (
                  <TemporaryGatePassIdCard
                    initialWorker={idCardWorker || activeWorker || (workers && workers.length > 0 ? workers[0] : null)}
                    initialBatchIds={idCardBatchIds}
                    onBack={() => navigate(currentRole === ROLES.ADMIN ? 'admin_dashboard' : 'pipeline')}
                  />
                ) : (
                  <div style={{ padding: '3rem', textAlign: 'center', backgroundColor: 'var(--bg-surface)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-light)' }}>
                    <h3 style={{ color: 'var(--danger-solid)' }}>Access Restricted</h3>
                    <p style={{ color: 'var(--text-muted)', marginTop: '0.5rem' }}>Only Administrators and HR Officers are authorized to generate or print Temporary Gate Pass ID Cards.</p>
                    <button className="btn btn-primary" onClick={() => navigate('pipeline')} style={{ marginTop: '1rem' }}>Back to Pipeline</button>
                  </div>
                )
              )}

              {/* VIEW 13: WORKER CONTRACTOR TRANSFER & HISTORY (Admin & HR) */}
              {renderedView === 'worker_transfer' && (currentRole === ROLES.ADMIN || currentRole === ROLES.HR) && (
                <WorkerTransferPage onSelectWorkerForProcess={handleStartProcessWorker} />
              )}

              {/* VIEW 14: MULTIPLE WORKER PHOTOS & AADHAAR DOWNLOAD CENTER (Admin & HR) */}
              {renderedView === 'hr_photos' && (currentRole === ROLES.ADMIN || currentRole === ROLES.HR) && (
                <HrPhotoDownloadsPage />
              )}
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      {/* ADMIN OVERRIDE MODAL */}
      <Suspense fallback={null}>
        {overrideWorker && currentRole === ROLES.ADMIN && (
          <AdminOverrideModal
            worker={overrideWorker}
            onClose={() => setOverrideWorker(null)}
          />
        )}
      </Suspense>

      <Toast toast={toastMessage} toasts={toasts} onClose={dismissToast} />
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <WorkerProvider>
            <AppContent />
          </WorkerProvider>
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
