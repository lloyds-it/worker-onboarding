import React, { useState, useRef, useEffect } from 'react';
import { Fingerprint, CheckCircle2, ShieldCheck, UserCheck, UploadCloud, RefreshCw, AlertCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useWorkers } from '../../context/WorkerContext';
import { ROLES } from '../../types/constants';
import { WorkerPhotoUpload } from '../common/WorkerPhotoUpload';

export const Step4IT = ({ initialData, worker, onSave, isReadOnly }) => {
  const { currentUser, currentRole } = useAuth();
  const { updateWorkerPhoto, pushWorkerToCwms } = useWorkers();
  const isITRole = currentRole === ROLES.IT;
  const loggedInIT = currentUser?.name
    ? `${currentUser.name}${currentUser.designation ? ` (${currentUser.designation})` : ''}`
    : '';

  const hasSubmittedIT = Boolean(initialData?.itAdminSignature || initialData?.itDate);

  const [faceBiometricRegistered, setFaceBiometricRegistered] = useState(
    hasSubmittedIT ? Boolean(initialData?.faceBiometricRegistered) : false
  );
  const [cwmsRegistered, setCwmsRegistered] = useState(
    hasSubmittedIT ? Boolean(initialData?.cwmsRegistered) : false
  );
  const [campusMasterUploaded, setCampusMasterUploaded] = useState(
    hasSubmittedIT ? Boolean(initialData?.campusMasterUploaded) : false
  );
  const [itAdminSignature, setItAdminSignature] = useState(
    initialData?.itAdminSignature || loggedInIT
  );
  const [error, setError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isPushingCwms, setIsPushingCwms] = useState(false);
  const [cwmsFeedback, setCwmsFeedback] = useState(null);
  const isDirtyRef = useRef(false);
  const lastInitialJsonRef = useRef(JSON.stringify(initialData || null));

  useEffect(() => {
    const serialized = JSON.stringify(initialData || null);
    if (serialized === lastInitialJsonRef.current) return;
    lastInitialJsonRef.current = serialized;
    if (isDirtyRef.current) return;
    if (initialData && (initialData.itAdminSignature || initialData.itDate || initialData.cwmsSyncStatus)) {
      setFaceBiometricRegistered(Boolean(initialData.faceBiometricRegistered));
      setCwmsRegistered(Boolean(initialData.cwmsRegistered));
      setCampusMasterUploaded(Boolean(initialData.campusMasterUploaded));
      setItAdminSignature(initialData.itAdminSignature || loggedInIT);
      setError(null);
    }
  }, [initialData, loggedInIT]);

  useEffect(() => {
    if (!initialData?.itAdminSignature && loggedInIT && !isDirtyRef.current) {
      setItAdminSignature(prev => prev || loggedInIT);
    }
  }, [loggedInIT, initialData]);

  const handlePushCwms = async () => {
    if (!worker?.id || isPushingCwms || !isITRole) return;
    setIsPushingCwms(true);
    setCwmsFeedback(null);
    try {
      const res = await pushWorkerToCwms(worker.id);
      if (res?.ok) {
        setCwmsRegistered(true);
        const empCode = res.cwmsResult?.result?.emp_code || res.cwmsResult?.emp_code || worker.assignedWorkerId || '';
        setCwmsFeedback({
          type: 'success',
          status: res.apiStatus || 200,
          text: res.message || 'Employee Record Saved.',
          empCode,
          rawJson: res.cwmsResult || { status: res.apiStatus || 200, message: res.message || 'Employee Record Saved.' },
          timestamp: new Date().toLocaleTimeString('en-IN')
        });
      } else {
        setCwmsFeedback({
          type: 'error',
          status: res?.apiStatus || 500,
          text: res?.error || 'CWMS API push failed.',
          rawJson: res?.cwmsResult || { status: res?.apiStatus || 500, error: res?.error || 'CWMS API push failed.' },
          timestamp: new Date().toLocaleTimeString('en-IN')
        });
      }
    } finally {
      setIsPushingCwms(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isReadOnly || isSubmitting) return;

    if (!faceBiometricRegistered) {
      setError('Face biometric capture is mandatory for site turnstile punch system.');
      return;
    }
    if (!itAdminSignature.trim()) {
      setError('IT Admin signature/confirmation is required.');
      return;
    }

    setIsSubmitting(true);
    isDirtyRef.current = false;
    try {
      await onSave({
        faceBiometricRegistered,
        cwmsRegistered,
        campusMasterUploaded,
        undertakingAccepted: true,
        itAdminSignature,
        itDate: new Date().toISOString().slice(0, 10)
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="form-card" style={{ marginBottom: 0 }}>
      <div className="form-section-header">
        <h3>
          <Fingerprint size={20} color="var(--info-solid)" />
          <span>Step 5: IT Enrollment &amp; Digital Master Registration</span>
        </h3>
        {isReadOnly && (
          <span className="badge badge-info">Completed by IT Specialist</span>
        )}
      </div>

      {error && (
        <div style={{
          backgroundColor: 'var(--danger-bg)',
          color: 'var(--danger-text)',
          border: '1px solid var(--danger-border)',
          borderRadius: 'var(--radius-sm)',
          padding: '0.75rem 1rem',
          marginBottom: '1.25rem',
          fontSize: '0.85rem',
          fontWeight: 600
        }}>
          {error}
        </div>
      )}

      {/* Biometric Integration Controls */}
      <div style={{
        backgroundColor: 'var(--bg-surface-subtle)',
        border: '1px solid var(--border-light)',
        borderRadius: 'var(--radius-md)',
        padding: '1.25rem',
        marginBottom: '1.5rem'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
          <h4 style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
            Digital Enrollment & Site Gate Access Master
          </h4>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            {!isReadOnly && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '0.3rem 0.65rem', fontSize: '0.75rem' }}
                onClick={() => {
                  isDirtyRef.current = true;
                  setFaceBiometricRegistered(true);
                  setCwmsRegistered(true);
                  setCampusMasterUploaded(true);
                }}
              >
                Mark All Verified
              </button>
            )}
            <span style={{
              fontFamily: 'var(--font-family-mono)',
              fontSize: '0.8rem',
              fontWeight: 800,
              padding: '0.25rem 0.65rem',
              borderRadius: '6px',
              backgroundColor: 'rgba(37, 99, 235, 0.1)',
              color: '#2563EB',
              border: '1px solid rgba(37, 99, 235, 0.25)'
            }}>
              Employee ID: {worker?.assignedWorkerId || 'Pending'}
            </span>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem' }}>
          {/* Face Biometric Punch Toggle */}
          <div style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-medium)',
            borderRadius: 'var(--radius-sm)',
            padding: '1rem'
          }}>
            <div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: '0.25rem' }}>
              Face Punch Biometric Setup <span className="required">*</span>
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.75rem' }}>
              Facial features registered on turnstile access gates.
            </div>
            <div style={{ display: 'flex', gap: '1rem' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer' }}>
                <input
                  type="radio"
                  name="faceBio"
                  checked={faceBiometricRegistered === true}
                  onChange={() => {
                    isDirtyRef.current = true;
                    setFaceBiometricRegistered(true);
                  }}
                  disabled={isReadOnly}
                />
                <span style={{ fontWeight: 600, color: 'var(--success-solid)' }}>Registered (YES)</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer' }}>
                <input
                  type="radio"
                  name="faceBio"
                  checked={faceBiometricRegistered === false}
                  onChange={() => {
                    isDirtyRef.current = true;
                    setFaceBiometricRegistered(false);
                  }}
                  disabled={isReadOnly}
                />
                <span style={{ fontWeight: 600, color: 'var(--danger-solid)' }}>Pending (NO)</span>
              </label>
            </div>
          </div>

          {/* CWMS Registration & IT-Only Master API Push (YES / NO) */}
          <div style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-medium)',
            borderRadius: 'var(--radius-sm)',
            padding: '1rem'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
              <div style={{ fontWeight: 700, fontSize: '0.85rem' }}>
                CWMS Sync (Employee Master)
              </div>
              {worker?.it?.cwmsSyncStatus === 'SYNCED' ? (
                <span className="badge badge-success" style={{ fontSize: '0.68rem' }}>CWMS Synced</span>
              ) : worker?.it?.cwmsSyncStatus === 'FAILED' ? (
                <span className="badge badge-danger" style={{ fontSize: '0.68rem' }}>Push Failed</span>
              ) : (
                <span className="badge badge-warning" style={{ fontSize: '0.68rem' }}>Pending Push</span>
              )}
            </div>
            <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginBottom: '0.7rem' }}>
              Site: <strong>{worker?.hr?.cwmsSite || '—'}</strong> • Dept: <strong>{worker?.hr?.deptCode || '—'}</strong> • Cat: <strong>{worker?.hr?.categoryCode || '—'}</strong> • Div: <strong>{worker?.hr?.divisionCode || '—'}</strong> • Desig: <strong>{worker?.hr?.designationCode || '—'}</strong>
            </div>

            <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', marginBottom: '0.75rem' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: isReadOnly ? 'default' : 'pointer' }}>
                <input
                  type="radio"
                  name="cwmsSync"
                  checked={cwmsRegistered === true}
                  onChange={() => {
                    isDirtyRef.current = true;
                    setCwmsRegistered(true);
                  }}
                  disabled={isReadOnly}
                />
                <span style={{ fontWeight: 600, color: 'var(--success-solid)' }}>YES (Sync to CWMS)</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: isReadOnly ? 'default' : 'pointer' }}>
                <input
                  type="radio"
                  name="cwmsSync"
                  checked={cwmsRegistered === false}
                  onChange={() => {
                    isDirtyRef.current = true;
                    setCwmsRegistered(false);
                  }}
                  disabled={isReadOnly}
                />
                <span style={{ fontWeight: 600, color: 'var(--danger-solid)' }}>NO (Pending)</span>
              </label>
            </div>

            {isITRole && (
              <div style={{ marginTop: '0.35rem' }}>
                <button
                  id="btn-push-cwms-step4"
                  type="button"
                  className="btn btn-primary"
                  style={{ padding: '0.45rem 1.25rem', fontSize: '0.82rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
                  disabled={isPushingCwms}
                  onClick={handlePushCwms}
                >
                  {isPushingCwms ? <RefreshCw size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <UploadCloud size={14} />}
                  <span>{isPushingCwms ? 'Pushing...' : 'Push'}</span>
                </button>
              </div>
            )}

            {isITRole && (cwmsFeedback || worker?.it?.cwmsLastMessage) && (() => {
              const isErr = cwmsFeedback
                ? cwmsFeedback.type === 'error'
                : worker?.it?.cwmsSyncStatus === 'FAILED';
              const displayMsg = cwmsFeedback?.text || worker?.it?.cwmsLastMessage;
              const statusLabel = cwmsFeedback?.status ? `API Status ${cwmsFeedback.status}` : (isErr ? 'Error' : 'Success');
              const syncedEmpCode = cwmsFeedback?.empCode || (isErr ? '' : worker?.assignedWorkerId);
              return (
                <div
                  id="cwms-api-response-banner"
                  style={{
                    marginTop: '0.7rem',
                    padding: '0.65rem 0.8rem',
                    borderRadius: 'var(--radius-sm)',
                    border: `1px solid ${isErr ? 'var(--danger-border)' : 'var(--success-border)'}`,
                    backgroundColor: isErr ? 'var(--danger-bg)' : 'var(--success-bg)',
                    color: isErr ? 'var(--danger-text)' : 'var(--success-text)',
                    fontSize: '0.76rem',
                    lineHeight: 1.4
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem', fontWeight: 800, marginBottom: '0.2rem' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                      {isErr ? <AlertCircle size={14} /> : <CheckCircle2 size={14} />}
                      <span>{isErr ? `API Error (${statusLabel})` : `API Success (${statusLabel})`}</span>
                    </span>
                    {cwmsFeedback?.timestamp && (
                      <span style={{ fontSize: '0.68rem', opacity: 0.8 }}>{cwmsFeedback.timestamp}</span>
                    )}
                  </div>
                  <div style={{ fontWeight: 600 }}>{displayMsg}</div>
                  {!isErr && syncedEmpCode && (
                    <div style={{ fontSize: '0.7rem', marginTop: '0.15rem', fontFamily: 'var(--font-family-mono)', fontWeight: 700 }}>
                      Emp Code: {syncedEmpCode}
                    </div>
                  )}
                  {cwmsFeedback?.rawJson && (
                    <pre style={{
                      marginTop: '0.45rem',
                      marginBottom: 0,
                      padding: '0.45rem 0.6rem',
                      borderRadius: '4px',
                      backgroundColor: 'rgba(15, 23, 42, 0.06)',
                      fontSize: '0.7rem',
                      fontFamily: 'var(--font-family-mono)',
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word'
                    }}>
                      {JSON.stringify(cwmsFeedback.rawJson, null, 2)}
                    </pre>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      </div>

      {/* Biometric Photograph Upload / Overwrite HR Photo */}
      <div style={{ marginBottom: '1.25rem' }}>
        <WorkerPhotoUpload
          photo={worker?.hr?.photo || ''}
          onChange={(photoDataUrl) => {
            if (worker?.id && updateWorkerPhoto) {
              updateWorkerPhoto(worker.id, photoDataUrl);
            }
          }}
          isReadOnly={isReadOnly}
          workerId={worker?.assignedWorkerId || worker?.id}
          workerName={worker?.hr?.fullName}
          label="Biometric / Gate Pass Portrait Photograph (Upload here overwrites HR photo)"
        />
      </div>

      {/* IT Admin Sign */}
      <div className="form-group">
        <label htmlFor="it-admin-sig">IT Specialist Confirmation & Signature <span className="required">*</span></label>
        <input
          id="it-admin-sig"
          type="text"
          className="form-input"
          value={itAdminSignature}
          onChange={(e) => {
            isDirtyRef.current = true;
            setItAdminSignature(e.target.value);
          }}
          disabled={isReadOnly}
        />
      </div>

      {!isReadOnly && (
        <div style={{ marginTop: '2rem', display: 'flex', justifyContent: 'flex-end' }}>
          <button id="btn-save-step4" type="submit" disabled={isSubmitting} className="btn btn-primary">
            <span>{isSubmitting ? 'Saving IT Enrollment...' : 'Issue Worker ID & Route to Camp Accommodation'}</span>
            <CheckCircle2 size={16} />
          </button>
        </div>
      )}
    </form>
  );
};
