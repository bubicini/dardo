import { useEffect, useRef, useState } from "react";
import type { Candle } from "../../preview/fixtures";
import {
  drawCandles,
  type ChartPoint,
  type ChartScale,
  priceAxisWidth,
  timeAxisHeight,
} from "./chart-renderer";

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));
const defaultScale = (range = 92): ChartScale => ({
  range,
  offset: 0,
  scale: 1,
  pan: 0,
});

type Drag = ChartPoint & {
  start: ChartScale;
  axis: "price" | "time" | "plot";
};

export function useChart(
  candles: readonly Candle[],
  mark: string,
  active: boolean,
) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewport = useRef(defaultScale());
  const hover = useRef<ChartPoint | null>(null);
  const previousData = useRef(candles);
  const redraw = useRef<() => void>(() => {});
  const [range, setRange] = useState(92);
  const [ohlc, setOhlc] = useState("OHLC");

  function reset(nextRange?: number) {
    if (nextRange !== undefined) setRange(nextRange);
    viewport.current = defaultScale(nextRange ?? viewport.current.range);
    hover.current = null;
    redraw.current();
  }

  useEffect(() => {
    if (previousData.current !== candles) {
      viewport.current = defaultScale(viewport.current.range);
      hover.current = null;
      previousData.current = candles;
    }
    const element = canvas.current;
    if (!active || !element) return;
    const chart = element;
    let drag: Drag | null = null;

    function draw() {
      const state = viewport.current;
      state.range = clamp(state.range, 18, Math.min(240, candles.length));
      state.offset = clamp(state.offset, 0, candles.length - state.range);
      setOhlc(drawCandles(chart, candles, mark, state, hover.current));
    }
    function scalePrice(factor: number, start = viewport.current.scale) {
      viewport.current.scale = clamp(start * factor, 0.15, 8);
    }
    function scaleTime(factor: number, start = viewport.current.range) {
      viewport.current.range = Math.round(start * factor);
    }
    function wheel(event: WheelEvent) {
      event.preventDefault();
      const rect = chart.getBoundingClientRect();
      const factor = Math.exp(event.deltaY * 0.002);
      if (
        event.shiftKey ||
        event.clientX - rect.left > rect.width - priceAxisWidth(rect.width)
      )
        scalePrice(factor);
      else scaleTime(factor);
      draw();
    }
    function startDrag(event: PointerEvent) {
      const rect = chart.getBoundingClientRect();
      let axis: Drag["axis"] = "plot";
      if (event.clientX - rect.left > rect.width - priceAxisWidth(rect.width))
        axis = "price";
      else if (event.clientY - rect.top > rect.height - timeAxisHeight)
        axis = "time";
      drag = {
        x: event.clientX,
        y: event.clientY,
        start: { ...viewport.current },
        axis,
      };
      chart.setPointerCapture(event.pointerId);
    }
    function move(event: PointerEvent) {
      const rect = chart.getBoundingClientRect();
      hover.current = {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      };
      if (drag) {
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        if (drag.axis === "price")
          scalePrice(Math.exp(dy * 0.009), drag.start.scale);
        else if (drag.axis === "time")
          scaleTime(Math.exp(dx * 0.005), drag.start.range);
        else {
          const state = viewport.current;
          state.offset = Math.round(
            drag.start.offset +
              (dx * state.range) / Math.max(100, rect.width - 100),
          );
          state.pan = drag.start.pan + dy * 0.00065 * state.scale;
        }
      }
      draw();
    }
    function endDrag() {
      drag = null;
    }
    function leave() {
      if (drag) return;
      hover.current = null;
      draw();
    }
    function doubleClick() {
      viewport.current = defaultScale(viewport.current.range);
      hover.current = null;
      draw();
    }
    function keyDown(event: KeyboardEvent) {
      if (event.key !== "+" && event.key !== "=" && event.key !== "-") return;
      event.preventDefault();
      const factor = event.key === "-" ? 1.2 : 1 / 1.2;
      if (event.shiftKey && event.key !== "+") scalePrice(factor);
      else scaleTime(factor);
      draw();
    }

    const resize = new ResizeObserver(draw);
    resize.observe(chart);
    chart.addEventListener("wheel", wheel, { passive: false });
    chart.addEventListener("pointerdown", startDrag);
    chart.addEventListener("pointermove", move);
    chart.addEventListener("pointerup", endDrag);
    chart.addEventListener("pointercancel", endDrag);
    chart.addEventListener("lostpointercapture", endDrag);
    chart.addEventListener("pointerleave", leave);
    chart.addEventListener("dblclick", doubleClick);
    chart.addEventListener("keydown", keyDown);
    redraw.current = draw;
    draw();

    return () => {
      resize.disconnect();
      chart.removeEventListener("wheel", wheel);
      chart.removeEventListener("pointerdown", startDrag);
      chart.removeEventListener("pointermove", move);
      chart.removeEventListener("pointerup", endDrag);
      chart.removeEventListener("pointercancel", endDrag);
      chart.removeEventListener("lostpointercapture", endDrag);
      chart.removeEventListener("pointerleave", leave);
      chart.removeEventListener("dblclick", doubleClick);
      chart.removeEventListener("keydown", keyDown);
      redraw.current = () => {};
    };
  }, [active, candles, mark]);

  return { canvas, ohlc, range, reset };
}
