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
  sd_0?: number;
  sd_p2?: number;
  sd_p3?: number;
  /** Stack base at the Y-axis minimum. */
  band_low_base?: number;
  /** Height from the Y minimum up to −3 ET (red). */
  band_low?: number;
  /** Height from −3 ET to −2 ET (orange). */
  band_orange_low?: number;
  /** Height of the −2…+2 corridor (green). */
  band_green?: number;
  /** Height from +2 ET to +3 ET (orange). */
  band_orange_high?: number;
  /** Height from +3 ET up to the Y maximum (red). */
  band_high?: number;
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
  { key: "sd_0", name: "Médiane", stroke: "var(--medical)", width: 1.5 },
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
      sd_0: ref.sd_0,
      sd_p2: ref.sd_p2,
      sd_p3: ref.sd_p3,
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

export type YDomain = [number, number] | ["auto", "auto"];

function isAutoDomain(domain: YDomain): domain is ["auto", "auto"] {
  return domain[0] === "auto";
}

/** Step that yields roughly 6–12 ticks inside the visible span. */
function yStep(metric: GrowthMetric, span: number): number {
  if (metric === "height_cm" || metric === "head_cm") {
    if (span > 60) return 10;
    if (span > 30) return 5;
    if (span > 12) return 2;
    return 1;
  }
  if (span > 16) return 2;
  if (span > 6) return 1;
  return 0.5;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/** Round ticks inside the domain. Undefined when the scale is automatic. */
export function yTicks(metric: GrowthMetric, domain: YDomain): number[] | undefined {
  if (isAutoDomain(domain)) return undefined;
  const [min, max] = domain;
  if (!(max > min)) return undefined;
  const step = yStep(metric, max - min);
  const decimals = step < 1 ? 1 : 0;
  const start = Math.ceil((min - 1e-9) / step) * step;
  const count = Math.floor((max - start) / step + 1e-9);
  if (count < 0) return undefined;
  const ticks: number[] = [];
  for (let i = 0; i <= count; i++) ticks.push(roundTo(start + i * step, decimals));
  return ticks;
}

/** Axis text: whole centimeters, at most one decimal for kg and BMI. */
export function formatYTick(metric: GrowthMetric, value: number): string {
  if (metric === "height_cm" || metric === "head_cm") return String(Math.round(value));
  const rounded = roundTo(value, 1);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** Zone heights stacked from the Y minimum: red, orange, green, orange, red. */
export function applyZoneBands(rows: ChartRow[], domain: YDomain): ChartRow[] {
  if (isAutoDomain(domain)) return rows;
  const [yMin, yMax] = domain;
  return rows.map((r) => {
    if (r.sd_m3 == null || r.sd_m2 == null || r.sd_p2 == null || r.sd_p3 == null) return r;
    return {
      ...r,
      band_low_base: yMin,
      band_low: r.sd_m3 - yMin,
      band_orange_low: r.sd_m2 - r.sd_m3,
      band_green: r.sd_p2 - r.sd_m2,
      band_orange_high: r.sd_p3 - r.sd_p2,
      band_high: yMax - r.sd_p3,
    };
  });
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
