/**
 * charts.js
 * Visualisasi SVG ringan tanpa library eksternal:
 * 1. Kurva Elbow (Inertia J(k) untuk k = 1..maxK)
 * 2. Scatter Plot 2D Kabupaten/Kota & Centroid Klaster
 */

import { CLUSTER_PALETTE } from "./mapView.js";

function formatCompact(num) {
  if (Math.abs(num) >= 1000) return num.toFixed(0);
  if (Math.abs(num) >= 10) return num.toFixed(1);
  return num.toFixed(2);
}

/**
 * Menggambar kurva Elbow (Inertia J(k)) ke dalam elemen <svg>.
 */
export function renderElbowChart(svgEl, elbowPoints, activeK, onSelectK) {
  if (!svgEl || !elbowPoints || elbowPoints.length === 0) return;

  const width = 420;
  const height = 210;
  const pad = { top: 20, right: 20, bottom: 34, left: 50 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const maxInertia = Math.max(...elbowPoints.map((p) => p.inertia), 1);
  const minInertia = 0;

  const xScale = (k) => {
    if (elbowPoints.length === 1) return pad.left + plotW / 2;
    return pad.left + ((k - 1) / (elbowPoints.length - 1)) * plotW;
  };
  const yScale = (val) =>
    pad.top + plotH - ((val - minInertia) / (maxInertia - minInertia || 1)) * plotH;

  let gridLines = "";
  for (let i = 0; i <= 4; i++) {
    const val = (maxInertia / 4) * i;
    const y = yScale(val);
    gridLines += `
      <line x1="${pad.left}" y1="${y}" x2="${width - pad.right}" y2="${y}" stroke="#e2e8f0" stroke-dasharray="3,3" />
      <text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" font-size="10" fill="#64748b">${formatCompact(val)}</text>
    `;
  }

  const pathPoints = elbowPoints.map((p) => `${xScale(p.k)},${yScale(p.inertia)}`).join(" ");

  const nodes = elbowPoints
    .map((p) => {
      const cx = xScale(p.k);
      const cy = yScale(p.inertia);
      const isActive = p.k === activeK;
      return `
        <g class="elbow-node" data-k="${p.k}" style="cursor:pointer">
          <circle cx="${cx}" cy="${cy}" r="${isActive ? 7 : 5}"
            fill="${isActive ? "#2563eb" : "#ffffff"}"
            stroke="${isActive ? "#1e3a8a" : "#2563eb"}"
            stroke-width="${isActive ? 2.5 : 2}" />
          <text x="${cx}" y="${height - 12}" text-anchor="middle" font-size="11"
            font-weight="${isActive ? "700" : "500"}"
            fill="${isActive ? "#1d4ed8" : "#475569"}">k=${p.k}</text>
          <title>k=${p.k} | Inertia J(k)=${p.inertia.toFixed(2)} | Silhouette=${p.silhouette.toFixed(3)}</title>
        </g>
      `;
    })
    .join("");

  svgEl.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svgEl.innerHTML = `
    ${gridLines}
    <line x1="${pad.left}" y1="${pad.top}" x2="${pad.left}" y2="${height - pad.bottom}" stroke="#94a3b8" />
    <line x1="${pad.left}" y1="${height - pad.bottom}" x2="${width - pad.right}" y2="${height - pad.bottom}" stroke="#94a3b8" />
    <polyline fill="none" stroke="#2563eb" stroke-width="2.5" points="${pathPoints}" />
    ${nodes}
    <text x="${pad.left + plotW / 2}" y="13" text-anchor="middle" font-size="10.5" fill="#475569">
      Inertia J(k) — Klik titik untuk ubah k
    </text>
  `;

  if (onSelectK) {
    svgEl.querySelectorAll(".elbow-node").forEach((node) => {
      node.addEventListener("click", () => {
        const kVal = Number(node.getAttribute("data-k"));
        if (kVal >= 2) onSelectK(kVal);
      });
    });
  }
}

/**
 * Menggambar Scatter Plot 2D Kabupaten/Kota beserta posisi Centroid.
 */
export function renderScatterPlot(svgEl, { items, xKey, yKey, centroidsOriginal, featureCols, selectedRegion, onSelectRegion }) {
  if (!svgEl || !items || items.length === 0 || !xKey || !yKey) return;

  const width = 440;
  const height = 270;
  const pad = { top: 24, right: 24, bottom: 42, left: 54 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const xIdx = featureCols.indexOf(xKey);
  const yIdx = featureCols.indexOf(yKey);

  const xVals = items.map((d) => d.features[xKey]);
  const yVals = items.map((d) => d.features[yKey]);
  if (centroidsOriginal && xIdx >= 0 && yIdx >= 0) {
    centroidsOriginal.forEach((c) => {
      xVals.push(c[xIdx]);
      yVals.push(c[yIdx]);
    });
  }

  let minX = Math.min(...xVals);
  let maxX = Math.max(...xVals);
  let minY = Math.min(...yVals);
  let maxY = Math.max(...yVals);

  const padX = (maxX - minX) * 0.12 || 1;
  const padY = (maxY - minY) * 0.14 || 1;
  minX -= padX;
  maxX += padX;
  minY -= padY;
  maxY += padY;

  const xScale = (v) => pad.left + ((v - minX) / (maxX - minX)) * plotW;
  const yScale = (v) => pad.top + plotH - ((v - minY) / (maxY - minY)) * plotH;

  let grid = "";
  for (let i = 0; i <= 4; i++) {
    const yv = minY + ((maxY - minY) / 4) * i;
    const yy = yScale(yv);
    grid += `
      <line x1="${pad.left}" y1="${yy}" x2="${width - pad.right}" y2="${yy}" stroke="#e2e8f0" stroke-dasharray="3,3" />
      <text x="${pad.left - 7}" y="${yy + 3.5}" text-anchor="end" font-size="9.5" fill="#64748b">${formatCompact(yv)}</text>
    `;
    const xv = minX + ((maxX - minX) / 4) * i;
    const xx = xScale(xv);
    grid += `
      <line x1="${xx}" y1="${pad.top}" x2="${xx}" y2="${height - pad.bottom}" stroke="#f1f5f9" />
      <text x="${xx}" y="${height - pad.bottom + 14}" text-anchor="middle" font-size="9.5" fill="#64748b">${formatCompact(xv)}</text>
    `;
  }

  const centroidMarkup =
    centroidsOriginal && xIdx >= 0 && yIdx >= 0
      ? centroidsOriginal
          .map((c, idx) => {
            const palette = CLUSTER_PALETTE[idx % CLUSTER_PALETTE.length];
            const cx = xScale(c[xIdx]);
            const cy = yScale(c[yIdx]);
            return `
              <g>
                <polygon points="${cx},${cy - 7} ${cx + 7},${cy} ${cx},${cy + 7} ${cx - 7},${cy}"
                  fill="${palette.soft}" stroke="${palette.hex}" stroke-width="2" />
                <text x="${cx}" y="${cy - 10}" text-anchor="middle" font-size="9" font-weight="700" fill="${palette.text}">
                  Centroid ${idx + 1}
                </text>
              </g>
            `;
          })
          .join("")
      : "";

  // Hitung offset vertikal bagi wilayah yang koordinat (x,y)-nya berimpit agar label terbaca semua
  const coordGroups = new Map();
  items.forEach((item) => {
    const key = `${item.features[xKey].toFixed(4)}|${item.features[yKey].toFixed(4)}`;
    if (!coordGroups.has(key)) coordGroups.set(key, []);
    coordGroups.get(key).push(item.region);
  });

  const dotsMarkup = items
    .map((item) => {
      const palette = CLUSTER_PALETTE[item.clusterIndex % CLUSTER_PALETTE.length];
      const cx = xScale(item.features[xKey]);
      const cy = yScale(item.features[yKey]);
      const isSelected = item.region === selectedRegion;
      const shortName = item.region
        .replace("Lampung ", "L.")
        .replace("Tulang Bawang Barat", "Tubaba")
        .replace("Tulang Bawang", "Tuba")
        .replace("Bandar Lampung", "B.Lampung");

      const key = `${item.features[xKey].toFixed(4)}|${item.features[yKey].toFixed(4)}`;
      const siblings = coordGroups.get(key) || [item.region];
      const sibIdx = siblings.indexOf(item.region);
      const labelDy = (sibIdx - (siblings.length - 1) / 2) * 11 + 3;

      return `
        <g class="scatter-dot" data-region="${item.region}" style="cursor:pointer">
          <circle cx="${cx}" cy="${cy}" r="${isSelected ? 7.5 : 5.5}"
            fill="${palette.hex}"
            stroke="${isSelected ? "#0f172a" : "#ffffff"}"
            stroke-width="${isSelected ? 2.5 : 1.5}"
            opacity="0.92" />
          <text x="${cx + 8}" y="${cy + labelDy}" font-size="8.8"
            font-weight="${isSelected ? "700" : "500"}"
            fill="${isSelected ? "#0f172a" : "#475569"}">${shortName}</text>
          <title>${item.region} (${item.clusterLabel})\n${xKey}: ${formatCompact(item.features[xKey])}\n${yKey}: ${formatCompact(item.features[yKey])}</title>
        </g>
      `;
    })
    .join("");

  svgEl.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svgEl.innerHTML = `
    ${grid}
    <line x1="${pad.left}" y1="${pad.top}" x2="${pad.left}" y2="${height - pad.bottom}" stroke="#94a3b8" />
    <line x1="${pad.left}" y1="${height - pad.bottom}" x2="${width - pad.right}" y2="${height - pad.bottom}" stroke="#94a3b8" />
    ${centroidMarkup}
    ${dotsMarkup}
    <text x="${pad.left + plotW / 2}" y="${height - 6}" text-anchor="middle" font-size="10.5" font-weight="600" fill="#334155">${xKey}</text>
    <text transform="rotate(-90)" x="${-(pad.top + plotH / 2)}" y="13" text-anchor="middle" font-size="10.5" font-weight="600" fill="#334155">${yKey}</text>
  `;

  if (onSelectRegion) {
    svgEl.querySelectorAll(".scatter-dot").forEach((el) => {
      el.addEventListener("click", () => {
        const reg = el.getAttribute("data-region");
        if (reg) onSelectRegion(reg);
      });
    });
  }
}
