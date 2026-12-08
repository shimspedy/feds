#!/usr/bin/env node
// One-time importer for GS years OPM only publishes as PDF (2011–2013).
// Those tables never change, so the output is committed and the weekly
// updater never re-fetches them. Needs `pdftotext` (poppler).
//
//   node scripts/import-pdf-years.mjs 2011 2012 2013

import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const years = process.argv.slice(2).map(Number).filter(Boolean);
if (!years.length) years.push(2011, 2012, 2013);

for (const year of years) {
  const url = `https://www.opm.gov/policy-data-oversight/pay-leave/salaries-wages/${year}/general-schedule/saltbl.pdf`;
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; fedspay-data-updater)' } });
  if (!r.ok) {
    console.error(`${year}: HTTP ${r.status}`);
    continue;
  }
  const tmp = path.join(await fs.mkdtemp(path.join(os.tmpdir(), 'fedspay-')), 'saltbl.pdf');
  await fs.writeFile(tmp, Buffer.from(await r.arrayBuffer()));
  const txt = execFileSync('pdftotext', ['-layout', tmp, '-'], { encoding: 'utf8', maxBuffer: 64 << 20 });

  const tables = {};
  for (const block of txt.split(/(?=SALARY TABLE \d{4}-)/).slice(1)) {
    const code = block.match(/^SALARY TABLE \d{4}-([A-Z]+)/)?.[1];
    if (!code) continue;
    const head = block.slice(0, block.indexOf('Annual Rates')).replace(/\s+/g, ' ').trim();
    const grades = {};
    const capped = [];
    for (const raw of block.split('\n')) {
      const line = raw.replace(/\$/g, '');
      const m = line.match(/^\s*(\d{1,2})\s+([\d,]+ ?\*?(?:\s+[\d,]+ ?\*?){9})(?:\s+(?:VARIES|[\d,]+))?\s*$/);
      if (!m) continue;
      const cells = m[2].trim().split(/\s+(?=\d)/);
      grades[m[1]] = cells.map((n) => Number(n.replace(/[,*\s]/g, '')));
      cells.forEach((c, i) => c.includes('*') && capped.push(`${m[1]}-${i + 1}`));
    }
    if (Object.keys(grades).length !== 15) continue;
    const pct = head.match(/LOCALITY PAYMENT OF ([\d.]+)%/i);
    const nm = head.match(/LOCALITY PAY AREA OF (.+?)(?: RATES FROZEN| EFFECTIVE|$)/i) || head.match(/LOCALITY PAYMENT OF [\d.]+% (?:FOR )?(?:THE )?(STATE OF [A-Z]+|REST OF U\.S\.)/i);
    let name = nm ? nm[1].replace(/\s*\(SEE .*$/i, '').trim() : null;
    if (name) {
      const cut = name.lastIndexOf(',');
      const place = cut > 0 ? name.slice(0, cut) : name;
      name = place.toLowerCase().replace(/(^|[\s\-–.(])([a-z])/g, (_, p, c) => p + c.toUpperCase()).replace(/\b(Of|The)\b/g, (w) => w.toLowerCase()) + (cut > 0 ? name.slice(cut) : '');
      name = name.replace(/--/g, '–');
    }
    tables[code] = {
      code,
      heading: head.replace(/ Applicable locations.*$/, ''),
      name,
      pct: pct ? Number(pct[1]) : null,
      increase: 0,
      effective: `January ${year}`,
      grades,
      ...(capped.length ? { capped } : {}),
    };
  }
  const out = {
    plan: 'gs',
    year,
    increase: 0,
    effective: `January ${year}`,
    source: url,
    note: 'Pay frozen at 2010 levels (Pub. L. 111-322 and later appropriations)',
    tables: Object.fromEntries(Object.keys(tables).sort().map((k) => [k, tables[k]])),
  };
  await fs.writeFile(path.join(ROOT, 'src/data/gs', `${year}.json`), JSON.stringify(out, null, 1) + '\n');
  console.log(`${year}: ${Object.keys(tables).length} tables`);
}
