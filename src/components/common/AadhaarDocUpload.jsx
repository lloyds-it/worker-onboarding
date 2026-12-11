import React, { useRef, useState, useEffect } from 'react';
import { FileCheck2, Upload, Eye, Download, Trash2, FileText, X, RefreshCw } from 'lucide-react';
import { ModalDialog } from './ModalDialog';

const MAX_PDF_BYTES = 3500000;
const MAX_IMAGE_RAW_BYTES = 12000000;

const compressImageFileToDataUrl = (file, maxWidth = 1280, quality = 0.78) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const scale = img.width > maxWidth ? (maxWidth / img.width) : 1;
          const width = Math.max(1, Math.round(img.width * scale));
          const height = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          const out = canvas.toDataURL('image/jpeg', quality);
          resolve(out);
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Could not read selected file.'));
    reader.readAsDataURL(file);
  });

const readPdfFileAsDataUrl = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read PDF file.'));
    reader.readAsDataURL(file);
  });

export const downloadAadhaarDocument = (dataUrl, fileName = '', workerId = '', workerName = '') => {
  if (!dataUrl || typeof document === 'undefined') return;
  const isPdf = /^data:application\/pdf/i.test(dataUrl);
  const ext = isPdf ? 'pdf' : 'jpg';
  const cleanEmp = String(workerId || 'WORKER').replace(/[^a-zA-Z0-9_-]/g, '_');
  const cleanName = String(workerName || '').trim().replace(/[^a-zA-Z0-9_-]+/g, '_');
  const cleanCustom = String(fileName || '').replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const finalName = `${cleanEmp}${cleanName ? `_${cleanName}` : ''}_${cleanCustom || 'Aadhaar_ID'}.${ext}`;

  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = finalName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

export const AadhaarDocUpload = ({
  aadhaarCardUrl = '',
  aadhaarCardName = '',
  hasAadhaarDoc = false,
  onChange,
  onFetchExisting = null,
  isReadOnly = false,
  workerId = '',
  workerName = ''
}) => {
  const fileInputRef = useRef(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isFetchingExisting, setIsFetchingExisting] = useState(false);

  useEffect(() => {
    if (hasAadhaarDoc && !aadhaarCardUrl && onFetchExisting && !isFetchingExisting) {
      setIsFetchingExisting(true);
      Promise.resolve(onFetchExisting())
        .catch(() => {})
        .finally(() => setIsFetchingExisting(false));
    }
  }, [hasAadhaarDoc, aadhaarCardUrl, onFetchExisting]);

  const isPdf = /^data:application\/pdf/i.test(aadhaarCardUrl || '');
  const isImage = /^data:image\//i.test(aadhaarCardUrl || '');

  const handleFileSelected = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg('');
    const mime = String(file.type || '').toLowerCase();
    const isPdfFile = mime === 'application/pdf' || /\.pdf$/i.test(file.name || '');
    const isImgFile = mime.startsWith('image/');

    if (!isPdfFile && !isImgFile) {
      setErrorMsg('Only JPEG, PNG, WEBP images or PDF documents are supported.');
      return;
    }
    if (isPdfFile && file.size > MAX_PDF_BYTES) {
      setErrorMsg('PDF size must be under 3.5 MB.');
      return;
    }
    if (isImgFile && file.size > MAX_IMAGE_RAW_BYTES) {
      setErrorMsg('Source image must be under 12 MB.');
      return;
    }

    setIsProcessing(true);
    try {
      const dataUrl = isPdfFile
        ? await readPdfFileAsDataUrl(file)
        : await compressImageFileToDataUrl(file);
      onChange?.(dataUrl, file.name || (isPdfFile ? 'aadhaar_card.pdf' : 'aadhaar_card.jpg'), false);
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to process Aadhaar document.');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div style={{
      padding: '0.9rem 1rem',
      borderRadius: 'var(--radius-md)',
      border: '1px solid var(--border-medium)',
      backgroundColor: 'var(--bg-surface-subtle)',
      marginBottom: '1rem'
    }}>
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '0.75rem'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0, flex: '1 1 240px' }}>
          <div style={{
            width: '48px',
            height: '48px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-medium)',
            backgroundColor: 'var(--bg-surface)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
            flexShrink: 0
          }}>
            {isImage ? (
              <img
                src={aadhaarCardUrl}
                alt="Aadhaar document thumbnail"
                style={{ width: '100%', height: '100%', objectFit: 'cover', cursor: 'pointer' }}
                onClick={() => setIsPreviewOpen(true)}
              />
            ) : isPdf ? (
              <FileText size={22} color="#DC2626" />
            ) : (
              <FileCheck2 size={22} color="var(--text-muted)" />
            )}
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              Aadhaar / Govt ID Card Upload <span style={{ fontWeight: 500, color: 'var(--text-muted)' }}>(Optional)</span>
            </div>
            <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', wordBreak: 'break-word' }}>
              {aadhaarCardUrl ? (
                <span style={{ color: 'var(--success-solid)', fontWeight: 700 }}>
                  Attached: {aadhaarCardName || (isPdf ? 'Aadhaar Document (PDF)' : 'Aadhaar Image')}
                </span>
              ) : hasAadhaarDoc ? (
                <span>Document on server — {isFetchingExisting ? 'loading preview...' : 'click Load to preview'}</span>
              ) : (
                <span>Upload Aadhaar scan/photo or PDF (JPEG, PNG, PDF up to 3.5 MB)</span>
              )}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
          {aadhaarCardUrl && (
            <>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ minHeight: '44px', padding: '0.45rem 0.75rem', fontSize: '0.78rem' }}
                onClick={() => setIsPreviewOpen(true)}
              >
                <Eye size={15} />
                <span>View</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ minHeight: '44px', padding: '0.45rem 0.75rem', fontSize: '0.78rem' }}
                onClick={() => downloadAadhaarDocument(aadhaarCardUrl, aadhaarCardName, workerId, workerName)}
              >
                <Download size={15} />
                <span>Download</span>
              </button>
            </>
          )}

          {!aadhaarCardUrl && hasAadhaarDoc && onFetchExisting && (
            <button
              type="button"
              className="btn btn-secondary"
              style={{ minHeight: '44px', padding: '0.45rem 0.75rem', fontSize: '0.78rem' }}
              disabled={isFetchingExisting}
              onClick={() => onFetchExisting()}
            >
              <RefreshCw size={14} style={{ animation: isFetchingExisting ? 'spin 1s linear infinite' : 'none' }} />
              <span>{isFetchingExisting ? 'Loading...' : 'Load Document'}</span>
            </button>
          )}

          {!isReadOnly && (
            <>
              <input
                ref={fileInputRef}
                id="hr-aadhaar-file-input"
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                onChange={handleFileSelected}
                style={{ display: 'none' }}
              />
              <button
                type="button"
                id="btn-hr-aadhaar-upload"
                className="btn btn-secondary"
                disabled={isProcessing}
                style={{ minHeight: '44px', padding: '0.45rem 0.85rem', fontSize: '0.78rem' }}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={15} />
                <span>{isProcessing ? 'Processing...' : (aadhaarCardUrl || hasAadhaarDoc ? 'Replace Aadhaar' : 'Upload Aadhaar')}</span>
              </button>
              {(aadhaarCardUrl || hasAadhaarDoc) && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ minHeight: '44px', padding: '0.45rem 0.75rem', fontSize: '0.78rem', color: 'var(--danger-solid)' }}
                  onClick={() => onChange?.('', '', true)}
                >
                  <Trash2 size={15} />
                  <span>Remove</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="error-text" style={{ marginTop: '0.45rem', fontWeight: 600 }}>
          {errorMsg}
        </div>
      )}

      {isPreviewOpen && aadhaarCardUrl && (
        <ModalDialog
          maxWidth="760px"
          onClose={() => setIsPreviewOpen(false)}
          ariaLabelledBy="aadhaar-doc-preview-title"
        >
          <div className="modal-header">
            <h3 id="aadhaar-doc-preview-title" style={{ margin: 0, fontSize: '1rem', fontWeight: 800 }}>
              Aadhaar / Govt ID Document — {workerName || workerId || 'Candidate'}
            </h3>
            <button
              type="button"
              className="modal-close-btn"
              aria-label="Close document preview"
              onClick={() => setIsPreviewOpen(false)}
            >
              <X size={18} />
            </button>
          </div>
          <div className="modal-body" style={{ textAlign: 'center', maxHeight: '70vh', overflow: 'auto' }}>
            {isPdf ? (
              <iframe
                title="Aadhaar PDF Preview"
                src={aadhaarCardUrl}
                style={{ width: '100%', height: '62vh', border: '1px solid var(--border-light)', borderRadius: 'var(--radius-sm)' }}
              />
            ) : (
              <img
                src={aadhaarCardUrl}
                alt="Aadhaar / Govt ID Full Preview"
                style={{ maxWidth: '100%', maxHeight: '62vh', borderRadius: 'var(--radius-sm)', objectFit: 'contain' }}
              />
            )}
          </div>
          <div className="modal-footer">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => downloadAadhaarDocument(aadhaarCardUrl, aadhaarCardName, workerId, workerName)}
            >
              <Download size={15} />
              <span>Download Document</span>
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setIsPreviewOpen(false)}>
              Close
            </button>
          </div>
        </ModalDialog>
      )}
    </div>
  );
};
