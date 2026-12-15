import React, { useState, useEffect, useMemo } from 'react';
import { Filter, ShieldCheck, RefreshCw, Lock, Download, ChevronLeft, ChevronRight, Database, CloudOff, BadgeCheck, X } from 'lucide-react';
import { getAuditLogs } from '../../services/auditService';
import { apiGetAuditLogsWithMeta } from '../../services/apiService';
import { filterRecordsByDateRange } from '../../services/dateFilterUtils';
import { exportAoaToExcelFile } from '../../services/excelExport';
import { useWorkers } from '../../context/WorkerContext';
import { getWorkerEmployeeIds, compactSearchToken } from '../../services/workerSearchUtils';
import { ROLES, ROLE_LABELS } from '../../types/constants';
import { SearchableSelect } from '../common/SearchableSelect';
import { DateFilterBar } from '../common/DateFilterBar';

const PAGE_SIZE_OPTIONS = [
  { value: 100, label: '100 / page' },
  { value: 250, label: '250 / page' },
  { value: 500, label: '500 / page' },
  { value: 0, label: 'All rows' }
];

export const AuditLogViewer = () => {
  const { workers = [] } = useWorkers();
  const [logs, setLogs] = useState([]);
  const [ledgerSource, setLedgerSource] = useState('FABRIC_SQL');
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [filterRole, setFilterRole] = useState('ALL');
  const [filterAction, setFilterAction] = useState('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [employeeIdFilter, setEmployeeIdFilter] = useState('');
  const [search, setSearch] = useState('');
  const [pageSize, setPageSize] = useState(100);
  const [currentPage, setCurrentPage] = useState(1);
  const [isLoading, setIsLoading] = useState(false);

  const workerByKeyMap = useMemo(() => {
    const map = new Map();
    (workers || []).forEach(w => {
      if (!w || typeof w !== 'object') return;
      getWorkerEmployeeIds(w).forEach(idVal => {
        const key = idVal.toUpperCase();
        if (!map.has(key)) map.set(key, w);
      });
    });
    return map;
  }, [workers]);

  const getLogEmployeeMeta = useMemo(() => {
    return (log) => {
      const lookupKeys = [log?.workerId, log?.assignedWorkerId, log?.employeeId]
        .map(v => String(v || '').trim().toUpperCase())
        .filter(Boolean);
      let matchedWorker = null;
      for (const k of lookupKeys) {
        if (workerByKeyMap.has(k)) {
          matchedWorker = workerByKeyMap.get(k);
          break;
        }
      }
      const workerIds = matchedWorker ? getWorkerEmployeeIds(matchedWorker) : [];
      const logIds = [
        log?.employeeId,
        log?.assignedWorkerId,
        log?.workerId,
        ...(Array.isArray(log?.allEmployeeIds) ? log.allEmployeeIds : [])
      ].filter(Boolean);
      const allIds = Array.from(new Set([...workerIds, ...logIds].map(v => String(v).trim()).filter(Boolean)));
      const primaryEmployeeId = String(
        matchedWorker?.assignedWorkerId || log?.assignedWorkerId || log?.employeeId || ''
      ).trim();
      const resolvedWorkerName = log?.workerName || matchedWorker?.hr?.fullName || '';
      return { primaryEmployeeId, allIds, resolvedWorkerName };
    };
  }, [workerByKeyMap]);

  const reloadLogs = async () => {
    setIsLoading(true);
    try {
      const meta = await apiGetAuditLogsWithMeta();
      setLogs(Array.isArray(meta?.logs) ? meta.logs : []);
      setLedgerSource(meta?.source || 'FABRIC_SQL');
      setPendingSyncCount(Number(meta?.pendingSyncCount || 0));
    } catch (e) {
      const localLogs = getAuditLogs();
      setLogs(localLogs);
      setLedgerSource('LOCAL_BROWSER_CACHE');
      setPendingSyncCount(localLogs.length);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    reloadLogs();
  }, []);

  const availableActions = useMemo(() => {
    const set = new Set();
    logs.forEach(log => {
      if (log?.action) set.add(String(log.action).trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const dateScoped = filterRecordsByDateRange(logs, fromDate, toDate, (l) => l?.timestamp);
    const empCompact = compactSearchToken(employeeIdFilter);
    const q = search.trim().toLowerCase();
    const qCompact = compactSearchToken(search);

    return dateScoped.filter(log => {
      if (filterRole !== 'ALL' && log.role !== filterRole) return false;
      if (filterAction !== 'ALL' && log.action !== filterAction) return false;

      const { allIds, resolvedWorkerName } = getLogEmployeeMeta(log);

      if (empCompact) {
        const matchEmpId = allIds.some(idVal => compactSearchToken(idVal).includes(empCompact))
          || compactSearchToken(log.details).includes(empCompact);
        if (!matchEmpId) return false;
      }

      if (q) {
        const matchAction = (log.action || '').toLowerCase().includes(q);
        const matchWorker = resolvedWorkerName.toLowerCase().includes(q)
          || (log.workerId || '').toLowerCase().includes(q)
          || allIds.some(idVal => idVal.toLowerCase().includes(q) || (qCompact && compactSearchToken(idVal).includes(qCompact)));
        const matchDetails = (log.details || '').toLowerCase().includes(q)
          || (qCompact && compactSearchToken(log.details).includes(qCompact));
        const matchEmail = (log.userEmail || '').toLowerCase().includes(q);
        const matchIp = (log.ip || log.ipAddress || '').toLowerCase().includes(q);
        return matchAction || matchWorker || matchDetails || matchEmail || matchIp;
      }
      return true;
    });
  }, [logs, fromDate, toDate, filterRole, filterAction, employeeIdFilter, search, getLogEmployeeMeta]);

  useEffect(() => {
    setCurrentPage(1);
  }, [filterRole, filterAction, fromDate, toDate, employeeIdFilter, search, pageSize]);

  const totalPages = pageSize > 0 ? Math.max(1, Math.ceil(filteredLogs.length / pageSize)) : 1;
  const safePage = Math.min(currentPage, totalPages);

  const visibleLogs = useMemo(() => {
    if (pageSize <= 0) return filteredLogs;
    const startIdx = (safePage - 1) * pageSize;
    return filteredLogs.slice(startIdx, startIdx + pageSize);
  }, [filteredLogs, pageSize, safePage]);

  const handleExportExcel = () => {
    if (filteredLogs.length === 0) return;
    const headers = [
      'Timestamp',
      'Department / Role',
      'Performed By',
      'System Action',
      'Employee ID',
      'Target Worker',
      'Target System ID',
      'Audit Details & Parameters',
      'Gateway IP'
    ];
    const rows = filteredLogs.map(log => {
      const { primaryEmployeeId, resolvedWorkerName } = getLogEmployeeMeta(log);
      return [
        log.timestamp ? new Date(log.timestamp).toLocaleString() : '',
        log.role || '',
        log.userEmail || 'System',
        log.action || '',
        primaryEmployeeId || '',
        resolvedWorkerName || '',
        log.workerId || '',
        log.details || '',
        log.ip || log.ipAddress || ''
      ];
    });
    const dateSuffix = new Date().toISOString().slice(0, 10);
    exportAoaToExcelFile(headers, rows, 'Audit Trail', `Lloyd_Audit_Trail_${dateSuffix}.xlsx`);
  };

  const isFabricLive = ledgerSource === 'FABRIC_SQL';
  const rangeStart = filteredLogs.length === 0 ? 0 : (pageSize > 0 ? (safePage - 1) * pageSize + 1 : 1);
  const rangeEnd = pageSize > 0 ? Math.min(safePage * pageSize, filteredLogs.length) : filteredLogs.length;

  return (
    <div>
      {/* Header */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: '1.25rem',
        flexWrap: 'wrap',
        gap: '1rem'
      }}>
        <div>
          <h2 style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <ShieldCheck size={24} color="var(--purple-solid)" />
            <span>System Compliance & Immutable Audit Trail</span>
          </h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
            Conforming to OWASP ASVS 5.0 and BRD Chapter 4: Complete Fabric SQL audit history of every user login, stage workflow, master update & push.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.4rem',
            padding: '0.45rem 0.85rem',
            borderRadius: '6px',
            backgroundColor: isFabricLive ? 'rgba(16, 185, 129, 0.1)' : 'rgba(245, 158, 11, 0.12)',
            border: `1px solid ${isFabricLive ? 'rgba(16, 185, 129, 0.28)' : 'rgba(245, 158, 11, 0.32)'}`,
            color: isFabricLive ? '#10B981' : '#D97706',
            fontSize: '0.78rem',
            fontWeight: 700
          }}>
            {isFabricLive ? <Database size={13} /> : <CloudOff size={13} />}
            <span>{isFabricLive ? 'Fabric SQL Ledger' : 'Local Cache Fallback'}</span>
            {pendingSyncCount > 0 && (
              <span style={{ opacity: 0.9 }}>({pendingSyncCount} pending sync)</span>
            )}
          </div>

          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.4rem',
            padding: '0.45rem 0.85rem',
            borderRadius: '6px',
            backgroundColor: 'rgba(16, 185, 129, 0.1)',
            border: '1px solid rgba(16, 185, 129, 0.25)',
            color: '#10B981',
            fontSize: '0.78rem',
            fontWeight: 700
          }}>
            <Lock size={13} />
            <span>Immutable Ledger</span>
          </div>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleExportExcel}
            disabled={isLoading || filteredLogs.length === 0}
            title="Export filtered audit logs to Excel (.xlsx)"
          >
            <Download size={14} />
            <span>Export Excel</span>
          </button>

          <button type="button" className="btn btn-secondary" onClick={reloadLogs} disabled={isLoading}>
            <RefreshCw size={14} className={isLoading ? 'spin' : ''} />
            <span>{isLoading ? 'Syncing...' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* Filter Toolbar + Date Filter */}
      <div style={{
        backgroundColor: 'var(--bg-surface)',
        border: '1px solid var(--border-light)',
        borderRadius: 'var(--radius-lg)',
        marginBottom: '1.25rem',
        overflow: 'hidden'
      }}>
        <div style={{
          padding: '1.1rem 1.25rem',
          display: 'flex',
          alignItems: 'center',
          gap: '0.85rem',
          flexWrap: 'wrap'
        }}>
          <div style={{ flex: '1 1 220px', minWidth: 'min(100%, 220px)', position: 'relative' }}>
            <BadgeCheck size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--brand-primary)', pointerEvents: 'none' }} aria-hidden="true" />
            <input
              id="audit-empid-search"
              type="text"
              className="form-input"
              style={{ paddingLeft: '32px', paddingRight: employeeIdFilter ? '32px' : '12px', fontFamily: 'var(--font-family-mono)', fontSize: '0.82rem' }}
              placeholder="Search by Employee ID (e.g. GRY1001150023)..."
              aria-label="Filter audit logs by Employee ID"
              value={employeeIdFilter}
              onChange={(e) => setEmployeeIdFilter(e.target.value)}
            />
            {employeeIdFilter && (
              <button
                type="button"
                onClick={() => setEmployeeIdFilter('')}
                aria-label="Clear Employee ID filter"
                style={{
                  position: 'absolute',
                  right: '4px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  padding: '6px'
                }}
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div style={{ flex: '1 1 230px', minWidth: 'min(100%, 230px)' }}>
            <input
              id="audit-general-search"
              type="text"
              className="form-input"
              placeholder="Search Employee ID, action, worker, user email, IP..."
              aria-label="Search audit logs"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: '200px' }}>
            <Filter size={16} color="var(--text-muted)" />
            <SearchableSelect
              className="filter-select"
              value={filterRole}
              onChange={(e) => setFilterRole(e.target.value)}
            >
              <option value="ALL">All Department Roles</option>
              {Object.keys(ROLES).map(r => (
                <option key={r} value={r}>{ROLE_LABELS[r] || r}</option>
              ))}
            </SearchableSelect>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: '220px' }}>
            <SearchableSelect
              className="filter-select"
              value={filterAction}
              onChange={(e) => setFilterAction(e.target.value)}
            >
              <option value="ALL">All System Actions ({availableActions.length})</option>
              {availableActions.map(act => (
                <option key={act} value={act}>{act}</option>
              ))}
            </SearchableSelect>
          </div>

          <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginLeft: 'auto' }}>
            Filtered: <strong>{filteredLogs.length.toLocaleString()}</strong> / {logs.length.toLocaleString()} events
          </div>
        </div>

        <DateFilterBar
          idPrefix="audit-log-date"
          fromDate={fromDate}
          toDate={toDate}
          onFromDateChange={setFromDate}
          onToDateChange={setToDate}
          onReset={() => {
            setFromDate('');
            setToDate('');
          }}
          showDateBasis={false}
          label="Audit Date:"
          style={{ borderTop: '1px solid var(--border-light)', borderBottom: 'none' }}
        />
      </div>

      {/* Audit Log Table */}
      <div className="table-card">
        <div className="data-table-wrapper">
          <table className="data-table">
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Department / Role</th>
                <th>Performed By</th>
                <th>System Action</th>
                <th>Target Worker</th>
                <th>Audit Details & Parameters</th>
                <th>Gateway IP</th>
              </tr>
            </thead>
            <tbody>
              {visibleLogs.length === 0 ? (
                <tr>
                  <td colSpan="7" style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--text-muted)' }}>
                    {logs.length === 0
                      ? 'No audit records logged yet. Stage updates and approvals will appear here automatically.'
                      : 'No audit records match the selected date, role, action, or search filters.'}
                  </td>
                </tr>
              ) : (
                visibleLogs.map((log, idx) => {
                  const actionUpper = String(log.action || '').toUpperCase();
                  const isDangerAction = actionUpper.includes('FLAGGED') || actionUpper.includes('FAILED') || actionUpper.includes('BLOCKED') || actionUpper.includes('DELETED') || actionUpper.includes('REMOVED');
                  const isSuccessAction = actionUpper.includes('FIT') || actionUpper.includes('COMPLETED') || actionUpper.includes('PUSHED') || actionUpper.includes('CREATED') || actionUpper.includes('TRANSFER');
                  return (
                    <tr key={log.id || log.logId || idx}>
                      <td style={{ fontSize: '0.75rem', fontFamily: 'var(--font-family-mono)', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                        {log.timestamp ? new Date(log.timestamp).toLocaleString() : '—'}
                      </td>
                      <td>
                        <span className="badge badge-purple" style={{ fontSize: '0.7rem' }}>
                          {log.role}
                        </span>
                      </td>
                      <td style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', maxWidth: '180px', wordBreak: 'break-word' }}>
                        {log.userEmail || 'System'}
                      </td>
                      <td>
                        <span style={{
                          fontFamily: 'var(--font-family-mono)',
                          fontSize: '0.74rem',
                          fontWeight: 700,
                          color: isDangerAction ? 'var(--danger-solid)' : (isSuccessAction ? 'var(--success-solid)' : 'var(--info-solid)')
                        }}>
                          {log.action}
                        </span>
                      </td>
                      <td>
                        {(() => {
                          const { primaryEmployeeId, resolvedWorkerName } = getLogEmployeeMeta(log);
                          return (
                            <>
                              <div style={{ fontWeight: 600, fontSize: '0.825rem' }}>{resolvedWorkerName || '—'}</div>
                              {primaryEmployeeId && (
                                <div style={{
                                  display: 'inline-block',
                                  marginTop: '2px',
                                  marginRight: '4px',
                                  fontFamily: 'var(--font-family-mono)',
                                  fontWeight: 700,
                                  fontSize: '0.7rem',
                                  color: 'var(--brand-primary)',
                                  backgroundColor: 'rgba(232, 35, 41, 0.08)',
                                  padding: '1px 5px',
                                  borderRadius: '4px'
                                }}>
                                  {primaryEmployeeId}
                                </div>
                              )}
                              <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontFamily: 'var(--font-family-mono)' }}>
                                {log.workerId}
                              </span>
                            </>
                          );
                        })()}
                      </td>
                      <td style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', maxWidth: '360px' }}>
                        {log.details}
                      </td>
                      <td style={{ fontSize: '0.725rem', color: 'var(--text-muted)', fontFamily: 'var(--font-family-mono)' }}>
                        {log.ip || log.ipAddress || '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.75rem',
          padding: '0.85rem 1.25rem',
          borderTop: '1px solid var(--border-light)',
          backgroundColor: 'var(--bg-surface)',
          fontSize: '0.8rem',
          color: 'var(--text-muted)'
        }}>
          <div>
            Showing <strong>{rangeStart.toLocaleString()}</strong>–<strong>{rangeEnd.toLocaleString()}</strong> of <strong>{filteredLogs.length.toLocaleString()}</strong> matching records
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <label htmlFor="audit-page-size" style={{ fontSize: '0.78rem' }}>Rows:</label>
            <select
              id="audit-page-size"
              className="filter-select"
              style={{ width: 'auto', minWidth: '110px', padding: '0.28rem 0.55rem', fontSize: '0.78rem' }}
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
            >
              {PAGE_SIZE_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>

            {pageSize > 0 && (
              <>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.28rem 0.65rem', fontSize: '0.78rem' }}
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                >
                  <ChevronLeft size={14} />
                  <span>Prev</span>
                </button>
                <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                  Page {safePage} of {totalPages}
                </span>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.28rem 0.65rem', fontSize: '0.78rem' }}
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                >
                  <span>Next</span>
                  <ChevronRight size={14} />
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
