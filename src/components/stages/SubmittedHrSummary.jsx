import React from 'react';
import { BadgeCheck, User, Briefcase, MapPin, Phone, FileCheck2 } from 'lucide-react';
import { CWMS_DIVISIONS, CWMS_SITES, CWMS_DEPTS, CWMS_CATEGORIES } from '../../types/cwmsMasters';
import { resolveAutoWorkingLocation } from '../../services/validationService';

const SummaryRow = ({ label, value, mono = false }) => (
  <div style={{
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
    padding: '0.45rem 0.65rem',
    borderRadius: 'var(--radius-sm)',
    backgroundColor: 'var(--bg-surface)',
    border: '1px solid var(--border-light)'
  }}>
    <span style={{ fontSize: '0.67rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)', letterSpacing: '0.03em' }}>
      {label}
    </span>
    <span style={{
      fontSize: '0.82rem',
      fontWeight: 700,
      color: 'var(--text-primary)',
      fontFamily: mono ? 'var(--font-family-mono)' : 'inherit',
      wordBreak: 'break-word'
    }}>
      {value || '—'}
    </span>
  </div>
);

export const SubmittedHrSummary = ({ data = {}, assignedWorkerId = '', divisionMasters = [], siteMasters = [], compact = false }) => {
  const divisions = Array.isArray(divisionMasters) && divisionMasters.length > 0 ? divisionMasters : CWMS_DIVISIONS;
  const sites = Array.isArray(siteMasters) && siteMasters.length > 0 ? siteMasters : CWMS_SITES;
  const divMatch = divisions.find(d => String(d.value) === String(data.divisionCode || ''));
  const siteMatch = sites.find(s => String(s.value) === String(data.cwmsSite || ''));
  const deptMatch = CWMS_DEPTS.find(d => String(d.value) === String(data.deptCode || '') && (!data.cwmsSite || String(d.site) === String(data.cwmsSite)))
    || CWMS_DEPTS.find(d => String(d.value) === String(data.deptCode || ''));
  const catMatch = CWMS_CATEGORIES.find(c => String(c.value) === String(data.categoryCode || '') && (!data.cwmsSite || String(c.site) === String(data.cwmsSite)))
    || CWMS_CATEGORIES.find(c => String(c.value) === String(data.categoryCode || ''));
  const resolvedWorkingLocation = data.workingLocation || resolveAutoWorkingLocation({
    divisionCode: data.divisionCode,
    cwmsSite: data.cwmsSite,
    locationName: data.locationName,
    cwmsDivisions: divisions,
    cwmsSites: sites,
    fallback: '—'
  });
  const hasAadhaar = Boolean(data.aadhaarCardUrl || data.hasAadhaarDoc);

  return (
    <div style={{
      textAlign: 'left',
      backgroundColor: 'var(--bg-surface-subtle)',
      border: '1px solid var(--border-medium)',
      borderRadius: 'var(--radius-md)',
      padding: compact ? '0.9rem' : '1.15rem',
      display: 'flex',
      flexDirection: 'column',
      gap: '0.9rem'
    }}>
      {/* Candidate Header Strip */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '0.75rem',
        paddingBottom: '0.75rem',
        borderBottom: '1px solid var(--border-light)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <div style={{
            width: compact ? '48px' : '64px',
            height: compact ? '54px' : '72px',
            borderRadius: 'var(--radius-sm)',
            border: '1.5px solid var(--border-medium)',
            overflow: 'hidden',
            backgroundColor: 'var(--bg-surface)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0
          }}>
            {data.photo ? (
              <img src={data.photo} alt={data.fullName || 'Candidate'} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : (
              <User size={22} color="var(--text-muted)" />
            )}
          </div>
          <div>
            <div style={{ fontFamily: 'var(--font-family-mono)', fontSize: '0.78rem', fontWeight: 800, color: 'var(--brand-primary)' }}>
              {assignedWorkerId || data.assignedWorkerId || 'AUTO-GENERATED'}
            </div>
            <div style={{ fontSize: compact ? '0.95rem' : '1.1rem', fontWeight: 800, color: 'var(--text-primary)' }}>
              {data.fullName || 'Unnamed Candidate'}
            </div>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
              {data.contractorName || '—'} • {data.trade || 'No Trade'}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          <span className={`badge ${data.photo ? 'badge-success' : 'badge-neutral'}`}>
            {data.photo ? 'Portrait Attached' : 'No Portrait'}
          </span>
          <span className={`badge ${hasAadhaar ? 'badge-success' : 'badge-neutral'}`}>
            <FileCheck2 size={12} style={{ marginRight: '3px' }} />
            {hasAadhaar ? `Aadhaar Doc${data.aadhaarCardName ? `: ${data.aadhaarCardName}` : ' Uploaded'}` : 'Aadhaar Doc Optional (Not Uploaded)'}
          </span>
        </div>
      </div>

      {/* Personal & Govt ID */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '0.45rem' }}>
          <BadgeCheck size={14} color="var(--brand-primary)" />
          <span>Identity &amp; Personal Information</span>
        </div>
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))',
          gap: '0.5rem'
        }}>
          <SummaryRow label="Token No." value={data.tokenNumber} mono />
          <SummaryRow label="Father / Husband Name" value={data.fatherHusbandName} />
          <SummaryRow label="DOB / Age / Gender" value={[data.dob, data.age ? `${data.age} yrs` : '', data.gender].filter(Boolean).join(' • ')} />
          <SummaryRow label="Mobile Number" value={data.mobileNumber} mono />
          <SummaryRow label={data.idProofType || 'Govt ID'} value={data.idProofRef} mono />
        </div>
      </div>

      {/* Contractor & CWMS */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '0.45rem' }}>
          <Briefcase size={14} color="var(--brand-primary)" />
          <span>Contractor, Location &amp; CWMS Details</span>
        </div>
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))',
          gap: '0.5rem'
        }}>
          <SummaryRow label="Contractor Name" value={data.contractorName} />
          <SummaryRow label="Contractor Code" value={data.contractorCode} mono />
          <SummaryRow label="Plant Location" value={data.locationName ? `${data.locationName} (${data.locationCode || ''})` : data.locationCode} />
          <SummaryRow label="Working Location" value={resolvedWorkingLocation} />
          <SummaryRow label="Trade / Activity" value={[data.trade, data.activity].filter(Boolean).join(' — ')} />
          <SummaryRow label="CWMS Site" value={siteMatch ? `${siteMatch.value} — ${siteMatch.label}` : data.cwmsSite} />
          <SummaryRow label="CWMS Department" value={deptMatch ? `${deptMatch.value} — ${deptMatch.label}` : data.deptCode} />
          <SummaryRow label="CWMS Category" value={catMatch ? `${catMatch.value} — ${catMatch.label}` : data.categoryCode} />
          <SummaryRow label="CWMS Division" value={divMatch ? `${divMatch.value} — ${divMatch.label}` : data.divisionCode} />
          <SummaryRow label="ESIC / UAN" value={[data.esicNo ? `ESIC: ${data.esicNo}` : '', data.uanNo ? `UAN: ${data.uanNo}` : ''].filter(Boolean).join(' | ')} mono />
        </div>
      </div>

      {/* Address & Emergency */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))',
        gap: '0.5rem'
      }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', fontWeight: 800, color: 'var(--text-secondary)' }}>
            <MapPin size={14} color="var(--brand-primary)" />
            <span>Residential Address (Printed on ID Card Back)</span>
          </div>
          <SummaryRow label="Address" value={data.address} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', fontWeight: 800, color: 'var(--text-secondary)' }}>
            <Phone size={14} color="var(--brand-primary)" />
            <span>Emergency Contact</span>
          </div>
          <SummaryRow label="Person / Relation / Mobile" value={[data.emergencyPerson, data.emergencyRelationship, data.emergencyMobile].filter(Boolean).join(' • ')} />
        </div>
      </div>
    </div>
  );
};
