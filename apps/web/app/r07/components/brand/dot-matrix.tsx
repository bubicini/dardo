import { useEffect, useId, useRef } from "react";

// Same canonical 510x200 isotipo as public/r07/dardo-isotipo.svg.
const DART_PATH = "M 0 100 L 306 74 L 363 9 Q 369 2 382 2 H 493 Q 505 2 499 14 L 441 79 Q 436 85 425 86 L 306 97 L 306 103 L 425 114 Q 436 115 441 121 L 499 186 Q 505 198 493 198 H 382 Q 369 198 363 191 L 306 126 Z";

type Variant = "hero" | "field" | "cta";
type Point = {
  x: number;
  y: number;
  hash: number;
  density: number;
  phase: number;
  speed: number;
  bright: number;
};

function hash01(x: number, y: number, channel: number) {
  const value =
    Math.sin(x * 12.9898 + y * 78.233 + channel * 19.19) * 43758.5453;
  return value - Math.floor(value);
}

function raster(
  width: number,
  height: number,
  dpr: number,
  variant: Variant,
  insideMask: (x: number, y: number) => boolean,
) {
  const spacing = Math.max(4, Math.round(6 * dpr));
  const points: Point[] = [];
  const hero = variant === "hero";
  const scale = Math.min(width * 0.69, height * 2.45) / 510;
  const cos = Math.cos(-0.34);
  const sin = Math.sin(-0.34);

  for (let y = 0; y < height; y += spacing) {
    for (let x = 0; x < width; x += spacing) {
      const nx = x / width;
      const ny = y / height;
      const dx = x - width * 0.7;
      const dy = y - height * 0.48;
      const u = (dx * cos + dy * sin) / scale + 255;
      const v = (-dx * sin + dy * cos) / scale + 100;
      const hit = hero && insideMask(u, v);
      const rim =
        hero &&
        !hit &&
        (insideMask(u + 13, v) ||
          insideMask(u - 13, v) ||
          insideMask(u, v + 13) ||
          insideMask(u, v - 13));
      const left = Math.exp(-Math.pow(nx / 0.19, 1.7));
      const right = Math.exp(-Math.pow((1 - nx) / 0.19, 1.7));
      const top = Math.exp(-Math.pow(ny / 0.23, 1.8));
      const bottom = Math.exp(-Math.pow((1 - ny) / 0.23, 1.8));
      const sweep = 0.7 + 0.3 * Math.sin(nx * 13 + ny * 4);
      const wave = 0.75 + 0.25 * Math.cos(ny * 9 - nx * 5);
      let ambient = Math.min(
        0.72,
        0.43 * (left + right) * wave + 0.18 * (top + bottom) * sweep + 0.025,
      );
      if (variant === "cta")
        ambient = Math.min(
          0.83,
          0.48 * (left + right) * wave + 0.25 * (top + bottom) * sweep + 0.055,
        );
      if (hero)
        ambient = Math.min(
          0.34,
          0.23 * Math.max(left, right) * wave +
            0.08 * (top + bottom) * sweep +
            0.012,
        );
      const halo = hero
        ? Math.max(0, 1 - Math.abs(v - 100) / 145) *
          Math.max(0, 1 - Math.abs(u - 255) / 340) *
          0.065
        : 0;
      const density = hit ? 0.89 : rim ? 0.32 : Math.max(ambient, halo);
      const hash = hash01(x, y, 1);

      if (hash < Math.min(1, density * 1.22)) {
        points.push({
          x,
          y,
          hash,
          density,
          phase: hash01(x, y, 2) * Math.PI * 2,
          speed: 1.8 + hash01(x, y, 4) * 3,
          bright: hash01(x, y, 3),
        });
      }
    }
  }

  return points;
}

// Rasterize the tiny canonical shape once instead of performing thousands of
// path hit-tests at device-pixel resolution, or fetching a mask after hydration.
let cachedMask: Uint8ClampedArray | undefined;
function dartMask() {
  if (!cachedMask) {
    const canvas = document.createElement("canvas");
    canvas.width = 510; canvas.height = 200;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return () => false;
    ctx.fill(new Path2D(DART_PATH));
    cachedMask = ctx.getImageData(0,0,510,200).data;
  }
  const pixels=cachedMask;
  return (x:number,y:number) => {
    const i=Math.floor(x),j=Math.floor(y);
    return i>=0&&i<510&&j>=0&&j<200&&pixels[(j*510+i)*4+3]>=128;
  };
}

export function DotMatrix({
  active,
  variant = "field",
}: {
  active: boolean;
  variant?: Variant;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const patternId = useId();

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!active || !canvas || !context) return;

    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const insideMask = variant === "hero" ? dartMask() : () => false;
    canvas.removeAttribute("data-matrix-ready");
    let timer: ReturnType<typeof setTimeout> | undefined;
    let key = "";
    let points: Point[] = [];
    let dotSize = 2;

    function draw() {
      clearTimeout(timer);
      timer = undefined;
      if (!canvas || !context || document.hidden) return;
      const rect = canvas.getBoundingClientRect();
      if (
        !rect.width ||
        !rect.height ||
        rect.bottom < 0 ||
        rect.top > innerHeight
      )
        return;

      const dpr = devicePixelRatio || 1;
      const width = Math.round(rect.width * dpr);
      const height = Math.round(rect.height * dpr);
      const nextKey = `${width}:${height}:${dpr}`;
      if (key !== nextKey) {
        key = nextKey;
        canvas.width = width;
        canvas.height = height;
        dotSize = Math.max(1, Math.round(2 * dpr));
        points = raster(width, height, dpr, variant, insideMask);
      }

      const seconds = motion.matches ? 0 : performance.now() / 1000;
      context.clearRect(0, 0, width, height);
      const groups: [Point[], Point[]] = [[], []];
      for (const point of points) {
        const wave = Math.sin(point.phase + seconds * point.speed);
        if (point.hash > Math.min(1, point.density * (0.99 + 0.19 * wave)))
          continue;
        groups[point.bright + 0.14 * wave > 0.77 ? 1 : 0].push(point);
      }
      for (const [index, group] of groups.entries()) {
        context.fillStyle = index ? "#00FF8D" : "#00BC62";
        for (const point of group)
          context.fillRect(point.x, point.y, dotSize, dotSize);
      }
      canvas.setAttribute("data-matrix-ready", "true");
      if (!motion.matches) timer = setTimeout(draw, 34);
    }

    const resize = new ResizeObserver(draw);
    resize.observe(canvas);
    const onScroll = () => {
      if (!timer) draw();
    };
    addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", draw);
    motion.addEventListener("change", draw);
    draw();

    return () => {
      canvas.removeAttribute("data-matrix-ready");
      clearTimeout(timer);
      resize.disconnect();
      removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", draw);
      motion.removeEventListener("change", draw);
    };
  }, [active, variant]);

  return variant === "hero" ? (
    <>
      <canvas id="dots" ref={canvasRef} aria-hidden="true" />
      <svg className="hero-matrix-first-frame" viewBox="0 0 510 200" aria-hidden="true" focusable="false">
        <defs>
          <pattern id={patternId} width="6.4" height="6.4" patternUnits="userSpaceOnUse">
            <rect width="1.1" height="1.1" fill="#00BC62"/>
            <rect x="3.2" y="3.2" width="1.1" height="1.1" fill="#00BC62"/>
          </pattern>
          <pattern id={patternId+"a"} width="6.4" height="6.4" patternUnits="userSpaceOnUse"><rect x="3.2" width="1.1" height="1.1" fill="#00FF8D"/></pattern>
          <pattern id={patternId+"b"} width="6.4" height="6.4" patternUnits="userSpaceOnUse"><rect y="3.2" width="1.1" height="1.1" fill="#00FF8D"/></pattern>
        </defs>
        <path d={DART_PATH} fill={`url(#${patternId})`}/>
        <path className="hero-dot-phase-a" d={DART_PATH} fill={`url(#${patternId}a)`}/>
        <path className="hero-dot-phase-b" d={DART_PATH} fill={`url(#${patternId}b)`}/>
      </svg>
    </>
  ) : (
    <div className="matrix-field" aria-hidden="true">
      <canvas ref={canvasRef} />
    </div>
  );
}
