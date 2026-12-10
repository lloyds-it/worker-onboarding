import React, { useState, useMemo } from 'react';
import {
  CheckCircle2,
  Clock,
  Pencil,
  Search,
  ArrowLeft,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ClipboardCheck,
  UserCheck
} from 'lucide-react';
import { useWorkers } from '../../context/WorkerContext';
import { STAGES, STAGE_META } from '../../types/constants';
import { formatTimestamp, validateHRStep } from '../../services/validationService';
import { filterWorkersByDateRange } from '../../services/reportService';
import { Step1HR } from './Step1HR';
import { DateFilterBar } from '../common/DateFilterBar';

export const ContractorReviewPage = ({ onBack }) => {
  const { workers = [], updateWorkerHR, showToast, isSyncing, refreshWorkers } = useWorkers();

  const [reviewTab, setReviewTab] = useState('PENDING'); // 'PENDING' | 'ACCEPTED' | 'ALL'
  const [selectedWorker, setSelectedWorker] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [dateBasis, setDateBasis] = useState('STAGE');
  const [sortConfig, setSortConfig] = useState({ key: 'createdAt', direction: 'desc' });
  const [acceptingId, setAcceptingId] = useState(null);

  const contractorWorkers = useMemo(() => {
    return workers.filter(
      w => w.stage === STAGES.HR || w.status === 'PENDING_HR_REVIEW' || w.hr?.submittedByRole === 'CONTRACTOR'
    );
  }, [workers]);

  const dateScopedContractorWorkers = useMemo(() => {
    return filterWorkersByDateRange(contractorWorkers, fromDate, toDate, {
      dateBasis,
      role: 'CONTRACTOR'
    });
  }, [contractorWorkers, fromDate, toDate, dateBasis]);

  const pendingWorkers = useMemo(
    () => dateScopedContractorWorkers.filter(w => w.stage === STAGES.HR || w.status === 'PENDING_HR_REVIEW'),
    [dateScopedContractorWorkers]
  );

  const acceptedWorkers = useMemo(
    () => dateScopedContractorWorkers.filter(w => w.stage !== STAGES.HR && w.status !== 'PENDING_HR_REVIEW'),
    [dateScopedContractorWorkers]
  );

  const filteredWorkers = useMemo(() => {
    const base = reviewTab === 'PENDING'
      ? pendingWorkers
      : (reviewTab === 'ACCEPTED' ? acceptedWorkers : dateScopedContractorWorkers);

    const q = searchQuery.trim().toLowerCase();
    const searched = q
      ? base.filter(w => {
        const hay = [
          w.id,
          w.assignedWorkerId,
          w.hr?.tokenNumber,
          w.hr?.fullName,
          w.hr?.fatherHusbandName,
          w.hr?.mobileNumber,
          w.hr?.idProofRef,
          w.hr?.contractorName,
          w.hr?.contractorCode,
          w.hr?.trade,
          w.hr?.submittedBy
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      })
      : base;

    const dir = sortConfig.direction === 'asc' ? 1 : -1;
    return [...searched].sort((a, b) => {
      let va = '';
      let vb = '';
      switch (sortConfig.key) {
        case 'assignedWorkerId':
          va = a.assignedWorkerId || a.id || '';
          vb = b.assignedWorkerId || b.id || '';
          break;
        case 'tokenNumber':
          va = a.hr?.tokenNumber || '';
          vb = b.hr?.tokenNumber || '';
          break;
        case 'fullName':
          va = a.hr?.fullName || '';
          vb = b.hr?.fullName || '';
          break;
        case 'contractorName':
          va = a.hr?.contractorName || '';
          vb = b.hr?.contractorName || '';
          break;
        case 'trade':
          va = a.hr?.trade || '';
          vb = b.hr?.trade || '';
          break;
        case 'stage':
          return (Number(a.stage || 0) - Number(b.stage || 0)) * dir;
        case 'createdAt':
        default:
          return (new Date(a.hr?.submittedAt || a.createdAt || 0).getTime() - new Date(b.hr?.submittedAt || b.createdAt || 0).getTime()) * dir;
      }
      return String(va).localeCompare(String(vb), undefined, { numeric: true, sensitivity: 'base' }) * dir;
    });
  }, [reviewTab, pendingWorkers, acceptedWorkers, dateScopedContractorWorkers, searchQuery, sortConfig]);

  const toggleSort = (key) => {
    setSortConfig(prev =>
      prev.key === key
        ? { key, direction: prev.direction === 'asc' ? 'desc' : 'asc' }
        : { key, direction: 'asc' }
    );
  };

  const renderSortIcon = (key) => {
    if (sortConfig.key !== key) return <ArrowUpDown size={12} style={{ opacity: 0.45 }} />;
    return sortConfig.direction === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />;
  };

  const handleQuickAccept = async (worker) => {
    const validation = validateHRStep(
      { ...worker.hr, assignedWorkerId: worker.assignedWorkerId },
      { existingWorkers: workers, currentWorkerId: worker.id }
    );
    if (!validation.isValid) {
      const firstErr = Object.values(validation.errors)[0];
      showToast(`Please review & complete required fields before accepting: ${firstErr}`, 'warning');
      setSelectedWorker(worker);
      return;
    }

    setAcceptingId(worker.id);
    try {
      await updateWorkerHR(worker.id, { ...worker.hr, assignedWorkerId: worker.assignedWorkerId }, { acceptToMedical: true });
    } finally {
      setAcceptingId(null);
    }
  };

  const handleReviewSaveAndAccept = async (hrData) => {
    if (!selectedWorker) return;
    const isPending = selectedWorker.stage === STAGES.HR || selectedWorker.status === 'PENDING_HR_REVIEW';
    const res = await updateWorkerHR(selectedWorker.id, hrData, { acceptToMedical: isPending });
    if (res?.ok !== false) {
      setSelectedWorker(null);
    }
  };

  if (selectedWorker) {
    const isPending = selectedWorker.stage === STAGES.HR || selectedWorker.status === 'PENDING_HR_REVIEW';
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
            <button type="button" className="btn btn-secondary" onClick={() => setSelectedWorker(null)}>
              <ArrowLeft size={16} />
              <span>Back to Review Queue</span>
            </button>
            <div>
              <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                HR Review of Contractor Submission
              </div>
              <h2 style={{ fontSize: '1.3rem', fontWeight: 800, margin: 0 }}>
                Review &amp; Edit: {selectedWorker.hr?.fullName} ({selectedWorker.assignedWorkerId || selectedWorker.id})
                {selectedWorker.hr?.tokenNumber ? ` • Token: ${selectedWorker.hr.tokenNumber}` : ''}
              </h2>
            </div>
          </div>

          <span className={`badge badge-${isPending ? 'warning' : 'success'}`}>
            {isPending ? 'Pending HR Verification' : 'Accepted by HR'}
          </span>
        </div>

        <div style={{ maxWidth: '980px', margin: '0 auto' }}>
          <Step1HR
            key={selectedWorker.id}
            initialData={{ ...selectedWorker.hr, assignedWorkerId: selectedWorker.assignedWorkerId, id: selectedWorker.id }}
            onSave={handleReviewSaveAndAccept}
            isReadOnly={false}
            submitLabel={isPending ? 'Accept & Route to Medical Team' : 'Save HR Details'}
          />
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Header */}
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
            Human Resources • Contractor Intake Review
          </div>
          <h1 style={{ fontSize: '1.55rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <ClipboardCheck size={24} color="var(--brand-primary)" />
            <span>Contractor Submissions Review &amp; Approval</span>
          </h1>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
            Review candidate details submitted via Contractor Login, edit if needed, and accept to route into Medical Screening.
          </p>
        </div>

        {onBack && (
          <button type="button" className="btn btn-secondary" onClick={onBack}>
            <ArrowLeft size={16} />
            <span>Back to Pipeline</span>
          </button>
        )}
      </div>

      {/* KPI Row */}
      <div className="dashboard-grid" style={{ marginBottom: '1.5rem' }}>
        <div className="stat-card">
          <div className="stat-info">
            <h3>Pending HR Review</h3>
            <div className="stat-value" style={{ color: 'var(--warning-solid)' }}>{pendingWorkers.length}</div>
            <div className="stat-sub">Submitted by Contractors awaiting approval</div>
          </div>
          <div className="stat-icon" style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning-solid)' }}>
            <Clock size={22} />
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-info">
            <h3>Reviewed &amp; Accepted</h3>
            <div className="stat-value" style={{ color: 'var(--success-solid)' }}>{acceptedWorkers.length}</div>
            <div className="stat-sub">Approved &amp; routed to Medical/Pipeline</div>
          </div>
          <div className="stat-icon" style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success-solid)' }}>
            <UserCheck size={22} />
          </div>
        </div>
      </div>

      <div className="table-card">
        <div className="table-header-toolbar">
          <div className="table-title-area">
            <h2>Contractor Submitted Candidates</h2>
            <p>Showing {filteredWorkers.length} record(s)</p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', maxWidth: '100%' }}>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center', flex: '1 1 200px' }}>
              <Search size={15} style={{ position: 'absolute', left: '0.7rem', color: 'var(--text-muted)', pointerEvents: 'none' }} />
              <input
                type="text"
                className="form-control"
                style={{ paddingLeft: '2.1rem', width: 'min(100%, 270px)', fontSize: '0.82rem' }}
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
          idPrefix="contractor-review-date"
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

        {/* Sub Tabs */}
        <div style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '0.5rem',
          padding: '0.65rem 1.25rem',
          borderBottom: '1px solid var(--border-light)',
          backgroundColor: 'var(--bg-subtle, #F8FAFC)'
        }}>
          {[
            { id: 'PENDING', label: `Pending Review (${pendingWorkers.length})` },
            { id: 'ACCEPTED', label: `Accepted (${acceptedWorkers.length})` },
            { id: 'ALL', label: `All Contractor Submissions (${dateScopedContractorWorkers.length})` }
          ].map(t => (
            <button
              key={t.id}
              type="button"
              onClick={() => setReviewTab(t.id)}
              className={`pill-tab-btn ${reviewTab === t.id ? 'active' : ''}`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="data-table-wrapper">
          <table className="data-table">
            <thead>
              <tr>
                <th onClick={() => toggleSort('assignedWorkerId')} style={{ cursor: 'pointer' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>Worker ID {renderSortIcon('assignedWorkerId')}</span>
                </th>
                <th onClick={() => toggleSort('tokenNumber')} style={{ cursor: 'pointer' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>Token No. {renderSortIcon('tokenNumber')}</span>
                </th>
                <th onClick={() => toggleSort('fullName')} style={{ cursor: 'pointer' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>Candidate Identity {renderSortIcon('fullName')}</span>
                </th>
                <th onClick={() => toggleSort('contractorName')} style={{ cursor: 'pointer' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>Trade &amp; Contractor {renderSortIcon('contractorName')}</span>
                </th>
                <th>Submitted By</th>
                <th onClick={() => toggleSort('stage')} style={{ cursor: 'pointer' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>Status {renderSortIcon('stage')}</span>
                </th>
                <th onClick={() => toggleSort('createdAt')} style={{ cursor: 'pointer' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>Submitted At {renderSortIcon('createdAt')}</span>
                </th>
                <th style={{ textAlign: 'right' }}>HR Review Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredWorkers.length === 0 ? (
                <tr>
                  <td colSpan="8" style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-muted)' }}>
                    No contractor submissions in this queue.
                  </td>
                </tr>
              ) : (
                filteredWorkers.map(w => {
                  const isPending = w.stage === STAGES.HR || w.status === 'PENDING_HR_REVIEW';
                  const stageMeta = STAGE_META[w.stage] || { label: 'In Progress', color: 'info' };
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
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                          {w.hr?.mobileNumber || '—'} • ID: {w.hr?.idProofRef || '—'}
                        </div>
                      </td>
                      <td>
                        <span className="badge badge-purple">{w.hr?.trade || '—'}</span>
                        <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                          {w.hr?.contractorCode ? `${w.hr.contractorCode} — ` : ''}{w.hr?.contractorName || '—'}
                        </div>
                      </td>
                      <td style={{ fontSize: '0.76rem' }}>
                        <div style={{ fontWeight: 600 }}>{w.hr?.submittedBy || 'Contractor'}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{w.hr?.submittedByEmail || ''}</div>
                      </td>
                      <td>
                        {isPending ? (
                          <span className="badge badge-warning">Pending HR Review</span>
                        ) : (
                          <span className={`badge badge-${stageMeta.color}`}>{stageMeta.label}</span>
                        )}
                      </td>
                      <td style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                        {formatTimestamp(w.hr?.submittedAt || w.createdAt)}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.45rem', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            id={`btn-review-edit-${w.id}`}
                            className="btn btn-secondary"
                            style={{ padding: '0.32rem 0.65rem', fontSize: '0.76rem' }}
                            onClick={() => setSelectedWorker(w)}
                          >
                            <Pencil size={13} />
                            <span>{isPending ? 'Review & Edit' : 'Edit HR'}</span>
                          </button>
                          {isPending && (
                            <button
                              type="button"
                              id={`btn-accept-contractor-${w.id}`}
                              className="btn btn-primary"
                              style={{ padding: '0.32rem 0.7rem', fontSize: '0.76rem' }}
                              disabled={acceptingId === w.id}
                              onClick={() => handleQuickAccept(w)}
                            >
                              <CheckCircle2 size={13} />
                              <span>{acceptingId === w.id ? 'Accepting...' : 'Accept & Route'}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default ContractorReviewPage;
