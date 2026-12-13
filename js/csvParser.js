/**
 * csvParser.js
 * Utilitas parsing CSV, normalisasi nama Kabupaten/Kota Provinsi Lampung,
 * serta agregasi data multi-periode menjadi vektor fitur per wilayah.
 */

const LAMPUNG_CANONICAL_REGIONS = [
  "Bandar Lampung",
  "Lampung Barat",
  "Lampung Selatan",
  "Lampung Tengah",
  "Lampung Timur",
  "Lampung Utara",
  "Mesuji",
  "Metro",
  "Pesawaran",
  "Pesisir Barat",
  "Pringsewu",
  "Tanggamus",
  "Tulang Bawang",
  "Tulang Bawang Barat",
  "Way Kanan"
];

/**
 * Memecah satu baris CSV dengan memperhatikan tanda kutip ganda.
 * @param {string} line
 * @param {string} delimiter
 * @returns {string[]}
 */
export function splitCSVLine(line, delimiter = ",") {
  const cells = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

/**
 * Mengurai teks CSV menjadi daftar objek baris dan daftar nama kolom.
 * @param {string} text
 * @returns {{ headers: string[], rows: Object[], numericColumns: string[], textColumns: string[] }}
 */
export function parseCSV(text) {
  const cleanText = text.replace(/^\uFEFF/, "").trim();
  if (!cleanText) {
    throw new Error("File CSV kosong.");
  }

  const lines = cleanText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    throw new Error("CSV harus memiliki minimal 1 baris header dan 1 baris data.");
  }

  const firstLine = lines[0];
  const commaCount = (firstLine.match(/,/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const delimiter = semiCount > commaCount ? ";" : ",";

  const headers = splitCSVLine(firstLine, delimiter);
  const rows = [];

  for (let i = 1; i < lines.length; i++) {
    const values = splitCSVLine(lines[i], delimiter);
    if (values.length === 1 && values[0] === "") continue;
    const row = {};
    headers.forEach((h, idx) => {
      const raw = values[idx] !== undefined ? values[idx] : "";
      const num = Number(raw.replace(",", "."));
      row[h] = raw !== "" && !Number.isNaN(num) && Number.isFinite(num) ? num : raw;
    });
    rows.push(row);
  }

  const numericColumns = [];
  const textColumns = [];

  headers.forEach((h) => {
    let numCount = 0;
    let nonEmpty = 0;
    for (const r of rows) {
      const val = r[h];
      if (val !== "" && val !== null && val !== undefined) {
        nonEmpty++;
        if (typeof val === "number") numCount++;
      }
    }
    if (nonEmpty > 0 && numCount / nonEmpty >= 0.8) {
      numericColumns.push(h);
    } else {
      textColumns.push(h);
    }
  });

  return { headers, rows, numericColumns, textColumns };
}

/**
 * Menormalkan nama Kabupaten/Kota agar cocok dengan GeoJSON Provinsi Lampung.
 * Contoh: "Kab. Lampung Selatan", "Kota Bandar Lampung" -> "Lampung Selatan", "Bandar Lampung".
 * @param {string} rawName
 * @returns {string}
 */
export function normalizeRegionName(rawName) {
  if (!rawName) return "";
  let cleaned = String(rawName)
    .trim()
    .replace(/^(kabupaten|kab\.?|kota)\s+/i, "")
    .replace(/\s+/g, " ")
    .toLowerCase();

  // Tangani singkatan umum bila ada
  const aliasMap = {
    "balam": "Bandar Lampung",
    "bandarlampung": "Bandar Lampung",
    "lamsel": "Lampung Selatan",
    "lamteng": "Lampung Tengah",
    "lamtim": "Lampung Timur",
    "lamut": "Lampung Utara",
    "lambar": "Lampung Barat",
    "tuba": "Tulang Bawang",
    "tubaba": "Tulang Bawang Barat",
    "pesibar": "Pesisir Barat"
  };
  if (aliasMap[cleaned]) return aliasMap[cleaned];

  for (const canonical of LAMPUNG_CANONICAL_REGIONS) {
    if (canonical.toLowerCase() === cleaned) {
      return canonical;
    }
  }
  return String(rawName).trim();
}

/**
 * Mendeteksi kolom wilayah, periode, dan fitur default pada dataset CSV.
 * @param {string[]} headers
 * @param {string[]} numericColumns
 * @returns {{ regionCol: string, periodCol: string | null, yearCol: string | null, defaultFeatures: string[] }}
 */
export function detectColumns(headers, numericColumns) {
  const regionCol =
    headers.find((h) => /^(kabupaten|kab_kota|kabupaten_kota|kabkot|wilayah|daerah|region)/i.test(h)) ||
    headers[0];

  const periodCol =
    headers.find((h) => /^(periode_bulan|periode|bulan_tahun|month_year)/i.test(h)) || null;

  const yearCol =
    headers.find((h) => /^(tahun|year)$/i.test(h)) || null;

  const excludedNumeric = new Set([
    "latitude",
    "lat",
    "longitude",
    "lon",
    "lng",
    "tahun",
    "year",
    "bulan",
    "month",
    "no",
    "id"
  ]);

  const candidateFeatures = numericColumns.filter(
    (col) => !excludedNumeric.has(col.toLowerCase()) && col !== regionCol
  );

  return {
    regionCol,
    periodCol,
    yearCol,
    defaultFeatures: candidateFeatures.length > 0 ? candidateFeatures : numericColumns
  };
}

/**
 * Mengagregasi baris data menjadi 1 record per Kabupaten/Kota berdasarkan filter periode.
 * @param {Object[]} rows
 * @param {Object} config
 * @returns {Object[]}
 */
export function aggregateByRegion(rows, { regionCol, periodCol, yearCol, periodFilter, featureCols }) {
  const filtered = rows.filter((row) => {
    if (!periodFilter || periodFilter === "all") return true;
    if (periodFilter.startsWith("year:") && yearCol) {
      const targetYear = Number(periodFilter.slice(5));
      return Number(row[yearCol]) === targetYear;
    }
    if (periodFilter.startsWith("period:") && periodCol) {
      const targetPeriod = periodFilter.slice(7);
      return String(row[periodCol]) === targetPeriod;
    }
    return true;
  });

  const grouped = new Map();
  for (const row of filtered) {
    const region = normalizeRegionName(row[regionCol]);
    if (!region) continue;
    if (!grouped.has(region)) {
      grouped.set(region, []);
    }
    grouped.get(region).push(row);
  }

  const aggregated = [];
  for (const [region, regionRows] of grouped.entries()) {
    const item = {
      region,
      rowCount: regionRows.length,
      features: {}
    };

    for (const col of featureCols) {
      const vals = regionRows
        .map((r) => Number(r[col]))
        .filter((v) => !Number.isNaN(v) && Number.isFinite(v));

      if (vals.length === 0) {
        item.features[col] = 0;
      } else {
        const sum = vals.reduce((acc, v) => acc + v, 0);
        item.features[col] = sum / vals.length;
      }
    }

    // Jika ada kolom Cluster/Klaster bawaan di CSV (mode label langsung)
    const rawClusterRow = regionRows[0];
    const clusterKey = Object.keys(rawClusterRow).find((k) => /^(cluster|klaster|kelompok)$/i.test(k));
    if (clusterKey) {
      item.predefinedCluster = rawClusterRow[clusterKey];
    }

    aggregated.push(item);
  }

  aggregated.sort((a, b) => a.region.localeCompare(b.region, "id"));
  return aggregated;
}
