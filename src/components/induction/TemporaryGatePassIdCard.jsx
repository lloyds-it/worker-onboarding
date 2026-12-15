import React, { useState, useMemo, useEffect } from 'react';
import { 
  Printer, 
  ArrowLeft, 
  CreditCard, 
  RotateCw, 
  Layers, 
  Sparkles, 
  FileText, 
  Calendar, 
  MapPin, 
  Briefcase, 
  User, 
  Phone, 
  Camera, 
  Check, 
  Edit3,
  Users,
  Search,
  CheckSquare,
  Square
} from 'lucide-react';
import { useWorkers } from '../../context/WorkerContext';
import { useAuth } from '../../context/AuthContext';
import { SearchableSelect } from '../common/SearchableSelect';
import { WorkerPhotoUpload } from '../common/WorkerPhotoUpload';
import { WorkerPhotoLightbox } from '../common/WorkerPhotoLightbox';
import { WorkerQrCode } from '../common/WorkerQrCode';
import { ModalDialog } from '../common/ModalDialog';
import { CWMS_CATEGORIES, CWMS_DIVISIONS } from '../../types/cwmsMasters';
import { STAGES } from '../../types/constants';
import { hasWorkerPhoto } from '../../services/validationService';
import { getWorkerMissingDetails } from '../../services/validationService';
import { doesWorkerMatchSearch, buildWorkerSearchKeywords } from '../../services/workerSearchUtils';

const toUpperSafe = (val, fallback = '') => String(val || fallback).trim().toUpperCase();

const getMergedDivisions = (dropdownMasters = {}) => {
  const map = new Map();
  CWMS_DIVISIONS.forEach(d => {
    if (d?.value) map.set(String(d.value).trim(), d);
  });
  if (Array.isArray(dropdownMasters?.cwmsDivisions)) {
    dropdownMasters.cwmsDivisions.forEach(d => {
      if (d?.value) map.set(String(d.value).trim(), d);
    });
  }
  return Array.from(map.values());
};

const resolveWorkerDivisionName = (targetWorker, dropdownMasters = {}) => {
  const hrData = targetWorker?.hr || {};
  const cwmsData = targetWorker?.cwms || {};
  const rawDiv = String(cwmsData.divisionCode || hrData.divisionCode || '').trim();
  const explicitLabel = String(cwmsData.divisionLabel || hrData.divisionLabel || '').trim();
  const divisionList = getMergedDivisions(dropdownMasters);

  if (rawDiv) {
    const cleanCode = rawDiv.split(/[—-]/)[0].trim();
    const byCode = divisionList.find(d => String(d.value).trim() === rawDiv || String(d.value).trim() === cleanCode);
    if (byCode?.label) return toUpperSafe(byCode.label);
    const byLabel = divisionList.find(d => String(d.label || '').trim().toUpperCase() === rawDiv.toUpperCase());
    if (byLabel?.label) return toUpperSafe(byLabel.label);
    return toUpperSafe(explicitLabel || rawDiv);
  }
  return toUpperSafe(explicitLabel || '');
};

const resolveWorkerDivisionWorkLocation = (targetWorker, dropdownMasters = {}) => {
  const hrData = targetWorker?.hr || {};
  if (hrData.workingLocationCustom && String(hrData.workingLocation || '').trim()) {
    return toUpperSafe(hrData.workingLocation);
  }
  const divisionLabel = resolveWorkerDivisionName(targetWorker, dropdownMasters);
  if (divisionLabel) {
    return divisionLabel;
  }
  return toUpperSafe(hrData.workingLocation || hrData.locationName || 'LLOYDS METALS AND ENERGY LIMITED HEDRI');
};

const resolveWorkerBedDisplay = (targetWorker) => {
  const camp = targetWorker?.camp || {};
  const bed = String(camp.bedNumber || '').trim();
  const room = String(camp.roomNumber || '').trim();
  const block = String(camp.blockNumber || '').trim();
  const campName = String(camp.campName || '').trim();
  if (!bed && !room && !campName) return '';
  return toUpperSafe([bed, room ? `RM ${room}` : '', block, campName].filter(Boolean).join(' • '));
};

const DEFAULT_ID_CARD_ADDRESS = 'LLOYDS METALS AND ENERGY LIMITED HEDRI';

const resolveWorkerDefaultIdCardAddress = (worker) => {
  const hrData = worker?.hr || {};
  const preferred = String(hrData.idCardAddress || hrData.address || '').trim();
  return toUpperSafe(preferred || DEFAULT_ID_CARD_ADDRESS);
};

const formatWorkerDob = (dob) => {
  if (!dob) return '';
  try {
    const parts = String(dob).split('-');
    if (parts.length === 3) {
      return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
  } catch { }
  return String(dob || '');
};

const extractAadharDigits = (idProofRef) => {
  const raw = String(idProofRef || '').replace(/\D/g, '');
  const digits = [];
  for (let i = 0; i < 12; i++) {
    digits.push(raw[i] || '');
  }
  return digits;
};

export const TemporaryGatePassIdCard = ({ initialWorker, initialBatchIds = [], onBack }) => {
  const { workers = [], dropdownMasters = {}, updateWorkerPhoto, ensureWorkerPhotos } = useWorkers();
  const { currentUser, users = [] } = useAuth();

  const issuingSignature = currentUser?.signature || users.find(u => u.role === 'ADMIN' || u.role === 'HR')?.signature || null;

  // Selected worker state
  const [selectedWorkerId, setSelectedWorkerId] = useState(() => {
    return initialWorker?.id || (workers.length > 0 ? workers[0].id : null);
  });

  // View modes: 'both' (side-by-side), 'batch' (multi-card print), 'flip' (3D flip card), 'front', 'back'
  const [viewMode, setViewMode] = useState(() => (
    Array.isArray(initialBatchIds) && initialBatchIds.length > 0 ? 'batch' : 'both'
  ));
  const [batchSelectedIds, setBatchSelectedIds] = useState(() => {
    if (Array.isArray(initialBatchIds) && initialBatchIds.length > 0) return initialBatchIds;
    return initialWorker?.id ? [initialWorker.id] : [];
  });
  const [batchSearch, setBatchSearch] = useState('');
  const [batchFilterMode, setBatchFilterMode] = useState('ALL');
  const [isFlipped, setIsFlipped] = useState(false);
  const [isBlankTemplate, setIsBlankTemplate] = useState(false);
  const [showPhotoModal, setShowPhotoModal] = useState(false);
  const [showPhotoLightbox, setShowPhotoLightbox] = useState(false);

  // Sync batch IDs when navigated from Worker Table selection
  useEffect(() => {
    if (Array.isArray(initialBatchIds) && initialBatchIds.length > 0) {
      setBatchSelectedIds(initialBatchIds);
      setViewMode('batch');
    }
  }, [initialBatchIds]);

  // Keep selectedWorkerId in sync with props/data changes
  useEffect(() => {
    if (initialWorker?.id) {
      setSelectedWorkerId(initialWorker.id);
    } else if (!selectedWorkerId && workers.length > 0) {
      setSelectedWorkerId(workers[0].id);
    }
  }, [initialWorker?.id, workers]);

  // Resolve active worker
  const currentWorker = useMemo(() => {
    if (selectedWorkerId && workers.length > 0) {
      const match = workers.find(w => w.id === selectedWorkerId);
      if (match) return match;
    }
    if (initialWorker) return initialWorker;
    if (workers.length > 0) return workers[0];
    return null;
  }, [workers, selectedWorkerId, initialWorker]);

  // Hydrate portrait for the currently displayed ID card
  useEffect(() => {
    if (!ensureWorkerPhotos || !currentWorker?.id) return;
    ensureWorkerPhotos([currentWorker.id]);
  }, [currentWorker?.id, ensureWorkerPhotos]);

  // Safe object references
  const hr = currentWorker?.hr || {};
  const workerPhoto = String(hr?.photo || currentWorker?.photo || '').trim();

  // Editable fields with default 3-month validity
  const defaultDates = useMemo(() => {
    const today = new Date();
    const targetMonthDate = new Date(today.getFullYear(), today.getMonth() + 3, 1);
    const maxDay = new Date(targetMonthDate.getFullYear(), targetMonthDate.getMonth() + 1, 0).getDate();
    const threeMonthsLater = new Date(
      targetMonthDate.getFullYear(),
      targetMonthDate.getMonth(),
      Math.min(today.getDate(), maxDay)
    );

    const formatDate = (d) => {
      const day = String(d.getDate()).padStart(2, '0');
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const year = d.getFullYear();
      return `${day}/${month}/${year}`;
    };

    return {
      validFrom: formatDate(today),
      validTo: formatDate(threeMonthsLater)
    };
  }, []);

  const [validFrom, setValidFrom] = useState(defaultDates.validFrom);
  const [validTo, setValidTo] = useState(defaultDates.validTo);
  const [companyName, setCompanyName] = useState('LLOYDS METALS AND ENERGY LIMITED HEDRI');
  const [workingLocation, setWorkingLocation] = useState(() => resolveWorkerDivisionWorkLocation(initialWorker, dropdownMasters));
  const [divisionText, setDivisionText] = useState(() => resolveWorkerDivisionName(initialWorker, dropdownMasters));
  const [bedNumberText, setBedNumberText] = useState(() => resolveWorkerBedDisplay(initialWorker));
  const [activity, setActivity] = useState('Welding & Structural Fabrication');
  const [customAddress, setCustomAddress] = useState(() => resolveWorkerDefaultIdCardAddress(initialWorker));

  // Synchronize division-mapped working location, division, bed number, activity, address when worker changes
  const currentWorkerDivisionCode = String(currentWorker?.cwms?.divisionCode || currentWorker?.hr?.divisionCode || '').trim();
  const currentWorkerBedKey = `${currentWorker?.camp?.campName || ''}|${currentWorker?.camp?.blockNumber || ''}|${currentWorker?.camp?.roomNumber || ''}|${currentWorker?.camp?.bedNumber || ''}`;
  useEffect(() => {
    if (currentWorker?.hr) {
      setWorkingLocation(resolveWorkerDivisionWorkLocation(currentWorker, dropdownMasters));
      setDivisionText(resolveWorkerDivisionName(currentWorker, dropdownMasters));
      setBedNumberText(resolveWorkerBedDisplay(currentWorker));
      setActivity(toUpperSafe(currentWorker.hr.activity || currentWorker.hr.trade || 'WELDING & STRUCTURAL FABRICATION'));
      setCustomAddress(resolveWorkerDefaultIdCardAddress(currentWorker));
    }
  }, [currentWorker?.id, currentWorkerDivisionCode, currentWorkerBedKey, currentWorker?.hr?.address, currentWorker?.hr?.idCardAddress, dropdownMasters]);

  // When worker selection dropdown changes
  const handleWorkerChange = (e) => {
    const newId = e.target.value;
    setSelectedWorkerId(newId);
    const worker = workers.find(w => w.id === newId);
    if (worker?.hr) {
      setWorkingLocation(resolveWorkerDivisionWorkLocation(worker, dropdownMasters));
      setDivisionText(resolveWorkerDivisionName(worker, dropdownMasters));
      setBedNumberText(resolveWorkerBedDisplay(worker));
      setActivity(toUpperSafe(worker.hr.activity || worker.hr.trade || 'WELDING & STRUCTURAL FABRICATION'));
      setCustomAddress(resolveWorkerDefaultIdCardAddress(worker));
    }
  };

  // Filtered list for Batch Print Multiple selector
  const batchCandidatePool = useMemo(() => {
    const q = batchSearch.trim().toLowerCase();
    return workers.filter(w => {
      if (batchFilterMode === 'COMPLETED' && w.stage !== STAGES.COMPLETED) return false;
      if (batchFilterMode === 'WITH_PHOTO' && !hasWorkerPhoto(w)) return false;
      if (!q) return true;
      const divLoc = resolveWorkerDivisionWorkLocation(w, dropdownMasters);
      return doesWorkerMatchSearch(w, q) || divLoc.toLowerCase().includes(q);
    });
  }, [workers, batchSearch, batchFilterMode, dropdownMasters]);

  const batchWorkersToRender = useMemo(() => {
    if (batchSelectedIds.length === 0) return [];
    const byId = new Map(workers.map(w => [w.id, w]));
    return batchSelectedIds.map(id => byId.get(id)).filter(Boolean);
  }, [workers, batchSelectedIds]);

  // Hydrate portraits for selected batch cards and the visible batch picker rows
  useEffect(() => {
    if (!ensureWorkerPhotos) return;
    const idsToHydrate = [
      ...batchSelectedIds,
      ...batchCandidatePool.slice(0, 120).map((w) => w.id)
    ];
    if (idsToHydrate.length > 0) {
      ensureWorkerPhotos(idsToHydrate);
    }
  }, [batchSelectedIds, batchCandidatePool, ensureWorkerPhotos]);

  const toggleBatchWorkerId = (workerId) => {
    setBatchSelectedIds(prev => (
      prev.includes(workerId) ? prev.filter(id => id !== workerId) : [...prev, workerId]
    ));
  };

  const selectAllFilteredBatch = () => {
    const visibleIds = batchCandidatePool.map(w => w.id);
    setBatchSelectedIds(prev => Array.from(new Set([...prev, ...visibleIds])));
  };

  const clearBatchSelection = () => {
    setBatchSelectedIds([]);
  };

  const getWorkerCardFields = (targetWorker, useLiveSingleState = true) => {
    const tHr = targetWorker?.hr || {};
    const tMed = targetWorker?.medical || {};
    const photo = String(tHr?.photo || targetWorker?.photo || '').trim();
    const catLabel = 'SKILLED';
    const catDisplay = 'SKILLED';

    const resolvedDivision = useLiveSingleState
      ? toUpperSafe(divisionText || resolveWorkerDivisionName(targetWorker, dropdownMasters))
      : resolveWorkerDivisionName(targetWorker, dropdownMasters);

    const resolvedWorkLocation = useLiveSingleState
      ? toUpperSafe(workingLocation || resolveWorkerDivisionWorkLocation(targetWorker, dropdownMasters))
      : resolveWorkerDivisionWorkLocation(targetWorker, dropdownMasters);

    const resolvedBedDisplay = useLiveSingleState
      ? toUpperSafe(bedNumberText || resolveWorkerBedDisplay(targetWorker))
      : resolveWorkerBedDisplay(targetWorker);

    const resolvedActivity = useLiveSingleState
      ? toUpperSafe(activity || tHr.activity || tHr.trade || 'WELDING & STRUCTURAL FABRICATION')
      : toUpperSafe(tHr.activity || tHr.trade || 'WELDING & STRUCTURAL FABRICATION');

    const resolvedAddress = useLiveSingleState
      ? toUpperSafe(customAddress || resolveWorkerDefaultIdCardAddress(targetWorker))
      : resolveWorkerDefaultIdCardAddress(targetWorker);

    return {
      hr: tHr,
      medical: tMed,
      photo,
      companyDisplay: toUpperSafe(companyName || 'LLOYDS METALS AND ENERGY LIMITED HEDRI'),
      divisionDisplay: resolvedDivision,
      workingLocationDisplay: resolvedWorkLocation,
      bedDisplay: resolvedBedDisplay,
      activityDisplay: resolvedActivity,
      addressDisplay: resolvedAddress,
      categoryLabel: catLabel,
      categoryDisplay: catDisplay,
      aadharDigits: extractAadharDigits(tHr?.idProofRef),
      formattedDob: formatWorkerDob(tHr?.dob)
    };
  };

  const handlePrint = () => {
    window.print();
  };

  // Fallback view if no candidate is available
  if (!currentWorker && viewMode !== 'batch') {
    return (
      <div style={{ padding: '3rem', textAlign: 'center', backgroundColor: 'var(--bg-surface)', borderRadius: '12px', border: '1px solid var(--border-medium)' }}>
        <h3 style={{ fontSize: '1.2rem', fontWeight: 800, marginBottom: '0.75rem', color: 'var(--text-primary)' }}>
          No Worker Selected
        </h3>
        <p style={{ color: 'var(--text-muted)', marginBottom: '1.5rem', fontSize: '0.9rem' }}>
          Please select a worker from the Master Pipeline Roster to generate an ID Card.
        </p>
        <button className="btn btn-primary" onClick={onBack}>
          <ArrowLeft size={16} />
          <span>Return to Roster Table</span>
        </button>
      </div>
    );
  }

  // ==========================================
  // RENDER CARD FRONT (SHARED FOR SINGLE & BATCH)
  // ==========================================
  const renderCardFrontFor = (targetWorker, useLiveSingleState = true) => {
    const f = getWorkerCardFields(targetWorker, useLiveSingleState);
    return (
    <div className="id-card-face id-card-front">
      {/* Top Header */}
      <div className="id-card-header">
        <h2 className="id-card-title-red">TEMPORARY GATE PASS</h2>
        <div className="id-card-subtitle-working">Working at</div>
        <div className="id-card-company-name">{f.companyDisplay}</div>
      </div>

      {/* Worker Photo Frame */}
      <div className="id-photo-container">
        <div 
          className="id-photo-box"
          onClick={() => {
            if (targetWorker?.id) setSelectedWorkerId(targetWorker.id);
            if (!isBlankTemplate && f.photo) {
              setShowPhotoLightbox(true);
            } else {
              setShowPhotoModal(true);
            }
          }}
          style={{ cursor: !isBlankTemplate && f.photo ? 'zoom-in' : 'pointer' }}
          title={!isBlankTemplate && f.photo ? "Click to view larger photo, download by Worker ID, or change photo" : "Click to upload worker photo"}
        >
          {!isBlankTemplate && f.photo ? (
            <img src={f.photo} alt={f.hr?.fullName || 'Worker'} className="id-worker-img" />
          ) : (
            <div className="id-photo-placeholder">
              {/* Blue pen dot in center matching Image 2 */}
              <div className="id-photo-blue-dot" />
            </div>
          )}
        </div>
      </div>

      {/* Form Fields with Underlined Lines */}
      <div className="id-fields-list">
        {/* Employee ID */}
        <div className="id-field-row">
          <span className="id-field-label id-front-label">
            <span>Employee ID</span>
            <span>:</span>
          </span>
          <span className="id-field-line">
            {!isBlankTemplate ? toUpperSafe(targetWorker?.assignedWorkerId || targetWorker?.id || '') : ''}
          </span>
        </div>

        {/* Valid From ... To: ... */}
        <div className="id-field-row">
          <span className="id-field-label id-front-label">
            <span>Valid From</span>
            <span>:</span>
          </span>
          <span className="id-field-line id-line-short">
            {!isBlankTemplate ? toUpperSafe(validFrom) : ''}
          </span>
          <span className="id-field-label id-label-inline">To:</span>
          <span className="id-field-line id-line-short">
            {!isBlankTemplate ? toUpperSafe(validTo) : ''}
          </span>
        </div>

        {/* Name */}
        <div className="id-field-row">
          <span className="id-field-label id-front-label">
            <span>Name</span>
            <span>:</span>
          </span>
          <span className="id-field-line">
            {!isBlankTemplate ? toUpperSafe(f.hr?.fullName || '') : ''}
          </span>
        </div>

        {/* Contractor */}
        <div className="id-field-row">
          <span className="id-field-label id-front-label">
            <span>Contractor</span>
            <span>:</span>
          </span>
          <span className="id-field-line">
            {!isBlankTemplate ? toUpperSafe(f.hr?.contractorName || '') : ''}
          </span>
        </div>

        {/* Designation */}
        <div className="id-field-row">
          <span className="id-field-label id-front-label">
            <span>Designation</span>
            <span>:</span>
          </span>
          <span className="id-field-line">
            {!isBlankTemplate ? toUpperSafe(f.hr?.trade || 'WORKER') : ''}
          </span>
        </div>

        {/* Blood Group */}
        <div className="id-field-row">
          <span className="id-field-label id-front-label">
            <span>Blood Group</span>
            <span>:</span>
          </span>
          <span className="id-field-line">
            {!isBlankTemplate ? toUpperSafe(f.medical?.bloodGroup || 'B+') : ''}
          </span>
        </div>

        {/* Date of Birth */}
        <div className="id-field-row">
          <span className="id-field-label id-front-label">
            <span>Date of Birth</span>
            <span>:</span>
          </span>
          <span className="id-field-line">
            {!isBlankTemplate ? f.formattedDob : ''}
          </span>
        </div>
      </div>

      {/* Footer: Issuing Authority */}
      <div className="id-card-footer" style={{ position: 'relative' }}>
        {issuingSignature && (
          <img 
            src={issuingSignature} 
            alt="Issuing Signature" 
            style={{
              position: 'absolute',
              bottom: '12px',
              right: '6px',
              maxHeight: '26px',
              maxWidth: '85px',
              objectFit: 'contain',
              opacity: 0.95,
              pointerEvents: 'none'
            }}
          />
        )}
        <div className="id-issuing-red">Issuing Authority</div>
        <div className="id-issuing-company">{f.companyDisplay}</div>
      </div>
    </div>
    );
  };

  // =========================================
  // RENDER CARD BACK (SHARED FOR SINGLE & BATCH)
  // =========================================
  const renderCardBackFor = (targetWorker, useLiveSingleState = true) => {
    const f = getWorkerCardFields(targetWorker, useLiveSingleState);
    return (
    <div className="id-card-face id-card-back">
      {/* Top Row: Aadhar No. with 12 Square Boxes */}
      <div className="id-aadhar-row">
        <span className="id-field-label id-aadhar-label">Aadhar No. :</span>
        <div className="id-aadhar-grid">
          {f.aadharDigits.map((digit, idx) => (
            <div key={idx} className="id-aadhar-box">
              {!isBlankTemplate ? digit : ''}
            </div>
          ))}
        </div>
      </div>

      {/* Address with wrapped lines */}
      <div className="id-address-section">
        <div className="id-address-first-row">
          <span className="id-field-label id-address-label">Address. :</span>
          <span className="id-field-line id-address-first-line">
            {!isBlankTemplate ? f.addressDisplay : ''}
          </span>
        </div>
        {isBlankTemplate && (
          <>
            <div className="id-address-line" />
            <div className="id-address-line" />
            <div className="id-address-line" />
            <div className="id-address-line" />
          </>
        )}
      </div>

      {/* Contact No. */}
      <div className="id-field-row id-back-row">
        <span className="id-field-label id-back-label">Contact No. :</span>
        <span className="id-field-line">
          {!isBlankTemplate ? (f.hr?.mobileNumber || '') : ''}
        </span>
      </div>

      {/* Division (Resolved from Division Master) */}
      <div className="id-field-row id-back-row">
        <span className="id-field-label id-back-label">Division :</span>
        <span className="id-field-line">
          {!isBlankTemplate ? f.divisionDisplay : ''}
        </span>
      </div>

      {/* Working Location (Resolved from Division Master) */}
      <div className="id-field-row id-back-row">
        <span className="id-field-label id-back-label">Working Location:</span>
        <span className="id-field-line">
          {!isBlankTemplate ? f.workingLocationDisplay : ''}
        </span>
      </div>

      {/* Activity */}
      <div className="id-field-row id-back-row">
        <span className="id-field-label id-back-label">Activity :</span>
        <span className="id-field-line">
          {!isBlankTemplate ? f.activityDisplay : ''}
        </span>
      </div>

      {/* Emergency Contact No. */}
      <div className="id-field-row id-back-row">
        <span className="id-field-label id-back-label">Emergency Contact No. :</span>
        <span className="id-field-line">
          {!isBlankTemplate ? (f.hr?.emergencyMobile || '') : ''}
        </span>
      </div>

      {/* Category (Always SKILLED) */}
      <div className="id-field-row id-back-row">
        <span className="id-field-label id-back-label">Category :</span>
        <span className="id-field-line">
          {!isBlankTemplate ? f.categoryDisplay : ''}
        </span>
      </div>

      {/* Camp Bed Number */}
      <div className="id-field-row id-back-row">
        <span className="id-field-label id-back-label">Bed No. :</span>
        <span className="id-field-line">
          {!isBlankTemplate ? f.bedDisplay : ''}
        </span>
      </div>

      {/* Bottom QR Code & Disclaimer Note */}
      <div className="id-back-qr-footer">
        {!isBlankTemplate && targetWorker && (
          <div className="id-back-qr-box">
            <WorkerQrCode
              worker={targetWorker}
              extraMeta={{
                validFrom,
                validTo,
                categoryLabel: f.categoryLabel,
                companyName: f.companyDisplay,
                division: f.divisionDisplay,
                workingLocation: f.workingLocationDisplay,
                bedNumber: f.bedDisplay,
                activity: f.activityDisplay,
                address: f.addressDisplay
              }}
              size={114}
              showCaption={false}
              frameless={true}
            />
          </div>
        )}
        <div className="id-back-disclaimer">
          *The Temporary Gatepass is valid inside LMEL Premises Only.
        </div>
      </div>
    </div>
    );
  };

  const renderCardFront = () => renderCardFrontFor(currentWorker, true);
  const renderCardBack = () => renderCardBackFor(currentWorker, true);

  return (
    <div>
      {/* Top Action Toolbar (Hidden during printing) */}
      <div className="no-print" style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '1rem',
        marginBottom: '1.5rem',
        paddingBottom: '1rem',
        borderBottom: '1px solid var(--border-light)'
      }}>
        {/* Left: Back & Worker Selector */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <button className="btn btn-secondary" onClick={onBack} style={{ padding: '0.45rem 0.85rem' }}>
            <ArrowLeft size={16} />
            <span>Back to Workspace</span>
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', flex: '1 1 220px' }}>
            <label htmlFor="worker-picker-idcard" style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-muted)' }}>
              Select Worker:
            </label>
            <SearchableSelect
              id="worker-picker-idcard"
              className="form-select"
              style={{ padding: '0.4rem 0.75rem', fontSize: '0.85rem', width: 'min(100%, 260px)' }}
              value={selectedWorkerId || ''}
              onChange={handleWorkerChange}
              searchPlaceholder="Search by Employee ID, previous ID, or name..."
            >
              {workers.map(w => {
                const wComp = getWorkerMissingDetails(w);
                return (
                  <option key={w.id} value={w.id} data-keywords={buildWorkerSearchKeywords(w)}>
                    {w.hr?.fullName || w.id} ({w.assignedWorkerId || w.id}) {wComp.isComplete ? '✔ (Complete)' : `⚠️ (${wComp.totalMissing} missing)`}
                  </option>
                );
              })}
            </SearchableSelect>
          </div>
        </div>

        {/* Center: View Switcher */}
        <div style={{
          display: 'flex',
          flexWrap: 'wrap',
          backgroundColor: 'var(--bg-surface)',
          padding: '0.25rem',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--border-medium)',
          gap: '0.25rem'
        }}>
          <button
            type="button"
            className={`btn ${viewMode === 'both' ? 'btn-primary' : 'btn-secondary'}`}
            style={{ padding: '0.35rem 0.7rem', fontSize: '0.75rem' }}
            onClick={() => setViewMode('both')}
            title="Side-by-side Front & Back for dual printing"
          >
            <Layers size={14} />
            <span>Dual Sheet View</span>
          </button>

          <button
            type="button"
            id="btn-idcard-mode-batch"
            className={`btn ${viewMode === 'batch' ? 'btn-primary' : 'btn-secondary'}`}
            style={{ padding: '0.35rem 0.7rem', fontSize: '0.75rem' }}
            onClick={() => {
              if (batchSelectedIds.length === 0 && currentWorker?.id) {
                setBatchSelectedIds([currentWorker.id]);
              }
              setViewMode('batch');
            }}
            title="Select and print multiple Gate Pass ID Cards at once"
          >
            <Users size={14} />
            <span>Batch Print ({batchSelectedIds.length})</span>
          </button>

          <button
            type="button"
            className={`btn ${viewMode === 'flip' ? 'btn-primary' : 'btn-secondary'}`}
            style={{ padding: '0.35rem 0.7rem', fontSize: '0.75rem' }}
            onClick={() => setViewMode('flip')}
            title="3D interactive flippable badge"
          >
            <RotateCw size={14} />
            <span>3D Flip Badge</span>
          </button>

          <button
            type="button"
            className={`btn ${viewMode === 'front' ? 'btn-primary' : 'btn-secondary'}`}
            style={{ padding: '0.35rem 0.7rem', fontSize: '0.75rem' }}
            onClick={() => setViewMode('front')}
          >
            <span>Front</span>
          </button>

          <button
            type="button"
            className={`btn ${viewMode === 'back' ? 'btn-primary' : 'btn-secondary'}`}
            style={{ padding: '0.35rem 0.7rem', fontSize: '0.75rem' }}
            onClick={() => setViewMode('back')}
          >
            <span>Back</span>
          </button>
        </div>

        {/* Right: Blank Template Toggle & Print Action */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`btn ${isBlankTemplate ? 'btn-warning' : 'btn-secondary'}`}
            style={{ padding: '0.45rem 0.8rem', fontSize: '0.8rem' }}
            onClick={() => setIsBlankTemplate(!isBlankTemplate)}
            title="Toggle blank pre-printed template matching physical paper sample"
          >
            <FileText size={14} />
            <span>{isBlankTemplate ? 'Blank Form Mode (Active)' : 'Print Blank Template'}</span>
          </button>

          <button
            type="button"
            id="btn-print-gate-pass"
            className="btn btn-primary"
            disabled={viewMode === 'batch' && batchWorkersToRender.length === 0}
            style={{ padding: '0.45rem 1.1rem', display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 700 }}
            onClick={handlePrint}
          >
            <Printer size={16} />
            <span>
              {viewMode === 'batch'
                ? `Print ${batchWorkersToRender.length} ID Card${batchWorkersToRender.length === 1 ? '' : 's'}`
                : 'Print Official ID Card'}
            </span>
          </button>
        </div>
      </div>

      {/* Content Layout: Options Drawer + Displayed Cards */}
      <div className="responsive-split-grid id-print-split-grid" style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(280px, 320px) 1fr',
        gap: '2rem',
        alignItems: 'start'
      }}>
        {/* Left Side: On-the-Fly Adjustments Panel (Hidden in print) */}
        <div className="no-print" style={{
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-light)',
          borderRadius: 'var(--radius-lg)',
          padding: '1.25rem',
          boxShadow: 'var(--shadow-sm)',
          boxSizing: 'border-box'
        }}>
          <h3 style={{ fontSize: '0.95rem', fontWeight: 800, color: 'var(--text-primary)', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <Edit3 size={16} color="var(--brand-primary)" />
            <span>Card Print Specifications</span>
          </h3>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            {/* Worker Photo Quick Action */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              padding: '0.65rem',
              backgroundColor: 'var(--bg-surface-subtle)',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-medium)',
              boxSizing: 'border-box'
            }}>
              <div
                onClick={() => {
                  if (workerPhoto) setShowPhotoLightbox(true);
                  else setShowPhotoModal(true);
                }}
                title={workerPhoto ? "Click to view larger photo or download by Worker ID" : "Click to upload worker photo"}
                style={{
                  width: '44px',
                  height: '48px',
                  border: '1px solid #333',
                  backgroundColor: '#FFF',
                  overflow: 'hidden',
                  borderRadius: '3px',
                  flexShrink: 0,
                  cursor: workerPhoto ? 'zoom-in' : 'pointer'
                }}
              >
                {workerPhoto ? (
                  <img src={workerPhoto} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: '#94A3B8' }}>
                    <User size={20} />
                  </div>
                )}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {hr?.fullName || 'Worker'}
                </div>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.2rem 0.5rem', fontSize: '0.72rem', marginTop: '0.25rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                  onClick={() => setShowPhotoModal(true)}
                >
                  <Camera size={12} />
                  <span>{workerPhoto ? 'Change / Crop Photo' : 'Upload / Take Photo'}</span>
                </button>
              </div>
            </div>

            {/* Validity Dates */}
            <div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
                <div className="form-group" style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: '0.725rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
                    Valid From
                  </label>
                  <input
                    type="text"
                    className="form-input"
                    style={{ width: '100%', boxSizing: 'border-box', display: 'block', padding: '0.42rem 0.55rem', fontSize: '0.8rem' }}
                    value={validFrom}
                    onChange={(e) => setValidFrom(e.target.value)}
                    placeholder="DD/MM/YYYY"
                  />
                </div>
                <div className="form-group" style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: '0.725rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
                    Valid To (3 Months)
                  </label>
                  <input
                    type="text"
                    className="form-input"
                    style={{ width: '100%', boxSizing: 'border-box', display: 'block', padding: '0.42rem 0.55rem', fontSize: '0.8rem' }}
                    value={validTo}
                    onChange={(e) => setValidTo(e.target.value)}
                    placeholder="DD/MM/YYYY"
                  />
                </div>
              </div>
            </div>

            {/* Issuing Company / Unit */}
            <div className="form-group" style={{ width: '100%' }}>
              <label style={{ display: 'block', fontSize: '0.725rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
                Company / Unit (Front of Card)
              </label>
              <input
                type="text"
                className="form-input"
                style={{ width: '100%', boxSizing: 'border-box', display: 'block', padding: '0.42rem 0.55rem', fontSize: '0.8rem', textTransform: 'uppercase' }}
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value.toUpperCase())}
                placeholder="LLOYDS METALS AND ENERGY LIMITED HEDRI"
              />
              <div style={{ display: 'flex', gap: '0.35rem', marginTop: '0.3rem' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.15rem 0.45rem', fontSize: '0.68rem' }}
                  onClick={() => setCompanyName('LLOYDS METALS AND ENERGY LIMITED HEDRI')}
                >
                  Hedri Unit
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.15rem 0.45rem', fontSize: '0.68rem' }}
                  onClick={() => setCompanyName('LLOYDS METALS & ENERGY LTD., KONSARI')}
                >
                  Konsari Unit
                </button>
              </div>
            </div>

            {/* Working Location (Auto-filled from Division) */}
            <div className="form-group" style={{ width: '100%' }}>
              <label style={{ display: 'block', fontSize: '0.725rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
                Working Location (From Division)
              </label>
              <input
                type="text"
                className="form-input"
                style={{ width: '100%', boxSizing: 'border-box', display: 'block', padding: '0.42rem 0.55rem', fontSize: '0.8rem', textTransform: 'uppercase' }}
                value={workingLocation}
                onChange={(e) => setWorkingLocation(e.target.value.toUpperCase())}
                placeholder="DIVISION / WORK LOCATION"
              />
              <div style={{ display: 'flex', gap: '0.35rem', marginTop: '0.3rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.15rem 0.45rem', fontSize: '0.68rem' }}
                  onClick={() => setWorkingLocation(resolveWorkerDivisionWorkLocation(currentWorker, dropdownMasters))}
                >
                  Use Division
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.15rem 0.45rem', fontSize: '0.68rem' }}
                  onClick={() => setWorkingLocation('LLOYDS METALS AND ENERGY LIMITED HEDRI')}
                >
                  Hedri Unit
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.15rem 0.45rem', fontSize: '0.68rem' }}
                  onClick={() => setWorkingLocation('HEDRI PLANT SITE')}
                >
                  Hedri Site
                </button>
              </div>
            </div>

            {/* Division & Bed Number (Back of Card) */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
              <div className="form-group" style={{ minWidth: 0 }}>
                <label style={{ display: 'block', fontSize: '0.725rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
                  Division (Back of Card)
                </label>
                <input
                  id="idcard-division-input"
                  type="text"
                  className="form-input"
                  style={{ width: '100%', boxSizing: 'border-box', display: 'block', padding: '0.42rem 0.55rem', fontSize: '0.8rem', textTransform: 'uppercase' }}
                  value={divisionText}
                  onChange={(e) => setDivisionText(e.target.value.toUpperCase())}
                  placeholder="AUTO FROM DIVISION"
                />
              </div>
              <div className="form-group" style={{ minWidth: 0 }}>
                <label style={{ display: 'block', fontSize: '0.725rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
                  Bed No. (Camp Allocation)
                </label>
                <input
                  id="idcard-bed-input"
                  type="text"
                  className="form-input"
                  style={{ width: '100%', boxSizing: 'border-box', display: 'block', padding: '0.42rem 0.55rem', fontSize: '0.8rem', textTransform: 'uppercase' }}
                  value={bedNumberText}
                  onChange={(e) => setBedNumberText(e.target.value.toUpperCase())}
                  placeholder="BED / ROOM / CAMP"
                />
              </div>
            </div>

            {/* Activity */}
            <div className="form-group" style={{ width: '100%' }}>
              <label style={{ display: 'block', fontSize: '0.725rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
                Activity / Work Task
              </label>
              <input
                type="text"
                className="form-input"
                style={{ width: '100%', boxSizing: 'border-box', display: 'block', padding: '0.42rem 0.55rem', fontSize: '0.8rem', textTransform: 'uppercase' }}
                value={activity}
                onChange={(e) => setActivity(e.target.value.toUpperCase())}
                placeholder="WELDING & STRUCTURAL FABRICATION"
              />
            </div>

            {/* Address (Back of Card) */}
            <div className="form-group" style={{ width: '100%' }}>
              <label style={{ display: 'block', fontSize: '0.725rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
                Address. : (Back of Card)
              </label>
              <textarea
                className="form-input"
                style={{ width: '100%', boxSizing: 'border-box', display: 'block', padding: '0.45rem 0.55rem', fontSize: '0.8rem', minHeight: '65px', resize: 'vertical', lineHeight: 1.45, textTransform: 'uppercase' }}
                value={customAddress}
                onChange={(e) => setCustomAddress(e.target.value.toUpperCase())}
                placeholder="LLOYDS METALS AND ENERGY LIMITED HEDRI"
              />
              <div style={{ display: 'flex', gap: '0.35rem', marginTop: '0.3rem' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.15rem 0.45rem', fontSize: '0.68rem' }}
                  onClick={() => setCustomAddress('LLOYDS METALS AND ENERGY LIMITED HEDRI')}
                >
                  Hedri Address
                </button>
                {hr?.address && hr.address !== 'LLOYDS METALS AND ENERGY LIMITED HEDRI' && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ padding: '0.15rem 0.45rem', fontSize: '0.68rem' }}
                    onClick={() => setCustomAddress(toUpperSafe(hr.address))}
                  >
                    Worker Home Addr
                  </button>
                )}
              </div>
            </div>

            <div style={{
              fontSize: '0.725rem',
              color: 'var(--text-muted)',
              lineHeight: 1.4,
              borderTop: '1px solid var(--border-light)',
              paddingTop: '0.65rem'
            }}>
              💡 <strong>Print Tip:</strong> When using Chrome / Edge Print Dialog, set Scale to <strong>100%</strong> and select <strong>Print Background Graphics</strong> for authentic card paper output.
            </div>
          </div>
        </div>

        {/* Right Side: The Rendered Gate Pass ID Cards */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%', minWidth: 0 }}>
          {/* VIEW MODE: BATCH MULTI-CARD PRINT */}
          {viewMode === 'batch' && (
            <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '1.25rem', alignItems: 'center' }}>
              <div
                className="no-print"
                style={{
                  width: '100%',
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border-light)',
                  borderRadius: 'var(--radius-lg)',
                  padding: '1rem 1.15rem',
                  boxShadow: 'var(--shadow-sm)'
                }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', marginBottom: '0.75rem' }}>
                  <div>
                    <h4 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                      Multi-Card Batch Print Queue ({batchWorkersToRender.length} Selected)
                    </h4>
                    <p style={{ margin: '0.15rem 0 0', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      Select multiple workers below to print Front &amp; Back ID cards together (2 dual cards per A4 page).
                    </p>
                  </div>
                  <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-secondary" style={{ padding: '0.32rem 0.65rem', fontSize: '0.74rem' }} onClick={selectAllFilteredBatch}>
                      <CheckSquare size={13} />
                      <span>Select Filtered ({batchCandidatePool.length})</span>
                    </button>
                    <button type="button" className="btn btn-secondary" style={{ padding: '0.32rem 0.65rem', fontSize: '0.74rem' }} onClick={clearBatchSelection}>
                      <Square size={13} />
                      <span>Clear Selection</span>
                    </button>
                  </div>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
                  <div style={{ position: 'relative', flex: '1 1 220px' }}>
                    <Search size={14} style={{ position: 'absolute', left: '0.65rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                    <input
                      id="idcard-batch-search"
                      type="text"
                      className="form-input"
                      style={{ width: '100%', padding: '0.38rem 0.65rem 0.38rem 2rem', fontSize: '0.78rem', textTransform: 'uppercase' }}
                      placeholder="Filter workers by Name, Emp ID, Contractor, Division..."
                      value={batchSearch}
                      onChange={(e) => setBatchSearch(e.target.value.toUpperCase())}
                    />
                  </div>
                  {[
                    { id: 'ALL', label: `All (${workers.length})` },
                    { id: 'WITH_PHOTO', label: 'With Photo' },
                    { id: 'COMPLETED', label: 'Completed' }
                  ].map(tab => (
                    <button
                      key={tab.id}
                      type="button"
                      className={`btn ${batchFilterMode === tab.id ? 'btn-primary' : 'btn-secondary'}`}
                      style={{ padding: '0.35rem 0.65rem', fontSize: '0.74rem' }}
                      onClick={() => setBatchFilterMode(tab.id)}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div style={{
                  maxHeight: '220px',
                  overflowY: 'auto',
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))',
                  gap: '0.45rem',
                  padding: '0.25rem'
                }}>
                  {batchCandidatePool.slice(0, 120).map(w => {
                    const isChecked = batchSelectedIds.includes(w.id);
                    const wPhoto = String(w?.hr?.photo || w?.photo || '').trim();
                    const wLoc = resolveWorkerDivisionWorkLocation(w, dropdownMasters);
                    return (
                      <label
                        key={w.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.5rem',
                          padding: '0.42rem 0.55rem',
                          borderRadius: 'var(--radius-sm)',
                          border: `1.5px solid ${isChecked ? 'var(--brand-primary)' : 'var(--border-medium)'}`,
                          backgroundColor: isChecked ? 'rgba(14, 165, 233, 0.08)' : 'var(--bg-surface-subtle)',
                          cursor: 'pointer',
                          minWidth: 0
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleBatchWorkerId(w.id)}
                          style={{ width: '15px', height: '15px', flexShrink: 0, accentColor: 'var(--brand-primary)' }}
                        />
                        <div style={{ width: '28px', height: '32px', borderRadius: '3px', border: '1px solid #cbd5e1', backgroundColor: '#fff', overflow: 'hidden', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          {wPhoto ? (
                            <img src={wPhoto} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          ) : (
                            <User size={14} color="#94a3b8" />
                          )}
                        </div>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {toUpperSafe(w.hr?.fullName || w.id)}
                          </div>
                          <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {w.assignedWorkerId || w.id} • {wLoc}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
                {batchCandidatePool.length > 120 && (
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '0.4rem' }}>
                    Showing first 120 matching workers. Narrow search above to locate specific candidates.
                  </div>
                )}
              </div>

              {batchWorkersToRender.length === 0 ? (
                <div className="no-print" style={{ padding: '2rem', textAlign: 'center', backgroundColor: 'var(--bg-surface)', borderRadius: 'var(--radius-md)', border: '1px dashed var(--border-medium)', width: '100%' }}>
                  Select one or more workers above to preview and print their Gate Pass ID Cards together.
                </div>
              ) : (
                <div className="id-batch-print-grid">
                  {batchWorkersToRender.map((workerItem, index) => (
                    <div key={workerItem.id} className="id-batch-print-item">
                      <div className="no-print" style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                        Card #{index + 1} — {toUpperSafe(workerItem.hr?.fullName || workerItem.id)} ({workerItem.assignedWorkerId || workerItem.id}) • Work Location: {resolveWorkerDivisionWorkLocation(workerItem, dropdownMasters)}
                      </div>
                      <div className="id-dual-print-sheet">
                        <div className="id-card-wrapper">
                          <div className="id-badge-label no-print">FRONT SIDE</div>
                          {renderCardFrontFor(workerItem, false)}
                        </div>

                        <div className="id-print-fold-line">
                          <span className="no-print">✂ Fold / Cut Line</span>
                        </div>

                        <div className="id-card-wrapper">
                          <div className="id-badge-label no-print">BACK SIDE</div>
                          {renderCardBackFor(workerItem, false)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* VIEW MODE 1: DUAL SHEET (Both sides side-by-side with cut & fold guidelines) */}
          {viewMode === 'both' && (
            <div className="id-dual-print-sheet">
              <div className="id-card-wrapper">
                <div className="id-badge-label no-print">FRONT SIDE</div>
                {renderCardFront()}
              </div>

              {/* Center Cut / Fold Scissor Guide */}
              <div className="id-print-fold-line">
                <span className="no-print">✂ Fold / Cut Line</span>
              </div>

              <div className="id-card-wrapper">
                <div className="id-badge-label no-print">BACK SIDE</div>
                {renderCardBack()}
              </div>
            </div>
          )}

          {/* VIEW MODE 2: 3D INTERACTIVE FLIP BADGE */}
          {viewMode === 'flip' && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1rem' }}>
              <div className="no-print" style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                Click card or button below to flip front &amp; back in 3D:
              </div>

              <div 
                className={`id-flip-scene ${isFlipped ? 'flipped' : ''}`}
                onClick={() => setIsFlipped(!isFlipped)}
              >
                <div className="id-flip-card-inner">
                  <div className="id-flip-face id-flip-front">
                    {renderCardFront()}
                  </div>
                  <div className="id-flip-face id-flip-back">
                    {renderCardBack()}
                  </div>
                </div>
              </div>

              <button
                type="button"
                className="btn btn-secondary no-print"
                onClick={() => setIsFlipped(!isFlipped)}
                style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.5rem' }}
              >
                <RotateCw size={15} />
                <span>Flip to {isFlipped ? 'Front Side' : 'Back Side'}</span>
              </button>
            </div>
          )}

          {/* VIEW MODE 3: FRONT SIDE ONLY */}
          {viewMode === 'front' && (
            <div className="id-single-card-container">
              <div className="id-card-wrapper">
                {renderCardFront()}
              </div>
            </div>
          )}

          {/* VIEW MODE 4: BACK SIDE ONLY */}
          {viewMode === 'back' && (
            <div className="id-single-card-container">
              <div className="id-card-wrapper">
                {renderCardBack()}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Modal for Uploading Worker Photo directly from ID Card Generator */}
      {showPhotoModal && (
        <ModalDialog
          onClose={() => setShowPhotoModal(false)}
          ariaLabelledBy="id-card-photo-modal-title"
          contentStyle={{
            padding: '1.75rem',
            maxWidth: '540px',
            borderRadius: 'var(--radius-lg)',
            overflowY: 'auto'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }}>
              <Camera size={20} color="var(--brand-primary)" aria-hidden="true" />
              <h3
                id="id-card-photo-modal-title"
                style={{ fontSize: '1.15rem', fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}
              >
                Update ID Card Photograph: {hr?.fullName || 'Worker'}
              </h3>
            </div>
            <button
              type="button"
              className="modal-close-btn"
              aria-label="Close photo upload modal"
              onClick={() => setShowPhotoModal(false)}
            >
              ✕
            </button>
          </div>

          <WorkerPhotoUpload
            photo={workerPhoto}
            onChange={(newPhoto) => {
              if (currentWorker?.id) {
                updateWorkerPhoto(currentWorker.id, newPhoto);
              }
            }}
            workerId={currentWorker?.assignedWorkerId || currentWorker?.id}
            workerName={hr?.fullName}
            label="Worker Passport Photograph"
          />

          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1rem' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setShowPhotoModal(false)}
            >
              <Check size={16} />
              <span>Done &amp; Update Card</span>
            </button>
          </div>
        </ModalDialog>
      )}

      <WorkerPhotoLightbox
        isOpen={showPhotoLightbox}
        onClose={() => setShowPhotoLightbox(false)}
        photo={workerPhoto}
        worker={currentWorker}
        onReplacePhoto={() => setShowPhotoModal(true)}
      />
    </div>
  );
};

export default TemporaryGatePassIdCard;
