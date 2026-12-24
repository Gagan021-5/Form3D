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
} from 'lucide-react';

const MODEL_VIEWER_CDN = 'https://ajax.googleapis.com/ajax/libs/model-viewer/4.4.0/model-viewer.min.js';
const DEFAULT_ORBIT = '12deg 84deg auto';

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function ModelViewer({
  modelUrl,
  productName = 'Product Model',
  onDownload,
  className = '',
  showHint = true,
}) {
  const [viewerReady, setViewerReady] = useState(
    () => typeof customElements !== 'undefined' && Boolean(customElements.get('model-viewer'))
  );
  const [viewerScriptError, setViewerScriptError] = useState(null);
  const [loadProgress, setLoadProgress] = useState(0);
  const [modelLoaded, setModelLoaded] = useState(false);
  const [loadError, setLoadError] = useState(null);

  const [autoRotate, setAutoRotate] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const containerRef = useRef(null);
  const viewerRef = useRef(null);

  const resolvedModelUrl = useMemo(() => {
    if (!modelUrl) return '';
    if (modelUrl.startsWith('http://') || modelUrl.startsWith('https://') || modelUrl.startsWith('blob:')) {
      return modelUrl;
    }
    if (typeof window !== 'undefined') {
      return new URL(modelUrl, window.location.origin).href;
    }
    return modelUrl;
  }, [modelUrl]);

  // Register Google <model-viewer>
  useEffect(() => {
    if (typeof customElements === 'undefined') return;
    if (customElements.get('model-viewer')) {
      setViewerReady(true);
      return;
    }

    let script = document.querySelector(`script[src*="model-viewer"]`);
    if (!script) {
      script = document.createElement('script');
      script.type = 'module';
      script.src = MODEL_VIEWER_CDN;
      document.head.appendChild(script);
    }

    const onError = () => {
      setViewerScriptError('Could not load the 3D viewer engine. Check your internet connection and retry.');
    };
    script.addEventListener('error', onError, { once: true });

    customElements
      .whenDefined('model-viewer')
      .then(() => setViewerReady(true))
      .catch(() => { });

    return () => {
      script?.removeEventListener('error', onError);
    };
  }, []);

  useEffect(() => {
    setModelLoaded(false);
    setLoadProgress(0);
    setLoadError(null);
  }, [resolvedModelUrl]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewerReady || !viewer) return;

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
    };

    const onError = () => {
      setLoadError('Unable to load or parse this 3D model file. Please verify the GLB asset.');
    };

    viewer.addEventListener('progress', onProgress);
    viewer.addEventListener('load', onLoad);
    viewer.addEventListener('error', onError);

    return () => {
      viewer.removeEventListener('progress', onProgress);
      viewer.removeEventListener('load', onLoad);
      viewer.removeEventListener('error', onError);
    };
  }, [viewerReady, resolvedModelUrl]);

    const resetView = useCallback(() => {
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
        containerRef.current.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => { });
      } else {
        document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => { });
      }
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
          auto-rotate={autoRotate ? '' : undefined}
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
          }}
        />
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <Loader2 className="w-8 h-8 text-forma-accent animate-spin mb-2" />
          <p className="text-xs font-medium text-forma-text-secondary">Loading 3D viewer...</p>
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

                {/* Interaction Hint */}
                {showHint && (
                  <div className="absolute top-3 left-3 right-3 z-10 flex items-center justify-between pointer-events-none">
                    <span className="text-[10px] sm:text-[11px] font-medium tracking-wide uppercase px-2.5 py-1 rounded-lg bg-white/85 backdrop-blur-sm border border-forma-border text-forma-text-secondary truncate max-w-[90%]">
                      3D View &bull; Drag to rotate &bull; Pinch / scroll to zoom &bull; 2-finger drag to pan
                    </span>
                  </div>
                )}

                    {/* Minimal Floating Controls */ }
                    < div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-20 flex items-center pointer-events-none max-w-[calc(100%-1.5rem)]">
                  <div className="flex items-center gap-1 sm:gap-1.5 p-1.5 bg-white/95 backdrop-blur-md rounded-2xl border border-forma-border shadow-forma-md pointer-events-auto">
                    <button
                      type="button"
                      onClick={resetView}
                      title="Reset Camera"
                      className="px-2.5 py-1.5 text-xs font-medium text-forma-text hover:text-forma-accent hover:bg-forma-muted rounded-xl transition-colors flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Reset</span>
                    </button>

                      <button
                        type="button"
                        onClick={() => setAutoRotate((v) => !v)}
                        title={autoRotate ? 'Pause Rotation' : 'Auto Rotate'}
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-xl transition-colors flex items-center gap-1.5 ${autoRotate
                            ? 'text-forma-accent bg-forma-accent/10'
                            : 'text-forma-text hover:text-forma-accent hover:bg-forma-muted'
                          }`}
                      >
                        {autoRotate ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                        <span className="hidden sm:inline">{autoRotate ? 'Rotating' : 'Spin'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={toggleFullscreen}
                        title="Toggle Fullscreen"
                        className="p-2 sm:p-1.5 text-forma-text hover:text-forma-accent hover:bg-forma-muted rounded-xl transition-colors"
                      >
                        {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                      </button>

                      {onDownload && (
                        <>
                          <div className="w-[1px] h-5 bg-forma-border mx-0.5" />
                          <button
                            type="button"
                            onClick={onDownload}
                            title="Download 3D Model"
                            className="px-2.5 py-1.5 text-xs font-semibold text-forma-text hover:text-forma-accent hover:bg-forma-muted rounded-xl transition-colors flex items-center gap-1.5"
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
