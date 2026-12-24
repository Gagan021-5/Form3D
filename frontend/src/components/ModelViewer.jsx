import { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import {
  RotateCcw,
  Play,
  Pause,
  Maximize2,
  Minimize2,
  AlertCircle,
  Download,
  Loader2,
  Box,
  Ruler,
  Palette,
} from 'lucide-react';
import {
  applyFrameFinishToModelViewer,
  clamp,
  computePhysicalScaleVector,
  DEFAULT_ORBIT,
  ensureModelViewerScript,
  formatInchesAndCm,
  formatVariantPrice,
  measureModelBounds,
  resolveAbsoluteUrl,
  syncSelectedSizeToStorefront,
  VIEW_PRESETS,
} from '../utils/modelViewerHelpers.js';
import { LiveDimensionHotspots } from './LiveDimensionHotspots.jsx';

export function ModelViewer({
  modelUrl,
  posterUrl = null,
  productName = 'Product Model',
  onDownload,
  className = '',
  lazyLoad = true,
  baseDimensions = null,
  frameFinishes = null,
  sizeVariants = null,
  selectedFinish = null,
  selectedSize = null,
  onSelectFinish = null,
  onSelectSize = null,
  showHint = true,
}) {
  const [activated, setActivated] = useState(!lazyLoad);
  const [viewerReady, setViewerReady] = useState(
    () => typeof customElements !== 'undefined' && Boolean(customElements.get('model-viewer'))
  );
  const [viewerScriptError, setViewerScriptError] = useState(null);
  const [loadProgress, setLoadProgress] = useState(0);
  const [modelLoaded, setModelLoaded] = useState(false);
  const [loadError, setLoadError] = useState(null);

  const [autoRotate, setAutoRotate] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [activePreset, setActivePreset] = useState('relief');
  const [showBounds, setShowBounds] = useState(true);
  const [liveBounds, setLiveBounds] = useState(null);
  const [zoomFactor, setZoomFactor] = useState(1);
  const baselineFovRef = useRef(null);

  // Local fallback variation selection if parent does not control it
  const [internalFinish, setInternalFinish] = useState(null);
  const [internalSize, setInternalSize] = useState(null);

  const activeFinish = selectedFinish ?? internalFinish ?? frameFinishes?.[0] ?? null;
  const activeSize = selectedSize ?? internalSize ?? sizeVariants?.[0] ?? null;

  const activeDimensions = useMemo(() => {
    if (activeSize?.widthCm && activeSize?.heightCm) {
      return {
        widthCm: activeSize.widthCm,
        heightCm: activeSize.heightCm,
        depthCm: activeSize.depthCm ?? baseDimensions?.depthCm ?? null,
      };
    }
    if (baseDimensions?.widthCm && baseDimensions?.heightCm) {
      return baseDimensions;
    }
    return null;
  }, [activeSize, baseDimensions]);

  const containerRef = useRef(null);
  const viewerRef = useRef(null);
  const resolvedModelUrl = useMemo(() => resolveAbsoluteUrl(modelUrl), [modelUrl]);

  // Load <model-viewer> script only when activated (or already defined)
  useEffect(() => {
    if (!activated) return;
    return ensureModelViewerScript(
      () => setViewerReady(true),
      () =>
        setViewerScriptError(
          'Could not load the 3D viewer engine. Check your internet connection and retry.'
        )
    );
  }, [activated]);

  // Attach lifecycle listeners without calling synchronous setState on mount
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!activated || !viewerReady || !viewer) return;

    const onProgress = (event) => {
      const progress = event.detail?.totalProgress;
      if (Number.isFinite(progress)) {
        setLoadProgress(clamp(progress, 0, 1));
      }
    };

    const onLoad = () => {
      setModelLoaded(true);
      setLoadProgress(1);
      setLoadError(null);
      if (activeDimensions) {
        viewer.scale = computePhysicalScaleVector(viewer, activeDimensions, baseDimensions);
        viewer.updateFraming?.();
      }
      if (activeFinish) {
        applyFrameFinishToModelViewer(viewer, activeFinish);
      }
      setLiveBounds(measureModelBounds(viewer, activeDimensions));
      const fov = typeof viewer.getFieldOfView === 'function' ? viewer.getFieldOfView() : null;
      if (fov && fov > 0) {
        baselineFovRef.current = fov;
        setZoomFactor(1);
      }
    };

    const onCameraChange = () => {
      const fov = typeof viewer.getFieldOfView === 'function' ? viewer.getFieldOfView() : null;
      if (fov && fov > 0 && baselineFovRef.current) {
        const nextFactor = Number(clamp(baselineFovRef.current / fov, 0.25, 6).toFixed(3));
        setZoomFactor((prev) => (Math.abs(prev - nextFactor) > 0.005 ? nextFactor : prev));
      }
    };

    const onError = () => {
      setLoadError('Unable to download or render this 3D model. Check your network and try again.');
    };

    viewer.addEventListener('progress', onProgress);
    viewer.addEventListener('load', onLoad);
    viewer.addEventListener('camera-change', onCameraChange);
    viewer.addEventListener('error', onError);

    return () => {
      viewer.removeEventListener('progress', onProgress);
      viewer.removeEventListener('load', onLoad);
      viewer.removeEventListener('camera-change', onCameraChange);
      viewer.removeEventListener('error', onError);
    };
  }, [activated, viewerReady, resolvedModelUrl, activeDimensions, baseDimensions, activeFinish]);

  // Apply finish and size variations on the already-loaded model without re-downloading GLB
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!modelLoaded || !viewer) return;
    if (activeFinish) {
      applyFrameFinishToModelViewer(viewer, activeFinish);
    }
    if (activeDimensions) {
      viewer.scale = computePhysicalScaleVector(viewer, activeDimensions, baseDimensions);
      viewer.updateFraming?.();
    }
    setLiveBounds(measureModelBounds(viewer, activeDimensions));
  }, [modelLoaded, activeFinish, activeDimensions, baseDimensions]);

  const setCameraPreset = useCallback((preset) => {
    setActivePreset(preset.id);
    const viewer = viewerRef.current;
    if (viewer) {
      viewer.cameraOrbit = preset.orbit;
      viewer.cameraTarget = 'auto auto auto';
      viewer.fieldOfView = 'auto';
    }
  }, []);

  const resetView = useCallback(() => {
    setActivePreset('relief');
    const viewer = viewerRef.current;
    if (viewer) {
      viewer.cameraOrbit = DEFAULT_ORBIT;
      viewer.cameraTarget = 'auto auto auto';
      viewer.fieldOfView = 'auto';
    }
  }, []);

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  const handleFinishPick = (finish) => {
    if (onSelectFinish) onSelectFinish(finish);
    else setInternalFinish(finish);
  };

  const handleSizePick = (size) => {
    if (onSelectSize) onSelectSize(size);
    else setInternalSize(size);
    syncSelectedSizeToStorefront(size);
  };

  if (loadError || viewerScriptError) {
    return (
      <div className={`relative flex flex-col items-center justify-center p-8 bg-forma-muted rounded-xl border border-forma-border min-h-[380px] ${className}`}>
        <div className="w-12 h-12 rounded-full bg-red-50 flex items-center justify-center text-forma-error mb-4">
          <AlertCircle className="w-6 h-6" />
        </div>
        <h3 className="text-base font-semibold text-forma-text mb-1">Failed to Render 3D Model</h3>
        <p className="text-xs text-forma-text-secondary text-center max-w-md mb-5">
          {loadError || viewerScriptError}
        </p>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setLoadError(null);
              setViewerScriptError(null);
              setModelLoaded(false);
              setLoadProgress(0);
            }}
            className="px-4 py-2 text-xs font-medium text-forma-accent bg-forma-accent/10 hover:bg-forma-accent/20 rounded-lg transition-colors"
          >
            Try Again
          </button>
          {onDownload && (
            <button
              type="button"
              onClick={onDownload}
              className="px-4 py-2 text-xs font-medium text-white bg-forma-accent hover:bg-forma-accent-hover rounded-lg transition-colors flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Download GLB File
            </button>
          )}
        </div>
      </div>
    );
  }

  // Lightweight poster-first view: zero GLB download until customer opens 3D
  if (!activated) {
    return (
      <div
        ref={containerRef}
        aria-label={`3D poster preview for ${productName}`}
        style={{
          background: 'radial-gradient(circle at 50% 35%, #FFFFFF 0%, #EEF2F7 100%)',
        }}
        className={`relative w-full min-h-[360px] sm:min-h-[440px] rounded-2xl overflow-hidden border border-forma-border card-shadow flex flex-col items-center justify-center p-6 text-center select-none ${className}`}
      >
        {posterUrl ? (
          <img
            src={posterUrl}
            alt={productName}
            className="max-h-64 sm:max-h-72 w-auto object-contain rounded-xl shadow-sm mb-5"
            loading="lazy"
          />
        ) : (
          <div className="w-20 h-20 rounded-2xl bg-forma-accent/10 text-forma-accent flex items-center justify-center mb-4">
            <Box className="w-10 h-10" />
          </div>
        )}

        <div className="space-y-1.5 mb-5">
          <p className="text-sm font-bold text-forma-text">{productName}</p>
          <p className="text-xs text-forma-text-secondary max-w-sm">
            Inspect 360° relief depth, frame finish, and real-world proportions in interactive 3D.
          </p>
          {activeDimensions && (
            <p className="text-[11px] font-mono font-semibold text-forma-accent pt-0.5">
              {activeDimensions.widthCm} × {activeDimensions.heightCm}
              {activeDimensions.depthCm ? ` × ${activeDimensions.depthCm}` : ''} cm
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => setActivated(true)}
          className="px-5 py-2.5 rounded-xl text-xs font-bold bg-forma-accent text-white hover:bg-forma-accent-hover active:scale-95 shadow-forma-md transition-all flex items-center gap-2"
        >
          <Box className="w-4 h-4" />
          <span>Explore in 3D</span>
        </button>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      aria-label={`3D viewer for ${productName}`}
      style={{
        background: 'radial-gradient(circle at 50% 35%, #FFFFFF 0%, #F1F5F9 100%)',
      }}
      className={`relative w-full min-h-[360px] sm:min-h-[440px] rounded-2xl overflow-hidden border border-forma-border card-shadow select-none ${className}`}
    >
      {viewerReady ? (
        <model-viewer
          ref={viewerRef}
          src={resolvedModelUrl}
          poster={posterUrl || undefined}
          alt={productName}
          camera-controls
          enable-pan
          interaction-prompt="none"
          camera-orbit={DEFAULT_ORBIT}
          min-field-of-view="8deg"
          max-field-of-view="75deg"
          interpolation-decay="60"
          environment-image="neutral"
          tone-mapping="commerce"
          exposure="1.05"
          shadow-intensity="0.7"
          shadow-softness="0.9"
          auto-rotate={autoRotate}
          auto-rotate-delay="0"
          rotation-per-second="18deg"
          touch-action="pan-y"
          loading="eager"
          reveal="auto"
          style={{
            width: '100%',
            height: '100%',
            minHeight: 'inherit',
            backgroundColor: 'transparent',
            '--poster-color': 'transparent',
            '--min-hotspot-opacity': '1',
          }}
        >
          <LiveDimensionHotspots bounds={liveBounds} zoomFactor={zoomFactor} visible={showBounds} />
        </model-viewer>
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <Loader2 className="w-8 h-8 text-forma-accent animate-spin mb-2" />
          <p className="text-xs font-medium text-forma-text-secondary">Initializing 3D viewer...</p>
        </div>
      )}

      {/* Loading Progress Overlay */}
      {viewerReady && !modelLoaded && (
        <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none">
          <div className="flex flex-col items-center justify-center px-6 py-4 bg-white/92 backdrop-blur-md rounded-2xl border border-forma-border shadow-forma-md max-w-xs w-[85%]">
            <Loader2 className="w-7 h-7 text-forma-accent animate-spin mb-2" />
            <p className="text-xs font-semibold text-forma-text">
              Loading 3D model… {Math.round(loadProgress * 100)}%
            </p>
            <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden mt-2">
              <div
                className="h-full bg-forma-accent transition-all duration-150"
                style={{ width: `${Math.round(loadProgress * 100)}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Top Bar: Hint & Metadata Dimensions Badge */}
      <div className="absolute top-3 left-3 right-3 z-10 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        {showHint && (
          <span className="text-[10px] sm:text-[11px] font-medium tracking-wide uppercase px-2.5 py-1 rounded-lg bg-white/88 backdrop-blur-sm border border-forma-border text-forma-text-secondary truncate max-w-[65%]">
            360° 3D View &bull; Drag to rotate &bull; Pinch / scroll to zoom
          </span>
        )}

        {(activeDimensions || liveBounds) && (() => {
          const w = activeDimensions?.widthCm ?? liveBounds?.widthCm;
          const h = activeDimensions?.heightCm ?? liveBounds?.heightCm;
          const lb = `${Math.round(w * zoomFactor)} × ${Math.round(h * zoomFactor)}`;
          return (
            <button
              type="button"
              onClick={() => setShowBounds((v) => !v)}
              title={formatInchesAndCm(w, h).fullLabel}
              className={`pointer-events-auto inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg backdrop-blur-md border shadow-forma-sm text-[11px] font-mono font-semibold shrink-0 transition-colors ${
                showBounds
                  ? 'bg-slate-900/90 border-white/85 text-white'
                  : 'bg-white/92 border-forma-border text-forma-text'
              }`}
            >
              <Ruler className="w-3 h-3" />
              <span>({lb})</span>
            </button>
          );
        })()}
      </div>

      {/* Frame Finish & Size Variant Bar (when configured on product) */}
      {(frameFinishes?.length > 0 || sizeVariants?.length > 0) && (
        <div className="absolute left-3 bottom-16 z-20 flex flex-col gap-1.5 max-w-[calc(100%-1.5rem)] pointer-events-auto">
          {frameFinishes?.length > 0 && (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/92 backdrop-blur-md border border-forma-border shadow-forma-sm flex-wrap">
              <Palette className="w-3.5 h-3.5 text-forma-text-secondary shrink-0" />
              <span className="text-[10px] font-semibold text-forma-text-secondary mr-0.5">Frame:</span>
              {frameFinishes.map((finish) => {
                const selected = activeFinish?.id === finish.id;
                return (
                  <button
                    key={finish.id}
                    type="button"
                    onClick={() => handleFinishPick(finish)}
                    title={finish.name}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-semibold border transition-all ${
                      selected
                        ? 'border-forma-accent bg-forma-accent/10 text-forma-accent'
                        : 'border-forma-border bg-white text-forma-text hover:bg-forma-muted'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-black/15"
                      style={{ backgroundColor: finish.hex }}
                    />
                    <span>{finish.name}</span>
                  </button>
                );
              })}
            </div>
          )}

          {sizeVariants?.length > 0 && (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/92 backdrop-blur-md border border-forma-border shadow-forma-sm flex-wrap">
              <Ruler className="w-3.5 h-3.5 text-forma-text-secondary shrink-0" />
              <span className="text-[10px] font-semibold text-forma-text-secondary mr-0.5">Size:</span>
              {sizeVariants.map((size) => {
                const selected = activeSize?.id === size.id;
                const priceText = formatVariantPrice(size.price, size.currency);
                const dims = formatInchesAndCm(size.widthCm, size.heightCm, size.depthCm);
                return (
                  <button
                    key={size.id}
                    type="button"
                    onClick={() => handleSizePick(size)}
                    title={dims.fullLabel}
                    className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold border transition-all ${
                      selected
                        ? 'border-forma-accent bg-forma-accent/10 text-forma-accent'
                        : 'border-forma-border bg-white text-forma-text hover:bg-forma-muted'
                    }`}
                  >
                    {size.label} ({dims.inchesLabel})
                    {priceText ? ` • ${priceText}` : ''}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Floating Controls: Camera Angle Presets + Reset + Spin + Fullscreen + Download */}
      <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-20 flex items-center pointer-events-none max-w-[calc(100%-1.5rem)]">
        <div className="flex items-center gap-1 sm:gap-1.5 p-1.5 bg-white/95 backdrop-blur-md rounded-2xl border border-forma-border shadow-forma-md pointer-events-auto overflow-x-auto max-w-full">
          {VIEW_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => setCameraPreset(preset)}
              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold transition-colors shrink-0 ${
                activePreset === preset.id
                  ? 'bg-forma-text text-white'
                  : 'text-forma-text hover:text-forma-accent hover:bg-forma-muted'
              }`}
            >
              {preset.label}
            </button>
          ))}

          <div className="w-[1px] h-5 bg-forma-border mx-0.5 shrink-0" />

          <button
            type="button"
            onClick={resetView}
            title="Reset Camera"
            className="p-2 sm:p-1.5 text-forma-text hover:text-forma-accent hover:bg-forma-muted rounded-xl transition-colors shrink-0"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setAutoRotate((v) => !v)}
            title={autoRotate ? 'Pause Rotation' : 'Auto Rotate'}
            className={`p-2 sm:p-1.5 rounded-xl transition-colors shrink-0 ${
              autoRotate
                ? 'text-forma-accent bg-forma-accent/10'
                : 'text-forma-text hover:text-forma-accent hover:bg-forma-muted'
            }`}
          >
            {autoRotate ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            title="Toggle Fullscreen"
            className="p-2 sm:p-1.5 text-forma-text hover:text-forma-accent hover:bg-forma-muted rounded-xl transition-colors shrink-0"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          {onDownload && (
            <>
              <div className="w-[1px] h-5 bg-forma-border mx-0.5 shrink-0" />
              <button
                type="button"
                onClick={onDownload}
                title="Download 3D Model"
                className="px-2.5 py-1.5 text-xs font-semibold text-forma-text hover:text-forma-accent hover:bg-forma-muted rounded-xl transition-colors flex items-center gap-1.5 shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Download</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
