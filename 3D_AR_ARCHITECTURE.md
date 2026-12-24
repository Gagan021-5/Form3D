# Qibo3D — End-to-End 3D & Wall AR Technical Documentation

This document covers the current `.glb` assets, the 3D rendering component, Google `<model-viewer>` / WebXR initialization, camera and wall-placement logic, and observed console/mobile performance issues.

---

## 1. Current `.glb` Files and Sizes

### Deployed Render Database (`https://formback-69en.onrender.com/api/v1/products`)
| Product Name | Product ID | Asset ID | Format | Size (Bytes) | Size (MB) | Serve Endpoint |
| :--- | :--- | :--- | :--- | ---: | ---: | :--- |
| `Textured art 3d model (1)` | `e9f47754-7bee-42fc-a92e-ad55def88e6e` | `50b2699a-d25a-4817-8155-3cef00f18e8c` | `glb` | `58,603,024` | `55.89 MB` | `/api/v1/assets/50b2699a-d25a-4817-8155-3cef00f18e8c/serve` |

- **Storage mechanism:** Uploaded `.glb` files are validated for the binary glTF header (`validateGlbFile`) and stored in PostgreSQL (`model_asset_blobs` / `model_asset_blob_chunks`) inside an atomic Prisma transaction (`backend/src/routes/products.routes.ts`), then streamed by `backend/src/routes/assets.routes.ts` with `Content-Type: model/gltf-binary`, `Access-Control-Allow-Origin: *`, and `Cache-Control: public, max-age=3600`.

### Local Workspace `.glb` Files
| File Path | Size (Bytes) | Size (KB) | Purpose |
| :--- | ---: | ---: | :--- |
| `frontend/public/models/sample-product.glb` | `6,256` | `6.11 KB` | Demo showcase model (`/viewer/demo`, `/view/demo`, Landing Page) |
| `frontend/dist/models/sample-product.glb` | `6,256` | `6.11 KB` | Built copy of demo model |
| `backend/data/models/01481014-5287-4bef-83c4-1387804a4d87.glb` | `6,256` | `6.11 KB` | Local dev storage sample |
| `backend/data/models/8d5a0ecf-29ae-4cfb-94bd-ef0e679f97ba.glb` | `6,256` | `6.11 KB` | Local dev storage sample |
| `backend/data/models/b4f40d29-a46a-4b22-9b04-c6cc6aec5cb7.glb` | `6,256` | `6.11 KB` | Local dev storage sample |

---

## 2. Component Responsible for Rendering 3D Models

- **Primary Component:** `frontend/src/components/ModelViewer.jsx` (`export function ModelViewer`)
- **Props:**
  - `modelUrl` — Relative or absolute URL to the `.glb` asset (resolved against `window.location.origin` into `resolvedModelUrl`).
  - `productName` — Used for `alt`, `aria-label`, and modal copy.
  - `onDownload` — Optional callback to show the **Download** button in the floating toolbar.
  - `className` — Container sizing classes.
  - `enableAR` (default `true`) — Enables `<model-viewer>` AR attributes and the **View in Room** button.
- **Pages Using `ModelViewer`:**
  - `frontend/src/pages/LandingPage.jsx` — Interactive demo showcase (`/models/sample-product.glb`).
  - `frontend/src/pages/ViewerPage.jsx` — Full product details, re-upload `.glb` recovery, category selector, and `qibo.in` link/embed copy (`/viewer/:id`).
  - `frontend/src/pages/Product3DViewPage.jsx` — Standalone, clutter-free full-viewport 3D & AR view for `qibo.in` links and `<iframe>` embeds (`/view/:id`, `/embed/:id`).
  - `frontend/src/pages/ShopifyPreviewPage.jsx` — Shopify product integration (`/shopify/preview`).

---

## 3. How Google WebXR / `<model-viewer>` Is Initialized

1. **HTML Preload (`frontend/index.html`):**
   - `<link rel="preconnect" href="https://ajax.googleapis.com" crossorigin>`
   - `<script type="module" src="https://ajax.googleapis.com/ajax/libs/model-viewer/4.4.0/model-viewer.min.js"></script>`
2. **Custom Element Registration (`frontend/src/components/ModelViewer.jsx`):**
   - Initializes `viewerReady` synchronously if `customElements.get('model-viewer')` is already defined.
   - Otherwise, attaches a fallback `<script type="module">` pointing to `https://ajax.googleapis.com/ajax/libs/model-viewer/4.4.0/model-viewer.min.js` and awaits `customElements.whenDefined('model-viewer')`.
   - Sets `viewerScriptError` if the CDN script fails to load.
3. **Lifecycle Event Listeners (`ModelViewer.jsx`):**
   - `progress`: Updates `loadProgress` (`0..1`) for the loading progress bar.
   - `load`: Marks `modelLoaded = true`, reads physical bounding-box dimensions (`viewer.getDimensions()` in meters), and computes initial screen perspective metrics.
   - `camera-change`: Recalculates real-time customer screen coverage and viewing distance as the user orbits/zooms.
   - `error`: Displays a recoverable error card with retry and raw `.glb` download.
   - `ar-status`: Tracks `'session-started'`, `'failed'`, and `'not-presenting'`.
4. **React 19 Custom-Element Prop Handling:**
   - `<model-viewer>` receives boolean props (`ar={enableAR}`, `auto-rotate={autoRotate}`) rather than empty strings (`""`), because React 19 assigns matching DOM properties directly and an empty string evaluates as falsy (`false`).

---

## 4. Camera and Wall-Placement Logic

### 3D Studio Camera & Real-Time `Length × Breadth` Perspective
- **Initial Orbit & Controls:**
  - `camera-controls`, `enable-pan`, `interaction-prompt="none"`, `camera-orbit="12deg 84deg auto"` (front-facing 3/4 view for wall art), `min-field-of-view="8deg"`, `max-field-of-view="75deg"`, `interpolation-decay="60"`.
  - Lighting & tone mapping: `environment-image="neutral"`, `tone-mapping="commerce"`, `exposure="1.05"`, `shadow-intensity="0.7"`, `shadow-softness="0.9"`.
  - `resetView()` resets `cameraOrbit`, `cameraTarget = 'auto auto auto'`, and `fieldOfView = 'auto'`.
- **Real-Time Dimensions & Screen Perspective (`updatePerspectiveMetrics`):**
  - On `load`, `viewer.getDimensions()` provides `{ x, y, z }` in meters.
  - On every `camera-change`, the viewer reads `orbit = viewer.getCameraOrbit()` (`orbit.radius` in meters) and `fovDeg = viewer.getFieldOfView()`, then calculates:
    - `visibleHeightM = 2 * dist * Math.tan((fovDeg * Math.PI) / 360)`
    - `pxPerMeter = clientHeight / visibleHeightM`
    - `screenW = realW * pxPerMeter`, `screenH = realH * pxPerMeter`, and `coveragePct = (screenW / clientWidth) * 100`.
  - Users can toggle `cm` / `in` on the top-right badge and open the **Ruler** (`Frame Size & Perspective`) panel to view pixel coverage, viewing distance (`m`/`ft`), relief depth, or scale `viewer.scale` by entering custom Length / Breadth values.

### Wall AR Placement Logic (`handleViewInRoom`)
- **Attributes on `<model-viewer>`:**
  - `ar={enableAR}`
  - `ar-modes="webxr quick-look"` (uses Chrome WebXR in-browser on Android and Apple AR Quick Look with automatic USDZ conversion on iOS Safari; avoids external Google Scene Viewer intents).
  - `ar-placement="wall"` (targets vertical wall surfaces by default).
  - `ar-scale="auto"` (allows pinch-to-resize in AR).
- **Trigger Flow:**
  - **Mobile (`/android|iphone|ipad|ipod/i`):** Clicking **View in Room** synchronously calls `viewer.activateAR()` inside the click handler to preserve browser user-activation. If `activateAR()` rejects or `ar-status` emits `'failed'`, an in-page banner reports the AR failure.
  - **Desktop / `?ar=true`:** Opens the AR modal displaying a QR code encoding the current URL with `?ar=true` for mobile handoff, plus a **Copy Mobile Link** button.

---

## 5. Browser Console Errors & Mobile Performance Observations

### Observed Issues & Findings
1. **Large Uncompressed `.glb` Asset (`58,603,024` bytes / `55.89 MB`):**
   - The live uploaded model `Textured art 3d model (1)` is ~55.9 MB. Downloading 55.9 MB over mobile networks and allocating WebGL buffers/textures in mobile Chrome or ARCore causes long initial load times and high memory pressure, which can cause mobile WebXR / Scene Viewer sessions to fail or time out.
   - **Recommendation:** Compress `.glb` assets with Draco geometry compression and resize textures (e.g., 1024×1024 / KTX2) to target **under 5–10 MB** per model.
2. **Android WebXR / ARCore Requirement:**
   - With `ar-modes="webxr quick-look"`, Android requires **Google Chrome** over **HTTPS**, camera permission granted, and **Google Play Services for AR (ARCore)** installed and supported on the device (`navigator.xr.isSessionSupported('immersive-ar') === true`). Devices without ARCore cannot open a WebXR `immersive-ar` session.
3. **Browser Console Capture Status:**
   - Automated Chrome DevTools inspection (`chrome_devtools` MCP) could not attach during this session because Chrome remote debugging was not active (`ENOENT: C:\Users\Gagan\AppData\Local\Google\Chrome\User Data\DevToolsActivePort`). Live HTTP checks confirmed `200 OK` on `https://formfrontend-y2kp.onrender.com/`, `https://formback-69en.onrender.com/health`, `https://formback-69en.onrender.com/api/v1/products`, and `HEAD .../serve`.
4. **Lint Warnings (`oxlint`):**
   - `npm run lint` passes with **0 errors** and **21 warnings** (mostly `react(set-state-in-effect)` notices across `ModelViewer.jsx`, `Product3DViewPage.jsx`, `ViewerPage.jsx`, `ShopifyPreviewPage.jsx`, `Navbar.jsx`, and unused icon/catch bindings in `Footer.jsx`, `Navbar.jsx`, `ShopifyPreviewPage.jsx`, `api.js`).
5. **Backend Unit Tests (`npm test`):**
   - `50` passed, `1` skipped (`tripo.live.test.ts`), and `5` failed (`assets.test.ts` and `direct-upload.test.ts`) due to unmocked `prisma.modelAssetBlobChunk.count` and `prisma.$transaction` in `backend/src/__tests__/setup.ts`.
