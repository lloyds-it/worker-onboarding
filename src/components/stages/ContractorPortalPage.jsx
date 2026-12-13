import React, { useState, useMemo, useEffect, useRef } from 'react';
import { UserPlus, ClipboardList, CheckCircle2, Clock, Pencil, Search, Briefcase, QrCode, ArrowLeft, RefreshCw } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useWorkers } from '../../context/WorkerContext';
import { STAGES, STAGE_META } from '../../types/constants';
import { formatTimestamp } from '../../services/validationService';
import { filterWorkersByDateRange } from '../../services/reportService';
import { Step1HR } from './Step1HR';
import { SubmittedHrSummary } from './SubmittedHrSummary';
import { WorkerQrCode } from '../common/WorkerQrCode';
import { DateFilterBar } from '../common/DateFilterBar';

const normGovRef = (v) => String(v || '').replace(/[\s-]+/g, '').trim().toUpperCase();

export const ContractorPortalPage = () => {
  const { currentUser } = useAuth();
  const { workers = [], dropdownMasters = {}, registerWorkerHR, updateWorkerHR, isSyncing, refreshWorkers, retryPendingOutbox, isFlushingOutbox } = useWorkers();

  const [activeTab, setActiveTab] = useState('SUBMIT'); // 'SUBMIT' | 'SUBMISSIONS'
  const [submittedWorker, setSubmittedWorker] = useState(null);
  const [editingWorker, setEditingWorker] = useState(null);
  const [formResetKey, setFormResetKey] = useState(0);
  const formEpochRef = useRef(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [dateBasis, setDateBasis] = useState('STAGE');

  useEffect(() => {
    if (!submittedWorker?.id) return;
    const subId = submittedWorker.hr?.clientSubmissionId;
    const targetGov = normGovRef(submittedWorker.hr?.idProofRef);
    const latest = workers.find(w =>
      w.id === submittedWorker.id ||
      (subId && w.hr?.clientSubmissionId === subId) ||
      (targetGov && normGovRef(w.hr?.idProofRef) === targetGov)
    );
    if (latest && (Boolean(latest._pendingLocalSync) !== Boolean(submittedWorker._pendingLocalSync) || latest.id !== submittedWorker.id)) {
      setSubmittedWorker(latest);
    }
  }, [workers, submittedWorker]);

  const mySubmissions = useMemo(() => {
    const userEmail = String(currentUser?.email || '').toLowerCase();
    return workers.filter(w => {
      const subRole = w.hr?.submittedByRole;
      const subEmail = String(w.hr?.submittedByEmail || '').toLowerCase();
      if (userEmail && subEmail) return subEmail === userEmail;
      return subRole === 'CONTRACTOR';
    });
  }, [workers, currentUser]);

  const filteredSubmissions = useMemo(() => {
    const dateScoped = filterWorkersByDateRange(mySubmissions, fromDate, toDate, {
      dateBasis,
      role: 'CONTRACTOR'
    });
    const q = searchQuery.trim().toLowerCase();
    if (!q) return dateScoped;
    return dateScoped.filter(w => {
      const hay = [
        w.id,
        w.assignedWorkerId,
        w.hr?.tokenNumber,
        w.hr?.fullName,
        w.hr?.mobileNumber,
        w.hr?.idProofRef,
        w.hr?.contractorName,
        w.hr?.trade
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [mySubmissions, searchQuery, fromDate, toDate, dateBasis]);

  const pendingCount = mySubmissions.filter(w => w.stage === STAGES.HR).length;
  const acceptedCount = mySubmissions.filter(w => w.stage > STAGES.HR || w.stage === STAGES.COMPLETED).length;

  const handleCreateSubmit = async (hrData) => {
    const epoch = formEpochRef.current;
    const saved = await registerWorkerHR(hrData);
    if (saved && formEpochRef.current === epoch) {
      setSubmittedWorker(saved);
    }
    return saved;
  };

  const handleStartNextWorker = () => {
    formEpochRef.current += 1;
    setSubmittedWorker(null);
    setFormResetKey(k => k + 1);
  };

  const handleEditSubmit = async (hrData) => {
    if (!editingWorker) return { ok: false };
    const res = await updateWorkerHR(editingWorker.id, hrData);
    if (res?.ok !== false) {
      setEditingWorker(null);
    }
    return res;
  };

  if (editingWorker) {
    return (
      <div>
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '1.25rem',
          paddingBottom: '0.85rem',
          borderBottom: '1px solid var(--border-light)',
          flexWrap: 'wrap',
          gap: '0.75rem'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setEditingWorker(null)}>
              <ArrowLeft size={16} />
              <span>Back to Submissions</span>
            </button>
            <div>
              <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                Contractor Portal • Edit Pending Submission
              </div>
              <h2 style={{ fontSize: '1.3rem', fontWeight: 800, margin: 0 }}>
                Editing: {editingWorker.hr?.fullName} ({editingWorker.assignedWorkerId || editingWorker.id})
              </h2>
            </div>
          </div>
          <span className="badge badge-warning">Pending HR Review</span>
        </div>

        <div style={{ maxWidth: '980px', margin: '0 auto' }}>
          <Step1HR
            key={editingWorker.id}
            initialData={{ ...editingWorker.hr, assignedWorkerId: editingWorker.assignedWorkerId, id: editingWorker.id }}
            onSave={handleEditSubmit}
            isReadOnly={false}
            submitLabel="Update Submitted Details"
          />
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Header Banner */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '1rem',
        marginBottom: '1.5rem'
      }}>
        <div>
          <div style={{ fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)' }}>
            Contractor Agency Intake Portal • Pre-HR Submission
          </div>
          <h1 style={{ fontSize: '1.55rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
            Worker Registration &amp; Submission Tracker
          </h1>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
            Enter all Stage 1 worker details and submit to HR Operations for verification and approval.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            id="btn-contractor-tab-submit"
            className={`btn ${activeTab === 'SUBMIT' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setActiveTab('SUBMIT')}
          >
            <UserPlus size={16} />
            <span>Submit Worker Details</span>
          </button>
          <button
            type="button"
            id="btn-contractor-tab-list"
            className={`btn ${activeTab === 'SUBMISSIONS' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setActiveTab('SUBMISSIONS')}
          >
            <ClipboardList size={16} />
            <span>My Submissions ({mySubmissions.length})</span>
          </button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="dashboard-grid" style={{ marginBottom: '1.5rem' }}>
        <div className="stat-card">
          <div className="stat-info">
            <h3>Total Submitted</h3>
            <div className="stat-value">{mySubmissions.length}</div>
            <div className="stat-sub">Candidates entered by Contractor</div>
          </div>
          <div className="stat-icon" style={{ backgroundColor: 'var(--info-bg)', color: 'var(--info-solid)' }}>
            <Briefcase size={22} />
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-info">
            <h3>Pending HR Review</h3>
            <div className="stat-value" style={{ color: 'var(--warning-solid)' }}>{pendingCount}</div>
            <div className="stat-sub">Awaiting HR acceptance</div>
          </div>
          <div className="stat-icon" style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning-solid)' }}>
            <Clock size={22} />
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-info">
            <h3>Accepted by HR</h3>
            <div className="stat-value" style={{ color: 'var(--success-solid)' }}>{acceptedCount}</div>
            <div className="stat-sub">Approved &amp; routed to pipeline</div>
          </div>
          <div className="stat-icon" style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success-solid)' }}>
            <CheckCircle2 size={22} />
          </div>
        </div>
      </div>

      {activeTab === 'SUBMIT' ? (
        submittedWorker ? (
          <div style={{
            maxWidth: '780px',
            margin: '1.5rem auto',
            backgroundColor: 'var(--bg-surface)',
            border: `2px solid ${submittedWorker._pendingLocalSync ? '#D97706' : 'var(--success-solid, #059669)'}`,
            borderRadius: 'var(--radius-lg)',
            padding: '2rem',
            textAlign: 'center',
            boxShadow: 'var(--shadow-md)'
          }}>
            <div style={{
              width: '54px',
              height: '54px',
              borderRadius: '50%',
              backgroundColor: submittedWorker._pendingLocalSync ? '#FEF3C7' : 'var(--success-bg)',
              color: submittedWorker._pendingLocalSync ? '#B45309' : 'var(--success-solid)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 1rem'
            }}>
              {submittedWorker._pendingLocalSync ? <Clock size={28} /> : <CheckCircle2 size={28} />}
            </div>

            <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-primary)', marginBottom: '0.35rem' }}>
              {submittedWorker._pendingLocalSync
                ? 'Saved in Pending Sync Queue (Server Timed Out)'
                : 'Submitted Successfully for HR Review'}
            </h3>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '1.25rem' }}>
              <strong>{submittedWorker.hr?.fullName}</strong> ({submittedWorker.assignedWorkerId || submittedWorker.id})
              {submittedWorker.hr?.tokenNumber ? ` • Token: ${submittedWorker.hr.tokenNumber}` : ''}
              {submittedWorker._pendingLocalSync
                ? ' is safely stored in your browser outbox and auto-syncs in the background. You can submit the next worker immediately.'
                : ' has been queued for HR review and acceptance.'}
            </p>
            {submittedWorker._pendingLocalSync && (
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
              <WorkerQrCode worker={submittedWorker} size={170} showActions={true} />
            </div>

            <div style={{ marginBottom: '1.35rem' }}>
              <div style={{ textAlign: 'left', fontSize: '0.78rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>
                Submitted Information Summary
              </div>
              <SubmittedHrSummary
                data={submittedWorker.hr}
                assignedWorkerId={submittedWorker.assignedWorkerId || submittedWorker.id}
                divisionMasters={dropdownMasters?.cwmsDivisions}
                siteMasters={dropdownMasters?.cwmsSites}
                compact={true}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`btn ${submittedWorker._pendingLocalSync ? 'btn-primary' : 'btn-secondary'}`}
                onClick={handleStartNextWorker}
              >
                <UserPlus size={16} />
                <span>Submit Another Worker</span>
              </button>
              <button
                type="button"
                className={`btn ${submittedWorker._pendingLocalSync ? 'btn-secondary' : 'btn-primary'}`}
                onClick={() => {
                  setSubmittedWorker(null);
                  setActiveTab('SUBMISSIONS');
                }}
              >
                <QrCode size={16} />
                <span>View My Submissions</span>
              </button>
            </div>
          </div>
        ) : (
          <div style={{ maxWidth: '980px', margin: '0 auto' }}>
            <Step1HR
              key={formResetKey}
              initialData={null}
              onSave={handleCreateSubmit}
              onContinueInBackground={handleStartNextWorker}
              isReadOnly={false}
              submitLabel="Submit Candidate for HR Review"
            />
          </div>
        )
      ) : (
        <div className="table-card">
          <div className="table-header-toolbar">
            <div className="table-title-area">
              <h2>Submitted Candidate Register</h2>
              <p>Showing {filteredSubmissions.length} submitted record(s)</p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', width: '100%', maxWidth: '380px' }}>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center', flex: '1 1 200px' }}>
                <Search size={15} style={{ position: 'absolute', left: '0.7rem', color: 'var(--text-muted)', pointerEvents: 'none' }} />
                <input
                  type="text"
                  className="form-control"
                  style={{ paddingLeft: '2.1rem', width: 'min(100%, 260px)', fontSize: '0.82rem' }}
                  placeholder="Name, Token No., Emp ID, Aadhaar..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => refreshWorkers && refreshWorkers(false, true)}
                disabled={isSyncing}
              >
                Refresh
              </button>
            </div>
          </div>

          <DateFilterBar
            idPrefix="contractor-portal-date"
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
            stageLabel="Submission Date"
          />

          <div className="data-table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Employee ID</th>
                  <th>Token No.</th>
                  <th>Worker Name</th>
                  <th>Trade &amp; Contractor</th>
                  <th>Aadhaar / ID Ref</th>
                  <th>Review Status</th>
                  <th>Submitted At</th>
                  <th style={{ textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredSubmissions.length === 0 ? (
                  <tr>
                    <td colSpan="8" style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-muted)' }}>
                      No contractor submissions found yet. Use &ldquo;Submit Worker Details&rdquo; to register candidates.
                    </td>
                  </tr>
                ) : (
                  filteredSubmissions.map(w => {
                    const isPendingHR = w.stage === STAGES.HR;
                    const stageMeta = STAGE_META[w.stage] || { label: 'In Pipeline', color: 'info' };
                    return (
                      <tr key={w.id}>
                        <td>
                          <div style={{ fontFamily: 'var(--font-family-mono)', fontWeight: 700 }}>{w.assignedWorkerId || w.id}</div>
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Ref: {w.id}</div>
                        </td>
                        <td>
                          {w.hr?.tokenNumber ? (
                            <span className="badge badge-info" style={{ fontFamily: 'var(--font-family-mono)' }}>{w.hr.tokenNumber}</span>
                          ) : (
                            <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>—</span>
                          )}
                        </td>
                        <td>
                          <div style={{ fontWeight: 700 }}>{w.hr?.fullName || 'Unnamed'}</div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{w.hr?.mobileNumber || '—'}</div>
                        </td>
                        <td>
                          <span className="badge badge-purple">{w.hr?.trade || '—'}</span>
                          <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                            {w.hr?.contractorName || '—'}
                          </div>
                        </td>
                        <td style={{ fontFamily: 'var(--font-family-mono)', fontSize: '0.78rem' }}>
                          {w.hr?.idProofRef || '—'}
                        </td>
                        <td>
                          {isPendingHR ? (
                            <span className="badge badge-warning">Pending HR Review</span>
                          ) : (
                            <span className={`badge badge-${stageMeta.color}`}>
                              Accepted • {stageMeta.label}
                            </span>
                          )}
                        </td>
                        <td style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                          {formatTimestamp(w.hr?.submittedAt || w.createdAt)}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          {isPendingHR ? (
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ padding: '0.32rem 0.7rem', fontSize: '0.76rem' }}
                              onClick={() => setEditingWorker(w)}
                            >
                              <Pencil size={13} />
                              <span>Edit Details</span>
                            </button>
                          ) : (
                            <span style={{ fontSize: '0.74rem', color: 'var(--success-text)', fontWeight: 700 }}>
                              Locked (HR Accepted)
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default ContractorPortalPage;
