'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ApexOptions } from 'apexcharts';

function useIsDarkTheme(): boolean {
  const [dark, setDark] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const el = document.documentElement;
    const sync = () => setDark(el.classList.contains('dark'));
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(el, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  return dark;
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Interpolates solid opaque colors from soft pastel tint up to saturated peak hue
 * so shorter columns stay crisp pastel periwinkle and taller peaks glow deep indigo.
 */
function computeIntensityColors(values: number[], peakRgb: [number, number, number] = [93, 102, 247]): string[] {
  const maxVal = Math.max(...values.map((v) => Number(v || 0)), 1);
  // Pastel floor tint blended with white (~72% white + 28% peak color)
  const lowRgb: [number, number, number] = [
    Math.round(255 - (255 - peakRgb[0]) * 0.28),
    Math.round(255 - (255 - peakRgb[1]) * 0.28),
    Math.round(255 - (255 - peakRgb[2]) * 0.28),
  ];

  return values.map((v) => {
    const t = Math.max(0, Math.min(1, Number(v || 0) / maxVal));
    const r = Math.round(lowRgb[0] + (peakRgb[0] - lowRgb[0]) * t);
    const g = Math.round(lowRgb[1] + (peakRgb[1] - lowRgb[1]) * t);
    const b = Math.round(lowRgb[2] + (peakRgb[2] - lowRgb[2]) * t);
    return `rgb(${r}, ${g}, ${b})`;
  });
}

function resolveAdaptiveColumnWidth(count: number, fallback?: string): string {
  if (count <= 1) return '16%';
  if (count === 2) return '24%';
  if (count <= 4) return '34%';
  if (count <= 8) return '48%';
  return fallback || '62%';
}

interface BaseApexWrapperProps {
  type: 'bar' | 'donut' | 'pie' | 'area' | 'line';
  series: any[];
  options: ApexOptions;
  height?: number | string;
  className?: string;
}

export function ModernApexCanvas({
  type,
  series,
  options,
  height = '100%',
  className,
}: BaseApexWrapperProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartInstanceRef = useRef<any>(null);

  const mergedOptions = useMemo<ApexOptions>(
    () => ({
      ...options,
      chart: {
        fontFamily: 'inherit',
        toolbar: { show: false },
        zoom: { enabled: false },
        parentHeightOffset: 0,
        animations: {
          enabled: true,
          speed: 300,
          animateGradually: { enabled: true, delay: 20 },
        },
        ...(options.chart || {}),
        type,
        height,
        background: 'transparent',
      },
    }),
    [options, type, height]
  );

  useEffect(() => {
    let active = true;
    const el = containerRef.current;
    if (!el || typeof window === 'undefined') return;

    (async () => {
      const mod = await import('apexcharts');
      const ApexChartsCtor = mod.default;
      if (!active || !el) return;

      if (chartInstanceRef.current) {
        try {
          chartInstanceRef.current.destroy();
        } catch {
          // ignore
        }
        chartInstanceRef.current = null;
      }

      const instance = new ApexChartsCtor(el, {
        ...mergedOptions,
        series,
      });
      chartInstanceRef.current = instance;
      await instance.render();
    })();

    return () => {
      active = false;
      if (chartInstanceRef.current) {
        try {
          chartInstanceRef.current.destroy();
        } catch {
          // ignore
        }
        chartInstanceRef.current = null;
      }
    };
  }, [mergedOptions, series]);

  return (
    <div
      ref={containerRef}
      className={className}
      style={{ width: '100%', height: typeof height === 'number' ? `${height}px` : height }}
    />
  );
}

export interface BarSeriesItem {
  name: string;
  data: number[];
  color?: string;
}

export function ModernBarChart({
  categories,
  series,
  horizontal = false,
  stacked = false,
  intensityShading = false,
  intensityRgb = [93, 102, 247],
  showLegend = true,
  showDataLabels = false,
  dataLabelSuffix = '',
  yTickFormatter,
  tooltipValueFormatter,
  colors,
  xLabelFontSize = '11px',
  height = '100%',
  columnWidth,
}: {
  categories: string[];
  series: BarSeriesItem[];
  horizontal?: boolean;
  stacked?: boolean;
  intensityShading?: boolean;
  intensityRgb?: [number, number, number];
  showLegend?: boolean;
  showDataLabels?: boolean;
  dataLabelSuffix?: string;
  yTickFormatter?: (val: number) => string;
  tooltipValueFormatter?: (val: number, seriesName: string) => string;
  colors?: string[];
  xLabelFontSize?: string;
  height?: number | string;
  columnWidth?: string;
}) {
  const isDark = useIsDarkTheme();
  const useDistributed = (intensityShading || Boolean(colors && colors.length > 0)) && series.length === 1;

  const palette = useMemo(() => {
    if (intensityShading && series.length === 1) {
      return computeIntensityColors(series[0]?.data || [], intensityRgb);
    }
    return colors || series.map((s) => s.color || '#5d66f7');
  }, [intensityShading, series, intensityRgb, colors]);

  const numericHeight = typeof height === 'number' ? height : undefined;
  const showCustomLegend = showLegend && series.length > 1 && !useDistributed;
  const canvasHeight = showCustomLegend && numericHeight ? Math.max(120, numericHeight - 24) : height;

  const options = useMemo<ApexOptions>(
    () => ({
      theme: { mode: isDark ? 'dark' : 'light' },
      colors: palette,
      plotOptions: {
        bar: {
          horizontal,
          distributed: useDistributed,
          borderRadius: stacked ? 2 : 4,
          borderRadiusApplication: stacked ? 'around' : 'end',
          columnWidth: resolveAdaptiveColumnWidth(categories.length, columnWidth),
          barHeight: '56%',
          dataLabels: { position: 'top' },
        },
      },
      dataLabels: {
        enabled: showDataLabels,
        formatter: (val: number) => (Number(val) > 0 ? `${val}${dataLabelSuffix}` : ''),
        offsetY: horizontal ? 0 : -16,
        offsetX: horizontal ? 14 : 0,
        style: {
          fontSize: '10px',
          fontWeight: 600,
          colors: [isDark ? '#cbd5e1' : '#334155'],
        },
      },
      stroke: {
        show: true,
        width: stacked ? 1 : 2,
        colors: [stacked ? (isDark ? '#0f172a' : '#ffffff') : 'transparent'],
      },
      fill: {
        type: 'solid',
        opacity: 1,
      },
      grid: {
        borderColor: isDark ? 'rgba(148,163,184,0.09)' : '#f1f5f9',
        strokeDashArray: 0,
        xaxis: { lines: { show: horizontal } },
        yaxis: { lines: { show: !horizontal } },
        padding: { top: showDataLabels ? 14 : 4, right: 16, left: 6, bottom: 0 },
      },
      xaxis: {
        categories,
        axisBorder: { show: false },
        axisTicks: { show: false },
        tickAmount: !horizontal && categories.length > 14 ? 12 : undefined,
        labels: {
          style: {
            colors: isDark ? '#94a3b8' : '#64748b',
            fontSize: xLabelFontSize,
            fontWeight: 500,
          },
          trim: !horizontal,
          maxHeight: 42,
          formatter: horizontal
            ? (val: string) => {
                const n = Number(val);
                return Number.isFinite(n) ? (Number.isInteger(n) ? n.toLocaleString('en-IN') : String(Math.round(n * 10) / 10)) : String(val ?? '');
              }
            : undefined,
        },
      },
      yaxis: {
        ...(horizontal ? {} : { min: 0, forceNiceScale: true }),
        axisBorder: { show: false },
        axisTicks: { show: false },
        labels: {
          style: {
            colors: isDark ? '#94a3b8' : '#64748b',
            fontSize: '11px',
            fontWeight: 500,
          },
          maxWidth: horizontal ? 175 : 62,
          formatter: (val: any) => {
            if (horizontal) return String(val ?? '');
            const n = Number(val);
            if (!Number.isFinite(n)) return String(val ?? '');
            if (yTickFormatter) return yTickFormatter(n);
            return Number.isInteger(n) ? n.toLocaleString('en-IN') : String(Math.round(n * 10) / 10);
          },
        },
      },
      legend: { show: false },
      states: {
        hover: { filter: { type: 'darken', value: 0.08 } as any },
      },
      tooltip: {
        shared: !useDistributed,
        intersect: false,
        custom: ({ series: sVals, dataPointIndex }: any) => {
          const cat = escapeHtml(categories[dataPointIndex] ?? '');
          const bg = isDark ? '#0f172a' : '#ffffff';
          const border = isDark ? '#334155' : '#e2e8f0';
          const titleClr = isDark ? '#f8fafc' : '#0f172a';
          const mutedClr = isDark ? '#94a3b8' : '#64748b';

          const items = series
            .map((s, idx) => {
              const val = Number(sVals?.[idx]?.[dataPointIndex] ?? 0);
              if (stacked && val === 0) return '';
              const color = useDistributed
                ? palette[dataPointIndex] || `rgb(${intensityRgb.join(',')})`
                : palette[idx] || '#5d66f7';
              const formatted = tooltipValueFormatter
                ? escapeHtml(tooltipValueFormatter(val, s.name))
                : val.toLocaleString('en-IN');
              return `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:2px 0;">
                <span style="display:flex;align-items:center;gap:5px;color:${mutedClr};font-size:11px;white-space:nowrap;">
                  <span style="width:7px;height:7px;border-radius:99px;background:${color};display:inline-block;flex-shrink:0;"></span>
                  ${escapeHtml(s.name)}
                </span>
                <span style="font-weight:600;color:${titleClr};font-size:11px;font-variant-numeric:tabular-nums;">${formatted}</span>
              </div>`;
            })
            .filter(Boolean);

          const gridStyle =
            items.length > 4
              ? 'display:grid;grid-template-columns:repeat(2,minmax(115px,1fr));column-gap:14px;row-gap:2px;'
              : 'display:flex;flex-direction:column;gap:2px;';

          return `<div style="background:${bg};border:1px solid ${border};border-radius:10px;padding:8px 11px;box-shadow:0 10px 28px -4px rgba(15,23,42,0.18);min-width:150px;z-index:9999;">
            <div style="font-weight:700;font-size:11.5px;color:${titleClr};margin-bottom:5px;padding-bottom:4px;border-bottom:1px solid ${border};">${cat}</div>
            <div style="${gridStyle}">${items.join('') || `<div style="font-size:11px;color:${mutedClr};">No records</div>`}</div>
          </div>`;
        },
      },
      chart: {
        type: 'bar',
        stacked,
      },
    }),
    [
      isDark,
      palette,
      horizontal,
      useDistributed,
      stacked,
      showDataLabels,
      dataLabelSuffix,
      categories,
      series,
      yTickFormatter,
      tooltipValueFormatter,
      xLabelFontSize,
      columnWidth,
      intensityRgb,
    ]
  );

  const apexSeries = useMemo(
    () => series.map((s) => ({ name: s.name, data: s.data })),
    [series]
  );

  return (
    <div className="relative z-30 w-full" style={{ height: numericHeight ? `${numericHeight}px` : height }}>
      {showCustomLegend && (
        <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 px-1 pb-1">
          {series.map((s, idx) => (
            <span key={s.name} className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-foreground/90">
              <span
                className="h-2.5 w-2.5 rounded-[3px] border-2 bg-transparent shrink-0"
                style={{ borderColor: palette[idx] || '#5d66f7' }}
              />
              {s.name}
            </span>
          ))}
        </div>
      )}
      <ModernApexCanvas type="bar" series={apexSeries} options={options} height={canvasHeight} />
    </div>
  );
}

export function ModernDonutChart({
  labels,
  series,
  colors,
  centerValue,
  centerLabel,
  donutSize = '74%',
  showLegend = false,
  tooltipFormatter,
  height = '100%',
}: {
  labels: string[];
  series: number[];
  colors: string[];
  centerValue?: string | number;
  centerLabel?: string;
  donutSize?: string;
  showLegend?: boolean;
  tooltipFormatter?: (val: number, label: string, total: number) => string;
  height?: number | string;
}) {
  const isDark = useIsDarkTheme();
  const total = useMemo(() => series.reduce((a, b) => a + Number(b || 0), 0), [series]);

  const options = useMemo<ApexOptions>(
    () => ({
      theme: { mode: isDark ? 'dark' : 'light' },
      labels,
      colors,
      stroke: {
        width: 2.5,
        colors: [isDark ? '#0f172a' : '#ffffff'],
      },
      dataLabels: { enabled: false },
      plotOptions: {
        pie: {
          expandOnClick: false,
          donut: {
            size: donutSize,
            labels: { show: false },
          },
        },
      },
      legend: {
        show: showLegend,
        position: 'bottom',
        fontSize: '11px',
        fontWeight: 600,
        markers: { size: 4.5, shape: 'square' },
        labels: { colors: isDark ? '#cbd5e1' : '#334155' },
      },
      tooltip: {
        custom: ({ series: sVals, seriesIndex }: any) => {
          const val = Number(sVals?.[seriesIndex] ?? 0);
          const label = labels[seriesIndex] || '';
          const color = colors[seriesIndex] || '#5d66f7';
          const bg = isDark ? '#0f172a' : '#ffffff';
          const border = isDark ? '#334155' : '#e2e8f0';
          const titleClr = isDark ? '#f8fafc' : '#0f172a';
          const mutedClr = isDark ? '#94a3b8' : '#64748b';
          const text = tooltipFormatter
            ? tooltipFormatter(val, label, total)
            : `${val.toLocaleString('en-IN')} (${total > 0 ? Math.round((val / total) * 1000) / 10 : 0}%)`;

          return `<div style="background:${bg};border:1px solid ${border};border-radius:10px;padding:7px 10px;box-shadow:0 8px 24px -4px rgba(15,23,42,0.16);display:flex;align-items:center;gap:8px;">
            <span style="width:9px;height:9px;border-radius:99px;background:${color};display:inline-block;flex-shrink:0;"></span>
            <div>
              <div style="font-weight:600;font-size:11px;color:${mutedClr};">${escapeHtml(label)}</div>
              <div style="font-weight:700;font-size:12px;color:${titleClr};font-variant-numeric:tabular-nums;">${escapeHtml(text)}</div>
            </div>
          </div>`;
        },
      },
      chart: { type: 'donut' },
    }),
    [isDark, labels, colors, donutSize, showLegend, tooltipFormatter, total]
  );

  return (
    <div
      className="relative w-full"
      style={{ height: typeof height === 'number' ? `${height}px` : height }}
    >
      <ModernApexCanvas type="donut" series={series} options={options} height={height} />
      {!showLegend && (centerValue !== undefined || centerLabel) && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-4">
          {centerValue !== undefined && (
            <span className="text-lg sm:text-xl font-bold tracking-tight text-foreground leading-none tabular-nums">
              {centerValue}
            </span>
          )}
          {centerLabel && (
            <span className="text-[9.5px] font-bold uppercase tracking-wider text-muted-foreground mt-1">
              {centerLabel}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export function ModernAreaChart({
  categories,
  series,
  showLegend = true,
  yTickFormatter,
  tooltipValueFormatter,
  colors,
  xLabelFontSize = '11px',
  height = '100%',
}: {
  categories: string[];
  series: BarSeriesItem[];
  showLegend?: boolean;
  yTickFormatter?: (val: number) => string;
  tooltipValueFormatter?: (val: number, seriesName: string) => string;
  colors?: string[];
  xLabelFontSize?: string;
  height?: number | string;
}) {
  const isDark = useIsDarkTheme();
  const palette = colors || series.map((s) => s.color || '#5d66f7');

  const numericHeight = typeof height === 'number' ? height : undefined;
  const showCustomLegend = showLegend && series.length > 0;
  const canvasHeight = showCustomLegend && numericHeight ? Math.max(120, numericHeight - 24) : height;

  const options = useMemo<ApexOptions>(
    () => ({
      theme: { mode: isDark ? 'dark' : 'light' },
      colors: palette,
      stroke: {
        curve: 'smooth',
        width: 2.5,
      },
      markers: {
        size: categories.length <= 31 ? 4.5 : 0,
        strokeWidth: 0,
        hover: { size: 6.5 },
      },
      fill: {
        type: 'gradient',
        gradient: {
          shadeIntensity: 0.15,
          opacityFrom: 0.14,
          opacityTo: 0.01,
          stops: [0, 95, 100],
        },
      },
      dataLabels: { enabled: false },
      grid: {
        borderColor: isDark ? 'rgba(148,163,184,0.09)' : '#f1f5f9',
        strokeDashArray: 0,
        xaxis: { lines: { show: true } },
        yaxis: { lines: { show: true } },
        padding: { top: 4, right: 20, left: 8, bottom: 0 },
      },
      xaxis: {
        categories,
        axisBorder: { show: false },
        axisTicks: { show: false },
        tickAmount: categories.length > 10 ? 10 : undefined,
        labels: {
          style: {
            colors: isDark ? '#94a3b8' : '#64748b',
            fontSize: xLabelFontSize,
            fontWeight: 500,
          },
          trim: true,
        },
      },
      yaxis: {
        min: 0,
        forceNiceScale: true,
        axisBorder: { show: true, color: isDark ? 'rgba(148,163,184,0.12)' : '#e2e8f0', width: 1 },
        axisTicks: { show: false },
        labels: {
          style: {
            colors: isDark ? '#94a3b8' : '#64748b',
            fontSize: '11px',
            fontWeight: 500,
          },
          formatter: (val: number) =>
            yTickFormatter
              ? yTickFormatter(val)
              : Number.isInteger(val)
              ? val.toLocaleString('en-IN')
              : String(Math.round(val * 10) / 10),
        },
      },
      legend: { show: false },
      tooltip: {
        shared: true,
        intersect: false,
        custom: ({ series: sVals, dataPointIndex }: any) => {
          const cat = escapeHtml(categories[dataPointIndex] ?? '');
          const bg = isDark ? '#0f172a' : '#ffffff';
          const border = isDark ? '#334155' : '#e2e8f0';
          const titleClr = isDark ? '#f8fafc' : '#0f172a';
          const mutedClr = isDark ? '#94a3b8' : '#64748b';

          const rows = series
            .map((s, idx) => {
              const val = Number(sVals?.[idx]?.[dataPointIndex] ?? 0);
              const color = palette[idx] || '#5d66f7';
              const formatted = tooltipValueFormatter
                ? escapeHtml(tooltipValueFormatter(val, s.name))
                : val.toLocaleString('en-IN');
              return `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;padding:2px 0;">
                <span style="display:flex;align-items:center;gap:6px;color:${mutedClr};font-size:11px;">
                  <span style="width:8px;height:8px;border-radius:99px;background:${color};display:inline-block;"></span>
                  ${escapeHtml(s.name)}
                </span>
                <span style="font-weight:600;color:${titleClr};font-size:11.5px;font-variant-numeric:tabular-nums;">${formatted}</span>
              </div>`;
            })
            .join('');

          return `<div style="background:${bg};border:1px solid ${border};border-radius:10px;padding:8px 11px;box-shadow:0 8px 24px -4px rgba(15,23,42,0.16);min-width:140px;">
            <div style="font-weight:700;font-size:11.5px;color:${titleClr};margin-bottom:5px;padding-bottom:4px;border-bottom:1px solid ${border};">${cat}</div>
            ${rows}
          </div>`;
        },
      },
      chart: { type: 'area' },
    }),
    [isDark, palette, categories, series, yTickFormatter, tooltipValueFormatter]
  );

  const apexSeries = useMemo(
    () => series.map((s) => ({ name: s.name, data: s.data })),
    [series]
  );

  return (
    <div className="relative z-30 w-full" style={{ height: numericHeight ? `${numericHeight}px` : height }}>
      {showCustomLegend && (
        <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 px-1 pb-1">
          {series.map((s, idx) => (
            <span key={s.name} className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-foreground/90">
              <span
                className="h-2.5 w-2.5 rounded-[3px] border-2 bg-transparent shrink-0"
                style={{ borderColor: palette[idx] || '#5d66f7' }}
              />
              {s.name}
            </span>
          ))}
        </div>
      )}
      <ModernApexCanvas type="area" series={apexSeries} options={options} height={canvasHeight} />
    </div>
  );
}

export interface ComboSeriesItem {
  name: string;
  type: 'column' | 'line' | 'area';
  data: number[];
  color?: string;
}

export function ModernComboChart({
  categories,
  series,
  showLegend = true,
  yTickFormatter,
  tooltipValueFormatter,
  xLabelFontSize = '11px',
  height = '100%',
}: {
  categories: string[];
  series: ComboSeriesItem[];
  showLegend?: boolean;
  yTickFormatter?: (val: number) => string;
  tooltipValueFormatter?: (val: number, seriesName: string) => string;
  xLabelFontSize?: string;
  height?: number | string;
}) {
  const isDark = useIsDarkTheme();
  const palette = useMemo(() => series.map((s) => s.color || '#5d66f7'), [series]);

  const numericHeight = typeof height === 'number' ? height : undefined;
  const showCustomLegend = showLegend && series.length > 0;
  const canvasHeight = showCustomLegend && numericHeight ? Math.max(120, numericHeight - 24) : height;

  const options = useMemo<ApexOptions>(
    () => ({
      theme: { mode: isDark ? 'dark' : 'light' },
      colors: palette,
      stroke: {
        width: series.map((s) => (s.type === 'column' ? 0 : 2.6)),
        curve: 'smooth',
      },
      plotOptions: {
        bar: {
          borderRadius: 5,
          borderRadiusApplication: 'end',
          columnWidth: resolveAdaptiveColumnWidth(categories.length, '48%'),
        },
      },
      fill: {
        opacity: series.map((s) => (s.type === 'column' ? 0.86 : s.type === 'area' ? 0.16 : 1)),
      },
      markers: {
        size: series.map((s) => (s.type === 'column' ? 0 : categories.length <= 24 ? 4.5 : 0)),
        strokeWidth: 0,
        hover: { size: 6.5 },
      },
      dataLabels: { enabled: false },
      grid: {
        borderColor: isDark ? 'rgba(148,163,184,0.09)' : '#f1f5f9',
        strokeDashArray: 0,
        xaxis: { lines: { show: false } },
        yaxis: { lines: { show: true } },
        padding: { top: 4, right: 20, left: 8, bottom: 0 },
      },
      xaxis: {
        categories,
        axisBorder: { show: false },
        axisTicks: { show: false },
        tickAmount: categories.length > 10 ? 10 : undefined,
        labels: {
          style: {
            colors: isDark ? '#94a3b8' : '#64748b',
            fontSize: xLabelFontSize,
            fontWeight: 500,
          },
          trim: true,
        },
      },
      yaxis: {
        min: 0,
        forceNiceScale: true,
        axisBorder: { show: false },
        axisTicks: { show: false },
        labels: {
          style: {
            colors: isDark ? '#94a3b8' : '#64748b',
            fontSize: '11px',
            fontWeight: 500,
          },
          formatter: (val: number) =>
            yTickFormatter
              ? yTickFormatter(val)
              : Number.isInteger(val)
              ? val.toLocaleString('en-IN')
              : String(Math.round(val * 10) / 10),
        },
      },
      legend: { show: false },
      tooltip: {
        shared: true,
        intersect: false,
        custom: ({ series: sVals, dataPointIndex }: any) => {
          const cat = escapeHtml(categories[dataPointIndex] ?? '');
          const bg = isDark ? '#0f172a' : '#ffffff';
          const border = isDark ? '#334155' : '#e2e8f0';
          const titleClr = isDark ? '#f8fafc' : '#0f172a';
          const mutedClr = isDark ? '#94a3b8' : '#64748b';

          const rows = series
            .map((s, idx) => {
              const val = Number(sVals?.[idx]?.[dataPointIndex] ?? 0);
              const color = palette[idx] || '#5d66f7';
              const formatted = tooltipValueFormatter
                ? escapeHtml(tooltipValueFormatter(val, s.name))
                : val.toLocaleString('en-IN');
              return `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;padding:2px 0;">
                <span style="display:flex;align-items:center;gap:6px;color:${mutedClr};font-size:11px;">
                  <span style="width:8px;height:8px;border-radius:99px;background:${color};display:inline-block;"></span>
                  ${escapeHtml(s.name)}
                </span>
                <span style="font-weight:600;color:${titleClr};font-size:11.5px;font-variant-numeric:tabular-nums;">${formatted}</span>
              </div>`;
            })
            .join('');

          return `<div style="background:${bg};border:1px solid ${border};border-radius:10px;padding:8px 11px;box-shadow:0 8px 24px -4px rgba(15,23,42,0.16);min-width:140px;">
            <div style="font-weight:700;font-size:11.5px;color:${titleClr};margin-bottom:5px;padding-bottom:4px;border-bottom:1px solid ${border};">${cat}</div>
            ${rows}
          </div>`;
        },
      },
      chart: { type: 'line' },
    }),
    [isDark, palette, categories, series, yTickFormatter, tooltipValueFormatter, xLabelFontSize]
  );

  const apexSeries = useMemo(
    () => series.map((s) => ({ name: s.name, type: s.type, data: s.data })),
    [series]
  );

  return (
    <div className="relative z-30 w-full" style={{ height: numericHeight ? `${numericHeight}px` : height }}>
      {showCustomLegend && (
        <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 px-1 pb-1">
          {series.map((s, idx) => (
            <span key={s.name} className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-foreground/90">
              <span
                className={
                  s.type === 'column'
                    ? 'h-2.5 w-2.5 rounded-[3px] shrink-0'
                    : 'h-2.5 w-2.5 rounded-[3px] border-2 bg-transparent shrink-0'
                }
                style={
                  s.type === 'column'
                    ? { backgroundColor: palette[idx] || '#5d66f7' }
                    : { borderColor: palette[idx] || '#0ea5e9' }
                }
              />
              {s.name}
            </span>
          ))}
        </div>
      )}
      <ModernApexCanvas type="line" series={apexSeries} options={options} height={canvasHeight} />
    </div>
  );
}
