import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Search,
  LogOut,
  ShieldCheck,
  User,
  Sun,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Key,
  FileSignature,
  ChevronDown,
  Users,
  Stethoscope,
  HardHat,
  Fingerprint,
  Home,
  RefreshCw,
  Trash2,
  Briefcase,
  Menu,
  Clock,
  X,
  CreditCard,
  ArrowRight
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useWorkers } from '../../context/WorkerContext';
import { ROLE_LABELS, ROLES, STAGE_META } from '../../types/constants';
import {
  searchAndRankWorkers,
  scoreWorkerSearchMatch,
  getMatchedPreviousEmployeeId
} from '../../services/workerSearchUtils';
import { ChangePasswordModal } from '../common/ChangePasswordModal';
import { DigitalSignatureModal } from '../common/DigitalSignatureModal';
import logoMetals from '../../assets/logo_metals.png';
import logoInfra from '../../assets/logo_infra.png';

export const Header = ({
  isSidebarCollapsed = false,
  onToggleSidebarCollapse,
  onToggleMobileSidebar,
  activeView = '',
  onNavigateToPipeline,
  onOpenProcessWorker,
  onOpenIdCard
}) => {
  const { currentRole, currentUser, logout } = useAuth();
  const { toggleTheme, isDark } = useTheme();
  const {
    workers = [],
    searchQuery,
    setSearchQuery,
    refreshWorkers,
    clearLocalCache,
    isSyncing,
    fabricStatus,
    pendingOutboxCount = 0,
    isFlushingOutbox = false,
    retryPendingOutbox
  } = useWorkers();

  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [showDbPopover, setShowDbPopover] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [showSignatureModal, setShowSignatureModal] = useState(false);
  const [isQuickSearchOpen, setIsQuickSearchOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const dropdownRef = useRef(null);
  const dbStatusRef = useRef(null);
  const quickSearchRef = useRef(null);

  const quickSearchMatches = useMemo(() => {
    if (!String(searchQuery || '').trim()) return [];
    return searchAndRankWorkers(workers, searchQuery);
  }, [workers, searchQuery]);

  const topQuickMatches = useMemo(() => quickSearchMatches.slice(0, 10), [quickSearchMatches]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [searchQuery]);

  // Close dropdown, quick search, and status popover on outside click or Escape key
  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setIsDropdownOpen(false);
      }
      if (dbStatusRef.current && !dbStatusRef.current.contains(e.target)) {
        setShowDbPopover(false);
      }
      if (quickSearchRef.current && !quickSearchRef.current.contains(e.target)) {
        setIsQuickSearchOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsDropdownOpen(false);
        setShowDbPopover(false);
        setIsQuickSearchOpen(false);
      }
    };
    if (isDropdownOpen || showDbPopover || isQuickSearchOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isDropdownOpen, showDbPopover, isQuickSearchOpen]);

  const handleSelectQuickWorker = (worker) => {
    if (!worker) return;
    setIsQuickSearchOpen(false);
    if (onOpenProcessWorker) {
      onOpenProcessWorker(worker);
    } else if (onNavigateToPipeline) {
      onNavigateToPipeline();
    }
  };

  const handleQuickSearchKeyDown = (e) => {
    const hasQuery = Boolean(String(searchQuery || '').trim());
    if (!hasQuery) return;

    if (e.key === 'ArrowDown' && topQuickMatches.length > 0) {
      e.preventDefault();
      setIsQuickSearchOpen(true);
      setHighlightIdx(prev => (prev + 1) % topQuickMatches.length);
      return;
    }
    if (e.key === 'ArrowUp' && topQuickMatches.length > 0) {
      e.preventDefault();
      setIsQuickSearchOpen(true);
      setHighlightIdx(prev => (prev - 1 + topQuickMatches.length) % topQuickMatches.length);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const target = topQuickMatches[highlightIdx] || topQuickMatches[0];
      const topScore = target ? scoreWorkerSearchMatch(target, searchQuery) : 0;
      if (target && (quickSearchMatches.length === 1 || topScore >= 850 || highlightIdx > 0)) {
        handleSelectQuickWorker(target);
      } else if (onNavigateToPipeline && activeView !== 'pipeline') {
        setIsQuickSearchOpen(false);
        onNavigateToPipeline();
      }
    }
  };

  const getRoleBadgeStyle = (role) => {
    switch (role) {
      case ROLES.ADMIN:
        return { bg: 'var(--danger-bg)', text: 'var(--danger-text)', border: 'var(--danger-border)', icon: ShieldCheck };
      case ROLES.LEADERSHIP:
        return { bg: 'var(--warning-bg)', text: 'var(--warning-text)', border: 'var(--warning-border)', icon: ShieldCheck };
      case ROLES.CONTRACTOR:
        return { bg: 'var(--info-bg)', text: 'var(--info-text)', border: 'var(--info-border)', icon: Briefcase };
      case ROLES.HR:
        return { bg: 'var(--info-bg)', text: 'var(--info-text)', border: 'var(--info-border)', icon: Users };
      case ROLES.MEDICAL:
        return { bg: 'var(--warning-bg)', text: 'var(--warning-text)', border: 'var(--warning-border)', icon: Stethoscope };
      case ROLES.SAFETY:
        return { bg: 'var(--purple-bg)', text: 'var(--purple-text)', border: 'var(--purple-border)', icon: HardHat };
      case ROLES.CWMS:
        return { bg: 'var(--info-bg)', text: 'var(--info-text)', border: 'var(--info-border)', icon: Briefcase };
      case ROLES.IT:
        return { bg: 'var(--info-bg)', text: 'var(--info-text)', border: 'var(--info-border)', icon: Fingerprint };
      case ROLES.CAMP:
        return { bg: 'var(--success-bg)', text: 'var(--success-text)', border: 'var(--success-border)', icon: Home };
      default:
        return { bg: 'var(--bg-surface-subtle)', text: 'var(--text-secondary)', border: 'var(--border-medium)', icon: User };
    }
  };

  const isFabricOnline = Boolean(fabricStatus?.isConnected || fabricStatus?.fabric?.isConnected);
  const fabricModeLabel = isFabricOnline ? 'Fabric SQL Live' : 'Local Fallback';

  const badgeStyle = getRoleBadgeStyle(currentRole);

  return (
    <>
      <header className="top-header">
        <div className="header-left">
          {/* Mobile Drawer Menu Button (<= 1024px) */}
          {onToggleMobileSidebar && (
            <button
              id="btn-header-mobile-menu"
              type="button"
              className="header-collapse-btn header-mobile-menu-btn"
              onClick={onToggleMobileSidebar}
              title="Open Navigation Menu"
              aria-label="Open Navigation Menu"
            >
              <Menu size={18} />
            </button>
          )}

          {/* Desktop Sidebar Collapse / Expand Toggle Button (> 1024px) */}
          {onToggleSidebarCollapse && (
            <button
              id="btn-header-collapse"
              type="button"
              className="header-collapse-btn header-desktop-collapse-btn"
              onClick={onToggleSidebarCollapse}
              title={isSidebarCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
              aria-label={isSidebarCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
            >
              {isSidebarCollapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
            </button>
          )}

          {/* Official Dual Partner Logos (Kept exclusively on page header) */}
          <div className="header-brand-container">
            <img
              src={logoInfra}
              alt="Lloyds Infra"
              className="header-brand-logo-infra"
              onError={(e) => { e.target.style.display = 'none'; }}
            />
            <div className="header-brand-divider" />
            <img
              src={logoMetals}
              alt="Lloyds Metals & Energy"
              className="header-brand-logo-metals"
              onError={(e) => { e.target.style.display = 'none'; }}
            />
          </div>

          {/* Global Quick Search (hidden on KPI-only Leadership login) */}
          {currentRole !== ROLES.LEADERSHIP && (
            <div ref={quickSearchRef} className="header-search-box" style={{ position: 'relative' }}>
              <Search size={16} className="search-icon" aria-hidden="true" />
              <input
                id="worker-quick-search"
                type="text"
                aria-label="Quick search workers by employee ID, name, Aadhaar, or contractor"
                aria-expanded={isQuickSearchOpen && Boolean(String(searchQuery || '').trim())}
                aria-controls="worker-quick-search-results"
                placeholder="Search by Emp ID, name, Aadhaar, contractor..."
                value={searchQuery}
                onFocus={() => {
                  if (String(searchQuery || '').trim()) setIsQuickSearchOpen(true);
                }}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearchQuery(val);
                  setIsQuickSearchOpen(Boolean(val.trim()));
                }}
                onKeyDown={handleQuickSearchKeyDown}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="search-clear-btn"
                  onClick={() => {
                    setSearchQuery('');
                    setIsQuickSearchOpen(false);
                  }}
                  title="Clear search"
                  aria-label="Clear search"
                >
                  <X size={14} />
                </button>
              )}

              {isQuickSearchOpen && Boolean(String(searchQuery || '').trim()) && (
                <div
                  id="worker-quick-search-results"
                  role="region"
                  aria-label="Employee ID Quick Search Results"
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 6px)',
                    left: 0,
                    width: 'min(92vw, 480px)',
                    maxHeight: 'min(70vh, 420px)',
                    display: 'flex',
                    flexDirection: 'column',
                    backgroundColor: 'var(--bg-surface)',
                    border: '1px solid var(--border-medium)',
                    borderRadius: 'var(--radius-md)',
                    boxShadow: 'var(--shadow-lg)',
                    zIndex: 'var(--z-dropdown, 400)',
                    overflow: 'hidden'
                  }}
                >
                  <div style={{
                    padding: '0.55rem 0.85rem',
                    borderBottom: '1px solid var(--border-light)',
                    backgroundColor: 'var(--bg-surface-subtle)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.5rem',
                    fontSize: '0.75rem',
                    color: 'var(--text-secondary)',
                    fontWeight: 700
                  }}>
                    <span>
                      {quickSearchMatches.length} matching employee{quickSearchMatches.length === 1 ? '' : 's'}
                    </span>
                    {onNavigateToPipeline && quickSearchMatches.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsQuickSearchOpen(false);
                          onNavigateToPipeline();
                        }}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.25rem',
                          border: 'none',
                          background: 'transparent',
                          color: 'var(--brand-primary)',
                          fontWeight: 700,
                          fontSize: '0.74rem',
                          cursor: 'pointer',
                          minHeight: '32px',
                          padding: '0 0.25rem'
                        }}
                      >
                        <span>View all in Pipeline</span>
                        <ArrowRight size={13} />
                      </button>
                    )}
                  </div>

                  <div style={{ overflowY: 'auto', maxHeight: '340px' }}>
                    {topQuickMatches.length === 0 ? (
                      <div style={{ padding: '1.25rem', textAlign: 'center', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                        No employee matches &ldquo;{searchQuery}&rdquo;. Try Employee ID, previous ID, name, token, Aadhaar, or mobile.
                      </div>
                    ) : (
                      topQuickMatches.map((w, idx) => {
                        const matchedPrevId = getMatchedPreviousEmployeeId(w, searchQuery);
                        const stageMeta = STAGE_META[w.stage] || {};
                        const isHighlighted = idx === highlightIdx;
                        return (
                          <div
                            key={w.id}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.5rem',
                              padding: '0.35rem 0.55rem',
                              borderBottom: '1px solid var(--border-light)',
                              backgroundColor: isHighlighted ? 'var(--bg-surface-subtle)' : 'transparent'
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => handleSelectQuickWorker(w)}
                              onMouseEnter={() => setHighlightIdx(idx)}
                              style={{
                                flex: 1,
                                minWidth: 0,
                                textAlign: 'left',
                                border: 'none',
                                background: 'transparent',
                                cursor: 'pointer',
                                padding: '0.4rem 0.35rem',
                                minHeight: '44px',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '0.2rem'
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                                <span style={{
                                  fontFamily: 'var(--font-family-mono)',
                                  fontWeight: 800,
                                  fontSize: '0.76rem',
                                  color: 'var(--brand-primary)',
                                  backgroundColor: 'rgba(232, 35, 41, 0.08)',
                                  padding: '0.12rem 0.45rem',
                                  borderRadius: '4px'
                                }}>
                                  {w.assignedWorkerId || w.id}
                                </span>
                                {matchedPrevId && (
                                  <span style={{
                                    fontFamily: 'var(--font-family-mono)',
                                    fontSize: '0.68rem',
                                    color: 'var(--warning-text)',
                                    backgroundColor: 'var(--warning-bg)',
                                    padding: '0.1rem 0.4rem',
                                    borderRadius: '4px',
                                    fontWeight: 700
                                  }}>
                                    Prev ID: {matchedPrevId}
                                  </span>
                                )}
                                <span style={{ fontWeight: 700, fontSize: '0.84rem', color: 'var(--text-primary)' }}>
                                  {w.hr?.fullName || 'Unnamed Worker'}
                                </span>
                                <span className={`badge badge-${stageMeta.badge || 'neutral'}`} style={{ fontSize: '0.65rem', marginLeft: 'auto' }}>
                                  {stageMeta.label || `Stage ${w.stage}`}
                                </span>
                              </div>
                              <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                                <span>{w.hr?.contractorName || 'No Contractor'}</span>
                                {w.hr?.trade && <span>• {w.hr.trade}</span>}
                                {w.hr?.mobileNumber && <span>• {w.hr.mobileNumber}</span>}
                              </div>
                            </button>

                            {onOpenIdCard && (
                              <button
                                type="button"
                                className="btn btn-secondary"
                                title="Open Temporary Gate Pass ID Card"
                                aria-label={`Open ID card for ${w.assignedWorkerId || w.hr?.fullName || w.id}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setIsQuickSearchOpen(false);
                                  onOpenIdCard(w);
                                }}
                                style={{ minHeight: '44px', padding: '0.35rem 0.55rem', fontSize: '0.72rem', flexShrink: 0 }}
                              >
                                <CreditCard size={14} />
                              </button>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="header-right">
          {pendingOutboxCount > 0 && (
            <button
              type="button"
              onClick={() => retryPendingOutbox && retryPendingOutbox()}
              disabled={isFlushingOutbox}
              title="Some submissions timed out and are queued safely in your browser. Click to retry syncing to server."
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.3rem 0.65rem',
                borderRadius: '999px',
                border: '1px solid #F59E0B',
                backgroundColor: '#FEF3C7',
                color: '#92400E',
                fontSize: '0.75rem',
                fontWeight: 700,
                cursor: isFlushingOutbox ? 'wait' : 'pointer',
                whiteSpace: 'nowrap'
              }}
            >
              <Clock size={13} />
              <span>{isFlushingOutbox ? 'Syncing Queue...' : `Pending Sync (${pendingOutboxCount})`}</span>
            </button>
          )}
          {/* Database Connection Health Pill (tap/keyboard accessible popover) */}
          <div ref={dbStatusRef} style={{ position: 'relative' }}>
            <button
              type="button"
              className={`db-status-pill ${isFabricOnline ? 'online' : 'fallback'}`}
              onClick={() => setShowDbPopover(prev => !prev)}
              aria-expanded={showDbPopover}
              aria-label={`Database connection status: ${fabricModeLabel}`}
              title={
                isFabricOnline
                  ? `Connected to Microsoft Fabric SQL (${fabricStatus?.fabric?.database || 'Live'})`
                  : `Running in Hybrid Local Fallback Mode${fabricStatus?.fabric?.error ? `: ${fabricStatus.fabric.error}` : ''}`
              }
            >
              <span className="db-status-dot" />
              <span className="db-status-pill-text">{fabricModeLabel}</span>
            </button>
            {showDbPopover && (
              <div
                role="status"
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 8px)',
                  right: 0,
                  width: 'min(260px, calc(100vw - 2rem))',
                  padding: '0.65rem 0.8rem',
                  borderRadius: '10px',
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border-medium)',
                  boxShadow: 'var(--shadow-lg)',
                  zIndex: 'var(--z-dropdown)',
                  fontSize: '0.76rem',
                  color: 'var(--text-secondary)',
                  lineHeight: 1.4
                }}
              >
                <div style={{ fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.2rem' }}>
                  {fabricModeLabel}
                </div>
                {isFabricOnline
                  ? `Connected to Microsoft Fabric SQL (${fabricStatus?.fabric?.database || 'Live'}).`
                  : `Operating in local fallback mode.${fabricStatus?.fabric?.error ? ` ${fabricStatus.fabric.error}` : ''}`}
              </div>
            )}
          </div>

          {/* Live Database Sync Button */}
          <button
            id="btn-header-sync"
            type="button"
            className="header-icon-btn"
            onClick={() => refreshWorkers && refreshWorkers(false, true)}
            title={isSyncing ? "Synchronizing with Database..." : "Sync live data from database"}
            aria-label="Sync with database"
            disabled={isSyncing}
            style={{ position: 'relative' }}
          >
            <RefreshCw
              size={16}
              style={{
                color: isSyncing ? 'var(--brand-primary)' : 'var(--text-muted)',
                animation: isSyncing ? 'spin 1s linear infinite' : 'none'
              }}
            />
          </button>

          {/* Compact Theme Toggle */}
          <button
            id="btn-header-theme-toggle"
            type="button"
            className="header-icon-btn"
            onClick={toggleTheme}
            title={isDark ? "Switch to Day Mode" : "Switch to Night Mode"}
            aria-label="Toggle Theme Mode"
          >
            {isDark ? <Sun size={17} style={{ color: '#F59E0B' }} /> : <Moon size={17} style={{ color: '#6366F1' }} />}
          </button>

          {/* Active Department Role Badge */}
          {(() => {
            const RoleIcon = badgeStyle.icon;
            return (
              <div
                className="header-role-pill"
                style={{
                  backgroundColor: badgeStyle.bg,
                  color: badgeStyle.text,
                  border: `1px solid ${badgeStyle.border}`,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem'
                }}
              >
                <RoleIcon size={13} style={{ flexShrink: 0 }} />
                <span>{ROLE_LABELS[currentRole] || currentRole}</span>
              </div>
            );
          })()}

          {/* User Identity Profile with Dropdown */}
          <div className="header-user-wrapper" ref={dropdownRef} style={{ position: 'relative' }}>
            <button
              type="button"
              className="header-user-profile"
              onClick={() => setIsDropdownOpen(!isDropdownOpen)}
              style={{ cursor: 'pointer', userSelect: 'none', textAlign: 'left', background: 'transparent', border: 'none' }}
              title="Account Options (Change Password, Digital Signature, Sign Out)"
              aria-haspopup="menu"
              aria-expanded={isDropdownOpen}
            >
              <div className="header-user-avatar">
                {currentUser?.name?.charAt(0) || 'U'}
              </div>
              <div className="header-user-meta">
                <div className="header-user-top">
                  <span className="header-user-name">
                    {currentUser?.name || 'Administrator'}
                  </span>
                  {currentUser?.authMethod === 'SSO' && (
                    <span className="header-sso-badge" title="Authenticated via Google Workspace SSO (@lloyds.in)">
                      Google SSO
                    </span>
                  )}
                  <ChevronDown size={12} style={{ color: 'var(--text-muted)', transition: 'transform 0.2s', transform: isDropdownOpen ? 'rotate(180deg)' : 'none' }} />
                </div>
                <span className="header-user-sub">
                  {currentUser?.department || currentUser?.email || 'Executive Administration'}
                </span>
              </div>
            </button>

            {/* Profile Dropdown Menu */}
            {isDropdownOpen && (
              <div
                role="menu"
                aria-label="Account options"
                className="header-profile-dropdown"
                onKeyDown={(e) => {
                  const items = Array.from(e.currentTarget.querySelectorAll('[role="menuitem"]'));
                  const idx = items.indexOf(document.activeElement);
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    items[(idx + 1) % items.length]?.focus();
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    items[(idx - 1 + items.length) % items.length]?.focus();
                  }
                }}
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 8px)',
                  right: 0,
                  width: 'min(260px, calc(100vw - 1.5rem))',
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border-medium)',
                  borderRadius: '12px',
                  boxShadow: 'var(--shadow-lg, 0 10px 25px -5px rgba(0,0,0,0.2))',
                  zIndex: 'var(--z-dropdown)',
                  padding: '0.65rem'
                }}
              >
                <div style={{
                  padding: '0.5rem 0.65rem 0.75rem 0.65rem',
                  borderBottom: '1px solid var(--border-light)',
                  marginBottom: '0.5rem'
                }}>
                  <div style={{ fontSize: '0.85rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                    {currentUser?.name}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                    {currentUser?.email}
                  </div>
                  {/* Digital Signature Status */}
                  <div style={{ marginTop: '0.45rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    {currentUser?.signature ? (
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.35rem',
                        fontSize: '0.7rem',
                        color: 'var(--success-solid, #059669)',
                        backgroundColor: 'rgba(16, 185, 129, 0.1)',
                        padding: '0.2rem 0.5rem',
                        borderRadius: '6px',
                        fontWeight: 700
                      }}>
                        <FileSignature size={12} />
                        <span>Signature Active</span>
                      </div>
                    ) : (
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.35rem',
                        fontSize: '0.7rem',
                        color: '#D97706',
                        backgroundColor: 'rgba(245, 158, 11, 0.1)',
                        padding: '0.2rem 0.5rem',
                        borderRadius: '6px',
                        fontWeight: 700
                      }}>
                        <FileSignature size={12} />
                        <span>No Signature Uploaded</span>
                      </div>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsDropdownOpen(false);
                    setShowPasswordModal(true);
                  }}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.65rem',
                    padding: '0.55rem 0.65rem',
                    borderRadius: '8px',
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--text-primary)',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    textAlign: 'left'
                  }}
                  className="dropdown-hover-item"
                >
                  <Key size={15} style={{ color: 'var(--brand-primary)' }} />
                  <span>Change Password</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsDropdownOpen(false);
                    setShowSignatureModal(true);
                  }}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.65rem',
                    padding: '0.55rem 0.65rem',
                    borderRadius: '8px',
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--text-primary)',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    textAlign: 'left'
                  }}
                  className="dropdown-hover-item"
                >
                  <FileSignature size={15} style={{ color: '#2563EB' }} />
                  <span>Digital Signature</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsDropdownOpen(false);
                    if (clearLocalCache) clearLocalCache();
                  }}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.65rem',
                    padding: '0.55rem 0.65rem',
                    borderRadius: '8px',
                    border: 'none',
                    background: 'transparent',
                    color: '#D97706',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    textAlign: 'left'
                  }}
                  className="dropdown-hover-item"
                  title="Purge cached browser data and resynchronize directly from backend database"
                >
                  <Trash2 size={15} style={{ color: '#D97706' }} />
                  <span>Clear Cache & Resync</span>
                </button>

                <div style={{ height: '1px', backgroundColor: 'var(--border-light)', margin: '0.4rem 0' }} />

                <button
                  id="btn-logout"
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsDropdownOpen(false);
                    logout();
                  }}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.65rem',
                    padding: '0.55rem 0.65rem',
                    borderRadius: '8px',
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--danger-solid, #DC2626)',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    textAlign: 'left'
                  }}
                  className="dropdown-hover-item"
                >
                  <LogOut size={15} />
                  <span>Sign Out</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Change Password Modal */}
      {showPasswordModal && (
        <ChangePasswordModal
          isOpen={true}
          onClose={() => setShowPasswordModal(false)}
          targetUser={currentUser}
          isAdminReset={false}
        />
      )}

      {/* Digital Signature Modal */}
      {showSignatureModal && (
        <DigitalSignatureModal
          isOpen={true}
          onClose={() => setShowSignatureModal(false)}
          targetUser={currentUser}
        />
      )}
    </>
  );
};

