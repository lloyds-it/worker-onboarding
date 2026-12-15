import React, { useState, useMemo, useEffect } from 'react';
import { Camera, Download, CheckSquare, Square, Search, FileCheck2, RefreshCw, PackageCheck, Eye } from 'lucide-react';
import { useWorkers } from '../../context/WorkerContext';
import { STAGE_META } from '../../types/constants';
import { hasWorkerPhoto, hasWorkerAadhaarDoc } from '../../services/validationService';
import { filterWorkersByDateRange } from '../../services/dateFilterUtils';
import { apiGetWorkerPhotos, apiGetWorkerAadhaarDoc } from '../../services/apiService';
import { buildZipBlob, sanitizeZipFilename } from '../../services/zipExport';
import { WorkerPhotoLightbox, downloadWorkerPhoto } from '../common/WorkerPhotoLightbox';
import { downloadAadhaarDocument } from '../common/AadhaarDocUpload';
import { SearchableSelect } from '../common/SearchableSelect';
import { DateFilterBar } from '../common/DateFilterBar';

const PAGE_SIZE = 36;

export const HrPhotoDownloadsPage = () => {
  const {
    workers = [],
    contractors = [],
    ensureWorkerPhotos,
    ensureWorkerAadhaarDoc,
    showToast
  } = useWorkers();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedContractor, setSelectedContractor] = useState('ALL');
  const [stageFilter, setStageFilter] = useState('ALL');
  const [mediaFilter, setMediaFilter] = useState('HAS_PHOTO'); // 'HAS_PHOTO' | 'HAS_AADHAAR' | 'ALL'
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [dateBasis, setDateBasis] = useState('CREATED');
  const [page, setPage] = useState(1);

  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [isDownloadingZip, setIsDownloadingZip] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState('');
  const [lightboxWorkerId, setLightboxWorkerId] = useState(null);

  const contractorOptions = useMemo(() => {
    const names = new Set();
    contractors.forEach(c => c?.companyName && names.add(c.companyName));
    workers.forEach(w => w?.hr?.contractorName && names.add(w.hr.contractorName));
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [contractors, workers]);

  const filteredWorkers = useMemo(() => {
    const dateFiltered = filterWorkersByDateRange(workers, fromDate, toDate, { dateBasis });
    const q = searchQuery.trim().toLowerCase();
    const qCompact = q.replace(/\s+/g, '');

    return dateFiltered.filter(w => {
      if (selectedContractor !== 'ALL' && w.hr?.contractorName !== selectedContractor) return false;
      if (stageFilter !== 'ALL' && String(w.stage) !== String(stageFilter)) return false;
      if (mediaFilter === 'HAS_PHOTO' && !hasWorkerPhoto(w)) return false;
      if (mediaFilter === 'HAS_AADHAAR' && !hasWorkerAadhaarDoc(w)) return false;
      if (q) {
        const hay = [
          w.id,
          w.assignedWorkerId,
          w.hr?.fullName,
          w.hr?.contractorName,
          w.hr?.tokenNumber,
          w.hr?.mobileNumber,
          w.hr?.trade
        ].join(' ').toLowerCase();
        const govCompact = String(w.hr?.idProofRef || '').toLowerCase().replace(/\s+/g, '');
        if (!hay.includes(q) && (!qCompact || !govCompact.includes(qCompact))) return false;
      }
      return true;
    });
  }, [workers, fromDate, toDate, dateBasis, searchQuery, selectedContractor, stageFilter, mediaFilter]);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, selectedContractor, stageFilter, mediaFilter, fromDate, toDate, dateBasis]);

  const totalPages = Math.max(1, Math.ceil(filteredWorkers.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageWorkers = useMemo(
    () => filteredWorkers.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredWorkers, safePage]
  );

  // Hydrate portrait photos lazily for the current page only
  useEffect(() => {
    const missing = pageWorkers
      .filter(w => hasWorkerPhoto(w) && !(w.hr?.photo || w.photo))
      .map(w => w.id);
    if (missing.length > 0) {
      void ensureWorkerPhotos?.(missing);
    }
  }, [pageWorkers, ensureWorkerPhotos]);

  const totalWithPhotoCount = useMemo(() => workers.filter(hasWorkerPhoto).length, [workers]);
  const totalWithAadhaarCount = useMemo(() => workers.filter(hasWorkerAadhaarDoc).length, [workers]);
  const filteredWithPhotoIds = useMemo(() => filteredWorkers.filter(hasWorkerPhoto).map(w => w.id), [filteredWorkers]);

  const toggleSelect = (id) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectVisible = () => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      pageWorkers.forEach(w => next.add(w.id));
      return next;
    });
  };

  const handleSelectAllFiltered = () => {
    const targetIds = (mediaFilter === 'HAS_AADHAAR'
      ? filteredWorkers.filter(hasWorkerAadhaarDoc)
      : filteredWorkers.filter(w => hasWorkerPhoto(w) || hasWorkerAadhaarDoc(w))
    ).map(w => w.id);
    setSelectedIds(new Set(targetIds));
  };

  const handleClearSelection = () => setSelectedIds(new Set());

  const handleDownloadBulkZip = async ({ includeAadhaar = false } = {}) => {
    const idsToExport = selectedIds.size > 0
      ? Array.from(selectedIds)
      : (filteredWithPhotoIds.length > 0 ? filteredWithPhotoIds : filteredWorkers.map(w => w.id));

    const targetWorkers = workers.filter(w => idsToExport.includes(w.id));
    if (targetWorkers.length === 0) {
      showToast?.('Select at least one worker with a photo or Aadhaar document.', 'warning');
      return;
    }

    setIsDownloadingZip(true);
    setDownloadProgress('Preparing worker files...');
    try {
      // 1. Hydrate missing portrait photos in batches of 100
      const photoMap = new Map();
      const missingPhotoIds = [];
      targetWorkers.forEach(w => {
        const direct = w.hr?.photo || w.photo || '';
        if (direct) photoMap.set(w.id, direct);
        else if (hasWorkerPhoto(w)) missingPhotoIds.push(w.id);
      });

      for (let i = 0; i < missingPhotoIds.length; i += 100) {
        const chunk = missingPhotoIds.slice(i, i + 100);
        setDownloadProgress(`Fetching portrait photos (${Math.min(i + chunk.length, missingPhotoIds.length)}/${missingPhotoIds.length})...`);
        const fetched = await apiGetWorkerPhotos(chunk);
        Object.entries(fetched || {}).forEach(([id, dataUrl]) => {
          if (dataUrl) photoMap.set(id, dataUrl);
        });
      }

      // 2. Build ZIP entries
      const zipEntries = [];
      targetWorkers.forEach(w => {
        const empId = w.assignedWorkerId || w.id;
        const namePart = sanitizeZipFilename(w.hr?.fullName || 'Worker', 'Worker');
        const photoDataUrl = photoMap.get(w.id);
        if (photoDataUrl) {
          zipEntries.push({
            name: includeAadhaar ? `photos/${empId}_${namePart}` : `${empId}_${namePart}`,
            dataUrl: photoDataUrl
          });
        }
      });

      if (includeAadhaar) {
        const withAadhaar = targetWorkers.filter(hasWorkerAadhaarDoc);
        for (let i = 0; i < withAadhaar.length; i += 1) {
          const w = withAadhaar[i];
          setDownloadProgress(`Fetching Aadhaar docs (${i + 1}/${withAadhaar.length})...`);
          let docUrl = w.hr?.aadhaarCardUrl || '';
          if (!docUrl) {
            const fetchedDoc = await apiGetWorkerAadhaarDoc(w.id);
            docUrl = fetchedDoc?.aadhaarCardUrl || '';
          }
          if (docUrl) {
            const empId = w.assignedWorkerId || w.id;
            const namePart = sanitizeZipFilename(w.hr?.fullName || 'Worker', 'Worker');
            zipEntries.push({
              name: `aadhaar_docs/${empId}_${namePart}_Aadhaar`,
              dataUrl: docUrl
            });
          }
        }
      }

      if (zipEntries.length === 0) {
        showToast?.('None of the selected workers have uploaded portrait photos or Aadhaar files yet.', 'warning');
        return;
      }

      setDownloadProgress(`Packaging ${zipEntries.length} file(s) into ZIP...`);
      const blob = buildZipBlob(zipEntries);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = includeAadhaar
        ? `Lloyds_Worker_Photos_And_Aadhaar_${new Date().toISOString().slice(0, 10)}.zip`
        : `Lloyds_Worker_Photos_${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1500);

      showToast?.(`Downloaded ZIP archive with ${zipEntries.length} file(s).`, 'success');
    } catch (err) {
      showToast?.(err?.message || 'Failed to generate photo ZIP archive.', 'danger');
    } finally {
      setIsDownloadingZip(false);
      setDownloadProgress('');
    }
  };

  const handleDownloadSingleAadhaar = async (worker) => {
    let url = worker.hr?.aadhaarCardUrl || '';
    let docName = worker.hr?.aadhaarCardName || '';
    if (!url) {
      const fetched = await ensureWorkerAadhaarDoc?.(worker.id);
      url = fetched?.aadhaarCardUrl || '';
      docName = fetched?.aadhaarCardName || docName;
    }
    if (!url) {
      showToast?.('Aadhaar document not available for this worker.', 'warning');
      return;
    }
    downloadAadhaarDocument(url, docName, worker.assignedWorkerId || worker.id, worker.hr?.fullName);
  };

  const lightboxWorker = lightboxWorkerId ? (workers.find(w => w.id === lightboxWorkerId) || null) : null;

  return (
    <div>
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '1rem',
        marginBottom: '1.25rem'
      }}>
        <div>
          <div style={{ fontSize: '0.74rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)' }}>
            Human Resources • Bulk Media &amp; Document Export
          </div>
          <h1 style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
            Multiple Worker Photos &amp; Aadhaar Download Center
          </h1>
          <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
            Filter workers by date, contractor, or stage and export portrait photographs and Aadhaar documents together in a single ZIP archive named by Employee ID.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            id="btn-hr-download-photos-zip"
            className="btn btn-primary"
            disabled={isDownloadingZip}
            style={{ minHeight: '44px' }}
            onClick={() => handleDownloadBulkZip({ includeAadhaar: false })}
          >
            <Download size={16} />
            <span>
              {isDownloadingZip
                ? (downloadProgress || 'Exporting ZIP...')
                : `Download Photos ZIP (${selectedIds.size > 0 ? selectedIds.size : filteredWithPhotoIds.length})`}
            </span>
          </button>
          <button
            type="button"
            id="btn-hr-download-photos-aadhaar-zip"
            className="btn btn-secondary"
            disabled={isDownloadingZip}
            style={{ minHeight: '44px' }}
            onClick={() => handleDownloadBulkZip({ includeAadhaar: true })}
          >
            <PackageCheck size={16} />
            <span>Download Photos + Aadhaar ZIP</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="dashboard-grid" style={{ marginBottom: '1.25rem' }}>
        <div className="stat-card">
          <div className="stat-info">
            <h3>Filtered Workers</h3>
            <div className="stat-value">{filteredWorkers.length}</div>
            <div className="stat-sub">Matching current criteria</div>
          </div>
          <div className="stat-icon" style={{ backgroundColor: 'var(--info-bg)', color: 'var(--info-solid)' }}>
            <Search size={22} />
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-info">
            <h3>Portraits Available</h3>
            <div className="stat-value" style={{ color: 'var(--success-solid)' }}>{totalWithPhotoCount}</div>
            <div className="stat-sub">Across {workers.length} total workers</div>
          </div>
          <div className="stat-icon" style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success-solid)' }}>
            <Camera size={22} />
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-info">
            <h3>Aadhaar Docs Uploaded</h3>
            <div className="stat-value" style={{ color: 'var(--brand-primary)' }}>{totalWithAadhaarCount}</div>
            <div className="stat-sub">Ready for verification/export</div>
          </div>
          <div className="stat-icon" style={{ backgroundColor: 'rgba(211,47,47,0.1)', color: 'var(--brand-primary)' }}>
            <FileCheck2 size={22} />
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-info">
            <h3>Selected for Export</h3>
            <div className="stat-value">{selectedIds.size}</div>
            <div className="stat-sub">0 selected exports all filtered photos</div>
          </div>
          <div className="stat-icon" style={{ backgroundColor: 'var(--bg-surface-subtle)', color: 'var(--text-primary)' }}>
            <CheckSquare size={22} />
          </div>
        </div>
      </div>

      {/* Filters & Selection Toolbar */}
      <div className="form-card" style={{ marginBottom: '1.15rem' }}>
        <div className="form-grid" style={{ marginBottom: '0.85rem' }}>
          <div className="form-group">
            <label htmlFor="hr-photos-search">Search Worker</label>
            <input
              id="hr-photos-search"
              type="text"
              className="form-input"
              placeholder="Name, Employee ID, Token, Mobile..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <div className="form-group">
            <label htmlFor="hr-photos-contractor">Contractor Agency</label>
            <SearchableSelect
              id="hr-photos-contractor"
              className="form-select"
              value={selectedContractor}
              onChange={(e) => setSelectedContractor(e.target.value)}
            >
              <option value="ALL">All Contractors ({contractorOptions.length})</option>
              {contractorOptions.map(name => (
                <option key={name} value={name}>{name}</option>
              ))}
            </SearchableSelect>
          </div>
          <div className="form-group">
            <label htmlFor="hr-photos-stage">Stage</label>
            <SearchableSelect
              id="hr-photos-stage"
              className="form-select"
              value={stageFilter}
              onChange={(e) => setStageFilter(e.target.value)}
            >
              <option value="ALL">All Stages</option>
              {Object.entries(STAGE_META).map(([stageKey, meta]) => (
                <option key={stageKey} value={stageKey}>{meta.title}</option>
              ))}
            </SearchableSelect>
          </div>
          <div className="form-group">
            <label htmlFor="hr-photos-media-filter">Document Availability</label>
            <SearchableSelect
              id="hr-photos-media-filter"
              className="form-select"
              value={mediaFilter}
              onChange={(e) => setMediaFilter(e.target.value)}
            >
              <option value="HAS_PHOTO">With Portrait Photo ({workers.filter(hasWorkerPhoto).length})</option>
              <option value="HAS_AADHAAR">With Aadhaar Document ({totalWithAadhaarCount})</option>
              <option value="ALL">All Workers ({workers.length})</option>
            </SearchableSelect>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
          <DateFilterBar
            idPrefix="hr-photos-date"
            fromDate={fromDate}
            toDate={toDate}
            onFromDateChange={setFromDate}
            onToDateChange={setToDate}
            onReset={() => {
              setFromDate('');
              setToDate('');
            }}
            dateBasis={dateBasis}
            onDateBasisChange={setDateBasis}
            showDateBasis={true}
          />

          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary" style={{ minHeight: '40px', fontSize: '0.78rem' }} onClick={handleSelectVisible}>
              <CheckSquare size={14} />
              <span>Select Page ({pageWorkers.length})</span>
            </button>
            <button type="button" className="btn btn-secondary" style={{ minHeight: '40px', fontSize: '0.78rem' }} onClick={handleSelectAllFiltered}>
              <span>Select All Filtered ({filteredWorkers.length})</span>
            </button>
            {selectedIds.size > 0 && (
              <button type="button" className="btn btn-secondary" style={{ minHeight: '40px', fontSize: '0.78rem' }} onClick={handleClearSelection}>
                <Square size={14} />
                <span>Clear Selection</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Photo Grid */}
      {pageWorkers.length === 0 ? (
        <div className="form-card" style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-muted)' }}>
          No workers matched the selected media or date filters.
        </div>
      ) : (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 245px), 1fr))',
          gap: '0.9rem'
        }}>
          {pageWorkers.map(w => {
            const isSelected = selectedIds.has(w.id);
            const photoUrl = w.hr?.photo || w.photo || '';
            const hasPhoto = hasWorkerPhoto(w);
            const hasAadhaar = hasWorkerAadhaarDoc(w);
            return (
              <div
                key={w.id}
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  border: isSelected ? '2px solid var(--brand-primary)' : '1px solid var(--border-light)',
                  borderRadius: 'var(--radius-md)',
                  padding: '0.85rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.65rem',
                  boxShadow: isSelected ? 'var(--shadow-md)' : 'var(--shadow-sm)'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 700, minHeight: '32px' }}>
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelect(w.id)}
                      style={{ width: '18px', height: '18px', accentColor: 'var(--brand-primary)' }}
                    />
                    <span style={{ fontFamily: 'var(--font-family-mono)' }}>{w.assignedWorkerId || w.id}</span>
                  </label>
                  <span className="badge badge-neutral" style={{ fontSize: '0.68rem' }}>
                    {STAGE_META[w.stage]?.title || `Stage ${w.stage}`}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  <div
                    onClick={() => photoUrl && setLightboxWorkerId(w.id)}
                    style={{
                      width: '68px',
                      height: '82px',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-medium)',
                      backgroundColor: 'var(--bg-surface-subtle)',
                      overflow: 'hidden',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      cursor: photoUrl ? 'pointer' : 'default'
                    }}
                  >
                    {photoUrl ? (
                      <img src={photoUrl} alt={w.hr?.fullName || 'Worker'} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : hasPhoto ? (
                      <RefreshCw size={18} color="var(--text-muted)" style={{ animation: 'spin 1.2s linear infinite' }} />
                    ) : (
                      <Camera size={22} color="var(--text-muted)" />
                    )}
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 800, fontSize: '0.88rem', color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {w.hr?.fullName || 'Unnamed'}
                    </div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {w.hr?.contractorName || '—'}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                      {w.hr?.trade || 'No Trade'}
                    </div>
                    {hasAadhaar && (
                      <span className="badge badge-success" style={{ marginTop: '4px', fontSize: '0.65rem' }}>
                        Aadhaar Uploaded
                      </span>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginTop: 'auto' }}>
                  {photoUrl && (
                    <>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ flex: '1 1 80px', minHeight: '36px', fontSize: '0.74rem', padding: '0.35rem 0.5rem' }}
                        onClick={() => setLightboxWorkerId(w.id)}
                      >
                        <Eye size={13} />
                        <span>View</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ flex: '1 1 90px', minHeight: '36px', fontSize: '0.74rem', padding: '0.35rem 0.5rem' }}
                        onClick={() => downloadWorkerPhoto(photoUrl, w, w.assignedWorkerId || w.id)}
                      >
                        <Download size={13} />
                        <span>Photo</span>
                      </button>
                    </>
                  )}
                  {hasAadhaar && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ flex: '1 1 100%', minHeight: '36px', fontSize: '0.74rem', padding: '0.35rem 0.5rem' }}
                      onClick={() => handleDownloadSingleAadhaar(w)}
                    >
                      <FileCheck2 size={13} />
                      <span>Download Aadhaar</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.75rem',
          marginTop: '1.25rem',
          padding: '0.75rem 1rem',
          backgroundColor: 'var(--bg-surface)',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--border-light)'
        }}>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
            Page {safePage} of {totalPages} ({filteredWorkers.length} workers)
          </div>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={safePage <= 1}
              style={{ minHeight: '40px' }}
              onClick={() => setPage(p => Math.max(1, p - 1))}
            >
              Previous
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={safePage >= totalPages}
              style={{ minHeight: '40px' }}
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
            >
              Next
            </button>
          </div>
        </div>
      )}

      <WorkerPhotoLightbox
        isOpen={Boolean(lightboxWorker)}
        onClose={() => setLightboxWorkerId(null)}
        photo={lightboxWorker?.hr?.photo || lightboxWorker?.photo}
        worker={lightboxWorker}
      />
    </div>
  );
};
