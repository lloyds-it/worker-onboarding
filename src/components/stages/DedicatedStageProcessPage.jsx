import React, { useState, useEffect, useMemo } from 'react';
import {
  ArrowLeft,
  User,
  ShieldAlert,
  CheckCircle2,
  Clock,
  Stethoscope,
  HardHat,
  Fingerprint,
  Home,
  ChevronRight,
  UserPlus,
  Phone,
  Building2
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useWorkers } from '../../context/WorkerContext';
import { STAGES, STAGE_META, ROLES, ROLE_LABELS } from '../../types/constants';
import { formatTimestamp, formatDuration } from '../../services/validationService';
import { buildWorkerSearchKeywords } from '../../services/workerSearchUtils';
import { Step1HR } from './Step1HR';
import { Step2Medical } from './Step2Medical';
import { Step3Safety } from './Step3Safety';
import { Step4CWMS } from './Step4CWMS';
import { Step4IT } from './Step4IT';
import { Step5Camp } from './Step5Camp';
import { WorkerQrCode } from '../common/WorkerQrCode';
import { SearchableSelect } from '../common/SearchableSelect';
import { WorkerPhotoLightbox } from '../common/WorkerPhotoLightbox';

export const DedicatedStageProcessPage = ({ worker: propWorker, onSelectWorker, onBack }) => {
  const { currentRole, canEditStage } = useAuth();
  const [showPhotoLightbox, setShowPhotoLightbox] = useState(false);
  const {
    workers = [],
    ensureWorkerPhotos,
    updateWorkerHR,
    updateWorkerMedical,
    updateWorkerSafety,
    updateWorkerCWMS,
    updateWorkerIT,
    updateWorkerCamp
  } = useWorkers();

  // Resilient worker resolution - prefer live record from workers state so stage updates reflect immediately
  const targetWorkerId = propWorker?.id;
  const worker = (targetWorkerId && workers.find(w => w.id === targetWorkerId)) || propWorker || (workers.length > 0 ? workers[0] : null);

  useEffect(() => {
    if (ensureWorkerPhotos && worker?.id) {
      void ensureWorkerPhotos([worker.id]);
    }
  }, [worker?.id, ensureWorkerPhotos]);

  // Department-to-Stage Mapping
  const roleStageMap = useMemo(() => ({
    [ROLES.HR]: STAGES.HR,
    [ROLES.MEDICAL]: STAGES.MEDICAL,
    [ROLES.SAFETY]: STAGES.SAFETY,
    [ROLES.CWMS]: STAGES.CWMS,
    [ROLES.IT]: STAGES.IT,
    [ROLES.CAMP]: STAGES.CAMP,
  }), []);

  // Active stage tab (1 = HR, 2 = Medical, 3 = Safety, 4 = IT, 5 = Camp)
  // Non-admin users are locked strictly to their department's stage
  const [selectedStageTab, setSelectedStageTab] = useState(() => {
    if (currentRole !== ROLES.ADMIN && roleStageMap[currentRole]) {
      return roleStageMap[currentRole];
    }
    if (!worker) return STAGES.HR;
    return worker.stage === STAGES.FLAGGED
      ? STAGES.MEDICAL
      : (worker.stage === STAGES.COMPLETED ? STAGES.CAMP : (worker.stage || STAGES.HR));
  });

  // Keep stage tab updated when candidate or stage changes
  useEffect(() => {
    if (currentRole !== ROLES.ADMIN && roleStageMap[currentRole]) {
      setSelectedStageTab(roleStageMap[currentRole]);
      return;
    }
    if (worker) {
      setSelectedStageTab(
        worker.stage === STAGES.FLAGGED
          ? STAGES.MEDICAL
          : (worker.stage === STAGES.COMPLETED ? STAGES.CAMP : (worker.stage || STAGES.HR))
      );
    }
  }, [worker?.id, worker?.stage, currentRole, roleStageMap]);

  const canEditSelectedStage = canEditStage(selectedStageTab);

  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  useEffect(() => {
    setHasUnsavedChanges(false);
  }, [worker?.id, selectedStageTab]);

  useEffect(() => {
    if (!hasUnsavedChanges) return undefined;
    const handleBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges]);

  const confirmLeaveIfDirty = () => {
    if (!hasUnsavedChanges) return true;
    return window.confirm('You have unsaved changes in this stage form. Leave without saving?');
  };

  const handleStageSave = async (savePromise, shouldReturnToQueue = currentRole !== ROLES.ADMIN) => {
    const res = await savePromise;
    if (res?.ok === false) return;
    setHasUnsavedChanges(false);
    if (shouldReturnToQueue) {
      onBack();
    }
  };

  // Fallback: If no workers exist in the system at all
  if (!worker) {
    return (
      <div style={{
        maxWidth: '600px',
        margin: '3rem auto',
        padding: '2.5rem',
        textAlign: 'center',
        backgroundColor: 'var(--bg-surface, #FFFFFF)',
        borderRadius: '14px',
        border: '1px solid var(--border-medium)',
        boxShadow: 'var(--shadow-sm)'
      }}>
        <div style={{
          width: '56px',
          height: '56px',
          borderRadius: '50%',
          backgroundColor: '#EFF6FF',
          color: '#2563EB',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          margin: '0 auto 1.25rem'
        }}>
          <User size={28} />
        </div>
        <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
          No Candidate Profile Available
        </h3>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginBottom: '1.75rem', lineHeight: 1.5 }}>
          There are currently no candidates registered in the onboarding pipeline. Please register a new candidate to begin processing.
        </p>
        <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center' }}>
          <button className="btn btn-secondary" onClick={onBack}>
            <ArrowLeft size={16} />
            <span>Return to Roster</span>
          </button>
          {(currentRole === ROLES.HR || currentRole === ROLES.ADMIN) && (
            <button
              className="btn btn-primary"
              onClick={() => { window.location.hash = '#register'; }}
            >
              <UserPlus size={16} />
              <span>+ Register New Candidate</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  const isAuthorized = canEditStage(selectedStageTab);

  const STAGE_TABS = [
    { stage: STAGES.HR, label: 'Step 1: HR Profile', icon: <User size={15} /> },
    { stage: STAGES.MEDICAL, label: 'Step 2: Medical Exam', icon: <Stethoscope size={15} /> },
    { stage: STAGES.SAFETY, label: 'Step 3: EHS Safety', icon: <HardHat size={15} /> },
    { stage: STAGES.CWMS, label: 'Step 4: CWMS Data', icon: <Building2 size={15} /> },
    { stage: STAGES.IT, label: 'Step 5: IT Biometrics', icon: <Fingerprint size={15} /> },
    { stage: STAGES.CAMP, label: 'Step 6: Camp Housing', icon: <Home size={15} /> }
  ];

  // Show all 6 pipeline steps so department users have read-only upstream/downstream context
  const visibleStageTabs = STAGE_TABS;

  const switcherWorkers = useMemo(() => {
    const activeRoleStage = roleStageMap[currentRole];
    if (!activeRoleStage || currentRole === ROLES.ADMIN) return workers;
    const inQueue = workers.filter(w => w.stage === activeRoleStage);
    const others = workers.filter(w => w.stage !== activeRoleStage);
    return [...inQueue, ...others];
  }, [workers, currentRole, roleStageMap]);

  return (
    <div>
      {/* Top Breadcrumb & Candidate Switcher Bar */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: '1.5rem',
        paddingBottom: '1rem',
        borderBottom: '1px solid var(--border-light)',
        flexWrap: 'wrap',
        gap: '1rem'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              if (confirmLeaveIfDirty()) onBack();
            }}
            style={{ padding: '0.45rem 0.85rem' }}
          >
            <ArrowLeft size={16} />
            <span>Back to Queue</span>
          </button>
          <div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>
              {ROLE_LABELS[currentRole]} • Dedicated Processing Workspace
            </div>
            <h2 style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1.2, margin: 0 }}>
              Processing: {worker.hr?.fullName || 'Candidate'}
            </h2>
          </div>
        </div>

        {/* Quick Candidate Switcher Dropdown */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          {workers.length > 1 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>Switch Worker:</span>
              <SearchableSelect
                id="select-active-worker"
                value={worker.id}
                onChange={(e) => {
                  const match = workers.find(w => w.id === e.target.value);
                  if (match && onSelectWorker && match.id !== worker.id && confirmLeaveIfDirty()) {
                    onSelectWorker(match);
                  }
                }}
                className="form-select"
                style={{
                  fontSize: '0.8rem',
                  padding: '0.35rem 0.65rem',
                  width: 'min(100%, 275px)',
                  fontWeight: 600
                }}
                searchPlaceholder="Search by Employee ID, previous ID, or name..."
              >
                {switcherWorkers.map(w => (
                  <option key={w.id} value={w.id} data-keywords={buildWorkerSearchKeywords(w)}>
                    {w.assignedWorkerId || w.id} — {w.hr?.fullName} ({STAGE_META[w.stage]?.label || `Stage ${w.stage}`})
                  </option>
                ))}
              </SearchableSelect>
            </div>
          )}

          <span className={`badge badge-${STAGE_META[worker.stage]?.color || 'info'}`} style={{ fontSize: '0.8rem', padding: '0.35rem 0.75rem' }}>
            Stage {worker.stage}: {STAGE_META[worker.stage]?.label}
          </span>
          <span style={{
            fontFamily: 'var(--font-family-mono)',
            fontSize: '0.85rem',
            fontWeight: 800,
            padding: '0.35rem 0.65rem',
            backgroundColor: 'var(--bg-surface-subtle)',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-medium)'
          }}>
            {worker.assignedWorkerId || worker.id}
          </span>
          <span style={{
            fontFamily: 'var(--font-family-mono)',
            fontSize: '0.8rem',
            fontWeight: 700,
            padding: '0.35rem 0.65rem',
            backgroundColor: 'rgba(2, 132, 199, 0.1)',
            color: '#0369A1',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid rgba(2, 132, 199, 0.25)'
          }}>
            Token: {worker.hr?.tokenNumber || '—'}
          </span>
        </div>
      </div>

      {/* Main Process Grid */}
      <div className="responsive-split-grid" style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(280px, 320px) 1fr',
        gap: '1.5rem',
        alignItems: 'start'
      }}>
        {/* Left Column: Candidate Summary Card */}
        <div className="responsive-sticky-card" style={{
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-light)',
          borderRadius: 'var(--radius-lg)',
          padding: '1.5rem',
          boxShadow: 'var(--shadow-sm)',
          position: 'sticky',
          top: '90px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '1.25rem' }}>
            <div
              onClick={() => { if (worker.hr?.photo) setShowPhotoLightbox(true); }}
              title={worker.hr?.photo ? 'Click to view larger photo or download by Worker ID' : undefined}
              style={{
                width: '54px',
                height: '58px',
                borderRadius: '6px',
                border: '1.5px solid var(--border-medium)',
                backgroundColor: '#FFFFFF',
                overflow: 'hidden',
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 800,
                fontSize: '1.35rem',
                color: 'var(--brand-primary)',
                boxShadow: '0 2px 5px rgba(0,0,0,0.1)',
                cursor: worker.hr?.photo ? 'zoom-in' : 'default'
              }}
            >
              {worker.hr?.photo ? (
                <img src={worker.hr.photo} alt={worker.hr?.fullName} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                worker.hr?.fullName?.charAt(0) || 'W'
              )}
            </div>
            <div>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
                {worker.hr?.fullName}
              </h3>
              <span className="badge badge-purple" style={{ marginTop: '0.25rem', display: 'inline-block' }}>
                {worker.hr?.trade || 'General Worker'}
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', fontSize: '0.8rem', borderTop: '1px solid var(--border-light)', paddingTop: '1rem' }}>
            <div>
              <span style={{ color: 'var(--text-muted)' }}>Token Number (Fixed):</span>
              <div style={{ fontWeight: 800, fontFamily: 'var(--font-family-mono)', color: worker.hr?.tokenNumber ? '#0369A1' : 'var(--text-muted)' }}>
                {worker.hr?.tokenNumber || '—'}
              </div>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)' }}>Father/Husband:</span>
              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{worker.hr?.fatherHusbandName || '—'}</div>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)' }}>Age &amp; Gender:</span>
              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                {worker.hr?.age ? `${worker.hr.age} yrs` : '—'} • {worker.hr?.gender === 'M' ? 'Male' : (worker.hr?.gender === 'F' ? 'Female' : (worker.hr?.gender ? 'Other' : '—'))}
              </div>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)' }}>Contractor / Agency:</span>
              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                {worker.hr?.contractorName ? `${worker.hr?.contractorCode ? `${worker.hr.contractorCode} — ` : ''}${worker.hr.contractorName}` : '—'}
              </div>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)' }}>Contact Mobile:</span>
              <div style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                <Phone size={13} style={{ opacity: 0.7 }} /> {worker.hr?.mobileNumber || '—'}
              </div>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)' }}>Emergency Contact:</span>
              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                {(worker.hr?.emergencyPerson || worker.hr?.emergencyMobile)
                  ? `${worker.hr?.emergencyPerson || '—'}${worker.hr?.emergencyRelationship ? ` (${worker.hr.emergencyRelationship})` : ''} • ${worker.hr?.emergencyMobile || '—'}`
                  : '—'}
              </div>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)' }}>Process Started (HR Creation):</span>
              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                {formatTimestamp(worker.createdAt)}
              </div>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)' }}>Process Ended (Completed):</span>
              <div style={{ fontWeight: 600, color: worker.completedAt ? 'var(--success-text, #047857)' : 'var(--text-muted)' }}>
                {worker.completedAt ? formatTimestamp(worker.completedAt) : 'In Progress'}
              </div>
              {worker.completedAt && formatDuration(worker.createdAt, worker.completedAt) && (
                <div style={{ fontSize: '0.72rem', color: 'var(--brand-primary)', fontWeight: 700, marginTop: '2px' }}>
                  Total Duration: {formatDuration(worker.createdAt, worker.completedAt)}
                </div>
              )}
            </div>
          </div>

          {/* Worker Verification QR Code */}
          <div style={{
            marginTop: '1.15rem',
            padding: '0.75rem',
            borderRadius: 'var(--radius-sm)',
            backgroundColor: '#FFFFFF',
            border: '1px solid var(--border-light)',
            display: 'flex',
            justifyContent: 'center'
          }}>
            <WorkerQrCode worker={worker} size={112} showActions={false} />
          </div>

          {/* Department Authorization Indicator */}
          <div style={{
            marginTop: '1.25rem',
            padding: '0.75rem',
            borderRadius: 'var(--radius-sm)',
            backgroundColor: isAuthorized ? 'var(--info-bg)' : 'var(--warning-bg)',
            border: `1px solid ${isAuthorized ? 'var(--info-border)' : 'var(--warning-border)'}`,
            fontSize: '0.75rem'
          }}>
            <div style={{ fontWeight: 700, color: isAuthorized ? 'var(--info-text)' : 'var(--warning-text)', marginBottom: '0.2rem' }}>
              {isAuthorized ? '● Active Processing Authority' : '⚠ Read-Only Audit Record'}
            </div>
            <div style={{ color: isAuthorized ? 'var(--info-text)' : 'var(--warning-text)' }}>
              {isAuthorized
                ? `You have authority to record or modify Step ${selectedStageTab} as ${ROLE_LABELS[currentRole]}.`
                : `Logged in as ${ROLE_LABELS[currentRole]}. Only assigned department or Admin can modify.`}
            </div>
          </div>
        </div>

        {/* Right Column: Stage Tabs + Dedicated Processing Form */}
        <div onChange={() => setHasUnsavedChanges(true)}>
          {/* Stage Selection Navigation Tabs */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.35rem',
            marginBottom: '1rem',
            backgroundColor: 'var(--bg-surface-subtle, #F8FAFC)',
            padding: '0.35rem',
            borderRadius: '10px',
            border: '1px solid var(--border-light, #E2E8F0)',
            overflowX: 'auto'
          }}>
              {visibleStageTabs.map(tab => {
              const isCurrentPipelineStage = worker.stage === tab.stage;
              const isSelected = selectedStageTab === tab.stage;
              const isPastStage = worker.stage > tab.stage || worker.stage === STAGES.COMPLETED;

              return (
                <button
                  key={tab.stage}
                  type="button"
                  onClick={() => {
                    if (tab.stage !== selectedStageTab && confirmLeaveIfDirty()) {
                      setSelectedStageTab(tab.stage);
                    }
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    padding: '0.5rem 0.75rem',
                    borderRadius: '8px',
                    border: isSelected ? '1px solid var(--brand-primary, #E82329)' : '1px solid transparent',
                    backgroundColor: isSelected ? 'var(--bg-surface, #FFFFFF)' : 'transparent',
                    color: isSelected ? 'var(--brand-primary, #E82329)' : 'var(--text-secondary, #64748B)',
                    fontWeight: isSelected ? 800 : 600,
                    fontSize: '0.78rem',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    boxShadow: isSelected ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                    transition: 'all 0.15s ease'
                  }}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                  {isPastStage && (
                    <CheckCircle2 size={13} color="var(--success-solid, #10B981)" style={{ marginLeft: '2px' }} />
                  )}
                  {isCurrentPipelineStage && (
                    <span style={{
                      fontSize: '0.62rem',
                      fontWeight: 800,
                      backgroundColor: 'var(--brand-primary, #E82329)',
                      color: '#FFFFFF',
                      padding: '0.1rem 0.35rem',
                      borderRadius: '8px',
                      marginLeft: '2px'
                    }}>
                      QUEUE
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* STEP 1: HR PROFILE */}
          {selectedStageTab === STAGES.HR && (
            <Step1HR
              key={worker.id}
              initialData={worker.hr ? { ...worker.hr, assignedWorkerId: worker.assignedWorkerId, id: worker.id } : null}
              onSave={(hrData) => handleStageSave(updateWorkerHR?.(worker.id, hrData))}
              isReadOnly={!canEditStage(STAGES.HR)}
            />
          )}

          {/* STEP 2: MEDICAL FITNESS */}
          {selectedStageTab === STAGES.MEDICAL && (
            <Step2Medical
              key={worker.id}
              initialData={worker.medical}
              onSave={(data) => handleStageSave(updateWorkerMedical(worker.id, data))}
              isReadOnly={!canEditStage(STAGES.MEDICAL)}
            />
          )}

          {/* STEP 3: EHS SAFETY INDUCTION */}
          {selectedStageTab === STAGES.SAFETY && (
            <Step3Safety
              key={worker.id}
              initialData={worker.safety}
              onSave={(data) => handleStageSave(updateWorkerSafety(worker.id, data))}
              isReadOnly={!canEditStage(STAGES.SAFETY)}
            />
          )}

          {/* STEP 4: CWMS DATA ENTRY */}
          {selectedStageTab === STAGES.CWMS && (
            <Step4CWMS
              key={worker.id}
              initialData={worker.cwms}
              worker={worker}
              onSave={(data) => handleStageSave(updateWorkerCWMS(worker.id, data))}
              isReadOnly={!canEditStage(STAGES.CWMS)}
            />
          )}

          {/* STEP 5: IT BIOMETRICS */}
          {selectedStageTab === STAGES.IT && (
            <Step4IT
              key={worker.id}
              initialData={worker.it}
              worker={worker}
              onSave={(data) => handleStageSave(updateWorkerIT(worker.id, data))}
              isReadOnly={!canEditStage(STAGES.IT)}
            />
          )}

          {/* STEP 6: CAMP HOUSING & GATE PASS */}
          {selectedStageTab === STAGES.CAMP && (
            <Step5Camp
              key={worker.id}
              initialData={worker.camp}
              worker={worker}
              onSave={(data) => handleStageSave(updateWorkerCamp(worker.id, data), true)}
              isReadOnly={!canEditStage(STAGES.CAMP)}
            />
          )}
        </div>
      </div>

      <WorkerPhotoLightbox
        isOpen={showPhotoLightbox}
        onClose={() => setShowPhotoLightbox(false)}
        photo={worker.hr?.photo}
        worker={worker}
      />
    </div>
  );
};

export default DedicatedStageProcessPage;
