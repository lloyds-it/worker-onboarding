import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Mail,
  Send,
  Clock,
  Plus,
  X,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Calendar,
  Building2,
  Users,
  Save,
  ShieldCheck,
  Activity
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  apiGetEmailNotificationDiagnostics,
  apiSendTestEmail,
  apiGetDailyReportConfig,
  apiUpdateDailyReportConfig,
  apiGetDailyReportPreview,
  apiSendDailyReportNow
} from '../../services/apiService';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const parseEmailsInput = (raw = '') => {
  const parts = String(raw || '').split(/[\s,;]+/);
  const valid = [];
  const invalid = [];
  for (const p of parts) {
    const clean = p.trim().toLowerCase();
    if (!clean) continue;
    if (EMAIL_RE.test(clean)) {
      if (!valid.includes(clean)) valid.push(clean);
    } else {
      invalid.push(p.trim());
    }
  }
  return { valid, invalid };
};

const STAGE_COVERAGE_META = [
  { role: 'HR', label: 'Step 1: HR Review (Contractor Submissions)' },
  { role: 'MEDICAL', label: 'Step 2: Medical Screening' },
  { role: 'SAFETY', label: 'Step 3: EHS Safety & PPE' },
  { role: 'CWMS', label: 'Step 4: CWMS Data Mapping' },
  { role: 'IT', label: 'Step 5: IT Biometrics & CWMS Push' },
  { role: 'CAMP', label: 'Step 6: Camp Allocation' },
  { role: 'ADMIN', label: 'Admin Alerts (Completion / Unfit)' }
];

const EmailTagEditor = ({
  emails = [],
  onChange,
  placeholder = 'Enter email ID (press Enter or Add)...',
  buttonLabel = 'Add',
  staffOptions = []
}) => {
  const [draft, setDraft] = useState('');
  const [inputErr, setInputErr] = useState('');

  const handleAdd = () => {
    setInputErr('');
    const { valid, invalid } = parseEmailsInput(draft);
    if (invalid.length > 0) {
      setInputErr(`Invalid email format: ${invalid.join(', ')}`);
      return;
    }
    if (valid.length === 0) return;
    const merged = Array.from(new Set([...emails, ...valid]));
    onChange(merged);
    setDraft('');
  };

  const handleQuickAddStaff = (e) => {
    const email = (e.target.value || '').trim().toLowerCase();
    if (!email) return;
    if (!emails.includes(email)) {
      onChange([...emails, email]);
    }
    e.target.value = '';
  };

  return (
    <div>
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
        <input
          type="text"
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            if (inputErr) setInputErr('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleAdd();
            }
          }}
          placeholder={placeholder}
          style={{
            flex: '1 1 240px',
            padding: '0.55rem 0.75rem',
            borderRadius: '8px',
            border: '1px solid var(--border-medium)',
            backgroundColor: 'var(--bg-surface)',
            color: 'var(--text-primary)',
            fontSize: '0.85rem'
          }}
        />
        <button type="button" className="btn btn-primary" onClick={handleAdd} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
          <Plus size={15} />
          <span>{buttonLabel}</span>
        </button>
        {staffOptions.length > 0 && (
          <select
            defaultValue=""
            onChange={handleQuickAddStaff}
            aria-label="Add existing staff email"
            style={{
              padding: '0.55rem 0.65rem',
              borderRadius: '8px',
              border: '1px solid var(--border-medium)',
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              fontSize: '0.82rem',
              maxWidth: '230px'
            }}
          >
            <option value="">+ Pick from staff directory...</option>
            {staffOptions.map(u => (
              <option key={u.id || u.email} value={u.email}>
                {u.name} ({u.role}) — {u.email}
              </option>
            ))}
          </select>
        )}
      </div>
      {inputErr && (
        <div style={{ fontSize: '0.78rem', color: 'var(--danger-solid)', marginBottom: '0.45rem' }}>
          {inputErr}
        </div>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', minHeight: '28px' }}>
        {emails.length === 0 ? (
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
            No email IDs added yet.
          </span>
        ) : (
          emails.map(email => (
            <span
              key={email}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                padding: '0.28rem 0.6rem',
                borderRadius: '999px',
                backgroundColor: 'var(--info-bg)',
                color: 'var(--info-text)',
                border: '1px solid var(--info-border)',
                fontSize: '0.78rem',
                fontWeight: 600
              }}
            >
              <span>{email}</span>
              <button
                type="button"
                onClick={() => onChange(emails.filter(item => item !== email))}
                aria-label={`Remove ${email}`}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'inherit',
                  cursor: 'pointer',
                  padding: 0,
                  display: 'inline-flex',
                  alignItems: 'center'
                }}
              >
                <X size={13} />
              </button>
            </span>
          ))
        )}
      </div>
    </div>
  );
};

export const EmailNotificationsCenter = () => {
  const { users = [], currentUser } = useAuth();

  const [loading, setLoading] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [sendingNow, setSendingNow] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [loadingPreview, setLoadingPreview] = useState(false);

  const [smtpInfo, setSmtpInfo] = useState(null);
  const [stageCoverage, setStageCoverage] = useState({});
  const [emailLogs, setEmailLogs] = useState([]);
  const [logStatusFilter, setLogStatusFilter] = useState('ALL');

  const [config, setConfig] = useState({
    enabled: true,
    sendTimeIst: '19:00',
    recipients: [],
    ccRecipients: [],
    subjectPrefix: '[Lloyds Daily Summary]',
    stageFallbackRecipients: {
      HR: [],
      MEDICAL: [],
      SAFETY: [],
      CWMS: [],
      IT: [],
      CAMP: [],
      ADMIN: []
    },
    lastSentIstDate: null,
    lastSentAt: null,
    lastStatus: null,
    lastError: null,
    lastRecipients: []
  });

  const [previewDate, setPreviewDate] = useState('');
  const [previewSummary, setPreviewSummary] = useState(null);
  const [contractorViewMode, setContractorViewMode] = useState('TODAY'); // 'TODAY' | 'ALL'
  const [testEmailTo, setTestEmailTo] = useState(currentUser?.email || '');
  const [feedback, setFeedback] = useState(null); // { type: 'success' | 'danger' | 'warning', text: string }
  const [editingStageRole, setEditingStageRole] = useState(null);

  const staffWithEmails = useMemo(() => {
    const seen = new Set();
    return (users || []).filter(u => {
      const em = String(u?.email || '').trim().toLowerCase();
      if (!em || !EMAIL_RE.test(em) || u?.status === 'INACTIVE' || seen.has(em)) return false;
      seen.add(em);
      return true;
    });
  }, [users]);

  const loadAll = useCallback(async (targetDate = previewDate) => {
    setLoading(true);
    try {
      const [diagRes, cfgRes, previewRes] = await Promise.all([
        apiGetEmailNotificationDiagnostics(),
        apiGetDailyReportConfig(),
        apiGetDailyReportPreview(targetDate)
      ]);
      setSmtpInfo(cfgRes.smtp || diagRes.smtp || null);
      setStageCoverage(cfgRes.stageCoverage || diagRes.stageCoverage || {});
      setEmailLogs(Array.isArray(diagRes.data) ? diagRes.data : []);
      if (cfgRes.config) setConfig(cfgRes.config);
      if (previewRes) {
        setPreviewSummary(previewRes);
        if (!targetDate && previewRes.reportDateIst) {
          setPreviewDate(previewRes.reportDateIst);
        }
      }
    } catch (err) {
      setFeedback({ type: 'danger', text: err.message || 'Failed to load email settings and logs.' });
    } finally {
      setLoading(false);
    }
  }, [previewDate]);

  useEffect(() => {
    loadAll('');
  }, []);

  const handleRefreshPreview = async (dateVal) => {
    setPreviewDate(dateVal);
    setLoadingPreview(true);
    try {
      const summary = await apiGetDailyReportPreview(dateVal);
      setPreviewSummary(summary);
    } catch (err) {
      setFeedback({ type: 'danger', text: err.message || 'Failed to load report preview.' });
    } finally {
      setLoadingPreview(false);
    }
  };

  const persistConfigPayload = async (nextCfg, successMsg) => {
    setSavingConfig(true);
    setFeedback(null);
    try {
      const res = await apiUpdateDailyReportConfig({
        enabled: nextCfg.enabled,
        sendTimeIst: nextCfg.sendTimeIst,
        recipients: nextCfg.recipients,
        ccRecipients: nextCfg.ccRecipients,
        subjectPrefix: nextCfg.subjectPrefix,
        stageFallbackRecipients: nextCfg.stageFallbackRecipients
      });
      if (res.config) setConfig(res.config);
      if (res.stageCoverage) setStageCoverage(res.stageCoverage);
      setFeedback({ type: 'success', text: successMsg });
      return true;
    } catch (err) {
      setFeedback({ type: 'danger', text: err.message || 'Failed to save configuration.' });
      return false;
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveEodSettings = async () => {
    if (config.enabled && config.recipients.length === 0) {
      setFeedback({
        type: 'warning',
        text: 'Settings saved, but at least one recipient email ID is needed before automatic End-of-Day sending can trigger.'
      });
    }
    await persistConfigPayload(
      config,
      `Saved Daily Report settings (${config.enabled ? `Auto-trigger at ${config.sendTimeIst} IST` : 'Auto-trigger paused'} • ${config.recipients.length} recipient(s)).`
    );
  };

  const handleSendDailyNow = async () => {
    if (config.recipients.length === 0) {
      setFeedback({ type: 'danger', text: 'Please add at least one recipient email ID before sending the daily summary.' });
      return;
    }
    setSendingNow(true);
    setFeedback(null);
    try {
      // Persist latest recipient/time edits first so config & manual trigger stay consistent
      await apiUpdateDailyReportConfig({
        enabled: config.enabled,
        sendTimeIst: config.sendTimeIst,
        recipients: config.recipients,
        ccRecipients: config.ccRecipients,
        subjectPrefix: config.subjectPrefix,
        stageFallbackRecipients: config.stageFallbackRecipients
      });
      const res = await apiSendDailyReportNow({
        recipients: config.recipients,
        ccRecipients: config.ccRecipients,
        date: previewDate || undefined
      });
      if (res.config) setConfig(res.config);
      if (res.summary) setPreviewSummary(res.summary);
      setFeedback({
        type: 'success',
        text: `Daily Summary Email SENT to ${config.recipients.join(', ')} (${res.logEntry?.messageId || 'Delivered'}).`
      });
      const diag = await apiGetEmailNotificationDiagnostics().catch(() => null);
      if (diag?.data) setEmailLogs(diag.data);
    } catch (err) {
      setFeedback({ type: 'danger', text: err.message || 'Daily summary send failed.' });
      const diag = await apiGetEmailNotificationDiagnostics().catch(() => null);
      if (diag?.data) setEmailLogs(diag.data);
    } finally {
      setSendingNow(false);
    }
  };

  const handleSendTest = async (e) => {
    e.preventDefault();
    const clean = testEmailTo.trim().toLowerCase();
    if (!EMAIL_RE.test(clean)) {
      setFeedback({ type: 'danger', text: 'Enter a valid email address for the SMTP test.' });
      return;
    }
    setSendingTest(true);
    setFeedback(null);
    try {
      const res = await apiSendTestEmail(clean);
      setFeedback({
        type: 'success',
        text: `SMTP test email SENT to ${clean} (Message ID: ${res.messageId || 'OK'}).`
      });
      const diag = await apiGetEmailNotificationDiagnostics().catch(() => null);
      if (diag?.data) setEmailLogs(diag.data);
    } catch (err) {
      setFeedback({ type: 'danger', text: `SMTP Test Failed: ${err.message}` });
      const diag = await apiGetEmailNotificationDiagnostics().catch(() => null);
      if (diag?.data) setEmailLogs(diag.data);
    } finally {
      setSendingTest(false);
    }
  };

  const filteredLogs = useMemo(() => {
    if (logStatusFilter === 'ALL') return emailLogs;
    return emailLogs.filter(l => l.status === logStatusFilter);
  }, [emailLogs, logStatusFilter]);

  const logCounts = useMemo(() => {
    const counts = { ALL: emailLogs.length, SENT: 0, FAILED: 0, NO_ACTIVE_RECIPIENTS: 0 };
    emailLogs.forEach(l => {
      if (l.status === 'SENT') counts.SENT += 1;
      else if (l.status === 'FAILED') counts.FAILED += 1;
      else if (l.status === 'NO_ACTIVE_RECIPIENTS') counts.NO_ACTIVE_RECIPIENTS += 1;
    });
    return counts;
  }, [emailLogs]);

  const missingStages = useMemo(() => {
    return STAGE_COVERAGE_META.filter(s => (stageCoverage[s.role]?.totalRecipients || 0) === 0);
  }, [stageCoverage]);

  const contractorRows = useMemo(() => {
    if (!previewSummary) return [];
    return contractorViewMode === 'TODAY'
      ? (previewSummary.todayContractors || [])
      : (previewSummary.contractorSummary || []);
  }, [previewSummary, contractorViewMode]);

  return (
    <div>
      {/* Header Banner */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        flexWrap: 'wrap',
        gap: '1rem',
        marginBottom: '1.25rem'
      }}>
        <div>
          <h1 style={{ fontSize: '1.6rem', fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.02em', display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <Mail size={24} style={{ color: 'var(--brand-primary)' }} />
            <span>Daily EOD Summary &amp; Email Notification Center</span>
          </h1>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginTop: '0.2rem' }}>
            Configure automatic End-of-Day summary recipients, preview daily registrations &amp; contractor KPIs, and monitor stage email delivery.
          </p>
        </div>

        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => loadAll(previewDate)}
          disabled={loading}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
        >
          <RefreshCw size={15} style={{ animation: loading ? 'spin 1s linear infinite' : 'none' }} />
          <span>Refresh Data</span>
        </button>
      </div>

      {feedback && (
        <div
          role="alert"
          style={{
            padding: '0.85rem 1rem',
            borderRadius: '10px',
            marginBottom: '1rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.75rem',
            backgroundColor: feedback.type === 'success' ? 'var(--success-bg)' : (feedback.type === 'warning' ? 'var(--warning-bg)' : 'var(--danger-bg)'),
            color: feedback.type === 'success' ? 'var(--success-text)' : (feedback.type === 'warning' ? 'var(--warning-text)' : 'var(--danger-text)'),
            border: `1px solid ${feedback.type === 'success' ? 'var(--success-border)' : (feedback.type === 'warning' ? 'var(--warning-border)' : 'var(--danger-border)')}`,
            fontSize: '0.85rem',
            fontWeight: 600
          }}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            style={{ background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer', padding: 0 }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* SMTP Gateway Status + Quick Test */}
      <div style={{
        backgroundColor: 'var(--bg-surface)',
        border: '1px solid var(--border-light)',
        borderRadius: '12px',
        padding: '1rem 1.25rem',
        marginBottom: '1.25rem',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '1rem'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
          <span style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.35rem',
            padding: '0.3rem 0.65rem',
            borderRadius: '999px',
            fontSize: '0.75rem',
            fontWeight: 700,
            backgroundColor: smtpInfo?.configured ? 'var(--success-bg)' : 'var(--danger-bg)',
            color: smtpInfo?.configured ? 'var(--success-text)' : 'var(--danger-text)',
            border: `1px solid ${smtpInfo?.configured ? 'var(--success-border)' : 'var(--danger-border)'}`
          }}>
            {smtpInfo?.configured ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
            <span>{smtpInfo?.configured ? 'SMTP Configured & Ready' : 'SMTP Not Configured'}</span>
          </span>
          <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
            <strong>Relay:</strong> {smtpInfo?.host || 'N/A'}:{smtpInfo?.port || 587} &nbsp;•&nbsp;
            <strong>Sender:</strong> {smtpInfo?.from || 'N/A'}
          </div>
        </div>

        <form onSubmit={handleSendTest} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            type="email"
            value={testEmailTo}
            onChange={(e) => setTestEmailTo(e.target.value)}
            placeholder="Test recipient email..."
            style={{
              padding: '0.45rem 0.7rem',
              borderRadius: '8px',
              border: '1px solid var(--border-medium)',
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              fontSize: '0.82rem',
              width: '220px'
            }}
          />
          <button type="submit" className="btn btn-secondary" disabled={sendingTest} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
            <Send size={14} />
            <span>{sendingTest ? 'Sending...' : 'Send Test Email'}</span>
          </button>
        </form>
      </div>

      {/* End-of-Day Daily Summary Configuration */}
      <div style={{
        backgroundColor: 'var(--bg-surface)',
        border: '1px solid var(--border-light)',
        borderRadius: '12px',
        padding: '1.25rem',
        marginBottom: '1.25rem'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
          <div>
            <h2 style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0 }}>
              <Clock size={18} style={{ color: 'var(--brand-primary)' }} />
              <span>End-of-Day Automatic Daily Summary Schedule</span>
            </h2>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '0.2rem 0 0 0' }}>
              Sends one consolidated daily summary once per day at your chosen IST time containing Today&apos;s Registrations, Contractor-Wise Breakdown, and Stage KPIs.
            </p>
          </div>

          <label style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.45rem 0.85rem',
            borderRadius: '999px',
            border: '1px solid var(--border-medium)',
            backgroundColor: config.enabled ? 'var(--success-bg)' : 'var(--bg-surface-subtle)',
            color: config.enabled ? 'var(--success-text)' : 'var(--text-secondary)',
            fontWeight: 700,
            fontSize: '0.82rem',
            cursor: 'pointer'
          }}>
            <input
              type="checkbox"
              checked={Boolean(config.enabled)}
              onChange={(e) => setConfig(prev => ({ ...prev, enabled: e.target.checked }))}
            />
            <span>{config.enabled ? 'Auto-Trigger Enabled' : 'Auto-Trigger Paused'}</span>
          </label>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
              Daily Trigger Time (IST — Asia/Kolkata)
            </label>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <input
                type="time"
                value={config.sendTimeIst || '19:00'}
                onChange={(e) => setConfig(prev => ({ ...prev, sendTimeIst: e.target.value }))}
                style={{
                  padding: '0.5rem 0.7rem',
                  borderRadius: '8px',
                  border: '1px solid var(--border-medium)',
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                  fontSize: '0.88rem',
                  fontWeight: 700
                }}
              />
              {['18:30', '19:00', '20:00', '21:00'].map(preset => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setConfig(prev => ({ ...prev, sendTimeIst: preset }))}
                  style={{
                    padding: '0.35rem 0.55rem',
                    borderRadius: '6px',
                    border: '1px solid var(--border-medium)',
                    backgroundColor: config.sendTimeIst === preset ? 'var(--brand-primary)' : 'var(--bg-surface-subtle)',
                    color: config.sendTimeIst === preset ? '#FFFFFF' : 'var(--text-secondary)',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  {preset} IST
                </button>
              ))}
            </div>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
              Email Subject Prefix
            </label>
            <input
              type="text"
              value={config.subjectPrefix || ''}
              onChange={(e) => setConfig(prev => ({ ...prev, subjectPrefix: e.target.value }))}
              placeholder="[Lloyds Daily Summary]"
              style={{
                width: '100%',
                padding: '0.5rem 0.75rem',
                borderRadius: '8px',
                border: '1px solid var(--border-medium)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                fontSize: '0.85rem'
              }}
            />
          </div>
        </div>

        <div style={{ marginBottom: '1rem' }}>
          <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
            Primary Report Recipients (To) — people who will receive the daily summary email
          </label>
          <EmailTagEditor
            emails={config.recipients || []}
            onChange={(nextList) => setConfig(prev => ({ ...prev, recipients: nextList }))}
            placeholder="Type email ID (or comma-separated list) and press Enter..."
            staffOptions={staffWithEmails}
          />
        </div>

        <div style={{ marginBottom: '1rem' }}>
          <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
            Optional CC Recipients
          </label>
          <EmailTagEditor
            emails={config.ccRecipients || []}
            onChange={(nextList) => setConfig(prev => ({ ...prev, ccRecipients: nextList }))}
            placeholder="Add optional CC email ID..."
            buttonLabel="Add CC"
            staffOptions={staffWithEmails}
          />
        </div>

        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.75rem',
          paddingTop: '0.85rem',
          borderTop: '1px solid var(--border-light)'
        }}>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
            {config.lastSentAt ? (
              <>
                <strong>Last Dispatch:</strong> {new Date(config.lastSentAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
                {' • '}
                <strong style={{ color: config.lastStatus === 'SENT' ? 'var(--success-solid)' : 'var(--danger-solid)' }}>
                  {config.lastStatus || 'UNKNOWN'}
                </strong>
                {config.lastSentIstDate ? ` (Report Date: ${config.lastSentIstDate})` : ''}
                {config.lastError ? ` — ${config.lastError}` : ''}
              </>
            ) : (
              <span>No daily summary dispatched yet. Add recipients, save settings, and optionally send a report now to verify.</span>
            )}
          </div>

          <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              id="btn-save-daily-report-config"
              className="btn btn-secondary"
              disabled={savingConfig}
              onClick={handleSaveEodSettings}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
            >
              <Save size={15} />
              <span>{savingConfig ? 'Saving...' : 'Save EOD Settings'}</span>
            </button>
            <button
              type="button"
              id="btn-send-daily-report-now"
              className="btn btn-primary"
              disabled={sendingNow || savingConfig}
              onClick={handleSendDailyNow}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
            >
              <Send size={15} />
              <span>{sendingNow ? 'Sending Report...' : 'Send Summary Email Now'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Live Daily Report Preview (Today's Registrations + Contractor-Wise Breakdown + KPIs) */}
      <div style={{
        backgroundColor: 'var(--bg-surface)',
        border: '1px solid var(--border-light)',
        borderRadius: '12px',
        padding: '1.25rem',
        marginBottom: '1.25rem'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
          <div>
            <h2 style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0 }}>
              <Activity size={18} style={{ color: '#2563EB' }} />
              <span>Live Summary Report Preview ({previewSummary?.reportDateIst || 'Today'} IST)</span>
            </h2>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '0.2rem 0 0 0' }}>
              Exact KPI metrics &amp; contractor-wise registrations included in the automated End-of-Day email.
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Calendar size={15} style={{ color: 'var(--text-muted)' }} />
            <input
              type="date"
              value={previewDate}
              onChange={(e) => handleRefreshPreview(e.target.value)}
              style={{
                padding: '0.4rem 0.65rem',
                borderRadius: '8px',
                border: '1px solid var(--border-medium)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                fontSize: '0.82rem'
              }}
            />
          </div>
        </div>

        {loadingPreview || !previewSummary ? (
          <div style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
            Calculating report preview...
          </div>
        ) : (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '0.75rem', marginBottom: '1rem' }}>
              {[
                { label: "Today's Registrations", val: previewSummary.todayRegistrations, sub: `HR ${previewSummary.todayHrDirect} • Contractor ${previewSummary.todayContractorSubmissions}`, color: '#2563EB' },
                { label: 'Completed Today', val: previewSummary.todayCompleted, sub: `${previewSummary.pipeline.completedCount} total Gate Passes`, color: '#059669' },
                { label: 'Medical Pending', val: previewSummary.pipeline.medicalCount, sub: `${previewSummary.todayStageActivity.medicalProcessedToday} examined today`, color: '#D97706' },
                { label: 'Safety / CWMS Pending', val: `${previewSummary.pipeline.safetyCount} / ${previewSummary.pipeline.cwmsCount}`, sub: `Safety + CWMS queues`, color: '#7C3AED' },
                { label: 'IT / Camp Pending', val: `${previewSummary.pipeline.itCount} / ${previewSummary.pipeline.campCount}`, sub: `${previewSummary.kpis.campAllocated} camp allocated`, color: '#0891B2' },
                { label: 'Total Master / Flagged', val: `${previewSummary.totalWorkers} / ${previewSummary.pipeline.flaggedCount}`, sub: `Photo ready: ${previewSummary.kpis.photoReadyPct}%`, color: '#DC2626' }
              ].map(card => (
                <div key={card.label} style={{
                  padding: '0.85rem',
                  borderRadius: '10px',
                  border: '1px solid var(--border-light)',
                  backgroundColor: 'var(--bg-surface-subtle)'
                }}>
                  <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>{card.label}</div>
                  <div style={{ fontSize: '1.45rem', fontWeight: 800, color: card.color, marginTop: '0.2rem' }}>{card.val}</div>
                  <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>{card.sub}</div>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.6rem' }}>
              <h3 style={{ fontSize: '0.92rem', fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <Building2 size={16} style={{ color: 'var(--brand-primary)' }} />
                <span>Contractor-Wise Breakdown</span>
              </h3>
              <div style={{ display: 'flex', gap: '0.4rem' }}>
                <button
                  type="button"
                  onClick={() => setContractorViewMode('TODAY')}
                  style={{
                    padding: '0.32rem 0.65rem',
                    borderRadius: '6px',
                    border: '1px solid var(--border-medium)',
                    backgroundColor: contractorViewMode === 'TODAY' ? 'var(--brand-primary)' : 'var(--bg-surface)',
                    color: contractorViewMode === 'TODAY' ? '#FFFFFF' : 'var(--text-secondary)',
                    fontSize: '0.76rem',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  Today Only ({previewSummary.todayContractors?.length || 0})
                </button>
                <button
                  type="button"
                  onClick={() => setContractorViewMode('ALL')}
                  style={{
                    padding: '0.32rem 0.65rem',
                    borderRadius: '6px',
                    border: '1px solid var(--border-medium)',
                    backgroundColor: contractorViewMode === 'ALL' ? 'var(--brand-primary)' : 'var(--bg-surface)',
                    color: contractorViewMode === 'ALL' ? '#FFFFFF' : 'var(--text-secondary)',
                    fontSize: '0.76rem',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  All Contractors ({previewSummary.contractorSummary?.length || 0})
                </button>
              </div>
            </div>

            <div style={{ overflowX: 'auto', maxHeight: '300px', border: '1px solid var(--border-light)', borderRadius: '8px' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                <thead>
                  <tr style={{ backgroundColor: 'var(--bg-surface-subtle)', position: 'sticky', top: 0 }}>
                    <th style={{ padding: '0.55rem 0.75rem', textAlign: 'left', borderBottom: '1px solid var(--border-light)' }}>Contractor</th>
                    <th style={{ padding: '0.55rem 0.75rem', textAlign: 'right', borderBottom: '1px solid var(--border-light)' }}>Today Reg</th>
                    <th style={{ padding: '0.55rem 0.75rem', textAlign: 'right', borderBottom: '1px solid var(--border-light)' }}>Today Done</th>
                    <th style={{ padding: '0.55rem 0.75rem', textAlign: 'right', borderBottom: '1px solid var(--border-light)' }}>Total</th>
                    <th style={{ padding: '0.55rem 0.75rem', textAlign: 'right', borderBottom: '1px solid var(--border-light)' }}>Pending</th>
                    <th style={{ padding: '0.55rem 0.75rem', textAlign: 'right', borderBottom: '1px solid var(--border-light)' }}>Completed</th>
                    <th style={{ padding: '0.55rem 0.75rem', textAlign: 'right', borderBottom: '1px solid var(--border-light)' }}>Flagged</th>
                  </tr>
                </thead>
                <tbody>
                  {contractorRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ padding: '1rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                        No new registrations recorded on {previewSummary.reportDateIst} (IST). Switch to &quot;All Contractors&quot; to see cumulative contractor KPIs.
                      </td>
                    </tr>
                  ) : (
                    contractorRows.slice(0, 50).map(row => (
                      <tr key={row.contractorName} style={{ borderBottom: '1px solid var(--border-light)' }}>
                        <td style={{ padding: '0.5rem 0.75rem', fontWeight: 600 }}>{row.contractorName}</td>
                        <td style={{ padding: '0.5rem 0.75rem', textAlign: 'right', fontWeight: 700, color: '#2563EB' }}>{row.todayRegistrations}</td>
                        <td style={{ padding: '0.5rem 0.75rem', textAlign: 'right', color: '#059669', fontWeight: 600 }}>{row.todayCompleted}</td>
                        <td style={{ padding: '0.5rem 0.75rem', textAlign: 'right', fontWeight: 700 }}>{row.total}</td>
                        <td style={{ padding: '0.5rem 0.75rem', textAlign: 'right', color: '#D97706' }}>{row.pendingPipeline}</td>
                        <td style={{ padding: '0.5rem 0.75rem', textAlign: 'right', color: '#059669' }}>{row.completed} ({row.completionPct}%)</td>
                        <td style={{ padding: '0.5rem 0.75rem', textAlign: 'right', color: '#DC2626' }}>{row.flagged}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Stage Workflow Email Routing Coverage (Fixes missing CWMS / Camp / Stage recipients) */}
      <div style={{
        backgroundColor: 'var(--bg-surface)',
        border: '1px solid var(--border-light)',
        borderRadius: '12px',
        padding: '1.25rem',
        marginBottom: '1.25rem'
      }}>
        <div style={{ marginBottom: '0.85rem' }}>
          <h2 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0 }}>
            <ShieldCheck size={18} style={{ color: '#059669' }} />
            <span>Stage-Wise Email Alert Routing Coverage</span>
          </h2>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '0.2rem 0 0 0' }}>
            Active staff recipients per stage transition plus optional fallback email IDs so no workflow stage email is skipped.
          </p>
        </div>

        {missingStages.length > 0 && (
          <div style={{
            padding: '0.7rem 0.9rem',
            borderRadius: '8px',
            marginBottom: '0.85rem',
            backgroundColor: 'var(--warning-bg)',
            color: 'var(--warning-text)',
            border: '1px solid var(--warning-border)',
            fontSize: '0.8rem',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem'
          }}>
            <AlertTriangle size={16} />
            <span>
              Stage notifications currently have 0 active email recipients for:{' '}
              <strong>{missingStages.map(s => s.role).join(', ')}</strong>. Add fallback emails below or enable &quot;Receive Emails&quot; for those users in Staff &amp; SSO.
            </span>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '0.75rem' }}>
          {STAGE_COVERAGE_META.map(({ role, label }) => {
            const cov = stageCoverage[role] || { accountEmails: [], fallbackEmails: [], totalRecipients: 0, recipients: [] };
            const isEditing = editingStageRole === role;
            return (
              <div key={role} style={{
                padding: '0.8rem',
                borderRadius: '10px',
                border: `1px solid ${cov.totalRecipients === 0 ? 'var(--warning-border)' : 'var(--border-light)'}`,
                backgroundColor: 'var(--bg-surface-subtle)'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '0.4rem' }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-primary)' }}>{label}</span>
                  <span style={{
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    padding: '0.15rem 0.5rem',
                    borderRadius: '999px',
                    backgroundColor: cov.totalRecipients > 0 ? 'var(--success-bg)' : 'var(--danger-bg)',
                    color: cov.totalRecipients > 0 ? 'var(--success-text)' : 'var(--danger-text)'
                  }}>
                    {cov.totalRecipients} active
                  </span>
                </div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', wordBreak: 'break-word', marginBottom: '0.45rem' }}>
                  {cov.recipients.length > 0 ? cov.recipients.join(', ') : 'No recipients active (emails for this stage are skipped)'}
                </div>
                {isEditing ? (
                  <div style={{ marginTop: '0.4rem' }}>
                    <EmailTagEditor
                      emails={config.stageFallbackRecipients?.[role] || []}
                      onChange={(nextList) => setConfig(prev => ({
                        ...prev,
                        stageFallbackRecipients: {
                          ...(prev.stageFallbackRecipients || {}),
                          [role]: nextList
                        }
                      }))}
                      placeholder={`Fallback email for ${role}...`}
                      staffOptions={staffWithEmails}
                    />
                    <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.5rem' }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={savingConfig}
                        onClick={async () => {
                          const ok = await persistConfigPayload(config, `Saved fallback alert recipients for ${role}.`);
                          if (ok) setEditingStageRole(null);
                        }}
                        style={{ padding: '0.3rem 0.65rem', fontSize: '0.75rem' }}
                      >
                        Save {role} Recipients
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => setEditingStageRole(null)}
                        style={{ padding: '0.3rem 0.65rem', fontSize: '0.75rem' }}
                      >
                        Close
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setEditingStageRole(role)}
                    style={{ padding: '0.25rem 0.55rem', fontSize: '0.72rem' }}
                  >
                    + Manage {role} Fallback Emails ({(config.stageFallbackRecipients?.[role] || []).length})
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Email Delivery Diagnostic Logs */}
      <div style={{
        backgroundColor: 'var(--bg-surface)',
        border: '1px solid var(--border-light)',
        borderRadius: '12px',
        padding: '1.25rem'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.85rem' }}>
          <h2 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0 }}>
            <Users size={18} style={{ color: 'var(--text-secondary)' }} />
            <span>Email Delivery Logs ({filteredLogs.length})</span>
          </h2>

          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
            {[
              ['ALL', `All (${logCounts.ALL})`],
              ['SENT', `Sent (${logCounts.SENT})`],
              ['FAILED', `Failed (${logCounts.FAILED})`],
              ['NO_ACTIVE_RECIPIENTS', `No Recipients (${logCounts.NO_ACTIVE_RECIPIENTS})`]
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setLogStatusFilter(key)}
                style={{
                  padding: '0.32rem 0.65rem',
                  borderRadius: '6px',
                  border: '1px solid var(--border-medium)',
                  backgroundColor: logStatusFilter === key ? 'var(--brand-primary)' : 'var(--bg-surface)',
                  color: logStatusFilter === key ? '#FFFFFF' : 'var(--text-secondary)',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ overflowX: 'auto', maxHeight: '360px', border: '1px solid var(--border-light)', borderRadius: '8px' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
            <thead>
              <tr style={{ backgroundColor: 'var(--bg-surface-subtle)', position: 'sticky', top: 0 }}>
                <th style={{ padding: '0.55rem 0.7rem', textAlign: 'left', borderBottom: '1px solid var(--border-light)' }}>Time (IST)</th>
                <th style={{ padding: '0.55rem 0.7rem', textAlign: 'left', borderBottom: '1px solid var(--border-light)' }}>Trigger</th>
                <th style={{ padding: '0.55rem 0.7rem', textAlign: 'left', borderBottom: '1px solid var(--border-light)' }}>Recipients</th>
                <th style={{ padding: '0.55rem 0.7rem', textAlign: 'left', borderBottom: '1px solid var(--border-light)' }}>Subject</th>
                <th style={{ padding: '0.55rem 0.7rem', textAlign: 'left', borderBottom: '1px solid var(--border-light)' }}>Status / Error</th>
              </tr>
            </thead>
            <tbody>
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ padding: '1rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                    No email log entries match this filter.
                  </td>
                </tr>
              ) : (
                filteredLogs.slice(0, 100).map(log => {
                  const statusColor = log.status === 'SENT'
                    ? { bg: 'var(--success-bg)', txt: 'var(--success-text)' }
                    : (log.status === 'FAILED'
                      ? { bg: 'var(--danger-bg)', txt: 'var(--danger-text)' }
                      : { bg: 'var(--warning-bg)', txt: 'var(--warning-text)' });
                  return (
                    <tr key={log.id} style={{ borderBottom: '1px solid var(--border-light)' }}>
                      <td style={{ padding: '0.5rem 0.7rem', whiteSpace: 'nowrap' }}>
                        {log.timestamp ? new Date(log.timestamp).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '—'}
                      </td>
                      <td style={{ padding: '0.5rem 0.7rem', fontWeight: 600 }}>{log.transitionKey || 'MAIL'}</td>
                      <td style={{ padding: '0.5rem 0.7rem', maxWidth: '210px', wordBreak: 'break-word' }}>
                        {(log.recipients || []).join(', ') || '—'}
                      </td>
                      <td style={{ padding: '0.5rem 0.7rem', maxWidth: '260px' }}>{log.subject}</td>
                      <td style={{ padding: '0.5rem 0.7rem' }}>
                        <span style={{
                          display: 'inline-block',
                          padding: '0.15rem 0.45rem',
                          borderRadius: '6px',
                          backgroundColor: statusColor.bg,
                          color: statusColor.txt,
                          fontWeight: 700,
                          fontSize: '0.72rem'
                        }}>
                          {log.status}
                        </span>
                        {log.error && (
                          <div style={{ fontSize: '0.72rem', color: 'var(--danger-solid)', marginTop: '0.2rem' }}>
                            {log.error}
                          </div>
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
    </div>
  );
};
