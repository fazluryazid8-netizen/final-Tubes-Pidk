# Peta Klaster Kabupaten/Kota Provinsi Lampung (K-Means Clustering)

Aplikasi web interaktif untuk mengelompokkan 15 Kabupaten/Kota di Provinsi Lampung menggunakan algoritma **K-Means Clustering (Python murni)** dan menampilkannya pada peta poligon wilayah berwarna.

## Fitur Utama
- **Peta Choropleth Interaktif (15 Kabupaten/Kota Provinsi Lampung)** dengan pewarnaan otomatis sesuai klaster, label wilayah, tooltip metrik, dan filter periode (`2024–2025`, `2024`, `2025`, atau per bulan `YYYY-MM`).
- **Implementasi K-Means Murni di Python** (`python/kmeans_lampung.py`, tanpa library *black-box*):
  - Penskalaan fitur: `Z-Score`, `Min-Max (0–1)`, atau tanpa normalisasi.
  - Inisialisasi centroid: `K-Means++` dan `Random (Seed)`.
  - Evaluasi kuantitatif: **Inertia $J(k)$**, **Kurva Elbow ($k=1..6$)**, **Silhouette Score**, profil centroid tiap klaster, serta perbandingan pergeseran klaster **2024 vs 2025**.
- **Unggah Dataset CSV Sendiri** (otomatis mendeteksi nama Kabupaten/Kota seperti `Kab. Lampung Selatan`, `Kota Bandar Lampung`, dll.) dan **Unduh Hasil CSV**.
- **Unit Test Kasus Normal & Kondisi Batas** (`python/test_kmeans.py`).

## Cara Menjalankan

### 1. Mode Streamlit (Rekomendasi Python)
```bash
pip install -r requirements.txt
streamlit run streamlit_app.py
```

### 2. Mode Web Server Python + Leaflet (Tanpa Dependensi Eksternal)
```bash
python server.py
```
Lalu buka `http://127.0.0.1:8765`.

### 3. Menjalankan CLI & Unit Test Python
```bash
python python/kmeans_lampung.py
python python/test_kmeans.py
```

## Deploy ke Internet
- **Streamlit Community Cloud**: Upload repo ini ke GitHub, buka `https://share.streamlit.io`, pilih `streamlit_app.py`.
- **Vercel (Python Serverless + Leaflet)**: Hubungkan repo GitHub ke Vercel (`api/cluster.py` & `vercel.json` sudah tersedia).
- **GitHub Pages (Mode Statis)**: Aktifkan GitHub Pages pada branch `main` (`.nojekyll` sudah tersedia).

## Analisis Kompleksitas Algoritma
Pada komponen `assign_clusters` di `python/kmeans_lampung.py`, setiap $n$ wilayah dibandingkan dengan $k$ centroid berdimensi $d$:
- $T_{\text{assign}}(n) = c_1 \cdot n \cdot k \cdot d + c_2 \cdot n \implies O(n \cdot k \cdot d)$ per iterasi.
- Untuk $t$ iterasi pada `run_kmeans`: $O(t \cdot n \cdot k \cdot d)$.
