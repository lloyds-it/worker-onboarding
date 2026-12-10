import React, { useEffect, useMemo, useState } from 'react';
import { X, CheckCircle2, AlertCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useWorkers } from '../../context/WorkerContext';
import { STAGES, STAGE_META, ROLE_LABELS } from '../../types/constants';
import { ModalDialog } from '../common/ModalDialog';
import { Step1HR } from '../stages/Step1HR';
import { Step2Medical } from '../stages/Step2Medical';
import { Step3Safety } from '../stages/Step3Safety';
import { Step4CWMS } from '../stages/Step4CWMS';
import { Step4IT } from '../stages/Step4IT';
import { Step5Camp } from '../stages/Step5Camp';

export const StageProcessModal = ({ worker: workerProp, onClose }) => {
  const { currentRole, canEditStage } = useAuth();
  const {
    workers = [],
    ensureWorkerPhotos,
    updateWorkerMedical,
    updateWorkerSafety,
    updateWorkerCWMS,
    updateWorkerIT,
    updateWorkerCamp
  } = useWorkers();

  const worker = useMemo(() => {
    if (!workerProp) return null;
    return (workerProp.id && workers.find((w) => w.id === workerProp.id)) || workerProp;
  }, [workers, workerProp]);

  useEffect(() => {
    if (!ensureWorkerPhotos || !worker?.id) return;
    ensureWorkerPhotos([worker.id]);
  }, [worker?.id, ensureWorkerPhotos]);

  // Active viewing stage tab (defaults to worker's active stage, or stage 2 if flagged)
  const initialTab = worker?.stage === STAGES.FLAGGED
    ? STAGES.MEDICAL
    : (worker?.stage === STAGES.COMPLETED ? STAGES.CAMP : (worker?.stage ?? STAGES.HR));
  const [activeStageTab, setActiveStageTab] = useState(initialTab);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  if (!worker) return null;

  const isCurrentActiveStage = worker.stage === activeStageTab;
  const isAuthorizedToEdit = canEditStage(activeStageTab) && isCurrentActiveStage;

  const handleStageSave = async (updater, data) => {
    if (isSaving) return;
    setSaveError('');
    setIsSaving(true);
    try {
      const res = await updater(worker.id, data);
      if (!res || res.ok === false || res.error) {
        setSaveError(res?.error || 'Could not save stage update. Please check your permissions and try again.');
        return;
      }
      onClose();
    } catch (err) {
      setSaveError(err?.message || 'Unexpected error while saving stage record.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ModalDialog
      onClose={onClose}
      closeOnBackdrop={!isSaving}
      closeOnEscape={!isSaving}
      ariaLabelledBy="stage-process-modal-title"
    >
      {/* Modal Header */}
      <div className="modal-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.2rem', flexWrap: 'wrap' }}>
            <span className={`badge badge-${STAGE_META[worker.stage]?.color || 'info'}`}>
              Active: {STAGE_META[worker.stage]?.label || 'Stage'}
            </span>
            <span style={{ fontSize: '0.75rem', fontFamily: 'var(--font-family-mono)', color: 'var(--text-muted)' }}>
              {worker.assignedWorkerId || worker.id}
            </span>
          </div>
          <h3 id="stage-process-modal-title" style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--text-primary)' }}>
            Onboarding Dossier: {worker.hr?.fullName}
          </h3>
        </div>

        <button
          type="button"
          className="modal-close-btn"
          onClick={() => { if (!isSaving) onClose(); }}
          disabled={isSaving}
          aria-label="Close onboarding dossier modal"
        >
          <X size={20} />
        </button>
      </div>

      {/* Stage Navigation Tabs inside Modal */}
      <div
        role="tablist"
        aria-label="Onboarding stages"
        style={{
          display: 'flex',
          borderBottom: '1px solid var(--border-light)',
          backgroundColor: 'var(--bg-surface-subtle)',
          padding: '0 1rem',
          overflowX: 'auto'
        }}
      >
        {[
          { id: STAGES.HR, label: '1. HR Profile' },
          { id: STAGES.MEDICAL, label: '2. Medical Exam' },
          { id: STAGES.SAFETY, label: '3. EHS Safety' },
          { id: STAGES.CWMS, label: '4. CWMS Data' },
          { id: STAGES.IT, label: '5. IT Biometrics' },
          { id: STAGES.CAMP, label: '6. Camp Housing' }
        ].map(tab => {
          const isTabActive = activeStageTab === tab.id;
          const isTabDone = worker.stage > tab.id || worker.stage === STAGES.COMPLETED;
          const isTabCurrent = worker.stage === tab.id;

          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isTabActive}
              onClick={() => {
                setSaveError('');
                setActiveStageTab(tab.id);
              }}
              style={{
                padding: '0.75rem 1rem',
                fontSize: '0.8rem',
                fontWeight: 700,
                color: isTabActive ? 'var(--brand-primary)' : (isTabDone ? 'var(--success-solid)' : 'var(--text-muted)'),
                borderBottom: isTabActive ? '2px solid var(--brand-primary)' : '2px solid transparent',
                background: 'none',
                display: 'flex',
                alignItems: 'center',
                gap: '0.35rem',
                whiteSpace: 'nowrap'
              }}
            >
              {isTabDone && <CheckCircle2 size={13} aria-hidden="true" />}
              {isTabCurrent && <span style={{ color: 'var(--brand-primary)' }} aria-hidden="true">●</span>}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Permissions & Security Banner */}
      <div style={{
        padding: '0.65rem 1.75rem',
        backgroundColor: isAuthorizedToEdit ? 'var(--info-bg)' : 'var(--bg-surface-subtle)',
        borderBottom: '1px solid var(--border-light)',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '0.4rem 0.75rem',
        fontSize: '0.75rem'
      }}>
        <div>
          Logged in as: <strong>{ROLE_LABELS[currentRole]}</strong>
        </div>
        <div>
          {isAuthorizedToEdit ? (
            <span style={{ color: 'var(--info-text)', fontWeight: 700 }}>
              ● Editing Authorized for Stage {activeStageTab}
            </span>
          ) : (
            <span style={{ color: 'var(--text-muted)' }}>
              {isCurrentActiveStage
                ? `(Locked: Log in as ${STAGE_META[activeStageTab]?.dept} or Admin to edit)`
                : '(Read-Only Historical Record)'}
            </span>
          )}
        </div>
      </div>

      {/* Modal Body with Stage Components */}
      <div className="modal-body">
        {saveError && (
          <div
            role="alert"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              padding: '0.7rem 0.9rem',
              marginBottom: '1rem',
              borderRadius: 'var(--radius-sm)',
              backgroundColor: 'var(--danger-bg)',
              color: 'var(--danger-text)',
              border: '1px solid var(--danger-border)',
              fontSize: '0.82rem',
              fontWeight: 600
            }}
          >
            <AlertCircle size={16} style={{ flexShrink: 0 }} aria-hidden="true" />
            <span>{saveError}</span>
          </div>
        )}

        {isSaving && (
          <div
            role="status"
            style={{
              padding: '0.55rem 0.85rem',
              marginBottom: '0.85rem',
              borderRadius: 'var(--radius-sm)',
              backgroundColor: 'var(--info-bg)',
              color: 'var(--info-text)',
              border: '1px solid var(--info-border)',
              fontSize: '0.8rem',
              fontWeight: 600
            }}
          >
            Saving stage updates to database...
          </div>
        )}

        {activeStageTab === STAGES.HR && (
          <Step1HR
            initialData={worker.hr}
            onSave={() => {}}
            isReadOnly={true}
          />
        )}

        {activeStageTab === STAGES.MEDICAL && (
          <Step2Medical
            initialData={worker.medical}
            onSave={(data) => handleStageSave(updateWorkerMedical, data)}
            isReadOnly={!isAuthorizedToEdit || isSaving}
          />
        )}

        {activeStageTab === STAGES.SAFETY && (
          <Step3Safety
            initialData={worker.safety}
            onSave={(data) => handleStageSave(updateWorkerSafety, data)}
            isReadOnly={!isAuthorizedToEdit || isSaving}
          />
        )}

        {activeStageTab === STAGES.CWMS && (
          <Step4CWMS
            initialData={worker.cwms}
            worker={worker}
            onSave={(data) => handleStageSave(updateWorkerCWMS, data)}
            isReadOnly={!isAuthorizedToEdit || isSaving}
          />
        )}

        {activeStageTab === STAGES.IT && (
          <Step4IT
            initialData={worker.it}
            worker={worker}
            onSave={(data) => handleStageSave(updateWorkerIT, data)}
            isReadOnly={!isAuthorizedToEdit || isSaving}
          />
        )}

        {activeStageTab === STAGES.CAMP && (
          <Step5Camp
            initialData={worker.camp}
            worker={worker}
            onSave={(data) => handleStageSave(updateWorkerCamp, data)}
            isReadOnly={!isAuthorizedToEdit || isSaving}
          />
        )}
      </div>
    </ModalDialog>
  );
};
