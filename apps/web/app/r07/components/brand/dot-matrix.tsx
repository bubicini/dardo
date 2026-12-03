import { useEffect, useRef } from "react";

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

let maskPromise: Promise<Path2D> | undefined;
function loadMask() {
  maskPromise ??= fetch("/r07/dardo-isotipo.svg").then(async (response) => {
    if (!response.ok) throw new Error("R07 isotipo is unavailable");
    const asset = new DOMParser().parseFromString(
      await response.text(),
      "image/svg+xml",
    );
    const path = asset.querySelector("path")?.getAttribute("d");
    if (!path) throw new Error("R07 isotipo is missing its mask path");
    return new Path2D(path);
  });
  return maskPromise;
}

export function DotMatrix({
  active,
  variant = "field",
}: {
  active: boolean;
  variant?: Variant;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!active || !canvas || !context) return;

    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const maskContext = document.createElement("canvas").getContext("2d");
    let mask: Path2D | undefined;
    let disposed = false;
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
      if (variant === "hero" && !mask) return;

      const dpr = devicePixelRatio || 1;
      const width = Math.round(rect.width * dpr);
      const height = Math.round(rect.height * dpr);
      const nextKey = `${width}:${height}:${dpr}`;
      if (key !== nextKey) {
        key = nextKey;
        canvas.width = width;
        canvas.height = height;
        dotSize = Math.max(1, Math.round(2 * dpr));
        points = raster(width, height, dpr, variant, (x, y) =>
          Boolean(mask && maskContext?.isPointInPath(mask, x, y)),
        );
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
    if (variant === "hero") {
      void loadMask()
        .then((path) => {
          if (disposed) return;
          mask = path;
          draw();
        })
        .catch((error: unknown) => console.error(error));
    } else {
      draw();
    }

    return () => {
      disposed = true;
      clearTimeout(timer);
      resize.disconnect();
      removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", draw);
      motion.removeEventListener("change", draw);
    };
  }, [active, variant]);

  return variant === "hero" ? (
    <canvas id="dots" ref={canvasRef} aria-hidden="true" />
  ) : (
    <div className="matrix-field" aria-hidden="true">
      <canvas ref={canvasRef} />
    </div>
  );
}
