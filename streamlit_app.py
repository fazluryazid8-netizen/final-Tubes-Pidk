"""
streamlit_app.py
Aplikasi web Streamlit untuk memetakan klaster Kabupaten/Kota Provinsi Lampung
menggunakan algoritma K-Means murni pada `python/kmeans_lampung.py`.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import folium
import pandas as pd
import plotly.graph_objects as go
import streamlit as st
import streamlit.components.v1 as components
from folium.features import DivIcon

ROOT_DIR = Path(__file__).resolve().parent
PYTHON_DIR = ROOT_DIR / "python"
if str(PYTHON_DIR) not in sys.path:
    sys.path.insert(0, str(PYTHON_DIR))

from kmeans_lampung import (  # noqa: E402
    cluster_csv_payload,
    detect_columns,
    parse_csv_text,
)

CLUSTER_COLORS = [
    {"name": "Klaster 1", "hex": "#2563eb", "soft": "#dbeafe"},
    {"name": "Klaster 2", "hex": "#16a34a", "soft": "#dcfce7"},
    {"name": "Klaster 3", "hex": "#ea580c", "soft": "#ffedd5"},
    {"name": "Klaster 4", "hex": "#9333ea", "soft": "#f3e8ff"},
    {"name": "Klaster 5", "hex": "#dc2626", "soft": "#fee2e2"},
    {"name": "Klaster 6", "hex": "#0891b2", "soft": "#cffafe"},
]

FRIENDLY_LABELS = {
    "Total_Curah_Hujan_mm": "Curah Hujan (mm/bln)",
    "Rata_Rata_Curah_Hujan_Harian_mm": "Hujan Harian (mm/hr)",
    "Rata_Rata_Kelembapan_Persen": "Kelembapan (%)",
    "Rata_Rata_Suhu_Celcius": "Suhu (°C)",
}

LABEL_COORDS = {
    "Bandar Lampung": (-5.41, 105.31),
    "Metro": (-5.115, 105.28),
    "Pringsewu": (-5.33, 104.95),
    "Pesawaran": (-5.54, 105.05),
    "Tanggamus": (-5.42, 104.63),
    "Lampung Selatan": (-5.71, 105.59),
    "Lampung Timur": (-5.06, 105.73),
    "Lampung Tengah": (-4.83, 105.33),
    "Lampung Utara": (-4.77, 104.77),
    "Way Kanan": (-4.45, 104.53),
    "Tulang Bawang Barat": (-4.47, 105.07),
    "Tulang Bawang": (-4.33, 105.58),
    "Mesuji": (-3.95, 105.38),
    "Lampung Barat": (-5.02, 104.10),
    "Pesisir Barat": (-5.34, 104.06),
}


def pretty_col(col: str) -> str:
    return FRIENDLY_LABELS.get(col, col.replace("_", " "))


def short_region_name(name: str) -> str:
    return (
        name.replace("Lampung ", "Lamp. ")
        .replace("Tulang Bawang Barat", "Tubaba")
        .replace("Tulang Bawang", "Tuba")
        .replace("Bandar Lampung", "B. Lampung")
    )


@st.cache_data
def load_geojson() -> dict:
    path = ROOT_DIR / "data" / "lampung-kabkot.geojson"
    return json.loads(path.read_text(encoding="utf-8"))


@st.cache_data
def load_default_csv() -> str:
    path = ROOT_DIR / "data" / "lampung_climate.csv"
    return path.read_text(encoding="utf-8")


def build_lampung_map(
    geojson: dict,
    region_lookup: dict[str, dict],
    selected_features: list[str],
    show_labels: bool,
) -> folium.Map:
    m = folium.Map(
        location=[-4.92, 104.88],
        zoom_start=8,
        tiles="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
        attr="Tiles &copy; Esri",
        control_scale=True,
    )
    m.fit_bounds([[-5.92, 103.55], [-3.72, 105.92]])

    enriched_geojson = {"type": "FeatureCollection", "features": []}
    for feat in geojson["features"]:
        props = dict(feat.get("properties", {}))
        kabkot = props.get("kabkot", "")
        info = region_lookup.get(kabkot)
        if kabkot == "Danau":
            props["klaster"] = "Danau Ranau (Perairan)"
            props["warna"] = "#bae6fd"
            props["ringkasan"] = "Perairan"
        elif info:
            c_idx = info["clusterIndex"]
            palette = CLUSTER_COLORS[c_idx % len(CLUSTER_COLORS)]
            props["klaster"] = info["clusterLabel"]
            props["warna"] = palette["hex"]
            props["ringkasan"] = " | ".join(
                f"{pretty_col(f)}: {info['features'][f]:.2f}" for f in selected_features[:3]
            )
        else:
            props["klaster"] = "Tidak ada data"
            props["warna"] = "#cbd5e1"
            props["ringkasan"] = "-"

        enriched_geojson["features"].append(
            {"type": "Feature", "properties": props, "geometry": feat["geometry"]}
        )

    def style_fn(feature: dict) -> dict:
        props = feature["properties"]
        if props.get("kabkot") == "Danau":
            return {
                "fillColor": "#bae6fd",
                "fillOpacity": 0.75,
                "color": "#0284c7",
                "weight": 1,
                "dashArray": "3,3",
            }
        return {
            "fillColor": props.get("warna", "#cbd5e1"),
            "fillOpacity": 0.78,
            "color": "#ffffff",
            "weight": 1.8,
        }

    def highlight_fn(feature: dict) -> dict:
        if feature["properties"].get("kabkot") == "Danau":
            return {"weight": 1.5, "color": "#0284c7"}
        return {"weight": 3, "color": "#0f172a", "fillOpacity": 0.92}

    folium.GeoJson(
        enriched_geojson,
        name="Klaster Lampung",
        style_function=style_fn,
        highlight_function=highlight_fn,
        tooltip=folium.GeoJsonTooltip(
            fields=["kabkot", "klaster", "ringkasan"],
            aliases=["Wilayah:", "Klaster:", "Indikator:"],
            localize=True,
            sticky=True,
        ),
    ).add_to(m)

    if show_labels:
        for reg_name, coords in LABEL_COORDS.items():
            info = region_lookup.get(reg_name)
            badge = f"C{info['clusterIndex'] + 1}" if info else "-"
            html = (
                f'<div style="pointer-events:none;font-size:10px;font-weight:600;color:#0f172a;'
                f"background:rgba(255,255,255,0.92);padding:1px 5px;border-radius:4px;"
                f'border:1px solid rgba(15,23,42,0.22);white-space:nowrap;display:inline-block;'
                f'box-shadow:0 1px 2px rgba(0,0,0,0.1);">'
                f'{short_region_name(reg_name)} <span style="color:#1d4ed8;font-weight:700;">{badge}</span></div>'
            )
            folium.Marker(
                location=list(coords),
                icon=DivIcon(icon_size=(100, 18), icon_anchor=(50, 9), html=html),
            ).add_to(m)

    # Hilangkan bingkai kotak default Leaflet div-icon dan pastikan label tidak menutupi tooltip
    m.get_root().header.add_child(
        folium.Element(
            "<style>.leaflet-div-icon{background:transparent!important;border:none!important;}"
            ".leaflet-marker-pane{z-index:450!important;pointer-events:none!important;}"
            ".leaflet-tooltip-pane{z-index:650!important;}</style>"
        )
    )

    return m


def main() -> None:
    st.set_page_config(
        page_title="Peta Klaster Kabupaten/Kota Provinsi Lampung",
        page_icon="🗺️",
        layout="wide",
    )

    st.title("Peta Klaster Kabupaten/Kota Provinsi Lampung")
    st.caption(
        "Pemetaan spasial 15 Kabupaten/Kota berbasis algoritma K-Means Clustering (Python murni)"
    )

    geojson = load_geojson()

    with st.sidebar:
        st.header("1. Sumber Data")
        uploaded = st.file_uploader("Unggah CSV Sendiri (opsional)", type=["csv"])
        if uploaded is not None:
            csv_text = uploaded.getvalue().decode("utf-8", errors="replace")
            dataset_name = uploaded.name
        else:
            csv_text = load_default_csv()
            dataset_name = "lampung_climate.csv"
        st.info(f"Dataset aktif: **{dataset_name}**")

        headers, rows = parse_csv_text(csv_text)
        col_info = detect_columns(headers, rows)

        st.header("2. Filter Periode")
        years = sorted(
            {
                int(r[col_info["year_col"]])
                for r in rows
                if col_info["year_col"] and isinstance(r.get(col_info["year_col"]), (int, float))
            }
        )
        periods = sorted(
            {
                str(r[col_info["period_col"]])
                for r in rows
                if col_info["period_col"] and r.get(col_info["period_col"])
            }
        )

        period_options = ["Semua Periode"]
        if years:
            period_options.extend([f"Tahun {y}" for y in years])
        if periods:
            period_options.append("Pilih Bulan Tertentu")

        period_choice = st.selectbox("Rentang Waktu", period_options, index=0)
        period_filter = "all"
        if period_choice.startswith("Tahun "):
            period_filter = f"year:{period_choice.split()[1]}"
        elif period_choice == "Pilih Bulan Tertentu" and periods:
            selected_month = st.selectbox("Bulan", periods, index=0)
            period_filter = f"period:{selected_month}"

        st.header("3. Parameter K-Means")
        k_val = st.slider("Jumlah Klaster (k)", min_value=2, max_value=6, value=3, step=1)
        available_features = col_info["default_features"]
        selected_features = st.multiselect(
            "Fitur Numerik",
            options=available_features,
            default=available_features,
            format_func=pretty_col,
        )
        if not selected_features:
            st.warning("Pilih minimal 1 fitur numerik.")
            st.stop()

        scale_mode = st.selectbox(
            "Normalisasi Fitur",
            options=["zscore", "minmax", "none"],
            format_func=lambda x: {
                "zscore": "Z-Score Standardization",
                "minmax": "Min-Max (0–1)",
                "none": "Tanpa Normalisasi",
            }[x],
        )
        init_method = st.selectbox(
            "Inisialisasi Centroid",
            options=["kmeans++", "random"],
            format_func=lambda x: "K-Means++" if x == "kmeans++" else "Acak (Seed)",
        )
        seed_val = int(st.number_input("Random Seed", min_value=1, max_value=99999, value=42))
        show_labels = st.checkbox("Tampilkan Label Wilayah di Peta", value=True)

    result = cluster_csv_payload(
        csv_text,
        k=k_val,
        period_filter=period_filter,
        feature_cols=selected_features,
        scale_mode=scale_mode,
        init_method=init_method,
        seed=seed_val,
    )

    items = result["items"]
    region_lookup = {item["region"]: item for item in items}

    # KPI Ringkas
    kpi1, kpi2, kpi3, kpi4 = st.columns(4)
    kpi1.metric("Engine", "Python (Streamlit)")
    kpi2.metric("Jumlah Klaster (k)", str(result["k"]))
    kpi3.metric("Inertia J(k)", f"{result['inertia']:.2f}")
    kpi4.metric("Silhouette Score", f"{result['silhouette']:.3f}")

    # Peta & Legenda
    map_col, leg_col = st.columns([3, 1], gap="medium")
    with map_col:
        st.subheader("Peta Sebaran Klaster Provinsi Lampung")
        lampung_map = build_lampung_map(geojson, region_lookup, selected_features, show_labels)
        components.html(lampung_map.get_root().render(), height=540)

    with leg_col:
        st.subheader("Legenda & Anggota")
        for c_idx in range(result["k"]):
            palette = CLUSTER_COLORS[c_idx % len(CLUSTER_COLORS)]
            members = [it["region"] for it in items if it["clusterIndex"] == c_idx]
            centroid = result["centroidsOriginal"][c_idx]
            centroid_text = "<br/>".join(
                f"<span style='color:#475569'>{pretty_col(f)}:</span> <b>{centroid[j]:.2f}</b>"
                for j, f in enumerate(selected_features)
            )
            st.markdown(
                f"""
                <div style="border:1px solid #e2e8f0;border-left:6px solid {palette['hex']};
                border-radius:8px;padding:10px 12px;margin-bottom:10px;background:#f8fafc;">
                  <div style="font-weight:700;color:#0f172a;margin-bottom:4px;">
                    Klaster {c_idx + 1} ({len(members)} Kab/Kota)
                  </div>
                  <div style="font-size:12px;margin-bottom:6px;">{centroid_text}</div>
                  <div style="font-size:12px;color:#334155;"><b>Wilayah:</b> {', '.join(members) if members else '-'}</div>
                </div>
                """,
                unsafe_allow_html=True,
            )

    # Grafik Evaluasi
    chart1, chart2 = st.columns(2, gap="medium")
    with chart1:
        st.subheader("Evaluasi Jumlah Klaster (Kurva Elbow)")
        elbow_pts = result["elbowPoints"]
        fig_elbow = go.Figure()
        fig_elbow.add_trace(
            go.Scatter(
                x=[p["k"] for p in elbow_pts],
                y=[p["inertia"] for p in elbow_pts],
                mode="lines+markers",
                line={"color": "#2563eb", "width": 2.5},
                marker={"size": 9},
                name="Inertia J(k)",
            )
        )
        active_pt = next((p for p in elbow_pts if p["k"] == result["k"]), None)
        if active_pt:
            fig_elbow.add_trace(
                go.Scatter(
                    x=[active_pt["k"]],
                    y=[active_pt["inertia"]],
                    mode="markers",
                    marker={"size": 14, "color": "#ea580c"},
                    name=f"k terpilih ({result['k']})",
                )
            )
        fig_elbow.update_layout(
            xaxis_title="Jumlah Klaster (k)",
            yaxis_title="Inertia J(k)",
            height=340,
            margin={"l": 20, "r": 20, "t": 20, "b": 30},
        )
        st.plotly_chart(fig_elbow, width="stretch")

    with chart2:
        st.subheader("Sebaran 2D Kabupaten/Kota & Centroid")
        ax_col1, ax_col2 = st.columns(2)
        x_feat = ax_col1.selectbox("Sumbu X", selected_features, index=0, format_func=pretty_col)
        y_feat = ax_col2.selectbox(
            "Sumbu Y",
            selected_features,
            index=len(selected_features) - 1,
            format_func=pretty_col,
        )

        fig_scatter = go.Figure()
        for c_idx in range(result["k"]):
            palette = CLUSTER_COLORS[c_idx % len(CLUSTER_COLORS)]
            c_items = [it for it in items if it["clusterIndex"] == c_idx]
            fig_scatter.add_trace(
                go.Scatter(
                    x=[it["features"][x_feat] for it in c_items],
                    y=[it["features"][y_feat] for it in c_items],
                    mode="markers+text",
                    text=[short_region_name(it["region"]) for it in c_items],
                    textposition="top center",
                    marker={"size": 10, "color": palette["hex"]},
                    name=f"Klaster {c_idx + 1}",
                )
            )
        fig_scatter.update_layout(
            xaxis_title=pretty_col(x_feat),
            yaxis_title=pretty_col(y_feat),
            height=300,
            margin={"l": 20, "r": 20, "t": 10, "b": 30},
        )
        st.plotly_chart(fig_scatter, width="stretch")

    # Tabel Lengkap
    st.subheader("Tabel Lengkap Kabupaten/Kota & Perbandingan Tahun")
    year_comp = result.get("yearComparison", {})
    table_rows = []
    for it in items:
        c_idx = it["clusterIndex"]
        palette = CLUSTER_COLORS[c_idx % len(CLUSTER_COLORS)]
        row_data = {
            "Kabupaten/Kota": it["region"],
            "Klaster": it["clusterLabel"],
            "Warna Hex": palette["hex"],
        }
        for f in selected_features:
            row_data[pretty_col(f)] = round(it["features"][f], 2)
        row_data["Jarak ke Centroid"] = round(it["distanceToCentroid"], 3)
        if it["region"] in year_comp:
            comp = year_comp[it["region"]]
            status = "Berubah" if comp["changed"] else "Tetap"
            row_data["2024 → 2025"] = f"C{comp['c24']} → C{comp['c25']} ({status})"
        table_rows.append(row_data)

    df_out = pd.DataFrame(table_rows)
    st.dataframe(df_out, width="stretch", hide_index=True)

    csv_bytes = df_out.to_csv(index=False).encode("utf-8")
    st.download_button(
        label="Unduh Hasil Clustering (CSV)",
        data=csv_bytes,
        file_name=f"hasil_clustering_lampung_k{result['k']}.csv",
        mime="text/csv",
    )


if __name__ == "__main__":
    main()
