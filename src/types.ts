// ─── Chart Types ────────────────────────────────────────────────────────────

export type ChartType =
  | "line"
  | "bar"
  | "pie"
  | "donut"
  | "heatmap"
  | "scatter"
  | "radar"
  | "gauge"
  | "candlestick"
  | "calendar"
  | "summary"
  | "table"
  | "daily-table"
  | "bills"
  | "reading-challenge"
  | "vitamins"
  | "achievements";

// ─── Aggregation ─────────────────────────────────────────────────────────────

export type AggregateType =
  | "daily"
  | "weekly"
  | "monthly"
  | "cumulative"
  | "moving-average";

// ─── Axis Configuration ───────────────────────────────────────────────────────

export interface AxisConfig {
  label?: string;
  min?: number;
  max?: number;
  unit?: string;
  stepSize?: number | string;   // tick spacing; time axes also accept "m:ss" (default for time axes: a whole-minute-friendly step)
  reverse?: boolean;            // flip the axis (e.g. pace, so faster is higher)
  scale?: "category" | "time";  // xAxis only (line charts): "time" spaces points by their real dates
}

// Horizontal reference line drawn across a line/bar chart (e.g. a goal weight).
export interface ReferenceLine {
  value: number | string;       // axis value; time axes accept "m:ss"
  label?: string;
  color?: string;               // hex or named colour (default grey)
  axis?: "y" | "y2";            // which axis the value belongs to (default "y")
  dashed?: boolean;             // default true
  labelPosition?: "left" | "right"; // where the label sits along the line (default "right")
}

// Secondary y-axis for line/bar charts — see AxisConfig for the shared fields.
export interface Y2AxisConfig extends AxisConfig {
  properties: string[];
  style?: "line" | "bar";
}

// ─── Candlestick Property Mapping ─────────────────────────────────────────────

export interface CandlestickProperties {
  open: string;
  high: string;
  low: string;
  close: string;
  volume?: string;
}

// ─── Main Config Block ────────────────────────────────────────────────────────
// This is what users write inside ```tracker ... ``` code fences.

export interface TrackerConfig {
  // Required
  type: ChartType;

  // Data source — at least one of folder/file/files must be set
  folder?: string;
  file?: string;
  files?: string[];

  // Date range — shorthand string OR explicit start/end
  dateRange?: string; // e.g. "last-30-days", "this-year", "last-3-months"
  startDate?: string; // ISO date: 2024-01-01
  endDate?: string;   // ISO date: 2024-12-31
  excludeToday?: boolean; // drop the current (incomplete) day from the range

  // Properties to pull from frontmatter.
  // For most charts: string[] e.g. ["mood", "energy"]
  // For candlestick: CandlestickProperties object
  properties: string[] | CandlestickProperties;

  // Aggregation
  aggregate?: AggregateType;   // default: "daily"
  period?: number;              // window size for moving-average (default: 7)

  // Visuals
  title?: string;
  subtitle?: string;
  colors?: string[];            // per-series hex colors
  width?: string;               // CSS width e.g. "100%", "400px"
  height?: number;              // px

  // Axis options (line / bar / scatter)
  xAxis?: AxisConfig;
  yAxis?: AxisConfig;
  y2Axis?: Y2AxisConfig;         // secondary y-axis (line / bar only)
  referenceLines?: ReferenceLine[]; // horizontal goal/reference lines (line / bar only)

  // Heatmap specific
  colorScheme?: "green" | "blue" | "red" | "orange" | "purple";

  // Gauge specific
  min?: number;
  max?: number;
  thresholds?: { value: number; color: string }[];

  // Radar specific
  labels?: string[];            // explicit labels when property names aren't enough

  // Calendar specific
  dateProperty?: string;        // frontmatter key that holds the date (default: uses file date)

  // Misc
  showLegend?: boolean;
  summary?: { template?: string };
  tdee?: { weightFolder?: string; weightProperty?: string; avgWindowDays?: number };

  // FileMeta source
  source?: "frontmatter" | "fileMeta";
  target?: string;  // e.g. "numWords", "numChars", "numSentences", "numLinks", "size"
  missingValue?: number | "skip" | "zero"; // how to handle nulls (default: "skip")

  // Table chart
  groupBy?: string;             // frontmatter key to group rows by
  groupLabel?: string;          // header label for the group column (default: groupBy)
  columns?: TableColumnDef[];   // column definitions

  // Daily-table chart
  rows?: (string | { label: string; key: string })[];  // meal row definitions
  totalRow?: string;            // label for per-day total row (omit to hide)
  showEmptyRows?: boolean;      // show rows with zero values (default: true)
  dateFormat?: string;          // moment.js format for the date column (default: MM/DD/YY)
  showSource?: boolean;         // show source file path column (debug aid)

  // Bills chart
  bill_type?: string;           // optional filter — show only bills of this type

  // Reading Challenge chart
  year?: number;                // which year to display (default: current year)

  // Date selector UI
  dateSelector?: boolean;       // render a date-range dropdown above the chart
}

// ─── Bills Interfaces ─────────────────────────────────────────────────────────

export interface MasterBill {
  fileName:        string;   // e.g. "Hydro" (stripped from "Bill-Hydro")
  bill_active:     boolean;
  bill_amount_due?: number;
  bill_company:    string;
  bill_due_date:   string;   // ISO anchor date
  bill_frequency:  "monthly" | "quarterly" | "annual";
  bill_type:       string;
}

export interface PaymentNote {
  bill_name:        string;
  bill_company:     string;
  bill_type:        string;
  bill_due_date:    string;
  bill_amount_due?: number;
  bill_amount_paid?: number;
  bill_paid_date?:  string;
  bill_status:      "unpaid" | "paid";
  filePath:         string;  // runtime only — never written to the note
}

// ─── Internal Data Structures ─────────────────────────────────────────────────

export interface RawEntry {
  date: Date;
  filePath: string;
  frontmatter: Record<string, unknown>;
}

export interface DataPoint {
  date: Date;
  value: number | null;
}

export interface SeriesData {
  name: string;
  points: DataPoint[];
  color?: string;
  isTimeFormat?: boolean;
}

export interface OHLCDataPoint {
  date: Date;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface ParseError {
  message: string;
  line?: number;
}

// ─── Table Column Definition ──────────────────────────────────────────────────

export interface TableColumnDef {
  label: string;
  value: string; // "count" | "sum(prop)" | "mean(prop)" | "max(prop)" | "min(prop)"
}
