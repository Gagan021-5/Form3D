import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  ImagePlus,
  Loader2,
  RotateCcw,
  Ruler,
  Smartphone,
  X,
} from 'lucide-react';
import {
  applyFrameFinishToModelViewer,
  clamp,
  computePhysicalScaleVector,
  ensureModelViewerScript,
  resolveAbsoluteUrl,
} from '../utils/modelViewerHelpers.js';

export function WallARModal({
  isOpen,
  onClose,
  modelUrl,
  usdzUrl,
  posterUrl,
  productName = 'Wall Artwork',
  dimensions = null,
  baseDimensions = null,
  selectedFinish = null,
  arShareUrl = null,
}) {
  const [viewerReady, setViewerReady] = useState(
    () => typeof customElements !== 'undefined' && Boolean(customElements.get('model-viewer'))
  );
  const [modelLoaded, setModelLoaded] = useState(false);
  const [canActivateAR, setCanActivateAR] = useState(false);
  const [arStatus, setArStatus] = useState('idle');
  const [arMessage, setArMessage] = useState(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Desktop / fallback uploaded room photo preview
  const [roomPhotoUrl, setRoomPhotoUrl] = useState(null);
  const roomPhotoInputRef = useRef(null);
  const photoTransformRef = useRef(null);
  const transformStateRef = useRef({ x: 0, y: 0, scale: 1 });
  const gestureRef = useRef({
    pointers: new Map(),
    lastX: 0,
    lastY: 0,
    pinchDist: null,
  });

  const viewerRef = useRef(null);

  const resolvedGlbUrl = useMemo(() => resolveAbsoluteUrl(modelUrl), [modelUrl]);
  const resolvedUsdzUrl = useMemo(() => resolveAbsoluteUrl(usdzUrl || ''), [usdzUrl]);
  const hasRealDimensions = Boolean(dimensions?.widthCm && dimensions?.heightCm);

  useEffect(() => {
    if (!isOpen) return;
    return ensureModelViewerScript(
      () => setViewerReady(true),
      () => setArMessage('Could not load the 3D/AR engine.')
    );
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (roomPhotoUrl) URL.revokeObjectURL(roomPhotoUrl);
    };
  }, [roomPhotoUrl]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!isOpen || !viewerReady || !viewer) return;

    const onLoad = () => {
      setModelLoaded(true);
      setCanActivateAR(Boolean(viewer.canActivateAR));
      if (hasRealDimensions) {
        viewer.scale = computePhysicalScaleVector(viewer, dimensions, baseDimensions);
      }
      if (selectedFinish) {
        applyFrameFinishToModelViewer(viewer, selectedFinish);
      }
    };

    const onARStatus = (event) => {
      const status = event.detail?.status;
      setCanActivateAR(Boolean(viewer.canActivateAR));
      if (status === 'session-started') {
        setArStatus('started');
        setArMessage(null);
      } else if (status === 'failed') {
        setArStatus('failed');
        setArMessage(
          'AR session could not start on this browser. Verify camera permissions and ARCore/Quick Look support, or use Room Photo Preview.'
        );
      }
    };

    viewer.addEventListener('load', onLoad);
    viewer.addEventListener('ar-status', onARStatus);
    return () => {
      viewer.removeEventListener('load', onLoad);
      viewer.removeEventListener('ar-status', onARStatus);
    };
  }, [isOpen, viewerReady, dimensions, baseDimensions, hasRealDimensions, selectedFinish]);

  const handleLaunchNativeAR = () => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    setArMessage(null);
    if (!viewer.canActivateAR) {
      setArMessage(
        'Native wall AR is not available on this device/browser. Upload a room photo below or scan the QR code with an ARCore Android phone or iOS Safari.'
      );
      return;
    }
    try {
      const res = viewer.activateAR();
      if (res && typeof res.catch === 'function') {
        res.catch(() => {
          setArMessage('Could not start AR session. Try Room Photo Preview below.');
        });
      }
    } catch {
      setArMessage('Could not start AR session on this device.');
    }
  };

  const handleRoomPhotoChange = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (roomPhotoUrl) URL.revokeObjectURL(roomPhotoUrl);
    setRoomPhotoUrl(URL.createObjectURL(file));
    transformStateRef.current = { x: 0, y: 0, scale: 1 };
    if (photoTransformRef.current) {
      photoTransformRef.current.style.transform = 'translate3d(0px, 0px, 0) scale(1)';
    }
  };

  const applyPhotoTransform = useCallback((next) => {
    transformStateRef.current = next;
    if (photoTransformRef.current) {
      photoTransformRef.current.style.transform = `translate3d(${next.x}px, ${next.y}px, 0) scale(${next.scale})`;
    }
  }, []);

  const handlePhotoPointerDown = (e) => {
    if (!roomPhotoUrl) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const g = gestureRef.current;
    g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    g.lastX = e.clientX;
    g.lastY = e.clientY;
    if (g.pointers.size === 2) {
      const pts = Array.from(g.pointers.values());
      g.pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    }
  };

  const handlePhotoPointerMove = (e) => {
    if (!roomPhotoUrl) return;
    const g = gestureRef.current;
    if (!g.pointers.has(e.pointerId)) return;
    g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (g.pointers.size === 2) {
      const pts = Array.from(g.pointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (g.pinchDist && g.pinchDist > 0) {
        const curr = transformStateRef.current;
        applyPhotoTransform({
          ...curr,
          scale: clamp(curr.scale * (dist / g.pinchDist), 0.25, 3),
        });
      }
      g.pinchDist = dist;
      return;
    }

    const dx = e.clientX - g.lastX;
    const dy = e.clientY - g.lastY;
    g.lastX = e.clientX;
    g.lastY = e.clientY;
    const curr = transformStateRef.current;
    applyPhotoTransform({
      ...curr,
      x: curr.x + dx,
      y: curr.y + dy,
    });
  };

  const handlePhotoPointerUp = (e) => {
    const g = gestureRef.current;
    if (!g.pointers.has(e.pointerId)) return;
    g.pointers.delete(e.pointerId);
    if (g.pointers.size < 2) g.pinchDist = null;
    if (g.pointers.size === 1) {
      const rem = Array.from(g.pointers.values())[0];
      g.lastX = rem.x;
      g.lastY = rem.y;
    }
  };

  if (!isOpen) return null;

  const isIOS = typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent || '');
  const shareTarget =
    arShareUrl ||
    (() => {
      const u = new URL(window.location.href);
      u.searchParams.set('mode', 'ar');
      return u.href;
    })();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`View ${productName} on your wall`}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/65 backdrop-blur-sm"
    >
      <div className="w-full max-w-2xl rounded-2xl bg-white border border-forma-border shadow-forma-lg overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-forma-border">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-forma-text">
              View on Your Wall
            </h2>
            <p className="text-[11px] text-forma-text-secondary">
              {productName}
              {hasRealDimensions
                ? ` • ${dimensions.widthCm} × ${dimensions.heightCm}${dimensions.depthCm ? ` × ${dimensions.depthCm}` : ''} cm (fixed scale)`
                : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-forma-text-secondary hover:text-forma-text hover:bg-forma-muted"
            aria-label="Close Wall AR"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Interactive Stage: Room Photo Preview OR Wall AR Viewer */}
        <div className="relative h-[320px] sm:h-[400px] bg-slate-100 overflow-hidden select-none">
          {roomPhotoUrl && (
            <img
              src={roomPhotoUrl}
              alt="Uploaded room wall"
              className="absolute inset-0 w-full h-full object-contain bg-slate-900 z-0"
            />
          )}

          <div
            ref={photoTransformRef}
            className={
              roomPhotoUrl
                ? 'absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[56vmin] h-[56vmin] max-w-[280px] max-h-[280px] z-[2] origin-center will-change-transform'
                : 'relative w-full h-full z-[1]'
            }
          >
            {viewerReady ? (
              <model-viewer
                ref={viewerRef}
                src={resolvedGlbUrl}
                ios-src={resolvedUsdzUrl || undefined}
                poster={posterUrl || undefined}
                alt={`${productName} wall placement`}
                camera-controls={!roomPhotoUrl}
                interaction-prompt="none"
                environment-image="neutral"
                tone-mapping="commerce"
                shadow-intensity={roomPhotoUrl ? '0' : '0.6'}
                ar
                ar-modes="webxr scene-viewer quick-look"
                ar-placement="wall"
                ar-scale={hasRealDimensions ? 'fixed' : 'auto'}
                loading="eager"
                style={{
                  width: '100%',
                  height: '100%',
                  backgroundColor: 'transparent',
                  pointerEvents: roomPhotoUrl ? 'none' : 'auto',
                  '--poster-color': 'transparent',
                }}
              >
                <span slot="ar-button" className="hidden" />
              </model-viewer>
            ) : (
              <div className="h-full flex items-center justify-center">
                <Loader2 className="w-7 h-7 text-forma-accent animate-spin" />
              </div>
            )}
          </div>

          {roomPhotoUrl && (
            <>
              <div
                onPointerDown={handlePhotoPointerDown}
                onPointerMove={handlePhotoPointerMove}
                onPointerUp={handlePhotoPointerUp}
                onPointerCancel={handlePhotoPointerUp}
                className="absolute inset-0 z-[5] cursor-move touch-none"
              />
              <div className="absolute top-3 left-3 right-3 z-10 flex items-center justify-between pointer-events-none">
                <span className="text-[11px] font-medium px-2.5 py-1 rounded-lg bg-black/65 text-white">
                  Drag to position on wall • Pinch to adjust preview
                </span>
                <button
                  type="button"
                  onClick={() => setRoomPhotoUrl(null)}
                  className="pointer-events-auto px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white/95 text-forma-text border border-forma-border"
                >
                  Clear Photo
                </button>
              </div>
              <button
                type="button"
                onClick={() => applyPhotoTransform({ x: 0, y: 0, scale: 1 })}
                className="absolute bottom-3 right-3 z-10 p-2 rounded-xl bg-white/95 border border-forma-border text-forma-text shadow-sm"
                title="Reset room photo placement"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </>
          )}

          {!modelLoaded && viewerReady && (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/60 backdrop-blur-[1px] pointer-events-none">
              <div className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-forma-border shadow-sm text-xs font-medium text-forma-text">
                <Loader2 className="w-4 h-4 animate-spin text-forma-accent" />
                <span>Preparing wall model…</span>
              </div>
            </div>
          )}
        </div>

        {/* Actions & Platform Guidance */}
        <div className="p-4 sm:p-5 space-y-3 overflow-y-auto">
          {arMessage && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] font-medium text-amber-900">
              {arMessage}
            </div>
          )}

          {isIOS && !resolvedUsdzUrl && (
            <div className="rounded-xl bg-blue-50 border border-blue-200 px-3 py-2 text-[11px] text-forma-navy">
              iOS Apple AR Quick Look works best with a dedicated <strong>.usdz</strong> file attached to this product. Upload a room photo below to preview immediately.
            </div>
          )}

          {hasRealDimensions && (
            <div className="flex items-center gap-2 text-[11px] text-forma-text-secondary bg-forma-muted px-3 py-2 rounded-lg">
              <Ruler className="w-3.5 h-3.5 text-forma-accent shrink-0" />
              <span>
                Real-world scale locked to <strong>{dimensions.widthCm} × {dimensions.heightCm} cm</strong> (`ar-scale=&quot;fixed&quot;`).
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleLaunchNativeAR}
              disabled={!modelLoaded || arStatus === 'starting'}
              className={`py-2.5 px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all ${
                canActivateAR
                  ? 'bg-blue-600 text-white hover:bg-blue-700 shadow-sm'
                  : 'bg-slate-100 text-slate-600 border border-forma-border hover:bg-slate-200'
              }`}
            >
              <Camera className="w-4 h-4" />
              <span>{canActivateAR ? 'Launch Live Wall AR' : 'Check Wall AR Support'}</span>
            </button>

            <input
              ref={roomPhotoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleRoomPhotoChange}
            />
            <button
              type="button"
              onClick={() => roomPhotoInputRef.current?.click()}
              className="py-2.5 px-4 rounded-xl text-xs font-semibold border border-forma-border bg-white hover:bg-forma-muted text-forma-text flex items-center justify-center gap-2 transition-colors"
            >
              <ImagePlus className="w-4 h-4 text-forma-accent" />
              <span>{roomPhotoUrl ? 'Change Room Photo' : 'Upload Room Photo'}</span>
            </button>
          </div>

          {/* Mobile QR Handoff */}
          <div className="flex flex-col sm:flex-row items-center gap-4 pt-2 border-t border-forma-border">
            <div className="p-2 bg-forma-muted rounded-xl border border-forma-border shrink-0">
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=140x140&data=${encodeURIComponent(
                  shareTarget
                )}`}
                alt="QR code to open Wall AR on mobile"
                className="w-24 h-24 rounded-lg"
                loading="lazy"
              />
            </div>
            <div className="space-y-1.5 text-center sm:text-left">
              <p className="text-xs font-semibold text-forma-text flex items-center justify-center sm:justify-start gap-1.5">
                <Smartphone className="w-3.5 h-3.5 text-forma-accent" />
                <span>Open on Phone for AR Wall Placement</span>
              </p>
              <p className="text-[11px] text-forma-text-secondary leading-relaxed">
                Scan with an ARCore-supported Android phone (Chrome) or iPhone (Safari with USDZ) to place at real-world size on your wall.
              </p>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(shareTarget);
                  setCopiedLink(true);
                  setTimeout(() => setCopiedLink(false), 2000);
                }}
                className="px-3 py-1 rounded-lg border border-forma-border text-[11px] font-semibold text-forma-text hover:bg-forma-muted"
              >
                {copiedLink ? 'Copied AR Link!' : 'Copy Mobile AR Link'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
