import {
  GROWTH_METRIC,
  type GrowthChartData,
  type GrowthMetric,
  type GrowthPoint,
  type GrowthScore,
} from "@/types/models";

export interface ChartRow {
  age_months: number;
  value?: number;
  measured_at?: string;
  score?: GrowthScore;
  sd_m3?: number;
  sd_m2?: number;
  sd_m1?: number;
  sd_0?: number;
  sd_p1?: number;
  sd_p2?: number;
  sd_p3?: number;
  /** Transparent stack base for −2…+2 band. */
  band_outer_base?: number;
  /** Height of −2…+2 corridor (sd_p2 − sd_m2). */
  band_outer?: number;
  /** Transparent stack base for −1…+1 band. */
  band_inner_base?: number;
  /** Height of −1…+1 corridor (sd_p1 − sd_m1). */
  band_inner?: number;
}

export type AgeRangePreset = "0-24" | "0-60" | "all";

export const AGE_RANGE_PRESETS: { id: AgeRangePreset; label: string; maxMonths: number | null }[] = [
  { id: "0-24", label: "0–24 mois", maxMonths: 24 },
  { id: "0-60", label: "0–60 mois", maxMonths: 60 },
  { id: "all", label: "Tout", maxMonths: null },
];

/** SD line styles using design-token CSS variables. */
export const SD_LINES: {
  key: keyof ChartRow;
  name: string;
  stroke: string;
  width: number;
}[] = [
  { key: "sd_m3", name: "−3 ET", stroke: "var(--danger)", width: 1 },
  { key: "sd_m2", name: "−2 ET", stroke: "var(--warning)", width: 1 },
  { key: "sd_m1", name: "−1 ET", stroke: "var(--text-secondary)", width: 1 },
  { key: "sd_0", name: "Médiane", stroke: "var(--medical)", width: 1.5 },
  { key: "sd_p1", name: "+1 ET", stroke: "var(--text-secondary)", width: 1 },
  { key: "sd_p2", name: "+2 ET", stroke: "var(--warning)", width: 1 },
  { key: "sd_p3", name: "+3 ET", stroke: "var(--danger)", width: 1 },
];

export const PATIENT_STROKE = "var(--primary)";
export const DEVIATION_Z = 2;

export function pointValue(metric: GrowthMetric, p: GrowthPoint): number | null {
  if (metric === "bmi") return p.bmi;
  return p[metric];
}

export function pointScore(metric: GrowthMetric, p?: GrowthPoint | null): GrowthScore | null | undefined {
  if (!p) return null;
  return p.scores?.[metric];
}

export function dateKey(iso: string): string {
  return iso.slice(0, 10);
}

export function buildRows(metric: GrowthMetric, data: GrowthChartData): ChartRow[] {
  const rows = new Map<number, ChartRow>();
  const rowAt = (age: number) => {
    const key = Math.round(age * 1000) / 1000;
    if (!rows.has(key)) rows.set(key, { age_months: key });
    return rows.get(key)!;
  };

  (data.references[metric] ?? []).forEach((ref) => {
    Object.assign(rowAt(ref.age_months), {
      sd_m3: ref.sd_m3,
      sd_m2: ref.sd_m2,
      sd_m1: ref.sd_m1,
      sd_0: ref.sd_0,
      sd_p1: ref.sd_p1,
      sd_p2: ref.sd_p2,
      sd_p3: ref.sd_p3,
      band_outer_base: ref.sd_m2,
      band_outer: ref.sd_p2 - ref.sd_m2,
      band_inner_base: ref.sd_m1,
      band_inner: ref.sd_p1 - ref.sd_m1,
    });
  });

  data.points.forEach((p) => {
    const value = pointValue(metric, p);
    if (value == null) return;
    Object.assign(rowAt(p.age_months), {
      value,
      measured_at: p.measured_at,
      score: pointScore(metric, p) ?? undefined,
    });
  });

  return [...rows.values()].sort((a, b) => a.age_months - b.age_months);
}

/** Keep rows within the age window (patient points outside stay in history only). */
export function applyAgeRange(rows: ChartRow[], preset: AgeRangePreset): ChartRow[] {
  const max = AGE_RANGE_PRESETS.find((p) => p.id === preset)?.maxMonths ?? null;
  if (max == null) return rows;
  return rows.filter((r) => r.age_months <= max + 1e-6);
}

export function xDomainMax(rows: ChartRow[], preset: AgeRangePreset): number {
  const presetMax = AGE_RANGE_PRESETS.find((p) => p.id === preset)?.maxMonths;
  if (presetMax != null) return presetMax;
  const dataMax = Math.max(0, ...rows.map((r) => r.age_months));
  return Math.max(24, Math.ceil(dataMax));
}

/** Y domain from SD corridors + patient values (excludes stacked band bases). */
export function yDomain(rows: ChartRow[]): [number, number] | ["auto", "auto"] {
  const vals: number[] = [];
  for (const r of rows) {
    for (const k of ["sd_m3", "sd_p3", "value"] as const) {
      const v = r[k];
      if (typeof v === "number" && Number.isFinite(v)) vals.push(v);
    }
  }
  if (vals.length === 0) return ["auto", "auto"];
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const pad = (max - min) * 0.06 || 1;
  return [min - pad, max + pad];
}

export function defaultAgePreset(points: GrowthPoint[]): AgeRangePreset {
  const maxAge = Math.max(0, ...points.map((p) => p.age_months));
  return maxAge <= 60 ? "0-60" : "all";
}

export function formatAge(months: number): string {
  if (months >= 60) {
    const years = months / 12;
    return `${years.toFixed(1)} ans`;
  }
  return `${months.toFixed(1)} mois`;
}

export function formatScore(score?: GrowthScore | null): string {
  if (!score) return "—";
  return `z = ${score.z.toFixed(2)} · P${score.percentile.toFixed(0)}`;
}

export function isDeviation(score?: GrowthScore | null): boolean {
  return score != null && Math.abs(score.z) >= DEVIATION_Z;
}

export interface MetricDelta {
  valueDelta: number;
  unit: string;
  zDelta: number | null;
}

/** Δ vs chronologically previous visit that has the same metric. */
export function deltaVsPrevious(
  metric: GrowthMetric,
  selected: GrowthPoint,
  points: GrowthPoint[],
): MetricDelta | null {
  const current = pointValue(metric, selected);
  if (current == null) return null;

  const prior = [...points]
    .filter((p) => p.measured_at < selected.measured_at && pointValue(metric, p) != null)
    .sort((a, b) => b.measured_at.localeCompare(a.measured_at))[0];

  if (!prior) return null;
  const prevVal = pointValue(metric, prior)!;
  const curZ = pointScore(metric, selected);
  const prevZ = pointScore(metric, prior);

  return {
    valueDelta: current - prevVal,
    unit: GROWTH_METRIC[metric].unit,
    zDelta: curZ && prevZ ? curZ.z - prevZ.z : null,
  };
}

export function formatDelta(delta: MetricDelta): string {
  const sign = delta.valueDelta >= 0 ? "+" : "";
  const valuePart = `Δ ${sign}${delta.valueDelta.toFixed(1)} ${delta.unit}`;
  if (delta.zDelta == null) return valuePart;
  const zSign = delta.zDelta >= 0 ? "+" : "";
  return `${valuePart} · Δz ${zSign}${delta.zDelta.toFixed(1)}`;
}

export function findPointByDate(points: GrowthPoint[], key: string | null): GrowthPoint | null {
  if (!key) return null;
  return points.find((p) => dateKey(p.measured_at) === key) ?? null;
}

export function availableMetrics(data: GrowthChartData): GrowthMetric[] {
  const list = data.available_indicators?.length
    ? data.available_indicators
    : (Object.keys(GROWTH_METRIC) as GrowthMetric[]);
  return list.filter(
    (m) => (data.references[m]?.length ?? 0) > 0 || data.points.some((p) => pointValue(m, p) != null),
  );
}
