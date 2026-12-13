"use client";

import { CHART, layoutChart } from "@/lib/labs/chart";
import type { TestSeries } from "@/lib/labs/trends";
import type { LanguageCode } from "@/lib/languages";
import styles from "./labs.module.css";

function monthYear(iso: string, lang: LanguageCode): string {
  const [y, m, d] = iso.split("-").map(Number);
  try {
    return new Intl.DateTimeFormat(lang, { month: "short", year: "numeric" }).format(new Date(y, m - 1, d));
  } catch {
    return new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric" }).format(new Date(y, m - 1, d));
  }
}

/**
 * The results drawn in date order. Hidden from screen readers: the results
 * list under it says the same, and is what they read. Each point's column is a
 * large tap area that opens the same paper as its row in the list. Shapes are
 * placed with SVG attributes and coloured with CSS classes (no inline styles).
 */
export function TrendChart({ series, lang, onOpenPaper }: { series: TestSeries; lang: LanguageCode; onOpenPaper: (paperId: string) => void }) {
  if (series.points.length < 2) return null;
  const { width, height, left, right, bottom } = CHART;
  const layout = layoutChart(series);
  const labels = layout.points.length <= 6;
  return (
    <div className={styles.chart} aria-hidden="true">
      <svg viewBox={`0 0 ${width} ${height}`} className={styles.chartSvg} focusable="false">
        {layout.band && <rect className={styles.band} x={left} width={width - left - right} y={layout.band.yTop} height={Math.max(0, layout.band.yBottom - layout.band.yTop)} />}
        {layout.ticks.map((tk) => (
          <g key={tk.label}>
            <line className={styles.grid} x1={left} x2={width - right} y1={tk.y} y2={tk.y} />
            <text className={styles.tick} x={left - 6} y={tk.y + 4} textAnchor="end">
              {tk.label}
            </text>
          </g>
        ))}
        <line className={styles.axis} x1={left} x2={width - right} y1={height - bottom} y2={height - bottom} />
        <polyline className={styles.line} points={layout.points.map((p) => `${p.x},${p.y}`).join(" ")} />
        {layout.points.map((p, i) => (
          <g key={`${p.paperId}-${i}`}>
            <circle className={p.level ? styles.dotFlag : styles.dot} cx={p.x} cy={p.y} r={6} />
            {labels && (
              <text className={styles.dotLabel} x={p.x} y={p.y - 12} textAnchor="middle">
                {p.label}
              </text>
            )}
          </g>
        ))}
        {layout.dates.map((d) => (
          <text key={d.date} className={styles.tick} x={d.x} y={height - bottom + 20} textAnchor="middle">
            {monthYear(d.date, lang)}
          </text>
        ))}
        {layout.points.map((p, i) => (
          <rect
            key={`tap-${p.paperId}-${i}`}
            className={styles.tap}
            x={p.tapFrom}
            y={0}
            width={p.tapTo - p.tapFrom}
            height={height}
            onClick={() => onOpenPaper(p.paperId)}
          />
        ))}
      </svg>
    </div>
  );
}
