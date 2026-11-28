import { describe, expect, it } from "vitest";
import type { GrowthPoint } from "@/types/models";
import {
  applyAgeRange,
  defaultAgePreset,
  deltaVsPrevious,
  formatAge,
  formatDelta,
  formatScore,
  formatYTick,
  yTicks,
  type ChartRow,
} from "./growthChartModel";

describe("growth format helpers", () => {
  it("formats age in months under 5 years", () => {
    expect(formatAge(18.25)).toBe("18.3 mois");
  });

  it("formats age in years from 60 months", () => {
    expect(formatAge(72)).toBe("6.0 ans");
  });

  it("formats z-score and percentile", () => {
    expect(formatScore({ z: 0.207, percentile: 58.2 })).toBe("z = 0.21 · P58");
    expect(formatScore(undefined)).toBe("—");
  });
});

describe("y axis ticks", () => {
  it("places weight ticks on the chosen step", () => {
    const ticks = yTicks("weight_kg", [3.1, 7.2]);
    expect(ticks).toBeDefined();
    const step = ticks![1] - ticks![0];
    expect(step).toBe(0.5);
    expect(ticks!.every((t) => Math.abs(t / step - Math.round(t / step)) < 1e-6)).toBe(true);
    expect(ticks!.every((t) => t >= 3.1 && t <= 7.2)).toBe(true);
    expect(formatYTick("weight_kg", 10)).toBe("10");
    expect(formatYTick("weight_kg", 10.5)).toBe("10.5");
  });

  it("uses whole centimeters for height and head circumference", () => {
    const height = yTicks("height_cm", [46.2, 98.4]);
    const head = yTicks("head_cm", [31.4, 51.8]);
    expect(height?.every((t) => Number.isInteger(t))).toBe(true);
    expect(head?.every((t) => Number.isInteger(t))).toBe(true);
    expect(height!.every((t) => t >= 46.2 && t <= 98.4)).toBe(true);
    expect(head!.every((t) => t >= 31.4 && t <= 51.8)).toBe(true);
    expect(formatYTick("height_cm", 75.2)).toBe("75");
    expect(formatYTick("head_cm", 46.6)).toBe("47");
  });
});

describe("age range helpers", () => {
  const rows: ChartRow[] = [
    { age_months: 12, value: 10, measured_at: "2024-01-01", sd_0: 9 },
    { age_months: 36, value: 14, measured_at: "2025-01-01", sd_0: 13 },
    { age_months: 72, value: 22, measured_at: "2026-01-01", sd_0: 20 },
  ];

  it("filters rows to 0–24 months", () => {
    expect(applyAgeRange(rows, "0-24").map((r) => r.age_months)).toEqual([12]);
  });

  it("filters rows to 0–60 months", () => {
    expect(applyAgeRange(rows, "0-60").map((r) => r.age_months)).toEqual([12, 36]);
  });

  it("keeps all rows for Tout", () => {
    expect(applyAgeRange(rows, "all")).toHaveLength(3);
  });

  it("defaults to 0–60 when max age ≤ 60", () => {
    expect(defaultAgePreset([{ age_months: 24 } as GrowthPoint])).toBe("0-60");
  });

  it("defaults to Tout when max age > 60", () => {
    expect(defaultAgePreset([{ age_months: 72 } as GrowthPoint])).toBe("all");
  });
});

describe("delta vs previous", () => {
  const points: GrowthPoint[] = [
    {
      measured_at: "2024-01-01T00:00:00",
      age_months: 12,
      weight_kg: 9,
      height_cm: 75,
      head_cm: null,
      bmi: null,
      scores: { weight_kg: { z: -0.5, percentile: 30 } },
    },
    {
      measured_at: "2024-06-01T00:00:00",
      age_months: 17,
      weight_kg: 10,
      height_cm: 80,
      head_cm: null,
      bmi: null,
      scores: { weight_kg: { z: 0.2, percentile: 58 } },
    },
  ];

  it("computes value and z delta vs previous visit", () => {
    const delta = deltaVsPrevious("weight_kg", points[1], points);
    expect(delta).toEqual({ valueDelta: 1, unit: "kg", zDelta: 0.7 });
    expect(formatDelta(delta!)).toBe("Δ +1.0 kg · Δz +0.7");
  });

  it("returns null for the first visit", () => {
    expect(deltaVsPrevious("weight_kg", points[0], points)).toBeNull();
  });
});
