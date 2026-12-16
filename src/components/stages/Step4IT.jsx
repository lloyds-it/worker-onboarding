import React, { useState, useRef, useEffect } from 'react';
import { Fingerprint, CheckCircle2, ShieldCheck, UserCheck, UploadCloud, RefreshCw, AlertCircle, History, ChevronDown, ChevronUp } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useWorkers } from '../../context/WorkerContext';
import { ROLES } from '../../types/constants';
import { WorkerPhotoUpload } from '../common/WorkerPhotoUpload';
import { useSubmitGuard } from '../../hooks/useSubmitGuard';

export const Step4IT = ({ initialData, worker, onSave, isReadOnly }) => {
  const { currentUser, currentRole } = useAuth();
  const { updateWorkerPhoto, pushWorkerToCwms, fetchCwmsLogs } = useWorkers();
  const canPushCwms = currentRole === ROLES.IT || currentRole === ROLES.ADMIN;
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
    (initialData?.itAdminSignature || loggedInIT || '').toUpperCase()
  );
  const [error, setError] = useState(null);
  const { isSubmitting, startSubmit, finishSubmit } = useSubmitGuard({ maxLockMs: 28000 });
  const [isPushingCwms, setIsPushingCwms] = useState(false);
  const [cwmsFeedback, setCwmsFeedback] = useState(null);
  const [cwmsHistory, setCwmsHistory] = useState([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [expandedHistoryId, setExpandedHistoryId] = useState(null);
  const isDirtyRef = useRef(false);
  const lastInitialJsonRef = useRef(JSON.stringify(initialData || null));

  useEffect(() => {
    let cancelled = false;
    setCwmsFeedback(null);
    setExpandedHistoryId(null);
    if (!worker?.id || !fetchCwmsLogs) {
      setCwmsHistory([]);
      return undefined;
    }
    setIsLoadingHistory(true);
    fetchCwmsLogs({ workerId: worker.id, limit: 50 })
      .then((rows) => {
        if (!cancelled) setCwmsHistory(Array.isArray(rows) ? rows : []);
      })
      .catch(() => {
        if (!cancelled) setCwmsHistory([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingHistory(false);
      });
    return () => {
      cancelled = true;
    };
  }, [worker?.id, fetchCwmsLogs]);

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
      setItAdminSignature(prev => prev || loggedInIT.toUpperCase());
    }
  }, [loggedInIT, initialData]);

  const handlePushCwms = async () => {
    if (!worker?.id || isPushingCwms || !canPushCwms) return;
    setIsPushingCwms(true);
    setCwmsFeedback(null);
    try {
      const res = await pushWorkerToCwms(worker.id);
      if (res?.logEntry) {
        setCwmsHistory(prev => [res.logEntry, ...prev.filter(item => item.id !== res.logEntry.id)]);
      } else if (fetchCwmsLogs) {
        fetchCwmsLogs({ workerId: worker.id, limit: 50 }).then(rows => setCwmsHistory(Array.isArray(rows) ? rows : [])).catch(() => {});
      }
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

    const runId = startSubmit();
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
      finishSubmit(runId);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="form-card" style={{ marginBottom: 0 }}>
      <div className="form-section-header">
        <h3>
          <Fingerprint size={20} color="var(--info-solid)" />
          <span>Step 4: IT Enrollment &amp; Digital Master Registration</span>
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

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 250px), 1fr))', gap: '1rem' }}>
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

          {/* CWMS Sync Status Toggle (YES / NO) */}
          <div style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-medium)',
            borderRadius: 'var(--radius-sm)',
            padding: '1rem'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
              <div style={{ fontWeight: 700, fontSize: '0.85rem' }}>
                CWMS Sync Flag (Employee Master)
              </div>
              {worker?.it?.cwmsSyncStatus === 'SYNCED' || cwmsRegistered ? (
                <span className="badge badge-success" style={{ fontSize: '0.68rem' }}>CWMS Synced</span>
              ) : worker?.it?.cwmsSyncStatus === 'FAILED' ? (
                <span className="badge badge-danger" style={{ fontSize: '0.68rem' }}>Push Failed</span>
              ) : (
                <span className="badge badge-warning" style={{ fontSize: '0.68rem' }}>Pending Push</span>
              )}
            </div>
            <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginBottom: '0.7rem' }}>
              Marks CWMS Employee Master sync status for Step 5 IT verification.
            </div>

            <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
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
                <span style={{ fontWeight: 600, color: 'var(--success-solid)' }}>YES (Synced)</span>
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
          </div>
        </div>

        {/* Dedicated Full-Width CWMS API Push & Live Result Viewing Block */}
        <div
          id="cwms-api-push-panel"
          style={{
            marginTop: '1rem',
            backgroundColor: 'var(--bg-surface)',
            border: '1.5px solid var(--info-border)',
            borderRadius: 'var(--radius-md)',
            padding: '1rem 1.15rem'
          }}
        >
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.75rem',
            paddingBottom: '0.75rem',
            borderBottom: '1px solid var(--border-light)'
          }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <UploadCloud size={17} color="var(--info-solid)" />
                <span style={{ fontWeight: 800, fontSize: '0.92rem', color: 'var(--text-primary)' }}>
                  CWMS AtTrackPlus API Push &amp; Result Viewer
                </span>
                {worker?.it?.cwmsSyncStatus === 'SYNCED' ? (
                  <span className="badge badge-success" style={{ fontSize: '0.68rem' }}>SYNCED</span>
                ) : worker?.it?.cwmsSyncStatus === 'FAILED' ? (
                  <span className="badge badge-danger" style={{ fontSize: '0.68rem' }}>FAILED</span>
                ) : (
                  <span className="badge badge-warning" style={{ fontSize: '0.68rem' }}>READY TO PUSH</span>
                )}
              </div>
              <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                Site: <strong>{worker?.hr?.cwmsSite || '—'}</strong> • Dept: <strong>{worker?.hr?.deptCode || '—'}</strong> • Cat: <strong>{worker?.hr?.categoryCode || '—'}</strong> • Div: <strong>{worker?.hr?.divisionCode || '—'}</strong> • Desig: <strong>{worker?.hr?.designationCode || '—'}</strong>
              </div>
            </div>

            {canPushCwms ? (
              <button
                id="btn-push-cwms-step4"
                type="button"
                className="btn btn-primary"
                style={{ padding: '0.5rem 1.2rem', fontSize: '0.84rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}
                disabled={isPushingCwms}
                onClick={handlePushCwms}
              >
                {isPushingCwms ? <RefreshCw size={15} style={{ animation: 'spin 1s linear infinite' }} /> : <UploadCloud size={15} />}
                <span>
                  {isPushingCwms
                    ? 'Pushing to CWMS API...'
                    : ((worker?.it?.cwmsSyncStatus === 'SYNCED' || worker?.it?.cwmsSyncStatus === 'FAILED')
                      ? 'Re-Push to CWMS API'
                      : 'Push to CWMS API')}
                </span>
              </button>
            ) : (
              <span className="badge badge-info" style={{ fontSize: '0.72rem' }}>
                IT / Admin Login Required to Push Live
              </span>
            )}
          </div>

          {/* Always-Visible CWMS API Result Viewing Block + Saved Call Log */}
          {(() => {
            const latestSavedLog = cwmsHistory[0] || null;
            const isQueuedBg = !cwmsFeedback && !latestSavedLog && worker?.it?.cwmsSyncStatus === 'QUEUED';
            const hasResult = Boolean(cwmsFeedback || latestSavedLog || worker?.it?.cwmsLastMessage || worker?.it?.cwmsSyncedAt);
            const isErr = cwmsFeedback
              ? cwmsFeedback.type === 'error'
              : (latestSavedLog
                ? String(latestSavedLog.status || '').toUpperCase() !== 'SYNCED'
                : worker?.it?.cwmsSyncStatus === 'FAILED');
            const displayMsg = cwmsFeedback?.text || latestSavedLog?.message || worker?.it?.cwmsLastMessage || 'No CWMS API push has been executed for this worker yet.';
            const statusLabel = cwmsFeedback?.status
              ? `HTTP / API Status ${cwmsFeedback.status}`
              : latestSavedLog?.apiStatus
                ? `${latestSavedLog.status} (${latestSavedLog.apiStatus})`
                : (isQueuedBg ? 'QUEUED IN BACKGROUND' : (hasResult ? (isErr ? 'FAILED' : 'SYNCED') : 'AWAITING PUSH'));
            const syncedEmpCode = cwmsFeedback?.empCode || (!isErr && !isQueuedBg && hasResult ? worker?.assignedWorkerId : '');
            const syncedAtDisplay = cwmsFeedback?.timestamp
              || (latestSavedLog?.timestamp ? new Date(latestSavedLog.timestamp).toLocaleString('en-IN') : '')
              || (worker?.it?.cwmsSyncedAt ? new Date(worker.it.cwmsSyncedAt).toLocaleString('en-IN') : '');
            const persistedRawJson = cwmsFeedback?.rawJson || latestSavedLog?.rawResponse || worker?.it?.cwmsLastResponse || null;

            return (
              <>
                <div
                  id="cwms-api-response-banner"
                  style={{
                    marginTop: '0.75rem',
                    padding: '0.75rem 0.9rem',
                    borderRadius: 'var(--radius-sm)',
                    border: `1px solid ${(!hasResult || isQueuedBg) ? 'var(--border-medium)' : (isErr ? 'var(--danger-border)' : 'var(--success-border)')}`,
                    backgroundColor: (!hasResult || isQueuedBg) ? 'var(--bg-surface-subtle)' : (isErr ? 'var(--danger-bg)' : 'var(--success-bg)'),
                    color: (!hasResult || isQueuedBg) ? 'var(--text-secondary)' : (isErr ? 'var(--danger-text)' : 'var(--success-text)'),
                    fontSize: '0.78rem',
                    lineHeight: 1.45
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem', fontWeight: 800, marginBottom: '0.25rem' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                      {(!hasResult || isQueuedBg) ? (
                        <UploadCloud size={14} />
                      ) : isErr ? (
                        <AlertCircle size={14} />
                      ) : (
                        <CheckCircle2 size={14} />
                      )}
                      <span>
                        CWMS API Result Viewer — {statusLabel}
                      </span>
                    </span>
                    {syncedAtDisplay && (
                      <span style={{ fontSize: '0.7rem', opacity: 0.85, fontFamily: 'var(--font-family-mono)' }}>
                        {syncedAtDisplay}
                      </span>
                    )}
                  </div>

                  <div style={{ fontWeight: 600 }}>{displayMsg}</div>

                  {syncedEmpCode && (
                    <div style={{ fontSize: '0.72rem', marginTop: '0.2rem', fontFamily: 'var(--font-family-mono)', fontWeight: 700 }}>
                      Employee Code: {syncedEmpCode}
                    </div>
                  )}

                  {persistedRawJson && (
                    <pre style={{
                      marginTop: '0.5rem',
                      marginBottom: 0,
                      padding: '0.55rem 0.7rem',
                      borderRadius: '6px',
                      backgroundColor: 'rgba(15, 23, 42, 0.08)',
                      border: '1px solid rgba(15, 23, 42, 0.12)',
                      fontSize: '0.72rem',
                      fontFamily: 'var(--font-family-mono)',
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word',
                      maxHeight: '220px',
                      overflowY: 'auto'
                    }}>
                      {JSON.stringify(persistedRawJson, null, 2)}
                    </pre>
                  )}
                </div>

                {/* Persistent Per-Worker API Call History Log */}
                {(cwmsHistory.length > 0 || isLoadingHistory) && (
                  <div
                    id="cwms-worker-api-history"
                    style={{
                      marginTop: '0.75rem',
                      padding: '0.65rem 0.85rem',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-light)',
                      backgroundColor: 'var(--bg-surface-subtle)'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem', marginBottom: '0.45rem' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.76rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                        <History size={14} aria-hidden="true" />
                        <span>Saved API Call History ({cwmsHistory.length})</span>
                      </span>
                      {isLoadingHistory && (
                        <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Loading logs...</span>
                      )}
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', maxHeight: '220px', overflowY: 'auto' }}>
                      {cwmsHistory.map(log => {
                        const ok = String(log.status || '').toUpperCase() === 'SYNCED';
                        const isOpen = expandedHistoryId === log.id;
                        const rawObj = log.rawResponse || (() => {
                          if (!log.rawResponseJson) return null;
                          try { return JSON.parse(log.rawResponseJson); } catch { return null; }
                        })();
                        return (
                          <div
                            key={log.id}
                            style={{
                              padding: '0.45rem 0.65rem',
                              borderRadius: '6px',
                              border: `1px solid ${ok ? 'var(--success-border)' : 'var(--danger-border)'}`,
                              backgroundColor: 'var(--bg-surface)',
                              fontSize: '0.74rem'
                            }}
                          >
                            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.35rem' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                                <span className={`badge ${ok ? 'badge-success' : 'badge-danger'}`} style={{ fontSize: '0.64rem' }}>
                                  {log.status} {log.apiStatus ? `(${log.apiStatus})` : ''}
                                </span>
                                <span style={{ fontFamily: 'var(--font-family-mono)', fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                                  Site {log.siteCode || '—'} • {log.batchId || 'SINGLE'}
                                </span>
                                {log.pushedBy && (
                                  <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>by {log.pushedBy}</span>
                                )}
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)', fontFamily: 'var(--font-family-mono)' }}>
                                  {log.timestamp ? new Date(log.timestamp).toLocaleString('en-IN') : ''}
                                </span>
                                {rawObj && (
                                  <button
                                    type="button"
                                    className="btn btn-secondary"
                                    style={{ padding: '0.12rem 0.45rem', fontSize: '0.66rem', minHeight: '26px' }}
                                    onClick={() => setExpandedHistoryId(isOpen ? null : log.id)}
                                  >
                                    {isOpen ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                                    <span>{isOpen ? 'Hide' : 'JSON'}</span>
                                  </button>
                                )}
                              </div>
                            </div>
                            <div style={{ marginTop: '0.2rem', fontWeight: 600, color: ok ? 'var(--text-primary)' : 'var(--danger-text)', wordBreak: 'break-word' }}>
                              {log.message}
                            </div>
                            {isOpen && rawObj && (
                              <pre style={{
                                marginTop: '0.35rem',
                                marginBottom: 0,
                                padding: '0.45rem 0.6rem',
                                borderRadius: '6px',
                                backgroundColor: 'var(--bg-surface-subtle)',
                                border: '1px solid var(--border-light)',
                                fontSize: '0.7rem',
                                fontFamily: 'var(--font-family-mono)',
                                whiteSpace: 'pre-wrap',
                                wordBreak: 'break-word'
                              }}>
                                {JSON.stringify(rawObj, null, 2)}
                              </pre>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            );
          })()}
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
            setItAdminSignature(e.target.value.toUpperCase());
          }}
          disabled={isReadOnly}
        />
      </div>

      {!isReadOnly && (
        <div className="sticky-form-footer">
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600 }}>
            {faceBiometricRegistered ? 'Face Biometric Enrolled' : 'Face biometric confirmation required'} • {cwmsRegistered ? 'CWMS Synced' : 'CWMS pending'}
          </span>
          <button id="btn-save-step4" type="submit" disabled={isSubmitting} className="btn btn-primary">
            <span>{isSubmitting ? 'Saving IT Enrollment...' : 'Issue Worker ID & Route to Camp Accommodation'}</span>
            <CheckCircle2 size={16} />
          </button>
        </div>
      )}
    </form>
  );
};
