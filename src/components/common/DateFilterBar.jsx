import React from 'react';
import { Calendar, RotateCcw } from 'lucide-react';
import { toLocalDateKey } from '../../services/reportService';

const getPresetDates = (daysBack) => {
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - daysBack);
  return {
    startStr: toLocalDateKey(start.toISOString()),
    endStr: toLocalDateKey(end.toISOString())
  };
};

export const DateFilterBar = ({
  idPrefix = 'stage-date',
  fromDate = '',
  toDate = '',
  onFromDateChange,
  onToDateChange,
  onReset,
  dateBasis = 'CREATED',
  onDateBasisChange,
  showDateBasis = true,
  stageLabel = 'Stage Date',
  label = 'Date Filter:',
  style = {}
}) => {
  const isPresetActive = (daysBack) => {
    const { startStr, endStr } = getPresetDates(daysBack);
    return fromDate === startStr && toDate === endStr;
  };

  const applyPreset = (daysBack) => {
    const { startStr, endStr } = getPresetDates(daysBack);
    if (fromDate === startStr && toDate === endStr) {
      onFromDateChange('');
      onToDateChange('');
    } else {
      onFromDateChange(startStr);
      onToDateChange(endStr);
    }
  };

  const hasDates = Boolean(fromDate || toDate);

  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '0.55rem 0.85rem',
        padding: '0.6rem 1.25rem',
        borderBottom: '1px solid var(--border-light)',
        backgroundColor: 'var(--bg-surface)',
        fontSize: '0.78rem',
        ...style
      }}
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.45rem' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
          <Calendar size={14} color="var(--brand-primary)" aria-hidden="true" />
          <span>{label}</span>
        </span>

        {[
          { days: 0, text: 'Today' },
          { days: 6, text: 'Last 7 Days' },
          { days: 29, text: 'Last 30 Days' }
        ].map(preset => {
          const active = isPresetActive(preset.days);
          return (
            <button
              key={preset.days}
              type="button"
              className={`btn ${active ? 'btn-primary' : 'btn-secondary'}`}
              style={{ padding: '0.28rem 0.65rem', fontSize: '0.74rem' }}
              onClick={() => applyPreset(preset.days)}
              title={`Filter records for ${preset.text}`}
            >
              {preset.text}
            </button>
          );
        })}

        {showDateBasis && onDateBasisChange && (
          <select
            id={`${idPrefix}-basis`}
            aria-label="Filter date basis"
            className="form-select"
            style={{ width: 'auto', padding: '0.28rem 0.55rem', fontSize: '0.75rem' }}
            value={dateBasis}
            onChange={(e) => onDateBasisChange(e.target.value)}
          >
            <option value="CREATED">By Registration Date</option>
            <option value="STAGE">By {stageLabel}</option>
            <option value="UPDATED">By Last Updated Date</option>
          </select>
        )}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.45rem' }}>
        <label htmlFor={`${idPrefix}-from`} style={{ fontSize: '0.73rem', fontWeight: 600, color: 'var(--text-muted)' }}>
          From
        </label>
        <input
          id={`${idPrefix}-from`}
          type="date"
          aria-label="From date"
          className="form-control"
          style={{ width: 'auto', padding: '0.28rem 0.5rem', fontSize: '0.76rem' }}
          value={fromDate}
          onChange={(e) => onFromDateChange(e.target.value)}
        />
        <label htmlFor={`${idPrefix}-to`} style={{ fontSize: '0.73rem', fontWeight: 600, color: 'var(--text-muted)' }}>
          To
        </label>
        <input
          id={`${idPrefix}-to`}
          type="date"
          aria-label="To date"
          className="form-control"
          style={{ width: 'auto', padding: '0.28rem 0.5rem', fontSize: '0.76rem' }}
          value={toDate}
          onChange={(e) => onToDateChange(e.target.value)}
        />
        {hasDates && (
          <button
            type="button"
            className="btn btn-secondary"
            style={{ padding: '0.28rem 0.6rem', fontSize: '0.74rem' }}
            onClick={() => {
              if (onReset) onReset();
              else {
                onFromDateChange('');
                onToDateChange('');
              }
            }}
          >
            <RotateCcw size={12} aria-hidden="true" />
            <span>Reset</span>
          </button>
        )}
      </div>
    </div>
  );
};
