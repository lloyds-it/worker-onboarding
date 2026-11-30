import React, { useEffect } from 'react';
import { Download, X, Upload, User } from 'lucide-react';

export const getWorkerPhotoFilename = (worker, fallbackId = '') => {
  const rawId = String(
    worker?.assignedWorkerId ||
    worker?.id ||
    fallbackId ||
    'WORKER_PHOTO'
  ).trim();
  const safeBase = (rawId || 'WORKER_PHOTO').replace(/[^A-Za-z0-9_-]/g, '_');
  return safeBase;
};

export const downloadWorkerPhoto = (photoSrc, worker = null, fallbackId = '') => {
  if (!photoSrc) return;
  const baseName = getWorkerPhotoFilename(worker, fallbackId);
  let ext = 'jpg';
  if (photoSrc.startsWith('data:image/png')) ext = 'png';
  else if (photoSrc.startsWith('data:image/svg')) ext = 'svg';
  else if (photoSrc.startsWith('data:image/webp')) ext = 'webp';

  const fileName = `${baseName}.${ext}`;

  const triggerDownload = (href, shouldRevoke = false) => {
    const link = document.createElement('a');
    link.href = href;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    if (shouldRevoke) {
      setTimeout(() => URL.revokeObjectURL(href), 1000);
    }
  };

  if (photoSrc.startsWith('data:')) {
    triggerDownload(photoSrc, false);
    return;
  }

  fetch(photoSrc)
    .then(res => res.blob())
    .then(blob => {
      const objUrl = URL.createObjectURL(blob);
      triggerDownload(objUrl, true);
    })
    .catch(() => {
      triggerDownload(photoSrc, false);
    });
};

export const WorkerPhotoLightbox = ({
  isOpen,
  onClose,
  photo,
  worker = null,
  workerName = '',
  workerId = '',
  onReplacePhoto = null
}) => {
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !photo) return null;

  const displayName = worker?.hr?.fullName || workerName || 'Worker Portrait';
  const displayId = worker?.assignedWorkerId || worker?.id || workerId || 'Pending ID';
  const downloadFileBase = getWorkerPhotoFilename(worker, workerId);

  return (
    <div
      className="no-print"
      onClick={() => onClose?.()}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.8)',
        backdropFilter: 'blur(3px)',
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1.25rem'
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: 'var(--bg-surface, #FFFFFF)',
          borderRadius: '14px',
          border: '1px solid var(--border-medium, #CBD5E1)',
          maxWidth: '520px',
          width: '100%',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.45)',
          overflow: 'hidden'
        }}
      >
        {/* Modal Header */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0.9rem 1.25rem',
          borderBottom: '1px solid var(--border-light, #E2E8F0)',
          backgroundColor: 'var(--bg-surface-subtle, #F8FAFC)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0 }}>
            <User size={18} color="var(--brand-primary, #E82329)" />
            <div style={{ minWidth: 0 }}>
              <div style={{
                fontWeight: 800,
                fontSize: '0.95rem',
                color: 'var(--text-primary, #0F172A)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis'
              }}>
                {displayName}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted, #64748B)', fontFamily: 'var(--font-family-mono)' }}>
                Worker ID: <strong>{displayId}</strong>
                {worker?.id && worker?.assignedWorkerId && worker.id !== worker.assignedWorkerId ? ` • Ref: ${worker.id}` : ''}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-secondary"
            style={{ padding: '0.35rem 0.55rem' }}
            onClick={() => onClose?.()}
            aria-label="Close photo preview"
          >
            <X size={16} />
          </button>
        </div>

        {/* Enlarged Photo Preview */}
        <div style={{
          padding: '1.25rem',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          backgroundColor: '#0F172A'
        }}>
          <img
            src={photo}
            alt={displayName}
            style={{
              maxWidth: '100%',
              maxHeight: '62vh',
              width: 'auto',
              height: 'auto',
              objectFit: 'contain',
              borderRadius: '8px',
              border: '2px solid rgba(255,255,255,0.2)',
              backgroundColor: '#FFFFFF'
            }}
          />
        </div>

        {/* Modal Footer */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.65rem',
          flexWrap: 'wrap',
          padding: '0.9rem 1.25rem',
          borderTop: '1px solid var(--border-light, #E2E8F0)',
          backgroundColor: 'var(--bg-surface, #FFFFFF)'
        }}>
          {onReplacePhoto && (
            <button
              type="button"
              className="btn btn-secondary"
              style={{ fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
              onClick={() => {
                onClose?.();
                onReplacePhoto();
              }}
            >
              <Upload size={14} />
              <span>Change / Replace Photo</span>
            </button>
          )}

          <div style={{ display: 'flex', gap: '0.5rem', marginLeft: 'auto' }}>
            <button
              type="button"
              className="btn btn-primary"
              style={{ fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
              onClick={() => downloadWorkerPhoto(photo, worker, workerId)}
              title={`Download photo as ${downloadFileBase}`}
            >
              <Download size={14} />
              <span>Download ({downloadFileBase})</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ fontSize: '0.8rem' }}
              onClick={() => onClose?.()}
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
