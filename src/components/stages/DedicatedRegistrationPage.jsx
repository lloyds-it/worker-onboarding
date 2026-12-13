import React, { useState, useEffect, useRef } from 'react';
import { ArrowLeft, UserPlus, CheckCircle2, QrCode, Clock, RefreshCw } from 'lucide-react';
import { Step1HR } from './Step1HR';
import { SubmittedHrSummary } from './SubmittedHrSummary';
import { useWorkers } from '../../context/WorkerContext';
import { WorkerQrCode } from '../common/WorkerQrCode';

const normGov = (v) => String(v || '').replace(/[\s-]+/g, '').trim().toUpperCase();

export const DedicatedRegistrationPage = ({ onBack }) => {
  const { registerWorkerHR, workers, dropdownMasters = {}, retryPendingOutbox, isFlushingOutbox } = useWorkers();
  const [registeredWorker, setRegisteredWorker] = useState(null);
  const [formResetKey, setFormResetKey] = useState(0);
  const formEpochRef = useRef(0);

  // Sync confirmation card if a queued offline/timed-out registration uploads cleanly in the background (even if server reallocated ID)
  useEffect(() => {
    if (!registeredWorker?.id) return;
    const targetSubId = registeredWorker.hr?.clientSubmissionId;
    const targetGov = normGov(registeredWorker.hr?.idProofRef);
    const latest = workers.find(w =>
      w.id === registeredWorker.id ||
      (targetSubId && w.hr?.clientSubmissionId === targetSubId) ||
      (targetGov && normGov(w.hr?.idProofRef) === targetGov)
    );
    if (latest && (Boolean(latest._pendingLocalSync) !== Boolean(registeredWorker._pendingLocalSync) || latest.id !== registeredWorker.id)) {
      setRegisteredWorker(latest);
    }
  }, [workers, registeredWorker]);

  const handleSave = async (hrData) => {
    const epoch = formEpochRef.current;
    const saved = await registerWorkerHR(hrData);
    if (saved && formEpochRef.current === epoch) {
      setRegisteredWorker(saved);
    }
    return saved;
  };

  const handleStartNextWorker = () => {
    formEpochRef.current += 1;
    setRegisteredWorker(null);
    setFormResetKey(k => k + 1);
  };

  return (
    <div>
      {/* Top Breadcrumb */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: '1.5rem',
        paddingBottom: '1rem',
        borderBottom: '1px solid var(--border-light)',
        flexWrap: 'wrap',
        gap: '0.75rem'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <button className="btn btn-secondary" onClick={onBack} style={{ padding: '0.45rem 0.85rem' }}>
            <ArrowLeft size={16} />
            <span>Back to Candidate Pipeline</span>
          </button>
          <div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>
              Human Resources Department • Stage 1 Intake
            </div>
            <h2 style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1.2 }}>
              New Worker Onboarding Registration
            </h2>
          </div>
        </div>

        <span className="badge badge-info" style={{ fontSize: '0.8rem', padding: '0.35rem 0.75rem' }}>
          Stage 1: HR Profile Creation
        </span>
      </div>

      {/* QR Confirmation Card upon Successful Registration */}
      {registeredWorker ? (
        <div style={{
          maxWidth: '780px',
          margin: '1.5rem auto',
          backgroundColor: 'var(--bg-surface)',
          border: `2px solid ${registeredWorker._pendingLocalSync ? '#D97706' : 'var(--success-solid, #059669)'}`,
          borderRadius: 'var(--radius-lg)',
          padding: '2rem',
          textAlign: 'center',
          boxShadow: 'var(--shadow-md)'
        }}>
          <div style={{
            width: '54px',
            height: '54px',
            borderRadius: '50%',
            backgroundColor: registeredWorker._pendingLocalSync ? '#FEF3C7' : 'var(--success-bg)',
            color: registeredWorker._pendingLocalSync ? '#B45309' : 'var(--success-solid)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            margin: '0 auto 1rem'
          }}>
            {registeredWorker._pendingLocalSync ? <Clock size={28} /> : <CheckCircle2 size={28} />}
          </div>

          <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-primary)', marginBottom: '0.35rem' }}>
            {registeredWorker._pendingLocalSync
              ? 'Saved in Pending Sync Queue (Server Timed Out)'
              : 'Worker Registered & Routed to Medical Team'}
          </h3>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: registeredWorker._pendingLocalSync ? '1rem' : '1.5rem' }}>
              {registeredWorker._pendingLocalSync ? (
                <>
                  <strong>{registeredWorker.hr?.fullName}</strong> ({registeredWorker.assignedWorkerId || registeredWorker.id}) is safely stored in your browser outbox and auto-syncs in the background. You can proceed with the next registration immediately.
                </>
              ) : (
                <>
                  QR Code generated for <strong>{registeredWorker.hr?.fullName}</strong> ({registeredWorker.assignedWorkerId || registeredWorker.id}).
                </>
              )}
            </p>
          {registeredWorker._pendingLocalSync && (
            <div style={{ marginBottom: '1.25rem' }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={isFlushingOutbox}
                onClick={() => retryPendingOutbox && retryPendingOutbox()}
              >
                <RefreshCw size={15} style={{ animation: isFlushingOutbox ? 'spin 1s linear infinite' : 'none' }} />
                <span>{isFlushingOutbox ? 'Retrying Server Upload...' : 'Retry Server Upload Now'}</span>
              </button>
            </div>
          )}

          <div style={{
            display: 'flex',
            justifyContent: 'center',
            padding: '1.25rem',
            backgroundColor: 'var(--bg-surface-subtle)',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border-light)',
            marginBottom: '1.25rem'
          }}>
            <WorkerQrCode worker={registeredWorker} size={180} showActions={true} />
          </div>

          <div style={{ marginBottom: '1.35rem' }}>
            <div style={{ textAlign: 'left', fontSize: '0.78rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>
              Submitted Information Summary
            </div>
            <SubmittedHrSummary
              data={registeredWorker.hr}
              assignedWorkerId={registeredWorker.assignedWorkerId || registeredWorker.id}
              divisionMasters={dropdownMasters?.cwmsDivisions}
              siteMasters={dropdownMasters?.cwmsSites}
              compact={true}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn ${registeredWorker._pendingLocalSync ? 'btn-primary' : 'btn-secondary'}`}
              onClick={handleStartNextWorker}
            >
              <UserPlus size={16} />
              <span>Register Another Worker</span>
            </button>
            <button
              type="button"
              className={`btn ${registeredWorker._pendingLocalSync ? 'btn-secondary' : 'btn-primary'}`}
              onClick={onBack}
            >
              <QrCode size={16} />
              <span>Done &amp; Return to Pipeline</span>
            </button>
          </div>
        </div>
      ) : (
        <div style={{ maxWidth: '980px', margin: '0 auto' }}>
          <Step1HR
            key={formResetKey}
            initialData={null}
            onSave={handleSave}
            onContinueInBackground={handleStartNextWorker}
            isReadOnly={false}
          />
        </div>
      )}
    </div>
  );
};
