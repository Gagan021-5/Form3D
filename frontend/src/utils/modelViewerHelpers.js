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
        : 1;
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
      const sz = targetD && natural.z > 0 ? targetD / natural.z : 1;
      return `${sx.toFixed(4)} ${sy.toFixed(4)} ${sz.toFixed(4)}`;
    }
  } catch {
    return '1 1 1';
  }

  return '1 1 1';
}

function formatNum(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return Number.isInteger(num) ? String(num) : String(Number(num.toFixed(1)));
}

export function formatInchesAndCm(widthCm, heightCm, depthCm = null) {
  const wCm = Number(widthCm);
  const hCm = Number(heightCm);
  const wIn = wCm / 2.54;
  const hIn = hCm / 2.54;
  const inchesLabel = `${formatNum(wIn)} × ${formatNum(hIn)} in`;
  const cmLabel = `${formatNum(wCm)} × ${formatNum(hCm)} cm`;
  const depthLabel = depthCm ? ` (D: ${formatNum(depthCm)} cm)` : '';
  return {
    inchesLabel,
    cmLabel,
    fullLabel: `${inchesLabel} • ${cmLabel}${depthLabel}`,
  };
}

export function formatVariantPrice(price, currency = '') {
  if (price === null || price === undefined || price === '') return null;
  if (typeof price === 'string' && /[^\d.,\s]/.test(price)) return price;
  const symbol = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : currency === 'INR' ? '₹' : currency || '₹';
  const num = Number(price);
  if (!Number.isFinite(num)) return String(price);
  return `${symbol}${num.toLocaleString()}`;
}

export function parseShopifyVariantsParam(searchParams) {
  const raw = searchParams?.get?.('variants');
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const cleaned = parsed
      .filter((item) => item && Number(item.widthCm) > 0 && Number(item.heightCm) > 0)
      .slice(0, 12)
      .map((item, idx) => ({
        id: String(item.id || item.shopifyVariantId || `variant-${idx + 1}`),
        label: String(item.label || item.title || `${formatNum(Number(item.widthCm) / 2.54)}×${formatNum(Number(item.heightCm) / 2.54)}"`),
        widthCm: Number(item.widthCm),
        heightCm: Number(item.heightCm),
        depthCm: item.depthCm ? Number(item.depthCm) : null,
        shopifyVariantId: item.shopifyVariantId ? String(item.shopifyVariantId) : null,
        price: item.price ?? null,
        currency: item.currency ? String(item.currency) : null,
      }));
    return cleaned.length > 0 ? cleaned : null;
  } catch {
    return null;
  }
}

export function measureProjectedBoxPx(viewer) {
  if (!viewer || typeof viewer.queryHotspot !== 'function') return null;
  try {
    const names = ['hotspot-bbox-tl', 'hotspot-bbox-tr', 'hotspot-bbox-bl', 'hotspot-bbox-br'];
    const xs = [];
    const ys = [];
    for (const name of names) {
      const hs = viewer.queryHotspot(name);
      const pos = hs?.canvasPosition;
      if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
        xs.push(pos.x);
        ys.push(pos.y);
      }
    }
    if (xs.length < 2 || ys.length < 2) return null;
    const widthPx = Math.max(1, Math.round(Math.max(...xs) - Math.min(...xs)));
    const heightPx = Math.max(1, Math.round(Math.max(...ys) - Math.min(...ys)));
    return { widthPx, heightPx };
  } catch {
    return null;
  }
}

export function syncSelectedSizeToStorefront(size) {
  if (!size || typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    const variantKey = size.shopifyVariantId || size.id;
    if (variantKey) {
      url.searchParams.set('variantId', String(variantKey));
      window.history.replaceState({}, '', url.toString());
    }
  } catch {
    // Ignore history errors
  }

  try {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(
        {
          type: 'qibo3d:variant-change',
          shopifyVariantId: size.shopifyVariantId || null,
          sizeId: size.id,
          label: size.label,
          widthCm: size.widthCm,
          heightCm: size.heightCm,
          depthCm: size.depthCm ?? null,
          price: size.price ?? null,
          currency: size.currency ?? null,
        },
        '*'
      );
    }
  } catch {
    // Ignore postMessage errors
  }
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
