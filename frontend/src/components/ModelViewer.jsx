import { Suspense, useRef, useState, useMemo, useEffect, Component } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, ContactShadows, useGLTF, Html } from '@react-three/drei';
import * as THREE from 'three';
import {
  RotateCcw,
  Play,
  Pause,
  Grid,
  Maximize2,
  Minimize2,
  AlertCircle,
  Download,
  Loader2,
  Camera,
} from 'lucide-react';

// ─── Inner Model Component with Auto-centering and Normalization ──────
function ModelMesh({ url, wireframe }) {
  const gltf = useGLTF(url);

  // Clone scene so we don't mutate original cached object
  const sceneClone = useMemo(() => {
    const clone = gltf.scene.clone(true);

    // Compute bounding box to center and scale uniformly
    const box = new THREE.Box3().setFromObject(clone);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());

    // Normalize scale to fit in a ~2 unit box
    const maxDim = Math.max(size.x, size.y, size.z);
    const scale = maxDim > 0 ? 1.8 / maxDim : 1;

    clone.scale.setScalar(scale);
    clone.position.set(
      -center.x * scale,
      -center.y * scale + (size.y * scale) / 2 - 0.5,
      -center.z * scale
    );

    // Apply materials / wireframe if selected
    clone.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;

        if (Array.isArray(child.material)) {
          child.material.forEach((mat) => {
            mat.wireframe = wireframe;
          });
        } else if (child.material) {
          child.material.wireframe = wireframe;
        }
      }
    });

    return clone;
  }, [gltf, wireframe]);

  return <primitive object={sceneClone} />;
}

// ─── Loading Spinner ────────────────────────────────────────────────
function Loader() {
  return (
    <Html center>
      <div className="flex flex-col items-center justify-center p-6 bg-white/90 backdrop-blur-sm rounded-xl border border-forma-border shadow-forma-md">
        <Loader2 className="w-8 h-8 text-forma-accent animate-spin mb-3" />
        <p className="text-sm font-medium text-forma-text">Loading 3D asset...</p>
        <p className="text-xs text-forma-text-secondary mt-1">Parsing mesh geometry and PBR materials</p>
      </div>
    </Html>
  );
}

// ─── Error Boundary for 3D Canvas ───────────────────────────────────
class ThreeErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error) {
    console.error('[ModelViewer Error]', error);
  }

  render() {
    if (this.state.hasError && this.state.error) {
      return this.props.fallback(this.state.error);
    }
    return this.props.children;
  }
}

// ─── Main ModelViewer Component ─────────────────────────────────────
export function ModelViewer({
  modelUrl,
  productName = 'Product Model',
  onDownload,
  className = '',
  enableAR = true,
}) {
  const [autoRotate, setAutoRotate] = useState(true);
  const [wireframe, setWireframe] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [showARModal, setShowARModal] = useState(false);
  const [showBrowserAR, setShowBrowserAR] = useState(false);
  const [browserARReady, setBrowserARReady] = useState(false);
  const [browserARError, setBrowserARError] = useState(null);
  const [browserARProgress, setBrowserARProgress] = useState(0);
  const [browserARModelLoaded, setBrowserARModelLoaded] = useState(false);
  const [browserARStatus, setBrowserARStatus] = useState('idle');
  const [copiedLink, setCopiedLink] = useState(false);

  const containerRef = useRef(null);
  const controlsRef = useRef(null);
  const browserARViewerRef = useRef(null);

  useEffect(() => {
    if (!showBrowserAR || !browserARReady || !browserARViewerRef.current) return;
    const viewer = browserARViewerRef.current;
    const onProgress = (event) => {
      const progress = event.detail?.totalProgress;
      if (Number.isFinite(progress)) setBrowserARProgress(Math.max(0, Math.min(1, progress)));
    };
    const onLoad = () => setBrowserARModelLoaded(true);
    const onError = () => setBrowserARError('The model could not be prepared for AR. Close this window and try again.');
    const onARStatus = (event) => {
      const status = event.detail?.status;
      if (status === 'session-started') setBrowserARStatus('started');
      else if (status === 'failed') setBrowserARStatus('failed');
    };
    viewer.addEventListener('progress', onProgress);
    viewer.addEventListener('load', onLoad);
    viewer.addEventListener('error', onError);
    viewer.addEventListener('ar-status', onARStatus);
    return () => {
      viewer.removeEventListener('progress', onProgress);
      viewer.removeEventListener('load', onLoad);
      viewer.removeEventListener('error', onError);
      viewer.removeEventListener('ar-status', onARStatus);
    };
  }, [showBrowserAR, browserARReady]);

  useEffect(() => {
    if (showBrowserAR) useGLTF.clear(modelUrl);
  }, [showBrowserAR, modelUrl]);

  useEffect(() => {
    if (typeof customElements === 'undefined') return;
    if (customElements.get('model-viewer')) {
      setBrowserARReady(true);
      return;
    }

    const scriptId = 'qibo-model-viewer-library';
    let script = document.getElementById(scriptId);
    if (!script) {
      script = document.createElement('script');
      script.id = scriptId;
      script.type = 'module';
      script.src = 'https://ajax.googleapis.com/ajax/libs/model-viewer/4.4.0/model-viewer.min.js';
      document.head.appendChild(script);
    }
    script.addEventListener('load', () => setBrowserARReady(true), { once: true });
    script.addEventListener('error', () => setBrowserARError('Could not load the browser AR viewer. Check your internet connection and try again.'), { once: true });
    customElements.whenDefined('model-viewer').then(() => setBrowserARReady(true)).catch(() => {});
  }, []);

  const resetCamera = () => {
    if (controlsRef.current) {
      controlsRef.current.reset();
    }
  };

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  // Auto-launch AR camera if ?ar=true is present in URL
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('ar') === 'true' && modelUrl) {
      const userAgent = (navigator.userAgent || '').toLowerCase();
      if (userAgent.includes('android')) {
        const timer = setTimeout(() => {
          handleViewInRoom();
        }, 600);
        return () => clearTimeout(timer);
      } else {
        setShowARModal(true);
      }
    }
  }, [modelUrl]);

  // ─── Real AR Room Placement Handoff ──────────────────────────────
  const handleViewInRoom = () => {
    const userAgent = (navigator.userAgent || '').toLowerCase();
    const isAndroid = userAgent.includes('android');
    const isIOS = /iphone|ipad|ipod/.test(userAgent);

    const absoluteGlbUrl = modelUrl.startsWith('http')
      ? modelUrl
      : new URL(modelUrl, window.location.origin).href;

    if (isAndroid) {
      // Keep AR inside Chrome WebXR instead of launching the Google app. This
      // avoids Scene Viewer app crashes and uses the browser's camera session.
      if (absoluteGlbUrl.startsWith('https://')) setShowBrowserAR(true);
      else setShowARModal(true);
    } else if (isIOS) {
      // iOS Safari requires USDZ for native Quick Look AR. Show clear guidance modal.
      setShowARModal(true);
    } else {
      // Desktop: Show QR Code & mobile handoff modal
      setShowARModal(true);
    }
  };

  const copyPageLink = () => {
    navigator.clipboard?.writeText(window.location.href);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  if (loadError) {
    return (
      <div className={`relative flex flex-col items-center justify-center p-8 bg-forma-muted rounded-xl border border-forma-border min-h-[420px] ${className}`}>
        <div className="w-12 h-12 rounded-full bg-red-50 flex items-center justify-center text-forma-error mb-4">
          <AlertCircle className="w-6 h-6" />
        </div>
        <h3 className="text-base font-semibold text-forma-text mb-1">Failed to Render 3D Model</h3>
        <p className="text-xs text-forma-text-secondary text-center max-w-md mb-5">
          {loadError}
        </p>
        <div className="flex items-center gap-3">
          <button
            onClick={() => setLoadError(null)}
            className="px-4 py-2 text-xs font-medium text-forma-accent bg-forma-accent/10 hover:bg-forma-accent/20 rounded-lg transition-colors"
          >
            Try Again
          </button>
          {onDownload && (
            <button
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
      className={`relative w-full min-h-[350px] sm:min-h-[440px] rounded-2xl overflow-hidden bg-gradient-to-b from-[#F7F9FC] to-[#EEF2F7] border border-forma-border card-shadow select-none ${className}`}
    >
      {/* Release the studio WebGL context before opening the camera viewer. */}
      {!showBrowserAR && <ThreeErrorBoundary
        fallback={(err) => (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 bg-forma-muted text-center">
            <AlertCircle className="w-8 h-8 text-forma-error mb-2" />
            <p className="text-sm font-semibold text-forma-text">3D Rendering Error</p>
            <p className="text-xs text-forma-text-secondary max-w-sm mt-1">{err.message}</p>
            {onDownload && (
              <button
                onClick={onDownload}
                className="mt-4 px-3.5 py-1.5 text-xs font-medium bg-forma-accent text-white rounded-lg flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Download Raw GLB
              </button>
            )}
          </div>
        )}
      >
        <Canvas
          shadows
          camera={{ position: [0, 1.2, 2.8], fov: 45 }}
          className="w-full h-full cursor-grab active:cursor-grabbing"
          gl={{ antialias: true, alpha: true, toneMapping: THREE.ACESFilmicToneMapping }}
        >
          {/* Neutral studio lighting */}
          <ambientLight intensity={0.9} />
          <directionalLight
            position={[5, 8, 6]}
            intensity={1.2}
            castShadow
            shadow-mapSize-width={1024}
            shadow-mapSize-height={1024}
            shadow-bias={-0.0001}
          />
          <directionalLight position={[-6, 4, -4]} intensity={0.6} />
          <directionalLight position={[0, -4, 2]} intensity={0.25} />

          <Suspense fallback={<Loader />}>
            <ModelMesh url={modelUrl} wireframe={wireframe} />
            <ContactShadows
              position={[0, -0.5, 0]}
              opacity={0.35}
              scale={4.5}
              blur={2.4}
              far={2}
            />
          </Suspense>

          <OrbitControls
            ref={controlsRef}
            makeDefault
            autoRotate={autoRotate}
            autoRotateSpeed={1.8}
            enableDamping
            dampingFactor={0.05}
            minDistance={1.0}
            maxDistance={8.0}
            maxPolarAngle={Math.PI / 2 + 0.15}
          />
        </Canvas>
      </ThreeErrorBoundary>}

      {/* Unified Floating Toolbar Controls */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center pointer-events-none max-w-[calc(100%-1.5rem)]">
        <div className="flex items-center gap-1 sm:gap-1.5 p-1.5 bg-white/95 backdrop-blur-md rounded-2xl border border-forma-border shadow-forma-md pointer-events-auto">
          {enableAR && (
            <>
              <button
                onClick={handleViewInRoom}
                title="View in Your Room (AR Camera)"
                className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-blue-600 text-white hover:bg-blue-700 active:scale-95 transition-all flex items-center gap-1.5 shadow-md"
              >
                <Camera className="w-3.5 h-3.5 text-white" />
                <span>View in Room</span>
              </button>
              <div className="w-[1px] h-5 bg-forma-border mx-1" />
            </>
          )}

          <button
            onClick={resetCamera}
            title="Reset Camera Position"
            className="p-2 sm:p-1.5 text-forma-text hover:text-forma-accent hover:bg-forma-muted rounded-xl transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            onClick={() => setAutoRotate(!autoRotate)}
            title={autoRotate ? 'Pause Rotation' : 'Auto Rotate'}
            className={`p-2 sm:p-1.5 rounded-xl transition-colors ${
              autoRotate ? 'text-forma-accent bg-forma-accent/10' : 'text-forma-text hover:text-forma-accent hover:bg-forma-muted'
            }`}
          >
            {autoRotate ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          </button>
          <button
            onClick={() => setWireframe(!wireframe)}
            title="Toggle Wireframe Inspection"
            className={`p-2 sm:p-1.5 rounded-xl transition-colors ${
              wireframe ? 'text-forma-accent bg-forma-accent/10' : 'text-forma-text hover:text-forma-accent hover:bg-forma-muted'
            }`}
          >
            <Grid className="w-4 h-4" />
          </button>
          <button
            onClick={toggleFullscreen}
            title="Toggle Fullscreen"
            className="p-2 sm:p-1.5 text-forma-text hover:text-forma-accent hover:bg-forma-muted rounded-xl transition-colors"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          {onDownload && (
            <>
              <div className="w-[1px] h-5 bg-forma-border mx-1" />
              <button
                onClick={onDownload}
                title="Download 3D Model"
                className="px-3 py-1.5 text-xs font-semibold text-forma-text hover:text-forma-accent hover:bg-forma-muted rounded-xl transition-colors flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Download</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Subtle Interaction Hint */}
      <div className="absolute top-3 left-3 right-3 flex items-center justify-between pointer-events-none">
        <span className="text-[10px] sm:text-[11px] font-medium tracking-wide uppercase px-2.5 py-1 rounded-lg bg-white/85 backdrop-blur-sm border border-forma-border text-forma-text-secondary truncate max-w-[85%]">
          3D Studio &bull; Drag to rotate &bull; Scroll to zoom
        </span>
      </div>

      {/* AR Placement Handoff Modal (for Desktop or iOS guidance) */}
      {showARModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-forma-navy/50 backdrop-blur-sm select-auto">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-forma-lg border border-forma-border space-y-4 text-center">
            <div className="w-12 h-12 rounded-full bg-forma-accent/10 text-forma-accent mx-auto flex items-center justify-center">
              <Maximize2 className="w-6 h-6" />
            </div>

            <div className="space-y-1">
              <h3 className="text-base font-bold text-forma-text">
                View in Your Room (AR)
              </h3>
              <p className="text-xs text-forma-text-secondary leading-relaxed">
                Place <span className="font-semibold text-forma-text">{productName}</span> in your actual environment using your smartphone's camera and floor tracking.
              </p>
            </div>

            {/* QR Code Container (for Desktop users) */}
            <div className="p-3 bg-forma-muted rounded-xl border border-forma-border inline-block mx-auto">
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(
                  (() => {
                    const u = new URL(window.location.href);
                    u.searchParams.set('ar', 'true');
                    return u.href;
                  })()
                )}`}
                alt="Scan QR code for mobile AR"
                className="w-44 h-44 rounded-lg mx-auto"
                loading="lazy"
              />
            </div>

            <div className="text-[11px] text-forma-text-secondary bg-blue-50 border border-blue-100 p-3 rounded-lg text-left space-y-1.5">
              <p className="font-semibold text-forma-navy">Device &amp; AR Requirements:</p>
              <p>
                &bull; <strong>Android (Scene Viewer):</strong> Requires Chrome + Google Play Services for AR. Must be accessed over a <strong>public HTTPS URL</strong> (e.g. your deployed Render site) so Google's AR services can download the model.
              </p>
              <p>
                &bull; <strong>iOS (Apple Quick Look):</strong> Native iOS AR requires a USDZ model file. Full interactive 3D WebGL viewing works natively on iPhone in Safari.
              </p>
              <p>
                &bull; <strong>Desktop:</strong> Scan the QR code with your Android phone's camera to test room placement instantly.
              </p>
            </div>

            {/android/i.test(navigator.userAgent || '') && (
              <button
                onClick={() => { setShowARModal(false); setShowBrowserAR(true); }}
                className="block w-full py-2.5 px-3 rounded-xl text-xs font-semibold bg-forma-navy text-white hover:bg-forma-navy/90 transition-colors shadow-forma"
              >
                Try AR in Browser
              </button>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={copyPageLink}
                className="flex-1 py-2 px-3 rounded-xl text-xs font-semibold border border-forma-border hover:bg-forma-muted text-forma-text transition-colors"
              >
                {copiedLink ? 'Copied Link!' : 'Copy Mobile Link'}
              </button>
              <button
                onClick={() => setShowARModal(false)}
                className="py-2 px-4 rounded-xl text-xs font-semibold bg-forma-accent text-white hover:bg-forma-accent-hover transition-colors shadow-forma"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Browser based Android AR: deliberately WebXR only, so it never opens
          the external Google Scene Viewer app. */}
      {showBrowserAR && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-6 bg-forma-navy/70 backdrop-blur-sm">
          <div className="w-full max-w-2xl overflow-hidden rounded-2xl bg-white border border-forma-border shadow-forma-lg">
            <div className="flex items-center justify-between gap-3 p-4 border-b border-forma-border">
              <div>
                <h3 className="text-sm font-bold text-forma-text">Place in Your Room</h3>
                <p className="text-xs text-forma-text-secondary">Browser AR • camera stays in Chrome</p>
              </div>
              <button onClick={() => { setShowBrowserAR(false); setBrowserARStatus('idle'); }} className="px-3 py-1.5 rounded-lg border border-forma-border text-xs font-semibold text-forma-text">Close</button>
            </div>
            {browserARReady ? (
              <div className="relative">
                <model-viewer
                  ref={browserARViewerRef}
                  src={modelUrl.startsWith('http') ? modelUrl : new URL(modelUrl, window.location.origin).href}
                  alt={productName}
                  ar
                  ar-modes="webxr"
                  ar-scale="fixed"
                  camera-controls
                  touch-action="pan-y"
                  loading="eager"
                  style={{ width: '100%', height: 'min(68vh, 560px)', background: '#f1f4f8' }}
                >
                  <button slot="ar-button" onClick={() => setBrowserARStatus('starting')} className="absolute bottom-5 left-1/2 -translate-x-1/2 px-5 py-3 rounded-xl bg-blue-600 text-white text-sm font-bold shadow-lg">
                    Start Browser AR
                  </button>
                </model-viewer>
                {!browserARModelLoaded && (
                  <div className="absolute inset-x-5 bottom-20 rounded-xl bg-white/95 p-3 text-center shadow-lg pointer-events-none">
                    <p className="text-xs font-semibold text-forma-text">Preparing model for camera… {Math.round(browserARProgress * 100)}%</p>
                    <div className="mt-2 h-1.5 rounded-full bg-slate-200 overflow-hidden"><div className="h-full bg-blue-600 transition-all" style={{ width: `${Math.round(browserARProgress * 100)}%` }} /></div>
                  </div>
                )}
                {browserARStatus === 'starting' && <p className="absolute top-3 left-1/2 -translate-x-1/2 rounded-lg bg-white/95 px-3 py-2 text-xs font-semibold text-forma-text shadow">Starting camera…</p>}
                {browserARStatus === 'failed' && <p className="absolute inset-x-4 top-3 rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 shadow">AR did not start. Check camera permission and phone AR support.</p>}
              </div>
            ) : (
              <div className="h-[min(68vh,560px)] flex items-center justify-center p-6 text-center text-sm text-forma-text-secondary">
                {browserARError || 'Loading browser AR…'}
              </div>
            )}
            <p className="px-4 pb-4 text-center text-[11px] text-forma-text-secondary">Tap Start Browser AR and allow camera access. Requires Chrome and an ARCore compatible Android phone.</p>
          </div>
        </div>
      )}
    </div>
  );
}
