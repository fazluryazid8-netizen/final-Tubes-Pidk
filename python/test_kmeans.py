"""
test_kmeans.py
Pengujian unit untuk modul python/kmeans_lampung.py:
- Kasus normal (dataset iklim Provinsi Lampung, k=3, k=4, filter tahunan)
- Kondisi batas / edge case (k=1, k > n, varians nol/fitur identik, normalisasi nama wilayah, input kosong)
"""

import unittest
from pathlib import Path

from kmeans_lampung import (
    cluster_csv_payload,
    normalize_region_name,
    run_kmeans,
    scale_features,
)


class TestKMeansLampung(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        root = Path(__file__).resolve().parent.parent
        cls.csv_text = (root / "data" / "lampung_climate.csv").read_text(encoding="utf-8")

    def test_normal_lampung_15_regions_k3(self):
        """Kasus normal: seluruh 15 Kabupaten/Kota terpetakan ke 3 klaster dan konvergen."""
        res = cluster_csv_payload(self.csv_text, k=3, period_filter="all")
        self.assertEqual(res["engine"], "python")
        self.assertEqual(len(res["items"]), 15)
        self.assertTrue(res["converged"])
        self.assertGreater(res["inertia"], 0.0)
        self.assertEqual(len(res["elbowPoints"]), 6)

    def test_normal_yearly_comparison(self):
        """Kasus normal: perbandingan klaster tahun 2024 vs 2025 tersedia untuk 15 wilayah."""
        res = cluster_csv_payload(self.csv_text, k=4, period_filter="year:2025")
        self.assertEqual(res["k"], 4)
        self.assertEqual(len(res["yearComparison"]), 15)

    def test_edge_k_equals_1_and_k_exceeds_n(self):
        """Kondisi batas: k=1 dan k > jumlah observasi ditangani aman tanpa error."""
        sample = [[1.0, 2.0], [3.0, 4.0], [5.0, 6.0]]
        res_k1 = run_kmeans(sample, k=1)
        self.assertEqual(res_k1["k"], 1)
        self.assertEqual(res_k1["assignments"], [0, 0, 0])
        self.assertEqual(res_k1["silhouette"], 0.0)

        res_k10 = run_kmeans(sample, k=10)
        self.assertEqual(res_k10["k"], 3)
        self.assertEqual(len(set(res_k10["assignments"])), 3)

    def test_edge_zero_variance_identical_rows(self):
        """Kondisi batas: seluruh fitur identik (std = 0) tidak menyebabkan pembagian nol."""
        identical = [[25.0, 80.0], [25.0, 80.0], [25.0, 80.0]]
        scaled, _ = scale_features(identical, mode="zscore")
        self.assertEqual(scaled, [[0.0, 0.0], [0.0, 0.0], [0.0, 0.0]])
        res = run_kmeans(identical, k=2)
        self.assertEqual(res["inertia"], 0.0)

    def test_edge_empty_input_raises(self):
        """Kondisi batas: matriks kosong atau CSV kosong memunculkan ValueError."""
        with self.assertRaises(ValueError):
            run_kmeans([], k=3)
        with self.assertRaises(ValueError):
            cluster_csv_payload("", k=3)

    def test_region_name_normalization(self):
        """Normalisasi awalan 'Kab.', 'Kabupaten', 'Kota', dan singkatan daerah."""
        self.assertEqual(normalize_region_name("Kab. Lampung Selatan"), "Lampung Selatan")
        self.assertEqual(normalize_region_name("Kota Bandar Lampung"), "Bandar Lampung")
        self.assertEqual(normalize_region_name("Tubaba"), "Tulang Bawang Barat")


if __name__ == "__main__":
    unittest.main(verbosity=2)
