// Federal holidays under 5 U.S.C. 6103, with the observed-day rule from
// 5 U.S.C. 6103(b) and Executive Order 11582: a holiday on Saturday is
// observed Friday, on Sunday it is observed Monday.

export type Holiday = {
  name: string;
  slug: string;
  date: Date; // legal date
  observed: Date; // day off for most full-time employees
  note?: string;
  dcOnly?: boolean;
};

const d = (y: number, m: number, day: number) => new Date(Date.UTC(y, m, day));
const nth = (y: number, m: number, weekday: number, n: number) => {
  const first = d(y, m, 1).getUTCDay();
  return d(y, m, 1 + ((weekday - first + 7) % 7) + (n - 1) * 7);
};
const last = (y: number, m: number, weekday: number) => {
  const lastDay = d(y, m + 1, 0);
  return d(y, m, lastDay.getUTCDate() - ((lastDay.getUTCDay() - weekday + 7) % 7));
};
const observe = (dt: Date) => {
  const w = dt.getUTCDay();
  return w === 6 ? new Date(+dt - 864e5) : w === 0 ? new Date(+dt + 864e5) : dt;
};

export function holidays(year: number): Holiday[] {
  const list: Omit<Holiday, 'observed'>[] = [
    { name: "New Year's Day", slug: 'new-years-day', date: d(year, 0, 1) },
    { name: 'Birthday of Martin Luther King, Jr.', slug: 'martin-luther-king-jr-day', date: nth(year, 0, 1, 3) },
    { name: "Washington's Birthday", slug: 'washingtons-birthday', date: nth(year, 1, 1, 3), note: 'Often called Presidents Day; the law names it Washington’s Birthday' },
    { name: 'Memorial Day', slug: 'memorial-day', date: last(year, 4, 1) },
    ...(year >= 2021
      ? [{ name: 'Juneteenth National Independence Day', slug: 'juneteenth', date: d(year, 5, 19), note: 'Federal holiday since 2021' }]
      : []),
    { name: 'Independence Day', slug: 'independence-day', date: d(year, 6, 4) },
    { name: 'Labor Day', slug: 'labor-day', date: nth(year, 8, 1, 1) },
    { name: 'Columbus Day', slug: 'columbus-day', date: nth(year, 9, 1, 2) },
    { name: 'Veterans Day', slug: 'veterans-day', date: d(year, 10, 11) },
    { name: 'Thanksgiving Day', slug: 'thanksgiving-day', date: nth(year, 10, 4, 4) },
    { name: 'Christmas Day', slug: 'christmas-day', date: d(year, 11, 25) },
  ];
  // Inauguration Day: January 20 every fourth year (Jan 21 if the 20th is a
  // Sunday), a holiday only for employees in the Washington, DC area.
  if ((year - 1965) % 4 === 0) {
    const inaug = d(year, 0, 20).getUTCDay() === 0 ? d(year, 0, 21) : d(year, 0, 20);
    list.splice(2, 0, {
      name: 'Inauguration Day',
      slug: 'inauguration-day',
      date: inaug,
      dcOnly: true,
      note: 'Only for employees in the Washington, DC area (5 U.S.C. 6103(c)); not moved when it falls on a Saturday',
    });
  }
  return list.map((h) => ({ ...h, observed: h.dcOnly ? h.date : observe(h.date) }));
}

const fmt = (o: Intl.DateTimeFormatOptions) => (dt: Date) => dt.toLocaleDateString('en-US', { timeZone: 'UTC', ...o });
export const longDate = fmt({ weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
export const shortDate = fmt({ month: 'short', day: 'numeric' });
export const weekday = fmt({ weekday: 'long' });
export const iso = (dt: Date) => dt.toISOString().slice(0, 10);
