import React, { useState, useMemo } from 'react';
import { Printer, FileSpreadsheet } from 'lucide-react';
import logoMetals from '../../assets/logo_metals.png';

export const HSE_ROWS_PER_SHEET = 15;

export const TRAINING_TYPES = [
  'Induction',
  'Toolbox Talks',
  'On Job',
  'Classroom',
  'Training by External agency'
];

export const chunkWorkersForHseSheet = (workers = [], rowsPerSheet = HSE_ROWS_PER_SHEET) => {
  const list = Array.isArray(workers) ? workers : [];
  if (list.length === 0) return [[]];
  const pages = [];
  for (let i = 0; i < list.length; i += rowsPerSheet) {
    pages.push(list.slice(i, i + rowsPerSheet));
  }
  return pages;
};

const formatDateShort = (val) => {
  if (!val) {
    const now = new Date();
    const dd = String(now.getDate()).padStart(2, '0');
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const yy = String(now.getFullYear()).slice(-2);
    return `${dd}/${mm}/${yy}`;
  }
  const d = new Date(val);
  if (!Number.isNaN(d.getTime())) {
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yy = String(d.getFullYear()).slice(-2);
    return `${dd}/${mm}/${yy}`;
  }
  return String(val);
};

export const HseSafetyTrainingSheet = ({
  workers = [],
  selectedContractor = 'ALL',
  fromDate = '',
  toDate = '',
  onSwitchToTabular = null
}) => {
  const defaultOfficer = useMemo(() => {
    const withOfficer = workers.find(w => w?.safety?.safetyOfficerName);
    return withOfficer?.safety?.safetyOfficerName || '';
  }, [workers]);

  const defaultDateStr = useMemo(() => {
    if (fromDate && toDate && fromDate === toDate) return formatDateShort(fromDate);
    const firstWithSafety = workers.find(w => w?.safety?.safetyDate || w?.safety?.inductedAt);
    return formatDateShort(firstWithSafety?.safety?.safetyDate || firstWithSafety?.safety?.inductedAt || '');
  }, [workers, fromDate, toDate]);

  const [serialStart, setSerialStart] = useState('2643');
  const [sheetDate, setSheetDate] = useState(defaultDateStr);
  const [projectName, setProjectName] = useState(() => (selectedContractor !== 'ALL' ? selectedContractor : 'IOGU'));
  const [contactNo, setContactNo] = useState('');
  const [engineerCount, setEngineerCount] = useState('');
  const [supervisorCount, setSupervisorCount] = useState('');
  const [workmenCountOverride, setWorkmenCountOverride] = useState('');
  const [selectedTrainingTypes, setSelectedTrainingTypes] = useState(['Induction']);
  const [topicCovered, setTopicCovered] = useState('ALL TOPIC');
  const [duration, setDuration] = useState('2 Hr');
  const [safetyOfficerName, setSafetyOfficerName] = useState(defaultOfficer);

  const toggleTrainingType = (type) => {
    setSelectedTrainingTypes(prev => (
      prev.includes(type) ? prev.filter(t => t !== type) : [...prev, type]
    ));
  };

  const pages = useMemo(() => chunkWorkersForHseSheet(workers, HSE_ROWS_PER_SHEET), [workers]);
  const baseSerialNum = parseInt(serialStart, 10);

  return (
    <div>
      {/* Non-print interactive controls bar */}
      <div className="form-card no-print" style={{ marginBottom: '1rem' }}>
        <div className="form-section-header" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
          <h3>
            <FileSpreadsheet size={18} color="var(--brand-primary)" />
            <span>HSE Induction / Training Sheet Settings (BHQ/HSE/TD-001)</span>
          </h3>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {onSwitchToTabular && (
              <button type="button" className="btn btn-secondary" style={{ minHeight: '40px', fontSize: '0.8rem' }} onClick={onSwitchToTabular}>
                Tabular PPE Register
              </button>
            )}
            <button type="button" id="btn-print-hse-sheet" className="btn btn-primary" style={{ minHeight: '40px' }} onClick={() => window.print()}>
              <Printer size={16} />
              <span>Print HSE Sheet ({pages.length} Page{pages.length > 1 ? 's' : ''})</span>
            </button>
          </div>
        </div>

        <div className="form-grid" style={{ marginBottom: '0.75rem' }}>
          <div className="form-group">
            <label htmlFor="hse-serial-no">Form Serial No.</label>
            <input id="hse-serial-no" type="text" className="form-input" value={serialStart} onChange={(e) => setSerialStart(e.target.value)} />
          </div>
          <div className="form-group">
            <label htmlFor="hse-date">Date</label>
            <input id="hse-date" type="text" className="form-input" value={sheetDate} onChange={(e) => setSheetDate(e.target.value)} placeholder="DD/MM/YY" />
          </div>
          <div className="form-group">
            <label htmlFor="hse-project-name">Project Name</label>
            <input id="hse-project-name" type="text" className="form-input" value={projectName} onChange={(e) => setProjectName(e.target.value)} placeholder="e.g. IOGU" />
          </div>
          <div className="form-group">
            <label htmlFor="hse-contact-no">Contact No.</label>
            <input id="hse-contact-no" type="text" className="form-input" value={contactNo} onChange={(e) => setContactNo(e.target.value)} placeholder="Safety officer / coordinator phone" />
          </div>
          <div className="form-group">
            <label htmlFor="hse-topic">Topic Covered</label>
            <input id="hse-topic" type="text" className="form-input" value={topicCovered} onChange={(e) => setTopicCovered(e.target.value)} />
          </div>
          <div className="form-group">
            <label htmlFor="hse-duration">Duration</label>
            <input id="hse-duration" type="text" className="form-input" value={duration} onChange={(e) => setDuration(e.target.value)} />
          </div>
          <div className="form-group">
            <label htmlFor="hse-eng-count">No. of Engineer</label>
            <input id="hse-eng-count" type="text" className="form-input" value={engineerCount} onChange={(e) => setEngineerCount(e.target.value)} placeholder="Optional" />
          </div>
          <div className="form-group">
            <label htmlFor="hse-sup-count">Supervisor</label>
            <input id="hse-sup-count" type="text" className="form-input" value={supervisorCount} onChange={(e) => setSupervisorCount(e.target.value)} placeholder="Optional" />
          </div>
          <div className="form-group">
            <label htmlFor="hse-workmen-count">No. of Workmen (Blank = Auto per sheet)</label>
            <input id="hse-workmen-count" type="text" className="form-input" value={workmenCountOverride} onChange={(e) => setWorkmenCountOverride(e.target.value)} placeholder={`Auto (${workers.length} total)`} />
          </div>
          <div className="form-group">
            <label htmlFor="hse-officer-name">Safety Officer Name</label>
            <input id="hse-officer-name" type="text" className="form-input" value={safetyOfficerName} onChange={(e) => setSafetyOfficerName(e.target.value)} placeholder="Printed near officer signature" />
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center' }}>
          <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-secondary)' }}>Training Mode:</span>
          {TRAINING_TYPES.map(t => (
            <label key={t} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer', minHeight: '36px' }}>
              <input
                type="checkbox"
                checked={selectedTrainingTypes.includes(t)}
                onChange={() => toggleTrainingType(t)}
                style={{ width: '16px', height: '16px', accentColor: 'var(--brand-primary)' }}
              />
              <span>{t}</span>
            </label>
          ))}
        </div>
      </div>

      {/* Printable A4 Sheet(s) matching BHQ/HSE/TD-001 physical format */}
      <div className="hse-sheet-wrapper">
        {pages.map((pageWorkers, pageIdx) => {
          const pageSerial = !Number.isNaN(baseSerialNum) && String(serialStart).trim() === String(baseSerialNum)
            ? String(baseSerialNum + pageIdx)
            : (serialStart + (pageIdx > 0 ? `-${pageIdx + 1}` : ''));
          const autoWorkmen = workmenCountOverride || (pageWorkers.length > 0 ? String(pageWorkers.length) : '');
          const paddedRows = Array.from({ length: HSE_ROWS_PER_SHEET }, (_, rowIdx) => pageWorkers[rowIdx] || null);

          return (
            <div key={`hse-sheet-${pageIdx}`} className="hse-sheet-page">
              <div className="hse-sheet-outer-box">
                {/* Top Header Row */}
                <div className="hse-sheet-top-bar">
                  <div className="hse-sheet-doc-meta">
                    <div>HSE Induction / Training format</div>
                    <div>BHQ/HSE/TD- 001- Safety Training</div>
                    <div>Health Safety &amp; Environment Management</div>
                  </div>
                  <div className="hse-sheet-logo-cell">
                    <div className="hse-sheet-logo-box">
                      <img src={logoMetals} alt="LLOYDS METALS" className="hse-sheet-logo-img" />
                      <span className="hse-sheet-logo-text">LLOYDS METALS</span>
                    </div>
                  </div>
                </div>

                {/* Title + Serial + Date Row */}
                <div className="hse-sheet-title-row">
                  <div className="hse-sheet-title-main">
                    <div style={{ width: '60px' }} />
                    <div className="hse-sheet-title-heading">HSE INDUCTION / TRAINING</div>
                    <div className="hse-sheet-serial-no">{pageSerial}</div>
                  </div>
                  <div className="hse-sheet-date-line">
                    <span className="hse-sheet-label">DATE:</span>
                    <span className="hse-sheet-underline-value" style={{ minWidth: '140px' }}>{sheetDate}</span>
                  </div>
                </div>

                {/* Project Name & Contact No Row */}
                <div className="hse-sheet-project-row">
                  <div className="hse-sheet-field-group" style={{ flex: 1.4 }}>
                    <span className="hse-sheet-label">PROJECT NAME:</span>
                    <span className="hse-sheet-underline-value">{projectName}</span>
                  </div>
                  <div className="hse-sheet-field-group" style={{ flex: 1 }}>
                    <span className="hse-sheet-label">CONTACT NO:</span>
                    <span className="hse-sheet-underline-value">{contactNo}</span>
                  </div>
                </div>

                {/* Counts Strip */}
                <div className="hse-sheet-counts-row">
                  <div className="hse-sheet-dotted-field" style={{ flex: 1.1 }}>
                    <span><strong>NO of Engineer:</strong></span>
                    <span className="hse-sheet-dotted-value">{engineerCount}</span>
                  </div>
                  <div className="hse-sheet-dotted-field" style={{ flex: 1 }}>
                    <span><strong>Supervisor</strong></span>
                    <span className="hse-sheet-dotted-value">{supervisorCount}</span>
                  </div>
                  <div className="hse-sheet-dotted-field" style={{ flex: 1.2 }}>
                    <span><strong>No. of Workmen</strong></span>
                    <span className="hse-sheet-dotted-value">{autoWorkmen}</span>
                  </div>
                </div>

                {/* Training Categories + Topic Covered + Duration */}
                <div className="hse-sheet-topics-box">
                  <div className="hse-sheet-checkboxes-row">
                    {TRAINING_TYPES.map(type => {
                      const isChecked = selectedTrainingTypes.includes(type);
                      return (
                        <span key={type} className="hse-sheet-check-item">
                          <span className={`hse-sheet-circle ${isChecked ? 'checked' : ''}`}>
                            {isChecked ? '✓' : 'ø'}
                          </span>
                          <span>{type}</span>
                        </span>
                      );
                    })}
                  </div>
                  <div className="hse-sheet-topic-duration-row">
                    <div className="hse-sheet-dotted-field" style={{ flex: 1.6 }}>
                      <span><strong>Topic Covered:-</strong></span>
                      <span className="hse-sheet-dotted-value">{topicCovered}</span>
                    </div>
                    <div className="hse-sheet-dotted-field" style={{ flex: 0.9 }}>
                      <span><strong>Duration:-</strong></span>
                      <span className="hse-sheet-dotted-value">{duration}</span>
                    </div>
                  </div>
                </div>

                {/* Statutory Induction Topics Block */}
                <div className="hse-sheet-induction-note">
                  INDUCTION - SITE INFORMATION, GENERAL HSE RULES, HAZARDS INVOLVE AT SITE, MATERIAL HANDLING, PPEs, WELDING,CUTTING, EXCAVATION, WORK AT HEIGHT, EPAP, HITA, ACCIDENT &amp; INCIDENT, ENVIRONMENTAL HAZARD, HOUSEKEEPING, SUPERVISON, ELECTRICAL SAFETY ETC.
                </div>

                {/* 15-Row Attendance Table */}
                <table className="hse-sheet-table">
                  <thead>
                    <tr>
                      <th style={{ width: '36px' }}>SL.<br />NO</th>
                      <th style={{ width: '24%' }}>NAME OF PERSON</th>
                      <th style={{ width: '28%' }}>CONTRACTOR/ ADDRESS</th>
                      <th style={{ width: '44px' }}>AGE</th>
                      <th style={{ width: '42px' }}>SEX</th>
                      <th style={{ width: '17%' }}>DESIGNATION</th>
                      <th style={{ width: '16%' }}>SIGNATURE</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paddedRows.map((worker, idx) => {
                      const contractorText = worker
                        ? [worker.hr?.contractorName, worker.hr?.address && !worker.hr?.contractorName ? worker.hr.address : ''].filter(Boolean).join(' / ')
                        : '';
                      return (
                        <tr key={`row-${pageIdx}-${idx + 1}`}>
                          <td className="hse-col-sl">{idx + 1}</td>
                          <td className="hse-col-text">{worker ? (worker.hr?.fullName || '') : ''}</td>
                          <td className="hse-col-text">{contractorText}</td>
                          <td className="hse-col-center">{worker ? (worker.hr?.age || '') : ''}</td>
                          <td className="hse-col-center">{worker ? (worker.hr?.gender || '') : ''}</td>
                          <td className="hse-col-text">{worker ? (worker.hr?.trade || '') : ''}</td>
                          <td className="hse-col-sig"></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>

                {/* Bottom Officer Signature Strip */}
                <div className="hse-sheet-officer-row">
                  <div className="hse-sheet-officer-label">NAME &amp; SIGNATURE OF SAFETY OFFICER</div>
                  <div className="hse-sheet-officer-value">
                    {safetyOfficerName || (pageWorkers.find(w => w?.safety?.safetyOfficerName)?.safety?.safetyOfficerName || '')}
                  </div>
                </div>
              </div>

              <div className="hse-sheet-bottom-footnote">
                if require separate sheet attached here with
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
