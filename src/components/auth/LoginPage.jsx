import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  Lock,
  ArrowRight,
  Shield,
  Sun,
  Moon,
  User,
  Eye,
  EyeOff,
  AlertCircle,
  KeyRound,
  Key,
  Stethoscope,
  HardHat,
  Fingerprint,
  Home,
  Users,
  Mail,
  CheckCircle2,
  X,
  Building2
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { ChangePasswordModal } from '../common/ChangePasswordModal';
import { ModalDialog } from '../common/ModalDialog';
import {
  apiRequestPasswordReset,
  apiVerifyResetToken,
  apiCompletePasswordReset
} from '../../services/apiService';
import logoMetals from '../../assets/logo_metals.png';
import logoInfra from '../../assets/logo_infra.png';
import SSOModal, { GoogleLogo } from './SSOModal';

export const DEPARTMENT_PRESETS = [
  {
    role: 'ADMIN',
    stageName: 'Executive',
    badge: 'Admin',
    icon: ShieldCheck,
    name: 'Kolli Hemanth',
    designation: 'Site Administrator & Chief Director',
    email: 'hmk@lloyds.in',
    alias: 'admin',
    department: 'Site Administration & Master Control',
    color: '#6366F1'
  },
  {
    role: 'LEADERSHIP',
    stageName: 'KPI View',
    badge: 'Leadership',
    icon: Shield,
    name: 'Leadership',
    designation: 'Leadership',
    email: 'leadership@lloyds.in',
    alias: 'leadership',
    department: 'Leadership',
    color: '#B45309'
  },
  {
    role: 'HR',
    stageName: 'Step 1',
    badge: 'HR Ops',
    icon: Users,
    name: 'HR Operations Officer',
    designation: 'HR Operations Lead',
    email: 'hr@lloyds.in',
    alias: 'hr',
    department: 'Human Resources',
    color: '#0284C7'
  },
  {
    role: 'MEDICAL',
    stageName: 'Step 2',
    badge: 'Medical',
    icon: Stethoscope,
    name: 'Medical Officer',
    designation: 'Chief Medical Officer',
    email: 'medical@lloyds.in',
    alias: 'medical',
    department: 'Occupational Health & Medical Services',
    color: '#EA580C'
  },
  {
    role: 'SAFETY',
    stageName: 'Step 3',
    badge: 'Safety',
    icon: HardHat,
    name: 'EHS Safety Officer',
    designation: 'Lead EHS Safety Engineer',
    email: 'ehs@lloyds.in',
    alias: 'safety',
    department: 'Environment, Health & Safety',
    color: '#D97706'
  },
  {
    role: 'CWMS',
    stageName: 'Step 4',
    badge: 'CWMS Data',
    icon: Building2,
    name: 'CWMS Data Operator',
    designation: 'CWMS Data Coordinator',
    email: 'cwms@lloyds.in',
    alias: 'cwms',
    department: 'CWMS Data Operations',
    color: '#0284C7'
  },
  {
    role: 'IT',
    stageName: 'Step 5',
    badge: 'IT Systems',
    icon: Fingerprint,
    name: 'IT Systems Specialist',
    designation: 'IT Biometric Systems Lead',
    email: 'it@lloyds.in',
    alias: 'it',
    department: 'Information Technology',
    color: '#2563EB'
  },
  {
    role: 'CAMP',
    stageName: 'Step 6',
    badge: 'Camp Housing',
    icon: Home,
    name: 'Camp Housing Supervisor',
    designation: 'Camp Accommodations Supervisor',
    email: 'camp@lloyds.in',
    alias: 'camp',
    department: 'Camp Administration (Gondwana)',
    color: '#059669'
  }
];

export const LoginPage = () => {
  const { login } = useAuth();
  const { toggleTheme, isDark } = useTheme();

  // Active form state (auto-routed to user's department/stage based on login ID)
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [showSSOModal, setShowSSOModal] = useState(false);
  const [ssoProvider, setSsoProvider] = useState('GOOGLE');
  const [showChangePasswordModal, setShowChangePasswordModal] = useState(false);
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotStatus, setForgotStatus] = useState({ type: '', message: '' });
  const [isSendingReset, setIsSendingReset] = useState(false);

  const [resetToken, setResetToken] = useState('');
  const [tokenInfo, setTokenInfo] = useState({ checking: false, valid: false, email: '', name: '', error: '' });
  const [resetNewPass, setResetNewPass] = useState('');
  const [resetConfirmPass, setResetConfirmPass] = useState('');
  const [resetSubmitMsg, setResetSubmitMsg] = useState({ type: '', message: '' });
  const [isCompletingReset, setIsCompletingReset] = useState(false);

  // Single Sign-On (SSO) is disabled for now
  const isSSOEnabled = false;

  // Check for ?resetToken=... from email link & strip stale URL hash
  useEffect(() => {
    try {
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        const tok = params.get('resetToken');
        if (tok) {
          setResetToken(tok);
          setTokenInfo({ checking: true, valid: false, email: '', name: '', error: '' });
          apiVerifyResetToken(tok).then(res => {
            if (res && res.success) {
              setTokenInfo({ checking: false, valid: true, email: res.email, name: res.name, error: '' });
            } else {
              setTokenInfo({ checking: false, valid: false, email: '', name: '', error: res?.error || 'Reset link is invalid or expired.' });
            }
          });
        }
        if (window.location.hash) {
          if (window.history && window.history.replaceState) {
            window.history.replaceState(null, '', window.location.pathname + window.location.search);
          } else {
            window.location.hash = '';
          }
        }
      }
    } catch (e) { }
  }, []);

  const clearResetTokenFromUrl = () => {
    setResetToken('');
    setResetNewPass('');
    setResetConfirmPass('');
    setResetSubmitMsg({ type: '', message: '' });
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('resetToken');
      window.history.replaceState(null, '', url.pathname + url.search);
    } catch (e) { }
  };

  const handleRequestResetLink = async (e) => {
    e.preventDefault();
    if (!forgotIdentifier.trim()) {
      setForgotStatus({ type: 'error', message: 'Please enter your work email or username.' });
      return;
    }
    setIsSendingReset(true);
    setForgotStatus({ type: '', message: '' });
    const res = await apiRequestPasswordReset(forgotIdentifier.trim());
    setIsSendingReset(false);
    if (res && res.success) {
      setForgotStatus({ type: 'success', message: res.message });
    } else {
      setForgotStatus({ type: 'error', message: res?.error || 'Could not send reset link.' });
    }
  };

  const handleCompleteTokenReset = async (e) => {
    e.preventDefault();
    if (!resetNewPass || resetNewPass.trim().length < 6) {
      setResetSubmitMsg({ type: 'error', message: 'Password must be at least 6 characters long.' });
      return;
    }
    if (resetNewPass !== resetConfirmPass) {
      setResetSubmitMsg({ type: 'error', message: 'Passwords do not match.' });
      return;
    }
    setIsCompletingReset(true);
    setResetSubmitMsg({ type: '', message: '' });
    const res = await apiCompletePasswordReset(resetToken, resetNewPass.trim());
    setIsCompletingReset(false);
    if (res && res.success) {
      if (tokenInfo.email) setUsername(tokenInfo.email);
      setResetSubmitMsg({ type: 'success', message: res.message });
    } else {
      setResetSubmitMsg({ type: 'error', message: res?.error || 'Reset link is invalid or expired.' });
    }
  };

  // Corporate Domain Auto-Detection (active only when SSO is enabled)
  const isCorporateDomain = isSSOEnabled && Boolean(
    username && (
      username.toLowerCase().includes('@lloydsprojects.in') ||
      username.toLowerCase().includes('@lloyds.in') ||
      username.toLowerCase().includes('@lloydsmetals.com')
    )
  );
  const detectedDomain = isCorporateDomain ? (username.split('@')[1] || 'lloydsprojects.in') : '';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    if (!username.trim()) {
      setErrorMsg('Please enter your email ID.');
      return;
    }

    if (!password) {
      setErrorMsg('Please enter your password.');
      return;
    }

    setIsLoading(true);

    try {
      const res = await login(username.trim(), password);
      if (res && res.error) {
        setErrorMsg(res.error);
        setIsLoading(false);
      }
    } catch (err) {
      setErrorMsg('An unexpected error occurred during authentication.');
      setIsLoading(false);
    }
  };

  return (
    <div className="login-split-page">
      {/* ==================================================================== */}
      {/* LEFT HERO / BRAND SHOWCASE PANEL (Fills 100vh, Zero Scrolling)      */}
      {/* ==================================================================== */}
      <div className="login-hero-panel">
        {/* Decorative Radial Background Accent */}
        <div style={{
          position: 'absolute',
          top: '-120px',
          right: '-120px',
          width: '500px',
          height: '500px',
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(232, 35, 41, 0.15) 0%, transparent 70%)',
          pointerEvents: 'none'
        }} />

        {/* Top: Dual Brand Logos with Glassmorphic Plate */}
        <div style={{ position: 'relative', zIndex: 2 }}>
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '1rem',
            padding: '0.65rem 1.25rem',
            background: 'rgba(255, 255, 255, 0.08)',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
            borderRadius: '12px',
            border: '1px solid rgba(255, 255, 255, 0.16)',
            boxShadow: '0 4px 20px rgba(0, 0, 0, 0.25)'
          }}>
            <img
              src={logoInfra}
              alt="Lloyds Infra"
              style={{ height: '34px', width: 'auto', objectFit: 'contain' }}
            />
            <div style={{ width: '1px', height: '26px', backgroundColor: 'rgba(255, 255, 255, 0.25)' }} />
            <img
              src={logoMetals}
              alt="Lloyds Metals"
              style={{ height: '28px', width: 'auto', objectFit: 'contain' }}
            />
          </div>
          <div style={{ marginTop: '0.65rem', fontSize: '0.7rem', letterSpacing: '0.05em', color: 'rgba(255, 255, 255, 0.75)', fontWeight: 800, textTransform: 'uppercase', lineHeight: 1.4 }}>
            Lloyds Metals and Energy Limited and Lloyds Infrastructure &amp; Construction Limited
          </div>
        </div>

        {/* Center: System Value Proposition & 5 Pipeline Steps */}
        <div style={{ position: 'relative', zIndex: 2, maxWidth: '560px', margin: 'auto 0' }}>
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.35rem 0.85rem',
            borderRadius: '9999px',
            background: 'rgba(232, 35, 41, 0.18)',
            border: '1px solid rgba(232, 35, 41, 0.45)',
            color: '#FCA5A5',
            fontSize: '0.75rem',
            fontWeight: 800,
            marginBottom: '1rem',
            letterSpacing: '0.04em',
            textTransform: 'uppercase'
          }}>
            <ShieldCheck size={14} color="#EF4444" />
            <span>Enterprise Induction Platform</span>
          </div>

          <h1 style={{
            fontSize: '2.5rem',
            fontWeight: 800,
            lineHeight: 1.15,
            letterSpacing: '-0.02em',
            marginBottom: '0.85rem',
            color: '#FFFFFF'
          }}>
            Worker Onboarding <span style={{ color: '#E82329' }}>Software</span>
          </h1>

          <p style={{
            fontSize: '0.95rem',
            lineHeight: 1.55,
            color: 'rgba(255, 255, 255, 0.75)',
            marginBottom: '1.75rem'
          }}>
            Comprehensive 6-stage workforce induction, clinical health certification, EHS safety compliance, CWMS data mapping, biometric gate pass issuance, and living quarters management.
          </p>

          {/* 5 Pipeline Stages Visual Chips */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, 1fr)',
            gap: '0.75rem'
          }}>
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              padding: '0.65rem 0.85rem',
              background: 'rgba(255, 255, 255, 0.05)',
              borderRadius: '10px',
              border: '1px solid rgba(255, 255, 255, 0.1)'
            }}>
              <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: 'rgba(2, 132, 199, 0.25)', color: '#38BDF8', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Users size={16} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#FFFFFF' }}>Step 1: HR Induction</div>
                <div style={{ fontSize: '0.68rem', color: 'rgba(255, 255, 255, 0.6)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Candidate Dossier &amp; Bio</div>
              </div>
            </div>

            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              padding: '0.65rem 0.85rem',
              background: 'rgba(255, 255, 255, 0.05)',
              borderRadius: '10px',
              border: '1px solid rgba(255, 255, 255, 0.1)'
            }}>
              <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: 'rgba(234, 88, 12, 0.25)', color: '#FB923C', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Stethoscope size={16} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#FFFFFF' }}>Step 2: Medical Health</div>
                <div style={{ fontSize: '0.68rem', color: 'rgba(255, 255, 255, 0.6)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Clinical Screening &amp; Vitals</div>
              </div>
            </div>

            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              padding: '0.65rem 0.85rem',
              background: 'rgba(255, 255, 255, 0.05)',
              borderRadius: '10px',
              border: '1px solid rgba(255, 255, 255, 0.1)'
            }}>
              <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: 'rgba(217, 119, 6, 0.25)', color: '#FCD34D', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <HardHat size={16} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#FFFFFF' }}>Step 3: EHS Safety</div>
                <div style={{ fontSize: '0.68rem', color: 'rgba(255, 255, 255, 0.6)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Hazard Training &amp; PPE</div>
              </div>
            </div>

            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              padding: '0.65rem 0.85rem',
              background: 'rgba(255, 255, 255, 0.05)',
              borderRadius: '10px',
              border: '1px solid rgba(255, 255, 255, 0.1)'
            }}>
              <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: 'rgba(2, 132, 199, 0.25)', color: '#38BDF8', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Building2 size={16} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#FFFFFF' }}>Step 4: CWMS Data</div>
                <div style={{ fontSize: '0.68rem', color: 'rgba(255, 255, 255, 0.6)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Site, Dept &amp; Designation</div>
              </div>
            </div>

            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              padding: '0.65rem 0.85rem',
              background: 'rgba(255, 255, 255, 0.05)',
              borderRadius: '10px',
              border: '1px solid rgba(255, 255, 255, 0.1)'
            }}>
              <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: 'rgba(37, 99, 235, 0.25)', color: '#60A5FA', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Fingerprint size={16} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#FFFFFF' }}>Step 5: IT Biometrics</div>
                <div style={{ fontSize: '0.68rem', color: 'rgba(255, 255, 255, 0.6)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Biometrics &amp; CWMS Push</div>
              </div>
            </div>

            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              padding: '0.65rem 0.85rem',
              background: 'rgba(255, 255, 255, 0.05)',
              borderRadius: '10px',
              border: '1px solid rgba(255, 255, 255, 0.1)'
            }}>
              <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: 'rgba(5, 150, 105, 0.25)', color: '#34D399', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Home size={16} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#FFFFFF' }}>Step 6: Camp Housing</div>
                <div style={{ fontSize: '0.68rem', color: 'rgba(255, 255, 255, 0.6)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Living Quarters &amp; Bed Allocation</div>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom: Security Standards & Compliance */}
        <div style={{
          position: 'relative',
          zIndex: 2,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingTop: '1.25rem',
          borderTop: '1px solid rgba(255, 255, 255, 0.12)',
          fontSize: '0.75rem',
          color: 'rgba(255, 255, 255, 0.7)'
        }}>
          <div style={{ fontWeight: 600 }}>Lloyds Metals and Energy Limited and Lloyds Infrastructure &amp; Construction Limited</div>
          <div style={{ fontWeight: 600 }}>OWASP ASVS 5.0 • JWT &amp; RBAC</div>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* RIGHT AUTHENTICATION TERMINAL (Scroll-Free, Fits 100vh Perfectly)   */}
      {/* ==================================================================== */}
      <div className="login-auth-panel">
        <div style={{ width: '100%', maxWidth: '440px', margin: '0 auto' }}>
          {/* Top Bar: Portal Label + Theme Toggle */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '1.25rem'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <div style={{
                width: '28px',
                height: '28px',
                borderRadius: '8px',
                background: 'linear-gradient(135deg, #DC2626, #991B1B)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#FFFFFF',
                boxShadow: '0 2px 8px rgba(220, 38, 38, 0.35)'
              }}>
                <ShieldCheck size={16} />
              </div>
              <div>
                <span style={{ fontSize: '0.75rem', fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-secondary)' }}>
                  Authentication Terminal
                </span>
              </div>
            </div>

            <button
              id="btn-login-theme-toggle"
              type="button"
              onClick={toggleTheme}
              className="theme-toggle-btn"
              style={{
                backgroundColor: 'var(--bg-surface-subtle)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-medium)',
                padding: '0.3rem 0.65rem',
                fontSize: '0.75rem',
                borderRadius: '6px',
                display: 'flex',
                alignItems: 'center',
                gap: '0.35rem',
                cursor: 'pointer'
              }}
              title={isDark ? "Switch to Day Mode" : "Switch to Night Mode"}
              aria-label="Toggle Theme Mode"
            >
              {isDark ? <Sun size={13} color="#F59E0B" /> : <Moon size={13} color="#64748B" />}
              <span>{isDark ? 'Day' : 'Night'}</span>
            </button>
          </div>

          {/* Heading */}
          <div style={{ marginBottom: '1.25rem' }}>
            <h2 style={{
              fontSize: '1.35rem',
              fontWeight: 800,
              color: 'var(--text-primary)',
              letterSpacing: '-0.01em',
              margin: '0 0 0.25rem 0'
            }}>
              Welcome Back
            </h2>
            <p style={{
              fontSize: '0.825rem',
              color: 'var(--text-secondary)',
              margin: 0
            }}>
              Sign in with your email ID or username &amp; password to open your workspace
            </p>
          </div>

          {/* Error Message Alert */}
          {errorMsg && (
            <div
              role="alert"
              style={{
                backgroundColor: 'rgba(239, 68, 68, 0.1)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                borderRadius: '8px',
                padding: '0.65rem 0.85rem',
                marginBottom: '1rem',
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                color: '#EF4444',
                fontSize: '0.8rem',
                fontWeight: 600
              }}
            >
              <AlertCircle size={16} style={{ flexShrink: 0 }} aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Login Form */}
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            {/* Username / Email Field */}
            <div>
              <label
                htmlFor="login-username"
                style={{
                  display: 'block',
                  fontSize: '0.775rem',
                  fontWeight: 700,
                  color: 'var(--text-primary)',
                  marginBottom: '0.35rem'
                }}
              >
                Email ID or Username
              </label>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <User
                  size={15}
                  color="var(--text-muted)"
                  aria-hidden="true"
                  style={{ position: 'absolute', left: '0.85rem', pointerEvents: 'none' }}
                />
                <input
                  id="login-username"
                  type="text"
                  autoComplete="username"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. hr.officer or user@lloyds.in"
                  className="form-input"
                  style={{
                    paddingLeft: '2.45rem',
                    fontSize: '0.85rem',
                    borderRadius: '8px'
                  }}
                />
              </div>

              {/* Corporate Domain Auto-Detect Prompt (Disabled while SSO is inactive) */}
              {isSSOEnabled && isCorporateDomain && (
                <button
                  type="button"
                  onClick={() => {
                    setSsoProvider('GOOGLE');
                    setShowSSOModal(true);
                  }}
                  style={{
                    width: '100%',
                    marginTop: '0.4rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '0.45rem 0.65rem',
                    borderRadius: '6px',
                    backgroundColor: 'rgba(59, 130, 246, 0.1)',
                    border: '1px solid rgba(59, 130, 246, 0.25)',
                    color: '#2563EB',
                    fontSize: '0.725rem'
                  }}
                  title="Authenticate via Google Workspace Single Sign-On (@lloyds.in)"
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <GoogleLogo size={13} />
                    <span>Company Account (<strong>@{detectedDomain}</strong>)</span>
                  </span>
                  <span style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.2rem' }}>
                    <span>Google SSO</span>
                    <ArrowRight size={11} />
                  </span>
                </button>
              )}
            </div>

            {/* Password Field */}
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem', marginBottom: '0.35rem' }}>
                <label
                  htmlFor="login-password"
                  style={{
                    fontSize: '0.775rem',
                    fontWeight: 700,
                    color: 'var(--text-primary)'
                  }}
                >
                  Password
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setForgotIdentifier(username || '');
                      setForgotStatus({ type: '', message: '' });
                      setShowForgotModal(true);
                    }}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#2563EB',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.25rem',
                      padding: '0.35rem 0.5rem',
                      minHeight: '36px',
                      borderRadius: '6px'
                    }}
                  >
                    <Mail size={12} aria-hidden="true" />
                    <span>Email Reset Link</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowChangePasswordModal(true)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--brand-primary)',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.25rem',
                      padding: '0.35rem 0.5rem',
                      minHeight: '36px',
                      borderRadius: '6px'
                    }}
                  >
                    <Key size={12} aria-hidden="true" />
                    <span>Change Password</span>
                  </button>
                </div>
              </div>

              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <Lock
                  size={15}
                  color="var(--text-muted)"
                  aria-hidden="true"
                  style={{ position: 'absolute', left: '0.85rem', pointerEvents: 'none' }}
                />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter account password"
                  className="form-input"
                  style={{
                    paddingLeft: '2.45rem',
                    paddingRight: '2.75rem',
                    fontSize: '0.85rem',
                    borderRadius: '8px'
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  style={{
                    position: 'absolute',
                    right: '0.25rem',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--text-muted)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    minWidth: '40px',
                    minHeight: '40px',
                    borderRadius: '6px'
                  }}
                  title={showPassword ? "Hide password" : "Show password"}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            {/* Primary Sign In Button */}
            <button
              id="btn-login-submit"
              type="submit"
              disabled={isLoading}
              className="btn btn-primary"
              style={{
                marginTop: '0.25rem',
                padding: '0.7rem 1.25rem',
                fontSize: '0.9rem',
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.5rem',
                width: '100%',
                borderRadius: '8px',
                cursor: isLoading ? 'wait' : 'pointer',
                backgroundColor: 'var(--brand-primary, #E82329)',
                boxShadow: '0 4px 14px rgba(232, 35, 41, 0.35)'
              }}
            >
              <Lock size={15} />
              <span>{isLoading ? 'Authenticating...' : 'Sign In'}</span>
              <ArrowRight size={15} />
            </button>
          </form>

          {/* Single Sign-On Option (Disabled for now) */}
          {isSSOEnabled && (
            <>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                margin: '1.15rem 0 0.75rem 0',
                color: 'var(--text-muted)'
              }}>
                <div style={{ flex: 1, height: '1px', backgroundColor: 'var(--border-light)' }} />
                <span style={{ padding: '0 0.65rem', fontSize: '0.68rem', fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                  Or Continue With
                </span>
                <div style={{ flex: 1, height: '1px', backgroundColor: 'var(--border-light)' }} />
              </div>

              <button
                id="btn-sso-google"
                type="button"
                onClick={() => {
                  setSsoProvider('GOOGLE');
                  setShowSSOModal(true);
                }}
                className="btn btn-secondary"
                style={{
                  width: '100%',
                  padding: '0.65rem 1rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.65rem',
                  fontSize: '0.825rem',
                  fontWeight: 700,
                  backgroundColor: 'var(--bg-surface-subtle)',
                  borderColor: 'var(--border-medium)',
                  color: 'var(--text-primary)',
                  borderRadius: '8px'
                }}
              >
                <GoogleLogo size={18} />
                <span>Sign in with Google Workspace (@lloyds.in)</span>
              </button>
            </>
          )}

          {/* Footer Security Badges */}
          <div style={{
            marginTop: '1.25rem',
            paddingTop: '0.85rem',
            borderTop: '1px solid var(--border-light)',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.5rem',
            fontSize: '0.725rem',
            color: 'var(--text-muted)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <Shield size={13} color="#10B981" />
              <span>TLS 1.3 &amp; 256-Bit Encrypted</span>
            </div>
            <span>Lloyds Metals &amp; Energy • Lloyds Infra &amp; Construction</span>
          </div>
        </div>
      </div>

      {/* SSO Authentication Modal (Rendered only when SSO is enabled) */}
      {isSSOEnabled && (
        <SSOModal
          isOpen={showSSOModal}
          onClose={() => setShowSSOModal(false)}
          initialProvider={ssoProvider}
          autoFillEmail={username}
        />
      )}

      {/* Change Password Modal */}
      {showChangePasswordModal && (() => {
        const cleanUser = username.trim().toLowerCase();
        const matchedPreset = DEPARTMENT_PRESETS.find(
          p =>
            p.alias.toLowerCase() === cleanUser ||
            p.email.toLowerCase() === cleanUser ||
            p.role.toLowerCase() === cleanUser
        );
        const fallbackTarget = matchedPreset
          ? { id: matchedPreset.email, name: matchedPreset.name, email: matchedPreset.email, role: matchedPreset.role }
          : { id: username.trim() || 'user', name: username.trim() || 'Portal User', email: username.trim(), role: '' };
        return (
          <ChangePasswordModal
            isOpen={true}
            onClose={() => setShowChangePasswordModal(false)}
            targetUser={fallbackTarget}
            isAdminReset={false}
          />
        );
      })()}

      {/* Request Password Reset Link Modal */}
      {showForgotModal && (
        <ModalDialog
          onClose={() => setShowForgotModal(false)}
          ariaLabelledBy="forgot-modal-title"
          contentStyle={{ maxWidth: '440px' }}
        >
          <div className="modal-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Mail size={18} color="#2563EB" aria-hidden="true" />
              <h3 id="forgot-modal-title" style={{ margin: 0, fontSize: '1rem', fontWeight: 800 }}>Send Password Reset Link</h3>
            </div>
            <button
              type="button"
              className="modal-close-btn"
              aria-label="Close password reset modal"
              onClick={() => setShowForgotModal(false)}
            >
              <X size={18} />
            </button>
          </div>
          <form onSubmit={handleRequestResetLink}>
            <div className="modal-body">
              <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
                Enter your work email or username. We will email you a secure password reset link valid for 1 hour.
              </p>
              {forgotStatus.message && (
                <div
                  role={forgotStatus.type === 'success' ? 'status' : 'alert'}
                  style={{
                    padding: '0.65rem 0.85rem',
                    borderRadius: '8px',
                    marginBottom: '1rem',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    backgroundColor: forgotStatus.type === 'success' ? 'var(--success-bg)' : 'var(--danger-bg)',
                    color: forgotStatus.type === 'success' ? 'var(--success-text)' : 'var(--danger-text)',
                    border: `1px solid ${forgotStatus.type === 'success' ? 'var(--success-border)' : 'var(--danger-border)'}`
                  }}
                >
                  {forgotStatus.message}
                </div>
              )}
              <div className="form-group">
                <label htmlFor="forgot-identifier">Work Email / Username <span className="required">*</span></label>
                <input
                  id="forgot-identifier"
                  type="text"
                  className="form-input"
                  placeholder="e.g. name@lloyds.in"
                  value={forgotIdentifier}
                  onChange={(e) => setForgotIdentifier(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setShowForgotModal(false)}>
                Close
              </button>
              <button type="submit" className="btn btn-primary" disabled={isSendingReset}>
                <Mail size={15} />
                <span>{isSendingReset ? 'Sending...' : 'Send Reset Link'}</span>
              </button>
            </div>
          </form>
        </ModalDialog>
      )}

      {/* Email Link Token Password Reset Modal */}
      {resetToken && (
        <ModalDialog
          onClose={clearResetTokenFromUrl}
          ariaLabelledBy="token-reset-modal-title"
          contentStyle={{ maxWidth: '460px' }}
        >
          <div className="modal-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Key size={18} color="var(--brand-primary)" aria-hidden="true" />
              <h3 id="token-reset-modal-title" style={{ margin: 0, fontSize: '1rem', fontWeight: 800 }}>Set New Portal Password</h3>
            </div>
            <button
              type="button"
              className="modal-close-btn"
              aria-label="Close set password modal"
              onClick={clearResetTokenFromUrl}
            >
              <X size={18} />
            </button>
          </div>
          <form onSubmit={handleCompleteTokenReset}>
            <div className="modal-body">
              {tokenInfo.checking ? (
                <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>Verifying password reset link...</p>
              ) : !tokenInfo.valid ? (
                <div
                  role="alert"
                  style={{
                    padding: '0.75rem 0.9rem',
                    borderRadius: '8px',
                    backgroundColor: 'var(--danger-bg)',
                    color: 'var(--danger-text)',
                    border: '1px solid var(--danger-border)',
                    fontSize: '0.82rem',
                    fontWeight: 600
                  }}
                >
                  {tokenInfo.error}
                </div>
              ) : (
                <>
                  <div style={{
                    padding: '0.65rem 0.85rem',
                    borderRadius: '8px',
                    backgroundColor: 'var(--info-bg)',
                    color: 'var(--info-text)',
                    border: '1px solid var(--info-border)',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    marginBottom: '1rem'
                  }}>
                    Account: <strong>{tokenInfo.name}</strong> ({tokenInfo.email})
                  </div>
                  {resetSubmitMsg.message && (
                    <div
                      role={resetSubmitMsg.type === 'success' ? 'status' : 'alert'}
                      style={{
                        padding: '0.65rem 0.85rem',
                        borderRadius: '8px',
                        marginBottom: '1rem',
                        fontSize: '0.8rem',
                        fontWeight: 600,
                        backgroundColor: resetSubmitMsg.type === 'success' ? 'var(--success-bg)' : 'var(--danger-bg)',
                        color: resetSubmitMsg.type === 'success' ? 'var(--success-text)' : 'var(--danger-text)',
                        border: `1px solid ${resetSubmitMsg.type === 'success' ? 'var(--success-border)' : 'var(--danger-border)'}`
                      }}
                    >
                      {resetSubmitMsg.message}
                    </div>
                  )}
                  {resetSubmitMsg.type !== 'success' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                      <div className="form-group">
                        <label htmlFor="token-new-pass">New Password (min 6 chars) <span className="required">*</span></label>
                        <input
                          id="token-new-pass"
                          type="password"
                          className="form-input"
                          value={resetNewPass}
                          onChange={(e) => setResetNewPass(e.target.value)}
                          placeholder="Enter new password"
                          required
                        />
                      </div>
                      <div className="form-group">
                        <label htmlFor="token-confirm-pass">Confirm New Password <span className="required">*</span></label>
                        <input
                          id="token-confirm-pass"
                          type="password"
                          className="form-input"
                          value={resetConfirmPass}
                          onChange={(e) => setResetConfirmPass(e.target.value)}
                          placeholder="Re-enter new password"
                          required
                        />
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
            <div className="modal-footer">
              {resetSubmitMsg.type === 'success' || !tokenInfo.valid ? (
                <button type="button" className="btn btn-primary" onClick={clearResetTokenFromUrl}>
                  <CheckCircle2 size={15} />
                  <span>Proceed to Sign In</span>
                </button>
              ) : (
                <>
                  <button type="button" className="btn btn-secondary" onClick={clearResetTokenFromUrl}>Cancel</button>
                  <button type="submit" className="btn btn-primary" disabled={isCompletingReset || tokenInfo.checking}>
                    <Key size={15} />
                    <span>{isCompletingReset ? 'Saving...' : 'Update Password'}</span>
                  </button>
                </>
              )}
            </div>
          </form>
        </ModalDialog>
      )}
    </div>
  );
};
