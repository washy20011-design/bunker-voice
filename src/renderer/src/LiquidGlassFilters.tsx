import { useMemo } from 'react';

/**
 * Generates a smooth rounded-rect optical lens normal map as a PNG data URI.
 * R channel encodes horizontal refraction vector, G encodes vertical refraction vector.
 * Center stays neutral (128,128) so text behind glass remains crisp while edges bend light.
 */
function createLensNormalMap(width: number, height: number, radius: number, edgeWidth: number): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const img = ctx.createImageData(width, height);
  const d = img.data;
  const hw = width / 2;
  const hh = height / 2;
  const r = Math.min(radius, hw - 1, hh - 1);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      // Signed distance from rounded rectangle interior
      const px = Math.abs(x - hw + 0.5) - (hw - r);
      const py = Math.abs(y - hh + 0.5) - (hh - r);
      const ox = Math.max(px, 0);
      const oy = Math.max(py, 0);
      const outside = Math.hypot(ox, oy);
      const inside = Math.min(Math.max(px, py), 0);
      const dist = -(outside + inside - r); // positive inside, 0 at border

      let nx = 0;
      let ny = 0;
      if (dist > 0 && dist < edgeWidth) {
        const t = 1 - dist / edgeWidth; // 1 right at edge, 0 at inner bevel end
        // Convex liquid-glass meniscus profile
        const mag = Math.pow(t, 1.8) * Math.sin(t * Math.PI * 0.5);
        const gx = ox > 0 ? ox : px >= py ? 1 : 0;
        const gy = oy > 0 ? oy : py > px ? 1 : 0;
        const len = Math.hypot(gx, gy) || 1;
        nx = (gx / len) * Math.sign(x - hw + 0.5) * mag;
        ny = (gy / len) * Math.sign(y - hh + 0.5) * mag;
      }

      const idx = (y * width + x) * 4;
      d[idx] = Math.max(0, Math.min(255, Math.round(128 + nx * 127)));
      d[idx + 1] = Math.max(0, Math.min(255, Math.round(128 + ny * 127)));
      d[idx + 2] = 128;
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

function GlassRefractionFilter({
  id,
  mapUrl,
  scaleR,
  scaleG,
  scaleB,
}: {
  id: string;
  mapUrl: string;
  scaleR: number;
  scaleG: number;
  scaleB: number;
}) {
  if (!mapUrl) return null;
  return (
    <filter
      id={id}
      x="-12%"
      y="-12%"
      width="124%"
      height="124%"
      colorInterpolationFilters="sRGB"
    >
      <feImage href={mapUrl} result="lensMap" preserveAspectRatio="none" />
      <feDisplacementMap
        in="SourceGraphic"
        in2="lensMap"
        scale={scaleR}
        xChannelSelector="R"
        yChannelSelector="G"
        result="dispR"
      />
      <feColorMatrix
        in="dispR"
        type="matrix"
        values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"
        result="chR"
      />

      <feDisplacementMap
        in="SourceGraphic"
        in2="lensMap"
        scale={scaleG}
        xChannelSelector="R"
        yChannelSelector="G"
        result="dispG"
      />
      <feColorMatrix
        in="dispG"
        type="matrix"
        values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"
        result="chG"
      />

      <feDisplacementMap
        in="SourceGraphic"
        in2="lensMap"
        scale={scaleB}
        xChannelSelector="R"
        yChannelSelector="G"
        result="dispB"
      />
      <feColorMatrix
        in="dispB"
        type="matrix"
        values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"
        result="chB"
      />

      <feBlend in="chR" in2="chG" mode="screen" result="rg" />
      <feBlend in="rg" in2="chB" mode="screen" result="dispersed" />
    </filter>
  );
}

/**
 * Mount once at app root. Exposes SVG refraction filters usable from CSS:
 * backdrop-filter: url(#lg-refract-dock) blur(20px) saturate(190%);
 */
export function LiquidGlassFilters() {
  const maps = useMemo(() => {
    return {
      dock: createLensNormalMap(320, 80, 40, 28),
      pill: createLensNormalMap(220, 56, 28, 22),
      popover: createLensNormalMap(260, 260, 24, 34),
    };
  }, []);

  if (!maps.dock) return null;

  return (
    <svg
      aria-hidden="true"
      width="0"
      height="0"
      style={{
        position: 'fixed',
        width: 0,
        height: 0,
        pointerEvents: 'none',
        overflow: 'hidden',
      }}
    >
      <defs>
        <GlassRefractionFilter
          id="lg-refract-dock"
          mapUrl={maps.dock}
          scaleR={26}
          scaleG={22}
          scaleB={18}
        />
        <GlassRefractionFilter
          id="lg-refract-pill"
          mapUrl={maps.pill}
          scaleR={18}
          scaleG={14}
          scaleB={10}
        />
        <GlassRefractionFilter
          id="lg-refract-popover"
          mapUrl={maps.popover}
          scaleR={22}
          scaleG={18}
          scaleB={14}
        />
      </defs>
    </svg>
  );
}
