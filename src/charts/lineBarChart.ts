import { Chart, ChartConfiguration } from "chart.js/auto";
import { AxisConfig, ReferenceLine, SeriesData, TrackerConfig } from "../types";
import { formatDateLabel } from "../aggregator";
import { parseTimeToSeconds, formatSecondsAsTime } from "../utils";

// ─── Shared Label Builder ─────────────────────────────────────────────────────

function buildLabels(series: SeriesData[], config: TrackerConfig): string[] {
  const dates = series[0]?.points.map((p) => p.date) ?? [];
  return dates.map((d) => formatDateLabel(d, config.aggregate ?? "daily"));
}

// ─── Smart Y-axis Min (Line Chart) ────────────────────────────────────────────
// When the user hasn't set an explicit yAxis.min, find the data minimum and
// subtract 10% of the range so small variations (e.g. weight) are clearly
// visible rather than appearing as a flat line near the top of a 0-based axis.
// Falls back to 0 when data starts at zero, or returns a slight buffer below a
// flat line.

function computeLineYMin(
  series: SeriesData[],
  explicitMin: number | undefined
): number | undefined {
  if (explicitMin !== undefined && explicitMin !== null) return explicitMin;

  let dataMin = Infinity;
  let dataMax = -Infinity;

  for (const s of series) {
    for (const p of s.points) {
      if (p.value === null) continue;
      if (p.value < dataMin) dataMin = p.value;
      if (p.value > dataMax) dataMax = p.value;
    }
  }

  if (!isFinite(dataMin) || !isFinite(dataMax)) return undefined;
  if (dataMin === 0) return 0;

  const range = dataMax - dataMin;
  if (range === 0) return dataMin * 0.95; // flat line: add a little space below

  return dataMin - range * 0.10;
}

// ─── Axis Resolution (shared by line + bar) ───────────────────────────────────

// Resolve a yAxis bound that may be a plain number or a mm:ss string
function resolveAxisBound(raw: unknown, isTimeFmt: boolean): number | undefined {
  if (typeof raw === "number") return raw;
  if (isTimeFmt && typeof raw === "string") return parseTimeToSeconds(raw) ?? undefined;
  return undefined;
}

interface AxisInfo {
  id: "y" | "y2";
  series: SeriesData[];
  isTimeFmt: boolean;
  min: number | undefined;
  max: number | undefined;
  unit: string;
  label?: string;
  singleColor?: string;
  stepSize?: number;
  reverse?: boolean;
}

// ─── Tick Spacing ─────────────────────────────────────────────────────────────
// An explicit stepSize wins (time axes also accept "m:ss"). Time axes otherwise
// get a clock-friendly step (15s, 30s, 1m, 2m, 5m…) instead of Chart.js's
// base-10 "nice" numbers, which produce odd ticks like 11:40, 12:30, 13:20.

const TIME_STEPS = [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];

function resolveStepSize(
  axisConf: AxisConfig | undefined,
  isTimeFmt: boolean,
  series: SeriesData[],
  min: number | undefined,
  max: number | undefined
): number | undefined {
  const raw = (axisConf as any)?.stepSize;
  if (typeof raw === "number" && raw > 0) return raw;
  if (typeof raw === "string") {
    const v = isTimeFmt ? parseTimeToSeconds(raw) : parseFloat(raw);
    if (v !== null && !isNaN(v) && v > 0) return v;
  }
  if (!isTimeFmt) return undefined;

  let lo = min;
  let hi = max;
  if (lo === undefined || hi === undefined) {
    let dMin = Infinity;
    let dMax = -Infinity;
    for (const s of series) {
      for (const p of s.points) {
        if (p.value === null) continue;
        if (p.value < dMin) dMin = p.value;
        if (p.value > dMax) dMax = p.value;
      }
    }
    if (!isFinite(dMin) || !isFinite(dMax)) return undefined;
    lo = lo ?? dMin;
    hi = hi ?? dMax;
  }
  const range = hi - lo;
  if (!(range > 0)) return undefined;
  return TIME_STEPS.find((st) => range / st <= 8) ?? 3600;
}

// Splits series across the primary (y) and secondary (y2) axes and resolves
// each axis's own isTimeFmt/min/max/unit/label independently. With no
// y2Axis config, this returns a single "y" axis built exactly as before.
function buildAxes(
  series: SeriesData[],
  config: TrackerConfig,
  kind: "line" | "bar"
): AxisInfo[] {
  const y2Conf = config.y2Axis;
  const y2Names = new Set(y2Conf?.properties ?? []);

  const primarySeries = series.filter((s) => !y2Names.has(s.name));
  const secondarySeries = series.filter((s) => y2Names.has(s.name));

  const buildOne = (
    id: "y" | "y2",
    axisSeries: SeriesData[],
    axisConf: AxisConfig | undefined
  ): AxisInfo => {
    const isTimeFmt = axisSeries.some((s) => s.isTimeFormat);
    const resolvedMin = resolveAxisBound((axisConf as any)?.min, isTimeFmt);
    const resolvedMax = resolveAxisBound((axisConf as any)?.max, isTimeFmt);
    const min = kind === "line" ? computeLineYMin(axisSeries, resolvedMin) : resolvedMin;
    const stepSize = resolveStepSize(axisConf, isTimeFmt, axisSeries, min, resolvedMax);

    return {
      id,
      series: axisSeries,
      isTimeFmt,
      min,
      max: resolvedMax,
      unit: axisConf?.unit ?? "",
      label: axisConf?.label,
      // Only tint an axis when y2Axis is present and that axis holds exactly one series.
      singleColor: y2Conf && axisSeries.length === 1 ? axisSeries[0].color : undefined,
      stepSize,
      reverse: (axisConf as any)?.reverse === true,
    };
  };

  const axes: AxisInfo[] = [buildOne("y", primarySeries, config.yAxis)];
  if (y2Conf) axes.push(buildOne("y2", secondarySeries, y2Conf));
  return axes;
}

function buildScaleOptions(info: AxisInfo, isLeft: boolean, kind: "line" | "bar"): Record<string, unknown> {
  const ticks: Record<string, unknown> = {};
  if (info.isTimeFmt) ticks.callback = (val: unknown) => formatSecondsAsTime(val as number);
  if (info.singleColor) ticks.color = info.singleColor;
  if (info.stepSize) ticks.stepSize = info.stepSize;

  const title: Record<string, unknown> = {
    display: !!info.label,
    text: info.label ?? "",
  };
  if (info.singleColor) title.color = info.singleColor;

  const scale: Record<string, unknown> = {
    position: isLeft ? "left" : "right",
    title,
    min: info.min,
    max: info.max,
    ticks,
    grid: { drawOnChartArea: isLeft },
  };
  if (info.reverse) scale.reverse = true;
  if (kind === "bar") scale.stacked = false;
  return scale;
}

// ─── Time-scaled X Axis (line charts, xAxis.scale: time) ──────────────────────
// Points sit at their real dates on a linear millisecond axis, so a 6-week gap
// takes six times the width of a 1-week gap. No date adapter needed: ticks are
// whole-day steps formatted with the same labels as the category axis.

const DAY_MS = 86_400_000;
const DAY_STEPS = [1, 2, 3, 7, 14, 28, 56, 91, 182, 365];

function buildTimeXScale(series: SeriesData[], config: TrackerConfig): Record<string, unknown> {
  let lo = Infinity;
  let hi = -Infinity;
  for (const s of series) {
    for (const p of s.points) {
      const t = p.date.getTime();
      if (t < lo) lo = t;
      if (t > hi) hi = t;
    }
  }
  if (!isFinite(lo) || !isFinite(hi)) return { type: "linear" };

  const spanDays = Math.max(1, Math.round((hi - lo) / DAY_MS));
  const stepDays = DAY_STEPS.find((d) => spanDays / d <= 10) ?? 730;
  const agg = config.aggregate ?? "daily";

  // Ticks are generated explicitly: with a step this large (a week is
  // 604,800,000 ms) Chart.js's whole-number check always passes and it would
  // re-space the ticks evenly across the range. Calendar arithmetic keeps
  // every tick on local midnight across DST changes.
  const first = new Date(lo);
  const tickValues: number[] = [];
  for (let k = 0; ; k++) {
    const t = new Date(first.getFullYear(), first.getMonth(), first.getDate() + k * stepDays).getTime();
    if (t > hi + DAY_MS / 2) break;
    tickValues.push(t);
  }

  return {
    type: "linear",
    min: lo,
    max: hi,
    afterBuildTicks: (axis: any) => {
      axis.ticks = tickValues.map((value) => ({ value }));
    },
    ticks: {
      autoSkip: false,
      callback: (v: unknown) => formatDateLabel(new Date(v as number), agg),
    },
  };
}

// ─── Reference Lines ──────────────────────────────────────────────────────────
// Dashed horizontal lines (e.g. goal weights) drawn after the datasets.

function referenceLinesPlugin(lines: ReferenceLine[] | undefined, axes: AxisInfo[]) {
  return {
    id: "trackerReferenceLines",
    afterDatasetsDraw(chart: Chart) {
      if (!Array.isArray(lines) || lines.length === 0) return;
      const { ctx, chartArea } = chart;
      for (const rl of lines) {
        const axisId = rl.axis === "y2" ? "y2" : "y";
        const scale = (chart.scales as any)[axisId];
        if (!scale) continue;
        const info = axes.find((a) => a.id === axisId);
        const val =
          typeof rl.value === "number"
            ? rl.value
            : info?.isTimeFmt
              ? parseTimeToSeconds(String(rl.value))
              : parseFloat(String(rl.value));
        if (val === null || val === undefined || isNaN(val)) continue;

        const y = scale.getPixelForValue(val);
        if (y < chartArea.top - 0.5 || y > chartArea.bottom + 0.5) continue;

        const color = rl.color ?? "#888888";
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.setLineDash(rl.dashed === false ? [] : [6, 4]);
        ctx.beginPath();
        ctx.moveTo(chartArea.left, y);
        ctx.lineTo(chartArea.right, y);
        ctx.stroke();
        if (rl.label) {
          ctx.setLineDash([]);
          ctx.fillStyle = color;
          ctx.font = "11px sans-serif";
          const left = rl.labelPosition === "left";
          ctx.textAlign = left ? "left" : "right";
          ctx.textBaseline = "bottom";
          ctx.fillText(rl.label, left ? chartArea.left + 4 : chartArea.right - 4, y - 3);
        }
        ctx.restore();
      }
    },
  };
}

// ─── Dataset Builders (shared by line + bar, including combo override) ───────

function buildDatasets(
  series: SeriesData[],
  config: TrackerConfig,
  kind: "line" | "bar",
  labelsLen: number,
  timeX = false
): Record<string, unknown>[] {
  const y2Conf = config.y2Axis;
  const y2Names = new Set(y2Conf?.properties ?? []);

  const plan = series.map((s) => {
    const onY2 = y2Names.has(s.name);
    const axisId: "y" | "y2" = onY2 ? "y2" : "y";
    const datasetKind: "line" | "bar" = onY2 && y2Conf?.style ? y2Conf.style : kind;
    return { s, axisId, datasetKind, overrideType: datasetKind !== kind };
  });

  // A combo chart mixes line and bar datasets, so Chart.js's draw order (lower
  // `order` drawn last, i.e. on top) must be set explicitly on every dataset —
  // otherwise an un-overridden dataset defaults to order 0 and would wrongly
  // paint over a line dataset that was given an explicit, lower order.
  const comboActive = plan.some((p) => p.overrideType);

  return plan.map(({ s, axisId, datasetKind, overrideType }) => {
    if (datasetKind === "line") {
      return {
        ...(overrideType ? { type: "line" as const } : {}),
        ...(comboActive ? { order: 1 } : {}),
        label: s.name,
        data: timeX
          ? s.points.map((p) => ({ x: p.date.getTime(), y: p.value }))
          : s.points.map((p) => p.value),
        borderColor: s.color,
        backgroundColor: s.color + "22",
        tension: 0.3,
        fill: false,
        pointRadius: labelsLen > 60 ? 0 : 3,
        spanGaps: config.missingValue === "skip",
        yAxisID: axisId,
      };
    }

    return {
      ...(overrideType ? { type: "bar" as const } : {}),
      ...(comboActive ? { order: 2 } : {}),
      label: s.name,
      data: s.points.map((p) => p.value),
      backgroundColor: s.color + "cc",
      borderColor: s.color,
      borderWidth: 1,
      borderRadius: 3,
      yAxisID: axisId,
    };
  });
}

// Looks up the right axis's isTimeFmt/unit for the hovered dataset in a tooltip callback.
function axisInfoFor(axes: AxisInfo[], yAxisID: unknown): AxisInfo | undefined {
  const id = (yAxisID as "y" | "y2" | undefined) ?? "y";
  return axes.find((a) => a.id === id);
}

// ─── Line Chart ───────────────────────────────────────────────────────────────

export function renderLineChart(
  canvas: HTMLCanvasElement,
  series: SeriesData[],
  config: TrackerConfig
): Chart {
  const timeX = (config.xAxis as any)?.scale === "time";
  const labels = buildLabels(series, config);
  const axes = buildAxes(series, config, "line");
  const datasets = buildDatasets(series, config, "line", labels.length, timeX);

  const xScale: Record<string, unknown> = {
    title: {
      display: !!config.xAxis?.label,
      text: config.xAxis?.label ?? "",
    },
  };
  if (timeX) Object.assign(xScale, buildTimeXScale(series, config));

  const scales: Record<string, unknown> = {
    x: xScale,
    y: buildScaleOptions(axes.find((a) => a.id === "y")!, true, "line"),
  };
  const y2Info = axes.find((a) => a.id === "y2");
  if (y2Info) scales.y2 = buildScaleOptions(y2Info, false, "line");

  const chartConfig: ChartConfiguration = {
    type: "line",
    data: timeX ? { datasets: datasets as any } : { labels, datasets: datasets as any },
    plugins: [referenceLinesPlugin(config.referenceLines, axes)] as any,
    options: {
      responsive: true,
      animation: false,
      plugins: {
        title: {
          display: !!config.title,
          text: config.title ?? "",
          font: { size: 14, weight: "bold" },
        },
        subtitle: {
          display: !!config.subtitle,
          text: config.subtitle ?? "",
        },
        legend: { display: config.showLegend ?? true },
        tooltip: {
          callbacks: {
            ...(timeX
              ? {
                  title: (items: any[]) =>
                    items.length ? formatDateLabel(new Date(items[0].parsed.x), config.aggregate ?? "daily") : "",
                }
              : {}),
            label: (ctx) => {
              const info = axisInfoFor(axes, ctx.dataset.yAxisID);
              const val = ctx.parsed.y;
              const formatted = info?.isTimeFmt ? formatSecondsAsTime(val) : val?.toFixed(2);
              return `${ctx.dataset.label}: ${formatted}${info?.unit ?? ""}`;
            },
          },
        },
      },
      scales: scales as any,
    },
  };

  return new Chart(canvas, chartConfig);
}

// ─── Bar Chart ────────────────────────────────────────────────────────────────

export function renderBarChart(
  canvas: HTMLCanvasElement,
  series: SeriesData[],
  config: TrackerConfig
): Chart {
  const labels = buildLabels(series, config);
  const axes = buildAxes(series, config, "bar");
  const datasets = buildDatasets(series, config, "bar", labels.length);

  const scales: Record<string, unknown> = {
    x: {
      title: { display: !!config.xAxis?.label, text: config.xAxis?.label ?? "" },
      stacked: false,
    },
    y: buildScaleOptions(axes.find((a) => a.id === "y")!, true, "bar"),
  };
  const y2Info = axes.find((a) => a.id === "y2");
  if (y2Info) scales.y2 = buildScaleOptions(y2Info, false, "bar");

  const chartConfig: ChartConfiguration = {
    type: "bar",
    data: { labels, datasets: datasets as any },
    plugins: [referenceLinesPlugin(config.referenceLines, axes)] as any,
    options: {
      responsive: true,
      animation: false,
      plugins: {
        title: {
          display: !!config.title,
          text: config.title ?? "",
          font: { size: 14, weight: "bold" },
        },
        subtitle: { display: !!config.subtitle, text: config.subtitle ?? "" },
        legend: { display: (config.showLegend ?? true) && series.length > 1 },
        tooltip: {
          callbacks: {
            label: (ctx) => {
              const info = axisInfoFor(axes, ctx.dataset.yAxisID);
              const val = ctx.parsed.y;
              const formatted = info?.isTimeFmt ? formatSecondsAsTime(val) : val?.toFixed(2);
              return `${ctx.dataset.label}: ${formatted}${info?.unit ?? ""}`;
            },
          },
        },
      },
      scales: scales as any,
    },
  };

  return new Chart(canvas, chartConfig);
}
