// ============================================================================
// ENTERPRISE EMAIL NOTIFICATION SERVICE (NODEMAILER SMTP)
// Triggers automated email notifications to the next stage department users
// whenever an onboarding step is completed.
// ============================================================================

import nodemailer from 'nodemailer';
import fs from 'fs';
import path from 'path';
import { dbLogEmailNotification, dbSaveAppConfig } from './fabricDb.js';

const escapeHtml = (val) =>
  String(val === null || val === undefined ? '' : val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const sanitizeHref = (url) => {
  const s = String(url || '').trim();
  return /^https?:\/\//i.test(s) ? escapeHtml(s) : '#';
};

const EMAIL_LOG_PATH = path.join(process.cwd(), 'server', 'data', 'email_logs.json');
const DAILY_REPORT_CONFIG_PATH = path.join(process.cwd(), 'server', 'data', 'daily_report_config.json');
const IST_TIMEZONE = 'Asia/Kolkata';

const EMAIL_FORMAT_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const getIstDateKey = (input = new Date()) => {
  if (!input) return 'Unknown';
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) {
    const raw = String(input).trim();
    return /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : 'Unknown';
  }
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(d);
};

export const getIstNowParts = (now = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(now);
  const byType = Object.fromEntries(parts.map(p => [p.type, p.value]));
  const hour = parseInt(byType.hour || '0', 10) % 24;
  const minute = parseInt(byType.minute || '0', 10);
  return {
    dateKey: `${byType.year}-${byType.month}-${byType.day}`,
    hour,
    minute,
    minutesOfDay: hour * 60 + minute,
    hhmm: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
  };
};

export const normalizeEmailList = (input) => {
  const items = Array.isArray(input)
    ? input
    : String(input || '').split(/[\s,;]+/);
  const seen = new Set();
  const valid = [];
  for (const item of items) {
    const clean = String(item || '').trim().toLowerCase();
    if (clean && EMAIL_FORMAT_RE.test(clean) && !seen.has(clean)) {
      seen.add(clean);
      valid.push(clean);
    }
  }
  return valid;
};

const parseTimeHHMM = (raw, fallback = '19:00') => {
  const str = String(raw || fallback).trim();
  const m = /^(\d{1,2}):(\d{2})$/.exec(str);
  if (!m) return parseTimeHHMM(fallback, '19:00');
  const h = Math.min(23, Math.max(0, parseInt(m[1], 10)));
  const min = Math.min(59, Math.max(0, parseInt(m[2], 10)));
  return {
    hhmm: `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`,
    minutes: h * 60 + min
  };
};

const STAGE_ROLES_FOR_NOTIFICATIONS = ['HR', 'MEDICAL', 'SAFETY', 'CWMS', 'IT', 'CAMP', 'ADMIN'];

const DEFAULT_DAILY_REPORT_CONFIG = {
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
  skipAutoSendDate: null,
  lastSentIstDate: null,
  lastSentAt: null,
  lastStatus: null,
  lastError: null,
  lastRecipients: []
};

const sanitizeDailyReportConfig = (raw = {}) => {
  const timeParsed = parseTimeHHMM(raw.sendTimeIst, DEFAULT_DAILY_REPORT_CONFIG.sendTimeIst);
  const rawStageMap = raw.stageFallbackRecipients && typeof raw.stageFallbackRecipients === 'object'
    ? raw.stageFallbackRecipients
    : {};
  const stageFallbackRecipients = {};
  for (const role of STAGE_ROLES_FOR_NOTIFICATIONS) {
    stageFallbackRecipients[role] = normalizeEmailList(rawStageMap[role]);
  }
  return {
    enabled: raw.enabled !== false,
    sendTimeIst: timeParsed.hhmm,
    recipients: normalizeEmailList(raw.recipients),
    ccRecipients: normalizeEmailList(raw.ccRecipients),
    subjectPrefix: String(raw.subjectPrefix || DEFAULT_DAILY_REPORT_CONFIG.subjectPrefix).trim().slice(0, 120) || DEFAULT_DAILY_REPORT_CONFIG.subjectPrefix,
    stageFallbackRecipients,
    skipAutoSendDate: raw.skipAutoSendDate ? String(raw.skipAutoSendDate).slice(0, 10) : null,
    lastSentIstDate: raw.lastSentIstDate ? String(raw.lastSentIstDate).slice(0, 10) : null,
    lastSentAt: raw.lastSentAt || null,
    lastStatus: raw.lastStatus || null,
    lastError: raw.lastError || null,
    lastRecipients: normalizeEmailList(raw.lastRecipients)
  };
};

const loadDailyReportConfig = () => {
  try {
    if (fs.existsSync(DAILY_REPORT_CONFIG_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(DAILY_REPORT_CONFIG_PATH, 'utf8'));
      return sanitizeDailyReportConfig(parsed);
    }
  } catch (e) {
    console.warn('[Email] Notice reading daily_report_config.json:', e.message);
  }
  return sanitizeDailyReportConfig(DEFAULT_DAILY_REPORT_CONFIG);
};

const saveDailyReportConfig = (cfg, syncFabric = false) => {
  const sanitized = sanitizeDailyReportConfig(cfg);
  try {
    const dir = path.dirname(DAILY_REPORT_CONFIG_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(DAILY_REPORT_CONFIG_PATH, JSON.stringify(sanitized, null, 2), { encoding: 'utf8', mode: 0o600 });
  } catch (e) {
    console.warn('[Email] Notice writing daily_report_config.json:', e.message);
  }
  if (syncFabric) {
    void dbSaveAppConfig('DAILY_REPORT_CONFIG', sanitized).catch(() => {});
  }
  return sanitized;
};

let dailyReportConfig = loadDailyReportConfig();

export const getDailyReportConfig = () => dailyReportConfig;

export const updateDailyReportConfig = (patch = {}) => {
  const current = dailyReportConfig;
  const next = sanitizeDailyReportConfig({
    ...current,
    ...patch,
    stageFallbackRecipients: patch.stageFallbackRecipients
      ? { ...current.stageFallbackRecipients, ...patch.stageFallbackRecipients }
      : current.stageFallbackRecipients
  });
  const nowIst = getIstNowParts();
  const targetMin = parseTimeHHMM(next.sendTimeIst).minutes;
  // Prevent an unintended immediate EOD send solely from saving a time earlier than current IST time
  if (next.enabled && targetMin <= nowIst.minutesOfDay) {
    if (!current.enabled || patch.sendTimeIst !== undefined) {
      next.skipAutoSendDate = next.lastSentIstDate === nowIst.dateKey ? null : nowIst.dateKey;
    }
  } else {
    next.skipAutoSendDate = null;
  }
  dailyReportConfig = saveDailyReportConfig(next, true);
  return dailyReportConfig;
};

const loadEmailLogs = () => {
  try {
    if (fs.existsSync(EMAIL_LOG_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(EMAIL_LOG_PATH, 'utf8'));
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {
    console.warn('[Email] Notice reading email_logs.json:', e.message);
  }
  return [];
};

const saveEmailLogs = (logs) => {
  try {
    const dir = path.dirname(EMAIL_LOG_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(EMAIL_LOG_PATH, JSON.stringify(logs.slice(0, 300), null, 2), { encoding: 'utf8', mode: 0o600 });
  } catch (e) {
    console.warn('[Email] Notice writing email_logs.json:', e.message);
  }
};

let emailLogs = loadEmailLogs();

export const getEmailLogs = () => emailLogs;

export const getSmtpStatus = () => {
  const host = (process.env.SMTP_HOST || '').trim();
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  const port = parseInt(process.env.SMTP_PORT || '587', 10);
  const configured = Boolean(host && user && pass);
  return {
    configured,
    host: host || null,
    port,
    user: user || null,
    from: (process.env.SMTP_FROM || user || 'noreply@lloyds.in').trim()
  };
};

const createTransporter = () => {
  const smtp = getSmtpStatus();
  if (!smtp.configured) return null;

  const secure = process.env.SMTP_SECURE === 'true' || smtp.port === 465;
  return nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure,
    family: 4,
    connectionTimeout: 12000,
    greetingTimeout: 12000,
    socketTimeout: 20000,
    auth: {
      user: smtp.user,
      pass: process.env.SMTP_PASS
    },
    tls: {
      rejectUnauthorized: process.env.NODE_ENV === 'production' ? true : process.env.SMTP_TLS_REJECT_UNAUTHORIZED !== 'false'
    }
  });
};

const STAGE_EMAIL_META = {
  CONTRACTOR_TO_HR_REVIEW: {
    completedLabel: 'Contractor Candidate Submission',
    nextLabel: 'HR Review & Verification Required (Step 1)',
    actionSummary: 'A contractor agency has submitted candidate details for HR review. Please review, edit if required, and accept to route to Medical Screening.'
  },
  STEP_1_TO_MEDICAL: {
    completedLabel: 'Step 1: HR Registration',
    nextLabel: 'Step 2: Medical Fitness Examination',
    actionSummary: 'Candidate has been registered by HR with an Employee ID and routed to your Medical Screening queue.'
  },
  STEP_2_TO_SAFETY: {
    completedLabel: 'Step 2: Medical Fitness Examination',
    nextLabel: 'Step 3: EHS Safety Induction & PPE Issuance',
    actionSummary: 'Candidate has been medically cleared and routed to your EHS Safety Induction queue.'
  },
  MEDICAL_FOLLOWUP_DUE: {
    completedLabel: 'Medical Follow-Up Period Completed',
    nextLabel: 'Medical Follow-Up Re-Examination Due',
    actionSummary: 'The scheduled medical follow-up period for this worker has completed. Please conduct the follow-up clinical review and update medical records.'
  },
  STEP_2_HOLD_ALERT: {
    completedLabel: 'Step 2: Medical Fitness Examination (HOLD)',
    nextLabel: 'Medical Hold — Follow-up Required',
    actionSummary: 'Candidate has been placed on MEDICAL HOLD pending further clinical evaluation or documentation.'
  },
  STEP_2_UNFIT_ALERT: {
    completedLabel: 'Step 2: Medical Fitness Examination (UNFIT)',
    nextLabel: 'Onboarding Halted / HR & Admin Review',
    actionSummary: 'Candidate has been flagged medically UNFIT. Onboarding is halted pending review.'
  },
  STEP_3_TO_CWMS: {
    completedLabel: 'Step 3: EHS Safety Induction & PPE',
    nextLabel: 'Step 4: IT Biometrics & CWMS Push',
    actionSummary: 'Candidate has completed EHS Safety induction and PPE issuance. CWMS Employee Master API sync has been triggered and routed to IT Stage.'
  },
  STEP_3_TO_IT: {
    completedLabel: 'Step 3: EHS Safety Induction & PPE',
    nextLabel: 'Step 4: IT Biometrics & CWMS Push',
    actionSummary: 'Candidate has completed EHS Safety induction and PPE issuance. CWMS Employee Master API auto-push was triggered and logs are saved in IT Stage.'
  },
  STEP_4_CWMS_TO_IT: {
    completedLabel: 'Step 3: EHS Safety Induction & PPE',
    nextLabel: 'Step 4: IT Biometrics & CWMS Push',
    actionSummary: 'CWMS master mapping data has been updated. Please enroll face biometrics and verify CWMS sync status in IT Stage.'
  },
  STEP_4_TO_CAMP: {
    completedLabel: 'Step 4: IT Biometrics & CWMS Push',
    nextLabel: 'Step 5: Camp Housing & Gate Pass Activation',
    actionSummary: 'Candidate has completed IT biometric enrollment and is ready for Gondwana camp housing allocation.'
  },
  STEP_5_COMPLETED: {
    completedLabel: 'Step 5: Camp Housing & Gate Pass Activation',
    nextLabel: 'Onboarding Completed (Gate Pass Active)',
    actionSummary: 'All 5 onboarding stages are complete. Worker living quarters are allocated and Gate Pass is ACTIVE.'
  }
};

const buildEmailContent = ({ transitionKey, worker, nextRoles, actor, extraDetails }) => {
  const meta = STAGE_EMAIL_META[transitionKey] || {
    completedLabel: 'Onboarding Stage Completed',
    nextLabel: `Pending ${nextRoles.join(' / ')} Action`,
    actionSummary: 'A worker onboarding stage has been completed and routed to your department.'
  };

  const empId = worker?.assignedWorkerId || worker?.id || 'Pending';
  const refId = worker?.id || 'N/A';
  const fullName = worker?.hr?.fullName || 'Worker';
  const contractor = worker?.hr?.contractorName || 'N/A';
  const trade = worker?.hr?.trade || 'N/A';
  const portalUrl = process.env.APP_URL || 'https://taskai.lloyds.in/onboarding/';

  const isAlert = transitionKey === 'STEP_2_UNFIT_ALERT';
  const isCompleted = transitionKey === 'STEP_5_COMPLETED';
  const subjectPrefix = isAlert ? '[ALERT - Medical UNFIT]' : (isCompleted ? '[Completed]' : '[Action Required]');
  const subject = `${subjectPrefix} ${meta.nextLabel} — ${fullName} (${empId})`;

  const text = [
    `Lloyds Metals & Energy / Lloyds Infrastructure — Worker Onboarding System`,
    ``,
    `${meta.actionSummary}`,
    ``,
    `Worker Name:    ${fullName}`,
    `Employee ID:    ${empId}`,
    `Reference ID:   ${refId}`,
    `Trade:          ${trade}`,
    `Contractor:     ${contractor}`,
    `Completed Step: ${meta.completedLabel}`,
    `Next Step:      ${meta.nextLabel}`,
    `Processed By:   ${actor?.name || 'System'} (${actor?.email || actor?.role || 'Staff'})`,
    extraDetails ? `Notes:          ${extraDetails}` : null,
    ``,
    `Open Portal: ${portalUrl}`
  ].filter(Boolean).join('\n');

  const accentColor = isAlert ? '#DC2626' : (isCompleted ? '#059669' : '#1E3A8A');

  const html = `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 620px; margin: 0 auto; border: 1px solid #E2E8F0; border-radius: 10px; overflow: hidden; background: #FFFFFF;">
      <div style="background: #0F172A; color: #FFFFFF; padding: 18px 24px; border-bottom: 4px solid ${accentColor};">
        <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #94A3B8; font-weight: 700;">
          Lloyds Metals &amp; Energy • Worker Onboarding Portal
        </div>
        <h2 style="margin: 6px 0 0 0; font-size: 18px; color: #FFFFFF;">${escapeHtml(meta.nextLabel)}</h2>
      </div>
      <div style="padding: 22px 24px; color: #1E293B; font-size: 14px; line-height: 1.55;">
        <p style="margin-top: 0;">${escapeHtml(meta.actionSummary)}</p>
        <table style="width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 13px;">
          <tr><td style="padding: 8px 10px; border: 1px solid #E2E8F0; background: #F8FAFC; font-weight: 700; width: 36%;">Employee ID</td><td style="padding: 8px 10px; border: 1px solid #E2E8F0; font-weight: 700; color: #DC2626;">${escapeHtml(empId)}</td></tr>
          <tr><td style="padding: 8px 10px; border: 1px solid #E2E8F0; background: #F8FAFC; font-weight: 700;">Worker Name</td><td style="padding: 8px 10px; border: 1px solid #E2E8F0;">${escapeHtml(fullName)}</td></tr>
          <tr><td style="padding: 8px 10px; border: 1px solid #E2E8F0; background: #F8FAFC; font-weight: 700;">Reference ID</td><td style="padding: 8px 10px; border: 1px solid #E2E8F0;">${escapeHtml(refId)}</td></tr>
          <tr><td style="padding: 8px 10px; border: 1px solid #E2E8F0; background: #F8FAFC; font-weight: 700;">Trade / Skill</td><td style="padding: 8px 10px; border: 1px solid #E2E8F0;">${escapeHtml(trade)}</td></tr>
          <tr><td style="padding: 8px 10px; border: 1px solid #E2E8F0; background: #F8FAFC; font-weight: 700;">Contractor</td><td style="padding: 8px 10px; border: 1px solid #E2E8F0;">${escapeHtml(contractor)}</td></tr>
          <tr><td style="padding: 8px 10px; border: 1px solid #E2E8F0; background: #F8FAFC; font-weight: 700;">Completed Step</td><td style="padding: 8px 10px; border: 1px solid #E2E8F0;">${escapeHtml(meta.completedLabel)}</td></tr>
          <tr><td style="padding: 8px 10px; border: 1px solid #E2E8F0; background: #F8FAFC; font-weight: 700;">Processed By</td><td style="padding: 8px 10px; border: 1px solid #E2E8F0;">${escapeHtml(actor?.name || 'System')} (${escapeHtml(actor?.email || actor?.role || 'Staff')})</td></tr>
          ${extraDetails ? `<tr><td style="padding: 8px 10px; border: 1px solid #E2E8F0; background: #F8FAFC; font-weight: 700;">Details</td><td style="padding: 8px 10px; border: 1px solid #E2E8F0;">${escapeHtml(extraDetails)}</td></tr>` : ''}
        </table>
        <div style="margin-top: 20px;">
          <a href="${sanitizeHref(portalUrl)}" style="display: inline-block; padding: 10px 18px; background: ${accentColor}; color: #FFFFFF; text-decoration: none; border-radius: 6px; font-weight: 700; font-size: 13px;">
            Open Worker Onboarding Portal →
          </a>
        </div>
      </div>
    </div>
  `;

  return { subject, text, html };
};

const isTransientSmtpError = (err) => {
  const msg = String(err?.message || '').toLowerCase();
  const code = String(err?.code || '').toUpperCase();
  return (
    ['ETIMEDOUT', 'ECONNRESET', 'ESOCKET', 'EAI_AGAIN', 'ECONNREFUSED'].includes(code) ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('handshake') ||
    msg.includes('connection closed')
  );
};

const sendTrackedMail = async ({ recipients = [], ccRecipients = [], subject, text, html, meta = {} }) => {
  const cleanRecipients = normalizeEmailList(recipients);
  const cleanCc = normalizeEmailList(ccRecipients).filter(e => !cleanRecipients.includes(e));
  const logEntry = {
    id: `MAIL-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    timestamp: new Date().toISOString(),
    ...meta,
    recipients: cleanRecipients,
    ...(cleanCc.length > 0 ? { ccRecipients: cleanCc } : {}),
    subject,
    status: 'PENDING',
    messageId: null,
    error: null
  };

  if (cleanRecipients.length === 0) {
    logEntry.status = 'NO_ACTIVE_RECIPIENTS';
    logEntry.error = meta.emptyRecipientsError || 'No active recipient email addresses found.';
    emailLogs.unshift(logEntry);
    saveEmailLogs(emailLogs);
    return logEntry;
  }

  const smtp = getSmtpStatus();
  if (!smtp.configured) {
    logEntry.status = 'QUEUED_NO_SMTP';
    logEntry.error = 'SMTP not configured in .env (SMTP_HOST, SMTP_USER, SMTP_PASS).';
    console.log(`[Email] Queued (${meta.transitionKey || 'MAIL'}) -> ${cleanRecipients.join(', ')} | Subject: "${subject}" [SMTP not configured]`);
    emailLogs.unshift(logEntry);
    saveEmailLogs(emailLogs);
    return logEntry;
  }

  const attemptSend = async () => {
    const transporter = createTransporter();
    try {
      return await Promise.race([
        transporter.sendMail({
          from: smtp.from,
          to: cleanRecipients.join(', '),
          ...(cleanCc.length > 0 ? { cc: cleanCc.join(', ') } : {}),
          subject,
          text,
          html
        }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('SMTP send timed out after 25s')), 25000))
      ]);
    } finally {
      try { transporter.close(); } catch { }
    }
  };

  try {
    let info;
    try {
      info = await attemptSend();
    } catch (firstErr) {
      if (!isTransientSmtpError(firstErr)) throw firstErr;
      await new Promise(resolve => setTimeout(resolve, 1200));
      info = await attemptSend();
    }
    logEntry.status = 'SENT';
    logEntry.messageId = info.messageId || null;
    console.log(`[Email] Sent (${meta.transitionKey || 'MAIL'}) -> ${cleanRecipients.join(', ')} | MessageId: ${info.messageId}`);
  } catch (err) {
    logEntry.status = 'FAILED';
    logEntry.error = err.message;
    console.error(`[Email] Failed (${meta.transitionKey || 'MAIL'}) -> ${cleanRecipients.join(', ')}:`, err.message);
  }

  emailLogs.unshift(logEntry);
  saveEmailLogs(emailLogs);
  void dbLogEmailNotification(logEntry).catch(() => {});
  return logEntry;
};

export const getStageRecipientCoverage = (accounts = []) => {
  const fallbackMap = dailyReportConfig.stageFallbackRecipients || {};
  const coverage = {};
  for (const role of STAGE_ROLES_FOR_NOTIFICATIONS) {
    const accountEmails = normalizeEmailList(
      (accounts || [])
        .filter(acc => acc && acc.status !== 'INACTIVE' && acc.receiveEmails !== false && acc.role === role && acc.email)
        .map(acc => acc.email)
    );
    const fallbackEmails = normalizeEmailList(fallbackMap[role] || []);
    const allRecipients = normalizeEmailList([...accountEmails, ...fallbackEmails]);
    coverage[role] = {
      role,
      accountEmails,
      fallbackEmails,
      totalRecipients: allRecipients.length,
      recipients: allRecipients
    };
  }
  return coverage;
};

/**
 * Resolve active recipient email addresses for the next step's role(s) and send/log email.
 */
export const notifyNextStageUsers = async ({
  transitionKey,
  nextRoles = [],
  worker,
  accounts = [],
  actor = null,
  extraDetails = ''
}) => {
  const roles = Array.isArray(nextRoles) ? nextRoles : [nextRoles];
  const fallbackMap = dailyReportConfig.stageFallbackRecipients || {};
  const accountRecipients = (accounts || [])
    .filter(acc => acc && acc.status !== 'INACTIVE' && acc.receiveEmails !== false && roles.includes(acc.role) && acc.email)
    .map(acc => acc.email.toLowerCase());
  const fallbackRecipients = roles.flatMap(r => fallbackMap[r] || []);
  const recipients = normalizeEmailList([...accountRecipients, ...fallbackRecipients]);

  const { subject, text, html } = buildEmailContent({
    transitionKey,
    worker,
    nextRoles: roles,
    actor,
    extraDetails
  });

  return sendTrackedMail({
    recipients,
    subject,
    text,
    html,
    meta: {
      transitionKey,
      workerId: worker?.id || '',
      assignedWorkerId: worker?.assignedWorkerId || '',
      workerName: worker?.hr?.fullName || '',
      nextRoles: roles,
      emptyRecipientsError: `No active user accounts found for role(s): ${roles.join(', ')}`
    }
  });
};

export const sendMedicalFollowUpEmail = async ({ worker, accounts = [] }) => {
  const days = worker?.medical?.followUpDays || 'scheduled';
  const dueDate = worker?.medical?.followUpDate || new Date().toISOString().slice(0, 10);
  return notifyNextStageUsers({
    transitionKey: 'MEDICAL_FOLLOWUP_DUE',
    nextRoles: ['MEDICAL', 'HR', 'ADMIN'],
    worker,
    accounts,
    actor: { name: 'Automated Medical Scheduler', role: 'SYSTEM' },
    extraDetails: `Follow-up period of ${days} day(s) completed on ${dueDate}. Original Remarks: ${worker?.medical?.remarks || '—'}`
  });
};

/**
 * Send welcome credentials + portal URL + password reset link when a new user account is created.
 */
export const sendAccountCreatedEmail = async ({ user, rawPassword, portalUrl, resetUrl, createdBy }) => {
  const cleanPortal = portalUrl || process.env.APP_URL || 'https://taskai.lloyds.in/onboarding/';
  const usernameAlias = user?.aliases?.[1] || user?.email?.split('@')[0] || user?.email;
  const subject = `[Lloyds Worker Onboarding] Your Account Credentials & Portal Access (${user?.role || 'STAFF'})`;

  const text = [
    `Hello ${user?.name || 'Team Member'},`,
    ``,
    `Your account has been created in the Lloyds Worker Onboarding & Camp Management Portal by ${createdBy || 'Site Administrator'}.`,
    ``,
    `Portal Link:         ${cleanPortal}`,
    `Username / Email:    ${user?.email}`,
    `Short Username:      ${usernameAlias}`,
    `Password Setup:      Use the one-time secure setup link below to set your password`,
    `Assigned Department: ${user?.department || user?.role || 'Operations'} (${user?.role || 'STAFF'})`,
    ``,
    `Set / Reset Password Link (valid 24 hours):`,
    `${resetUrl}`,
    ``,
    `For security, please set your personal password immediately using the secure link above.`
  ].join('\n');

  const html = `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 620px; margin: 0 auto; border: 1px solid #E2E8F0; border-radius: 10px; overflow: hidden; background: #FFFFFF;">
      <div style="background: #0F172A; color: #FFFFFF; padding: 18px 24px; border-bottom: 4px solid #E82329;">
        <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #94A3B8; font-weight: 700;">
          Lloyds Worker Onboarding Portal
        </div>
        <h2 style="margin: 6px 0 0 0; font-size: 18px; color: #FFFFFF;">Welcome! Your Staff Account Is Ready</h2>
      </div>
      <div style="padding: 22px 24px; color: #1E293B; font-size: 14px; line-height: 1.55;">
        <p style="margin-top: 0;">Hello <strong>${escapeHtml(user?.name || 'Team Member')}</strong>,</p>
        <p>Your portal account has been authorized by <strong>${escapeHtml(createdBy || 'Administrator')}</strong>. Below are your login credentials and password reset link:</p>
        <table style="width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 13px;">
          <tr><td style="padding: 8px 10px; border: 1px solid #E2E8F0; background: #F8FAFC; font-weight: 700; width: 38%;">Portal URL</td><td style="padding: 8px 10px; border: 1px solid #E2E8F0;"><a href="${sanitizeHref(cleanPortal)}" style="color: #2563EB; font-weight: 600;">${escapeHtml(cleanPortal)}</a></td></tr>
          <tr><td style="padding: 8px 10px; border: 1px solid #E2E8F0; background: #F8FAFC; font-weight: 700;">Username (Work Email)</td><td style="padding: 8px 10px; border: 1px solid #E2E8F0; font-weight: 700;">${escapeHtml(user?.email)}</td></tr>
          <tr><td style="padding: 8px 10px; border: 1px solid #E2E8F0; background: #F8FAFC; font-weight: 700;">Short Username</td><td style="padding: 8px 10px; border: 1px solid #E2E8F0;">${escapeHtml(usernameAlias)}</td></tr>
          <tr><td style="padding: 8px 10px; border: 1px solid #E2E8F0; background: #F8FAFC; font-weight: 700;">Account Password</td><td style="padding: 8px 10px; border: 1px solid #E2E8F0; font-weight: 600; color: #0F172A;">Use the secure 24-hour Reset / Set Password button below</td></tr>
          <tr><td style="padding: 8px 10px; border: 1px solid #E2E8F0; background: #F8FAFC; font-weight: 700;">Role / Department</td><td style="padding: 8px 10px; border: 1px solid #E2E8F0;">${escapeHtml(user?.department || user?.role)} (${escapeHtml(user?.role)})</td></tr>
        </table>
        <div style="margin-top: 20px; display: flex; gap: 10px; flex-wrap: wrap;">
          <a href="${sanitizeHref(cleanPortal)}" style="display: inline-block; padding: 10px 18px; background: #E82329; color: #FFFFFF; text-decoration: none; border-radius: 6px; font-weight: 700; font-size: 13px; margin-right: 8px;">
            Open Onboarding Portal →
          </a>
          <a href="${sanitizeHref(resetUrl)}" style="display: inline-block; padding: 10px 18px; background: #0F172A; color: #FFFFFF; text-decoration: none; border-radius: 6px; font-weight: 700; font-size: 13px;">
            Reset / Change Password →
          </a>
        </div>
        <p style="margin-top: 16px; font-size: 12px; color: #64748B;">
          Password Reset Link (valid 24 hours): <a href="${sanitizeHref(resetUrl)}" style="color: #2563EB; word-break: break-all;">${escapeHtml(resetUrl)}</a>
        </p>
      </div>
    </div>
  `;

  return sendTrackedMail({
    recipients: [user?.email],
    subject,
    text,
    html,
    meta: {
      transitionKey: 'USER_ACCOUNT_CREATED',
      workerName: user?.name || '',
      nextRoles: [user?.role || 'STAFF']
    }
  });
};

/**
 * Send a one-time password reset link to an existing user's email.
 */
export const sendPasswordResetEmail = async ({ user, portalUrl, resetUrl, requestedBy = null }) => {
  const cleanPortal = portalUrl || process.env.APP_URL || 'https://taskai.lloyds.in/onboarding/';
  const subject = `[Lloyds Worker Onboarding] Password Reset Link`;

  const text = [
    `Hello ${user?.name || 'Team Member'},`,
    ``,
    requestedBy
      ? `An administrator (${requestedBy}) sent you a password reset link for the Lloyds Worker Onboarding Portal.`
      : `We received a request to reset your password for the Lloyds Worker Onboarding Portal.`,
    ``,
    `Username / Email: ${user?.email}`,
    `Portal Link:      ${cleanPortal}`,
    ``,
    `Click the link below to set a new password (valid for 1 hour):`,
    `${resetUrl}`,
    ``,
    `If you did not request this, you can safely ignore this email.`
  ].join('\n');

  const html = `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 620px; margin: 0 auto; border: 1px solid #E2E8F0; border-radius: 10px; overflow: hidden; background: #FFFFFF;">
      <div style="background: #0F172A; color: #FFFFFF; padding: 18px 24px; border-bottom: 4px solid #2563EB;">
        <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #94A3B8; font-weight: 700;">
          Lloyds Worker Onboarding Portal
        </div>
        <h2 style="margin: 6px 0 0 0; font-size: 18px; color: #FFFFFF;">Password Reset Request</h2>
      </div>
      <div style="padding: 22px 24px; color: #1E293B; font-size: 14px; line-height: 1.55;">
        <p style="margin-top: 0;">Hello <strong>${escapeHtml(user?.name || 'Team Member')}</strong>,</p>
        <p>${requestedBy ? `An administrator (<strong>${escapeHtml(requestedBy)}</strong>) generated a password reset link for your account.` : 'Use the secure link below to reset your portal password.'}</p>
        <p style="font-size: 13px; color: #475569;"><strong>Username:</strong> ${escapeHtml(user?.email)}<br/><strong>Portal URL:</strong> <a href="${sanitizeHref(cleanPortal)}" style="color: #2563EB;">${escapeHtml(cleanPortal)}</a></p>
        <div style="margin: 20px 0;">
          <a href="${sanitizeHref(resetUrl)}" style="display: inline-block; padding: 11px 20px; background: #E82329; color: #FFFFFF; text-decoration: none; border-radius: 6px; font-weight: 700; font-size: 13px;">
            Reset Your Password →
          </a>
        </div>
        <p style="font-size: 12px; color: #64748B;">
          This link expires in <strong>1 hour</strong>. Direct URL: <a href="${sanitizeHref(resetUrl)}" style="color: #2563EB; word-break: break-all;">${escapeHtml(resetUrl)}</a>
        </p>
      </div>
    </div>
  `;

  return sendTrackedMail({
    recipients: [user?.email],
    subject,
    text,
    html,
    meta: {
      transitionKey: 'PASSWORD_RESET_LINK',
      workerName: user?.name || '',
      nextRoles: [user?.role || 'STAFF']
    }
  });
};

export const sendTestEmail = async (toEmail) => {
  const logEntry = await sendTrackedMail({
    recipients: [toEmail],
    subject: '[Test] Lloyds Worker Onboarding — SMTP Email Notifications Active',
    text: 'SMTP email notifications for the Worker Onboarding System are configured and working properly.',
    html: `
      <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 560px; margin: 0 auto; border: 1px solid #E2E8F0; border-radius: 10px; overflow: hidden; background: #FFFFFF;">
        <div style="background: #0F172A; color: #FFFFFF; padding: 16px 22px; border-bottom: 4px solid #059669;">
          <h2 style="margin: 0; font-size: 16px; color: #FFFFFF;">SMTP Test Successful</h2>
        </div>
        <div style="padding: 20px 22px; color: #1E293B; font-size: 14px; line-height: 1.55;">
          <p style="margin: 0;">SMTP email notifications for the <strong>Lloyds Worker Onboarding System</strong> are configured and delivering properly.</p>
          <p style="margin: 12px 0 0 0; font-size: 12px; color: #64748B;">Sent at ${escapeHtml(new Date().toLocaleString('en-IN', { timeZone: IST_TIMEZONE }))} IST</p>
        </div>
      </div>
    `,
    meta: {
      transitionKey: 'SMTP_TEST_EMAIL',
      workerName: 'SMTP Diagnostic Test',
      nextRoles: ['ADMIN']
    }
  });
  return {
    success: logEntry.status === 'SENT',
    status: logEntry.status,
    messageId: logEntry.messageId,
    error: logEntry.error,
    to: toEmail
  };
};

// ============================================================================
// DAILY END-OF-DAY SUMMARY REPORT BUILDER & EMAIL DISPATCHER
// ============================================================================

export const buildDailySummaryReport = (workers = [], contractorsMaster = [], targetDateIst = null) => {
  const reportDateIst = targetDateIst && /^\d{4}-\d{2}-\d{2}$/.test(String(targetDateIst))
    ? String(targetDateIst)
    : getIstNowParts().dateKey;

  const list = Array.isArray(workers) ? workers : [];
  const totalWorkers = list.length;

  const pipeline = {
    hrCount: 0,
    medicalCount: 0,
    safetyCount: 0,
    cwmsCount: 0,
    itCount: 0,
    campCount: 0,
    completedCount: 0,
    flaggedCount: 0,
    inProgressCount: 0
  };

  let todayRegistrations = 0;
  let todayContractorSubmissions = 0;
  let todayHrDirect = 0;
  let todayCompleted = 0;
  let photoReadyCount = 0;
  let medicalExamined = 0;
  let medicalFit = 0;
  let medicalHold = 0;
  let medicalUnfit = 0;
  let followUpsScheduled = 0;
  let safetyBriefed = 0;
  let cwmsMapped = 0;
  let cwmsSynced = 0;
  let itBiometricsEnrolled = 0;
  let campAllocated = 0;

  const todayStageActivity = {
    registeredToday: 0,
    medicalProcessedToday: 0,
    safetyProcessedToday: 0,
    cwmsMappedToday: 0,
    itEnrolledToday: 0,
    campAllocatedToday: 0,
    completedToday: 0
  };

  const contractorMap = new Map();
  const ensureContractor = (rawName) => {
    const name = String(rawName || 'Unassigned / Direct').trim() || 'Unassigned / Direct';
    if (!contractorMap.has(name)) {
      contractorMap.set(name, {
        contractorName: name,
        total: 0,
        todayRegistrations: 0,
        todayCompleted: 0,
        pendingPipeline: 0,
        completed: 0,
        flagged: 0
      });
    }
    return contractorMap.get(name);
  };

  // Seed active contractors from master so contractors with 0 today appear accurately in master context if workers exist
  (Array.isArray(contractorsMaster) ? contractorsMaster : []).forEach(c => {
    if (c?.companyName) ensureContractor(c.companyName);
  });

  const locationMap = new Map();
  const tradeMap = new Map();

  for (const w of list) {
    const stage = Number(w?.stage);
    if (stage === 1) pipeline.hrCount += 1;
    else if (stage === 2) pipeline.medicalCount += 1;
    else if (stage === 3) pipeline.safetyCount += 1;
    else if (stage === 4) pipeline.cwmsCount += 1;
    else if (stage === 5) pipeline.itCount += 1;
    else if (stage === 6) pipeline.campCount += 1;
    else if (stage === 7) pipeline.completedCount += 1;
    else if (stage === -1) pipeline.flaggedCount += 1;
    if (stage > 0 && stage < 7) pipeline.inProgressCount += 1;

    const regIst = getIstDateKey(w?.createdAt);
    const isTodayReg = regIst === reportDateIst;
    const isTodayCompleted = Boolean(w?.completedAt && getIstDateKey(w.completedAt) === reportDateIst);

    if (isTodayReg) {
      todayRegistrations += 1;
      todayStageActivity.registeredToday += 1;
      if (w?.hr?.submittedByRole === 'CONTRACTOR') todayContractorSubmissions += 1;
      else todayHrDirect += 1;
    }
    if (isTodayCompleted) {
      todayCompleted += 1;
      todayStageActivity.completedToday += 1;
    }

    if (getIstDateKey(w?.medical?.examinedAt) === reportDateIst) todayStageActivity.medicalProcessedToday += 1;
    if (getIstDateKey(w?.safety?.briefedAt) === reportDateIst) todayStageActivity.safetyProcessedToday += 1;
    if (getIstDateKey(w?.cwms?.enteredAt) === reportDateIst) todayStageActivity.cwmsMappedToday += 1;
    if (getIstDateKey(w?.it?.enrolledAt) === reportDateIst) todayStageActivity.itEnrolledToday += 1;
    if (getIstDateKey(w?.camp?.allocatedAt) === reportDateIst) todayStageActivity.campAllocatedToday += 1;

    if (Boolean(String(w?.hr?.photo || w?.photo || '').trim() || w?.hasPhoto || w?.hr?.hasPhoto)) {
      photoReadyCount += 1;
    }

    const fitStatus = w?.medical?.fitnessStatus;
    if (fitStatus) {
      medicalExamined += 1;
      if (['FIT', 'FIT_WITH_PRECAUTIONS', 'FIT_WITH_FOLLOW_UP'].includes(fitStatus)) medicalFit += 1;
      if (fitStatus === 'HOLD') medicalHold += 1;
      if (fitStatus === 'UNFIT') medicalUnfit += 1;
      if (fitStatus === 'FIT_WITH_FOLLOW_UP') followUpsScheduled += 1;
    }
    if (w?.safety?.briefedAt || stage > 3 || stage === 7) safetyBriefed += 1;
    if (w?.cwms?.enteredAt || stage > 4 || stage === 7) cwmsMapped += 1;
    if (w?.it?.cwmsRegistered) cwmsSynced += 1;
    if (w?.it?.faceBiometricRegistered) itBiometricsEnrolled += 1;
    if (w?.camp?.allocatedAt || stage === 7) campAllocated += 1;

    const cRow = ensureContractor(w?.hr?.contractorName);
    cRow.total += 1;
    if (isTodayReg) cRow.todayRegistrations += 1;
    if (isTodayCompleted) cRow.todayCompleted += 1;
    if (stage === 7) cRow.completed += 1;
    else if (stage === -1) cRow.flagged += 1;
    else cRow.pendingPipeline += 1;

    const locCode = String(w?.hr?.locationCode || '15').trim() || '15';
    const locName = String(w?.hr?.locationName || w?.hr?.workingLocation || `Site ${locCode}`).trim();
    if (!locationMap.has(locCode)) {
      locationMap.set(locCode, { code: locCode, name: locName, total: 0, todayRegistrations: 0, completed: 0, pending: 0, flagged: 0 });
    }
    const locRow = locationMap.get(locCode);
    locRow.total += 1;
    if (isTodayReg) locRow.todayRegistrations += 1;
    if (stage === 7) locRow.completed += 1;
    else if (stage === -1) locRow.flagged += 1;
    else locRow.pending += 1;

    const trade = String(w?.hr?.trade || 'Unassigned').trim() || 'Unassigned';
    if (!tradeMap.has(trade)) tradeMap.set(trade, { trade, total: 0, todayRegistrations: 0 });
    const tRow = tradeMap.get(trade);
    tRow.total += 1;
    if (isTodayReg) tRow.todayRegistrations += 1;
  }

  const contractorSummary = Array.from(contractorMap.values())
    .filter(c => c.total > 0)
    .map(c => ({
      ...c,
      completionPct: c.total ? Math.round((c.completed / c.total) * 100) : 0
    }))
    .sort((a, b) => (b.todayRegistrations - a.todayRegistrations) || (b.total - a.total) || a.contractorName.localeCompare(b.contractorName));

  const todayContractors = contractorSummary.filter(c => c.todayRegistrations > 0);
  const locationSummary = Array.from(locationMap.values()).sort((a, b) => b.total - a.total);
  const topTrades = Array.from(tradeMap.values())
    .sort((a, b) => (b.todayRegistrations - a.todayRegistrations) || (b.total - a.total))
    .slice(0, 10);

  const pct = (num, den) => (den > 0 ? ((num / den) * 100).toFixed(1) : '0.0');

  return {
    reportDateIst,
    generatedAtIst: new Date().toLocaleString('en-IN', { timeZone: IST_TIMEZONE, hour12: true }),
    totalWorkers,
    todayRegistrations,
    todayContractorSubmissions,
    todayHrDirect,
    todayCompleted,
    todayStageActivity,
    pipeline,
    kpis: {
      photoReadyCount,
      photoReadyPct: pct(photoReadyCount, totalWorkers),
      medicalExamined,
      medicalFit,
      medicalFitRatePct: pct(medicalFit, medicalExamined),
      medicalHold,
      medicalUnfit,
      followUpsScheduled,
      safetyBriefed,
      safetyBriefedPct: pct(safetyBriefed, totalWorkers),
      cwmsMapped,
      cwmsSynced,
      itBiometricsEnrolled,
      campAllocated,
      gatePassActiveRatePct: pct(pipeline.completedCount, totalWorkers)
    },
    todayContractors,
    contractorSummary,
    locationSummary,
    topTrades
  };
};

const buildDailySummaryEmailContent = (summary, config = dailyReportConfig) => {
  const portalUrl = process.env.APP_URL || 'https://taskai.lloyds.in/onboarding/';
  const prefix = config?.subjectPrefix || '[Lloyds Daily Summary]';
  const subject = `${prefix} ${summary.reportDateIst} IST — ${summary.todayRegistrations} Today Reg | ${summary.pipeline.completedCount} Gate Passes | ${summary.totalWorkers} Total`;

  const stageRows = [
    ['Stage 1: HR Intake / Contractor Review Pending', summary.pipeline.hrCount, summary.todayStageActivity.registeredToday],
    ['Stage 2: Medical Screening Pending', summary.pipeline.medicalCount, summary.todayStageActivity.medicalProcessedToday],
    ['Stage 3: EHS Safety & PPE Pending', summary.pipeline.safetyCount, summary.todayStageActivity.safetyProcessedToday],
    ['Stage 4: CWMS Data Mapping Pending', summary.pipeline.cwmsCount, summary.todayStageActivity.cwmsMappedToday],
    ['Stage 5: IT Biometrics & CWMS Push Pending', summary.pipeline.itCount, summary.todayStageActivity.itEnrolledToday],
    ['Stage 6: Camp Allocation Pending', summary.pipeline.campCount, summary.todayStageActivity.campAllocatedToday],
    ['Stage 7: Gate Pass Activated (Completed)', summary.pipeline.completedCount, summary.todayCompleted],
    ['Halted / Medical Unfit (Flagged)', summary.pipeline.flaggedCount, 0]
  ];

  const todayContractorTableHtml = summary.todayContractors.length > 0
    ? summary.todayContractors.map(c => `
        <tr>
          <td style="padding:7px 10px;border:1px solid #E2E8F0;font-weight:600;color:#0F172A;">${escapeHtml(c.contractorName)}</td>
          <td style="padding:7px 10px;border:1px solid #E2E8F0;text-align:right;font-weight:700;color:#2563EB;">${c.todayRegistrations}</td>
          <td style="padding:7px 10px;border:1px solid #E2E8F0;text-align:right;color:#059669;font-weight:600;">${c.todayCompleted}</td>
          <td style="padding:7px 10px;border:1px solid #E2E8F0;text-align:right;">${c.total}</td>
          <td style="padding:7px 10px;border:1px solid #E2E8F0;text-align:right;">${c.pendingPipeline}</td>
          <td style="padding:7px 10px;border:1px solid #E2E8F0;text-align:right;color:#059669;">${c.completed} (${c.completionPct}%)</td>
        </tr>
      `).join('')
    : `<tr><td colspan="6" style="padding:10px;border:1px solid #E2E8F0;text-align:center;color:#64748B;">No new worker registrations recorded on ${escapeHtml(summary.reportDateIst)} (IST).</td></tr>`;

  const topContractorRows = summary.contractorSummary.slice(0, 30);
  const overallContractorTableHtml = topContractorRows.map((c, idx) => `
    <tr style="background:${idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF'};">
      <td style="padding:6px 10px;border:1px solid #E2E8F0;color:#0F172A;font-weight:600;">${escapeHtml(c.contractorName)}</td>
      <td style="padding:6px 10px;border:1px solid #E2E8F0;text-align:right;font-weight:700;color:${c.todayRegistrations > 0 ? '#2563EB' : '#64748B'};">${c.todayRegistrations}</td>
      <td style="padding:6px 10px;border:1px solid #E2E8F0;text-align:right;font-weight:700;">${c.total}</td>
      <td style="padding:6px 10px;border:1px solid #E2E8F0;text-align:right;color:#D97706;">${c.pendingPipeline}</td>
      <td style="padding:6px 10px;border:1px solid #E2E8F0;text-align:right;color:#059669;font-weight:600;">${c.completed}</td>
      <td style="padding:6px 10px;border:1px solid #E2E8F0;text-align:right;color:#DC2626;">${c.flagged}</td>
      <td style="padding:6px 10px;border:1px solid #E2E8F0;text-align:right;">${c.completionPct}%</td>
    </tr>
  `).join('');

  const html = `
    <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:760px;margin:0 auto;border:1px solid #E2E8F0;border-radius:12px;overflow:hidden;background:#FFFFFF;color:#1E293B;">
      <div style="background:#0F172A;color:#FFFFFF;padding:20px 24px;border-bottom:4px solid #E82329;">
        <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.08em;color:#94A3B8;font-weight:700;">
          Lloyds Metals &amp; Energy • Automated End-of-Day Workforce Report
        </div>
        <h2 style="margin:6px 0 2px 0;font-size:20px;color:#FFFFFF;">Daily Onboarding Summary — ${escapeHtml(summary.reportDateIst)} (IST)</h2>
        <div style="font-size:12px;color:#CBD5E1;">Generated: ${escapeHtml(summary.generatedAtIst)} IST</div>
      </div>

      <div style="padding:20px 24px;">
        <table style="width:100%;border-collapse:separate;border-spacing:8px 0;margin:0 -8px 18px -8px;">
          <tr>
            <td style="width:25%;background:#EFF6FF;border:1px solid #BFDBFE;border-radius:8px;padding:12px;text-align:center;">
              <div style="font-size:11px;font-weight:700;color:#1D4ED8;text-transform:uppercase;">Today's Registrations</div>
              <div style="font-size:24px;font-weight:800;color:#1E3A8A;margin-top:4px;">${summary.todayRegistrations}</div>
              <div style="font-size:11px;color:#475569;">HR: ${summary.todayHrDirect} • Vendor: ${summary.todayContractorSubmissions}</div>
            </td>
            <td style="width:25%;background:#ECFDF5;border:1px solid #A7F3D0;border-radius:8px;padding:12px;text-align:center;">
              <div style="font-size:11px;font-weight:700;color:#047857;text-transform:uppercase;">Gate Pass Active</div>
              <div style="font-size:24px;font-weight:800;color:#065F46;margin-top:4px;">${summary.pipeline.completedCount}</div>
              <div style="font-size:11px;color:#475569;">+${summary.todayCompleted} completed today</div>
            </td>
            <td style="width:25%;background:#FFFBEB;border:1px solid #FDE68A;border-radius:8px;padding:12px;text-align:center;">
              <div style="font-size:11px;font-weight:700;color:#B45309;text-transform:uppercase;">Active In Pipeline</div>
              <div style="font-size:24px;font-weight:800;color:#92400E;margin-top:4px;">${summary.pipeline.inProgressCount}</div>
              <div style="font-size:11px;color:#475569;">Across Stages 1–6</div>
            </td>
            <td style="width:25%;background:#F8FAFC;border:1px solid #CBD5E1;border-radius:8px;padding:12px;text-align:center;">
              <div style="font-size:11px;font-weight:700;color:#334155;text-transform:uppercase;">Total Master Workers</div>
              <div style="font-size:24px;font-weight:800;color:#0F172A;margin-top:4px;">${summary.totalWorkers}</div>
              <div style="font-size:11px;color:#DC2626;">${summary.pipeline.flaggedCount} Flagged / Unfit</div>
            </td>
          </tr>
        </table>

        <h3 style="margin:18px 0 8px 0;font-size:15px;color:#0F172A;border-bottom:1px solid #E2E8F0;padding-bottom:6px;">
          1. Stage-Wise Pipeline &amp; Today's Throughput KPIs
        </h3>
        <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:16px;">
          <thead>
            <tr style="background:#F1F5F9;">
              <th style="padding:8px 10px;border:1px solid #E2E8F0;text-align:left;">Onboarding Stage</th>
              <th style="padding:8px 10px;border:1px solid #E2E8F0;text-align:right;">Current Queue / Count</th>
              <th style="padding:8px 10px;border:1px solid #E2E8F0;text-align:right;">Processed Today (${escapeHtml(summary.reportDateIst)})</th>
            </tr>
          </thead>
          <tbody>
            ${stageRows.map(([label, qCount, todayAct], i) => `
              <tr style="background:${i % 2 === 1 ? '#F8FAFC' : '#FFFFFF'};">
                <td style="padding:7px 10px;border:1px solid #E2E8F0;font-weight:600;">${escapeHtml(label)}</td>
                <td style="padding:7px 10px;border:1px solid #E2E8F0;text-align:right;font-weight:700;">${qCount}</td>
                <td style="padding:7px 10px;border:1px solid #E2E8F0;text-align:right;color:#2563EB;font-weight:700;">${todayAct}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>

        <h3 style="margin:18px 0 8px 0;font-size:15px;color:#0F172A;border-bottom:1px solid #E2E8F0;padding-bottom:6px;">
          2. Operational Compliance &amp; Readiness KPIs
        </h3>
        <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:16px;">
          <tr>
            <td style="padding:7px 10px;border:1px solid #E2E8F0;background:#F8FAFC;font-weight:600;width:30%;">Photo Readiness</td>
            <td style="padding:7px 10px;border:1px solid #E2E8F0;width:20%;font-weight:700;">${summary.kpis.photoReadyCount} (${summary.kpis.photoReadyPct}%)</td>
            <td style="padding:7px 10px;border:1px solid #E2E8F0;background:#F8FAFC;font-weight:600;width:30%;">Medical Fitness Rate</td>
            <td style="padding:7px 10px;border:1px solid #E2E8F0;width:20%;font-weight:700;">${summary.kpis.medicalFit}/${summary.kpis.medicalExamined} (${summary.kpis.medicalFitRatePct}%)</td>
          </tr>
          <tr>
            <td style="padding:7px 10px;border:1px solid #E2E8F0;background:#F8FAFC;font-weight:600;">EHS Briefed</td>
            <td style="padding:7px 10px;border:1px solid #E2E8F0;font-weight:700;">${summary.kpis.safetyBriefed} (${summary.kpis.safetyBriefedPct}%)</td>
            <td style="padding:7px 10px;border:1px solid #E2E8F0;background:#F8FAFC;font-weight:600;">CWMS Mapped / Synced</td>
            <td style="padding:7px 10px;border:1px solid #E2E8F0;font-weight:700;">${summary.kpis.cwmsMapped} mapped • ${summary.kpis.cwmsSynced} synced</td>
          </tr>
          <tr>
            <td style="padding:7px 10px;border:1px solid #E2E8F0;background:#F8FAFC;font-weight:600;">IT Face Biometrics</td>
            <td style="padding:7px 10px;border:1px solid #E2E8F0;font-weight:700;">${summary.kpis.itBiometricsEnrolled}</td>
            <td style="padding:7px 10px;border:1px solid #E2E8F0;background:#F8FAFC;font-weight:600;">Camp Allocated / Follow-Ups</td>
            <td style="padding:7px 10px;border:1px solid #E2E8F0;font-weight:700;">${summary.kpis.campAllocated} camp • ${summary.kpis.followUpsScheduled} follow-up</td>
          </tr>
        </table>

        <h3 style="margin:18px 0 8px 0;font-size:15px;color:#0F172A;border-bottom:1px solid #E2E8F0;padding-bottom:6px;">
          3. Today's Contractor-Wise Registrations (${escapeHtml(summary.reportDateIst)})
        </h3>
        <table style="width:100%;border-collapse:collapse;font-size:12.5px;margin-bottom:16px;">
          <thead>
            <tr style="background:#EFF6FF;">
              <th style="padding:7px 10px;border:1px solid #E2E8F0;text-align:left;">Contractor Agency</th>
              <th style="padding:7px 10px;border:1px solid #E2E8F0;text-align:right;">Today Reg</th>
              <th style="padding:7px 10px;border:1px solid #E2E8F0;text-align:right;">Today Completed</th>
              <th style="padding:7px 10px;border:1px solid #E2E8F0;text-align:right;">Total</th>
              <th style="padding:7px 10px;border:1px solid #E2E8F0;text-align:right;">Pending</th>
              <th style="padding:7px 10px;border:1px solid #E2E8F0;text-align:right;">Gate Pass Active</th>
            </tr>
          </thead>
          <tbody>
            ${todayContractorTableHtml}
          </tbody>
        </table>

        <h3 style="margin:18px 0 8px 0;font-size:15px;color:#0F172A;border-bottom:1px solid #E2E8F0;padding-bottom:6px;">
          4. Overall Contractor-Wise Onboarding Summary (Top ${topContractorRows.length} of ${summary.contractorSummary.length})
        </h3>
        <table style="width:100%;border-collapse:collapse;font-size:12px;margin-bottom:16px;">
          <thead>
            <tr style="background:#F1F5F9;">
              <th style="padding:7px 10px;border:1px solid #E2E8F0;text-align:left;">Contractor</th>
              <th style="padding:7px 10px;border:1px solid #E2E8F0;text-align:right;">Today</th>
              <th style="padding:7px 10px;border:1px solid #E2E8F0;text-align:right;">Total</th>
              <th style="padding:7px 10px;border:1px solid #E2E8F0;text-align:right;">Pending</th>
              <th style="padding:7px 10px;border:1px solid #E2E8F0;text-align:right;">Completed</th>
              <th style="padding:7px 10px;border:1px solid #E2E8F0;text-align:right;">Flagged</th>
              <th style="padding:7px 10px;border:1px solid #E2E8F0;text-align:right;">Done %</th>
            </tr>
          </thead>
          <tbody>
            ${overallContractorTableHtml}
          </tbody>
        </table>

        <h3 style="margin:18px 0 8px 0;font-size:15px;color:#0F172A;border-bottom:1px solid #E2E8F0;padding-bottom:6px;">
          5. Site / Location Summary
        </h3>
        <table style="width:100%;border-collapse:collapse;font-size:12.5px;margin-bottom:18px;">
          <thead>
            <tr style="background:#F1F5F9;">
              <th style="padding:7px 10px;border:1px solid #E2E8F0;text-align:left;">Site / Location</th>
              <th style="padding:7px 10px;border:1px solid #E2E8F0;text-align:right;">Today Reg</th>
              <th style="padding:7px 10px;border:1px solid #E2E8F0;text-align:right;">Total</th>
              <th style="padding:7px 10px;border:1px solid #E2E8F0;text-align:right;">Pending</th>
              <th style="padding:7px 10px;border:1px solid #E2E8F0;text-align:right;">Completed</th>
              <th style="padding:7px 10px;border:1px solid #E2E8F0;text-align:right;">Flagged</th>
            </tr>
          </thead>
          <tbody>
            ${summary.locationSummary.map((l, i) => `
              <tr style="background:${i % 2 === 1 ? '#F8FAFC' : '#FFFFFF'};">
                <td style="padding:6px 10px;border:1px solid #E2E8F0;font-weight:600;">${escapeHtml(l.code)} — ${escapeHtml(l.name)}</td>
                <td style="padding:6px 10px;border:1px solid #E2E8F0;text-align:right;font-weight:700;color:#2563EB;">${l.todayRegistrations}</td>
                <td style="padding:6px 10px;border:1px solid #E2E8F0;text-align:right;font-weight:700;">${l.total}</td>
                <td style="padding:6px 10px;border:1px solid #E2E8F0;text-align:right;">${l.pending}</td>
                <td style="padding:6px 10px;border:1px solid #E2E8F0;text-align:right;color:#059669;">${l.completed}</td>
                <td style="padding:6px 10px;border:1px solid #E2E8F0;text-align:right;color:#DC2626;">${l.flagged}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>

        <div style="margin-top:16px;">
          <a href="${sanitizeHref(portalUrl)}" style="display:inline-block;padding:11px 20px;background:#E82329;color:#FFFFFF;text-decoration:none;border-radius:6px;font-weight:700;font-size:13px;">
            Open Worker Onboarding Dashboard →
          </a>
        </div>
      </div>
    </div>
  `;

  const textLines = [
    `LLOYDS WORKER ONBOARDING — DAILY SUMMARY (${summary.reportDateIst} IST)`,
    `Generated: ${summary.generatedAtIst} IST`,
    ``,
    `HEADLINE KPIs`,
    `- Today's Registrations: ${summary.todayRegistrations} (HR Direct: ${summary.todayHrDirect}, Contractor Portal: ${summary.todayContractorSubmissions})`,
    `- Completed Today: ${summary.todayCompleted}`,
    `- Total Gate Pass Active: ${summary.pipeline.completedCount} (${summary.kpis.gatePassActiveRatePct}%)`,
    `- Active In Pipeline (Stages 1-6): ${summary.pipeline.inProgressCount}`,
    `- Total Master Workers: ${summary.totalWorkers} (Flagged/Unfit: ${summary.pipeline.flaggedCount})`,
    `- Photo Ready: ${summary.kpis.photoReadyCount} (${summary.kpis.photoReadyPct}%) | Medical Fit: ${summary.kpis.medicalFit}/${summary.kpis.medicalExamined} (${summary.kpis.medicalFitRatePct}%)`,
    ``,
    `STAGE BREAKDOWN`,
    ...stageRows.map(([label, q, t]) => `- ${label}: ${q} (Processed today: ${t})`),
    ``,
    `TODAY'S CONTRACTOR-WISE REGISTRATIONS`,
    ...(summary.todayContractors.length > 0
      ? summary.todayContractors.map(c => `- ${c.contractorName}: Today=${c.todayRegistrations}, Total=${c.total}, Completed=${c.completed}`)
      : ['- None today']),
    ``,
    `TOP CONTRACTORS OVERALL`,
    ...topContractorRows.slice(0, 15).map(c => `- ${c.contractorName}: Total=${c.total}, Pending=${c.pendingPipeline}, Completed=${c.completed}, Today=${c.todayRegistrations}`),
    ``,
    `Open Portal: ${portalUrl}`
  ];

  return { subject, text: textLines.join('\n'), html };
};

export const sendDailySummaryReport = async ({
  workers = [],
  contractors = [],
  recipients = null,
  ccRecipients = null,
  date = null,
  isAuto = false
}) => {
  const cfg = dailyReportConfig;
  const targetRecipients = normalizeEmailList(recipients ?? cfg.recipients);
  const targetCc = normalizeEmailList(ccRecipients ?? cfg.ccRecipients);
  const summary = buildDailySummaryReport(workers, contractors, date);
  const { subject, text, html } = buildDailySummaryEmailContent(summary, cfg);

  const mailLog = await sendTrackedMail({
    recipients: targetRecipients,
    ccRecipients: targetCc,
    subject,
    text,
    html,
    meta: {
      transitionKey: isAuto ? 'DAILY_SUMMARY_AUTO_EOD' : 'DAILY_SUMMARY_MANUAL',
      workerName: `Daily Report ${summary.reportDateIst}`,
      nextRoles: ['ADMIN'],
      emptyRecipientsError: 'No Daily Summary email recipients configured.'
    }
  });

  if (mailLog.status === 'SENT' || isAuto) {
    dailyReportConfig = saveDailyReportConfig({
      ...cfg,
      lastSentIstDate: mailLog.status === 'SENT' ? summary.reportDateIst : cfg.lastSentIstDate,
      lastSentAt: new Date().toISOString(),
      lastStatus: mailLog.status,
      lastError: mailLog.error || null,
      lastRecipients: targetRecipients,
      skipAutoSendDate: null
    }, true);
  }

  return { logEntry: mailLog, summary, config: dailyReportConfig };
};

export const shouldTriggerAutoDailySummaryNow = (now = new Date()) => {
  const cfg = dailyReportConfig;
  if (!cfg.enabled || !Array.isArray(cfg.recipients) || cfg.recipients.length === 0) return false;
  const ist = getIstNowParts(now);
  if (cfg.lastSentIstDate === ist.dateKey) return false;
  if (cfg.skipAutoSendDate === ist.dateKey) return false;
  if (cfg.lastStatus === 'FAILED' && cfg.lastSentAt) {
    const elapsedMs = now.getTime() - new Date(cfg.lastSentAt).getTime();
    if (Number.isFinite(elapsedMs) && elapsedMs < 15 * 60 * 1000) return false;
  }
  const target = parseTimeHHMM(cfg.sendTimeIst);
  return ist.minutesOfDay >= target.minutes;
};
