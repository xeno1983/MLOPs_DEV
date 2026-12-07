import { useEffect, useRef } from "react";

type SeriesProps = {
  points: Array<Record<string, number>>;
  keys: string[];
  title: string;
};

type PathProps = {
  points: Array<Record<string, number>>;
  xKey: string;
  yKey: string;
  title: string;
};

type LidarProps = {
  x: number[];
  y: number[];
  title?: string;
};

function paintEmpty(ctx: CanvasRenderingContext2D, w: number, h: number, msg: string) {
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--steel").trim() || "#2f4250";
  ctx.globalAlpha = 0.12;
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = 1;
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--muted").trim() || "#5f7f96";
  ctx.font = "13px IBM Plex Sans, sans-serif";
  ctx.fillText(msg, 16, 28);
}

export function SeriesPlot({ points, keys, title }: SeriesProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const w = cv.width;
    const h = cv.height;
    ctx.clearRect(0, 0, w, h);
    const colors = ["#e85d04", "#2f6fed", "#1f7a4c", "#b45309"];
    let drew = false;
    keys.forEach((key, ki) => {
      const vals = points.map((p) => Number(p[key])).filter((n) => Number.isFinite(n));
      if (vals.length < 2) return;
      drew = true;
      const min = Math.min(...vals);
      const max = Math.max(...vals);
      const span = max - min || 1;
      ctx.beginPath();
      ctx.strokeStyle = colors[ki % colors.length];
      ctx.lineWidth = 1.6;
      vals.forEach((v, i) => {
        const x = 24 + (i / (vals.length - 1)) * (w - 36);
        const y = h - 18 - ((v - min) / span) * (h - 36);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.fillStyle = colors[ki % colors.length];
      ctx.font = "11px IBM Plex Sans, sans-serif";
      ctx.fillText(key, 24 + ki * 70, 16);
    });
    if (!drew) {
      paintEmpty(ctx, w, h, `${title} 不足`);
      return;
    }
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--muted").trim() || "#5f7f96";
    ctx.font = "11px IBM Plex Sans, sans-serif";
    ctx.fillText(`${title} n=${points.length}`, w - 140, 16);
  }, [points, keys, title]);
  return <canvas ref={ref} className="ugv-plot" width={720} height={240} />;
}

export function PathPlot({ points, xKey, yKey, title }: PathProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const xs = points.map((p) => Number(p[xKey])).filter((n) => Number.isFinite(n));
    const ys = points.map((p) => Number(p[yKey])).filter((n) => Number.isFinite(n));
    ctx.clearRect(0, 0, cv.width, cv.height);
    if (xs.length < 2) {
      paintEmpty(ctx, cv.width, cv.height, `${title} 不足`);
      return;
    }
    const minx = Math.min(...xs);
    const maxx = Math.max(...xs);
    const miny = Math.min(...ys);
    const maxy = Math.max(...ys);
    const span = Math.max(maxx - minx, maxy - miny, 1e-3);
    const pad = 20;
    const s = Math.min((cv.width - pad * 2) / span, (cv.height - pad * 2) / span);
    ctx.beginPath();
    ctx.strokeStyle = "#e85d04";
    ctx.lineWidth = 1.5;
    xs.forEach((x, i) => {
      const px = pad + (x - minx) * s;
      const py = cv.height - pad - (ys[i] - miny) * s;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--muted").trim() || "#5f7f96";
    ctx.font = "11px IBM Plex Sans, sans-serif";
    ctx.fillText(`${title} n=${xs.length}`, 16, 16);
  }, [points, xKey, yKey, title]);
  return <canvas ref={ref} className="ugv-plot" width={720} height={240} />;
}

export function LidarPlot({ x, y, title = "LiDAR" }: LidarProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, cv.width, cv.height);
    const n = Math.min(x.length, y.length);
    if (n < 8) {
      paintEmpty(ctx, cv.width, cv.height, "点群なし");
      return;
    }
    const xs = x.slice(0, n);
    const ys = y.slice(0, n);
    const minx = Math.min(...xs);
    const maxx = Math.max(...xs);
    const miny = Math.min(...ys);
    const maxy = Math.max(...ys);
    const span = Math.max(maxx - minx, maxy - miny, 1e-3);
    const pad = 16;
    const s = Math.min((cv.width - pad * 2) / span, (cv.height - pad * 2) / span);
    ctx.fillStyle = "rgba(232, 93, 4, 0.55)";
    for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 4000))) {
      const px = pad + (xs[i] - minx) * s;
      const py = cv.height - pad - (ys[i] - miny) * s;
      ctx.fillRect(px, py, 1.2, 1.2);
    }
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--muted").trim() || "#5f7f96";
    ctx.font = "11px IBM Plex Sans, sans-serif";
    ctx.fillText(`${title} n=${n}`, 16, 16);
  }, [x, y, title]);
  return <canvas ref={ref} className="ugv-plot" width={720} height={240} />;
}

export function EmptyPlot({ message }: { message: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, cv.width, cv.height);
    paintEmpty(ctx, cv.width, cv.height, message);
  }, [message]);
  return <canvas ref={ref} className="ugv-plot" width={720} height={240} />;
}
