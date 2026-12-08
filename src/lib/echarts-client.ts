// Client-side ECharts setup: tree-shaken modules, SVG renderer (crisp at any
// zoom, light on memory), the site's palette, and lazy init on scroll.
import * as echarts from 'echarts/core';
import { LineChart, BarChart } from 'echarts/charts';
import {
  GridComponent,
  TooltipComponent,
  LegendComponent,
  MarkLineComponent,
  MarkAreaComponent,
} from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';

echarts.use([
  LineChart, BarChart, GridComponent, TooltipComponent, LegendComponent, MarkLineComponent, MarkAreaComponent, SVGRenderer,
]);

const css = getComputedStyle(document.documentElement);
const v = (n: string, d: string) => css.getPropertyValue(n).trim() || d;
export const C = {
  accent: v('--accent', '#14614f'),
  accentSoft: v('--accent-soft', '#e2ede7'),
  ink: v('--ink', '#1f1b16'),
  ink2: v('--ink-2', '#5e554a'),
  ink3: v('--ink-3', '#6f665a'),
  line: 'rgba(31,27,22,0.08)',
  // Neutral steps for non-highlighted series, darkest first.
  steps: ['#8a7f72', '#b3a99c', '#cfc6ba', '#a1968a', '#c2b8ab'],
};
const MONO = "'IBM Plex Mono', ui-monospace, monospace";
const SANS = "'IBM Plex Sans', system-ui, sans-serif";

type Fmt = 'usd' | 'usd2' | 'pct' | 'num';
const formatters: Record<Fmt, (n: number) => string> = {
  usd: (n) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }),
  usd2: (n) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 }),
  pct: (n) => `${+n.toFixed(2)}%`,
  num: (n) => n.toLocaleString('en-US'),
};
const short = (n: number, f: Fmt) => {
  if (f === 'pct') return `${+n.toFixed(1)}%`;
  if (f === 'num') return n.toLocaleString('en-US');
  if (Math.abs(n) >= 1000) return `$${+(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}k`;
  return f === 'usd2' ? `$${n.toFixed(2)}` : `$${n}`;
};

function base(fmt: Fmt) {
  const f = formatters[fmt];
  const axis = {
    axisLine: { lineStyle: { color: 'rgba(31,27,22,0.18)' } },
    axisTick: { show: false },
    axisLabel: { color: C.ink3, fontFamily: MONO, fontSize: 11, margin: 12 },
    splitLine: { lineStyle: { color: C.line, type: [3, 4] } },
  };
  return {
    animationDuration: 500,
    animationEasing: 'cubicOut',
    animationDurationUpdate: 300,
    textStyle: { fontFamily: SANS, color: C.ink2 },
    color: [C.accent, ...C.steps],
    grid: { left: 8, right: 16, top: 36, bottom: 8, containLabel: true },
    legend: {
      top: 0,
      left: 0,
      icon: 'roundRect',
      itemWidth: 10,
      itemHeight: 10,
      itemGap: 16,
      textStyle: { color: C.ink2, fontSize: 12, fontFamily: SANS },
    },
    tooltip: {
      trigger: 'axis',
      confine: true,
      backgroundColor: '#fdfbf7',
      borderColor: 'rgba(31,27,22,0.12)',
      borderWidth: 1,
      padding: [8, 12],
      extraCssText: 'border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,0.08);',
      textStyle: { color: C.ink, fontFamily: SANS, fontSize: 13 },
      axisPointer: { type: 'line', lineStyle: { color: 'rgba(31,27,22,0.25)', type: [3, 3] } },
      valueFormatter: (x: number) => (x == null || Number.isNaN(x) ? '—' : f(x)),
    },
    xAxis: { ...axis, splitLine: { show: false } },
    yAxis: { ...axis, axisLine: { show: false }, axisLabel: { ...axis.axisLabel, formatter: (x: number) => short(x, fmt) } },
  };
}

// Deep merge: page options override the base theme.
function merge(a: any, b: any): any {
  if (Array.isArray(b)) return b.map((x, i) => (Array.isArray(a) ? merge(a[i] ?? a[0], x) : merge(a, x)));
  if (b && typeof b === 'object' && !(b instanceof Function)) {
    const out: any = { ...(a && typeof a === 'object' && !Array.isArray(a) ? a : {}) };
    for (const k of Object.keys(b)) out[k] = merge(out[k], b[k]);
    return out;
  }
  return b === undefined ? a : b;
}

// Pages describe series with a few plain keys; expand them into styled series.
function styleSeries(s: any, i: number) {
  const color = s.highlight ? C.accent : (s.color ?? C.steps[i % C.steps.length]);
  if (s.type === 'line') {
    return {
      symbol: 'circle',
      symbolSize: s.highlight ? 6 : 4,
      showSymbol: false,
      smooth: s.smooth ?? 0.25,
      step: s.step,
      lineStyle: { width: s.highlight ? 2.5 : 1.5, color },
      itemStyle: { color, borderColor: '#fdfbf7', borderWidth: 1.5 },
      emphasis: { focus: 'series', lineStyle: { width: s.highlight ? 3 : 2 } },
      ...(s.area
        ? {
            areaStyle: {
              color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: s.highlight ? 'rgba(20,97,79,0.18)' : 'rgba(138,127,114,0.14)' },
                { offset: 1, color: 'rgba(253,251,247,0)' },
              ]),
            },
          }
        : {}),
      ...s,
      color,
    };
  }
  if (s.type === 'bar') {
    return {
      barMaxWidth: 28,
      itemStyle: { borderRadius: s.horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0], color },
      emphasis: { itemStyle: { color: s.highlight ? '#0f4d3f' : '#8a7f72' } },
      ...s,
      color,
    };
  }
  return s;
}

function build(el: HTMLElement) {
  const id = el.dataset.echart!;
  const fmt = (el.dataset.fmt || 'usd') as Fmt;
  const raw = document.querySelector<HTMLScriptElement>(`script[data-option="${id}"]`);
  if (!raw) return;
  const opt = JSON.parse(raw.textContent || '{}');
  if (Array.isArray(opt.series)) {
    opt.series = opt.series.map((s: any, i: number) => {
      const out = styleSeries(s, i);
      // Bars: per-point highlight (e.g. the current year) via data[i].hl.
      if (s.type === 'bar' && Array.isArray(out.data)) {
        out.data = out.data.map((d: any) =>
          d && typeof d === 'object' && 'hl' in d
            ? { value: d.value, itemStyle: { color: d.hl ? C.accent : '#cfc6ba' } }
            : d,
        );
      }
      if (s.labels) {
        out.label = {
          show: true,
          position: s.horizontal ? 'right' : 'top',
          color: C.ink2,
          fontFamily: MONO,
          fontSize: 11,
          formatter: (p: any) => short(p.value, fmt),
        };
      }
      if (s.band) {
        out.markArea = {
          silent: true,
          itemStyle: { color: 'rgba(31,27,22,0.04)' },
          label: { color: C.ink3, fontFamily: MONO, fontSize: 11, position: 'insideTop', distance: 8 },
          data: [[{ name: s.band.label, xAxis: s.band.from }, { xAxis: s.band.to }]],
        };
        delete out.band;
      }
      delete out.highlight;
      delete out.labels;
      delete out.horizontal;
      delete out.area;
      return out;
    });
  }
  const option = merge(base(fmt), opt);
  // Floating range bars: an invisible "<name>-start" series stacked under each
  // visible one. Show the tooltip as "start – end" instead of the bar length.
  if (opt.rangeTooltip) {
    const f = formatters[fmt];
    option.tooltip.formatter = (items: any[]) => {
      const head = `<div style="font-weight:500;margin-bottom:4px">${items[0]?.axisValueLabel ?? ''}</div>`;
      const rows: string[] = [];
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (/-start$/.test(it.seriesName)) continue;
        const start = items.find((x) => x.seriesName.endsWith('-start') && opt.series[x.seriesIndex].stack === opt.series[it.seriesIndex].stack);
        const a = start ? start.value : 0;
        rows.push(`<div style="display:flex;gap:16px;justify-content:space-between"><span>${it.marker}${it.seriesName}</span><b style="font-weight:500">${f(a)} – ${f(a + it.value)}</b></div>`);
      }
      return head + rows.join('');
    };
    delete option.rangeTooltip;
  }
  // Value axes get compact money/percent labels whichever side they're on;
  // category axes keep plain labels and no grid lines.
  for (const k of ['xAxis', 'yAxis'] as const) {
    const ax = option[k];
    if (ax?.type === 'value') ax.axisLabel = { ...ax.axisLabel, formatter: (x: number) => short(x, fmt) };
    else if (ax?.type === 'category') ax.axisLabel = { ...ax.axisLabel, formatter: undefined };
  }
  if (!opt.legend) option.legend.show = (opt.series?.length ?? 0) > 1;
  if (option.legend.show !== false && (opt.series?.length ?? 0) > 1) option.grid.top = 44;
  const chart = echarts.init(el, undefined, { renderer: 'svg' });
  chart.setOption(option);
  new ResizeObserver(() => chart.resize()).observe(el);
}

export function mount() {
  const els = document.querySelectorAll<HTMLElement>('[data-echart]:not([data-ready])');
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        io.unobserve(e.target);
        build(e.target as HTMLElement);
      }
    },
    { rootMargin: '200px' },
  );
  els.forEach((el) => {
    el.dataset.ready = '1';
    io.observe(el);
  });
}
