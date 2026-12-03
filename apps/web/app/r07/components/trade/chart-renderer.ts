import type { Candle } from "../../preview/fixtures";

export type ChartScale = {
  range: number;
  offset: number;
  scale: number;
  pan: number;
};
export type ChartPoint = { x: number; y: number };

export const priceAxisWidth = (width: number) => (width < 400 ? 75 : 91);
export const timeAxisHeight = 27;

export function drawCandles(
  canvas: HTMLCanvasElement,
  data: readonly Candle[],
  mark: string,
  scale: ChartScale,
  hover: ChartPoint | null,
) {
  const { width, height } = canvas.getBoundingClientRect();
  const context = canvas.getContext("2d");
  if (!context || !width || !height) return "OHLC";
  const dpr = devicePixelRatio || 1;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  context.setTransform(
    canvas.width / width,
    0,
    0,
    canvas.height / height,
    0,
    0,
  );

  const left = 14;
  const right = priceAxisWidth(width);
  const top = 35;
  const bottom = height - 62;
  const plotWidth = width - left - right;
  const plotHeight = bottom - top;
  const markPrice = Number(mark);
  const end = data.length - scale.offset;
  const start = end - scale.range;
  const candles = data.slice(start, end);
  const plotLow =
    Math.min(...candles.map((candle) => candle[2])) - markPrice * 0.006;
  const plotHigh =
    Math.max(...candles.map((candle) => candle[1])) + markPrice * 0.009;
  const middle = (plotLow + plotHigh) / 2 + scale.pan * markPrice;
  const span = (plotHigh - plotLow) * scale.scale;
  const max = middle + span / 2;
  const y = (value: number) => top + ((max - value) / span) * plotHeight;

  context.fillStyle = "#060607";
  context.fillRect(0, 0, width, height);
  context.font = "11px Inter, Arial, sans-serif";
  context.strokeStyle = "#18181b";
  context.fillStyle = "#95959d";
  for (let index = 0; index <= 5; index++) {
    const lineY = Math.round(top + (plotHeight * index) / 5) + 0.5;
    context.beginPath();
    context.moveTo(left, lineY);
    context.lineTo(width - right, lineY);
    context.stroke();
    context.fillText(
      (max - (span * index) / 5).toFixed(8),
      width - right + 9,
      lineY + 4,
    );
  }
  for (let index = 0; index < 6; index++) {
    const lineX = Math.round(left + (plotWidth * index) / 6) + 0.5;
    context.beginPath();
    context.moveTo(lineX, top);
    context.lineTo(lineX, height - timeAxisHeight);
    context.stroke();
    const minutes = (start + Math.floor((index * scale.range) / 6)) * 15;
    const hour = String(Math.floor(minutes / 60) % 24).padStart(2, "0");
    const minute = String(minutes % 60).padStart(2, "0");
    context.fillText(`${hour}:${minute}`, lineX + 3, height - 10);
  }

  const step = plotWidth / scale.range;
  const barWidth = Math.max(1, step * 0.67);
  const candleColor = (open: number, close: number) =>
    close >= open ? "#00d985" : "#f1766c";
  context.save();
  context.beginPath();
  context.rect(left, top, plotWidth, plotHeight);
  context.clip();
  candles.forEach(([open, high, low, close], index) => {
    const x = left + step * (index + 0.5);
    context.strokeStyle = candleColor(open, close);
    context.fillStyle = context.strokeStyle;
    context.beginPath();
    context.moveTo(Math.round(x) + 0.5, y(high));
    context.lineTo(Math.round(x) + 0.5, y(low));
    context.stroke();
    context.fillRect(
      x - barWidth / 2,
      Math.min(y(open), y(close)),
      barWidth,
      Math.max(1, Math.abs(y(open) - y(close))),
    );
  });
  context.restore();
  context.globalAlpha = 0.3;
  candles.forEach(([open, , , close, volume], index) => {
    context.fillStyle = candleColor(open, close);
    context.fillRect(
      left + step * (index + 0.5) - barWidth / 2,
      height - 29 - volume * 28,
      barWidth,
      volume * 28,
    );
  });
  context.globalAlpha = 1;

  context.strokeStyle = "#27272a";
  context.beginPath();
  context.moveTo(width - right, 0);
  context.lineTo(width - right, height - timeAxisHeight);
  context.stroke();
  const markY = y(markPrice);
  if (markY >= top && markY <= bottom) {
    context.setLineDash([3, 3]);
    context.strokeStyle = "#00ff8d";
    context.beginPath();
    context.moveTo(left, markY);
    context.lineTo(width - right, markY);
    context.stroke();
    context.setLineDash([]);
    context.fillStyle = "#00ff8d";
    context.fillRect(width - right + 1, markY - 10, right - 1, 20);
    context.fillStyle = "#060607";
    context.fillText(mark, width - right + 7, markY + 4);
  }

  if (
    !hover ||
    hover.x < left ||
    hover.x >= width - right ||
    hover.y < top ||
    hover.y >= bottom
  )
    return "OHLC";
  const index = Math.max(
    0,
    Math.min(scale.range - 1, Math.floor((hover.x - left) / step)),
  );
  const x = left + step * (index + 0.5);
  context.setLineDash([3, 3]);
  context.strokeStyle = "#888890";
  context.beginPath();
  context.moveTo(x, top);
  context.lineTo(x, height - timeAxisHeight);
  context.moveTo(left, hover.y);
  context.lineTo(width - right, hover.y);
  context.stroke();
  context.setLineDash([]);
  const [open, high, low, close] = candles[index];
  return `O ${open.toFixed(8)}  H ${high.toFixed(8)}  L ${low.toFixed(8)}  C ${close.toFixed(8)}`;
}
