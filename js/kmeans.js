/**
 * kmeans.js
 * Implementasi algoritma K-Means Clustering secara modular dari nol (from scratch):
 * - Normalisasi / Standardisasi fitur (Z-Score, Min-Max, atau Tanpa Normalisasi)
 * - Inisialisasi centroid (K-Means++ dan Random Seed)
 * - Assignment berbasis jarak Euclidean & perhitungan Inertia J(k)
 * - Update centroid & pengecekan kriteria berhenti (konvergensi)
 * - Evaluasi Silhouette Score dan Kurva Elbow
 */

/**
 * PRNG deterministik (Mulberry32) agar hasil clustering dapat direproduksi.
 * @param {number} seed
 * @returns {() => number}
 */
export function createSeededRandom(seed = 42) {
  let state = seed >>> 0;
  return function () {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Menghitung jarak Euclidean kuadrat antara dua vektor fitur.
 * Kompleksitas: O(d) untuk d fitur.
 * @param {number[]} a
 * @param {number[]} b
 * @returns {number}
 */
export function squaredEuclideanDistance(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = a[i] - b[i];
    sum += diff * diff;
  }
  return sum;
}

/**
 * Menghitung jarak Euclidean antara dua vektor fitur.
 * @param {number[]} a
 * @param {number[]} b
 * @returns {number}
 */
export function euclideanDistance(a, b) {
  return Math.sqrt(squaredEuclideanDistance(a, b));
}

/**
 * Menormalkan matriks fitur [n x d] sesuai metode penskalaan yang dipilih.
 * @param {number[][]} matrix
 * @param {"zscore"|"minmax"|"none"} mode
 * @returns {{ scaledMatrix: number[][], stats: Object[] }}
 */
export function scaleFeatures(matrix, mode = "zscore") {
  if (matrix.length === 0) {
    return { scaledMatrix: [], stats: [] };
  }
  const n = matrix.length;
  const d = matrix[0].length;
  const stats = [];

  for (let j = 0; j < d; j++) {
    let min = Infinity;
    let max = -Infinity;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const val = matrix[i][j];
      if (val < min) min = val;
      if (val > max) max = val;
      sum += val;
    }
    const mean = sum / n;
    let varSum = 0;
    for (let i = 0; i < n; i++) {
      const diff = matrix[i][j] - mean;
      varSum += diff * diff;
    }
    const std = Math.sqrt(varSum / n);
    stats.push({ min, max, mean, std });
  }

  const scaledMatrix = matrix.map((row) =>
    row.map((val, j) => {
      const { min, max, mean, std } = stats[j];
      if (mode === "zscore") {
        return std > 1e-12 ? (val - mean) / std : 0;
      }
      if (mode === "minmax") {
        const range = max - min;
        return range > 1e-12 ? (val - min) / range : 0;
      }
      return val;
    })
  );

  return { scaledMatrix, stats };
}

/**
 * Mengembalikan vektor centroid dari skala ternormalisasi ke skala data asli.
 * @param {number[]} centroid
 * @param {Object[]} stats
 * @param {"zscore"|"minmax"|"none"} mode
 * @returns {number[]}
 */
export function inverseScaleVector(centroid, stats, mode = "zscore") {
  return centroid.map((val, j) => {
    const { min, max, mean, std } = stats[j];
    if (mode === "zscore") {
      return std > 1e-12 ? val * std + mean : mean;
    }
    if (mode === "minmax") {
      const range = max - min;
      return range > 1e-12 ? val * range + min : min;
    }
    return val;
  });
}

/**
 * Menginisialisasi k centroid awal dengan metode K-Means++ atau Random (Forgy).
 * @param {number[][]} data
 * @param {number} k
 * @param {"kmeans++"|"random"} method
 * @param {() => number} rng
 * @returns {number[][]}
 */
export function initializeCentroids(data, k, method = "kmeans++", rng = Math.random) {
  const n = data.length;
  if (k <= 0 || k > n) {
    throw new Error(`Jumlah klaster k=${k} tidak valid untuk ${n} observasi.`);
  }

  if (method === "random") {
    const indices = Array.from({ length: n }, (_, i) => i);
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    return indices.slice(0, k).map((idx) => [...data[idx]]);
  }

  // Metode K-Means++: memilih centroid berikutnya proporsional terhadap D(x)^2
  const centroids = [];
  const firstIdx = Math.floor(rng() * n);
  centroids.push([...data[firstIdx]]);

  for (let c = 1; c < k; c++) {
    const distSq = new Array(n);
    let totalDistSq = 0;

    for (let i = 0; i < n; i++) {
      let minD2 = Infinity;
      for (let j = 0; j < centroids.length; j++) {
        const d2 = squaredEuclideanDistance(data[i], centroids[j]);
        if (d2 < minD2) minD2 = d2;
      }
      distSq[i] = minD2;
      totalDistSq += minD2;
    }

    if (totalDistSq <= 1e-12) {
      // Semua titik identik, ambil titik berikutnya yang belum terpilih
      centroids.push([...data[c % n]]);
      continue;
    }

    const target = rng() * totalDistSq;
    let cumulative = 0;
    let chosenIdx = n - 1;
    for (let i = 0; i < n; i++) {
      cumulative += distSq[i];
      if (cumulative >= target) {
        chosenIdx = i;
        break;
      }
    }
    centroids.push([...data[chosenIdx]]);
  }

  return centroids;
}

/**
 * Tahap Assignment: menetapkan setiap observasi ke centroid terdekat
 * dan menghitung fungsi objektif Inertia / SSE J(k).
 * Kompleksitas: O(n * k * d).
 * @param {number[][]} data
 * @param {number[][]} centroids
 * @returns {{ assignments: number[], inertia: number, distances: number[] }}
 */
export function assignClusters(data, centroids) {
  const n = data.length;
  const k = centroids.length;
  const assignments = new Array(n);
  const distances = new Array(n);
  let inertia = 0;

  for (let i = 0; i < n; i++) {
    let bestCluster = 0;
    let bestDistSq = Infinity;
    for (let c = 0; c < k; c++) {
      const d2 = squaredEuclideanDistance(data[i], centroids[c]);
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestCluster = c;
      }
    }
    assignments[i] = bestCluster;
    distances[i] = Math.sqrt(bestDistSq);
    inertia += bestDistSq;
  }

  return { assignments, inertia, distances };
}

/**
 * Tahap Update Centroid: menghitung rata-rata vektor pada tiap klaster.
 * Jika ada klaster kosong, memilih titik dengan jarak terbesar dari centroid-nya.
 * @param {number[][]} data
 * @param {number[]} assignments
 * @param {number} k
 * @param {number[]} pointDistances
 * @returns {number[][]}
 */
export function updateCentroids(data, assignments, k, pointDistances) {
  const n = data.length;
  const d = data[0].length;
  const sums = Array.from({ length: k }, () => new Array(d).fill(0));
  const counts = new Array(k).fill(0);

  for (let i = 0; i < n; i++) {
    const c = assignments[i];
    counts[c]++;
    for (let j = 0; j < d; j++) {
      sums[c][j] += data[i][j];
    }
  }

  const newCentroids = new Array(k);
  for (let c = 0; c < k; c++) {
    if (counts[c] === 0) {
      // Penanganan edge case klaster kosong: ambil observasi terjauh
      let farthestIdx = 0;
      let maxDist = -1;
      for (let i = 0; i < n; i++) {
        if (pointDistances[i] > maxDist) {
          maxDist = pointDistances[i];
          farthestIdx = i;
        }
      }
      newCentroids[c] = [...data[farthestIdx]];
    } else {
      newCentroids[c] = sums[c].map((val) => val / counts[c]);
    }
  }

  return newCentroids;
}

/**
 * Mengurutkan indeks klaster secara deterministik berdasarkan rata-rata fitur pertama
 * (atau skor agregat ternormalisasi) agar penomoran Klaster 1..k konsisten antar periode.
 * @param {number[]} assignments
 * @param {number[][]} centroidsScaled
 * @param {number[][]} centroidsOriginal
 * @returns {{ assignments: number[], centroidsScaled: number[][], centroidsOriginal: number[][] }}
 */
function orderClustersDeterministically(assignments, centroidsScaled, centroidsOriginal) {
  const k = centroidsScaled.length;
  const order = Array.from({ length: k }, (_, c) => {
    const score = centroidsScaled[c].reduce((acc, v) => acc + v, 0);
    return { oldIdx: c, score };
  });
  order.sort((a, b) => a.score - b.score);

  const remap = new Array(k);
  order.forEach((item, newIdx) => {
    remap[item.oldIdx] = newIdx;
  });

  return {
    assignments: assignments.map((c) => remap[c]),
    centroidsScaled: order.map((item) => centroidsScaled[item.oldIdx]),
    centroidsOriginal: order.map((item) => centroidsOriginal[item.oldIdx])
  };
}

/**
 * Menjalankan algoritma K-Means lengkap dari inisialisasi hingga konvergensi.
 * @param {number[][]} rawMatrix
 * @param {number} k
 * @param {Object} options
 */
export function runKMeans(rawMatrix, k, options = {}) {
  const {
    scaleMode = "zscore",
    initMethod = "kmeans++",
    seed = 42,
    maxIterations = 100,
    tolerance = 1e-6
  } = options;

  if (!rawMatrix || rawMatrix.length === 0) {
    throw new Error("Data masukan kosong.");
  }
  const n = rawMatrix.length;
  const effectiveK = Math.max(1, Math.min(k, n));
  const rng = createSeededRandom(seed);

  const { scaledMatrix, stats } = scaleFeatures(rawMatrix, scaleMode);
  let centroids = initializeCentroids(scaledMatrix, effectiveK, initMethod, rng);

  let assignments = new Array(n).fill(-1);
  let inertia = 0;
  let distances = new Array(n).fill(0);
  let iterations = 0;
  let converged = false;
  const history = [];

  for (let iter = 1; iter <= maxIterations; iter++) {
    iterations = iter;
    const assigned = assignClusters(scaledMatrix, centroids);
    const prevAssignments = assignments;
    assignments = assigned.assignments;
    inertia = assigned.inertia;
    distances = assigned.distances;

    const nextCentroids = updateCentroids(scaledMatrix, assignments, effectiveK, distances);

    let maxShift = 0;
    for (let c = 0; c < effectiveK; c++) {
      const shift = euclideanDistance(centroids[c], nextCentroids[c]);
      if (shift > maxShift) maxShift = shift;
    }

    const sameAssignments = prevAssignments.every((val, idx) => val === assignments[idx]);
    history.push({ iter, inertia, maxShift });
    centroids = nextCentroids;

    if (maxShift <= tolerance || (iter > 1 && sameAssignments)) {
      converged = true;
      break;
    }
  }

  // Hitung ulang assignment final agar konsisten dengan centroid terakhir
  const finalAssigned = assignClusters(scaledMatrix, centroids);
  assignments = finalAssigned.assignments;
  inertia = finalAssigned.inertia;

  const centroidsOriginal = centroids.map((c) => inverseScaleVector(c, stats, scaleMode));
  const ordered = orderClustersDeterministically(assignments, centroids, centroidsOriginal);

  const silhouette = computeSilhouetteScore(scaledMatrix, ordered.assignments, effectiveK);

  return {
    k: effectiveK,
    assignments: ordered.assignments,
    centroidsScaled: ordered.centroidsScaled,
    centroidsOriginal: ordered.centroidsOriginal,
    scaledMatrix,
    stats,
    inertia,
    silhouette,
    iterations,
    converged,
    history
  };
}

/**
 * Menghitung rata-rata Silhouette Coefficient pada rentang [-1, 1].
 * @param {number[][]} data
 * @param {number[]} assignments
 * @param {number} k
 * @returns {number}
 */
export function computeSilhouetteScore(data, assignments, k) {
  const n = data.length;
  if (k <= 1 || k >= n) return 0;

  let totalScore = 0;
  for (let i = 0; i < n; i++) {
    const ownCluster = assignments[i];
    const clusterDists = Array.from({ length: k }, () => ({ sum: 0, count: 0 }));

    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const dist = euclideanDistance(data[i], data[j]);
      const c = assignments[j];
      clusterDists[c].sum += dist;
      clusterDists[c].count++;
    }

    const own = clusterDists[ownCluster];
    if (own.count === 0) {
      // Singleton cluster memiliki s(i) = 0 secara konvensi
      continue;
    }
    const a = own.sum / own.count;

    let b = Infinity;
    for (let c = 0; c < k; c++) {
      if (c === ownCluster || clusterDists[c].count === 0) continue;
      const avgDist = clusterDists[c].sum / clusterDists[c].count;
      if (avgDist < b) b = avgDist;
    }

    if (!Number.isFinite(b)) continue;
    const denom = Math.max(a, b);
    totalScore += denom > 0 ? (b - a) / denom : 0;
  }

  return totalScore / n;
}

/**
 * Menghitung kurva Elbow (Inertia J(k) dan Silhouette) untuk k = 1..maxK.
 * @param {number[][]} rawMatrix
 * @param {number} maxK
 * @param {Object} options
 */
export function computeElbowCurve(rawMatrix, maxK = 6, options = {}) {
  const limit = Math.min(maxK, rawMatrix.length);
  const points = [];
  for (let k = 1; k <= limit; k++) {
    const res = runKMeans(rawMatrix, k, options);
    points.push({
      k,
      inertia: res.inertia,
      silhouette: res.silhouette,
      iterations: res.iterations
    });
  }
  return points;
}
