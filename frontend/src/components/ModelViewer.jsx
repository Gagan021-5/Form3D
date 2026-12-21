import { Suspense, useRef, useState, useMemo, useEffect, useCallback, Component } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls, useGLTF, Html } from '@react-three/drei';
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
  Move,
  SlidersHorizontal,
  ZoomIn,
  ZoomOut,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  X,
} from 'lucide-react';

const MIN_SCALE = 0.25;
const MAX_SCALE = 3.5;
const POSITION_LIMIT = 3.5;
const DEFAULT_TRANSFORM = { x: 0, y: 0, z: 0, scale: 1 };

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

// ─── Lightweight Radial Shadow Texture (zero FBO/blur cost) ─────────
function useRadialShadowTexture() {
  return useMemo(() => {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const half = size / 2;
      const gradient = ctx.createRadialGradient(half, half, 0, half, half, half);
      gradient.addColorStop(0, 'rgba(23, 36, 58, 0.26)');
      gradient.addColorStop(0.5, 'rgba(23, 36, 58, 0.10)');
      gradient.addColorStop(1, 'rgba(23, 36, 58, 0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, size, size);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.needsUpdate = true;
    return texture;
  }, []);
}

// ─── Inner Model Component with Auto-centering and Normalization ──────
function ModelMesh({ url, wireframe, transform, groupRef, shadowRef }) {
  const gltf = useGLTF(url);
  const { invalidate } = useThree();
  const shadowTexture = useRadialShadowTexture();

  // Normalize once per loaded glTF so UI adjustments never re-clone geometry
  const sceneClone = useMemo(() => {
    const clone = gltf.scene.clone(true);

    const box = new THREE.Box3().setFromObject(clone);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());

    const maxDim = Math.max(size.x, size.y, size.z);
    const scale = maxDim > 0 ? 1.8 / maxDim : 1;

    clone.scale.setScalar(scale);
    clone.position.set(
      -center.x * scale,
      -center.y * scale + (size.y * scale) / 2 - 0.5,
      -center.z * scale
    );

    return clone;
  }, [gltf]);

  useEffect(() => {
    sceneClone.traverse((child) => {
      if (child.isMesh) {
        if (Array.isArray(child.material)) {
          child.material.forEach((mat) => {
            mat.wireframe = wireframe;
          });
        } else if (child.material) {
          child.material.wireframe = wireframe;
        }
      }
    });
    invalidate();
  }, [sceneClone, wireframe, invalidate]);

  useEffect(() => {
    return () => {
      shadowTexture.dispose();
    };
  }, [shadowTexture]);

  useEffect(() => {
    invalidate();
  }, [transform.x, transform.y, transform.z, transform.scale, invalidate]);

  const shadowScale = 2.4 * transform.scale;
  const shadowOpacity = clamp(1 - Math.abs(transform.y) * 0.25, 0.2, 1);

  return (
    <>
      <group
        ref={groupRef}
        position={[transform.x, transform.y, transform.z]}
        scale={transform.scale}
      >
        <primitive object={sceneClone} />
      </group>
      <mesh
        ref={shadowRef}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[transform.x, -0.505, transform.z]}
        scale={[shadowScale, shadowScale, 1]}
      >
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial
          map={shadowTexture}
          transparent
          opacity={shadowOpacity}
          depthWrite={false}
        />
      </mesh>
    </>
  );
}

// ─── Bridge Three.js camera/invalidate to DOM drag handlers ───────────
function SceneBridge({ sceneApiRef }) {
  const { camera, size, invalidate } = useThree();

  useEffect(() => {
    sceneApiRef.current = { camera, size, invalidate };
  }, [camera, size, invalidate, sceneApiRef]);

  return null;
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
  const [autoRotate, setAutoRotate] = useState(false);
  const [wireframe, setWireframe] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [interactionMode, setInteractionMode] = useState('camera'); // 'camera' | 'move'
  const [showAdjustPanel, setShowAdjustPanel] = useState(false);
  const [transform, setTransform] = useState(DEFAULT_TRANSFORM);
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
  const stageRef = useRef(null);
  const controlsRef = useRef(null);
  const browserARViewerRef = useRef(null);
  const modelGroupRef = useRef(null);
  const shadowRef = useRef(null);
  const sceneApiRef = useRef(null);
  const transformRef = useRef(DEFAULT_TRANSFORM);
  const dragStateRef = useRef({
    active: false,
    pointers: new Map(),
    lastX: 0,
    lastY: 0,
    pinchDist: null,
  });

  useEffect(() => {
    transformRef.current = transform;
  }, [transform]);

  // Apply direct 3D object updates at 60fps during drag without React re-renders
  const applyLiveTransform = useCallback((next) => {
    transformRef.current = next;
    if (modelGroupRef.current) {
      modelGroupRef.current.position.set(next.x, next.y, next.z);
      modelGroupRef.current.scale.setScalar(next.scale);
    }
    if (shadowRef.current) {
      const shadowScale = 2.4 * next.scale;
      shadowRef.current.position.set(next.x, -0.505, next.z);
      shadowRef.current.scale.set(shadowScale, shadowScale, 1);
      if (shadowRef.current.material) {
        shadowRef.current.material.opacity = clamp(1 - Math.abs(next.y) * 0.25, 0.2, 1);
      }
    }
    sceneApiRef.current?.invalidate?.();
  }, []);

  const updateTransform = useCallback((updater) => {
    setTransform((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      const clamped = {
        x: clamp(next.x, -POSITION_LIMIT, POSITION_LIMIT),
        y: clamp(next.y, -POSITION_LIMIT, POSITION_LIMIT),
        z: clamp(next.z, -POSITION_LIMIT, POSITION_LIMIT),
        scale: clamp(next.scale, MIN_SCALE, MAX_SCALE),
      };
      transformRef.current = clamped;
      sceneApiRef.current?.invalidate?.();
      return clamped;
    });
  }, []);

  const nudgeInCameraSpace = useCallback((rightSteps, upSteps) => {
    const api = sceneApiRef.current;
    const prev = transformRef.current;
    if (!api?.camera) {
      updateTransform({
        ...prev,
        x: prev.x + rightSteps * 0.2,
        y: prev.y + upSteps * 0.2,
      });
      return;
    }

    const camRight = new THREE.Vector3().setFromMatrixColumn(api.camera.matrixWorld, 0).normalize();
    const camUp = new THREE.Vector3().setFromMatrixColumn(api.camera.matrixWorld, 1).normalize();
    const stepSize = 0.2;

    updateTransform({
      ...prev,
      x: prev.x + camRight.x * rightSteps * stepSize + camUp.x * upSteps * stepSize,
      y: prev.y + camRight.y * rightSteps * stepSize + camUp.y * upSteps * stepSize,
      z: prev.z + camRight.z * rightSteps * stepSize + camUp.z * upSteps * stepSize,
    });
  }, [updateTransform]);

  const adjustScale = useCallback((delta) => {
    updateTransform((prev) => ({
      ...prev,
      scale: Math.round((prev.scale + delta) * 100) / 100,
    }));
  }, [updateTransform]);

  const resetCamera = useCallback(() => {
    if (controlsRef.current) {
      controlsRef.current.reset();
    }
    sceneApiRef.current?.invalidate?.();
  }, []);

  const resetModelTransform = useCallback(() => {
    applyLiveTransform(DEFAULT_TRANSFORM);
    setTransform(DEFAULT_TRANSFORM);
  }, [applyLiveTransform]);

  // Pointer drag + pinch handlers when in 'move' mode
  const handleStagePointerDown = (e) => {
    if (interactionMode !== 'move') return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const state = dragStateRef.current;
    state.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    state.active = true;
    state.lastX = e.clientX;
    state.lastY = e.clientY;
    if (state.pointers.size === 2) {
      const pts = Array.from(state.pointers.values());
      state.pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    }
  };

  const handleStagePointerMove = (e) => {
    if (interactionMode !== 'move') return;
    const state = dragStateRef.current;
    if (!state.active || !state.pointers.has(e.pointerId)) return;

    state.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Two-finger pinch expands/shrinks the 3D model
    if (state.pointers.size === 2) {
      const pts = Array.from(state.pointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (state.pinchDist && state.pinchDist > 0) {
        const ratio = dist / state.pinchDist;
        const curr = transformRef.current;
        applyLiveTransform({
          ...curr,
          scale: clamp(curr.scale * ratio, MIN_SCALE, MAX_SCALE),
        });
      }
      state.pinchDist = dist;
      return;
    }

    const dx = e.clientX - state.lastX;
    const dy = e.clientY - state.lastY;
    state.lastX = e.clientX;
    state.lastY = e.clientY;

    const api = sceneApiRef.current;
    const curr = transformRef.current;

    if (!api?.camera || !api?.size?.height) {
      applyLiveTransform({
        ...curr,
        x: clamp(curr.x + dx * 0.008, -POSITION_LIMIT, POSITION_LIMIT),
        y: clamp(curr.y - dy * 0.008, -POSITION_LIMIT, POSITION_LIMIT),
      });
      return;
    }

    const cam = api.camera;
    const modelPos = new THREE.Vector3(curr.x, curr.y, curr.z);
    const distToCamera = Math.max(0.5, cam.position.distanceTo(modelPos));
    const fovRad = THREE.MathUtils.degToRad(cam.fov || 45);
    const worldHeight = 2 * distToCamera * Math.tan(fovRad / 2);
    const unitsPerPx = worldHeight / api.size.height;

    const camRight = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0).normalize();
    const camUp = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1).normalize();

    const nextX = curr.x + (camRight.x * dx - camUp.x * dy) * unitsPerPx;
    const nextY = curr.y + (camRight.y * dx - camUp.y * dy) * unitsPerPx;
    const nextZ = curr.z + (camRight.z * dx - camUp.z * dy) * unitsPerPx;

    applyLiveTransform({
      ...curr,
      x: clamp(nextX, -POSITION_LIMIT, POSITION_LIMIT),
      y: clamp(nextY, -POSITION_LIMIT, POSITION_LIMIT),
      z: clamp(nextZ, -POSITION_LIMIT, POSITION_LIMIT),
    });
  };

  const handleStagePointerUp = (e) => {
    const state = dragStateRef.current;
    if (!state.pointers.has(e.pointerId)) return;
    state.pointers.delete(e.pointerId);
    if (state.pointers.size < 2) state.pinchDist = null;
    if (state.pointers.size === 1) {
      const remaining = Array.from(state.pointers.values())[0];
      state.lastX = remaining.x;
      state.lastY = remaining.y;
    }
    if (state.pointers.size === 0) {
      state.active = false;
      setTransform({ ...transformRef.current });
    }
  };

  useEffect(() => {
    const el = stageRef.current;
    if (!el || interactionMode !== 'move') return;

    const onWheel = (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.07 : 0.93;
      const curr = transformRef.current;
      const next = {
        ...curr,
        scale: clamp(Math.round(curr.scale * factor * 100) / 100, MIN_SCALE, MAX_SCALE),
      };
      applyLiveTransform(next);
      setTransform(next);
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [interactionMode, applyLiveTransform]);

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
      {!showBrowserAR && (
        <ThreeErrorBoundary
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
          <div
            ref={stageRef}
            className={`w-full h-full ${
              interactionMode === 'move'
                ? 'cursor-move touch-none'
                : 'cursor-grab active:cursor-grabbing'
            }`}
            onPointerDown={handleStagePointerDown}
            onPointerMove={handleStagePointerMove}
            onPointerUp={handleStagePointerUp}
            onPointerCancel={handleStagePointerUp}
          >
            <Canvas
              frameloop={autoRotate ? 'always' : 'demand'}
              dpr={[1, 1.5]}
              camera={{ position: [0, 1.2, 2.8], fov: 45 }}
              className="w-full h-full"
              gl={{
                antialias: true,
                alpha: true,
                powerPreference: 'high-performance',
                toneMapping: THREE.ACESFilmicToneMapping,
              }}
            >
              <SceneBridge sceneApiRef={sceneApiRef} />

              {/* Neutral studio lighting */}
              <ambientLight intensity={0.95} />
              <directionalLight position={[5, 8, 6]} intensity={1.15} />
              <directionalLight position={[-6, 4, -4]} intensity={0.6} />
              <directionalLight position={[0, -4, 2]} intensity={0.25} />

              <Suspense fallback={<Loader />}>
                <ModelMesh
                  url={modelUrl}
                  wireframe={wireframe}
                  transform={transform}
                  groupRef={modelGroupRef}
                  shadowRef={shadowRef}
                />
              </Suspense>

              <OrbitControls
                ref={controlsRef}
                makeDefault
                enabled={interactionMode === 'camera'}
                autoRotate={autoRotate}
                autoRotateSpeed={1.2}
                enableDamping
                dampingFactor={0.08}
                enablePan
                screenSpacePanning
                rotateSpeed={0.75}
                panSpeed={0.85}
                zoomSpeed={0.9}
                minDistance={0.35}
                maxDistance={14}
                maxPolarAngle={Math.PI}
              />
            </Canvas>
          </div>
        </ThreeErrorBoundary>
      )}

      {/* Subtle Interaction Hint */}
      <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none z-10">
        <span className="text-[10px] sm:text-[11px] font-medium tracking-wide uppercase px-2.5 py-1 rounded-lg bg-white/85 backdrop-blur-sm border border-forma-border text-forma-text-secondary truncate max-w-[85%]">
          {interactionMode === 'move'
            ? 'Move Mode • Drag to move left/right/up/down • Scroll or pinch to resize'
            : 'Camera Mode • Drag to rotate • Right-drag/2-finger to pan • Scroll to zoom'}
        </span>
      </div>

      {/* Collapsible Size & Position Adjustment Panel */}
      {showAdjustPanel && (
        <div className="absolute top-12 right-3 z-20 w-64 max-w-[calc(100%-1.5rem)] rounded-2xl bg-white/95 backdrop-blur-md border border-forma-border shadow-forma-lg p-3.5 space-y-3 text-xs select-auto">
          <div className="flex items-center justify-between border-b border-forma-border pb-2">
            <span className="font-bold text-forma-text flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-forma-accent" />
              <span>Adjust 3D Model</span>
            </span>
            <button
              type="button"
              onClick={() => setShowAdjustPanel(false)}
              className="p-1 rounded-lg text-forma-text-secondary hover:text-forma-text hover:bg-forma-muted"
              title="Close adjustment panel"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Expand / Shrink */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-forma-text">Size</span>
              <span className="font-mono text-[11px] text-forma-text-secondary">
                {transform.scale.toFixed(2)}x
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => adjustScale(-0.15)}
                title="Shrink model"
                className="p-1.5 rounded-lg border border-forma-border hover:bg-forma-muted text-forma-text"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <input
                type="range"
                min={MIN_SCALE}
                max={MAX_SCALE}
                step={0.05}
                value={transform.scale}
                onChange={(e) =>
                  updateTransform((prev) => ({ ...prev, scale: parseFloat(e.target.value) }))
                }
                aria-label="Model scale"
                className="flex-1 accent-forma-accent cursor-pointer"
              />
              <button
                type="button"
                onClick={() => adjustScale(0.15)}
                title="Expand model"
                className="p-1.5 rounded-lg border border-forma-border hover:bg-forma-muted text-forma-text"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Quick Directional Move (Left / Right / Up / Down) */}
          <div className="space-y-1.5">
            <span className="font-semibold text-forma-text block">Move Position</span>
            <div className="grid grid-cols-3 gap-1 w-28 mx-auto">
              <div />
              <button
                type="button"
                onClick={() => nudgeInCameraSpace(0, 1)}
                title="Move Up"
                className="p-1.5 rounded-lg border border-forma-border hover:bg-forma-muted flex items-center justify-center text-forma-text"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <div />
              <button
                type="button"
                onClick={() => nudgeInCameraSpace(-1, 0)}
                title="Move Left"
                className="p-1.5 rounded-lg border border-forma-border hover:bg-forma-muted flex items-center justify-center text-forma-text"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={resetModelTransform}
                title="Center Model"
                className="p-1.5 rounded-lg border border-forma-border hover:bg-forma-muted text-[10px] font-bold text-forma-accent"
              >
                0
              </button>
              <button
                type="button"
                onClick={() => nudgeInCameraSpace(1, 0)}
                title="Move Right"
                className="p-1.5 rounded-lg border border-forma-border hover:bg-forma-muted flex items-center justify-center text-forma-text"
              >
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <div />
              <button
                type="button"
                onClick={() => nudgeInCameraSpace(0, -1)}
                title="Move Down"
                className="p-1.5 rounded-lg border border-forma-border hover:bg-forma-muted flex items-center justify-center text-forma-text"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
              <div />
            </div>
          </div>

          {/* Fine Sliders */}
          <div className="space-y-2 pt-1 border-t border-forma-border">
            <label className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-forma-text-secondary w-14">Left / Right</span>
              <input
                type="range"
                min={-POSITION_LIMIT}
                max={POSITION_LIMIT}
                step={0.05}
                value={transform.x}
                onChange={(e) =>
                  updateTransform((prev) => ({ ...prev, x: parseFloat(e.target.value) }))
                }
                className="flex-1 accent-forma-accent cursor-pointer"
              />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-forma-text-secondary w-14">Up / Down</span>
              <input
                type="range"
                min={-POSITION_LIMIT}
                max={POSITION_LIMIT}
                step={0.05}
                value={transform.y}
                onChange={(e) =>
                  updateTransform((prev) => ({ ...prev, y: parseFloat(e.target.value) }))
                }
                className="flex-1 accent-forma-accent cursor-pointer"
              />
            </label>
          </div>

          <div className="flex items-center gap-1.5 pt-1">
            <button
              type="button"
              onClick={resetModelTransform}
              className="flex-1 py-1.5 px-2 rounded-lg border border-forma-border hover:bg-forma-muted text-[11px] font-semibold text-forma-text"
            >
              Reset Model
            </button>
            <button
              type="button"
              onClick={resetCamera}
              className="flex-1 py-1.5 px-2 rounded-lg border border-forma-border hover:bg-forma-muted text-[11px] font-semibold text-forma-text"
            >
              Reset Camera
            </button>
          </div>
        </div>
      )}

      {/* Unified Floating Toolbar Controls */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center pointer-events-none max-w-[calc(100%-1.5rem)]">
        <div className="flex items-center gap-1 sm:gap-1.5 p-1.5 bg-white/95 backdrop-blur-md rounded-2xl border border-forma-border shadow-forma-md pointer-events-auto overflow-x-auto max-w-full">
          {enableAR && (
            <>
              <button
                onClick={handleViewInRoom}
                title="View in Your Room (AR Camera)"
                className="px-3 py-1.5 rounded-xl text-xs font-bold bg-blue-600 text-white hover:bg-blue-700 active:scale-95 transition-all flex items-center gap-1.5 shadow-md shrink-0"
              >
                <Camera className="w-3.5 h-3.5 text-white" />
                <span>View in Room</span>
              </button>
              <div className="w-[1px] h-5 bg-forma-border mx-0.5 shrink-0" />
            </>
          )}

          {/* Move Model vs Camera Orbit toggle */}
          <button
            type="button"
            onClick={() => setInteractionMode((m) => (m === 'camera' ? 'move' : 'camera'))}
            title={
              interactionMode === 'move'
                ? 'Switch to Camera Orbit Mode'
                : 'Move 3D Model (Drag Left/Right/Up/Down)'
            }
            className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold transition-colors flex items-center gap-1 shrink-0 ${
              interactionMode === 'move'
                ? 'text-white bg-forma-accent shadow-sm'
                : 'text-forma-text hover:text-forma-accent hover:bg-forma-muted'
            }`}
          >
            <Move className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{interactionMode === 'move' ? 'Moving Logo' : 'Move Logo'}</span>
          </button>

          {/* Quick Shrink / Expand */}
          <button
            type="button"
            onClick={() => adjustScale(-0.15)}
            title="Shrink 3D Model"
            className="p-2 sm:p-1.5 text-forma-text hover:text-forma-accent hover:bg-forma-muted rounded-xl transition-colors shrink-0"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => adjustScale(0.15)}
            title="Expand 3D Model"
            className="p-2 sm:p-1.5 text-forma-text hover:text-forma-accent hover:bg-forma-muted rounded-xl transition-colors shrink-0"
          >
            <ZoomIn className="w-4 h-4" />
          </button>

          {/* Adjust Panel Toggle */}
          <button
            type="button"
            onClick={() => setShowAdjustPanel((v) => !v)}
            title="Fine-tune Position & Size"
            className={`p-2 sm:p-1.5 rounded-xl transition-colors shrink-0 ${
              showAdjustPanel
                ? 'text-forma-accent bg-forma-accent/10'
                : 'text-forma-text hover:text-forma-accent hover:bg-forma-muted'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>

          <div className="w-[1px] h-5 bg-forma-border mx-0.5 shrink-0" />

          <button
            onClick={() => {
              resetCamera();
              resetModelTransform();
            }}
            title="Reset Camera & Model Position"
            className="p-2 sm:p-1.5 text-forma-text hover:text-forma-accent hover:bg-forma-muted rounded-xl transition-colors shrink-0"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            onClick={() => setAutoRotate(!autoRotate)}
            title={autoRotate ? 'Pause Rotation' : 'Auto Rotate'}
            className={`p-2 sm:p-1.5 rounded-xl transition-colors shrink-0 ${
              autoRotate ? 'text-forma-accent bg-forma-accent/10' : 'text-forma-text hover:text-forma-accent hover:bg-forma-muted'
            }`}
          >
            {autoRotate ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          </button>
          <button
            onClick={() => setWireframe(!wireframe)}
            title="Toggle Wireframe Inspection"
            className={`p-2 sm:p-1.5 rounded-xl transition-colors shrink-0 ${
              wireframe ? 'text-forma-accent bg-forma-accent/10' : 'text-forma-text hover:text-forma-accent hover:bg-forma-muted'
            }`}
          >
            <Grid className="w-4 h-4" />
          </button>
          <button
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
                <p className="text-xs text-forma-text-secondary">Browser AR • camera stays in Chrome • drag to move, pinch to resize</p>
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
                  ar-scale="auto"
                  camera-controls
                  interaction-prompt="none"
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
