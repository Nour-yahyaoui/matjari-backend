// components/charts.tsx — dependency-free SVG charts (responsive, RTL-safe)
"use client";

import React from "react";
import { Icon } from "./icons";
import { money, compact, dateShort } from "@/lib/format";

export interface Point {
  label: string;
  value: number;
  secondary?: number;
}

/** Vertical bars — the main dashboard trend. Values are plain numbers. */
export function BarChart({
  data,
  height = 190,
  tone = "success",
  showValues = false,
  formatValue = compact,
}: {
  data: Point[];
  height?: number;
  tone?: "success" | "info" | "warning" | "danger";
  showValues?: boolean;
  formatValue?: (value: number) => string;
}) {
  if (!data.length) return null;
  const max = Math.max(...data.map((d) => d.value), 1);
  const color = `var(--${tone})`;

  return (
    <div className="stack-sm">
      <div className="bars" style={{ height }}>
        {data.map((point, index) => {
          const pct = Math.max(3, (point.value / max) * 100);
          return (
            <div className="bar-col" key={`${point.label}-${index}`}>
              {showValues && <span className="tiny muted nowrap">{formatValue(point.value)}</span>}
              <div
                className="bar"
                style={{
                  height: `${pct}%`,
                  background: `linear-gradient(180deg, ${color}, color-mix(in oklab, ${color} 45%, transparent))`,
                  boxShadow: `0 0 20px -8px ${color}`,
                }}
                title={`${point.label}: ${formatValue(point.value)}`}
              />
              <span className="tiny faint truncate" style={{ maxWidth: "100%" }}>
                {point.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Smooth area/line chart (revenue vs profit) — pure SVG path. */
export function LineChart({
  series,
  height = 200,
  formatValue = money,
}: {
  series: Array<{ name: string; tone: string; points: number[] }>;
  height?: number;
  formatValue?: (value: number) => string;
}) {
  const width = 720;
  const padding = { top: 16, right: 8, bottom: 30, left: 8 };
  const labels = series[0]?.points.length ? series[0].points.map((_, index) => String(index)) : [];
  const all = series.flatMap((s) => s.points);
  const max = Math.max(...all, 1);
  const min = 0;
  const innerW = width - padding.left - padding.right;
  const innerH = height - padding.top - padding.bottom;
  const stepX = series[0]?.points.length > 1 ? innerW / (series[0].points.length - 1) : innerW;

  const toPath = (points: number[]) =>
    points
      .map((value, index) => {
        const x = padding.left + index * stepX;
        const y = padding.top + innerH - ((value - min) / (max - min || 1)) * innerH;
        return `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");

  const toArea = (points: number[]) =>
    `${toPath(points)} L${(padding.left + (points.length - 1) * stepX).toFixed(1)},${(padding.top + innerH).toFixed(1)} L${padding.left},${(padding.top + innerH).toFixed(1)} Z`;

  return (
    <div className="stack-sm">
      <div className="row gap-4 flex-wrap">
        {series.map((s) => (
          <span className="row gap-2 tiny bold" key={s.name} style={{ color: `var(--${s.tone})` }}>
            <span className="dot" style={{ background: `var(--${s.tone})` }} />
            {s.name}
          </span>
        ))}
      </div>
      <svg className="chart" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img">
        <defs>
          <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--neon)" stopOpacity="0.35" />
            <stop offset="100%" stopColor="var(--neon)" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="barGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--neon)" />
            <stop offset="100%" stopColor="var(--cyan)" stopOpacity="0.35" />
          </linearGradient>
        </defs>

        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => (
          <line
            key={ratio}
            className="chart-grid-line"
            x1={padding.left}
            x2={width - padding.right}
            y1={padding.top + innerH * ratio}
            y2={padding.top + innerH * ratio}
          />
        ))}

        {series.map((s) => (
          <g key={s.name}>
            {s.tone === "success" && <path d={toArea(s.points)} fill="url(#areaGrad)" stroke="none" />}
            <path
              d={toPath(s.points)}
              fill="none"
              stroke={`var(--${s.tone})`}
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </g>
        ))}

        {labels.map((_, index) =>
          index % Math.ceil(labels.length / 7) === 0 ? (
            <text
              key={index}
              className="chart-label"
              x={padding.left + index * stepX}
              y={height - 8}
              textAnchor="middle"
            >
              {index + 1}
            </text>
          ) : null
        )}
      </svg>
      <div className="row-between tiny muted">
        <span>{formatValue(0)}</span>
        <span>{formatValue(max)}</span>
      </div>
    </div>
  );
}

/** Donut for share-of-total (top products, categories). */
export function Donut({
  slices,
  size = 168,
  centerLabel,
  centerValue,
}: {
  slices: Array<{ name: string; value: number; tone?: string }>;
  size?: number;
  centerLabel?: string;
  centerValue?: string;
}) {
  const total = slices.reduce((sum, s) => sum + s.value, 0);
  const palette = ["var(--neon)", "var(--cyan)", "var(--violet)", "var(--amber)", "var(--magenta)"];
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div className="row gap-5 flex-wrap" style={{ alignItems: "center" }}>
      <svg width={size} height={size} viewBox="0 0 140 140" role="img">
        <g transform="translate(70,70) rotate(-90)">
          <circle r={radius} fill="none" stroke="var(--surface-3)" strokeWidth={18} />
          {slices.map((slice, index) => {
            const fraction = total > 0 ? slice.value / total : 0;
            const dash = fraction * circumference;
            const element = (
              <circle
                key={slice.name}
                r={radius}
                fill="none"
                stroke={slice.tone ?? palette[index % palette.length]}
                strokeWidth={18}
                strokeDasharray={`${dash} ${circumference - dash}`}
                strokeDashoffset={-offset}
                strokeLinecap="butt"
              />
            );
            offset += dash;
            return element;
          })}
        </g>
        {centerValue && (
          <>
            <text x="70" y="68" textAnchor="middle" style={{ fontSize: 20, fontWeight: 800, fill: "var(--text)" }}>
              {centerValue}
            </text>
            <text x="70" y="86" textAnchor="middle" className="chart-label">
              {centerLabel}
            </text>
          </>
        )}
      </svg>
      <div className="stack-sm flex-1">
        {slices.slice(0, 6).map((slice, index) => (
          <div className="row-between gap-3" key={slice.name}>
            <span className="row gap-2 small">
              <span className="dot" style={{ background: slice.tone ?? palette[index % palette.length] }} />
              <span className="truncate" style={{ maxWidth: 190 }}>
                {slice.name}
              </span>
            </span>
            <span className="small bold nowrap">{money(slice.value)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Small inline trend for stat cards. */
export function Sparkline({ points, tone = "success", width = 90, height = 30 }: { points: number[]; tone?: string; width?: number; height?: number }) {
  if (points.length < 2) return null;
  const max = Math.max(...points, 1);
  const step = width / (points.length - 1);
  const path = points
    .map((value, index) => `${index === 0 ? "M" : "L"}${(index * step).toFixed(1)},${(height - (value / max) * (height - 4) - 2).toFixed(1)}`)
    .join(" ");
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <path d={path} fill="none" stroke={`var(--${tone})`} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function TrendPill({ value, suffix = "%" }: { value: number; suffix?: string }) {
  const up = value >= 0;
  return (
    <span className="badge" style={{ color: up ? "var(--neon)" : "var(--red)" }}>
      <Icon name={up ? "trendUp" : "trendDown"} size={14} />
      {`${up ? "+" : ""}${value.toFixed(1)}${suffix}`}
    </span>
  );
}

/** Day labels for charts: last N days as short dates. */
export function lastDaysLabels(days: number, formatter: (date: Date) => string = (d) => dateShort(d).slice(0, 5)): string[] {
  return Array.from({ length: days }).map((_, index) => {
    const date = new Date();
    date.setDate(date.getDate() - (days - 1 - index));
    return formatter(date);
  });
}
