"""Usage: python3 src/st-extract.py <workbook.xlsx> <FROM YYYY-MM-DD> <THROUGH YYYY-MM-DD> <out.json>

Reads the Sales Tracker 2026 workbook (exported as .xlsx by the Google Drive connector's download_file_content,
read only; see docs/ROUTINE.md step 3b) and saves the tab `Inputs` rows dated FROM..THROUGH as
  {"source": ..., "exported_at": ..., "from": ..., "through": ..., "rows": [[closer, "YYYY-MM-DD", close1, rev, cash], ...]}
with close1 = column J (Close 1), rev = V (Rev. Gen.), cash = W (Cash Collected), the cached values the sheet shows.
Close 2 and Close 3 are not counted, the same as the sheet's Sales Person tab and the 2M tracker.
"""
import datetime as dt
import json
import os
import sys

import openpyxl

path, frm, thr, out = sys.argv[1:5]
d0, d1 = dt.date.fromisoformat(frm), dt.date.fromisoformat(thr)

wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
if 'Inputs' not in wb.sheetnames:
    sys.exit(f'no Inputs tab in {path}: {wb.sheetnames}')
rows = wb['Inputs'].iter_rows(values_only=True)
head = [str(h or '').strip() for h in next(rows)]
want = {'Closer': None, 'Date': None, 'Close 1': None, 'Rev. Gen.': None, 'Cash Collected': None}
for name in want:
    if name not in head:
        sys.exit(f'Inputs has no "{name}" column (header: {head[:26]})')
    want[name] = head.index(name)


def day(v):
    if isinstance(v, dt.datetime):
        return v.date()
    if isinstance(v, dt.date):
        return v
    if isinstance(v, (int, float)) and v > 30000:  # sheet serial
        return dt.date(1899, 12, 30) + dt.timedelta(days=int(v))
    if isinstance(v, str):
        for f in ('%m/%d/%y', '%m/%d/%Y', '%m-%d-%y', '%m-%d-%Y', '%Y-%m-%d'):
            try:
                return dt.datetime.strptime(v.strip(), f).date()
            except ValueError:
                pass
    return None


def num(v):
    if v is None or v == '':
        return 0
    if isinstance(v, (int, float)):
        return v
    s = str(v).replace('$', '').replace(',', '').strip()
    return 0 if s in ('', '-') else float(s)


picked, bad_dates = [], []
for r in rows:
    name = str(r[want['Closer']] or '').strip()
    if not name:
        continue
    d = day(r[want['Date']])
    if d is None:
        if any(num(r[want[c]]) for c in ('Close 1', 'Rev. Gen.', 'Cash Collected')):
            bad_dates.append([name, str(r[want['Date']])])
        continue
    if d0 <= d <= d1:
        picked.append([name, d.isoformat(), num(r[want['Close 1']]), round(num(r[want['Rev. Gen.']])), round(num(r[want['Cash Collected']]))])

json.dump({'source': 'Sales Tracker 2026 (1Y7LCecej4lj2XNfVw0b_9L0KAp7Qj8WKeYM711UGsp0), tab Inputs',
           'exported_at': dt.datetime.fromtimestamp(os.path.getmtime(path), dt.timezone.utc).isoformat(timespec='seconds'),
           'from': frm, 'through': thr, 'rows': picked, 'bad_dates': bad_dates},
          open(out, 'w'), indent=0)
print(f'{len(picked)} Inputs rows {frm}..{thr} -> {out}' + (f'; {len(bad_dates)} rows with numbers but no readable date: {bad_dates}' if bad_dates else ''))
