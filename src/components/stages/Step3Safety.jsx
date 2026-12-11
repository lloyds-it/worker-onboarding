import React, { useState, useRef, useEffect, useMemo } from 'react';
import { HardHat, ShieldCheck, CheckCircle2, AlertTriangle } from 'lucide-react';
import { SAFETY_TOPICS, PPE_ITEMS } from '../../types/constants';
import { useAuth } from '../../context/AuthContext';
import { useWorkers } from '../../context/WorkerContext';
import { useSubmitGuard } from '../../hooks/useSubmitGuard';

export const Step3Safety = ({ initialData, onSave, isReadOnly }) => {
  const { currentUser } = useAuth();
  const { dropdownMasters = {} } = useWorkers();

  const safetyTopicOptions = useMemo(() => (
    dropdownMasters?.safetyTopics?.length ? dropdownMasters.safetyTopics : SAFETY_TOPICS
  ), [dropdownMasters]);

  const ppeItemOptions = useMemo(() => (
    dropdownMasters?.ppeItems?.length ? dropdownMasters.ppeItems : PPE_ITEMS
  ), [dropdownMasters]);

  const defaultOfficerName = currentUser?.name
    ? `${currentUser.name} (${currentUser.designation || 'EHS Safety'})`
    : '';

  const resolveInitialTopics = (data) => (
    (data?.briefingDone || (Array.isArray(data?.topicsCovered) && data.topicsCovered.length > 0))
      ? data.topicsCovered
      : []
  );
  // PPE checkboxes must NEVER be auto-checked on a new briefing; default strictly to []
  const resolveInitialPpe = (data) => (
    (data?.briefingDone && Array.isArray(data?.ppeIssued))
      ? data.ppeIssued
      : []
  );

  const [topicsCovered, setTopicsCovered] = useState(() => resolveInitialTopics(initialData));
  const [ppeIssued, setPpeIssued] = useState(() => resolveInitialPpe(initialData));
  const [safetyOfficerName, setSafetyOfficerName] = useState(
    (initialData?.safetyOfficerName || defaultOfficerName || '').toUpperCase()
  );
  const [safetyDate, setSafetyDate] = useState(
    initialData?.safetyDate || new Date().toISOString().slice(0, 10)
  );
  const [ppeNotes, setPpeNotes] = useState(initialData?.ppeNotes || '');
  const [error, setError] = useState(null);
  const { isSubmitting, startSubmit, finishSubmit } = useSubmitGuard({ maxLockMs: 28000 });
  const isDirtyRef = useRef(false);
  const lastInitialJsonRef = useRef(JSON.stringify(initialData || null));

  useEffect(() => {
    const serialized = JSON.stringify(initialData || null);
    if (serialized === lastInitialJsonRef.current) return;
    lastInitialJsonRef.current = serialized;
    if (isDirtyRef.current) return;
    if (initialData) {
      setTopicsCovered(resolveInitialTopics(initialData));
      setPpeIssued(resolveInitialPpe(initialData));
      setSafetyOfficerName(initialData.safetyOfficerName || defaultOfficerName);
      setSafetyDate(initialData.safetyDate || new Date().toISOString().slice(0, 10));
      setPpeNotes(initialData.ppeNotes || '');
      setError(null);
    }
  }, [initialData, defaultOfficerName]);

  useEffect(() => {
    if (!initialData?.safetyOfficerName && defaultOfficerName && !isDirtyRef.current) {
      setSafetyOfficerName(prev => prev || defaultOfficerName.toUpperCase());
    }
  }, [defaultOfficerName, initialData]);

  const toggleTopic = (topic) => {
    if (isReadOnly) return;
    isDirtyRef.current = true;
    setTopicsCovered(prev => (prev.includes(topic) ? prev.filter(t => t !== topic) : [...prev, topic]));
  };

  const togglePpe = (itemId) => {
    if (isReadOnly) return;
    isDirtyRef.current = true;
    setPpeIssued(prev => (prev.includes(itemId) ? prev.filter(id => id !== itemId) : [...prev, itemId]));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isReadOnly || isSubmitting) return;

    if (!safetyOfficerName?.trim()) {
      setError('EHS Safety Officer Name is required.');
      return;
    }

    if (!topicsCovered || topicsCovered.length === 0) {
      setError('Please select at least one safety induction briefing topic.');
      return;
    }

    setError(null);
    const runId = startSubmit();
    isDirtyRef.current = false;

    try {
      await onSave({
        briefingDone: true,
        topicsCovered,
        ppeIssued,
        ppeNotes,
        safetyOfficerName,
        safetyDate
      });
    } finally {
      finishSubmit(runId);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="form-card" style={{ marginBottom: 0 }}>
      <div className="form-section-header">
        <h3>
          <HardHat size={20} color="var(--purple-solid)" />
          <span>Step 3: EHS Safety Induction & PPE Issuance</span>
        </h3>
        {isReadOnly && (
          <span className="badge badge-info">Completed by EHS Safety Team</span>
        )}
      </div>

      {error && (
        <div style={{
          backgroundColor: 'var(--danger-bg)',
          color: 'var(--danger-text)',
          border: '1px solid var(--danger-border)',
          borderRadius: 'var(--radius-sm)',
          padding: '0.75rem 1rem',
          marginBottom: '1.25rem',
          fontSize: '0.85rem',
          fontWeight: 600
        }}>
          {error}
        </div>
      )}

      {/* Topics Covered */}
      <div style={{ marginBottom: '1.5rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.5rem' }}>
          <h4 style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            Safety Induction Topics Covered in Briefing
          </h4>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              {topicsCovered.length} of {safetyTopicOptions.length} topics confirmed
            </span>
            {!isReadOnly && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '0.25rem 0.6rem', fontSize: '0.72rem' }}
                onClick={() => {
                  isDirtyRef.current = true;
                  setTopicsCovered(topicsCovered.length === safetyTopicOptions.length ? [] : [...safetyTopicOptions]);
                }}
              >
                {topicsCovered.length === safetyTopicOptions.length ? 'Clear All' : 'Select All Topics'}
              </button>
            )}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: '0.5rem' }}>
          {safetyTopicOptions.map((topic, idx) => {
            const isChecked = topicsCovered.includes(topic);
            return (
              <label
                key={idx}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.65rem',
                  padding: '0.65rem 0.85rem',
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: isChecked ? 'rgba(139, 92, 246, 0.08)' : 'var(--bg-surface-subtle)',
                  border: isChecked ? '1px solid var(--purple-border)' : '1px solid var(--border-light)',
                  cursor: isReadOnly ? 'default' : 'pointer',
                  fontSize: '0.825rem',
                  fontWeight: isChecked ? 600 : 400,
                  color: isChecked ? 'var(--purple-text)' : 'var(--text-secondary)'
                }}
              >
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => toggleTopic(topic)}
                  disabled={isReadOnly}
                />
                <span>{topic}</span>
              </label>
            );
          })}
        </div>
      </div>

      {/* PPE Items Issued */}
      <div style={{ marginBottom: '1.5rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.5rem' }}>
          <h4 style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            Mandatory PPE Issued to Worker (Physical Verification)
          </h4>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              {ppeIssued.length} PPE items dispatched
            </span>
            {!isReadOnly && (
              <>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.2rem 0.55rem', fontSize: '0.72rem' }}
                  onClick={() => {
                    isDirtyRef.current = true;
                    setPpeIssued(ppeItemOptions.map(item => item.id));
                  }}
                >
                  Select All PPE
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.2rem 0.55rem', fontSize: '0.72rem' }}
                  onClick={() => {
                    isDirtyRef.current = true;
                    setPpeIssued([]);
                  }}
                >
                  Clear All
                </button>
              </>
            )}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 250px), 1fr))', gap: '0.5rem' }}>
          {ppeItemOptions.map((item) => {
            const isChecked = ppeIssued.includes(item.id);
            return (
              <label
                key={item.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.65rem',
                  padding: '0.65rem 0.85rem',
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: isChecked ? 'var(--success-bg)' : 'var(--bg-surface-subtle)',
                  border: isChecked ? '1px solid var(--success-border)' : '1px solid var(--border-light)',
                  cursor: isReadOnly ? 'default' : 'pointer',
                  fontSize: '0.825rem',
                  fontWeight: isChecked ? 600 : 400,
                  color: isChecked ? 'var(--success-text)' : 'var(--text-secondary)'
                }}
              >
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => togglePpe(item.id)}
                  disabled={isReadOnly}
                />
                <span>{item.label}</span>
              </label>
            );
          })}
        </div>

        <div className="form-group" style={{ marginTop: '0.85rem' }}>
          <label htmlFor="safety-ppe-notes">Additional / Site-Specific PPE Details or Remarks</label>
          <input
            id="safety-ppe-notes"
            type="text"
            className="form-input"
            placeholder="e.g. Welding Apron, Arc Flash Shield, Respirator Cartridge..."
            value={ppeNotes}
            onChange={(e) => {
              isDirtyRef.current = true;
              setPpeNotes(e.target.value.toUpperCase());
            }}
            disabled={isReadOnly}
          />
        </div>
      </div>

      {/* Safety Sign-off */}
      <div className="form-grid" style={{ paddingTop: '1rem', borderTop: '1px solid var(--border-light)' }}>
        <div className="form-group">
          <label htmlFor="safety-officer-name">Safety Officer Name & Credentials <span className="required">*</span></label>
          <input
            id="safety-officer-name"
            type="text"
            className="form-input"
            value={safetyOfficerName}
            onChange={(e) => {
              isDirtyRef.current = true;
              setSafetyOfficerName(e.target.value.toUpperCase());
            }}
            disabled={isReadOnly}
          />
        </div>

        <div className="form-group">
          <label htmlFor="safety-date">Induction Date</label>
          <input
            id="safety-date"
            type="date"
            className="form-input"
            value={safetyDate}
            onChange={(e) => {
              isDirtyRef.current = true;
              setSafetyDate(e.target.value);
            }}
            disabled={isReadOnly}
          />
        </div>
      </div>

      {!isReadOnly && (
        <div className="sticky-form-footer">
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600 }}>
            {topicsCovered.length} briefing topic(s) &amp; {ppeIssued.length} PPE item(s) selected
          </span>
          <button id="btn-save-step3" type="submit" disabled={isSubmitting} className="btn btn-primary">
            <span>{isSubmitting ? 'Saving Safety Induction...' : 'Certify Safety Induction & Route to CWMS Data'}</span>
            <CheckCircle2 size={16} />
          </button>
        </div>
      )}
    </form>
  );
};
