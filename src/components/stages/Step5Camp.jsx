import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Home, CheckCircle2, Building, ShieldCheck, KeyRound } from 'lucide-react';
import { CAMPS, BLOCKS, CAMP_HIERARCHY, DEFAULT_DROPDOWN_MASTERS } from '../../types/constants';
import { useAuth } from '../../context/AuthContext';
import { useWorkers } from '../../context/WorkerContext';
import { SearchableSelect } from '../common/SearchableSelect';
import { WorkerPhotoUpload } from '../common/WorkerPhotoUpload';
import { hasWorkerPhoto } from '../../services/validationService';
import { useSubmitGuard } from '../../hooks/useSubmitGuard';

const parseRoomBedCapacity = (roomMeta) => {
  const numericCap = Number(roomMeta?.capacity || 0);
  if (numericCap > 0) return numericCap;
  const qty = String(roomMeta?.bedQty || '').trim().toUpperCase();
  if (!qty) return 0;
  if (qty.includes('WARDEN')) return 1;
  const m = /^(\d+)\s*\*\s*(\d+)$/.exec(qty);
  return m ? parseInt(m[1], 10) * parseInt(m[2], 10) : 0;
};

export const Step5Camp = ({ initialData, worker, onSave, isReadOnly }) => {
  const { currentUser } = useAuth();
  const { workers = [], dropdownMasters = {}, updateWorkerPhoto } = useWorkers();
  const workerPhoto = String(worker?.hr?.photo || worker?.photo || '').trim();
  const candidateHasPhoto = hasWorkerPhoto(worker);

  const campHierarchy = useMemo(() => {
    const raw = dropdownMasters?.campHierarchy;
    return raw && typeof raw === 'object' && Object.keys(raw).length > 0 ? raw : CAMP_HIERARCHY;
  }, [dropdownMasters]);

  const campOptions = useMemo(() => {
    const base = dropdownMasters?.camps?.length ? dropdownMasters.camps : CAMPS;
    return initialData?.campName && !base.includes(initialData.campName) ? [...base, initialData.campName] : base;
  }, [dropdownMasters, initialData]);

  const loggedInCampOfficer = currentUser?.name
    ? `${currentUser.name}${currentUser.designation ? ` (${currentUser.designation})` : ''}`
    : '';

  const buildInitialCamp = (data, officer) => {
    const defaultCamp = data?.campName || campOptions[0] || CAMPS[0];
    const campBlocksObj = campHierarchy?.[defaultCamp]?.blocks || {};
    const campBlockKeys = Object.keys(campBlocksObj);
    const defaultBlock = data?.blockNumber || campBlockKeys[0] || dropdownMasters?.blocks?.[0] || BLOCKS[0];
    const roomsInBlock = campBlocksObj?.[defaultBlock] || [];
    const defaultRoom = data?.roomNumber || (roomsInBlock.find(r => parseRoomBedCapacity(r) > 0)?.room || roomsInBlock[0]?.room || '');
    return {
      campName: defaultCamp,
      blockNumber: defaultBlock,
      roomNumber: defaultRoom,
      bedNumber: data?.bedNumber || 'Bed 1',
      contractorSupervisor: data?.contractorSupervisor || '',
      supervisorMobile: data?.supervisorMobile || '',
      allocatedBy: (data?.allocatedBy || officer || '').toUpperCase(),
      allocationDate: data?.allocationDate || new Date().toISOString().slice(0, 10)
    };
  };

  const [formData, setFormData] = useState(() => buildInitialCamp(initialData, loggedInCampOfficer));
  const [errors, setErrors] = useState({});
  const { isSubmitting, startSubmit, finishSubmit } = useSubmitGuard({ maxLockMs: 28000 });
  const isDirtyRef = useRef(false);
  const lastInitialJsonRef = useRef(JSON.stringify(initialData || null));

  const blockOptions = useMemo(() => {
    const campBlocks = Object.keys(campHierarchy?.[formData.campName]?.blocks || {});
    const base = campBlocks.length > 0
      ? campBlocks
      : (dropdownMasters?.blocks?.length ? dropdownMasters.blocks : BLOCKS);
    return initialData?.blockNumber && !base.includes(initialData.blockNumber) && formData.campName === initialData.campName
      ? [...base, initialData.blockNumber]
      : base;
  }, [campHierarchy, dropdownMasters, formData.campName, initialData]);

  const roomRecords = useMemo(() => {
    return campHierarchy?.[formData.campName]?.blocks?.[formData.blockNumber] || [];
  }, [campHierarchy, formData.campName, formData.blockNumber]);

  const selectedRoomMeta = useMemo(() => {
    return roomRecords.find(r => String(r.room) === String(formData.roomNumber)) || null;
  }, [roomRecords, formData.roomNumber]);

  const occupiedBedMap = useMemo(() => {
    const map = new Map();
    if (!formData.campName || !formData.blockNumber || !formData.roomNumber) return map;
    workers.forEach(w => {
      if (!w || w.id === worker?.id || !w.camp?.campName) return;
      if (
        w.camp.campName === formData.campName &&
        w.camp.blockNumber === formData.blockNumber &&
        String(w.camp.roomNumber) === String(formData.roomNumber) &&
        w.camp.bedNumber
      ) {
        map.set(String(w.camp.bedNumber), w.hr?.fullName || w.assignedWorkerId || w.id);
      }
    });
    return map;
  }, [workers, worker?.id, formData.campName, formData.blockNumber, formData.roomNumber]);

  const bedOptions = useMemo(() => {
    const roomCap = parseRoomBedCapacity(selectedRoomMeta);
    let base = [];
    if (roomCap > 0) {
      base = Array.from({ length: roomCap }, (_, idx) => {
        const val = `Bed ${idx + 1}`;
        const occ = occupiedBedMap.get(val);
        return { value: val, label: occ ? `${val} (Occupied: ${occ})` : val };
      });
    } else {
      const rawBeds = dropdownMasters?.beds?.length ? dropdownMasters.beds : DEFAULT_DROPDOWN_MASTERS.beds;
      base = rawBeds.map(b => {
        const val = typeof b === 'string' ? b : b.value;
        const lbl = typeof b === 'string' ? b : b.label;
        const occ = occupiedBedMap.get(val);
        return { value: val, label: occ ? `${lbl} (Occupied: ${occ})` : lbl };
      });
    }
    return formData.bedNumber && !base.some(b => b.value === formData.bedNumber)
      ? [...base, { value: formData.bedNumber, label: formData.bedNumber }]
      : base;
  }, [selectedRoomMeta, occupiedBedMap, dropdownMasters, formData.bedNumber]);

  useEffect(() => {
    const serialized = JSON.stringify(initialData || null);
    if (serialized === lastInitialJsonRef.current) return;
    lastInitialJsonRef.current = serialized;
    if (isDirtyRef.current) return;
    if (initialData) {
      setFormData(buildInitialCamp(initialData, loggedInCampOfficer));
      setErrors({});
    }
  }, [initialData, loggedInCampOfficer]);

  useEffect(() => {
    if (!initialData?.allocatedBy && loggedInCampOfficer && !isDirtyRef.current) {
      setFormData(prev => (prev.allocatedBy ? prev : { ...prev, allocatedBy: loggedInCampOfficer.toUpperCase() }));
    }
  }, [loggedInCampOfficer, initialData]);

  const handleChange = (field, val) => {
    if (isReadOnly) return;
    isDirtyRef.current = true;
    const normalizedVal = (typeof val === 'string' && ['roomNumber', 'contractorSupervisor', 'allocatedBy'].includes(field))
      ? val.toUpperCase()
      : val;

    if (field === 'campName') {
      const blocksObj = campHierarchy?.[normalizedVal]?.blocks || {};
      const nextBlockKeys = Object.keys(blocksObj);
      const nextBlock = nextBlockKeys[0] || BLOCKS[0];
      const nextRooms = blocksObj?.[nextBlock] || [];
      const nextRoom = nextRooms.find(r => parseRoomBedCapacity(r) > 0)?.room || nextRooms[0]?.room || '';
      setFormData(prev => ({
        ...prev,
        campName: normalizedVal,
        blockNumber: nextBlock,
        roomNumber: nextRoom,
        bedNumber: 'Bed 1'
      }));
    } else if (field === 'blockNumber') {
      const nextRooms = campHierarchy?.[formData.campName]?.blocks?.[normalizedVal] || [];
      const nextRoom = nextRooms.find(r => parseRoomBedCapacity(r) > 0)?.room || nextRooms[0]?.room || '';
      setFormData(prev => ({
        ...prev,
        blockNumber: normalizedVal,
        roomNumber: nextRoom,
        bedNumber: 'Bed 1'
      }));
    } else if (field === 'roomNumber') {
      const roomMeta = roomRecords.find(r => String(r.room) === String(normalizedVal));
      const nextCap = parseRoomBedCapacity(roomMeta);
      setFormData(prev => {
        const currentBedNum = parseInt(String(prev.bedNumber || '').replace(/\D+/g, ''), 10) || 1;
        const nextBed = nextCap > 0 && currentBedNum > nextCap ? 'Bed 1' : (prev.bedNumber || 'Bed 1');
        return { ...prev, roomNumber: normalizedVal, bedNumber: nextBed };
      });
    } else {
      setFormData(prev => ({ ...prev, [field]: normalizedVal }));
    }
    if (errors[field]) {
      setErrors(prev => ({ ...prev, [field]: null }));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isReadOnly || isSubmitting) return;

    const errs = {};
    if (!formData.campName) errs.campName = 'Camp selection is required.';
    if (!formData.roomNumber?.trim()) errs.roomNumber = 'Room number is required.';
    if (!candidateHasPhoto) {
      errs.photo = 'Worker portrait photograph is required before final induction completion & Gate Pass activation.';
    }

    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }

    const runId = startSubmit();
    isDirtyRef.current = false;
    try {
      await onSave({
        ...formData,
        blockNumber: formData.blockNumber || blockOptions[0] || BLOCKS[0],
        bedNumber: formData.bedNumber || bedOptions[0]?.value || 'Bed 1',
        contractorSupervisor: formData.contractorSupervisor || '',
        gatePassActive: true
      });
    } finally {
      finishSubmit(runId);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="form-card" style={{ marginBottom: 0 }}>
      <div className="form-section-header">
        <h3>
          <Home size={20} color="var(--warning-solid)" />
          <span>Step 6: Camp Housing & Final Onboarding Activation</span>
        </h3>
        {isReadOnly && (
          <span className="badge badge-success">Onboarding Completed & Gate Pass Active</span>
        )}
      </div>

      {Object.keys(errors).length > 0 && (
        <div style={{
          backgroundColor: 'rgba(239, 68, 68, 0.08)',
          border: '1px solid var(--danger-solid, #EF4444)',
          borderRadius: '8px',
          padding: '0.85rem 1rem',
          marginBottom: '1.25rem'
        }}>
          <div style={{ fontWeight: 700, color: 'var(--danger-solid, #EF4444)', fontSize: '0.88rem', marginBottom: '0.25rem' }}>
            Please correct the following accommodation field(s):
          </div>
          <ul style={{ margin: 0, paddingLeft: '1.2rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            {Object.entries(errors).map(([field, msg]) => (
              <li key={field} style={{ marginBottom: '2px' }}>{msg}</li>
            ))}
          </ul>
        </div>
      )}

      {!workerPhoto && (
        <div style={{
          marginBottom: '1.25rem',
          padding: '1rem',
          borderRadius: '8px',
          border: '1px solid var(--danger-solid, #EF4444)',
          backgroundColor: 'rgba(239, 68, 68, 0.06)'
        }}>
          <div style={{ fontWeight: 700, color: 'var(--danger-solid, #EF4444)', fontSize: '0.85rem', marginBottom: '0.5rem' }}>
            Mandatory Portrait Photograph Missing — Upload Before Final Completion
          </div>
          <WorkerPhotoUpload
            photo={workerPhoto}
            onChange={(photoDataUrl) => {
              if (worker?.id) {
                updateWorkerPhoto(worker.id, photoDataUrl);
                setErrors(prev => ({ ...prev, photo: null }));
              }
            }}
            isReadOnly={isReadOnly}
            workerId={worker?.assignedWorkerId || worker?.id}
            workerName={worker?.hr?.fullName}
            label="Capture / Upload Worker Portrait Photo (Mandatory for Induction Report & Gate Pass) *"
          />
        </div>
      )}

      {/* Accommodation Details */}
      <h4 style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.75rem' }}>
        Worker Accommodation Allocation
      </h4>

      <div className="form-grid">
        {/* Camp Name */}
        <div className="form-group">
          <label htmlFor="camp-name">Camp Name <span className="required">*</span></label>
          <SearchableSelect
            id="camp-name"
            className="form-select"
            value={formData.campName}
            onChange={(e) => handleChange('campName', e.target.value)}
            disabled={isReadOnly}
            searchPlaceholder="Search camp facility..."
          >
            {campOptions.map(c => (
              <option key={c} value={c}>{c}</option>
            ))}
          </SearchableSelect>
          {errors.campName && <span className="error-text">{errors.campName}</span>}
        </div>

        {/* Block */}
        <div className="form-group">
          <label htmlFor="camp-block">Block Number / Wing <span className="required">*</span></label>
          <SearchableSelect
            id="camp-block"
            className="form-select"
            value={formData.blockNumber}
            onChange={(e) => handleChange('blockNumber', e.target.value)}
            disabled={isReadOnly}
            searchPlaceholder="Search block..."
          >
            {blockOptions.map(b => (
              <option key={b} value={b}>{b}</option>
            ))}
          </SearchableSelect>
          {errors.blockNumber && <span className="error-text">{errors.blockNumber}</span>}
        </div>

        {/* Room */}
        <div className="form-group">
          <label htmlFor="camp-room">Room Number <span className="required">*</span></label>
          {roomRecords.length > 0 ? (
            <SearchableSelect
              id="camp-room"
              className={`form-select ${errors.roomNumber ? 'error' : ''}`}
              value={formData.roomNumber}
              onChange={(e) => handleChange('roomNumber', e.target.value)}
              disabled={isReadOnly}
              searchPlaceholder="Search room number..."
            >
              {!roomRecords.some(r => String(r.room) === String(formData.roomNumber)) && formData.roomNumber && (
                <option value={formData.roomNumber}>{`Room ${formData.roomNumber}`}</option>
              )}
              {roomRecords.map(r => {
                const cap = parseRoomBedCapacity(r);
                const qtyTag = r.bedQty ? ` • ${r.bedQty}` : '';
                const capTag = r.capacity > 0 ? `${r.capacity} beds` : (cap > 0 ? `${cap} beds` : '0 strength');
                return (
                  <option key={`${formData.campName}-${formData.blockNumber}-${r.room}`} value={r.room}>
                    {`Room ${r.room} (${capTag}${qtyTag})`}
                  </option>
                );
              })}
            </SearchableSelect>
          ) : (
            <input
              id="camp-room"
              type="text"
              className={`form-input ${errors.roomNumber ? 'error' : ''}`}
              placeholder="e.g. 1"
              value={formData.roomNumber}
              onChange={(e) => handleChange('roomNumber', e.target.value)}
              disabled={isReadOnly}
            />
          )}
          {errors.roomNumber && <span className="error-text">{errors.roomNumber}</span>}
        </div>

        {/* Bed */}
        <div className="form-group">
          <label htmlFor="camp-bed">Bed Number <span className="required">*</span></label>
          <SearchableSelect
            id="camp-bed"
            className="form-select"
            value={formData.bedNumber}
            onChange={(e) => handleChange('bedNumber', e.target.value)}
            disabled={isReadOnly}
            searchPlaceholder="Search bed..."
          >
            {bedOptions.map(b => (
              <option key={b.value} value={b.value}>{b.label}</option>
            ))}
          </SearchableSelect>
          {errors.bedNumber && <span className="error-text">{errors.bedNumber}</span>}
        </div>
      </div>

      {selectedRoomMeta && (
        <div style={{
          marginTop: '0.65rem',
          padding: '0.55rem 0.85rem',
          borderRadius: '8px',
          backgroundColor: 'var(--bg-surface-subtle)',
          border: '1px solid var(--border-light)',
          fontSize: '0.78rem',
          color: 'var(--text-secondary)',
          display: 'flex',
          flexWrap: 'wrap',
          gap: '0.75rem'
        }}>
          <span><strong>Camp:</strong> {formData.campName}</span>
          <span><strong>Block:</strong> {formData.blockNumber}</span>
          <span><strong>Room {selectedRoomMeta.room}:</strong> {selectedRoomMeta.capacity} Beds{selectedRoomMeta.bedQty ? ` (${selectedRoomMeta.bedQty})` : ''}</span>
          <span><strong>Allocated Here:</strong> {occupiedBedMap.size}</span>
        </div>
      )}

      {/* Contractor Confirmation */}
      <h4 style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: '1.75rem', marginBottom: '0.75rem' }}>
        Contractor / Agency Confirmation & Verification
      </h4>

      <div className="form-grid">
        <div className="form-group">
          <label htmlFor="contractor-supv">Contractor Supervisor Name (Optional)</label>
          <input
            id="contractor-supv"
            type="text"
            className={`form-input ${errors.contractorSupervisor ? 'error' : ''}`}
            value={formData.contractorSupervisor}
            onChange={(e) => handleChange('contractorSupervisor', e.target.value)}
            disabled={isReadOnly}
          />
          {errors.contractorSupervisor && <span className="error-text">{errors.contractorSupervisor}</span>}
        </div>

        <div className="form-group">
          <label htmlFor="supv-mobile">Supervisor Mobile Number</label>
          <input
            id="supv-mobile"
            type="tel"
            maxLength={10}
            className="form-input"
            value={formData.supervisorMobile}
            onChange={(e) => handleChange('supervisorMobile', e.target.value.replace(/\D/g, ''))}
            disabled={isReadOnly}
          />
        </div>

        <div className="form-group">
          <label htmlFor="camp-allocator">Camp Allocation Officer</label>
          <input
            id="camp-allocator"
            type="text"
            className="form-input"
            value={formData.allocatedBy}
            onChange={(e) => handleChange('allocatedBy', e.target.value)}
            disabled={isReadOnly}
          />
        </div>
      </div>

      {/* Activation Banner */}
      <div style={{
        marginTop: '1.75rem',
        padding: '1.25rem',
        backgroundColor: 'var(--success-bg)',
        border: '1px solid var(--success-border)',
        borderRadius: 'var(--radius-md)',
        display: 'flex',
        alignItems: 'center',
        gap: '1rem'
      }}>
        <KeyRound size={28} color="var(--success-solid)" />
        <div>
          <div style={{ fontWeight: 800, fontSize: '0.95rem', color: 'var(--success-text)' }}>
            Turnstile Gate Pass & Biometric Access Activation
          </div>
          <div style={{ fontSize: '0.775rem', color: 'var(--success-text)', opacity: 0.9 }}>
            Submitting this final step issues active gate access for <strong>{worker?.hr?.fullName || 'Worker'}</strong> (ID: {worker?.assignedWorkerId || 'Pending'}).
          </div>
        </div>
      </div>

      {!isReadOnly && (
        <div className="sticky-form-footer">
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600 }}>
            {formData.campName} • {formData.blockNumber} • Room {formData.roomNumber || '—'} ({formData.bedNumber})
          </span>
          <button id="btn-save-step5" type="submit" disabled={isSubmitting} className="btn btn-primary">
            <span>{isSubmitting ? 'Saving Allocation...' : 'Allocate Housing & Activate Gate Pass'}</span>
            <CheckCircle2 size={16} />
          </button>
        </div>
      )}
    </form>
  );
};
