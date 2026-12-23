import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, RotateCcw, X, CheckCircle2, ShieldAlert, AlertTriangle } from 'lucide-react';
import Button from '../ui/Button.jsx';
import Input from '../ui/Input.jsx';

/**
 * Camera-only supporting documentation capture component.
 * File upload / gallery selection are intentionally excluded so supporting photographs
 * come strictly from live camera capture, with an explicit audited exception path when
 * camera permissions or hardware are unavailable.
 * Photographs provide documentation only and never verify ingestion or swallowing.
 */
export const CameraCapture = ({
  file,
  onFileChange,
  cameraException = false,
  cameraExceptionReason = '',
  onCameraExceptionChange,
  resetKey = '',
  disabled = false,
}) => {
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [permissionHelp, setPermissionHelp] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [confirmed, setConfirmed] = useState(false);

  const stopStream = useCallback(() => {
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
  }, []);

  // Manage preview URL lifecycle cleanly
  useEffect(() => {
    if (!file) {
      setPreviewUrl('');
      setConfirmed(false);
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // Stop camera stream on unmount
  useEffect(() => {
    return () => {
      stopStream();
    };
  }, [stopStream]);

  // Stop active camera and clear stale capture whenever parent resets context (patient/med/schedule/outcome)
  useEffect(() => {
    stopStream();
    setCameraOpen(false);
    setVideoReady(false);
    setCameraError('');
    setPermissionHelp('');
    setConfirmed(false);
  }, [resetKey, stopStream]);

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
        'Open the app via http://localhost or HTTPS, or use the audited exception workflow below if live camera hardware cannot be accessed.'
      );
      return;
    }

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      setCameraError('Your browser does not support live camera capture (getUserMedia API).');
      setPermissionHelp(
        'Use a supported modern browser or document the unavailability using the audited exception workflow below.'
      );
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
      if (onCameraExceptionChange) {
        onCameraExceptionChange(false, '');
      }
    } catch (err) {
      stopStream();
      setCameraOpen(false);
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        setCameraError('Camera permission was denied.');
        setPermissionHelp(
          'Click the camera/lock icon in your browser address bar, allow Camera for this site, and try again — or record an audited camera unavailability exception below.'
        );
      } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        setCameraError('No camera device was detected on this device.');
        setPermissionHelp(
          'Connect a camera and retry, or record an audited camera unavailability exception below.'
        );
      } else if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
        setCameraError('Camera is currently in use by another application.');
        setPermissionHelp('Close other apps using the camera and click Open Camera again.');
      } else {
        setCameraError(`Unable to access camera: ${err.message || 'Unknown hardware error'}`);
        setPermissionHelp(
          'You can retry Open Camera or record an audited camera unavailability exception below.'
        );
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
        const capturedFile = new File([blob], `medication-cam-${Date.now()}.jpg`, {
          type: 'image/jpeg',
        });
        onFileChange(capturedFile);
        setConfirmed(false);
        handleCloseCamera();
      },
      'image/jpeg',
      0.88
    );
  };

  const handleRetake = () => {
    onFileChange(null);
    setConfirmed(false);
    handleOpenCamera();
  };

  const handleRemoveFile = () => {
    onFileChange(null);
    setConfirmed(false);
    setCameraError('');
  };

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-700">
            Live Camera Supporting Photograph (Optional)
          </p>
          <p className="text-[11px] text-slate-500">
            Camera capture only (no gallery uploads). Supporting documentation only — never verifies ingestion.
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
              {cameraStarting ? 'Starting Camera...' : file ? 'Retake with Camera' : 'Open Camera'}
            </Button>
          )}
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
          <div className="flex flex-wrap items-center justify-end gap-2">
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
              Capture Photo
            </Button>
          </div>
        </div>
      )}

      {previewUrl && file && (
        <div className="rounded-md border border-emerald-200 bg-white p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-800">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              {confirmed ? 'Confirmed photo ready:' : 'Captured preview:'} {file.name} (
              {Math.max(1, Math.round(file.size / 1024))} KB)
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {!confirmed && (
                <Button
                  type="button"
                  size="sm"
                  variant="success"
                  onClick={() => setConfirmed(true)}
                >
                  Confirm Photo
                </Button>
              )}
              <Button type="button" size="sm" variant="secondary" icon={RotateCcw} onClick={handleRetake}>
                Retake
              </Button>
              <button
                type="button"
                onClick={handleRemoveFile}
                className="text-rose-600 hover:underline font-medium"
              >
                Remove
              </button>
            </div>
          </div>
          <img
            src={previewUrl}
            alt="Captured supporting documentation preview"
            className="max-h-48 w-full object-contain rounded border border-slate-200 bg-slate-50"
          />
        </div>
      )}

      {/* Explicit audited exception workflow when live camera cannot be captured */}
      {!file && onCameraExceptionChange && (
        <div className="pt-2 border-t border-slate-200/80 space-y-2">
          <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={cameraException}
              disabled={disabled}
              onChange={(e) => onCameraExceptionChange(e.target.checked, cameraExceptionReason)}
              className="mt-0.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            <span>
              <strong>Audited Exception:</strong> Supporting camera photo could not be captured
              (permission denied, camera unavailable, or clinical privacy).
            </span>
          </label>
          {cameraException && (
            <div className="pl-5 space-y-1">
              <Input
                label="Camera Unavailability Reason (Audited)"
                name="cameraExceptionReason"
                required
                value={cameraExceptionReason}
                onChange={(e) => onCameraExceptionChange(true, e.target.value)}
                placeholder="Explain why live camera photograph could not be captured"
              />
              <p className="text-[11px] text-amber-700 flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
                This exception will be permanently recorded in the audit trail.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default CameraCapture;
