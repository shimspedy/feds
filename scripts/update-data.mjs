#!/usr/bin/env node
// Pulls official federal pay data into src/data/. Safe to run repeatedly:
// past years are only fetched when missing, the current and next year are
// always re-checked, and a failed source keeps the data already on disk.
//
//   node scripts/update-data.mjs            # normal refresh
//   node scripts/update-data.mjs --full     # re-fetch every year
//   node scripts/update-data.mjs --only=gs,fws
//
// Sources
//   OPM salary tables      https://www.opm.gov/policy-data-oversight/pay-leave/salaries-wages/
//   DoD FWS wage data      https://wageandsalary.dcpas.osd.mil/WageData/wagedata/
//   GSA per diem files     https://www.gsa.gov/travel/plan-book/per-diem-rates/per-diem-files
//   Federal Register API   https://www.federalregister.gov/api/v1/agencies
//   DFAS basic pay         https://www.dfas.mil/MilitaryMembers/payentitlements/Pay-Tables/

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'src', 'data');
const UA = 'Mozilla/5.0 (compatible; fedspay-data-updater; +https://fedspay.com/about/)';
const args = process.argv.slice(2);
const FULL = args.includes('--full');
const ONLY = (args.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const want = (k) => !ONLY.length || ONLY.includes(k);
const NOW = new Date();
const THIS_YEAR = NOW.getUTCFullYear();
const FIRST_YEAR = 2014; // first year OPM serves as HTML tables (2011–2013 come from scripts/import-pdf-years.mjs)

const OPM = 'https://www.opm.gov/policy-data-oversight/pay-leave/salaries-wages';
const report = [];
const log = (...m) => console.log(...m);

// ---------------------------------------------------------------- helpers
async function get(url, { tries = 3, binary = false } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow' });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return binary ? Buffer.from(await r.arrayBuffer()) : await r.text();
    } catch (e) {
      last = e;
      await new Promise((res) => setTimeout(res, 800 * (i + 1)));
    }
  }
  throw new Error(`${url}: ${last?.message}`);
}

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k], k);
      }
    }),
  );
  return out;
}

const text = (html) =>
  html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&rsquo;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

const decode = (s) =>
  s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

async function readJSON(file, fallback = null) {
  try {
    return JSON.parse(await fs.readFile(path.join(DATA, file), 'utf8'));
  } catch {
    return fallback;
  }
}

async function writeJSON(file, obj) {
  const full = path.join(DATA, file);
  await fs.mkdir(path.dirname(full), { recursive: true });
  const next = JSON.stringify(obj, null, 1) + '\n';
  let prev = null;
  try {
    prev = await fs.readFile(full, 'utf8');
  } catch {}
  if (prev !== next) {
    await fs.writeFile(full, next);
    report.push(`updated ${file}`);
  }
}

// ------------------------------------------------- OPM grade/step tables
// One OPM table page -> { title, name, pct, increase, effective, grades }
function parseGradeTable(html) {
  const tableStart = html.search(/<table/i);
  if (tableStart < 0) return null;
  const head = text(html.slice(Math.max(0, tableStart - 4000), tableStart));
  const start = head.search(/Salary Table \d{4}-/i);
  if (start < 0) return null;
  const heading = head.slice(start).replace(/ Annual Rates by Grade and Step.*$/i, '').trim();
  const table = html.slice(tableStart, html.indexOf('</table>', tableStart));
  const grades = {};
  const capped = [];
  for (const row of table.split(/<tr/i).slice(1)) {
    const cells = [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => text(c[1]));
    if (!/^\d{1,2}$/.test(cells[0] || '')) continue;
    const raw = cells.slice(1, 11);
    const steps = raw.map((c) => Number(c.replace(/[$,*\s]/g, '')));
    if (steps.length === 10 && steps.every((n) => Number.isFinite(n) && n > 0)) {
      grades[cells[0]] = steps;
      raw.forEach((c, i) => c.includes('*') && capped.push(`${cells[0]}-${i + 1}`));
    }
  }
  if (!Object.keys(grades).length) return null;
  const pct = heading.match(/Locality Payment of ([\d.]+)%/i);
  const total = heading.match(/Total Increase:? ([\d.]+)%/i);
  const inc = heading.match(/Incorporating (?:the |an? )?([\d.]+)% General Schedule Increase/i);
  const nm =
    heading.match(/Locality Pay Area of (.+?)(?: Total Increase| Effective|$)/i) ||
    heading.match(/Locality Payment of [\d.]+% (?:for (?:the )?)?(.+?)(?: Total Increase| Effective|$)/i);
  const eff = heading.match(/Effective ((?:[A-Z][a-z]+|[A-Z]+) \d{4})/i);
  let name = nm ? nm[1].replace(/--/g, '–').trim() : null;
  if (name && name === name.toUpperCase()) {
    // Pre-2019 OPM tables are set in capitals; restore case but keep state codes.
    const cut = name.lastIndexOf(',');
    const place = cut > 0 ? name.slice(0, cut) : name;
    const states = cut > 0 ? name.slice(cut) : '';
    name = place.toLowerCase().replace(/(^|[\s\-–.(])([a-z])/g, (_, p, c) => p + c.toUpperCase()) + states;
  }
  const effective = eff ? eff[1][0] + eff[1].slice(1, eff[1].indexOf(' ')).toLowerCase() + eff[1].slice(eff[1].indexOf(' ')) : null;
  return {
    heading,
    name,
    pct: pct ? Number(pct[1]) : null,
    increase: total ? Number(total[1]) : inc ? Number(inc[1]) : null,
    effective,
    grades,
    ...(capped.length ? { capped } : {}),
  };
}

const PLAN_PAGES = {
  gs: { index: 'general-schedule', suffix: '' },
  leo: { index: 'law-enforcement-officer', suffix: ' (LEO)' },
  gw: { index: 'wildland-firefighter', suffix: ' (GW)' },
};

async function codesForYear(plan, year) {
  const yy = String(year).slice(2);
  const html = await get(`${OPM}/${year}/${PLAN_PAGES[plan].index}/`);
  if (!html) return null;
  const codes = new Set();
  const re = new RegExp(`${yy}Tables/html/([^"/]+?)\\.aspx`, 'g');
  for (const [, raw] of html.matchAll(re)) {
    const c = decodeURIComponent(raw);
    if (c.endsWith('_h')) continue;
    codes.add(c);
  }
  return codes.size ? [...codes] : null;
}

async function updateGradePlan(plan) {
  const years = [];
  for (let y = FIRST_YEAR; y <= THIS_YEAR + 1; y++) years.push(y);
  let changed = 0;
  for (const year of years) {
    const file = `${plan}/${year}.json`;
    const existing = await readJSON(file);
    if (existing && year < THIS_YEAR && !FULL) continue;
    let codes;
    try {
      codes = await codesForYear(plan, year);
    } catch (e) {
      report.push(`WARN ${plan} ${year}: index failed (${e.message}); kept existing`);
      continue;
    }
    if (!codes) continue; // year not published (yet)
    const yy = String(year).slice(2);
    const tables = {};
    let failed = 0;
    await pool(codes, 6, async (c) => {
      try {
        const html = await get(`${OPM}/salary-tables/${yy}Tables/html/${encodeURIComponent(c)}.aspx`);
        const t = html && parseGradeTable(html);
        if (!t) return;
        const key = c.replace(/ \((LEO|GW)\)$/, '');
        tables[key] = { code: key, ...t };
      } catch {
        failed++;
      }
    });
    if (!Object.keys(tables).length) {
      report.push(`WARN ${plan} ${year}: no tables parsed${existing ? '; kept existing' : ''}`);
      continue;
    }
    if (failed && existing) {
      report.push(`WARN ${plan} ${year}: ${failed} tables failed to download; kept existing`);
      continue;
    }
    const sorted = Object.fromEntries(Object.keys(tables).sort().map((k) => [k, tables[k]]));
    const any = Object.values(sorted)[0];
    await writeJSON(file, {
      plan,
      year,
      increase: any?.increase ?? null,
      effective: any?.effective ?? `January ${year}`,
      source: `${OPM}/${year}/${PLAN_PAGES[plan].index}/`,
      tables: sorted,
    });
    changed++;
    log(`${plan} ${year}: ${Object.keys(tables).length} tables`);
  }
  return changed;
}

// ------------------------------------------------ Executive / SES / SL-ST
const money = (s) => Number(String(s).replace(/[$,]/g, ''));
async function updateExec() {
  for (let year = FIRST_YEAR; year <= THIS_YEAR + 1; year++) {
    const file = `exec/${year}.json`;
    if ((await readJSON(file)) && year < THIS_YEAR && !FULL) continue;
    const yy = String(year).slice(2);
    const base = `${OPM}/salary-tables/${yy}Tables/exec/html`;
    try {
      const [ex, es, sl] = await Promise.all(['EX', 'ES', 'SLST'].map((f) => get(`${base}/${f}.aspx`)));
      if (!ex || !es) continue;
      const exT = text(ex.slice(ex.search(/<table/i)));
      const levels = {};
      for (const [, lvl, amt] of exT.matchAll(/Level (I{1,3}|IV|V) \$?([\d,]{6,})/g)) levels[lvl] ??= money(amt);
      const range = (html) => {
        if (!html) return null;
        const t = text(html.slice(html.search(/<table/i)));
        const w = t.match(/with a Certified [^$]*?\$([\d,]+) \$([\d,]+)/i);
        const wo = t.match(/without a Certified [^$]*?\$([\d,]+) \$([\d,]+)/i);
        return w ? { min: money(w[1]), maxCertified: money(w[2]), maxUncertified: wo ? money(wo[2]) : null } : null;
      };
      if (Object.keys(levels).length < 5) continue;
      await writeJSON(file, {
        year,
        source: `${OPM}/${year}/executive-senior-level/`,
        executiveSchedule: levels,
        ses: range(es),
        slst: range(sl),
      });
    } catch (e) {
      report.push(`WARN exec ${year}: ${e.message}`);
    }
  }
}

// ----------------------------------------------------- FWS (blue collar)
const DCPAS = 'https://wageandsalary.dcpas.osd.mil';
const MON = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
const parseDate = (s) => {
  const m = s.trim().match(/^(\d{1,2})([A-Z][a-z]{2})(\d{4})$/);
  return m ? new Date(Date.UTC(+m[3], MON[m[2]], +m[1])) : null;
};
const titleCase = (s) =>
  s
    .toLowerCase()
    .replace(/\b([a-z])/g, (c) => c.toUpperCase())
    .replace(/\b(Of|And)\b/g, (w) => w.toLowerCase())
    .replace(/\bSt\b/g, 'St')
    .replace(/-([a-z])/g, (_, c) => '-' + c.toUpperCase());

// DoD's schedule finder: state -> wage areas and county -> schedule mapping.
// It is an ASP.NET form, so keep its cookies and anti-forgery token.
async function fwsDirectory() {
  const jar = new Map();
  const req = async (url, body) => {
    const r = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: {
        'User-Agent': UA,
        Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '),
        ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Requested-With': 'XMLHttpRequest' } : {}),
      },
      body: body ? new URLSearchParams(body).toString() : undefined,
    });
    for (const c of r.headers.getSetCookie?.() ?? []) {
      const [kv] = c.split(';');
      const i = kv.indexOf('=');
      jar.set(kv.slice(0, i), kv.slice(i + 1));
    }
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.text();
  };
  const page = await req(`${DCPAS}/BWN/AFWageSchedules/`);
  const token = page.match(/__RequestVerificationToken" type="hidden" value="([^"]+)"/)?.[1];
  const states = [...page.matchAll(/<option value="([A-Z]{2})">([^<]+)/g)].map((m) => ({ st: m[1], name: m[2].trim() }));
  if (!token || !states.length) throw new Error('schedule finder form not found');
  const names = {};
  const counties = [];
  await pool(states, 3, async ({ st }) => {
    const body = { __RequestVerificationToken: token, SelectedState: st };
    await req(`${DCPAS}/BWN/AFWageScheduleStateSelected`, body);
    const html = await req(`${DCPAS}/BWN/AFWageScheduleTypeSelected`, { ...body, SelectedType: 'R' });
    for (const [, code, nm] of html.matchAll(/<option value="(\d{3})">\d{3} - ([^<]+)/g)) names[code] ??= decode(nm).trim();
    for (const [, base, sched, loc, county] of html.matchAll(
      /<option value="(\d{3}),(\d{3}),([A-Z]+),([^"]+)">/g,
    ))
      counties.push({ state: st, county: decode(county).trim(), area: base, schedule: sched, locality: loc });
  });
  counties.sort((a, b) => a.state.localeCompare(b.state) || a.county.localeCompare(b.county));
  return { names, counties };
}

async function updateFWS() {
  const prev = await readJSON('fws.json', { areas: {} });
  let dir = { names: {}, counties: prev.counties || [] };
  try {
    dir = await fwsDirectory();
    log(`fws directory: ${Object.keys(dir.names).length} areas, ${dir.counties.length} counties`);
  } catch (e) {
    report.push(`WARN fws directory: ${e.message}; kept existing county map`);
  }
  const idx = await get(`${DCPAS}/WageData/wagedata/`);
  const files = [...idx.matchAll(/HREF="\/WageData\/wagedata\/((\d{4})([A-Z][a-z]{2})(\d{2})wfa\.dat)"/gi)]
    .map((m) => ({ name: m[1], date: new Date(Date.UTC(+m[2], MON[m[3]], +m[4])) }))
    .filter((f) => f.date.getUTCFullYear() >= THIS_YEAR - 3)
    .sort((a, b) => a.date - b.date);

  // Area names: DoD's "latest schedules" page lists recent postings by code.
  const names = { ...(prev.names || {}), ...dir.names };
  try {
    const latest = await get(`${DCPAS}/BWN/LatestSchedulesAF/`);
    for (const [, code, nm] of latest.matchAll(/>\s*M?(\d{3})[A-Z]? ([A-Z][A-Z .,'()&/-]+?) \(([A-Z]{2,3})\)/g)) {
      const base = String(Number(code) % 200).padStart(3, '0');
      if (Number(code) >= 900) continue;
      names[base] ??= titleCase(nm.replace(/\s+(FLOATING PLANT|LOCK AND DAM)$/, '').trim());
    }
  } catch (e) {
    report.push(`WARN fws names: ${e.message}`);
  }

  // Newest regular (type 1) schedule per area code.
  const sched = {};
  for (const f of files) {
    let dat;
    try {
      dat = await get(`${DCPAS}/WageData/wagedata/${f.name}`);
    } catch (e) {
      report.push(`WARN fws ${f.name}: ${e.message}`);
      continue;
    }
    if (!dat) continue;
    const byArea = {};
    for (const line of dat.split(/\r?\n/)) {
      const p = line.split('|');
      // Type 1 is the regular schedule; some areas publish only type 2 (regular with Monroney rates).
      if (p.length < 17 || p[1].trim() !== 'R' || !['1', '2'].includes(p[3].trim())) continue;
      const type = Number(p[3].trim());
      const area = p[0].trim().padStart(3, '0');
      if (Number(area) >= 900) continue;
      const plan = { 1: 'WG', 2: 'WL', 3: 'WS' }[p[4].trim()];
      if (!plan) continue;
      const rates = [6, 8, 10, 12, 14].map((i) => Number(p[i]));
      const eff = parseDate(p[16]);
      const k = `${area}:${type}`;
      (byArea[k] ??= { area, type, effective: eff, survey: p[2].trim(), WG: {}, WL: {}, WS: {} })[plan][Number(p[5])] = rates;
    }
    for (const s of Object.values(byArea)) {
      const cur = sched[s.area];
      const newer = !cur || (s.effective && cur.effective && s.effective > cur.effective);
      const sameDayBetterType = cur && +s.effective === +cur.effective && s.type < cur.type;
      if (newer || sameDayBetterType) sched[s.area] = s;
    }
  }
  if (!Object.keys(sched).length) {
    report.push('WARN fws: no schedules parsed; kept existing');
    return;
  }
  const areas = {};
  for (const [code, s] of Object.entries(sched).sort()) {
    const base = String(Number(code) % 200).padStart(3, '0');
    areas[code] = {
      code,
      base,
      name: names[base] || `Wage area ${base}`,
      variant: code !== base,
      // Areas no longer in DoD's county finder were abolished or merged.
      active: dir.counties.length ? dir.counties.some((c) => c.schedule === code) : true,
      monroney: s.type === 2,
      effective: s.effective?.toISOString().slice(0, 10) ?? null,
      survey: s.survey,
      WG: s.WG,
      WL: s.WL,
      WS: s.WS,
    };
  }
  // Keep areas that dropped out of the 3-year window rather than deleting them.
  for (const [code, a] of Object.entries(prev.areas || {})) areas[code] ??= a;
  await writeJSON('fws.json', { source: `${DCPAS}/WageData/wagedata/`, names, areas, counties: dir.counties });
  log(`fws: ${Object.keys(areas).length} schedules`);
}

// -------------------------------------------------------------- per diem
async function updatePerDiem() {
  const ExcelJS = (await import('exceljs')).default;
  const page = await get('https://www.gsa.gov/travel/plan-book/per-diem-rates/per-diem-files');
  const links = [...page.matchAll(/href="([^"]*\/FY(\d{4})_?PerDiem(?:Master)?Rates[^"]*\.xlsx)"/gi)].map((m) => ({
    url: new URL(m[1], 'https://www.gsa.gov').href,
    fy: Number(m[2]),
  }));
  const fys = [...new Set(links.map((l) => l.fy))].sort((a, b) => b - a).slice(0, 2);
  const out = {};
  for (const fy of fys) {
    const link = links.find((l) => l.fy === fy);
    const buf = await get(link.url, { binary: true });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const ws = wb.worksheets[0];
    // Column order changes between years, so map columns by header text.
    const rows = [];
    let standard = null;
    let col = null;
    const cell = (c) => (c && typeof c === 'object' ? ('result' in c ? c.result : c.text ?? c.richText?.map((r) => r.text).join('')) : c);
    const yearRound = (b, e) => /^October 1\b/i.test(b) && /^September 30\b/i.test(e);
    const short = (s) => String(s).trim().replace(/,? \d{4}$/, '');
    ws.eachRow((row) => {
      const v = row.values.map(cell);
      if (!col) {
        const h = v.map((x) => String(x ?? '').toUpperCase());
        const at = (re) => h.findIndex((x) => re.test(x));
        if (at(/^STATE$/) >= 0) {
          col = {
            state: at(/^STATE$/),
            city: at(/DESTINATION/),
            county: at(/COUNTY/),
            begin: at(/SEASON BEGIN/),
            end: at(/SEASON END/),
            lodging: at(/LODGING/),
            mie: at(/M&IE/),
          };
        }
        return;
      }
      const lodging = v[col.lodging];
      const mie = v[col.mie];
      if (typeof lodging !== 'number' || typeof mie !== 'number') return;
      if (!standard && /Standard CONUS/i.test(String(v[col.city] ?? v[col.state] ?? ''))) {
        standard = { lodging, mie };
        return;
      }
      const state = String(v[col.state] ?? '').trim();
      if (!/^[A-Z]{2}$/.test(state)) return;
      const b = String(v[col.begin] ?? '').trim();
      const e = String(v[col.end] ?? '').trim();
      rows.push({
        state,
        city: String(v[col.city]).trim(),
        county: String(v[col.county] ?? '').trim(),
        season: b && !yearRound(b, e) ? `${short(b)} – ${short(e)}` : '',
        lodging,
        mie,
      });
    });
    out[fy] = { fy, source: link.url, effective: `October 1, ${fy - 1}`, standard, rows };
    log(`per diem FY${fy}: ${rows.length} rows`);
  }
  if (!Object.keys(out).length) throw new Error('no per diem files found');
  // CONUS M&IE breakdown table (meal amounts and the 75% first/last-day rate).
  const prev = (await readJSON('perdiem.json')) || {};
  let mie = prev.mie;
  try {
    const html = await get('https://www.gsa.gov/travel/plan-book/per-diem-rates/mie-breakdowns');
    const t = text((html.match(/<table[\s\S]*?<\/table>/i) || [''])[0]);
    const rows = [...t.matchAll(/\$(\d+) \$(\d+) \$(\d+) \$(\d+) \$(\d+) \$([\d.]+)/g)].map((m) => m.slice(1).map(Number));
    if (rows.length >= 3) mie = Object.fromEntries(rows.map(([total, b, l, d, inc, fl]) => [total, { b, l, d, inc, fl }]));
  } catch (e) {
    report.push(`WARN M&IE breakdown: ${e.message}`);
  }
  await writeJSON('perdiem.json', { ...out, ...(mie ? { mie } : {}) });
}

// --------------------------------------------------------------- agencies
async function updateAgencies() {
  const raw = JSON.parse(await get('https://www.federalregister.gov/api/v1/agencies'));
  const agencies = raw
    .filter((a) => a.name && a.slug)
    .map((a) => ({
      id: a.id,
      slug: a.slug,
      name: a.name.trim(),
      short: a.short_name || null,
      parent: a.parent_id || null,
      url: /^https?:\/\//i.test(a.agency_url || '') ? a.agency_url : null, // only http(s) links
      description: a.description ? text(a.description).slice(0, 600) : null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  if (agencies.length < 100) throw new Error(`only ${agencies.length} agencies`);
  await writeJSON('agencies.json', { source: 'https://www.federalregister.gov/api/v1/agencies', agencies });
  log(`agencies: ${agencies.length}`);
}

// ------------------------------------------------------- military (DFAS)
// DFAS refuses most automated requests. When it answers, the tables are
// parsed; when it doesn't, the existing military.json stays in place and the
// run says so, so a stale year is visible in the workflow log.
async function updateMilitary() {
  const prev = await readJSON('military.json');
  const base = 'https://www.dfas.mil/Military-Members/payentitlements/Pay-Tables/Basic-Pay';
  const pages = { officer: 'CO', officerPriorEnlisted: 'CO_FE', warrant: 'WO', enlisted: 'EM' };
  const tables = {};
  let year = null;
  try {
    for (const [key, slug] of Object.entries(pages)) {
      const html = await get(`${base}/${slug}/`, { tries: 1 });
      if (!html) throw new Error(`${slug} missing`);
      const y = text(html).match(/Effective January 1, (\d{4})/);
      if (y) year = Number(y[1]);
      const g = {};
      for (const t of html.split(/<table/i).slice(1)) {
        for (const row of t.split(/<tr/i).slice(1)) {
          const cells = [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => text(c[1]));
          const gm = (cells[0] || '').match(/^([OWE]-\d+E?)/);
          if (!gm) continue;
          g[gm[1]] = (g[gm[1]] || []).concat(cells.slice(1).map((v) => (/^[\d,.]+$/.test(v) ? Number(v.replace(/,/g, '')) : 0)));
        }
      }
      tables[key] = g;
    }
  } catch (e) {
    report.push(`NOTE military: DFAS not reachable from this runner (${e.message}); kept ${prev?.year ?? 'no'} data`);
    return;
  }
  if (!year || (prev && year < prev.year)) return;
  // Notes (E-1 under 4 months, caps) are year-specific; drop them when the year changes.
  const keep = prev && prev.year === year ? { notes: prev.notes, raise: prev.raise } : {};
  await writeJSON('military.json', { columns: prev?.columns, ...keep, year, effective: `January 1, ${year}`, source: prev?.source, tables });
}

// ------------------------------------------------------------------- main
const jobs = [
  ['gs', () => updateGradePlan('gs')],
  ['leo', () => updateGradePlan('leo')],
  ['gw', () => updateGradePlan('gw')],
  ['exec', updateExec],
  ['fws', updateFWS],
  ['perdiem', updatePerDiem],
  ['agencies', updateAgencies],
  ['military', updateMilitary],
];
let errors = 0;
for (const [name, fn] of jobs) {
  if (!want(name)) continue;
  try {
    log(`== ${name}`);
    await fn();
  } catch (e) {
    errors++;
    report.push(`ERROR ${name}: ${e.message}`);
  }
}
const meta = (await readJSON('meta.json')) || {};
meta.checkedAt = NOW.toISOString();
if (report.some((r) => r.startsWith('updated'))) meta.changedAt = NOW.toISOString();
await writeJSON('meta.json', meta);
console.log('\n' + (report.length ? report.join('\n') : 'no changes'));
// Fail the run only if every source failed, so one flaky host never blocks the rest.
process.exit(errors && errors === jobs.filter(([n]) => want(n)).length ? 1 : 0);
