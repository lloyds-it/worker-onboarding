import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Camera, Upload, Trash2, RefreshCw, CheckCircle2, User, Sparkles, X, Download, ZoomIn, ZoomOut, Crop, RotateCw } from 'lucide-react';
import { WorkerPhotoLightbox, downloadWorkerPhoto, getWorkerPhotoFilename } from './WorkerPhotoLightbox';

// Passport photo dimensions matching the Gate Pass ID card aspect ratio (120 x 130 -> 360 x 390)
const CROP_VIEW_W = 288;
const CROP_VIEW_H = 312;
const EXPORT_W = 360;
const EXPORT_H = 390;

// Preset high quality vector portraits for fast demo testing
const SAMPLE_AVATARS = [
  {
    name: 'Industrial Worker 1',
    url: 'data:image/svg+xml;utf8,' + encodeURIComponent(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200">
        <rect width="200" height="200" fill="#E2E8F0"/>
        <path d="M40 200 L40 160 Q40 140 70 135 L100 145 L130 135 Q160 140 160 160 L160 200 Z" fill="#1E3A8A"/>
        <path d="M85 142 L100 150 L115 142 L115 180 L85 180 Z" fill="#3B82F6"/>
        <rect x="55" y="155" width="90" height="8" fill="#FACC15"/>
        <rect x="88" y="115" width="24" height="28" fill="#D97706" rx="4"/>
        <ellipse cx="100" cy="90" rx="35" ry="42" fill="#D97706"/>
        <path d="M68 85 Q70 52 100 52 Q130 52 132 85 Q115 62 100 62 Q85 62 68 85 Z" fill="#1E293B"/>
        <circle cx="86" cy="88" r="4" fill="#0F172A"/>
        <circle cx="114" cy="88" r="4" fill="#0F172A"/>
        <path d="M78 81 Q86 78 94 81" stroke="#0F172A" stroke-width="2.5" fill="none" stroke-linecap="round"/>
        <path d="M106 81 Q114 78 122 81" stroke="#0F172A" stroke-width="2.5" fill="none" stroke-linecap="round"/>
        <path d="M100 87 L98 98 L103 98" stroke="#B45309" stroke-width="2" fill="none" stroke-linecap="round"/>
        <path d="M85 108 Q100 104 115 108 Q100 114 85 108 Z" fill="#1E293B"/>
        <path d="M89 116 Q100 120 111 116" stroke="#92400E" stroke-width="2" fill="none" stroke-linecap="round"/>
        <path d="M62 68 Q100 32 138 68 Q144 70 140 75 L60 75 Q56 70 62 68 Z" fill="#EAB308"/>
        <rect x="56" y="73" width="88" height="6" fill="#CA8A04" rx="3"/>
        <path d="M96 40 L104 40 L103 68 L97 68 Z" fill="#FDE047"/>
      </svg>
    `)
  },
  {
    name: 'Industrial Worker 2',
    url: 'data:image/svg+xml;utf8,' + encodeURIComponent(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200">
        <rect width="200" height="200" fill="#F1F5F9"/>
        <path d="M40 200 L40 160 Q40 140 70 135 L100 145 L130 135 Q160 140 160 160 L160 200 Z" fill="#DC2626"/>
        <rect x="55" y="160" width="90" height="8" fill="#F8FAFC"/>
        <rect x="88" y="115" width="24" height="28" fill="#C2410C" rx="4"/>
        <ellipse cx="100" cy="90" rx="35" ry="42" fill="#C2410C"/>
        <path d="M68 85 Q70 52 100 52 Q130 52 132 85 Q115 62 100 62 Q85 62 68 85 Z" fill="#0F172A"/>
        <circle cx="86" cy="88" r="4" fill="#0F172A"/>
        <circle cx="114" cy="88" r="4" fill="#0F172A"/>
        <path d="M78 81 Q86 78 94 81" stroke="#0F172A" stroke-width="2.5" fill="none" stroke-linecap="round"/>
        <path d="M106 81 Q114 78 122 81" stroke="#0F172A" stroke-width="2.5" fill="none" stroke-linecap="round"/>
        <path d="M100 87 L98 98 L103 98" stroke="#9A3412" stroke-width="2" fill="none" stroke-linecap="round"/>
        <path d="M62 68 Q100 32 138 68 Q144 70 140 75 L60 75 Q56 70 62 68 Z" fill="#F8FAFC"/>
        <rect x="56" y="73" width="88" height="6" fill="#CBD5E1" rx="3"/>
        <path d="M96 40 L104 40 L103 68 L97 68 Z" fill="#E2E8F0"/>
      </svg>
    `)
  }
];

const drawCroppedFrame = (canvas, img, { targetW, targetH, zoom, offsetX, offsetY, rotation }) => {
  if (!canvas || !img) return;
  const ctx = canvas.getContext('2d');
  const scaleOut = targetW / CROP_VIEW_W;
  const rad = ((rotation % 360) * Math.PI) / 180;
  const rotated = Math.abs(rotation % 180) === 90;
  const effW = rotated ? img.height : img.width;
  const effH = rotated ? img.width : img.height;
  const baseScale = Math.max(CROP_VIEW_W / (effW || 1), CROP_VIEW_H / (effH || 1));
  const drawScale = baseScale * zoom * scaleOut;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.save();
  ctx.translate((CROP_VIEW_W / 2 + offsetX) * scaleOut, (CROP_VIEW_H / 2 + offsetY) * scaleOut);
  ctx.rotate(rad);
  ctx.drawImage(
    img,
    -(img.width * drawScale) / 2,
    -(img.height * drawScale) / 2,
    img.width * drawScale,
    img.height * drawScale
  );
  ctx.restore();
};

export const WorkerPhotoUpload = ({
  photo,
  onChange,
  isReadOnly = false,
  required = true,
  allowDemoPresets = false,
  label = 'Worker Photo (Passport Size for Gate Pass)',
  workerId = '',
  workerName = ''
}) => {
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [isNativeCameraMode, setIsNativeCameraMode] = useState(false);
  const [facingMode, setFacingMode] = useState('environment'); // 'user' (Front Camera) | 'environment' (Back Camera)
  const [videoDevices, setVideoDevices] = useState([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [cameraError, setCameraError] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showLightbox, setShowLightbox] = useState(false);

  // Interactive Zoom & Crop state
  const [cropSource, setCropSource] = useState(null);
  const [cropZoom, setCropZoom] = useState(1);
  const [cropRotation, setCropRotation] = useState(0);
  const [cropOffset, setCropOffset] = useState({ x: 0, y: 0 });
  const cropImgRef = useRef(null);
  const cropCanvasRef = useRef(null);
  const panStateRef = useRef({ active: false, startX: 0, startY: 0, origX: 0, origY: 0 });

  const fileInputRef = useRef(null);
  const nativeCameraInputRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const openCropperWithDataUrl = useCallback((dataUrl) => {
    if (!dataUrl) return;
    const img = new Image();
    img.onload = () => {
      cropImgRef.current = img;
      setCropZoom(1);
      setCropRotation(0);
      setCropOffset({ x: 0, y: 0 });
      setCropSource(dataUrl);
    };
    img.src = dataUrl;
  }, []);

  const readFileIntoCropper = (fileOrBlob) => {
    if (!fileOrBlob) return;
    if (typeof File !== 'undefined' && fileOrBlob instanceof File) {
      const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
      if (fileOrBlob.type && !allowedTypes.includes(fileOrBlob.type.toLowerCase())) {
        setCameraError('Unsupported image type. Please upload JPEG, PNG, or WebP photographs.');
        return;
      }
      if (fileOrBlob.size > 10 * 1024 * 1024) {
        setCameraError('Image exceeds 10 MB size limit. Please select a smaller photograph.');
        return;
      }
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      if (e.target?.result) {
        openCropperWithDataUrl(e.target.result);
      }
    };
    reader.readAsDataURL(fileOrBlob);
  };

  // Render live crop canvas whenever zoom, offset, or rotation changes
  useEffect(() => {
    if (!cropSource || !cropImgRef.current || !cropCanvasRef.current) return;
    drawCroppedFrame(cropCanvasRef.current, cropImgRef.current, {
      targetW: CROP_VIEW_W,
      targetH: CROP_VIEW_H,
      zoom: cropZoom,
      offsetX: cropOffset.x,
      offsetY: cropOffset.y,
      rotation: cropRotation
    });
  }, [cropSource, cropZoom, cropOffset, cropRotation]);

  const clampOffset = useCallback((nextX, nextY, nextZoom = cropZoom, nextRot = cropRotation) => {
    const img = cropImgRef.current;
    if (!img) return { x: nextX, y: nextY };
    const rotated = Math.abs(nextRot % 180) === 90;
    const effW = rotated ? img.height : img.width;
    const effH = rotated ? img.width : img.height;
    const baseScale = Math.max(CROP_VIEW_W / (effW || 1), CROP_VIEW_H / (effH || 1));
    const dispW = effW * baseScale * nextZoom;
    const dispH = effH * baseScale * nextZoom;
    const maxX = Math.max(80, Math.abs(dispW - CROP_VIEW_W) / 2 + 40);
    const maxY = Math.max(80, Math.abs(dispH - CROP_VIEW_H) / 2 + 40);
    return {
      x: Math.max(-maxX, Math.min(maxX, nextX)),
      y: Math.max(-maxY, Math.min(maxY, nextY))
    };
  }, [cropZoom, cropRotation]);

  const handleCropPointerDown = (e) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    panStateRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: cropOffset.x,
      origY: cropOffset.y
    };
  };

  const handleCropPointerMove = (e) => {
    if (!panStateRef.current.active) return;
    const dx = e.clientX - panStateRef.current.startX;
    const dy = e.clientY - panStateRef.current.startY;
    setCropOffset(clampOffset(panStateRef.current.origX + dx, panStateRef.current.origY + dy));
  };

  const handleCropPointerUp = (e) => {
    panStateRef.current.active = false;
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch (err) { }
  };

  const handleCropWheel = (e) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.12 : -0.12;
    setCropZoom(prev => {
      const next = Math.max(0.75, Math.min(3.5, Number((prev + delta).toFixed(2))));
      setCropOffset(cur => clampOffset(cur.x, cur.y, next, cropRotation));
      return next;
    });
  };

  const applyCropAndSave = () => {
    if (!cropImgRef.current) return;
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = EXPORT_W;
    exportCanvas.height = EXPORT_H;
    drawCroppedFrame(exportCanvas, cropImgRef.current, {
      targetW: EXPORT_W,
      targetH: EXPORT_H,
      zoom: cropZoom,
      offsetX: cropOffset.x,
      offsetY: cropOffset.y,
      rotation: cropRotation
    });
    const compressedDataUrl = exportCanvas.toDataURL('image/jpeg', 0.9);
    onChange(compressedDataUrl);
    setCropSource(null);
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      readFileIntoCropper(file);
    }
    // Reset input so selecting the exact same file again still triggers onChange
    e.target.value = '';
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    if (!isReadOnly) setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (isReadOnly) return;
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      readFileIntoCropper(file);
    }
  };

  const stopCameraTracksOnly = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
  };

  const stopCamera = () => {
    stopCameraTracksOnly();
    setIsCameraActive(false);
    setIsNativeCameraMode(false);
  };

  const refreshVideoDevices = async () => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return [];
      const list = await navigator.mediaDevices.enumerateDevices();
      const cams = list.filter(d => d.kind === 'videoinput');
      setVideoDevices(cams);
      return cams;
    } catch (e) {
      return [];
    }
  };

  // Open Camera supporting choice of either Front ('user') or Back ('environment') lens
  const startCamera = async (targetMode = facingMode, explicitDeviceId = null) => {
    setCameraError(null);
    stopCameraTracksOnly();

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        // Show Front/Back selector modal backed by native mobile camera capture on non-HTTPS LAN hosts
        setFacingMode(targetMode);
        setIsNativeCameraMode(true);
        setIsCameraActive(true);
        return;
      }
      setIsNativeCameraMode(false);

      let stream = null;
      if (explicitDeviceId) {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { deviceId: { exact: explicitDeviceId }, width: { ideal: 960 }, height: { ideal: 960 } },
          audio: false
        });
      } else {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { exact: targetMode }, width: { ideal: 960 }, height: { ideal: 960 } },
            audio: false
          });
        } catch (exactErr) {
          // Laptop/single-camera fallback when exact facingMode is unavailable
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: targetMode }, width: { ideal: 960 }, height: { ideal: 960 } },
            audio: false
          });
        }
      }

      streamRef.current = stream;
      setFacingMode(targetMode);
      const activeTrack = stream.getVideoTracks()[0];
      const activeId = activeTrack?.getSettings?.().deviceId || explicitDeviceId || '';
      if (activeId) setSelectedDeviceId(activeId);

      setIsCameraActive(true);
      await refreshVideoDevices();

      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(console.warn);
        }
      }, 80);
    } catch (err) {
      console.warn('Camera error:', err);
      setCameraError(err.message || 'Unable to access selected camera. Try switching Front/Back or uploading an image.');
    }
  };

  const handleSwitchFacingMode = (nextMode) => {
    setFacingMode(nextMode);
    if (videoDevices.length > 1) {
      const matchHint = nextMode === 'environment'
        ? videoDevices.find(d => /back|rear|environment/i.test(d.label || ''))
        : videoDevices.find(d => /front|user|facetime|integrated/i.test(d.label || ''));
      if (matchHint && matchHint.deviceId !== selectedDeviceId) {
        void startCamera(nextMode, matchHint.deviceId);
        return;
      }
      // Cycle to a different camera device if labels don't specify Front/Back
      const other = videoDevices.find(d => d.deviceId !== selectedDeviceId);
      if (!/back|rear|environment|front|user/i.test(videoDevices.map(d => d.label).join(' ')) && other) {
        void startCamera(nextMode, other.deviceId);
        return;
      }
    }
    void startCamera(nextMode);
  };

  const capturePhoto = () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 480;
    const canvas = document.createElement('canvas');
    canvas.width = vw;
    canvas.height = vh;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, vw, vh);
    const fullFrameDataUrl = canvas.toDataURL('image/jpeg', 0.92);
    stopCamera();
    // Open captured frame directly in Zoom & Crop so operator can frame/zoom before saving
    openCropperWithDataUrl(fullFrameDataUrl);
  };

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(track => track.stop());
      }
    };
  }, []);

  return (
    <div style={{
      backgroundColor: 'var(--bg-surface-subtle, #F8FAFC)',
      border: isDragging ? '2px dashed var(--brand-primary, #E82329)' : '1px solid var(--border-medium, #E2E8F0)',
      borderRadius: 'var(--radius-md, 8px)',
      padding: '1.25rem',
      marginBottom: '1.5rem',
      transition: 'all 0.2s ease'
    }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Camera size={18} color="var(--brand-primary, #E82329)" />
          <label style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-primary, #0F172A)', margin: 0 }}>
            {label} {required && <span style={{ color: 'var(--brand-primary, #E82329)' }}>*</span>}
          </label>
        </div>
        {photo && (
          <span className="badge badge-success" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.72rem' }}>
            <CheckCircle2 size={12} />
            Photo Attached for ID Card
          </span>
        )}
      </div>

      <div style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '1.5rem'
      }}>
        {/* Photo Box matching ID Card specifications */}
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          style={{
            width: '120px',
            height: '130px',
            border: photo ? '2px solid #0F172A' : '2px dashed #94A3B8',
            backgroundColor: '#FFFFFF',
            borderRadius: '4px',
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            position: 'relative',
            boxShadow: '0 2px 8px rgba(0,0,0,0.08)',
            cursor: photo ? 'zoom-in' : (!isReadOnly ? 'pointer' : 'default'),
            flexShrink: 0
          }}
          onClick={() => {
            if (photo) {
              setShowLightbox(true);
            } else if (!isReadOnly && !isCameraActive && fileInputRef.current) {
              fileInputRef.current.click();
            }
          }}
          title={photo ? 'Click to view bigger photo or download by Worker ID' : (!isReadOnly ? 'Click or drag & drop photo here' : undefined)}
        >
          {photo ? (
            <>
              <img
                src={photo}
                alt="Worker Photograph"
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
              <span style={{
                position: 'absolute',
                bottom: '4px',
                right: '4px',
                backgroundColor: 'rgba(15, 23, 42, 0.72)',
                color: '#FFFFFF',
                borderRadius: '4px',
                padding: '2px 4px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '2px',
                fontSize: '0.6rem',
                fontWeight: 700
              }}>
                <ZoomIn size={10} />
              </span>
            </>
          ) : (
            <div style={{ textAlign: 'center', padding: '0.5rem', color: '#64748B' }}>
              <User size={36} strokeWidth={1.5} color="#94A3B8" />
              <div style={{ fontSize: '0.65rem', fontWeight: 600, marginTop: '0.25rem', color: '#64748B' }}>
                Affix Photo
              </div>
              <div style={{ width: '5px', height: '5px', backgroundColor: '#2563EB', borderRadius: '50%', margin: '4px auto 0' }} />
            </div>
          )}
        </div>

        {/* Action Controls & Instructions */}
        <div style={{ flex: 1, minWidth: '240px' }}>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary, #475569)', marginBottom: '0.75rem', lineHeight: 1.4 }}>
            Upload a photo or take a picture using either your <strong>Front Camera</strong> or <strong>Back Camera</strong>, then use <strong>Zoom &amp; Crop</strong> to fit the Gate Pass ID Card.
          </p>

          {/* Hidden File Picker & Native Camera Fallback Input */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={handleFileChange}
            disabled={isReadOnly}
          />
          <input
            ref={nativeCameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            style={{ display: 'none' }}
            onChange={handleFileChange}
            disabled={isReadOnly}
          />

          {!isReadOnly && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
              {/* Upload Photo Button */}
              <button
                type="button"
                id="btn-upload-worker-photo"
                className="btn btn-primary"
                style={{ padding: '0.4rem 0.85rem', fontSize: '0.8rem' }}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={14} />
                <span>Upload Photo</span>
              </button>

              {/* Take Photo via Camera (choose either Front Camera or Back Camera) */}
              <button
                type="button"
                id="btn-webcam-worker-photo"
                className="btn btn-secondary"
                style={{ padding: '0.4rem 0.85rem', fontSize: '0.8rem' }}
                onClick={() => startCamera('environment')}
                title="Take Photo using either Front Camera or Back Camera"
              >
                <Camera size={14} />
                <span>Take Photo</span>
              </button>

              {/* Quick Back / Front launch pill + Zoom & Crop button */}
              {photo && (
                <>
                  <button
                    type="button"
                    id="btn-crop-worker-photo"
                    className="btn btn-secondary"
                    style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem' }}
                    onClick={() => openCropperWithDataUrl(photo)}
                    title="Zoom, pan, rotate & crop photo"
                  >
                    <Crop size={14} />
                    <span>Zoom &amp; Crop</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ padding: '0.4rem 0.65rem', fontSize: '0.8rem' }}
                    onClick={() => downloadWorkerPhoto(photo, null, workerId)}
                    title={`Download photo as ${getWorkerPhotoFilename(null, workerId)}`}
                  >
                    <Download size={14} />
                    <span>Download ({getWorkerPhotoFilename(null, workerId)})</span>
                  </button>
                  <button
                    type="button"
                    id="btn-remove-worker-photo"
                    className="btn btn-secondary"
                    style={{ padding: '0.4rem 0.65rem', fontSize: '0.8rem', color: 'var(--danger-text, #DC2626)', borderColor: 'var(--danger-border, #FCA5A5)' }}
                    onClick={() => onChange('')}
                    title="Remove uploaded photo"
                  >
                    <Trash2 size={14} />
                    <span>Remove</span>
                  </button>
                </>
              )}

              {/* Sample Presets Quick Action (disabled by default in production) */}
              {allowDemoPresets && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted, #64748B)', marginLeft: '0.25rem' }}>Presets:</span>
                  {SAMPLE_AVATARS.map((sample, idx) => (
                    <button
                      key={idx}
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: '0.3rem 0.55rem', fontSize: '0.72rem', height: '28px' }}
                      onClick={() => openCropperWithDataUrl(sample.url)}
                      title={`Use ${sample.name}`}
                    >
                      <Sparkles size={11} color="var(--brand-primary, #E82329)" />
                      <span>Demo {idx + 1}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {isReadOnly && photo && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginTop: '0.5rem' }}>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '0.35rem 0.7rem', fontSize: '0.78rem' }}
                onClick={() => setShowLightbox(true)}
              >
                <ZoomIn size={14} />
                <span>View Bigger Photo</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '0.35rem 0.7rem', fontSize: '0.78rem' }}
                onClick={() => downloadWorkerPhoto(photo, null, workerId)}
              >
                <Download size={14} />
                <span>Download ({getWorkerPhotoFilename(null, workerId)})</span>
              </button>
            </div>
          )}

          {cameraError && (
            <div style={{ marginTop: '0.5rem', fontSize: '0.75rem', color: 'var(--danger-text, #DC2626)' }}>
              {cameraError}
            </div>
          )}
        </div>
      </div>

      {/* Dual Front/Back Camera Modal */}
      {isCameraActive && (
        <div style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.75)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '1rem'
        }}>
          <div style={{
            backgroundColor: '#FFFFFF',
            borderRadius: '12px',
            padding: '1.15rem',
            maxWidth: '480px',
            width: '100%',
            maxHeight: '92vh',
            overflowY: 'auto',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Camera size={20} color="#E82329" />
                <h3 style={{ fontSize: '1.05rem', fontWeight: 800, margin: 0, color: '#0F172A' }}>
                  Take Photo — Choose Front or Back Camera
                </h3>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '0.25rem 0.5rem' }}
                onClick={stopCamera}
              >
                <X size={16} />
              </button>
            </div>

            <p style={{ fontSize: '0.75rem', color: '#475569', marginBottom: '0.7rem' }}>
              Select either your Front Camera or Back Camera below to capture the worker photo:
            </p>

            {/* Front / Back Camera Selector Bar */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center', marginBottom: '0.85rem' }}>
              <button
                type="button"
                className={`btn ${facingMode === 'user' ? 'btn-primary' : 'btn-secondary'}`}
                style={{ flex: 1, padding: '0.42rem 0.65rem', fontSize: '0.78rem', justifyContent: 'center' }}
                onClick={() => {
                  if (isNativeCameraMode && nativeCameraInputRef.current) {
                    setFacingMode('user');
                    nativeCameraInputRef.current.setAttribute('capture', 'user');
                    nativeCameraInputRef.current.click();
                    stopCamera();
                  } else {
                    handleSwitchFacingMode('user');
                  }
                }}
              >
                <RefreshCw size={13} />
                <span>Front Camera</span>
              </button>
              <button
                type="button"
                className={`btn ${facingMode === 'environment' ? 'btn-primary' : 'btn-secondary'}`}
                style={{ flex: 1, padding: '0.42rem 0.65rem', fontSize: '0.78rem', justifyContent: 'center' }}
                onClick={() => {
                  if (isNativeCameraMode && nativeCameraInputRef.current) {
                    setFacingMode('environment');
                    nativeCameraInputRef.current.setAttribute('capture', 'environment');
                    nativeCameraInputRef.current.click();
                    stopCamera();
                  } else {
                    handleSwitchFacingMode('environment');
                  }
                }}
              >
                <RefreshCw size={13} />
                <span>Back Camera</span>
              </button>
              {!isNativeCameraMode && videoDevices.length > 1 && (
                <select
                  className="form-select"
                  value={selectedDeviceId}
                  onChange={(e) => startCamera(facingMode, e.target.value)}
                  style={{ width: '100%', padding: '0.32rem 0.55rem', fontSize: '0.76rem' }}
                >
                  {videoDevices.map((dev, idx) => (
                    <option key={dev.deviceId || idx} value={dev.deviceId}>
                      {dev.label || `Camera ${idx + 1}`}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {isNativeCameraMode ? (
              <div style={{
                padding: '1.25rem',
                borderRadius: '8px',
                backgroundColor: '#F8FAFC',
                border: '1px dashed #CBD5E1',
                textAlign: 'center',
                color: '#475569',
                fontSize: '0.8rem'
              }}>
                Tap <strong>Front Camera</strong> or <strong>Back Camera</strong> above to open your device camera and capture the photo.
              </div>
            ) : (
              <div style={{
                position: 'relative',
                width: '100%',
                height: '320px',
                backgroundColor: '#000000',
                borderRadius: '8px',
                overflow: 'hidden',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
                {/* Passport head guide overlay */}
                <div style={{
                  position: 'absolute',
                  width: '180px',
                  height: '220px',
                  border: '2px dashed rgba(255, 255, 255, 0.7)',
                  borderRadius: '50%',
                  pointerEvents: 'none',
                  boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.35)'
                }} />
                <div style={{
                  position: 'absolute',
                  bottom: '10px',
                  color: '#FFFFFF',
                  fontSize: '0.75rem',
                  backgroundColor: 'rgba(0,0,0,0.65)',
                  padding: '4px 10px',
                  borderRadius: '20px'
                }}>
                  {facingMode === 'environment' ? 'Back Camera Active' : 'Front Camera Active'} • Align face inside oval
                </div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.65rem', marginTop: '1rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={stopCamera}
                style={{ flex: 1 }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  stopCamera();
                  fileInputRef.current?.click();
                }}
                style={{ flex: 1 }}
              >
                <Upload size={14} />
                <span>Upload File</span>
              </button>
              {!isNativeCameraMode && (
                <button
                  type="button"
                  id="btn-capture-webcam-shot"
                  className="btn btn-primary"
                  onClick={capturePhoto}
                  style={{ flex: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem' }}
                >
                  <Camera size={16} />
                  <span>Capture &amp; Crop</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Interactive Zoom & Crop Studio Modal */}
      {cropSource && (
        <div style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.82)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 10000,
          padding: '1rem'
        }}>
          <div style={{
            backgroundColor: '#FFFFFF',
            borderRadius: '14px',
            padding: '1.15rem',
            maxWidth: '460px',
            width: '100%',
            maxHeight: '92vh',
            overflowY: 'auto',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Crop size={19} color="#E82329" />
                <h3 style={{ fontSize: '1.05rem', fontWeight: 800, margin: 0, color: '#0F172A' }}>
                  Zoom &amp; Crop Passport Photo
                </h3>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '0.25rem 0.5rem' }}
                onClick={() => setCropSource(null)}
              >
                <X size={16} />
              </button>
            </div>

            <p style={{ fontSize: '0.76rem', color: '#475569', marginBottom: '0.75rem' }}>
              Drag photo to adjust position and use zoom controls to frame the face inside the ID card box.
            </p>

            {/* Interactive Pan/Zoom Canvas */}
            <div
              onPointerDown={handleCropPointerDown}
              onPointerMove={handleCropPointerMove}
              onPointerUp={handleCropPointerUp}
              onPointerCancel={handleCropPointerUp}
              onWheel={handleCropWheel}
              style={{
                width: '100%',
                maxWidth: `${CROP_VIEW_W}px`,
                aspectRatio: `${CROP_VIEW_W} / ${CROP_VIEW_H}`,
                margin: '0 auto',
                position: 'relative',
                border: '2px solid #0F172A',
                borderRadius: '6px',
                overflow: 'hidden',
                cursor: 'grab',
                touchAction: 'none',
                userSelect: 'none',
                backgroundColor: '#F8FAFC'
              }}
            >
              <canvas
                ref={cropCanvasRef}
                width={CROP_VIEW_W}
                height={CROP_VIEW_H}
                style={{ width: '100%', height: '100%', display: 'block' }}
              />
              {/* Subtle passport centering overlay */}
              <div style={{
                position: 'absolute',
                inset: '16px 24px',
                border: '1.5px dashed rgba(232, 35, 41, 0.65)',
                borderRadius: '50% 50% 45% 45%',
                pointerEvents: 'none'
              }} />
            </div>

            {/* Zoom & Rotate Controls */}
            <div style={{
              marginTop: '0.9rem',
              padding: '0.75rem',
              backgroundColor: '#F8FAFC',
              borderRadius: '8px',
              border: '1px solid #E2E8F0',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.6rem'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.28rem 0.45rem' }}
                  onClick={() => setCropZoom(z => {
                    const next = Math.max(0.75, Number((z - 0.15).toFixed(2)));
                    setCropOffset(cur => clampOffset(cur.x, cur.y, next, cropRotation));
                    return next;
                  })}
                  title="Zoom Out"
                >
                  <ZoomOut size={14} />
                </button>
                <input
                  type="range"
                  min="0.75"
                  max="3.5"
                  step="0.05"
                  value={cropZoom}
                  onChange={(e) => {
                    const next = parseFloat(e.target.value);
                    setCropZoom(next);
                    setCropOffset(cur => clampOffset(cur.x, cur.y, next, cropRotation));
                  }}
                  style={{ flex: 1, accentColor: '#E82329' }}
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.28rem 0.45rem' }}
                  onClick={() => setCropZoom(z => {
                    const next = Math.min(3.5, Number((z + 0.15).toFixed(2)));
                    setCropOffset(cur => clampOffset(cur.x, cur.y, next, cropRotation));
                    return next;
                  })}
                  title="Zoom In"
                >
                  <ZoomIn size={14} />
                </button>
                <span style={{ fontSize: '0.75rem', fontWeight: 700, minWidth: '40px', textAlign: 'right', color: '#0F172A' }}>
                  {Math.round(cropZoom * 100)}%
                </span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.45rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.32rem 0.65rem', fontSize: '0.75rem' }}
                  onClick={() => setCropRotation(r => (r + 90) % 360)}
                >
                  <RotateCw size={13} />
                  <span>Rotate 90°</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.32rem 0.65rem', fontSize: '0.75rem' }}
                  onClick={() => {
                    setCropZoom(1);
                    setCropRotation(0);
                    setCropOffset({ x: 0, y: 0 });
                  }}
                >
                  Reset Fit
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.32rem 0.65rem', fontSize: '0.75rem' }}
                  onClick={() => {
                    setCropSource(null);
                    void startCamera(facingMode);
                  }}
                  title="Take photo with Front or Back Camera instead"
                >
                  <Camera size={13} />
                  <span>Camera</span>
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.65rem', marginTop: '1rem' }}>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ flex: 1 }}
                onClick={() => setCropSource(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                id="btn-save-cropped-photo"
                className="btn btn-primary"
                style={{ flex: 2, justifyContent: 'center' }}
                onClick={applyCropAndSave}
              >
                <CheckCircle2 size={15} />
                <span>Apply Crop &amp; Save Photo</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <WorkerPhotoLightbox
        isOpen={showLightbox}
        onClose={() => setShowLightbox(false)}
        photo={photo}
        workerName={workerName}
        workerId={workerId}
        onReplacePhoto={!isReadOnly ? () => fileInputRef.current?.click() : null}
      />
    </div>
  );
};
