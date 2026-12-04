import React, { useMemo } from 'react';
import {
  Users,
  Clock,
  Camera,
  Briefcase,
  Stethoscope,
  Activity,
  CalendarClock,
  AlertTriangle,
  HardHat,
  CheckCircle2,
  ShieldCheck,
  Fingerprint,
  Home,
  KeyRound,
  Building2
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useWorkers } from '../../context/WorkerContext';
import { getDepartmentStats } from '../../services/reportService';
import { ROLES } from '../../types/constants';

export const StageKPICards = () => {
  const { currentRole } = useAuth();
  const { workers = [], isSyncing } = useWorkers();

  const stats = useMemo(() => getDepartmentStats(workers), [workers]);

  const cards = useMemo(() => {
    if (currentRole === ROLES.HR) {
      const routedCount = Math.max(0, stats.total - stats.pipeline.hrCount);
      return [
        {
          title: 'Total Registered',
          value: stats.total,
          subPrimary: `+${stats.todayRegistrations} today`,
          subSecondary: `• ${routedCount} routed ahead`,
          primaryColor: 'var(--info-solid)',
          icon: <Users size={22} />,
          iconBg: 'var(--info-bg)',
          iconColor: 'var(--info-solid)'
        },
        {
          title: 'Pending In HR Queue',
          value: stats.pipeline.hrCount,
          subPrimary: stats.pipeline.hrCount === 0 ? 'All Routed' : `${stats.pipeline.hrCount} waiting`,
          subSecondary: `• Avg full ${stats.timing.full.label}`,
          primaryColor: 'var(--warning-solid)',
          icon: <Clock size={22} />,
          iconBg: 'var(--warning-bg)',
          iconColor: 'var(--warning-solid)'
        },
        {
          title: 'Photo & ID Readiness',
          value: `${stats.hr.photoCompliancePct}%`,
          subPrimary: `${stats.hr.photoComplianceCount} with photo`,
          subSecondary: `• ${stats.hr.idCompliancePct}% IDs issued`,
          primaryColor: 'var(--success-solid)',
          icon: <Camera size={22} />,
          iconBg: 'var(--success-bg)',
          iconColor: 'var(--success-solid)'
        },
        {
          title: 'Active Agencies & Trades',
          value: stats.hr.topContractors.length,
          subPrimary: `${stats.hr.topContractors.length} contractors`,
          subSecondary: `• ${stats.hr.topTrades.length} skill trades`,
          primaryColor: 'var(--purple-solid)',
          icon: <Briefcase size={22} />,
          iconBg: 'var(--purple-bg)',
          iconColor: 'var(--purple-solid)'
        }
      ];
    }

    if (currentRole === ROLES.MEDICAL) {
      return [
        {
          title: 'Pending Medical Screening',
          value: stats.pipeline.medicalCount,
          subPrimary: `${stats.medical.medicalHold} on HOLD`,
          subSecondary: `• ${stats.medical.totalExamined} examined total`,
          primaryColor: 'var(--warning-solid)',
          icon: <Stethoscope size={22} />,
          iconBg: 'var(--warning-bg)',
          iconColor: 'var(--warning-solid)'
        },
        {
          title: 'Medical Fitness Rate',
          value: `${stats.medical.fitRate}%`,
          subPrimary: `${stats.medical.medicalFit} Certified FIT`,
          subSecondary: `• ${stats.medical.medicalFitPrecautions} w/ precautions`,
          primaryColor: 'var(--success-solid)',
          icon: <Activity size={22} />,
          iconBg: 'var(--success-bg)',
          iconColor: 'var(--success-solid)'
        },
        {
          title: 'Follow-Up Tracker',
          value: stats.medical.followUpsScheduled,
          subPrimary: stats.medical.followUpsDue > 0 ? `${stats.medical.followUpsDue} due / overdue` : '0 overdue today',
          subSecondary: '• 1–30d follow-up plan',
          primaryColor: stats.medical.followUpsDue > 0 ? 'var(--danger-solid)' : 'var(--info-solid)',
          icon: <CalendarClock size={22} />,
          iconBg: 'var(--info-bg)',
          iconColor: 'var(--info-solid)'
        },
        {
          title: 'Unfit & Turnaround',
          value: stats.medical.medicalUnfit,
          subPrimary: `${stats.medical.alcoholFails} alcohol fails`,
          subSecondary: `• Avg ${stats.timing.stages.medical.label}`,
          primaryColor: 'var(--danger-solid)',
          icon: <AlertTriangle size={22} />,
          iconBg: 'var(--danger-bg)',
          iconColor: 'var(--danger-solid)'
        }
      ];
    }

    if (currentRole === ROLES.SAFETY) {
      return [
        {
          title: 'Pending EHS Induction',
          value: stats.pipeline.safetyCount,
          subPrimary: `${stats.pipeline.safetyCount} waiting briefing`,
          subSecondary: '• Certified Medical FIT',
          primaryColor: 'var(--warning-solid)',
          icon: <HardHat size={22} />,
          iconBg: 'var(--warning-bg)',
          iconColor: 'var(--warning-solid)'
        },
        {
          title: 'Briefings Completed',
          value: stats.safety.safetyBriefed,
          subPrimary: `${stats.safety.safetyRatePct}% workforce briefed`,
          subSecondary: '• Routed to IT',
          primaryColor: 'var(--success-solid)',
          icon: <CheckCircle2 size={22} />,
          iconBg: 'var(--success-bg)',
          iconColor: 'var(--success-solid)'
        },
        {
          title: 'PPE Kits Dispatched',
          value: stats.safety.totalPpeDispatched,
          subPrimary: `Avg ${stats.safety.avgPpePerWorker} items/worker`,
          subSecondary: '• Physical verified',
          primaryColor: 'var(--purple-solid)',
          icon: <ShieldCheck size={22} />,
          iconBg: 'var(--purple-bg)',
          iconColor: 'var(--purple-solid)'
        },
        {
          title: 'Avg EHS Submission Time',
          value: stats.timing.stages.safety.label,
          subPrimary: `${stats.timing.stages.safety.count} timed`,
          subSecondary: '• Medical to EHS',
          primaryColor: 'var(--info-solid)',
          icon: <Clock size={22} />,
          iconBg: 'var(--info-bg)',
          iconColor: 'var(--info-solid)'
        }
      ];
    }

    if (currentRole === ROLES.CWMS) {
      return [
        {
          title: 'Pending CWMS Data Entry',
          value: stats.pipeline.cwmsCount,
          subPrimary: `${stats.pipeline.cwmsCount} in Step 4 queue`,
          subSecondary: '• Cleared EHS Safety',
          primaryColor: 'var(--warning-solid)',
          icon: <Clock size={22} />,
          iconBg: 'var(--warning-bg)',
          iconColor: 'var(--warning-solid)'
        },
        {
          title: 'CWMS Data Completed',
          value: stats.cwms?.cwmsDataEntered || 0,
          subPrimary: `${stats.cwms?.cwmsDataRatePct || '0.0'}% mapped`,
          subSecondary: '• Routed to IT Biometrics',
          primaryColor: 'var(--success-solid)',
          icon: <Building2 size={22} />,
          iconBg: 'var(--success-bg)',
          iconColor: 'var(--success-solid)'
        },
        {
          title: 'CWMS API Synced',
          value: stats.it.cwmsSynced,
          subPrimary: `${stats.it.cwmsRatePct}% pushed by IT`,
          subSecondary: '• Employee Master live',
          primaryColor: 'var(--info-solid)',
          icon: <CheckCircle2 size={22} />,
          iconBg: 'var(--info-bg)',
          iconColor: 'var(--info-solid)'
        },
        {
          title: 'Avg CWMS Data Time',
          value: stats.timing.stages.cwms?.label || '—',
          subPrimary: `${stats.timing.stages.cwms?.count || 0} timed`,
          subSecondary: '• Safety to CWMS entry',
          primaryColor: 'var(--purple-solid)',
          icon: <Clock size={22} />,
          iconBg: 'var(--purple-bg)',
          iconColor: 'var(--purple-solid)'
        }
      ];
    }

    if (currentRole === ROLES.IT) {
      return [
        {
          title: 'Pending IT Enrollment',
          value: stats.pipeline.itCount,
          subPrimary: `${stats.pipeline.itCount} in Step 5 queue`,
          subSecondary: '• Cleared CWMS Data',
          primaryColor: 'var(--warning-solid)',
          icon: <Clock size={22} />,
          iconBg: 'var(--warning-bg)',
          iconColor: 'var(--warning-solid)'
        },
        {
          title: 'Face Biometrics Enrolled',
          value: stats.it.biometricsDone,
          subPrimary: `${stats.it.biometricRatePct}% face punch ready`,
          subSecondary: '• Turnstile active',
          primaryColor: 'var(--success-solid)',
          icon: <Fingerprint size={22} />,
          iconBg: 'var(--success-bg)',
          iconColor: 'var(--success-solid)'
        },
        {
          title: 'CWMS Synced & IDs',
          value: stats.it.cwmsSynced,
          subPrimary: `${stats.it.cwmsRatePct}% CWMS synced`,
          subSecondary: `• ${stats.it.idsGenerated} IDs issued`,
          primaryColor: 'var(--info-solid)',
          icon: <CheckCircle2 size={22} />,
          iconBg: 'var(--info-bg)',
          iconColor: 'var(--info-solid)'
        },
        {
          title: 'Avg IT Submission Time',
          value: stats.timing.stages.it.label,
          subPrimary: `${stats.timing.stages.it.count} timed`,
          subSecondary: '• CWMS to IT sync',
          primaryColor: 'var(--purple-solid)',
          icon: <Clock size={22} />,
          iconBg: 'var(--purple-bg)',
          iconColor: 'var(--purple-solid)'
        }
      ];
    }

    if (currentRole === ROLES.CAMP) {
      return [
        {
          title: 'Pending Bed Allocation',
          value: stats.pipeline.campCount,
          subPrimary: `${stats.pipeline.campCount} awaiting bed`,
          subSecondary: '• Ready for Gate Pass',
          primaryColor: 'var(--warning-solid)',
          icon: <Clock size={22} />,
          iconBg: 'var(--warning-bg)',
          iconColor: 'var(--warning-solid)'
        },
        {
          title: 'Gate Passes Activated',
          value: stats.pipeline.completedCount,
          subPrimary: `+${stats.todayCompleted} today`,
          subSecondary: `• ${stats.pipeline.completionRatePct}% overall`,
          primaryColor: 'var(--success-solid)',
          icon: <KeyRound size={22} />,
          iconBg: 'var(--success-bg)',
          iconColor: 'var(--success-solid)'
        },
        {
          title: 'Camp Bed Occupancy',
          value: `${stats.campSummary.utilizationPct}%`,
          subPrimary: `${stats.campSummary.totalOccupied} / ${stats.campSummary.totalCapacity} Beds`,
          subSecondary: '• Across Gondwana phases',
          primaryColor: 'var(--info-solid)',
          icon: <Home size={22} />,
          iconBg: 'var(--info-bg)',
          iconColor: 'var(--info-solid)'
        },
        {
          title: 'Avg Camp Turnaround',
          value: stats.timing.stages.camp.label,
          subPrimary: `${stats.timing.stages.camp.count} timed`,
          subSecondary: '• IT to Gate Pass',
          primaryColor: 'var(--purple-solid)',
          icon: <CheckCircle2 size={22} />,
          iconBg: 'var(--purple-bg)',
          iconColor: 'var(--purple-solid)'
        }
      ];
    }

    return [];
  }, [currentRole, stats]);

  if (!cards.length) return null;

  return (
    <div style={{ marginBottom: '1.5rem' }}>
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: '0.75rem'
      }}>
        <h3 style={{
          fontSize: '0.82rem',
          fontWeight: 700,
          color: 'var(--text-secondary)',
          textTransform: 'uppercase',
          letterSpacing: '0.05em',
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem'
        }}>
          <span>Live Stage KPIs</span>
          {isSyncing && workers.length === 0 && (
            <span className="badge badge-info" style={{ textTransform: 'none', fontSize: '0.7rem' }}>
              Loading...
            </span>
          )}
        </h3>
      </div>

      <div className="dashboard-grid" style={{ marginBottom: 0 }}>
        {cards.map((card) => (
          <div className="stat-card" key={card.title}>
            <div className="stat-info">
              <h3>{card.title}</h3>
              <div className="stat-value">{card.value}</div>
              <div className="stat-sub">
                <span style={{ color: card.primaryColor, fontWeight: 700 }}>{card.subPrimary}</span>
                <span>{card.subSecondary}</span>
              </div>
            </div>
            <div className="stat-icon" style={{ backgroundColor: card.iconBg, color: card.iconColor }}>
              {card.icon}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
