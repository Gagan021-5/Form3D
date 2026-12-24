import { formatInchesAndCm, formatVariantPrice } from '../utils/modelViewerHelpers.js';

/**
 * Renders object-detection-style 3D bounding corner brackets, live
 * inches + cm measurement tag, and optional in-AR size selector pills
 * inside <model-viewer> (works in both 3D view and WebXR AR dom-overlay).
 */
export function LiveDimensionHotspots({
  bounds,
  visible = true,
  sizeVariants = null,
  activeSizeId = null,
  onSelectSize = null,
}) {
  if (!visible || !bounds?.hotspots) return null;

  const { hotspots, widthCm, heightCm, depthCm } = bounds;
  const { inchesLabel, cmLabel } = formatInchesAndCm(widthCm, heightCm, depthCm);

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
        className="pointer-events-none flex flex-col items-center gap-1"
      >
        <div className="px-2.5 py-1 rounded-md bg-slate-950/90 border border-emerald-400 text-emerald-300 font-mono text-[11px] font-bold tracking-tight whitespace-nowrap shadow-lg">
          {inchesLabel} &bull; {cmLabel}
        </div>
        {sizeVariants?.length > 1 && onSelectSize && (
          <div className="pointer-events-auto flex items-center gap-1 bg-slate-950/90 border border-slate-700 rounded-lg p-1 shadow-lg">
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
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-200 hover:bg-slate-800'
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
