import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Loader2, Ruler, X } from 'lucide-react';
import {
  applyFrameFinishToModelViewer,
  computePhysicalScaleVector,
  ensureModelViewerScript,
  measureModelBounds,
  resolveAbsoluteUrl,
} from '../utils/modelViewerHelpers.js';
import { LiveDimensionHotspots } from './LiveDimensionHotspots.jsx';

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
}) {
  const [viewerReady, setViewerReady] = useState(
    () => typeof customElements !== 'undefined' && Boolean(customElements.get('model-viewer'))
  );
  const [modelLoaded, setModelLoaded] = useState(false);
  const [canActivateAR, setCanActivateAR] = useState(false);
  const [arStatus, setArStatus] = useState('idle');
  const [arMessage, setArMessage] = useState(null);
  const [liveBounds, setLiveBounds] = useState(null);

  const viewerRef = useRef(null);
  const autoLaunchedRef = useRef(false);

  const resolvedGlbUrl = useMemo(() => resolveAbsoluteUrl(modelUrl), [modelUrl]);
  const resolvedUsdzUrl = useMemo(() => resolveAbsoluteUrl(usdzUrl || ''), [usdzUrl]);
  const hasRealDimensions = Boolean(dimensions?.widthCm && dimensions?.heightCm);

  useEffect(() => {
    if (!isOpen) {
      autoLaunchedRef.current = false;
      return;
    }
    return ensureModelViewerScript(
      () => setViewerReady(true),
      () => setArMessage('Could not load the WebXR AR engine.')
    );
  }, [isOpen]);

  const handleClose = () => {
    autoLaunchedRef.current = false;
    setModelLoaded(false);
    setArStatus('idle');
    setArMessage(null);
    setLiveBounds(null);
    onClose();
  };

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!isOpen || !viewerReady || !viewer) return;

    const onLoad = () => {
      setModelLoaded(true);
      const arSupported = Boolean(viewer.canActivateAR);
      setCanActivateAR(arSupported);

      if (hasRealDimensions) {
        viewer.scale = computePhysicalScaleVector(viewer, dimensions, baseDimensions);
      }
      if (selectedFinish) {
        applyFrameFinishToModelViewer(viewer, selectedFinish);
      }
      setLiveBounds(measureModelBounds(viewer, dimensions));

      if (arSupported && !autoLaunchedRef.current) {
        autoLaunchedRef.current = true;
        try {
          const res = viewer.activateAR();
          if (res && typeof res.catch === 'function') {
            res.catch(() => {
              // Browser may require a direct tap on the Launch button after load.
            });
          }
        } catch {
          // Ignore; user can tap the Launch button below.
        }
      }
    };

    const onARStatus = (event) => {
      const status = event.detail?.status;
      setCanActivateAR(Boolean(viewer.canActivateAR));
      if (status === 'session-started') {
        setArStatus('started');
        setArMessage(null);
        setLiveBounds(measureModelBounds(viewer, dimensions));
      } else if (status === 'failed') {
        setArStatus('failed');
        setArMessage(
          'WebXR AR could not start on this browser. Check camera permissions and ARCore support.'
        );
      }
    };

    const onCameraChange = () => {
      const next = measureModelBounds(viewer, dimensions);
      if (next) {
        setLiveBounds((prev) =>
          prev &&
          prev.widthCm === next.widthCm &&
          prev.heightCm === next.heightCm &&
          prev.depthCm === next.depthCm
            ? prev
            : next
        );
      }
    };

    viewer.addEventListener('load', onLoad);
    viewer.addEventListener('ar-status', onARStatus);
    viewer.addEventListener('camera-change', onCameraChange);
    return () => {
      viewer.removeEventListener('load', onLoad);
      viewer.removeEventListener('ar-status', onARStatus);
      viewer.removeEventListener('camera-change', onCameraChange);
    };
  }, [isOpen, viewerReady, dimensions, baseDimensions, hasRealDimensions, selectedFinish]);

  const handleLaunchWebXR = () => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    setArMessage(null);
    if (!viewer.canActivateAR) {
      setArMessage(
        'WebXR AR is not available on this device/browser. Open in Chrome on an ARCore Android phone or Safari on iOS.'
      );
      return;
    }
    try {
      const res = viewer.activateAR();
      if (res && typeof res.catch === 'function') {
        res.catch(() => {
          setArMessage('Could not start WebXR AR session.');
        });
      }
    } catch {
      setArMessage('Could not start WebXR AR session on this device.');
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`View ${productName} in Room (WebXR AR)`}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/65 backdrop-blur-sm"
    >
      <div className="w-full max-w-xl rounded-2xl bg-white border border-forma-border shadow-forma-lg overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-forma-border">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-forma-text">
              View in Room (WebXR)
            </h2>
            <p className="text-[11px] text-forma-text-secondary">
              {productName}
              {hasRealDimensions
                ? ` • ${dimensions.widthCm} × ${dimensions.heightCm}${dimensions.depthCm ? ` × ${dimensions.depthCm}` : ''} cm`
                : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 rounded-lg text-forma-text-secondary hover:text-forma-text hover:bg-forma-muted"
            aria-label="Close WebXR AR"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* GLB WebXR Stage */}
        <div className="relative h-[320px] sm:h-[380px] bg-slate-100 overflow-hidden">
          {viewerReady ? (
            <model-viewer
              ref={viewerRef}
              src={resolvedGlbUrl}
              ios-src={resolvedUsdzUrl || undefined}
              poster={posterUrl || undefined}
              alt={`${productName} WebXR AR`}
              camera-controls
              interaction-prompt="none"
              environment-image="neutral"
              tone-mapping="commerce"
              shadow-intensity="0.6"
              ar
              ar-modes="webxr quick-look"
              ar-placement="wall"
              ar-scale={hasRealDimensions ? 'fixed' : 'auto'}
              loading="eager"
              style={{
                width: '100%',
                height: '100%',
                backgroundColor: 'transparent',
                '--poster-color': 'transparent',
                '--min-hotspot-opacity': '1',
              }}
            >
              <span slot="ar-button" className="hidden" />
              <LiveDimensionHotspots bounds={liveBounds} visible={true} />
            </model-viewer>
          ) : (
            <div className="h-full flex items-center justify-center">
              <Loader2 className="w-7 h-7 text-forma-accent animate-spin" />
            </div>
          )}

          {!modelLoaded && viewerReady && (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/60 backdrop-blur-[1px] pointer-events-none">
              <div className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-forma-border shadow-sm text-xs font-medium text-forma-text">
                <Loader2 className="w-4 h-4 animate-spin text-forma-accent" />
                <span>Loading GLB for WebXR…</span>
              </div>
            </div>
          )}

          {liveBounds && (
            <div className="absolute top-3 left-3 z-10 pointer-events-none inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900/85 border border-emerald-400/80 text-emerald-300 font-mono text-[11px] font-bold shadow-md">
              <span>
                L {liveBounds.widthCm} cm ({liveBounds.widthIn}&quot;) × B {liveBounds.heightCm} cm ({liveBounds.heightIn}&quot;)
              </span>
            </div>
          )}
        </div>

        {/* WebXR Launch Action */}
        <div className="p-4 sm:p-5 space-y-3">
          {arMessage && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] font-medium text-amber-900">
              {arMessage}
            </div>
          )}

          {hasRealDimensions && (
            <div className="flex items-center gap-2 text-[11px] text-forma-text-secondary bg-forma-muted px-3 py-2 rounded-lg">
              <Ruler className="w-3.5 h-3.5 text-forma-accent shrink-0" />
              <span>
                Real-world scale locked to <strong>{dimensions.widthCm} × {dimensions.heightCm} cm</strong>.
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={handleLaunchWebXR}
            disabled={!modelLoaded || arStatus === 'starting'}
            className="w-full py-2.5 px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-2 bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 shadow-sm transition-all"
          >
            <Camera className="w-4 h-4" />
            <span>
              {!modelLoaded
                ? 'Preparing GLB…'
                : canActivateAR
                  ? 'Open GLB in WebXR'
                  : 'Launch WebXR AR'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
