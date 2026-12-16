"use client";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

/**
 * Chart conventions (see dataviz method): thin marks, 2px lines, rounded bar ends, recessive grid,
 * one y-axis only, hover tooltips, series colors from the validated categorical slots in fixed order,
 * legend only for >= 2 series. Text uses text tokens, never series colors.
 */
const SERIES = ["#257de0", "#f47230"]; // categorical slots 1 & 2 (validated light palette)
const axis = { stroke: "var(--muted)", fontSize: 11, tickLine: false, axisLine: false } as const;
const tooltipStyle = { contentStyle: { background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8, fontSize: 12, color: "var(--ink)" }, labelStyle: { color: "var(--muted)" } };

export function TrendArea({ data, x, y, label, color = "var(--brand, #4f46e5)", height = 220, money }: { data: Record<string, unknown>[]; x: string; y: string; label: string; color?: string; height?: number; money?: boolean }) {
  return (
    <div style={{ height }} role="img" aria-label={label}>
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
          <defs><linearGradient id={`g-${y}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity={0.22} /><stop offset="100%" stopColor={color} stopOpacity={0} /></linearGradient></defs>
          <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="0" />
          <XAxis dataKey={x} {...axis} interval="preserveStartEnd" minTickGap={16} />
          <YAxis {...axis} allowDecimals={false} width={48} tickFormatter={(v) => (money ? `₹${Number(v) >= 1000 ? `${Math.round(Number(v) / 1000)}k` : v}` : String(v))} />
          <Tooltip {...tooltipStyle} cursor={{ stroke: "var(--muted)", strokeDasharray: "3 3" }} formatter={(v) => [money ? `₹${Number(v).toLocaleString("en-IN")}` : String(v), label]} />
          <Area type="monotone" dataKey={y} name={label} stroke={color} strokeWidth={2} fill={`url(#g-${y})`} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--surface)" }} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function Bars({ data, x, series, height = 220, money, layout = "horizontal" }: { data: Record<string, unknown>[]; x: string; series: { key: string; label: string }[]; height?: number; money?: boolean; layout?: "horizontal" | "vertical" }) {
  const fmt = (v: unknown) => (money ? `₹${Number(v).toLocaleString("en-IN")}` : String(v));
  const vertical = layout === "vertical";
  return (
    <div style={{ height }} role="img" aria-label={series.map((s) => s.label).join(", ")}>
      <ResponsiveContainer>
        <BarChart data={data} layout={layout} margin={{ top: 8, right: 8, left: vertical ? 8 : -12, bottom: 0 }} barGap={2} barCategoryGap="28%">
          <CartesianGrid vertical={vertical} horizontal={!vertical} stroke="var(--line)" />
          {vertical ? <><XAxis type="number" {...axis} allowDecimals={false} /><YAxis type="category" dataKey={x} {...axis} width={120} /></>
            : <><XAxis dataKey={x} {...axis} /><YAxis {...axis} width={48} allowDecimals={false} tickFormatter={(v) => (money ? `₹${Number(v) >= 1000 ? `${Math.round(Number(v) / 1000)}k` : v}` : String(v))} /></>}
          <Tooltip {...tooltipStyle} cursor={{ fill: "var(--surface-2)" }} formatter={(v, n) => [fmt(v), String(n)]} />
          {series.length > 1 && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: "var(--muted)" }} />}
          {series.map((s, i) => (
            <Bar key={s.key} dataKey={s.key} name={s.label} fill={series.length === 1 ? "var(--brand, #4f46e5)" : SERIES[i]} radius={vertical ? [0, 4, 4, 0] : [4, 4, 0, 0]} maxBarSize={28} stroke="var(--surface)" strokeWidth={series.length > 1 ? 2 : 0} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
