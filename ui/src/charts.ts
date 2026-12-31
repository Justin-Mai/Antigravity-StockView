/**
 * Self-contained, zero-CDN interactive SVG chart renderers:
 *  - Mini sparkline for watchlist rows
 *  - Intraday minute chart (price line + yellow VWAP line + dashed prevClose + hover crosshair)
 *  - K-line candlestick chart + volume bars + MA5/10/20/60 + zoom window + hover crosshair
 */

export interface MinutePoint {
  t: number;
  p: number;
  v: number;
}

export interface KlineCandle {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface MaConfig {
  ma5: boolean;
  ma10: boolean;
  ma20: boolean;
  ma60: boolean;
}

export function fmtPrice(n?: number | null): string {
  if (n === undefined || n === null || !Number.isFinite(n)) return "--";
  if (n >= 1000) return n.toFixed(2);
  if (n >= 1) return n.toFixed(2);
  if (n >= 0.01) return n.toFixed(4);
  return n.toFixed(6);
}

export function fmtCompact(n?: number | null): string {
  if (n === undefined || n === null || !Number.isFinite(n)) return "--";
  const abs = Math.abs(n);
  if (abs >= 1e8) return `${(n / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${(n / 1e4).toFixed(2)}万`;
  return n.toFixed(0);
}

export function renderSparklineSvg(prices: number[] | undefined, changePercent?: number): string {
  if (!prices || prices.length < 2) {
    return `<svg class="sparkline" viewBox="0 0 78 26"><line x1="2" y1="13" x2="76" y2="13" stroke="var(--border-primary)" stroke-dasharray="2 2" stroke-width="1"/></svg>`;
  }
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const span = max - min || 1;
  const w = 78;
  const h = 26;
  const pad = 2;
  const pts = prices
    .map((p, idx) => {
      const x = pad + (idx / (prices.length - 1)) * (w - pad * 2);
      const y = h - pad - ((p - min) / span) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const color = (changePercent ?? 0) > 0 ? "var(--up)" : (changePercent ?? 0) < 0 ? "var(--down)" : "var(--flat)";
  return `<svg class="sparkline" viewBox="0 0 ${w} ${h}"><polyline fill="none" stroke="${color}" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round" points="${pts}"/></svg>`;
}

function fmtClock(tsSec: number): string {
  const d = new Date(tsSec * 1000);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function renderMinuteChart(
  container: HTMLElement,
  tooltipEl: HTMLElement,
  points: MinutePoint[],
  prevClose: number | null,
): void {
  if (!points.length) {
    container.innerHTML = `<div class="empty">无分时数据</div>`;
    tooltipEl.textContent = "";
    return;
  }

  const width = Math.max(container.clientWidth || 560, 320);
  const height = 260;
  const padL = 56;
  const padR = 50;
  const padT = 14;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const base = prevClose && prevClose > 0 ? prevClose : points[0].p;
  let minP = base;
  let maxP = base;
  for (const pt of points) {
    if (pt.p < minP) minP = pt.p;
    if (pt.p > maxP) maxP = pt.p;
  }
  const halfDelta = Math.max(Math.abs(maxP - base), Math.abs(base - minP), base * 0.005);
  const yMin = base - halfDelta * 1.08;
  const yMax = base + halfDelta * 1.08;

  const xOf = (i: number) =>
    points.length === 1 ? padL + plotW / 2 : padL + (i / (points.length - 1)) * plotW;
  const yOf = (p: number) => padT + ((yMax - p) / (yMax - yMin)) * plotH;

  // Compute VWAP (or cumulative mean if volumes are all 0)
  let cumPV = 0;
  let cumV = 0;
  let cumP = 0;
  const vwap: number[] = points.map((pt, i) => {
    cumPV += pt.p * pt.v;
    cumV += pt.v;
    cumP += pt.p;
    return cumV > 0 ? cumPV / cumV : cumP / (i + 1);
  });

  const lastP = points[points.length - 1].p;
  const isUp = lastP >= base;
  const lineColor = isUp ? "var(--up)" : "var(--down)";

  const pricePts = points.map((pt, i) => `${xOf(i).toFixed(1)},${yOf(pt.p).toFixed(1)}`).join(" ");
  const vwapPts = vwap.map((v, i) => `${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join(" ");
  const areaPts = `${xOf(0).toFixed(1)},${(padT + plotH).toFixed(1)} ${pricePts} ${xOf(points.length - 1).toFixed(1)},${(padT + plotH).toFixed(1)}`;
  const baseY = yOf(base);

  const yTicks = [yMax, base, yMin];
  const xTickIndices = [0, Math.floor(points.length / 2), points.length - 1];

  const gridLines = yTicks
    .map((val, idx) => {
      const y = yOf(val);
      const pct = ((val - base) / base) * 100;
      const pctText = `${pct > 0 ? "+" : ""}${pct.toFixed(2)}%`;
      const cls = idx === 0 ? "var(--up)" : idx === 2 ? "var(--down)" : "var(--text-tertiary)";
      return `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${padL + plotW}" y2="${y.toFixed(1)}"
              stroke="${idx === 1 ? "var(--text-tertiary)" : "var(--border-secondary)"}"
              stroke-dasharray="${idx === 1 ? "4 3" : "2 3"}" stroke-width="1"/>
        <text x="${padL - 6}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-size="10" fill="${cls}" font-family="var(--mono)">${fmtPrice(val)}</text>
        <text x="${padL + plotW + 6}" y="${(y + 3).toFixed(1)}" text-anchor="start" font-size="10" fill="${cls}" font-family="var(--mono)">${pctText}</text>
      `;
    })
    .join("");

  const xLabels = xTickIndices
    .map((idx) => {
      const x = xOf(idx);
      return `<text x="${x.toFixed(1)}" y="${height - 7}" text-anchor="middle" font-size="10" fill="var(--text-tertiary)" font-family="var(--mono)">${fmtClock(points[idx].t)}</text>`;
    })
    .join("");

  container.innerHTML = `
    <svg width="100%" height="${height}" viewBox="0 0 ${width} ${height}" data-chart="minute">
      <defs>
        <linearGradient id="minFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${lineColor}" stop-opacity="0.22"/>
          <stop offset="100%" stop-color="${lineColor}" stop-opacity="0.01"/>
        </linearGradient>
      </defs>
      ${gridLines}
      <polygon points="${areaPts}" fill="url(#minFill)"/>
      <polyline fill="none" stroke="${lineColor}" stroke-width="1.6" points="${pricePts}"/>
      <polyline fill="none" stroke="#f59e0b" stroke-width="1.2" stroke-opacity="0.9" points="${vwapPts}"/>
      <line class="xhair-v" x1="0" y1="${padT}" x2="0" y2="${padT + plotH}" stroke="var(--text-tertiary)" stroke-dasharray="2 2" visibility="hidden"/>
      <line class="xhair-h" x1="${padL}" y1="0" x2="${padL + plotW}" y2="0" stroke="var(--text-tertiary)" stroke-dasharray="2 2" visibility="hidden"/>
      <circle class="xhair-dot" cx="0" cy="${baseY}" r="3.5" fill="${lineColor}" stroke="var(--bg-primary)" stroke-width="1.5" visibility="hidden"/>
      ${xLabels}
      <rect class="hit-area" x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="transparent" style="cursor:crosshair"/>
    </svg>
  `;

  const svg = container.querySelector("svg");
  const hit = svg?.querySelector(".hit-area");
  const xv = svg?.querySelector(".xhair-v");
  const xh = svg?.querySelector(".xhair-h");
  const dot = svg?.querySelector(".xhair-dot");

  const showPoint = (idx: number) => {
    const pt = points[idx];
    const avg = vwap[idx];
    const pct = ((pt.p - base) / base) * 100;
    const cls = pct > 0 ? "up" : pct < 0 ? "down" : "flat";
    tooltipEl.innerHTML = `
      <span>${fmtClock(pt.t)}</span>
      <span class="${cls}">价 ${fmtPrice(pt.p)} (${pct > 0 ? "+" : ""}${pct.toFixed(2)}%)</span>
      <span style="color:#f59e0b">均 ${fmtPrice(avg)}</span>
      <span>昨收 ${fmtPrice(base)}</span>
    `;
  };
  showPoint(points.length - 1);

  hit?.addEventListener("mousemove", (ev) => {
    const rect = hit.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, ((ev as MouseEvent).clientX - rect.left) / rect.width));
    const idx = Math.round(ratio * (points.length - 1));
    const cx = xOf(idx);
    const cy = yOf(points[idx].p);
    xv?.setAttribute("x1", cx.toFixed(1));
    xv?.setAttribute("x2", cx.toFixed(1));
    xv?.setAttribute("visibility", "visible");
    xh?.setAttribute("y1", cy.toFixed(1));
    xh?.setAttribute("y2", cy.toFixed(1));
    xh?.setAttribute("visibility", "visible");
    dot?.setAttribute("cx", cx.toFixed(1));
    dot?.setAttribute("cy", cy.toFixed(1));
    dot?.setAttribute("visibility", "visible");
    showPoint(idx);
  });

  hit?.addEventListener("mouseleave", () => {
    xv?.setAttribute("visibility", "hidden");
    xh?.setAttribute("visibility", "hidden");
    dot?.setAttribute("visibility", "hidden");
    showPoint(points.length - 1);
  });
}

function calcMA(candles: KlineCandle[], period: number): Array<number | null> {
  const out: Array<number | null> = [];
  let sum = 0;
  for (let i = 0; i < candles.length; i += 1) {
    sum += candles[i].close;
    if (i >= period) sum -= candles[i - period].close;
    out.push(i >= period - 1 ? sum / period : null);
  }
  return out;
}

export function renderKlineChart(
  container: HTMLElement,
  tooltipEl: HTMLElement,
  allCandles: KlineCandle[],
  maConfig: MaConfig,
  visibleCount: number,
): void {
  if (!allCandles.length) {
    container.innerHTML = `<div class="empty">无K线数据</div>`;
    tooltipEl.textContent = "";
    return;
  }

  const ma5All = calcMA(allCandles, 5);
  const ma10All = calcMA(allCandles, 10);
  const ma20All = calcMA(allCandles, 20);
  const ma60All = calcMA(allCandles, 60);

  const count = Math.max(15, Math.min(visibleCount, allCandles.length));
  const startIdx = allCandles.length - count;
  const candles = allCandles.slice(startIdx);
  const ma5 = ma5All.slice(startIdx);
  const ma10 = ma10All.slice(startIdx);
  const ma20 = ma20All.slice(startIdx);
  const ma60 = ma60All.slice(startIdx);

  const width = Math.max(container.clientWidth || 560, 320);
  const height = 280;
  const padL = 56;
  const padR = 12;
  const padT = 12;
  const volH = 44;
  const gap = 8;
  const padB = 22;
  const plotW = width - padL - padR;
  const priceH = height - padT - volH - gap - padB;
  const volTop = padT + priceH + gap;

  let minP = Infinity;
  let maxP = -Infinity;
  let maxV = 1;
  for (let i = 0; i < candles.length; i += 1) {
    const c = candles[i];
    if (c.low < minP) minP = c.low;
    if (c.high > maxP) maxP = c.high;
    if (c.volume > maxV) maxV = c.volume;
    const consider = (v: number | null, on: boolean) => {
      if (on && v !== null) {
        if (v < minP) minP = v;
        if (v > maxP) maxP = v;
      }
    };
    consider(ma5[i], maConfig.ma5);
    consider(ma10[i], maConfig.ma10);
    consider(ma20[i], maConfig.ma20);
    consider(ma60[i], maConfig.ma60);
  }
  const span = maxP - minP || maxP * 0.02 || 1;
  const yMin = minP - span * 0.06;
  const yMax = maxP + span * 0.06;

  const step = plotW / candles.length;
  const bodyW = Math.max(2, Math.min(10, step * 0.68));
  const xCenter = (i: number) => padL + (i + 0.5) * step;
  const yPrice = (p: number) => padT + ((yMax - p) / (yMax - yMin)) * priceH;
  const yVol = (v: number) => volTop + volH - (v / maxV) * volH;

  const yTicks = [yMax, (yMax + yMin) / 2, yMin];
  const grid = yTicks
    .map((val) => {
      const y = yPrice(val);
      return `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${padL + plotW}" y2="${y.toFixed(1)}" stroke="var(--border-secondary)" stroke-dasharray="2 3"/>
        <text x="${padL - 6}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--text-tertiary)" font-family="var(--mono)">${fmtPrice(val)}</text>
      `;
    })
    .join("");

  const barsSvg = candles
    .map((c, i) => {
      const cx = xCenter(i);
      const isUp = c.close >= c.open;
      const color = isUp ? "var(--up)" : "var(--down)";
      const yH = yPrice(c.high);
      const yL = yPrice(c.low);
      const yO = yPrice(c.open);
      const yC = yPrice(c.close);
      const top = Math.min(yO, yC);
      const h = Math.max(1.2, Math.abs(yC - yO));
      const vy = yVol(c.volume);
      const vh = Math.max(1, volTop + volH - vy);
      return `
        <line x1="${cx.toFixed(1)}" y1="${yH.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${yL.toFixed(1)}" stroke="${color}" stroke-width="1"/>
        <rect x="${(cx - bodyW / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${bodyW.toFixed(1)}" height="${h.toFixed(1)}" fill="${color}"/>
        <rect x="${(cx - bodyW / 2).toFixed(1)}" y="${vy.toFixed(1)}" width="${bodyW.toFixed(1)}" height="${vh.toFixed(1)}" fill="${color}" fill-opacity="0.48"/>
      `;
    })
    .join("");

  const maPath = (series: Array<number | null>, color: string, enabled: boolean) => {
    if (!enabled) return "";
    let d = "";
    let penDown = false;
    for (let i = 0; i < series.length; i += 1) {
      const v = series[i];
      if (v === null) {
        penDown = false;
        continue;
      }
      d += `${penDown ? "L" : "M"}${xCenter(i).toFixed(1)},${yPrice(v).toFixed(1)} `;
      penDown = true;
    }
    return d ? `<path d="${d}" fill="none" stroke="${color}" stroke-width="1.2"/>` : "";
  };

  const xTickIndices = [0, Math.floor(candles.length / 2), candles.length - 1];
  const xLabels = xTickIndices
    .map(
      (idx) =>
        `<text x="${xCenter(idx).toFixed(1)}" y="${height - 5}" text-anchor="middle" font-size="10" fill="var(--text-tertiary)" font-family="var(--mono)">${candles[idx].time}</text>`,
    )
    .join("");

  container.innerHTML = `
    <svg width="100%" height="${height}" viewBox="0 0 ${width} ${height}" data-chart="kline">
      ${grid}
      ${barsSvg}
      ${maPath(ma5, "var(--ma5)", maConfig.ma5)}
      ${maPath(ma10, "var(--ma10)", maConfig.ma10)}
      ${maPath(ma20, "var(--ma20)", maConfig.ma20)}
      ${maPath(ma60, "var(--ma60)", maConfig.ma60)}
      <line class="xhair-v" x1="0" y1="${padT}" x2="0" y2="${volTop + volH}" stroke="var(--text-tertiary)" stroke-dasharray="2 2" visibility="hidden"/>
      ${xLabels}
      <rect class="hit-area" x="${padL}" y="${padT}" width="${plotW}" height="${priceH + gap + volH}" fill="transparent" style="cursor:crosshair"/>
    </svg>
  `;

  const svg = container.querySelector("svg");
  const hit = svg?.querySelector(".hit-area");
  const xv = svg?.querySelector(".xhair-v");

  const showCandle = (idx: number) => {
    const c = candles[idx];
    const cls = c.close >= c.open ? "up" : "down";
    const maParts: string[] = [];
    if (maConfig.ma5 && ma5[idx] !== null) maParts.push(`<span style="color:var(--ma5)">MA5:${fmtPrice(ma5[idx])}</span>`);
    if (maConfig.ma10 && ma10[idx] !== null) maParts.push(`<span style="color:var(--ma10)">MA10:${fmtPrice(ma10[idx])}</span>`);
    if (maConfig.ma20 && ma20[idx] !== null) maParts.push(`<span style="color:var(--ma20)">MA20:${fmtPrice(ma20[idx])}</span>`);
    if (maConfig.ma60 && ma60[idx] !== null) maParts.push(`<span style="color:var(--ma60)">MA60:${fmtPrice(ma60[idx])}</span>`);
    tooltipEl.innerHTML = `
      <span>${c.time}</span>
      <span class="${cls}">开${fmtPrice(c.open)} 高${fmtPrice(c.high)} 低${fmtPrice(c.low)} 收${fmtPrice(c.close)}</span>
      <span>量${fmtCompact(c.volume)}</span>
      ${maParts.join(" ")}
    `;
  };
  showCandle(candles.length - 1);

  hit?.addEventListener("mousemove", (ev) => {
    const rect = hit.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, ((ev as MouseEvent).clientX - rect.left) / rect.width));
    const idx = Math.min(candles.length - 1, Math.floor(ratio * candles.length));
    const cx = xCenter(idx);
    xv?.setAttribute("x1", cx.toFixed(1));
    xv?.setAttribute("x2", cx.toFixed(1));
    xv?.setAttribute("visibility", "visible");
    showCandle(idx);
  });

  hit?.addEventListener("mouseleave", () => {
    xv?.setAttribute("visibility", "hidden");
    showCandle(candles.length - 1);
  });
}
