import { useMemo, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  LabelList,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { cn } from "@/utils/cn";
import { formatDate } from "@/utils/dates";
import { GROWTH_METRIC, type GrowthChartData, type GrowthMetric, type GrowthPoint } from "@/types/models";
import {
  AGE_RANGE_PRESETS,
  PATIENT_STROKE,
  SD_LINES,
  type AgeRangePreset,
  type ChartRow,
  applyAgeRange,
  applyZoneBands,
  availableMetrics,
  buildRows,
  dateKey,
  defaultAgePreset,
  deltaVsPrevious,
  findPointByDate,
  formatAge,
  formatDelta,
  formatScore,
  formatYTick,
  isDeviation,
  pointScore,
  pointValue,
  xDomainMax,
  yDomain,
  yTicks,
} from "./growthChartModel";

const END_LABEL_KEYS = ["sd_m3", "sd_m2", "sd_p2", "sd_p3"] as const;
type EndLabelKey = (typeof END_LABEL_KEYS)[number];
const LABEL_GAP = 12;

function lastLabeledIndex(rows: ChartRow[], key: EndLabelKey): number {
  for (let i = rows.length - 1; i >= 0; i--) {
    if (typeof rows[i][key] === "number") return i;
  }
  return -1;
}

function placeEndLabel(placed: Map<string, number>, name: string, y: number): number {
  const others = [...placed.entries()].filter(([key]) => key !== name).map(([, value]) => value);
  let next = y;
  for (let i = 0; i < 6; i++) {
    const hit = others.find((p) => Math.abs(p - next) < LABEL_GAP);
    if (hit == null) break;
    next = next < hit ? hit - LABEL_GAP : hit + LABEL_GAP;
  }
  placed.set(name, next);
  return next;
}

function isEndLabelKey(key: string): key is EndLabelKey {
  return (END_LABEL_KEYS as readonly string[]).includes(key);
}

function CustomTooltip({
  active,
  payload,
  metric,
}: {
  active?: boolean;
  payload?: Array<{ payload: ChartRow }>;
  metric: GrowthMetric;
}) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  const { unit } = GROWTH_METRIC[metric];
  if (row.value == null) {
    return (
      <div className="rounded-md border border-line bg-surface px-3 py-2 text-xs shadow-sm">
        <div className="font-medium text-ink">{formatAge(row.age_months)}</div>
        <div className="text-muted">Courbes de référence OMS</div>
      </div>
    );
  }
  return (
    <div className="min-w-[180px] space-y-1 rounded-md border border-line bg-surface px-3 py-2 text-xs shadow-sm">
      <div className="font-medium text-ink">{row.measured_at ? formatDate(row.measured_at) : "—"}</div>
      <div className="text-muted">Âge : {formatAge(row.age_months)}</div>
      <div className="text-ink">
        Valeur :{" "}
        <strong>
          {row.value.toFixed(2)} {unit}
        </strong>
      </div>
      <div className="text-ink">{formatScore(row.score)}</div>
    </div>
  );
}

function PatientDot(props: {
  cx?: number;
  cy?: number;
  payload?: ChartRow;
  selectedKey: string | null;
}) {
  const { cx, cy, payload, selectedKey } = props;
  if (cx == null || cy == null || payload?.value == null || !payload.measured_at) return null;

  const selected = dateKey(payload.measured_at) === selectedKey;
  const deviant = isDeviation(payload.score);
  const fill = deviant
    ? Math.abs(payload.score!.z) >= 3
      ? "var(--danger)"
      : "var(--warning)"
    : PATIENT_STROKE;
  const r = selected ? 7 : 5;

  return (
    <g>
      {selected && (
        <circle cx={cx} cy={cy} r={r + 4} fill="none" stroke={PATIENT_STROKE} strokeWidth={2} opacity={0.35} />
      )}
      <circle cx={cx} cy={cy} r={r} fill={fill} stroke="var(--surface)" strokeWidth={1.5} />
    </g>
  );
}

function SelectedVisitPanel({
  point,
  metric,
  points,
  onClear,
}: {
  point: GrowthPoint;
  metric: GrowthMetric;
  points: GrowthPoint[];
  onClear: () => void;
}) {
  const { unit, label } = GROWTH_METRIC[metric];
  const value = pointValue(metric, point);
  const score = pointScore(metric, point);
  const delta = deltaVsPrevious(metric, point, points);

  const vitals: { key: GrowthMetric; text: string }[] = (
    [
      ["weight_kg", point.weight_kg],
      ["height_cm", point.height_cm],
      ["head_cm", point.head_cm],
      ["bmi", point.bmi],
    ] as const
  )
    .filter(([, v]) => v != null)
    .map(([key, v]) => ({
      key,
      text: `${GROWTH_METRIC[key].short} ${v!.toFixed(key === "bmi" ? 1 : 2)} ${GROWTH_METRIC[key].unit}`,
    }));

  return (
    <div
      className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-line bg-app px-4 py-3 text-sm"
      role="status"
      aria-live="polite"
    >
      <div className="min-w-0 space-y-1.5">
        <div className="font-semibold text-ink">
          {formatDate(point.measured_at)}
          <span className="ml-2 font-normal text-muted">· {formatAge(point.age_months)}</span>
        </div>
        <div className="text-ink">
          {label} :{" "}
          <strong>{value != null ? `${value.toFixed(2)} ${unit}` : "—"}</strong>
          {score && (
            <span className={cn("ml-2 text-muted", isDeviation(score) && "font-medium text-warning")}>
              {formatScore(score)}
            </span>
          )}
        </div>
        {delta && <div className="text-muted">{formatDelta(delta)}</div>}
        {vitals.length > 0 && (
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-muted">
            {vitals.map((v) => (
              <span key={v.key} className={cn(v.key === metric && "font-medium text-ink")}>
                {v.text}
              </span>
            ))}
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={onClear}
        className="shrink-0 rounded-md px-2 py-1 text-xs text-muted hover:bg-line hover:text-ink"
      >
        Effacer
      </button>
    </div>
  );
}

export interface GrowthChartsProps {
  data: GrowthChartData;
  selectedAt?: string | null;
  onSelect?: (dateKey: string | null) => void;
}

export function GrowthCharts({ data, selectedAt = null, onSelect }: GrowthChartsProps) {
  const indicators = useMemo(() => availableMetrics(data), [data]);
  const [metric, setMetric] = useState<GrowthMetric>(indicators[0] ?? "weight_kg");
  const [ageRange, setAgeRange] = useState<AgeRangePreset>(() => defaultAgePreset(data.points));

  const active = indicators.includes(metric) ? metric : (indicators[0] ?? "weight_kg");
  const { label, unit } = GROWTH_METRIC[active];

  const rows = useMemo(() => applyAgeRange(buildRows(active, data), ageRange), [active, data, ageRange]);
  const xMax = xDomainMax(rows, ageRange);
  const yRange = useMemo(() => yDomain(rows), [rows]);
  const chartRows = useMemo(() => applyZoneBands(rows, yRange), [rows, yRange]);
  const ticks = useMemo(() => yTicks(active, yRange), [active, yRange]);
  const endIndexes = useMemo(
    () => ({
      sd_m3: lastLabeledIndex(chartRows, "sd_m3"),
      sd_m2: lastLabeledIndex(chartRows, "sd_m2"),
      sd_p2: lastLabeledIndex(chartRows, "sd_p2"),
      sd_p3: lastLabeledIndex(chartRows, "sd_p3"),
    }),
    [chartRows],
  );
  const hasPatientPoints = rows.some((r) => r.value != null);
  const hasRefs = rows.some((r) => r.sd_0 != null);
  const selectedPoint = findPointByDate(data.points, selectedAt);

  const selectFromRow = (row: ChartRow | undefined) => {
    if (!onSelect) return;
    if (row?.measured_at && row.value != null) onSelect(dateKey(row.measured_at));
  };

  /** Prefer the patient point nearest to the clicked age (WHO refs are denser). */
  const selectNearAge = (age: number | undefined) => {
    if (!onSelect || age == null || !Number.isFinite(age)) {
      onSelect?.(null);
      return;
    }
    const patientRows = rows.filter((r) => r.value != null && r.measured_at);
    if (patientRows.length === 0) {
      onSelect(null);
      return;
    }
    let best = patientRows[0];
    let bestDist = Math.abs(best.age_months - age);
    for (const r of patientRows) {
      const d = Math.abs(r.age_months - age);
      if (d < bestDist) {
        best = r;
        bestDist = d;
      }
    }
    // Ignore clicks far from any measurement (~2 months on dense infant charts).
    if (bestDist > 2) onSelect(null);
    else selectFromRow(best);
  };

  const placedEndLabels = new Map<string, number>();

  if (!hasRefs && !hasPatientPoints) {
    return (
      <Card>
        <CardHeader title="Courbe de croissance" description="Aucune donnée à afficher pour cet enfant." />
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader
        title="Courbe de croissance"
        description="Références OMS (−3 à +3 ET). Interprétation clinique réservée au médecin."
        action={
          <div className="flex flex-wrap gap-1" role="tablist" aria-label="Indicateur de croissance">
            {(Object.keys(GROWTH_METRIC) as GrowthMetric[]).map((key) => {
              const enabled = indicators.includes(key);
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={active === key}
                  disabled={!enabled}
                  onClick={() => setMetric(key)}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-sm transition-colors",
                    active === key
                      ? "bg-primary text-white"
                      : enabled
                        ? "bg-app text-ink hover:bg-line"
                        : "cursor-not-allowed bg-app text-muted opacity-50",
                  )}
                  title={enabled ? GROWTH_METRIC[key].label : "Hors plage OMS pour cet enfant"}
                >
                  {GROWTH_METRIC[key].short}
                </button>
              );
            })}
          </div>
        }
      />
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted">
            {label} ({unit})
          </p>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Plage d'âge">
            {AGE_RANGE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setAgeRange(preset.id)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs transition-colors",
                  ageRange === preset.id
                    ? "bg-medical text-white"
                    : "bg-app text-muted hover:bg-line hover:text-ink",
                )}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative h-[min(420px,55vh)]">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={chartRows}
              margin={{ top: 8, right: 58, bottom: 24, left: 8 }}
              onClick={(state) => {
                const age =
                  typeof state?.activeLabel === "number"
                    ? state.activeLabel
                    : typeof state?.activeLabel === "string"
                      ? Number(state.activeLabel)
                      : undefined;
                selectNearAge(age);
              }}
            >
              <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
              <XAxis
                type="number"
                dataKey="age_months"
                domain={[0, xMax]}
                tick={{ fontSize: 12 }}
                label={{ value: "Âge (mois)", position: "insideBottom", offset: -12, fontSize: 12 }}
              />
              <YAxis
                tick={{ fontSize: 12 }}
                domain={yRange}
                ticks={ticks}
                tickFormatter={(value) => formatYTick(active, Number(value))}
                width={44}
                allowDataOverflow
              />
              <Tooltip content={<CustomTooltip metric={active} />} />
              <Legend verticalAlign="top" height={36} wrapperStyle={{ fontSize: 12 }} itemSorter={null} />
              {/* Red outside ±3, orange between ±2 and ±3, green between ±2. */}
              <Area
                type="monotone"
                dataKey="band_low_base"
                stackId="zones"
                stroke="none"
                fill="transparent"
                connectNulls
                isAnimationActive={false}
                legendType="none"
                tooltipType="none"
              />
              <Area
                type="monotone"
                dataKey="band_low"
                stackId="zones"
                stroke="none"
                fill="var(--danger)"
                fillOpacity={0.28}
                connectNulls
                isAnimationActive={false}
                legendType="none"
                tooltipType="none"
              />
              <Area
                type="monotone"
                dataKey="band_orange_low"
                stackId="zones"
                stroke="none"
                fill="var(--warning)"
                fillOpacity={0.28}
                connectNulls
                isAnimationActive={false}
                legendType="none"
                tooltipType="none"
              />
              <Area
                type="monotone"
                dataKey="band_green"
                stackId="zones"
                stroke="none"
                fill="var(--success)"
                fillOpacity={0.28}
                connectNulls
                isAnimationActive={false}
                legendType="none"
                tooltipType="none"
              />
              <Area
                type="monotone"
                dataKey="band_orange_high"
                stackId="zones"
                stroke="none"
                fill="var(--warning)"
                fillOpacity={0.28}
                connectNulls
                isAnimationActive={false}
                legendType="none"
                tooltipType="none"
              />
              <Area
                type="monotone"
                dataKey="band_high"
                stackId="zones"
                stroke="none"
                fill="var(--danger)"
                fillOpacity={0.28}
                connectNulls
                isAnimationActive={false}
                legendType="none"
                tooltipType="none"
              />
              {SD_LINES.map((line) => {
                const endKey = isEndLabelKey(line.key) ? line.key : null;
                return (
                  <Line
                    key={line.key}
                    type="monotone"
                    dataKey={line.key}
                    name={line.name}
                    stroke={line.stroke}
                    strokeWidth={line.width}
                    strokeDasharray={line.key === "sd_0" ? undefined : "4 4"}
                    dot={false}
                    connectNulls
                    isAnimationActive={false}
                    legendType={endKey ? "none" : "line"}
                  >
                    {endKey && (
                      <LabelList
                        dataKey={line.key}
                        position="right"
                        content={(props) => {
                          const point = props as {
                            x?: number;
                            y?: number;
                            index?: number;
                            value?: unknown;
                          };
                          if (
                            point.index !== endIndexes[endKey] ||
                            point.x == null ||
                            point.y == null ||
                            typeof point.value !== "number"
                          ) {
                            return <g />;
                          }
                          return (
                            <text
                              x={point.x}
                              y={placeEndLabel(placedEndLabels, line.name, point.y)}
                              textAnchor="start"
                              dominantBaseline="middle"
                              fontSize={11}
                              fill={line.stroke}
                            >
                              {line.name}
                            </text>
                          );
                        }}
                      />
                    )}
                  </Line>
                );
              })}
              <Line
                type="monotone"
                dataKey="value"
                name="Enfant"
                stroke={PATIENT_STROKE}
                strokeWidth={2.5}
                connectNulls
                isAnimationActive={false}
                activeDot={{ r: 8, stroke: PATIENT_STROKE, strokeWidth: 2, fill: "var(--surface)" }}
                dot={(dotProps) => (
                  <PatientDot
                    key={`dot-${dotProps.index}`}
                    cx={dotProps.cx}
                    cy={dotProps.cy}
                    payload={dotProps.payload as ChartRow}
                    selectedKey={selectedAt}
                  />
                )}
              />
            </ComposedChart>
          </ResponsiveContainer>
          {!hasPatientPoints && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <p className="rounded-md bg-surface/90 px-3 py-2 text-sm text-muted shadow-sm">
                Aucune mesure pour cet indicateur
              </p>
            </div>
          )}
        </div>

        {selectedPoint && (
          <SelectedVisitPanel
            point={selectedPoint}
            metric={active}
            points={data.points}
            onClear={() => onSelect?.(null)}
          />
        )}
      </CardContent>
    </Card>
  );
}

export {
  formatScore,
  formatAge,
  pointValue,
  pointScore,
  dateKey,
  formatDelta,
  deltaVsPrevious,
  applyAgeRange,
  defaultAgePreset,
};
