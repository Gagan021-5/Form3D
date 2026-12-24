export const MODEL_VIEWER_CDN =
  'https://ajax.googleapis.com/ajax/libs/model-viewer/4.4.0/model-viewer.min.js';

export const DEFAULT_ORBIT = '18deg 82deg auto';

export const VIEW_PRESETS = [
  { id: 'relief', label: '3/4 View', orbit: '18deg 82deg auto' },
  { id: 'front', label: 'Front', orbit: '0deg 90deg auto' },
  { id: 'side', label: 'Side Depth', orbit: '82deg 88deg auto' },
  { id: 'rear', label: 'Back', orbit: '180deg 88deg auto' },
];

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function resolveAbsoluteUrl(rawUrl) {
  if (!rawUrl) return '';
  if (
    rawUrl.startsWith('http://') ||
    rawUrl.startsWith('https://') ||
    rawUrl.startsWith('blob:')
  ) {
    return rawUrl;
  }
  if (typeof window !== 'undefined') {
    return new URL(rawUrl, window.location.origin).href;
  }
  return rawUrl;
}

export function hexToRgbaFactor(hex) {
  const clean = (hex || '').replace('#', '');
  if (clean.length !== 6) return null;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  if ([r, g, b].some((v) => Number.isNaN(v))) return null;
  return [r, g, b, 1];
}

export function ensureModelViewerScript(onReady, onError) {
  if (typeof customElements === 'undefined') return () => {};
  if (customElements.get('model-viewer')) {
    Promise.resolve().then(onReady);
    return () => {};
  }

  let active = true;
  let script = document.querySelector('script[src*="model-viewer"]');
  if (!script) {
    script = document.createElement('script');
    script.type = 'module';
    script.src = MODEL_VIEWER_CDN;
    document.head.appendChild(script);
  }

  const handleErr = () => {
    if (active) onError?.();
  };
  script.addEventListener('error', handleErr, { once: true });

  customElements
    .whenDefined('model-viewer')
    .then(() => {
      if (active) onReady?.();
    })
    .catch(() => {});

  return () => {
    active = false;
    script?.removeEventListener('error', handleErr);
  };
}

export function applyFrameFinishToModelViewer(viewer, finish) {
  if (!viewer || !finish) return;

  if (finish.variantName && Array.isArray(viewer.availableVariants)) {
    if (viewer.availableVariants.includes(finish.variantName)) {
      viewer.variantName = finish.variantName;
      return;
    }
  }

  const model = viewer.model;
  if (!model || !Array.isArray(model.materials)) return;

  const rgba = hexToRgbaFactor(finish.hex);
  if (!rgba) return;

  const frameMatches = model.materials.filter((mat) =>
    /frame|border|trim|bezel|moulding|molding|edge/i.test(mat.name || '')
  );

  // Only update frame/border materials so the artwork surface colors remain intact
  const targets = frameMatches;
  targets.forEach((mat) => {
    const pbr = mat.pbrMetallicRoughness;
    if (!pbr) return;
    pbr.setBaseColorFactor?.(rgba);
    if (typeof finish.roughness === 'number') {
      pbr.setRoughnessFactor?.(finish.roughness);
    }
    if (typeof finish.metalness === 'number') {
      pbr.setMetallicFactor?.(finish.metalness);
    }
  });
}

export function computePhysicalScaleVector(viewer, activeDimensions, baseDimensions) {
  if (!viewer || !activeDimensions?.widthCm || !activeDimensions?.heightCm) {
    return '1 1 1';
  }

  // If the product also defines a base size, scale proportionally relative to it
  if (baseDimensions?.widthCm && baseDimensions?.heightCm) {
    const sx = activeDimensions.widthCm / baseDimensions.widthCm;
    const sy = activeDimensions.heightCm / baseDimensions.heightCm;
    const sz =
      activeDimensions.depthCm && baseDimensions.depthCm
        ? activeDimensions.depthCm / baseDimensions.depthCm
        : (sx + sy) / 2;
    return `${sx.toFixed(4)} ${sy.toFixed(4)} ${sz.toFixed(4)}`;
  }

  // Otherwise map against the GLB natural bounding box in meters
  try {
    const natural = viewer.getDimensions();
    if (natural && natural.x > 0 && natural.y > 0) {
      const targetW = activeDimensions.widthCm / 100;
      const targetH = activeDimensions.heightCm / 100;
      const targetD = activeDimensions.depthCm ? activeDimensions.depthCm / 100 : null;
      const sx = targetW / natural.x;
      const sy = targetH / natural.y;
      const sz = targetD && natural.z > 0 ? targetD / natural.z : (sx + sy) / 2;
      return `${sx.toFixed(4)} ${sy.toFixed(4)} ${sz.toFixed(4)}`;
    }
  } catch {
    return '1 1 1';
  }

  return '1 1 1';
}

export function measureModelBounds(viewer, activeDimensions = null) {
  if (!viewer || typeof viewer.getDimensions !== 'function') return null;

  try {
    const dims = viewer.getDimensions();
    if (!dims || !(dims.x > 0) || !(dims.y > 0)) return null;

    const center =
      typeof viewer.getBoundingBoxCenter === 'function'
        ? viewer.getBoundingBoxCenter()
        : { x: 0, y: 0, z: 0 };

    const scaleParts = String(viewer.scale || '1 1 1')
      .trim()
      .split(/\s+/)
      .map(Number);
    const sx = Number.isFinite(scaleParts[0]) && scaleParts[0] > 0 ? scaleParts[0] : 1;
    const sy = Number.isFinite(scaleParts[1]) && scaleParts[1] > 0 ? scaleParts[1] : 1;
    const sz = Number.isFinite(scaleParts[2]) && scaleParts[2] > 0 ? scaleParts[2] : 1;

    const cx = (center?.x || 0) / sx;
    const cy = (center?.y || 0) / sy;
    const cz = (center?.z || 0) / sz;
    const hx = dims.x / 2 / sx;
    const hy = dims.y / 2 / sy;
    const hz = dims.z / 2 / sz;

    const widthCm = Number((activeDimensions?.widthCm ?? dims.x * 100).toFixed(1));
    const heightCm = Number((activeDimensions?.heightCm ?? dims.y * 100).toFixed(1));
    const depthCm = Number((activeDimensions?.depthCm ?? dims.z * 100).toFixed(1));

    return {
      widthCm,
      heightCm,
      depthCm,
      widthIn: Number((widthCm / 2.54).toFixed(1)),
      heightIn: Number((heightCm / 2.54).toFixed(1)),
      hotspots: {
        tl: `${(cx - hx).toFixed(4)}m ${(cy + hy).toFixed(4)}m ${(cz + hz).toFixed(4)}m`,
        tr: `${(cx + hx).toFixed(4)}m ${(cy + hy).toFixed(4)}m ${(cz + hz).toFixed(4)}m`,
        bl: `${(cx - hx).toFixed(4)}m ${(cy - hy).toFixed(4)}m ${(cz + hz).toFixed(4)}m`,
        br: `${(cx + hx).toFixed(4)}m ${(cy - hy).toFixed(4)}m ${(cz + hz).toFixed(4)}m`,
        widthMid: `${cx.toFixed(4)}m ${(cy - hy).toFixed(4)}m ${(cz + hz).toFixed(4)}m`,
        heightMid: `${(cx + hx).toFixed(4)}m ${cy.toFixed(4)}m ${(cz + hz).toFixed(4)}m`,
      },
    };
  } catch {
    return null;
  }
}
