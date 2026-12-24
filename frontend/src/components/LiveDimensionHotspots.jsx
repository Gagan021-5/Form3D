/**
 * Renders object-detection-style 3D bounding corner brackets and live
 * Length (Width) x Breadth (Height) dimension tags inside <model-viewer>.
 * Omits data-normal so hotspots stay 100% visible from every angle in 3D and WebXR AR.
 */
export function LiveDimensionHotspots({ bounds, visible = true }) {
  if (!visible || !bounds?.hotspots) return null;

  const { hotspots, widthCm, heightCm, widthIn, heightIn } = bounds;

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
        className="pointer-events-none px-2.5 py-1 rounded-md bg-slate-950/90 border border-emerald-400 text-emerald-300 font-mono text-[11px] font-bold tracking-tight whitespace-nowrap shadow-lg"
      >
        L: {widthCm} cm ({widthIn}&quot;)
      </div>

      <div
        slot="hotspot-dim-h"
        data-position={hotspots.heightMid}
        className="pointer-events-none px-2.5 py-1 rounded-md bg-slate-950/90 border border-emerald-400 text-emerald-300 font-mono text-[11px] font-bold tracking-tight whitespace-nowrap shadow-lg"
      >
        B: {heightCm} cm ({heightIn}&quot;)
      </div>
    </>
  );
}
