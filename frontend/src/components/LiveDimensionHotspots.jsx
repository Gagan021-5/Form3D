/**
 * Renders object-detection-style 3D bounding corner brackets and live
 * Length (Width) x Breadth (Height) dimension tags inside <model-viewer>.
 * Automatically tracks 3D orbit, zoom, and WebXR AR placement at 60fps.
 */
export function LiveDimensionHotspots({ bounds, visible = true }) {
  if (!visible || !bounds?.hotspots) return null;

  const { hotspots, widthCm, heightCm, widthIn, heightIn } = bounds;

  return (
    <>
      <div
        slot="hotspot-bbox-tl"
        data-position={hotspots.tl}
        data-normal="0m 0m 1m"
        className="pointer-events-none w-3.5 h-3.5 border-t-2 border-l-2 border-emerald-400 shadow-[0_0_6px_rgba(16,185,129,0.75)]"
      />
      <div
        slot="hotspot-bbox-tr"
        data-position={hotspots.tr}
        data-normal="0m 0m 1m"
        className="pointer-events-none w-3.5 h-3.5 border-t-2 border-r-2 border-emerald-400 shadow-[0_0_6px_rgba(16,185,129,0.75)]"
      />
      <div
        slot="hotspot-bbox-bl"
        data-position={hotspots.bl}
        data-normal="0m 0m 1m"
        className="pointer-events-none w-3.5 h-3.5 border-b-2 border-l-2 border-emerald-400 shadow-[0_0_6px_rgba(16,185,129,0.75)]"
      />
      <div
        slot="hotspot-bbox-br"
        data-position={hotspots.br}
        data-normal="0m 0m 1m"
        className="pointer-events-none w-3.5 h-3.5 border-b-2 border-r-2 border-emerald-400 shadow-[0_0_6px_rgba(16,185,129,0.75)]"
      />

      <div
        slot="hotspot-dim-w"
        data-position={hotspots.widthMid}
        data-normal="0m 0m 1m"
        className="pointer-events-none px-2 py-0.5 rounded-md bg-slate-900/85 border border-emerald-400/80 text-emerald-300 font-mono text-[10px] font-bold tracking-tight whitespace-nowrap shadow-md"
      >
        L {widthCm} cm ({widthIn}&quot;)
      </div>

      <div
        slot="hotspot-dim-h"
        data-position={hotspots.heightMid}
        data-normal="0m 0m 1m"
        className="pointer-events-none px-2 py-0.5 rounded-md bg-slate-900/85 border border-emerald-400/80 text-emerald-300 font-mono text-[10px] font-bold tracking-tight whitespace-nowrap shadow-md"
      >
        B {heightCm} cm ({heightIn}&quot;)
      </div>
    </>
  );
}
