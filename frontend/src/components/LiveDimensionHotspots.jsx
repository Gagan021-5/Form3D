import { formatVariantPrice } from '../utils/modelViewerHelpers.js';

function formatDim(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return '0';
  return Number.isInteger(num) ? String(num) : String(Number(num.toFixed(1)));
}

/**
 * Renders white object-detection-style 3D bounding corner brackets,
 * compact (L × B) dimensions, and live screen-space zoom digits.
 */
export function LiveDimensionHotspots({
  bounds,
  projectedPx = null,
  visible = true,
  sizeVariants = null,
  activeSizeId = null,
  onSelectSize = null,
}) {
  if (!visible || !bounds?.hotspots) return null;

  const { hotspots, widthCm, heightCm } = bounds;
  const lbText = `${formatDim(widthCm)} × ${formatDim(heightCm)}`;
  const pxText =
    projectedPx?.widthPx && projectedPx?.heightPx
      ? ` • ${projectedPx.widthPx} × ${projectedPx.heightPx} px`
      : '';

  return (
    <>
      <div
        slot="hotspot-bbox-tl"
        data-position={hotspots.tl}
        className="pointer-events-none w-4 h-4 border-t-2 border-l-2 border-white shadow-[0_0_6px_rgba(0,0,0,0.75)]"
      />
      <div
        slot="hotspot-bbox-tr"
        data-position={hotspots.tr}
        className="pointer-events-none w-4 h-4 border-t-2 border-r-2 border-white shadow-[0_0_6px_rgba(0,0,0,0.75)]"
      />
      <div
        slot="hotspot-bbox-bl"
        data-position={hotspots.bl}
        className="pointer-events-none w-4 h-4 border-b-2 border-l-2 border-white shadow-[0_0_6px_rgba(0,0,0,0.75)]"
      />
      <div
        slot="hotspot-bbox-br"
        data-position={hotspots.br}
        className="pointer-events-none w-4 h-4 border-b-2 border-r-2 border-white shadow-[0_0_6px_rgba(0,0,0,0.75)]"
      />

      <div
        slot="hotspot-dim-w"
        data-position={hotspots.widthMid}
        className="pointer-events-none flex flex-col items-center gap-1"
      >
        <div className="px-2.5 py-1 rounded-md bg-slate-900/85 border border-white/85 text-white font-mono text-[11px] font-bold tracking-tight whitespace-nowrap shadow-lg">
          {lbText}
          {pxText}
        </div>
        {sizeVariants?.length > 1 && onSelectSize && (
          <div className="pointer-events-auto flex items-center gap-1 bg-slate-900/90 border border-white/40 rounded-lg p-1 shadow-lg">
            {sizeVariants.map((variant) => {
              const selected = activeSizeId === variant.id;
              const priceText = formatVariantPrice(variant.price, variant.currency);
              return (
                <button
                  key={variant.id}
                  type="button"
                  onClick={() => onSelectSize(variant)}
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold whitespace-nowrap transition-colors ${
                    selected
                      ? 'bg-white text-slate-900'
                      : 'text-white/90 hover:bg-white/15'
                  }`}
                >
                  {variant.label}
                  {priceText ? ` (${priceText})` : ''}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
