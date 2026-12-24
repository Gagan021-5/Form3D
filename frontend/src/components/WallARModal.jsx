import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Loader2, Ruler, X } from 'lucide-react';
import {
  applyFrameFinishToModelViewer,
  clamp,
  computePhysicalScaleVector,
  ensureModelViewerScript,
  formatInchesAndCm,
  formatVariantPrice,
  measureModelBounds,
  measureProjectedBoxPx,
  resolveAbsoluteUrl,
  syncSelectedSizeToStorefront,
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
  sizeVariants = null,
  selectedSize = null,
  onSelectSize = null,
}) {
  const [viewerReady, setViewerReady] = useState(
    () => typeof customElements !== 'undefined' && Boolean(customElements.get('model-viewer'))
  );
  const [modelLoaded, setModelLoaded] = useState(false);
  const [canActivateAR, setCanActivateAR] = useState(false);
  const [arStatus, setArStatus] = useState('idle');
  const [arMessage, setArMessage] = useState(null);
  const [liveBounds, setLiveBounds] = useState(null);
  const [zoomFactor, setZoomFactor] = useState(1);
  const [internalSize, setInternalSize] = useState(null);

  const viewerRef = useRef(null);
  const autoLaunchedRef = useRef(false);
  const baselineFovRef = useRef(null);
  const baselineArPxRef = useRef(null);
  const isArSessionRef = useRef(false);

  const activeSize = selectedSize ?? internalSize ?? sizeVariants?.[0] ?? null;

  const activeDimensions = useMemo(() => {
    if (activeSize?.widthCm && activeSize?.heightCm) {
      return {
        widthCm: activeSize.widthCm,
        heightCm: activeSize.heightCm,
        depthCm: activeSize.depthCm ?? baseDimensions?.depthCm ?? dimensions?.depthCm ?? null,
      };
    }
    return dimensions ?? baseDimensions ?? null;
  }, [activeSize, baseDimensions, dimensions]);

  const resolvedGlbUrl = useMemo(() => resolveAbsoluteUrl(modelUrl), [modelUrl]);
  const resolvedUsdzUrl = useMemo(() => resolveAbsoluteUrl(usdzUrl || ''), [usdzUrl]);
  const hasRealDimensions = Boolean(activeDimensions?.widthCm && activeDimensions?.heightCm);

  const handleSizePick = useCallback(
    (size) => {
      if (!size) return;
      if (onSelectSize) onSelectSize(size);
      else setInternalSize(size);
      syncSelectedSizeToStorefront(size);
    },
    [onSelectSize]
  );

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
    setZoomFactor(1);
    baselineFovRef.current = null;
    baselineArPxRef.current = null;
    isArSessionRef.current = false;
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
        viewer.scale = computePhysicalScaleVector(viewer, activeDimensions, baseDimensions);
      }
      if (selectedFinish) {
        applyFrameFinishToModelViewer(viewer, selectedFinish);
      }
      setLiveBounds(measureModelBounds(viewer, activeDimensions));
      const fov = typeof viewer.getFieldOfView === 'function' ? viewer.getFieldOfView() : null;
      if (fov && fov > 0) {
        baselineFovRef.current = fov;
        setZoomFactor(1);
      }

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
        isArSessionRef.current = true;
        setArStatus('started');
        setArMessage(null);
        setLiveBounds(measureModelBounds(viewer, activeDimensions));
        baselineArPxRef.current = null;
        requestAnimationFrame(() => {
          const px = measureProjectedBoxPx(viewer);
          if (px?.widthPx) baselineArPxRef.current = px.widthPx;
        });
      } else if (status === 'failed') {
        isArSessionRef.current = false;
        setArStatus('failed');
        setArMessage(
          'WebXR AR could not start on this browser. Check camera permissions and ARCore support.'
        );
      } else if (status === 'not-presenting') {
        isArSessionRef.current = false;
      }
    };

    const onCameraChange = () => {
      if (isArSessionRef.current) {
        const px = measureProjectedBoxPx(viewer);
        if (px?.widthPx) {
          if (!baselineArPxRef.current) baselineArPxRef.current = px.widthPx;
          const nextFactor = Number(
            clamp(px.widthPx / baselineArPxRef.current, 0.25, 6).toFixed(3)
          );
          setZoomFactor((prev) => (Math.abs(prev - nextFactor) > 0.005 ? nextFactor : prev));
        }
        return;
      }

      const fov = typeof viewer.getFieldOfView === 'function' ? viewer.getFieldOfView() : null;
      if (fov && fov > 0 && baselineFovRef.current) {
        const nextFactor = Number(clamp(baselineFovRef.current / fov, 0.25, 6).toFixed(3));
        setZoomFactor((prev) => (Math.abs(prev - nextFactor) > 0.005 ? nextFactor : prev));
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
  }, [isOpen, viewerReady, activeDimensions, baseDimensions, hasRealDimensions, selectedFinish]);

  // Update physical scale in-place without unmounting or breaking the WebXR wall anchor
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!isOpen || !modelLoaded || !viewer) return;
    if (hasRealDimensions) {
      viewer.scale = computePhysicalScaleVector(viewer, activeDimensions, baseDimensions);
    }
    setLiveBounds(measureModelBounds(viewer, activeDimensions));
  }, [isOpen, modelLoaded, activeDimensions, baseDimensions, hasRealDimensions]);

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

  const formattedDim = hasRealDimensions
    ? formatInchesAndCm(
        activeDimensions.widthCm,
        activeDimensions.heightCm,
        activeDimensions.depthCm
      )
    : liveBounds
      ? formatInchesAndCm(liveBounds.widthCm, liveBounds.heightCm, liveBounds.depthCm)
      : null;

  const activePrice = formatVariantPrice(activeSize?.price, activeSize?.currency);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`View ${productName} in Room (WebXR AR)`}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/65 backdrop-blur-sm"
    >
      <div className="w-full max-w-xl rounded-2xl bg-white border border-forma-border shadow-forma-lg overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-forma-border">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-forma-text truncate">
              View in Room (WebXR)
            </h2>
            <p className="text-[11px] text-forma-text-secondary truncate">
              {productName}
              {formattedDim ? ` • ${formattedDim.fullLabel}` : ''}
              {activePrice ? ` • ${activePrice}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 rounded-lg text-forma-text-secondary hover:text-forma-text hover:bg-forma-muted shrink-0"
            aria-label="Close WebXR AR"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* GLB WebXR Stage */}
        <div className="relative h-[300px] sm:h-[360px] bg-slate-100 overflow-hidden">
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
              <LiveDimensionHotspots
                bounds={liveBounds}
                zoomFactor={zoomFactor}
                visible={true}
                sizeVariants={arStatus === 'started' ? sizeVariants : null}
                activeSizeId={activeSize?.id}
                onSelectSize={handleSizePick}
              />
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

          {(formattedDim || liveBounds) && (
            <div className="absolute top-3 left-3 z-10 pointer-events-none inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900/85 border border-white/85 text-white font-mono text-[11px] font-bold shadow-md">
              <span>
                ({Math.round((activeDimensions?.widthCm ?? liveBounds?.widthCm) * zoomFactor)} ×{' '}
                {Math.round((activeDimensions?.heightCm ?? liveBounds?.heightCm) * zoomFactor)})
              </span>
            </div>
          )}
        </div>

        {/* True-to-Scale Size Selector & WebXR Launch */}
        <div className="p-4 sm:p-5 space-y-3 overflow-y-auto">
          {arMessage && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] font-medium text-amber-900">
              {arMessage}
            </div>
          )}

          {sizeVariants?.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-forma-text flex items-center gap-1.5">
                  <Ruler className="w-3.5 h-3.5 text-forma-accent" />
                  <span>Select Physical Size (True-to-Scale)</span>
                </span>
                {activePrice && (
                  <span className="font-bold text-forma-accent">{activePrice}</span>
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {sizeVariants.map((variant) => {
                  const selected = activeSize?.id === variant.id;
                  const dims = formatInchesAndCm(
                    variant.widthCm,
                    variant.heightCm,
                    variant.depthCm
                  );
                  const priceText = formatVariantPrice(variant.price, variant.currency);
                  return (
                    <button
                      key={variant.id}
                      type="button"
                      onClick={() => handleSizePick(variant)}
                      className={`text-left px-2.5 py-2 rounded-xl border transition-all ${
                        selected
                          ? 'border-blue-600 bg-blue-50/80 ring-1 ring-blue-600/30'
                          : 'border-forma-border bg-white hover:bg-forma-muted'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-bold text-forma-text truncate">
                          {variant.label}
                        </span>
                        {priceText && (
                          <span className="text-[10px] font-semibold text-blue-700 shrink-0">
                            {priceText}
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] font-mono text-forma-text-secondary mt-0.5 truncate">
                        {dims.inchesLabel} &bull; {dims.cmLabel}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {hasRealDimensions && !sizeVariants?.length && (
            <div className="flex items-center gap-2 text-[11px] text-forma-text-secondary bg-forma-muted px-3 py-2 rounded-lg">
              <Ruler className="w-3.5 h-3.5 text-forma-accent shrink-0" />
              <span>
                Locked physical size: <strong>{formattedDim?.fullLabel}</strong>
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
