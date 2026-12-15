import React, { useState, useEffect } from 'react';
import {
  Printer,
  ArrowLeft,
  CheckSquare,
  Square,
  CreditCard,
  AlertTriangle,
  XCircle,
  CheckCircle2,
  Lock,
  ShieldAlert,
  Languages
} from 'lucide-react';
import logoMetals from '../../assets/logo_metals.png';
import logoInfra from '../../assets/logo_infra.png';
import { TRADES, SAFETY_TOPICS, PPE_ITEMS } from '../../types/constants';
import { useAuth } from '../../context/AuthContext';
import { useWorkers } from '../../context/WorkerContext';
import { getWorkerMissingDetails, getMedicalFitnessMeta } from '../../services/validationService';
import { buildWorkerSearchKeywords } from '../../services/workerSearchUtils';
import { SearchableSelect } from '../common/SearchableSelect';
import { WorkerPhotoLightbox } from '../common/WorkerPhotoLightbox';

const FORM_LANGUAGE_COPY = {
  EN: {
    formTitle: 'STANDARDIZED WORKER INDUCTION & CAMP HOUSING ALLOCATION FORM',
    s1: '👤 SECTION 1: HR & WORKER PERSONAL DETAILS',
    s2: '🩺 SECTION 2: MEDICAL & PHYSICAL FITNESS CHECK',
    s3: '🛡️ SECTION 3: EHS SAFETY INDUCTION & PPE ISSUANCE',
    s4: '💻 SECTION 4: IT & BIOMETRIC ENROLLMENT',
    s5: '✍️ SECTION 5: CONTRACTOR STAMP & SITE APPROVAL / ACCOMMODATION',
    declBar: '📝 WORKER DECLARATION & UNDERTAKING',
    declBadge: 'LEGAL MANDATE & DATA CONSENT',
    safetyLines: [
      'I have received the site safety briefing, understood all site rules including MANDATORY DAILY FACE PUNCHING (NO PUNCH = NO PAYMENT), STRICT ALCOHOL/DRUGS PROHIBITION, and mandatory PPE usage. I agree to comply with all safety instructions.'
    ],
    consentLines: [
      'I hereby agree to use my personal details, Aadhaar card / Government ID, and mobile phone number for employee confirmation & verification, Gate Pass issuance, and to use this information in other authorized worker-related software platforms.'
    ],
    sigLabel: 'Worker Signature / Right Thumb Impression:',
    dateLabel: 'Date:'
  },
  HI: {
    formTitle: 'मानकीकृत श्रमिक इंडक्शन एवं कैंप आवास आवंटन प्रपत्र',
    s1: '👤 अनुभाग 1: मानव संसाधन एवं श्रमिक व्यक्तिगत विवरण',
    s2: '🩺 अनुभाग 2: चिकित्सा एवं शारीरिक स्वास्थ्य जांच',
    s3: '🛡️ अनुभाग 3: ईएचएस सुरक्षा इंडक्शन एवं पीपीई वितरण',
    s4: '💻 अनुभाग 4: आईटी एवं बायोमेट्रिक पंजीकरण',
    s5: '✍️ अनुभाग 5: ठेकेदार मुहर, साइट स्वीकृति एवं आवास आवंटन',
    declBar: '📝 श्रमिक घोषणा, शपथ एवं डेटा सहमति',
    declBadge: 'कानूनी शपथ एवं सहमति',
    safetyLines: [
      'मैंने साइट सुरक्षा नियमों को समझ लिया है। मैं दैनिक बायोमेट्रिक फेस पंच (पंच नहीं तो भुगतान नहीं), शराब/नशे पर पूर्ण प्रतिबंध और पीपीई के नियमों का कड़ाई से पालन करूंगा।'
    ],
    consentLines: [
      'मैं कर्मचारी पुष्टि एवं सत्यापन, गेट पास जारी करने तथा अन्य अधिकृत श्रमिक-संबंधी सॉफ्टवेयर में अपने व्यक्तिगत विवरण, आधार कार्ड / सरकारी पहचान पत्र और मोबाइल फोन नंबर के उपयोग के लिए अपनी सहमति प्रदान करता/करती हूँ।'
    ],
    sigLabel: 'श्रमिक हस्ताक्षर / दाहिने अंगूठे का निशान:',
    dateLabel: 'दिनांक:'
  },
  MR: {
    formTitle: 'प्रमाणित कामगार इंडक्शन व कॅम्प निवास वाटप फॉर्म',
    s1: '👤 विभाग १: एचआर व कामगार वैयक्तिक तपशील',
    s2: '🩺 विभाग २: वैद्यकीय व शारीरिक तंदुरुस्ती तपासणी',
    s3: '🛡️ विभाग ३: ईएचएस सुरक्षा इंडक्शन व पीपीई वाटप',
    s4: '💻 विभाग ४: आयटी व बायोमेट्रिक नोंदणी',
    s5: '✍️ विभाग ५: कंत्राटदार शिक्का, साइट मंजुरी व निवास व्यवस्था',
    declBar: '📝 कामगार घोषणापत्र, शपथ व डेटा संमती',
    declBadge: 'कायदेशीर शपथ व संमती',
    safetyLines: [
      'मला साइट सुरक्षा प्रशिक्षण मिळाले आहे आणि मी सर्व नियम समजून घेतले आहेत — दैनंदिन बायोमेट्रिक फेस पंच अनिवार्य (पंच नाही तर पगार नाही), मद्य/अमली पदार्थांवर पूर्ण बंदी आणि पीपीई वापर अनिवार्य राहील.'
    ],
    consentLines: [
      'मी कर्मचारी पडताळणी व पुष्टीकरणासाठी, गेट पास वितरणासाठी तसेच इतर अधिकृत कामगार-संबंधित सॉफ्टवेअरमध्ये माझे वैयक्तिक तपशील, आधार कार्ड / शासकीय ओळखपत्र आणि मोबाईल फोन नंबर वापरण्यास माझी संमती देतो/देते.'
    ],
    sigLabel: 'कामगाराची स्वाक्षरी / उजव्या अंगठ्याचा ठसा:',
    dateLabel: 'दिनांक:'
  }
};

const getLocalizedCopy = (langCode) => {
  if (langCode === 'EN') return FORM_LANGUAGE_COPY.EN;
  if (langCode === 'HI') return FORM_LANGUAGE_COPY.HI;
  if (langCode === 'MR') return FORM_LANGUAGE_COPY.MR;
  if (langCode === 'EN_MR') {
    return {
      formTitle: `${FORM_LANGUAGE_COPY.EN.formTitle} • ${FORM_LANGUAGE_COPY.MR.formTitle}`,
      s1: `${FORM_LANGUAGE_COPY.EN.s1} (वैयक्तिक तपशील)`,
      s2: `${FORM_LANGUAGE_COPY.EN.s2} (वैद्यकीय तपासणी)`,
      s3: `${FORM_LANGUAGE_COPY.EN.s3} (सुरक्षा व पीपीई)`,
      s4: `${FORM_LANGUAGE_COPY.EN.s4} (बायोमेट्रिक नोंदणी)`,
      s5: `${FORM_LANGUAGE_COPY.EN.s5} (निवास व्यवस्था)`,
      declBar: `${FORM_LANGUAGE_COPY.EN.declBar} (कामगार घोषणापत्र व संमती)`,
      declBadge: 'LEGAL MANDATE • कायदेशीर शपथ व संमती',
      safetyLines: [FORM_LANGUAGE_COPY.EN.safetyLines[0], FORM_LANGUAGE_COPY.MR.safetyLines[0]],
      consentLines: [FORM_LANGUAGE_COPY.EN.consentLines[0], FORM_LANGUAGE_COPY.MR.consentLines[0]],
      sigLabel: 'Worker Signature / Right Thumb Impression (स्वाक्षरी / अंगठ्याचा ठसा):',
      dateLabel: 'Date / दिनांक:'
    };
  }
  return {
    formTitle: `${FORM_LANGUAGE_COPY.EN.formTitle} • ${FORM_LANGUAGE_COPY.HI.formTitle}`,
    s1: `${FORM_LANGUAGE_COPY.EN.s1} (व्यक्तिगत विवरण)`,
    s2: `${FORM_LANGUAGE_COPY.EN.s2} (चिकित्सा जांच)`,
    s3: `${FORM_LANGUAGE_COPY.EN.s3} (सुरक्षा एवं पीपीई)`,
    s4: `${FORM_LANGUAGE_COPY.EN.s4} (बायोमेट्रिक एवं आईटी पंजीकरण)`,
    s5: `${FORM_LANGUAGE_COPY.EN.s5} (आवास आवंटन)`,
    declBar: `${FORM_LANGUAGE_COPY.EN.declBar} (श्रमिक घोषणा एवं शपथ)`,
    declBadge: 'LEGAL MANDATE • कानूनी शपथ एवं सहमति',
    safetyLines: [FORM_LANGUAGE_COPY.EN.safetyLines[0], FORM_LANGUAGE_COPY.HI.safetyLines[0]],
    consentLines: [FORM_LANGUAGE_COPY.EN.consentLines[0], FORM_LANGUAGE_COPY.HI.consentLines[0]],
    sigLabel: 'Worker Signature / Right Thumb Impression (हस्ताक्षर / अंगूठे का निशान):',
    dateLabel: 'Date / दिनांक:'
  };
};

export const PrintableInductionDoc = ({ worker: propWorker, onSelectWorker, onBack, onGenerateIdCard }) => {
  const { users = [] } = useAuth();
  const { workers = [], ensureWorkerPhotos } = useWorkers();
  const worker = (propWorker?.id && workers.find(w => w.id === propWorker.id)) || propWorker;

  useEffect(() => {
    if (ensureWorkerPhotos && worker?.id) {
      void ensureWorkerPhotos([worker.id]);
    }
  }, [worker?.id, ensureWorkerPhotos]);

  const hr = worker?.hr || {};
  const medical = worker?.medical || {};
  const safety = worker?.safety || {};
  const it = worker?.it || {};
  const camp = worker?.camp || {};
  const workerPhoto = String(hr?.photo || worker?.photo || '').trim();

  const [formLanguage, setFormLanguage] = useState(() => hr?.formLanguage || 'EN_HI');
  const [showPhotoLightbox, setShowPhotoLightbox] = useState(false);

  useEffect(() => {
    if (hr?.formLanguage) {
      setFormLanguage(hr.formLanguage);
    }
  }, [worker?.id, hr?.formLanguage]);

  const copy = getLocalizedCopy(formLanguage);

  const resolveRoleSignature = (role, recordedOfficerText) => {
    if (recordedOfficerText) {
      const lower = String(recordedOfficerText).toLowerCase();
      const exactUser = users.find(u => u.role === role && u.name && lower.includes(u.name.toLowerCase()) && u.signature);
      if (exactUser?.signature) return exactUser.signature;
    }
    return users.find(u => u.role === role && u.signature)?.signature || null;
  };

  const medSignature = resolveRoleSignature('MEDICAL', medical.examinerName);
  const safetySignature = resolveRoleSignature('SAFETY', safety.safetyOfficerName);
  const itSignature = resolveRoleSignature('IT', it.itAdminSignature);
  const adminSignature = users.find(u => u.role === 'ADMIN' && u.signature)?.signature || null;

  if (!worker) {
    return (
      <div style={{ padding: '3rem', textAlign: 'center' }}>
        <p>No worker record selected for printing.</p>
        <button className="btn btn-primary" onClick={onBack} style={{ marginTop: '1rem' }}>
          Back to Pipeline
        </button>
      </div>
    );
  }

  // Validate onboarding completeness across all 5 steps
  const completion = getWorkerMissingDetails(worker);
  const fitnessMeta = getMedicalFitnessMeta(medical.fitnessStatus);

  return (
    <div>
      {/* Action Toolbar (Hidden in Print) */}
      <div className="no-print" style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '0.75rem',
        marginBottom: '1.5rem'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <button className="btn btn-secondary" onClick={onBack}>
            <ArrowLeft size={16} />
            <span>Back to Workspace</span>
          </button>

          {workers.length > 0 && onSelectWorker && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <label htmlFor="worker-picker-induction" style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-muted)' }}>
                Select Worker:
              </label>
              <SearchableSelect
                id="worker-picker-induction"
                className="form-select"
                style={{ padding: '0.4rem 0.75rem', fontSize: '0.82rem', width: 'min(100%, 280px)' }}
                value={worker.id}
                onChange={(e) => {
                  const chosen = workers.find(w => w.id === e.target.value);
                  if (chosen) onSelectWorker(chosen);
                }}
                searchPlaceholder="Search by Employee ID, name, mobile..."
              >
                {workers.map(w => (
                  <option
                    key={w.id}
                    value={w.id}
                    data-keywords={buildWorkerSearchKeywords(w)}
                  >
                    {(w.assignedWorkerId || w.id)} — {w.hr?.fullName || 'Unnamed'} ({w.hr?.contractorName || 'Contractor'})
                  </option>
                ))}
              </SearchableSelect>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: '220px' }}>
            <Languages size={16} color="var(--brand-primary)" />
            <SearchableSelect
              id="induction-form-language"
              className="filter-select"
              value={formLanguage}
              onChange={(e) => setFormLanguage(e.target.value)}
            >
              <option value="EN_HI">Bilingual: English + Hindi</option>
              <option value="EN_MR">Bilingual: English + Marathi</option>
              <option value="EN">English Only</option>
              <option value="HI">Hindi Only (हिन्दी)</option>
              <option value="MR">Marathi Only (मराठी)</option>
            </SearchableSelect>
          </div>
          <button className="btn btn-primary" onClick={() => window.print()}>
            <Printer size={16} />
            <span>Print Official Induction Sheet</span>
          </button>

          {/* Beside Print Option: Generate ID Card */}
          {onGenerateIdCard && (
            <button
              id="btn-goto-id-card-beside-print"
              className="btn btn-secondary"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                backgroundColor: '#EFF6FF',
                borderColor: '#93C5FD',
                color: '#1E3A8A',
                fontWeight: 600
              }}
              onClick={() => onGenerateIdCard(worker)}
              title="Generate Official Temporary Gate Pass ID Card"
            >
              <CreditCard size={16} />
              <span>Generate ID Card</span>
            </button>
          )}
        </div>
      </div>

      {/* Printable Sheet Container (Aligned to A4 Portrait 210mm x 297mm) */}
      <div className="printable-document" style={{
        backgroundColor: '#FFFFFF',
        border: '1px solid #CBD5E1',
        borderRadius: '8px',
        padding: '8mm 10mm',
        width: '100%',
        maxWidth: '210mm',
        boxSizing: 'border-box',
        margin: '0 auto',
        boxShadow: '0 4px 20px rgba(0,0,0,0.06)',
        color: '#1E293B',
        fontSize: '0.75rem',
        lineHeight: 1.3
      }}>
        {/* Equal Medium Aligned Header Logos */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(64px, 120px) 1fr minmax(64px, 120px)',
          alignItems: 'center',
          gap: '8px',
          borderBottom: '2px solid #0F172A',
          paddingBottom: '0.45rem',
          marginBottom: '0.5rem'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-start' }}>
            <img
              src={logoInfra}
              alt="Lloyds Infra"
              style={{ height: '32px', maxWidth: '115px', width: 'auto', objectFit: 'contain', display: 'block' }}
              onError={(e) => { e.target.style.display = 'none'; }}
            />
          </div>
          <div style={{ textAlign: 'center', minWidth: 0 }}>
            <h1 style={{ fontSize: '1.08rem', fontWeight: 900, color: '#0F172A', textTransform: 'uppercase', letterSpacing: '0.02em', margin: 0, lineHeight: 1.15 }}>
              LLOYDS METALS &amp; ENERGY LIMITED
            </h1>
            <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#E82329', marginTop: '2px', lineHeight: 1.2 }}>
              {copy.formTitle}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
            <img
              src={logoMetals}
              alt="Lloyds Metals"
              style={{ height: '32px', maxWidth: '115px', width: 'auto', objectFit: 'contain', display: 'block' }}
              onError={(e) => { e.target.style.display = 'none'; }}
            />
          </div>
        </div>

        {/* Top Reference Metadata Grid */}
        <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '0.5rem', fontSize: '0.74rem', border: '1px solid #CBD5E0' }}>
          <tbody>
            <tr>
              <td style={{ padding: '0.35rem 0.45rem', border: '1px solid #CBD5E0', width: '35%' }}>
                <strong>Project / Location:</strong> Lloyds Surjagarh / Plant Site
              </td>
              <td style={{ padding: '0.35rem 0.45rem', border: '1px solid #CBD5E0', width: '22%' }}>
                <strong>Doc Ref No:</strong> {worker.id}
              </td>
              <td style={{ padding: '0.35rem 0.45rem', border: '1px solid #CBD5E0', width: '25%' }}>
                <strong>Started:</strong> {worker.createdAt ? new Date(worker.createdAt).toLocaleString('en-IN') : '—'}
                <br />
                <strong>Completed:</strong> {worker.completedAt ? new Date(worker.completedAt).toLocaleString('en-IN') : 'In Progress'}
              </td>
              <td style={{ padding: '0.35rem 0.45rem', border: '1px solid #CBD5E0', width: '18%' }}>
                <strong>Gate Pass / ID:</strong> <span style={{ fontWeight: 800, color: '#E82329' }}>{worker.assignedWorkerId || 'PENDING'}</span>
              </td>
            </tr>
          </tbody>
        </table>

        {/* SECTION 1: HR DETAILS */}
        <div className="print-section-group" style={{ marginBottom: '0.5rem' }}>
          <div className="print-section-bar" style={{
            backgroundColor: '#0F172A',
            color: '#FFFFFF',
            padding: '0.28rem 0.55rem',
            fontWeight: 800,
            fontSize: '0.8rem',
            marginBottom: '0.3rem'
          }}>
            {copy.s1}
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.74rem', border: '1px solid #CBD5E0' }}>
          <tbody>
            <tr>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0', width: '22%', backgroundColor: '#F8FAFC' }}><strong>Contractor / Agency:</strong></td>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0', width: '30%' }}>{hr.contractorCode ? `${hr.contractorCode} — ` : ''}{hr.contractorName || '—'}</td>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0', width: '18%', backgroundColor: '#F8FAFC' }}><strong>Contractor License No:</strong></td>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0', width: '18%' }}>{hr.contractorLicense || '—'}</td>
              <td rowSpan="4" style={{ width: '95px', textAlign: 'center', verticalAlign: 'middle', border: '1px solid #CBD5E0', padding: '4px', backgroundColor: '#FAFAFA' }}>
                {workerPhoto ? (
                  <img
                    src={workerPhoto}
                    alt={hr.fullName || 'Worker'}
                    onClick={() => setShowPhotoLightbox(true)}
                    title="Click to view larger photo or download by Worker ID"
                    style={{ width: '80px', height: '90px', objectFit: 'cover', border: '1.5px solid #0F172A', display: 'block', margin: '0 auto', cursor: 'zoom-in' }}
                  />
                ) : (
                  <div style={{ width: '80px', height: '90px', border: '1px dashed #94A3B8', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto', fontSize: '0.7rem', color: '#64748B' }}>
                    Affix Photo
                  </div>
                )}
              </td>
            </tr>
            <tr>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0', backgroundColor: '#F8FAFC' }}><strong>Worker Full Name:</strong></td>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0', fontWeight: 700 }}>{hr.fullName || '—'}</td>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0', backgroundColor: '#F8FAFC' }}><strong>Father's / Husband's Name:</strong></td>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0' }}>{hr.fatherHusbandName || '—'}</td>
            </tr>
            <tr>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0', backgroundColor: '#F8FAFC' }}><strong>Date of Birth / Age:</strong></td>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0' }}>{hr.dob} ({hr.age} yrs)</td>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0', backgroundColor: '#F8FAFC' }}><strong>Gender & Mobile:</strong></td>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0' }}>{hr.gender} • {hr.mobileNumber}</td>
            </tr>
            <tr>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0', backgroundColor: '#F8FAFC' }}><strong>ID Proof Type & Ref No:</strong></td>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0' }}>{hr.idProofType}: {hr.idProofRef}</td>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0', backgroundColor: '#F8FAFC' }}><strong>Skill / Trade Category:</strong></td>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0', fontWeight: 700 }}>{hr.trade}</td>
            </tr>
            <tr>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0', backgroundColor: '#F8FAFC' }}><strong>Emergency Contact:</strong></td>
              <td colSpan="4" style={{ padding: '0.45rem', border: '1px solid #CBD5E0' }}>
                {hr.emergencyPerson} ({hr.emergencyRelationship}) — Mobile: <strong>{hr.emergencyMobile}</strong>
              </td>
            </tr>
          </tbody>
        </table>
        </div>

        {/* SECTION 2: MEDICAL CHECK */}
        <div className="print-section-group" style={{ marginBottom: '0.5rem' }}>
          <div className="print-section-bar" style={{
            backgroundColor: '#0F172A',
            color: '#FFFFFF',
            padding: '0.28rem 0.55rem',
            fontWeight: 800,
            fontSize: '0.8rem',
            marginBottom: '0.3rem'
          }}>
            {copy.s2}
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '0.3rem', fontSize: '0.74rem', border: '1px solid #CBD5E0' }}>
          <tbody>
            <tr>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0', width: '25%' }}><strong>Blood Group:</strong> {medical.bloodGroup || '—'}</td>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0', width: '25%' }}><strong>Height/Weight/BMI:</strong> {medical.heightCm ? `${medical.heightCm}cm / ${medical.weightKg}kg (BMI: ${medical.bmi || '—'})` : '—'}</td>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0', width: '25%' }}><strong>BP (mmHg):</strong> {medical.bpSystolic ? `${medical.bpSystolic}/${medical.bpDiastolic}` : '—'}</td>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0', width: '25%' }}><strong>SpO2:</strong> {medical.spo2 ? `${medical.spo2}%` : '—'}</td>
            </tr>
            <tr>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0' }}><strong>Pulse Rate:</strong> {medical.pulseRate ? `${medical.pulseRate} /min` : '—'}</td>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0' }}><strong>Respiration Rate:</strong> {medical.respirationRate ? `${medical.respirationRate} /min` : '—'}</td>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0' }}><strong>RBS (Sugar):</strong> {medical.rbs ? `${medical.rbs} mg/dL` : '—'}</td>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0' }}><strong>Alcohol Test:</strong> <strong>{medical.alcoholTest || '—'}</strong></td>
            </tr>
            <tr>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0' }}><strong>Vision:</strong> {medical.visionTest || 'Normal'}</td>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0' }}><strong>Hearing:</strong> {medical.hearingTest || 'Normal'}</td>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0' }}><strong>Vertigo/Height:</strong> {medical.vertigoTest || 'Fit'}</td>
              <td style={{ padding: '0.45rem', border: '1px solid #CBD5E0' }}><strong>Existing Illness:</strong> {medical.existingIllness || 'No'}</td>
            </tr>
          </tbody>
        </table>

        {/* Fitness Banner Box — Only displays the actual recorded verdict */}
        <div style={{
          border: '1.5px solid #CBD5E0',
          padding: '0.4rem 0.65rem',
          backgroundColor: '#F8FAFC',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '0.75rem'
        }}>
          <div>
            <strong>FINAL MEDICAL FITNESS STATUS:</strong> &nbsp;
            <span style={{
              fontWeight: 900,
              fontSize: '0.8rem',
              color: !medical.fitnessStatus
                ? '#64748B'
                : (fitnessMeta.badge === 'success' ? '#059669' : (fitnessMeta.badge === 'info' ? '#1D4ED8' : (fitnessMeta.badge === 'warning' ? '#B45309' : '#DC2626')))
            }}>
              {medical.fitnessStatus === 'FIT' && '✔ FIT FOR GENERAL WORK'}
              {medical.fitnessStatus === 'FIT_WITH_PRECAUTIONS' && '✔ FIT WITH PRECAUTIONS'}
              {medical.fitnessStatus === 'FIT_WITH_FOLLOW_UP' && `✔ FIT WITH FOLLOW-UP${medical.followUpDate ? ` (Follow-Up: ${medical.followUpDate})` : ''}`}
              {medical.fitnessStatus === 'HOLD' && '⏸ MEDICAL HOLD'}
              {medical.fitnessStatus === 'UNFIT' && '✖ UNFIT / HALTED'}
              {!medical.fitnessStatus && 'PENDING'}
            </span>
            <div style={{ fontSize: '0.72rem', marginTop: '0.15rem' }}>
              <strong>Remark if any:</strong> {medical.remarks || 'None'}
            </div>
          </div>
          <div style={{ textAlign: 'right', fontSize: '0.72rem' }}>
            <div><strong>Medical Examiner:</strong> {medical.examinerName || '—'}</div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.4rem', minHeight: '22px', marginTop: '0.1rem' }}>
              <span>Signature & Stamp:</span>
              {medSignature ? (
                <img src={medSignature} alt="Medical Sig" style={{ maxHeight: '22px', maxWidth: '80px', objectFit: 'contain' }} />
              ) : (
                <span>______________________</span>
              )}
            </div>
          </div>
        </div>
        </div>

        {/* SECTION 3: EHS SAFETY (Only confirmed/ticked topics and PPE items) */}
        <div className="print-section-group" style={{ marginBottom: '0.5rem' }}>
        <div className="print-section-bar" style={{
          backgroundColor: '#0F172A',
          color: '#FFFFFF',
          padding: '0.28rem 0.55rem',
          fontWeight: 800,
          fontSize: '0.8rem',
          marginBottom: '0.3rem'
        }}>
          {copy.s3}
        </div>

        {(() => {
          const confirmedTopics = Array.isArray(safety.topicsCovered)
            ? safety.topicsCovered.filter(Boolean)
            : [];
          const confirmedPpeRaw = Array.isArray(safety.ppeIssued)
            ? safety.ppeIssued.filter(Boolean)
            : [];
          const confirmedPpeLabels = confirmedPpeRaw.map((entry) => {
            const matched = PPE_ITEMS.find((p) => p.id === entry || p.label === entry);
            return matched ? matched.label : entry;
          });

          return (
            <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '0.5rem', fontSize: '0.74rem', border: '1px solid #CBD5E0' }}>
              <tbody>
                <tr>
                  <td style={{ verticalAlign: 'top', padding: '0.45rem 0.55rem', width: '50%', border: '1px solid #CBD5E0' }}>
                    <strong style={{ display: 'block', marginBottom: '0.25rem' }}>Safety Topics Confirmed in Briefing:</strong>
                    {confirmedTopics.length > 0 ? confirmedTopics.map((topic, i) => (
                      <div key={i} style={{ marginBottom: '0.12rem' }}>
                        [✔] {topic}
                      </div>
                    )) : (
                      <div style={{ color: '#64748B', fontStyle: 'italic' }}>No topics confirmed yet</div>
                    )}
                  </td>
                  <td style={{ verticalAlign: 'top', padding: '0.45rem 0.55rem', width: '50%', border: '1px solid #CBD5E0' }}>
                    <strong style={{ display: 'block', marginBottom: '0.25rem' }}>PPE Issued &amp; Confirmed by Safety Officer:</strong>
                    {confirmedPpeLabels.length > 0 ? confirmedPpeLabels.map((label, i) => (
                      <div key={i} style={{ marginBottom: '0.12rem' }}>
                        [✔] {label}
                      </div>
                    )) : (
                      <div style={{ color: '#64748B', fontStyle: 'italic' }}>No PPE items ticked / issued</div>
                    )}
                    {safety.ppeNotes && (
                      <div style={{ marginTop: '0.25rem', fontSize: '0.71rem', color: '#334155' }}>
                        <strong>Notes:</strong> {safety.ppeNotes}
                      </div>
                    )}
                  </td>
                </tr>
                <tr>
                  <td colSpan="2" style={{ padding: '0.45rem 0.55rem', border: '1px solid #CBD5E0', backgroundColor: '#F8FAFC' }}>
                    <strong>Safety Officer Name:</strong> {safety.safetyOfficerName || '—'} &nbsp;&nbsp;&nbsp;&nbsp;
                    <strong>Signature:</strong> {safetySignature ? (
                      <img src={safetySignature} alt="Safety Sig" style={{ maxHeight: '22px', maxWidth: '80px', verticalAlign: 'middle', objectFit: 'contain' }} />
                    ) : '________________________'} &nbsp;&nbsp;&nbsp;&nbsp;
                    <strong>Date:</strong> {safety.safetyDate || '—'}
                  </td>
                </tr>
              </tbody>
            </table>
          );
        })()}
        </div>

        {/* SECTION 4: IT & BIOMETRIC ENROLLMENT */}
        <div className="print-section-group" style={{ marginBottom: '0.5rem' }}>
        <div className="print-section-bar" style={{
          backgroundColor: '#0F172A',
          color: '#FFFFFF',
          padding: '0.28rem 0.55rem',
          fontWeight: 800,
          fontSize: '0.8rem',
          marginBottom: '0.3rem'
        }}>
          {copy.s4}
        </div>

        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.74rem', border: '1px solid #CBD5E0' }}>
          <tbody>
            <tr>
              <td style={{ padding: '0.35rem 0.45rem', border: '1px solid #CBD5E0', width: '30%' }}>
                <strong>Assigned Worker ID:</strong> <span style={{ fontFamily: 'monospace', fontWeight: 800 }}>{worker.assignedWorkerId || 'PENDING'}</span>
              </td>
              <td style={{ padding: '0.35rem 0.45rem', border: '1px solid #CBD5E0', width: '35%' }}>
                <strong>Biometric / Face Registered:</strong>{' '}
                <strong style={{ color: it.faceBiometricRegistered ? '#059669' : '#B45309' }}>
                  {it.faceBiometricRegistered ? '✔ YES (Enrolled)' : 'PENDING'}
                </strong>
              </td>
              <td style={{ padding: '0.35rem 0.45rem', border: '1px solid #CBD5E0', width: '35%' }}>
                <strong>IT Admin Signature:</strong> {itSignature ? (
                  <img src={itSignature} alt="IT Sig" style={{ maxHeight: '22px', maxWidth: '80px', verticalAlign: 'middle', objectFit: 'contain' }} />
                ) : (it.itAdminSignature || '—')}
              </td>
            </tr>
          </tbody>
        </table>
        </div>

        {/* SECTION 5: CONTRACTOR & ACCOMMODATION */}
        <div className="print-section-group" style={{ marginBottom: '0.5rem' }}>
        <div className="print-section-bar" style={{
          backgroundColor: '#0F172A',
          color: '#FFFFFF',
          padding: '0.28rem 0.55rem',
          fontWeight: 800,
          fontSize: '0.8rem',
          marginBottom: '0.3rem'
        }}>
          {copy.s5}
        </div>

        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.73rem', border: '1px solid #CBD5E0' }}>
          <tbody>
            <tr>
              <td style={{ verticalAlign: 'top', padding: '0.35rem 0.5rem', width: '50%', border: '1px solid #CBD5E0' }}>
                <strong style={{ display: 'block', marginBottom: '0.15rem' }}>CONTRACTOR / SUB-CONTRACTOR CONFIRMATION:</strong>
                We confirm that the worker is deployed by our agency, credentials are verified, and we ensure compliance to site rules.<br />
                Supervisor Name: <strong>{camp.contractorSupervisor || 'Sunil Verma'}</strong> • Mobile: {camp.supervisorMobile || '9822001144'}<br />
                <span style={{ display: 'inline-block', marginTop: '0.25rem' }}>Signature &amp; Stamp: ___________________________</span>
              </td>
              <td style={{ verticalAlign: 'top', padding: '0.35rem 0.5rem', width: '50%', border: '1px solid #CBD5E0', backgroundColor: '#F8FAFC' }}>
                <strong style={{ display: 'block', marginBottom: '0.15rem', color: '#E82329' }}>CAMP ACCOMMODATION ALLOCATION:</strong>
                Camp Name: <strong>{camp.campName || 'Gondwana Phase 3'}</strong><br />
                Block: <strong>{camp.blockNumber || 'Block A'}</strong> • Room: <strong>{camp.roomNumber || 'A-102'}</strong> • Bed: <strong>{camp.bedNumber || 'Bed 1'}</strong><br />
                Gate Pass Status: <strong style={{ color: '#059669' }}>ACTIVE (PERMITTED SITE ENTRY)</strong>
              </td>
            </tr>
          </tbody>
        </table>
        </div>

        {/* FINAL CONCLUDING SECTION: WORKER DECLARATION & UNDERTAKING */}
        <div className="print-section-group">
        <div className="print-section-bar" style={{
          backgroundColor: '#0F172A',
          color: '#FFFFFF',
          padding: '0.28rem 0.55rem',
          fontWeight: 800,
          fontSize: '0.8rem',
          marginBottom: '0.3rem',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center'
        }}>
          <span>{copy.declBar}</span>
          <span style={{ fontSize: '0.68rem', fontWeight: 600, color: '#FCA5A5' }}>{copy.declBadge}</span>
        </div>

        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.71rem', border: '1px solid #CBD5E0' }}>
          <tbody>
            <tr>
              <td style={{ padding: '0.4rem 0.55rem', border: '1px solid #CBD5E0', backgroundColor: '#F8FAFC', lineHeight: 1.35 }}>
                <div>
                  <strong style={{ color: '#0F172A' }}>{copy.declBar}:</strong><br />
                  {copy.safetyLines.map((line, i) => (
                    <div key={`saf-${i}`} style={{ marginTop: i > 0 ? '0.2rem' : '0.1rem' }}>{line}</div>
                  ))}
                  <div style={{
                    marginTop: '0.3rem',
                    padding: '0.3rem 0.45rem',
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #CBD5E0',
                    borderRadius: '4px'
                  }}>
                    <strong style={{ color: '#1E3A8A' }}>DATA, AADHAAR &amp; SOFTWARE CONSENT:</strong>
                    {copy.consentLines.map((line, i) => (
                      <div key={`con-${i}`} style={{ marginTop: '0.1rem', color: '#0F172A' }}>{line}</div>
                    ))}
                  </div>
                </div>
                <div style={{ marginTop: '0.45rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '0.3rem', borderTop: '1px dashed #CBD5E0' }}>
                  <div><strong>{copy.sigLabel}</strong> ___________________________</div>
                  <div><strong>{copy.dateLabel}</strong> {new Date().toLocaleDateString('en-GB')}</div>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        </div>

        {/* Document Footer */}
        <div style={{
          marginTop: '0.45rem',
          borderTop: '1px solid #E2E8F0',
          paddingTop: '0.25rem',
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: '0.66rem',
          color: '#64748B'
        }}>
          <span>Form Version: LME-EHS-WIF-2026-V2</span>
          <span>Confidential • Internal Human Resources &amp; Security Operations</span>
          <span>Page 1 of 1</span>
        </div>
      </div>

      <WorkerPhotoLightbox
        isOpen={showPhotoLightbox}
        onClose={() => setShowPhotoLightbox(false)}
        photo={workerPhoto}
        worker={worker}
      />
    </div>
  );
};
