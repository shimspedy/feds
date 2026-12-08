import { military } from './data';

export const groups = [
  { key: 'enlisted', title: 'Enlisted', prefix: 'E' },
  { key: 'warrant', title: 'Warrant officers', prefix: 'W' },
  { key: 'officer', title: 'Commissioned officers', prefix: 'O' },
  { key: 'officerPriorEnlisted', title: 'Officers with over 4 years of prior enlisted or warrant service', prefix: 'O' },
] as const;
export const tables = military.tables as Record<string, Record<string, number[]>>;
export const columns = military.columns as string[];
export const RANKS: Record<string, string> = {
  'E-1': 'Private / Seaman Recruit / Airman Basic', 'E-2': 'Private / Seaman Apprentice / Airman', 'E-3': 'Private First Class / Seaman / Airman First Class',
  'E-4': 'Specialist or Corporal / Petty Officer 3rd Class / Senior Airman', 'E-5': 'Sergeant / Petty Officer 2nd Class / Staff Sergeant',
  'E-6': 'Staff Sergeant / Petty Officer 1st Class / Technical Sergeant', 'E-7': 'Sergeant First Class / Chief Petty Officer / Master Sergeant',
  'E-8': 'Master Sergeant or First Sergeant / Senior Chief / Senior Master Sergeant', 'E-9': 'Sergeant Major / Master Chief / Chief Master Sergeant',
  'W-1': 'Warrant Officer 1', 'W-2': 'Chief Warrant Officer 2', 'W-3': 'Chief Warrant Officer 3', 'W-4': 'Chief Warrant Officer 4', 'W-5': 'Chief Warrant Officer 5',
  'O-1': 'Second Lieutenant / Ensign', 'O-2': 'First Lieutenant / Lieutenant (JG)', 'O-3': 'Captain / Lieutenant', 'O-4': 'Major / Lieutenant Commander',
  'O-5': 'Lieutenant Colonel / Commander', 'O-6': 'Colonel / Captain (Navy)', 'O-7': 'Brigadier General / Rear Admiral (lower half)',
  'O-8': 'Major General / Rear Admiral', 'O-9': 'Lieutenant General / Vice Admiral', 'O-10': 'General / Admiral',
  'O-1E': 'O-1 with prior enlisted service', 'O-2E': 'O-2 with prior enlisted service', 'O-3E': 'O-3 with prior enlisted service',
};
export const allGrades = groups.flatMap((g) => Object.keys(tables[g.key]).map((grade) => ({ grade, group: g.key })));
