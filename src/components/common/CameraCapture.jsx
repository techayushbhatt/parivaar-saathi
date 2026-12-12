import React, { useEffect, useRef, useState } from 'react';
import { Camera, Upload, RotateCcw, X, AlertTriangle, CheckCircle2, ShieldAlert } from 'lucide-react';
import Button from '../ui/Button.jsx';

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_FILE_BYTES = 5 * 1024 * 1024;

export const CameraCapture = ({ file, onFileChange, disabled = false }) => {
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [permissionHelp, setPermissionHelp] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');

  // Manage preview URL lifecycle cleanly
  useEffect(() => {
    if (!file) {
      setPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  // Stop camera stream on unmount or disabled state
  useEffect(() => {
    return () => {
      stopStream();
    };
  }, []);

  useEffect(() => {
    if (cameraOpen && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
  }, [cameraOpen]);

  const handleOpenCamera = async () => {
    setCameraError('');
    setPermissionHelp('');

    if (!window.isSecureContext) {
      setCameraError(
        'Camera access requires a secure browser context (HTTPS or http://localhost).'
      );
      setPermissionHelp(
        'Open the app via http://localhost:3000 or HTTPS, or upload a photo file instead.'
      );
      return;
    }

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      setCameraError('Your browser does not support live camera capture (getUserMedia API).');
      setPermissionHelp('Use the "Upload Photo File" option below instead.');
      return;
    }

    setCameraStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err) {
      stopStream();
      setCameraOpen(false);
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        setCameraError('Camera permission was denied.');
        setPermissionHelp(
          'To enable camera access: click the camera/lock icon in your browser address bar, allow Camera for this site, and try again — or upload an image file below.'
        );
      } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        setCameraError('No camera device was detected on this device.');
        setPermissionHelp('Connect a webcam or use the "Upload Photo File" option below.');
      } else if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
        setCameraError('Camera is currently in use by another application.');
        setPermissionHelp('Close other apps using the camera and click Open Camera again.');
      } else {
        setCameraError(`Unable to access camera: ${err.message || 'Unknown hardware error'}`);
        setPermissionHelp('You can retry or choose an existing image file instead.');
      }
    } finally {
      setCameraStarting(false);
    }
  };

  const handleCloseCamera = () => {
    stopStream();
    setCameraOpen(false);
    setVideoReady(false);
  };

  const handleCapture = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setCameraError('Camera preview is not ready yet. Please wait a moment and try again.');
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setCameraError('Failed to capture image from camera stream.');
          return;
        }
        const capturedFile = new File([blob], `medication-doc-${Date.now()}.jpg`, {
          type: 'image/jpeg',
        });
        onFileChange(capturedFile);
        handleCloseCamera();
      },
      'image/jpeg',
      0.88
    );
  };

  const handleFileSelect = (e) => {
    setCameraError('');
    setPermissionHelp('');
    const selected = e.target.files?.[0];
    if (!selected) return;

    if (selected.size === 0) {
      setCameraError('The selected file is empty (0 bytes). Please choose a valid photo.');
      e.target.value = '';
      return;
    }
    if (!ALLOWED_TYPES.includes(selected.type)) {
      setCameraError('Unsupported file type. Please choose a JPEG, PNG, or WebP image.');
      e.target.value = '';
      return;
    }
    if (selected.size > MAX_FILE_BYTES) {
      setCameraError('Image exceeds the 5 MB size limit. Please choose a smaller photo.');
      e.target.value = '';
      return;
    }

    handleCloseCamera();
    onFileChange(selected);
  };

  const handleRemoveFile = () => {
    onFileChange(null);
    setCameraError('');
  };

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-700">
            Optional Supporting Photograph
          </p>
          <p className="text-[11px] text-slate-500">
            Supporting documentation only (JPEG/PNG/WebP, max 5 MB). Does not verify ingestion.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!cameraOpen && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              icon={Camera}
              disabled={disabled || cameraStarting}
              onClick={handleOpenCamera}
            >
              {cameraStarting ? 'Starting Camera...' : 'Open Camera'}
            </Button>
          )}
          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer shadow-sm">
            <Upload className="w-3.5 h-3.5" />
            <span>Upload Photo File</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileSelect}
              disabled={disabled}
              className="sr-only"
              data-testid="photo-file-input"
            />
          </label>
        </div>
      </div>

      {cameraError && (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
          <div className="flex items-center gap-2 font-semibold">
            <ShieldAlert className="w-4 h-4 text-amber-700 flex-shrink-0" />
            <span>{cameraError}</span>
          </div>
          {permissionHelp && <p className="text-amber-800 pl-6">{permissionHelp}</p>}
        </div>
      )}

      {cameraOpen && (
        <div className="space-y-3 rounded-md border border-slate-300 bg-slate-900 p-3">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            onLoadedMetadata={() => setVideoReady(true)}
            onCanPlay={() => setVideoReady(true)}
            className="w-full max-h-64 rounded object-cover bg-black"
          />
          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="secondary" size="sm" icon={X} onClick={handleCloseCamera}>
              Cancel Camera
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              icon={Camera}
              disabled={!videoReady}
              onClick={handleCapture}
            >
              {videoReady ? 'Capture Photo' : 'Preparing Camera...'}
            </Button>
          </div>
        </div>
      )}

      {file && previewUrl && !cameraOpen && (
        <div className="rounded-md border border-emerald-200 bg-white p-3 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
              <CheckCircle2 className="w-4 h-4" />
              Photo ready: {file.name} ({Math.round(file.size / 1024)} KB)
            </span>
            <div className="flex items-center gap-2">
              <Button type="button" variant="ghost" size="sm" icon={RotateCcw} onClick={handleOpenCamera}>
                Retake
              </Button>
              <Button type="button" variant="ghost" size="sm" icon={X} onClick={handleRemoveFile}>
                Remove
              </Button>
            </div>
          </div>
          <img
            src={previewUrl}
            alt="Captured supporting documentation preview"
            className="max-h-48 rounded border border-slate-200 object-contain"
          />
          <p className="text-[11px] text-slate-500 flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
            Supporting documentation only — does not prove ingestion or swallowing.
          </p>
        </div>
      )}
    </div>
  );
};

export default CameraCapture;
