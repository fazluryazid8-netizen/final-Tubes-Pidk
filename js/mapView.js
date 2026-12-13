/**
 * mapView.js
 * Pengelola peta interaktif Provinsi Lampung menggunakan Leaflet + GeoJSON.
 * Mewarnai setiap poligon Kabupaten/Kota sesuai hasil clustering dan menyinkronkan
 * interaksi klik/hover dengan panel detail.
 */

export const CLUSTER_PALETTE = [
  { name: "Klaster 1", hex: "#2563eb", soft: "#dbeafe", text: "#1e40af" }, // Biru
  { name: "Klaster 2", hex: "#16a34a", soft: "#dcfce7", text: "#166534" }, // Hijau
  { name: "Klaster 3", hex: "#ea580c", soft: "#ffedd5", text: "#9a3412" }, // Oranye
  { name: "Klaster 4", hex: "#9333ea", soft: "#f3e8ff", text: "#6b21a8" }, // Ungu
  { name: "Klaster 5", hex: "#dc2626", soft: "#fee2e2", text: "#991b1b" }, // Merah
  { name: "Klaster 6", hex: "#0891b2", soft: "#cffafe", text: "#155e75" }  // Cyan
];

// Penyesuaian titik label agar semua 15 Kabupaten/Kota terbaca rapi tanpa bertumpuk
const LABEL_OFFSET_OVERRIDES = {
  "Bandar Lampung": [-5.41, 105.31],
  "Metro": [-5.115, 105.28],
  "Pringsewu": [-5.33, 104.95],
  "Pesawaran": [-5.54, 105.05],
  "Tanggamus": [-5.42, 104.63],
  "Lampung Selatan": [-5.71, 105.59],
  "Lampung Timur": [-5.06, 105.73],
  "Lampung Tengah": [-4.83, 105.33],
  "Lampung Utara": [-4.77, 104.77],
  "Way Kanan": [-4.45, 104.53],
  "Tulang Bawang Barat": [-4.47, 105.07],
  "Tulang Bawang": [-4.33, 105.58],
  "Mesuji": [-3.95, 105.38],
  "Lampung Barat": [-5.02, 104.10],
  "Pesisir Barat": [-5.34, 104.06]
};

export class LampungMapView {
  constructor(containerId, { onSelectRegion } = {}) {
    this.containerId = containerId;
    this.onSelectRegion = onSelectRegion || (() => {});
    this.map = null;
    this.geoJsonLayer = null;
    this.labelLayer = null;
    this.tileLayer = null;
    this.legendControl = null;
    this.geojsonData = null;
    this.regionResults = new Map();
    this.selectedRegion = null;
    this.showLabels = true;
    this.showBasemap = true;
    this.featureLayers = new Map();
  }

  init(geojsonData) {
    this.geojsonData = geojsonData;

    this.map = L.map(this.containerId, {
      center: [-4.95, 104.85],
      zoom: 8,
      minZoom: 7,
      maxZoom: 12,
      zoomControl: true
    });

    // Pane khusus label di atas poligon (400) tapi di bawah tooltip (650)
    this.map.createPane("regionLabelsPane");
    this.map.getPane("regionLabelsPane").style.zIndex = "450";
    this.map.getPane("regionLabelsPane").style.pointerEvents = "none";

    // Basemap Esri World Light Gray (bersih tanpa watermark API key)
    this.tileLayer = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
      {
        attribution: "Tiles &copy; Esri",
        maxZoom: 16
      }
    );
    if (this.showBasemap) {
      this.tileLayer.addTo(this.map);
    }

    this.labelLayer = L.layerGroup().addTo(this.map);

    this.geoJsonLayer = L.geoJSON(this.geojsonData, {
      style: (feature) => this.getFeatureStyle(feature),
      onEachFeature: (feature, layer) => this.bindFeatureEvents(feature, layer)
    }).addTo(this.map);

    this.map.fitBounds(this.geoJsonLayer.getBounds(), { padding: [18, 18] });
    this.initLegendControl();
    this.renderLabels();
  }

  initLegendControl() {
    this.legendControl = L.control({ position: "bottomleft" });
    this.legendControl.onAdd = () => {
      const div = L.DomUtil.create("div", "map-legend-card");
      div.innerHTML = `<div class="map-legend-title">Legenda Klaster</div><div id="mapLegendItems"></div>`;
      return div;
    };
    this.legendControl.addTo(this.map);
  }

  getFeatureStyle(feature) {
    const name = feature?.properties?.kabkot;
    if (name === "Danau") {
      return {
        fillColor: "#bae6fd",
        fillOpacity: 0.75,
        color: "#0284c7",
        weight: 1,
        dashArray: "3,3"
      };
    }

    const info = this.regionResults.get(name);
    const isSelected = this.selectedRegion === name;

    if (!info) {
      return {
        fillColor: "#cbd5e1",
        fillOpacity: 0.55,
        color: "#475569",
        weight: isSelected ? 3 : 1.2
      };
    }

    const palette = CLUSTER_PALETTE[info.clusterIndex % CLUSTER_PALETTE.length];
    return {
      fillColor: palette.hex,
      fillOpacity: isSelected ? 0.92 : 0.76,
      color: isSelected ? "#0f172a" : "#ffffff",
      weight: isSelected ? 3.2 : 1.6
    };
  }

  bindFeatureEvents(feature, layer) {
    const name = feature?.properties?.kabkot;
    if (!name || name === "Danau") {
      layer.bindTooltip("Danau Ranau (Perairan)", { sticky: true, className: "custom-tooltip" });
      return;
    }

    this.featureLayers.set(name, layer);

    layer.on({
      mouseover: (e) => {
        const target = e.target;
        target.setStyle({
          weight: 2.8,
          color: "#0f172a",
          fillOpacity: 0.92
        });
        target.bringToFront();
      },
      mouseout: (e) => {
        this.geoJsonLayer.resetStyle(e.target);
        if (this.selectedRegion && this.featureLayers.has(this.selectedRegion)) {
          this.featureLayers.get(this.selectedRegion).bringToFront();
        }
      },
      click: () => {
        this.selectRegion(name);
        this.onSelectRegion(name);
      }
    });
  }

  updateClusters(regionResultsMap, clusterMetaList) {
    this.regionResults = regionResultsMap;

    if (this.geoJsonLayer) {
      this.geoJsonLayer.setStyle((feature) => this.getFeatureStyle(feature));

      for (const [name, layer] of this.featureLayers.entries()) {
        const info = this.regionResults.get(name);
        if (!info) {
          layer.bindTooltip(`<strong>${name}</strong><br/>Tidak ada data`, {
            sticky: true,
            className: "custom-tooltip"
          });
          continue;
        }
        const palette = CLUSTER_PALETTE[info.clusterIndex % CLUSTER_PALETTE.length];
        const metricLines = info.displayMetrics
          .map((m) => `<div class="tt-row"><span>${m.label}</span><b>${m.formatted}</b></div>`)
          .join("");

        const html = `
          <div class="tt-card">
            <div class="tt-header">
              <span class="tt-dot" style="background:${palette.hex}"></span>
              <strong>${name}</strong>
            </div>
            <div class="tt-badge" style="background:${palette.soft};color:${palette.text}">
              ${info.clusterLabel}
            </div>
            <div class="tt-metrics">${metricLines}</div>
          </div>
        `;
        layer.bindTooltip(html, { sticky: true, className: "custom-tooltip", direction: "top" });
      }
    }

    this.updateLegend(clusterMetaList);
    this.renderLabels();
  }

  updateLegend(clusterMetaList) {
    const container = document.getElementById("mapLegendItems");
    if (!container) return;

    container.innerHTML = clusterMetaList
      .map((meta) => {
        const palette = CLUSTER_PALETTE[meta.clusterIndex % CLUSTER_PALETTE.length];
        return `
          <div class="legend-item">
            <span class="legend-swatch" style="background:${palette.hex}"></span>
            <div class="legend-text">
              <div class="legend-name">${meta.label} <span class="legend-count">(${meta.count})</span></div>
              <div class="legend-sub">${meta.shortSummary}</div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  renderLabels() {
    if (!this.labelLayer) return;
    this.labelLayer.clearLayers();
    if (!this.showLabels || !this.geojsonData) return;

    for (const [name, layer] of this.featureLayers.entries()) {
      const center = LABEL_OFFSET_OVERRIDES[name]
        ? L.latLng(LABEL_OFFSET_OVERRIDES[name][0], LABEL_OFFSET_OVERRIDES[name][1])
        : layer.getBounds().getCenter();

      const info = this.regionResults.get(name);
      const badge = info ? `C${info.clusterIndex + 1}` : "-";
      const shortName = name
        .replace("Lampung ", "Lamp. ")
        .replace("Tulang Bawang Barat", "Tubaba")
        .replace("Tulang Bawang", "Tuba")
        .replace("Bandar Lampung", "B. Lampung");

      const icon = L.divIcon({
        className: "region-map-label",
        html: `<span>${shortName} <b>${badge}</b></span>`,
        iconSize: [100, 18],
        iconAnchor: [50, 9]
      });

      L.marker(center, { icon, interactive: false, pane: "regionLabelsPane" }).addTo(this.labelLayer);
    }
  }

  selectRegion(regionName) {
    this.selectedRegion = regionName;
    if (this.geoJsonLayer) {
      this.geoJsonLayer.setStyle((feature) => this.getFeatureStyle(feature));
      const layer = this.featureLayers.get(regionName);
      if (layer) {
        layer.bringToFront();
      }
    }
  }

  toggleLabels(visible) {
    this.showLabels = visible;
    this.renderLabels();
  }

  toggleBasemap(visible) {
    this.showBasemap = visible;
    if (!this.map || !this.tileLayer) return;
    if (visible && !this.map.hasLayer(this.tileLayer)) {
      this.tileLayer.addTo(this.map);
    } else if (!visible && this.map.hasLayer(this.tileLayer)) {
      this.map.removeLayer(this.tileLayer);
    }
  }

  resetZoom() {
    if (this.map && this.geoJsonLayer) {
      this.map.fitBounds(this.geoJsonLayer.getBounds(), { padding: [18, 18] });
    }
  }
}
