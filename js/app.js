/**
 * app.js
 * Pengendali utama dashboard Peta Klaster Provinsi Lampung.
 */

import { parseCSV, detectColumns, aggregateByRegion } from "./csvParser.js";
import { runKMeans, computeElbowCurve, euclideanDistance } from "./kmeans.js";
import { LampungMapView, CLUSTER_PALETTE } from "./mapView.js";
import { renderElbowChart, renderScatterPlot } from "./charts.js";

const FRIENDLY_LABELS = {
  Total_Curah_Hujan_mm: "Curah Hujan (mm/bln)",
  Rata_Rata_Curah_Hujan_Harian_mm: "Hujan Harian (mm/hr)",
  Rata_Rata_Kelembapan_Persen: "Kelembapan (%)",
  Rata_Rata_Suhu_Celcius: "Suhu (°C)"
};

function prettyCol(col) {
  return FRIENDLY_LABELS[col] || col.replace(/_/g, " ");
}

function formatNum(val) {
  if (typeof val !== "number" || Number.isNaN(val)) return "-";
  if (Math.abs(val) >= 100) return val.toFixed(1);
  return val.toFixed(2);
}

const state = {
  datasetName: "lampung_climate.csv",
  rawCsvText: null,
  isCustomCsv: false,
  engineSource: "python",
  parsed: null,
  colInfo: null,
  periodFilter: "all",
  clusterMode: "kmeans", // "kmeans" | "csv"
  k: 3,
  selectedFeatures: [],
  scaleMode: "zscore",
  initMethod: "kmeans++",
  seed: 42,
  selectedRegion: null,
  activeClusterFilter: "all",
  searchQuery: "",
  sortBy: "region",
  sortDir: "asc",
  scatterX: null,
  scatterY: null,
  // Hasil komputasi aktif
  items: [],
  clusterMetaList: [],
  kmeansResult: null,
  elbowPoints: [],
  yearComparisonMap: new Map()
};

let mapView = null;

async function bootstrap() {
  try {
    const [geoRes, csvRes] = await Promise.all([
      fetch("data/lampung-kabkot.geojson"),
      fetch("data/lampung_climate.csv")
    ]);

    if (!geoRes.ok) throw new Error("Gagal memuat file batas wilayah GeoJSON Lampung.");
    if (!csvRes.ok) throw new Error("Gagal memuat dataset bawaan lampung_climate.csv.");

    const geojson = await geoRes.json();
    const csvText = await csvRes.text();

    mapView = new LampungMapView("lampungMap", {
      onSelectRegion: (regionName) => selectRegion(regionName)
    });
    mapView.init(geojson);

    bindUIEvents();
    loadDataset(csvText, "lampung_climate.csv", false);
  } catch (err) {
    console.error(err);
    showUploadError(err.message || "Terjadi kesalahan saat memuat aplikasi.");
  }
}

function bindUIEvents() {
  document.getElementById("csvFileInput").addEventListener("change", handleFileUpload);
  document.getElementById("btnResetDefault").addEventListener("click", resetToDefaultDataset);
  document.getElementById("btnExportCsv").addEventListener("click", exportResultsToCsv);

  document.getElementById("periodModeSelect").addEventListener("change", (e) => {
    const val = e.target.value;
    const monthGroup = document.getElementById("monthSelectGroup");
    if (val === "month") {
      monthGroup.classList.remove("hidden");
      const monthSel = document.getElementById("monthSelect");
      state.periodFilter = monthSel.value ? `period:${monthSel.value}` : "all";
    } else {
      monthGroup.classList.add("hidden");
      state.periodFilter = val;
    }
    recomputeAndRender();
  });

  document.getElementById("monthSelect").addEventListener("change", (e) => {
    state.periodFilter = `period:${e.target.value}`;
    recomputeAndRender();
  });

  document.getElementById("clusterModeSelect").addEventListener("change", (e) => {
    state.clusterMode = e.target.value;
    document.getElementById("kmeansControls").classList.toggle("hidden", state.clusterMode === "csv");
    recomputeAndRender();
  });

  document.getElementById("kSlider").addEventListener("input", (e) => {
    state.k = Number(e.target.value);
    document.getElementById("kValueBadge").textContent = String(state.k);
    recomputeAndRender();
  });

  document.getElementById("scaleSelect").addEventListener("change", (e) => {
    state.scaleMode = e.target.value;
    recomputeAndRender();
  });

  document.getElementById("initSelect").addEventListener("change", (e) => {
    state.initMethod = e.target.value;
    recomputeAndRender();
  });

  document.getElementById("seedInput").addEventListener("change", (e) => {
    const v = Number(e.target.value);
    state.seed = Number.isFinite(v) && v >= 1 ? Math.floor(v) : 42;
    e.target.value = String(state.seed);
    recomputeAndRender();
  });

  document.getElementById("toggleLabels").addEventListener("change", (e) => {
    mapView.toggleLabels(e.target.checked);
  });

  document.getElementById("toggleBasemap").addEventListener("change", (e) => {
    mapView.toggleBasemap(e.target.checked);
  });

  document.getElementById("btnResetZoom").addEventListener("click", () => {
    mapView.resetZoom();
  });

  document.getElementById("scatterXSelect").addEventListener("change", (e) => {
    state.scatterX = e.target.value;
    renderScatter();
  });

  document.getElementById("scatterYSelect").addEventListener("change", (e) => {
    state.scatterY = e.target.value;
    renderScatter();
  });

  document.getElementById("searchRegionInput").addEventListener("input", (e) => {
    state.searchQuery = e.target.value.trim().toLowerCase();
    renderTable();
  });
}

async function resetToDefaultDataset() {
  try {
    const res = await fetch("data/lampung_climate.csv");
    const text = await res.text();
    loadDataset(text, "lampung_climate.csv", false);
  } catch (err) {
    showUploadError("Gagal memuat ulang dataset bawaan.");
  }
}

function handleFileUpload(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    try {
      loadDataset(String(ev.target.result || ""), file.name, true);
      e.target.value = "";
    } catch (err) {
      showUploadError(err.message || "Format CSV tidak valid.");
    }
  };
  reader.readAsText(file, "UTF-8");
}

function showUploadError(msg) {
  const el = document.getElementById("uploadError");
  if (!msg) {
    el.classList.add("hidden");
    el.textContent = "";
    return;
  }
  el.textContent = msg;
  el.classList.remove("hidden");
}

function loadDataset(csvText, datasetName, isCustomCsv = false) {
  showUploadError("");
  const parsed = parseCSV(csvText);
  const colInfo = detectColumns(parsed.headers, parsed.numericColumns);

  if (colInfo.defaultFeatures.length === 0) {
    throw new Error("Tidak ditemukan kolom numerik untuk proses clustering.");
  }

  state.datasetName = datasetName;
  state.rawCsvText = csvText;
  state.isCustomCsv = isCustomCsv;
  state.parsed = parsed;
  state.colInfo = colInfo;
  state.selectedFeatures = [...colInfo.defaultFeatures];
  state.selectedRegion = null;
  state.activeClusterFilter = "all";
  state.periodFilter = "all";

  // Cek apakah CSV punya kolom Cluster bawaan
  const hasClusterCol = parsed.headers.some((h) => /^(cluster|klaster|kelompok)$/i.test(h));
  const clusterModeGroup = document.getElementById("clusterModeGroup");
  clusterModeGroup.classList.toggle("hidden", !hasClusterCol);
  state.clusterMode = "kmeans";
  document.getElementById("clusterModeSelect").value = "kmeans";
  document.getElementById("kmeansControls").classList.remove("hidden");

  setupPeriodControls(parsed.rows, colInfo);
  setupFeatureCheckboxes(colInfo.defaultFeatures);
  setupScatterSelectors(colInfo.defaultFeatures);

  recomputeAndRender();
}

function setupPeriodControls(rows, colInfo) {
  const periodPanel = document.getElementById("periodPanel");
  const modeSelect = document.getElementById("periodModeSelect");
  const monthGroup = document.getElementById("monthSelectGroup");
  const monthSelect = document.getElementById("monthSelect");

  const years = colInfo.yearCol
    ? Array.from(new Set(rows.map((r) => r[colInfo.yearCol]).filter((y) => y !== ""))).sort()
    : [];

  const periods = colInfo.periodCol
    ? Array.from(new Set(rows.map((r) => String(r[colInfo.periodCol])).filter(Boolean))).sort()
    : [];

  if (years.length <= 1 && periods.length <= 1) {
    periodPanel.classList.add("hidden");
    return;
  }

  periodPanel.classList.remove("hidden");
  let optionsHtml = `<option value="all">Semua Periode (${years[0]}–${years[years.length - 1]})</option>`;
  years.forEach((y) => {
    optionsHtml += `<option value="year:${y}">Tahun ${y}</option>`;
  });
  if (periods.length > 0) {
    optionsHtml += `<option value="month">Pilih Bulan Tertentu</option>`;
  }
  modeSelect.innerHTML = optionsHtml;
  modeSelect.value = "all";
  monthGroup.classList.add("hidden");

  monthSelect.innerHTML = periods.map((p) => `<option value="${p}">${p}</option>`).join("");
}

function setupFeatureCheckboxes(features) {
  const container = document.getElementById("featureCheckboxes");
  container.innerHTML = features
    .map(
      (f) => `
      <label class="checkbox-item">
        <input type="checkbox" value="${f}" checked />
        <span>${prettyCol(f)}</span>
      </label>
    `
    )
    .join("");

  container.querySelectorAll("input[type='checkbox']").forEach((cb) => {
    cb.addEventListener("change", () => {
      const checked = Array.from(container.querySelectorAll("input:checked")).map((el) => el.value);
      if (checked.length === 0) {
        cb.checked = true;
        return;
      }
      state.selectedFeatures = checked;
      setupScatterSelectors(state.selectedFeatures);
      recomputeAndRender();
    });
  });
}

function setupScatterSelectors(features) {
  const xSel = document.getElementById("scatterXSelect");
  const ySel = document.getElementById("scatterYSelect");

  const options = features.map((f) => `<option value="${f}">${prettyCol(f)}</option>`).join("");
  xSel.innerHTML = options;
  ySel.innerHTML = options;

  state.scatterX = features[0];
  state.scatterY = features[features.length > 1 ? features.length - 1 : 0];
  xSel.value = state.scatterX;
  ySel.value = state.scatterY;
}

function buildClusterSummaryTag(centroidOrig, allCentroidsOrig, features) {
  if (!centroidOrig || allCentroidsOrig.length <= 1) return "";
  // Cari fitur paling menonjol (tertinggi/terendah) dibanding rata-rata antar klaster
  const d = features.length;
  const colMeans = new Array(d).fill(0);
  for (let j = 0; j < d; j++) {
    colMeans[j] = allCentroidsOrig.reduce((acc, c) => acc + c[j], 0) / allCentroidsOrig.length;
  }

  let bestIdx = 0;
  let bestRelDiff = -1;
  for (let j = 0; j < d; j++) {
    const denom = Math.abs(colMeans[j]) || 1;
    const rel = Math.abs(centroidOrig[j] - colMeans[j]) / denom;
    if (rel > bestRelDiff) {
      bestRelDiff = rel;
      bestIdx = j;
    }
  }

  const label = prettyCol(features[bestIdx]).split(" (")[0];
  const level = centroidOrig[bestIdx] >= colMeans[bestIdx] ? "Tinggi" : "Rendah";
  return `${label} ${level}: ${formatNum(centroidOrig[bestIdx])}`;
}

function computeYearComparison(featureCols) {
  const map = new Map();
  if (!state.colInfo.yearCol || state.clusterMode === "csv") return map;

  const years = Array.from(
    new Set(state.parsed.rows.map((r) => Number(r[state.colInfo.yearCol])).filter((y) => !Number.isNaN(y)))
  ).sort();

  if (!years.includes(2024) || !years.includes(2025)) return map;

  const agg2024 = aggregateByRegion(state.parsed.rows, {
    ...state.colInfo,
    periodFilter: "year:2024",
    featureCols
  });
  const agg2025 = aggregateByRegion(state.parsed.rows, {
    ...state.colInfo,
    periodFilter: "year:2025",
    featureCols
  });

  if (agg2024.length < 2 || agg2025.length < 2) return map;

  const res24 = runKMeans(
    agg2024.map((r) => featureCols.map((f) => r.features[f])),
    state.k,
    { scaleMode: state.scaleMode, initMethod: state.initMethod, seed: state.seed }
  );
  const res25 = runKMeans(
    agg2025.map((r) => featureCols.map((f) => r.features[f])),
    state.k,
    { scaleMode: state.scaleMode, initMethod: state.initMethod, seed: state.seed }
  );

  const map24 = new Map(agg2024.map((r, i) => [r.region, res24.assignments[i] + 1]));
  const map25 = new Map(agg2025.map((r, i) => [r.region, res25.assignments[i] + 1]));

  for (const reg of map24.keys()) {
    const c24 = map24.get(reg);
    const c25 = map25.get(reg);
    if (c24 !== undefined && c25 !== undefined) {
      map.set(reg, { c24, c25, changed: c24 !== c25 });
    }
  }
  return map;
}

let latestRequestId = 0;

async function tryPythonBackend(featureCols) {
  const payload = {
    k: state.k,
    periodFilter: state.periodFilter,
    features: featureCols,
    scaleMode: state.scaleMode,
    initMethod: state.initMethod,
    seed: state.seed
  };
  if (state.isCustomCsv && state.rawCsvText) {
    payload.csvText = state.rawCsvText;
  }

  const res = await fetch("/api/cluster", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const data = await res.json();
  if (data.error) {
    throw new Error(data.error);
  }
  return data;
}

async function recomputeAndRender() {
  const reqId = ++latestRequestId;
  const featureCols = state.selectedFeatures;
  const aggregated = aggregateByRegion(state.parsed.rows, {
    ...state.colInfo,
    periodFilter: state.periodFilter,
    featureCols
  });

  if (aggregated.length === 0) {
    showUploadError("Tidak ada data wilayah untuk periode yang dipilih.");
    return;
  }
  showUploadError("");

  document.getElementById("datasetStatus").innerHTML = `
    Dataset aktif: <strong>${state.datasetName}</strong> (${aggregated.length} Kab/Kota)
  `;

  const kSlider = document.getElementById("kSlider");
  const maxAllowedK = Math.min(6, aggregated.length);
  kSlider.max = String(maxAllowedK);
  if (state.k > maxAllowedK) {
    state.k = maxAllowedK;
    kSlider.value = String(state.k);
    document.getElementById("kValueBadge").textContent = String(state.k);
  }

  let items = [];
  let centroidsOriginal = [];
  let inertia = 0;
  let silhouette = 0;
  let iterations = 0;
  let elbowPoints = [];
  let yearCompMap = new Map();

  if (state.clusterMode === "csv") {
    state.engineSource = "CSV";
    const rawLabels = Array.from(new Set(aggregated.map((r) => String(r.predefinedCluster ?? "1")))).sort();
    const assignments = aggregated.map((r) => rawLabels.indexOf(String(r.predefinedCluster ?? "1")));
    const kCount = rawLabels.length;
    centroidsOriginal = Array.from({ length: kCount }, (_, c) => {
      const members = aggregated.filter((_, idx) => assignments[idx] === c);
      return featureCols.map(
        (f) => members.reduce((acc, m) => acc + m.features[f], 0) / (members.length || 1)
      );
    });
    state.k = kCount;
    items = aggregated.map((item, idx) => {
      const cIdx = assignments[idx];
      return {
        ...item,
        clusterIndex: cIdx,
        clusterLabel: `Klaster ${cIdx + 1}`,
        distanceToCentroid: 0,
        displayMetrics: featureCols.slice(0, 4).map((f) => ({
          key: f,
          label: prettyCol(f),
          value: item.features[f],
          formatted: formatNum(item.features[f])
        }))
      };
    });
    state.kmeansResult = null;
  } else {
    let usedPython = false;
    try {
      const pyData = await tryPythonBackend(featureCols);
      if (reqId !== latestRequestId) return;

      usedPython = true;
      state.engineSource = "Python";
      centroidsOriginal = pyData.centroidsOriginal;
      inertia = pyData.inertia;
      silhouette = pyData.silhouette;
      iterations = pyData.iterations;
      elbowPoints = pyData.elbowPoints || [];
      state.kmeansResult = { centroidsOriginal };

      if (pyData.yearComparison) {
        Object.entries(pyData.yearComparison).forEach(([reg, info]) => {
          yearCompMap.set(reg, info);
        });
      }

      items = pyData.items.map((item) => ({
        ...item,
        displayMetrics: featureCols.slice(0, 4).map((f) => ({
          key: f,
          label: prettyCol(f),
          value: item.features[f],
          formatted: formatNum(item.features[f])
        }))
      }));
    } catch (_err) {
      if (reqId !== latestRequestId) return;
      usedPython = false;
    }

    if (!usedPython) {
      state.engineSource = "Browser";
      const rawMatrix = aggregated.map((item) => featureCols.map((f) => item.features[f]));
      const km = runKMeans(rawMatrix, state.k, {
        scaleMode: state.scaleMode,
        initMethod: state.initMethod,
        seed: state.seed
      });
      centroidsOriginal = km.centroidsOriginal;
      inertia = km.inertia;
      silhouette = km.silhouette;
      iterations = km.iterations;
      state.kmeansResult = km;

      elbowPoints = computeElbowCurve(rawMatrix, Math.min(6, aggregated.length), {
        scaleMode: state.scaleMode,
        initMethod: state.initMethod,
        seed: state.seed
      });
      yearCompMap = computeYearComparison(featureCols);

      items = aggregated.map((item, idx) => {
        const cIdx = km.assignments[idx];
        const dist = euclideanDistance(km.scaledMatrix[idx], km.centroidsScaled[cIdx]);
        return {
          ...item,
          clusterIndex: cIdx,
          clusterLabel: `Klaster ${cIdx + 1}`,
          distanceToCentroid: dist,
          displayMetrics: featureCols.slice(0, 4).map((f) => ({
            key: f,
            label: prettyCol(f),
            value: item.features[f],
            formatted: formatNum(item.features[f])
          }))
        };
      });
    }
  }

  state.elbowPoints = elbowPoints;
  state.yearComparisonMap = yearCompMap;

  const kEffective = state.clusterMode === "csv" ? centroidsOriginal.length : state.k;
  state.items = items;

  const clusterMetaList = Array.from({ length: kEffective }, (_, cIdx) => {
    const members = items.filter((it) => it.clusterIndex === cIdx);
    const centroidOrig = centroidsOriginal[cIdx] || [];
    return {
      clusterIndex: cIdx,
      label: `Klaster ${cIdx + 1}`,
      count: members.length,
      members,
      centroidOriginal: centroidOrig,
      shortSummary: buildClusterSummaryTag(centroidOrig, centroidsOriginal, featureCols)
    };
  });

  state.clusterMetaList = clusterMetaList;
  if (state.activeClusterFilter !== "all" && Number(state.activeClusterFilter) >= kEffective) {
    state.activeClusterFilter = "all";
  }

  updateHeaderKPIs(kEffective, inertia, silhouette, iterations);
  updateMap(items, clusterMetaList);
  renderFilterPills(clusterMetaList);
  renderClusterCards(clusterMetaList, featureCols);
  renderElbow();
  renderScatter();
  renderTable();
  if (state.selectedRegion) {
    renderRegionDetail(state.selectedRegion);
  }
}

function updateHeaderKPIs(kVal, inertia, silhouette, iterations) {
  document.getElementById("kpiEngine").textContent = state.engineSource;
  document.getElementById("kpiK").textContent = String(kVal);
  document.getElementById("kpiInertia").textContent =
    state.clusterMode === "csv" ? "CSV" : inertia.toFixed(2);
  document.getElementById("kpiSilhouette").textContent =
    state.clusterMode === "csv" ? "-" : silhouette.toFixed(3);

  const summary = document.getElementById("algoSummaryText");
  if (state.clusterMode === "csv") {
    summary.textContent = "Menampilkan label klaster langsung dari kolom CSV yang diunggah.";
  } else {
    summary.textContent = `Engine ${state.engineSource} konvergen dalam ${iterations} iterasi (${state.initMethod.toUpperCase()}, skala ${state.scaleMode}, seed ${state.seed}).`;
  }
}

function updateMap(items, clusterMetaList) {
  const regionMap = new Map();
  items.forEach((item) => {
    if (
      state.activeClusterFilter === "all" ||
      Number(state.activeClusterFilter) === item.clusterIndex
    ) {
      regionMap.set(item.region, item);
    }
  });
  mapView.updateClusters(regionMap, clusterMetaList);
}

function renderFilterPills(clusterMetaList) {
  const container = document.getElementById("clusterFilterPills");
  const allBtn = `
    <button class="filter-pill ${state.activeClusterFilter === "all" ? "active" : ""}" data-filter="all" type="button">
      Semua (${state.items.length})
    </button>
  `;

  const pills = clusterMetaList
    .map((meta) => {
      const palette = CLUSTER_PALETTE[meta.clusterIndex % CLUSTER_PALETTE.length];
      const isActive = String(state.activeClusterFilter) === String(meta.clusterIndex);
      return `
        <button class="filter-pill ${isActive ? "active" : ""}" data-filter="${meta.clusterIndex}" type="button">
          <span class="pill-dot" style="background:${palette.hex}"></span>
          ${meta.label} (${meta.count})
        </button>
      `;
    })
    .join("");

  container.innerHTML = allBtn + pills;
  container.querySelectorAll(".filter-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activeClusterFilter = btn.getAttribute("data-filter");
      renderFilterPills(state.clusterMetaList);
      updateMap(state.items, state.clusterMetaList);
      renderTable();
    });
  });
}

function renderClusterCards(clusterMetaList, featureCols) {
  const grid = document.getElementById("clusterCardsGrid");
  grid.innerHTML = clusterMetaList
    .map((meta) => {
      const palette = CLUSTER_PALETTE[meta.clusterIndex % CLUSTER_PALETTE.length];
      const centroidRows = featureCols
        .map(
          (f, j) => `
          <div class="cluster-centroid-row">
            <span>${prettyCol(f)}</span>
            <strong>${formatNum(meta.centroidOriginal[j])}</strong>
          </div>
        `
        )
        .join("");

      const chips = meta.members
        .map(
          (m) => `
          <button type="button" class="member-chip ${state.selectedRegion === m.region ? "selected" : ""}" data-region="${m.region}">
            ${m.region}
          </button>
        `
        )
        .join("");

      return `
        <article class="cluster-card" style="border-top-color:${palette.hex}">
          <div class="cluster-card-header">
            <span class="cluster-card-title" style="color:${palette.text}">${meta.label}</span>
            <span class="cluster-card-count" style="background:${palette.soft};color:${palette.text}">
              ${meta.count} Kab/Kota
            </span>
          </div>
          <div class="cluster-centroid-list">${centroidRows}</div>
          <div class="member-chips">${chips || "<span class='muted-text'>Tidak ada anggota</span>"}</div>
        </article>
      `;
    })
    .join("");

  grid.querySelectorAll(".member-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      selectRegion(chip.getAttribute("data-region"));
    });
  });
}

function renderElbow() {
  const svg = document.getElementById("elbowChartSvg");
  const hint = document.getElementById("elbowBestHint");
  if (state.clusterMode === "csv" || state.elbowPoints.length === 0) {
    svg.innerHTML = "";
    hint.textContent = "Mode CSV";
    return;
  }

  const candidates = state.elbowPoints.filter((p) => p.k >= 2);
  let best = candidates[0];
  for (const p of candidates) {
    if (p.silhouette > best.silhouette) best = p;
  }
  hint.textContent = best ? `Silhouette tertinggi: k=${best.k} (${best.silhouette.toFixed(3)})` : "";

  renderElbowChart(svg, state.elbowPoints, state.k, (chosenK) => {
    state.k = chosenK;
    document.getElementById("kSlider").value = String(chosenK);
    document.getElementById("kValueBadge").textContent = String(chosenK);
    recomputeAndRender();
  });
}

function renderScatter() {
  const svg = document.getElementById("scatterChartSvg");
  renderScatterPlot(svg, {
    items: state.items,
    xKey: state.scatterX,
    yKey: state.scatterY,
    centroidsOriginal: state.kmeansResult?.centroidsOriginal || [],
    featureCols: state.selectedFeatures,
    selectedRegion: state.selectedRegion,
    onSelectRegion: (reg) => selectRegion(reg)
  });
}

function selectRegion(regionName) {
  state.selectedRegion = regionName;
  mapView.selectRegion(regionName);
  renderRegionDetail(regionName);
  renderClusterCards(state.clusterMetaList, state.selectedFeatures);
  renderScatter();
  renderTable();
}

function renderRegionDetail(regionName) {
  const card = document.getElementById("regionDetailCard");
  const item = state.items.find((it) => it.region === regionName);
  if (!item) {
    card.innerHTML = `
      <div class="detail-empty">
        <h3>${regionName}</h3>
        <p>Wilayah ini tidak memiliki data pada periode terpilih.</p>
      </div>
    `;
    return;
  }

  const palette = CLUSTER_PALETTE[item.clusterIndex % CLUSTER_PALETTE.length];
  const metricRows = state.selectedFeatures
    .map(
      (f) => `
      <div class="detail-metric-row">
        <span>${prettyCol(f)}</span>
        <strong>${formatNum(item.features[f])}</strong>
      </div>
    `
    )
    .join("");

  const comp = state.yearComparisonMap.get(regionName);
  const compHtml = comp
    ? `
      <div class="year-compare-box">
        <div class="year-compare-title">Perbandingan Klaster 2024 vs 2025</div>
        <div>
          2024: <strong>Klaster ${comp.c24}</strong> &rarr; 2025: <strong>Klaster ${comp.c25}</strong>
          <span class="shift-badge ${comp.changed ? "shift-changed" : "shift-same"}" style="margin-left:6px">
            ${comp.changed ? "Berubah" : "Tetap"}
          </span>
        </div>
      </div>
    `
    : "";

  card.innerHTML = `
    <h3 class="detail-title">${item.region}</h3>
    <div class="detail-cluster-badge" style="background:${palette.soft};color:${palette.text}">
      <span class="tt-dot" style="background:${palette.hex}"></span>
      ${item.clusterLabel}
    </div>
    <div class="detail-metrics">
      ${metricRows}
      <div class="detail-metric-row">
        <span>Observasi teragregasi</span>
        <strong>${item.rowCount} baris</strong>
      </div>
      ${
        state.clusterMode === "kmeans"
          ? `<div class="detail-metric-row">
              <span>Jarak ke Centroid</span>
              <strong>${item.distanceToCentroid.toFixed(3)}</strong>
            </div>`
          : ""
      }
    </div>
    ${compHtml}
  `;
}

function renderTable() {
  const thead = document.getElementById("regionTableHead");
  const tbody = document.getElementById("regionTableBody");
  const hasComp = state.yearComparisonMap.size > 0;
  const features = state.selectedFeatures;

  const cols = [
    { key: "region", label: "Kabupaten / Kota" },
    { key: "clusterIndex", label: "Klaster" },
    ...features.map((f) => ({ key: `feat:${f}`, label: prettyCol(f) })),
    ...(state.clusterMode === "kmeans" ? [{ key: "distanceToCentroid", label: "Jarak Centroid" }] : []),
    ...(hasComp ? [{ key: "yearComp", label: "2024 → 2025" }] : [])
  ];

  thead.innerHTML = `
    <tr>
      ${cols
        .map((c) => {
          const arrow =
            state.sortBy === c.key ? (state.sortDir === "asc" ? " ▲" : " ▼") : "";
          return `<th data-sort="${c.key}">${c.label}${arrow}</th>`;
        })
        .join("")}
    </tr>
  `;

  thead.querySelectorAll("th").forEach((th) => {
    th.addEventListener("click", () => {
      const key = th.getAttribute("data-sort");
      if (state.sortBy === key) {
        state.sortDir = state.sortDir === "asc" ? "desc" : "asc";
      } else {
        state.sortBy = key;
        state.sortDir = "asc";
      }
      renderTable();
    });
  });

  let rows = state.items.filter((item) => {
    if (
      state.activeClusterFilter !== "all" &&
      item.clusterIndex !== Number(state.activeClusterFilter)
    ) {
      return false;
    }
    if (state.searchQuery && !item.region.toLowerCase().includes(state.searchQuery)) {
      return false;
    }
    return true;
  });

  rows.sort((a, b) => {
    const dir = state.sortDir === "asc" ? 1 : -1;
    if (state.sortBy === "region") return a.region.localeCompare(b.region, "id") * dir;
    if (state.sortBy === "clusterIndex") return (a.clusterIndex - b.clusterIndex) * dir;
    if (state.sortBy === "distanceToCentroid")
      return (a.distanceToCentroid - b.distanceToCentroid) * dir;
    if (state.sortBy.startsWith("feat:")) {
      const f = state.sortBy.slice(5);
      return (a.features[f] - b.features[f]) * dir;
    }
    if (state.sortBy === "yearComp") {
      const ca = state.yearComparisonMap.get(a.region)?.changed ? 1 : 0;
      const cb = state.yearComparisonMap.get(b.region)?.changed ? 1 : 0;
      return (ca - cb) * dir;
    }
    return 0;
  });

  tbody.innerHTML = rows
    .map((item) => {
      const palette = CLUSTER_PALETTE[item.clusterIndex % CLUSTER_PALETTE.length];
      const isSelected = state.selectedRegion === item.region;
      const featCells = features.map((f) => `<td>${formatNum(item.features[f])}</td>`).join("");
      const distCell =
        state.clusterMode === "kmeans" ? `<td>${item.distanceToCentroid.toFixed(3)}</td>` : "";
      const comp = state.yearComparisonMap.get(item.region);
      const compCell = hasComp
        ? `<td>${
            comp
              ? `<span class="shift-badge ${comp.changed ? "shift-changed" : "shift-same"}">C${comp.c24} &rarr; C${comp.c25}</span>`
              : "-"
          }</td>`
        : "";

      return `
        <tr class="${isSelected ? "selected-row" : ""}" data-region="${item.region}">
          <td><strong>${item.region}</strong></td>
          <td>
            <span class="table-cluster-pill" style="background:${palette.soft};color:${palette.text}">
              <span class="tt-dot" style="background:${palette.hex}"></span>
              ${item.clusterLabel}
            </span>
          </td>
          ${featCells}
          ${distCell}
          ${compCell}
        </tr>
      `;
    })
    .join("");

  tbody.querySelectorAll("tr").forEach((tr) => {
    tr.addEventListener("click", () => {
      selectRegion(tr.getAttribute("data-region"));
    });
  });
}

function exportResultsToCsv() {
  if (!state.items || state.items.length === 0) return;
  const headers = ["Kabupaten_Kota", "Klaster", "Warna_Hex", ...state.selectedFeatures];
  if (state.clusterMode === "kmeans") headers.push("Jarak_Ke_Centroid");

  const lines = [headers.join(",")];
  for (const item of state.items) {
    const palette = CLUSTER_PALETTE[item.clusterIndex % CLUSTER_PALETTE.length];
    const row = [
      `"${item.region}"`,
      `"${item.clusterLabel}"`,
      palette.hex,
      ...state.selectedFeatures.map((f) => item.features[f].toFixed(4))
    ];
    if (state.clusterMode === "kmeans") row.push(item.distanceToCentroid.toFixed(4));
    lines.push(row.join(","));
  }

  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `hasil_clustering_lampung_k${state.k}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

bootstrap();
