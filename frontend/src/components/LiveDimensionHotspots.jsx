function formatDim(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return '0';
  return Number.isInteger(num) ? String(num) : String(Number(num.toFixed(1)));
}

/**
 * Renders object-detection-style 3D bounding corner brackets and a compact
 * W x H dimension tag (e.g. "28 × 28 cm") inside <model-viewer>.
 */
export function LiveDimensionHotspots({ bounds, visible = true }) {
  if (!visible || !bounds?.hotspots) return null;

  const { hotspots, widthCm, heightCm } = bounds;
  const label = `${formatDim(widthCm)} × ${formatDim(heightCm)} cm`;

  return (
    <>
      <div
        slot="hotspot-bbox-tl"
        data-position={hotspots.tl}
        className="pointer-events-none w-4 h-4 border-t-2 border-l-2 border-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.9)]"
      />
      <div
        slot="hotspot-bbox-tr"
        data-position={hotspots.tr}
        className="pointer-events-none w-4 h-4 border-t-2 border-r-2 border-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.9)]"
      />
      <div
        slot="hotspot-bbox-bl"
        data-position={hotspots.bl}
        className="pointer-events-none w-4 h-4 border-b-2 border-l-2 border-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.9)]"
      />
      <div
        slot="hotspot-bbox-br"
        data-position={hotspots.br}
        className="pointer-events-none w-4 h-4 border-b-2 border-r-2 border-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.9)]"
      />

      <div
        slot="hotspot-dim-w"
        data-position={hotspots.widthMid}
        className="pointer-events-none px-2.5 py-1 rounded-md bg-slate-950/90 border border-emerald-400 text-emerald-300 font-mono text-xs font-bold tracking-tight whitespace-nowrap shadow-lg"
      >
        {label}
      </div>
    </>
  );
}
