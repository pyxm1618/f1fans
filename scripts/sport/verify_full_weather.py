"""Independent exact full-session coverage and source receipt consistency check.
No station or values are invented; source bytes verified by each collector and
checkpoints retain per-station receipt. IEM source is independently typed.
"""
import datetime as dt,hashlib,json,math,sys
from pathlib import Path
root=Path('public/sport/v1')
m=json.loads((root/'manifest.json').read_text())
p=root/'2026-weather.json';v=json.loads(p.read_text())
assert hashlib.sha256(p.read_bytes()).hexdigest()==m['files'][p.name]
s=json.loads((root/'2026.json').read_text());b=json.loads((root/'2026-sessions.json').read_text())
assert v['year']==s['year']==b['year'] and v['release']==s['release']==b['release']
counts={'stations':0,'sessions':0,'observations':0,'fieldsPresent':0,'NOAA':0,'IEM':0}
def t(x):return dt.datetime.fromisoformat(x.replace('Z','+00:00'))
for r in s['races']:
 n=str(r['round']); detail=b['detail'][n]
 wanted={k: t(day+'T'+time+':00Z')for k,day,time in r['sessions']if day and time and detail['results'].get(k)}
 entries=v['races'].get(n,{})
 assert set(entries)==set(wanted),(n,set(wanted)-set(entries))
 counts['stations']+=1
 checkpoint=json.loads((Path(sys.argv[1])/f'2026-{n}.json').read_text())['result']
 assert checkpoint['status']=='complete' and checkpoint['sessions']==entries
 for k,x in entries.items():
  start=wanted[k];assert x['raceId']==r['id'] and x['layout']==r['circuitLayoutId']and t(x['scheduledStartUTC'])==start
  assert isinstance(x['coordinate'],list) and len(x['coordinate'])==2 and 0<=x['distanceKm']<=85
  assert len(x['fileSHA256'])==64 and any(a.get('sha256')==x['fileSHA256'] and a.get('url')==x['sourceUrl'] and k in a.get('sessions',[]) for a in checkpoint['attempts'])
  if x['license']=='CC0 1.0':
   assert x['sourceUrl'].startswith('https://www.ncei.noaa.gov/oa/global-historical-climatology-network/hourly/access/by-year/2026/psv/')
   counts['NOAA']+=1
  else:
   assert x['provider']=='Iowa Environmental Mesonet' and x['license']=='Public domain' and x['licenseUrl']=='https://mesonet.agron.iastate.edu/disclaimer.php'
   assert x['sourceUrl'].startswith('https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?')
   counts['IEM']+=1
  dates=[t(o['time'])for o in x['observations']]
  assert dates==sorted(set(dates)) and all(start-dt.timedelta(hours=1)<=a<=start+dt.timedelta(hours=4 if k=='RACE' else 2)for a in dates)
  assert any(o['fields']['temperature']['value']is not None for o in x['observations'])
  for o in x['observations']:
   for key,f in o['fields'].items():
    if f['value']is not None:
     assert math.isfinite(f['value'])
     counts['fieldsPresent']+=1
     if f.get('sourceUnit')=='knots':assert abs(f['value']-float(f['sourceValue'])*.5144444444444445)<1e-8
  counts['sessions']+=1; counts['observations']+=len(dates)
assert counts['stations']==23 and counts['sessions']==v['coveredSessions']==114
print(json.dumps(counts,indent=2))
