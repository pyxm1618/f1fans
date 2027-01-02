"""Independent public-slice/source audit (not the generator)."""
import hashlib,json,sys,collections,datetime
from pathlib import Path
from zoneinfo import ZoneInfo
root=Path('public/sport')
src=Path(sys.argv[1]).read_bytes()
pub=json.loads((root/'editorial-facts-2026.json').read_text())
raw=json.loads(src)
assert hashlib.sha256(src).hexdigest()==pub['sourceInputSha256']
assert len(pub['events'])==len(raw['events'])==26
assert 'sourceReported' not in json.dumps(pub)
assert 'CC BY-SA 4.0' in pub['license']['ownAdaptedFacts']
for a,b in zip(pub['events'],raw['events']):
 assert (a['id'],a['kind'],a['year'],a['round'],a['raceId'],a['summary'],a['precision'],a['lap'],a['restartLap'],a['placement'])==(b['id'],b['kind'],b['season'],b['round'],b['raceId'],b['summaryZh'],b['precision'],b['lap'],b['restartRacingLap'],b['placement'])
 assert a['sources']==list(dict.fromkeys(b['sourceUrls']))
for a,b in zip(pub['strategies'],raw['reportedTyreStrategies']):
 assert (a['driver'],a['year'],a['round'],a['reportedSequence'],a['reportedCondition'],a['sourcePitLaps'],a['confidence'])==(b['driverId'],b['season'],b['round'],b['reportedCompoundSequence'],b['reportedSetCondition'],b['f1dbPitLaps'],b['confidence'])
 assert a['sources']==list(dict.fromkeys(b['sourceUrls']))
weather=Path(sys.argv[2]).read_bytes()
lic=Path(sys.argv[3]).read_bytes()
m=json.loads((root/'modelled-weather/manifest.json').read_text())
assert hashlib.sha256(weather).hexdigest()==m['provenance']['sourceSha256']
assert hashlib.sha256(lic).hexdigest()==m['provenance']['licenseSha256']
assert m['provenance']['license']=='CC BY-SA 4.0'
out={}; rawseasons={}
for y,h in m['files'].items():
 blob=(root/'modelled-weather'/f'{y}.json').read_bytes();assert hashlib.sha256(blob).hexdigest()==h
 data=json.loads(blob);assert data['year']==int(y)
 assert sorted(x['round'] for x in data['data'].values())==m['coverage'][y]
 out.update(data['data'])
seen=set(); excluded=[]
for line in weather.decode().splitlines():
 if not line or line.startswith('#'):continue
 y,n,day,c,lat,lon,tz,t,r,h,w=line.split('|');key=y+'/'+n
 assert key not in seen;seen.add(key)
 if y not in rawseasons:rawseasons[y]=json.loads((root/'v1'/f'{y}.json').read_text())
 s=rawseasons[y];race=next(a for a in s['races'] if a['round']==int(n))
 if key not in out:
  excluded.append(key)
  assert day!=(datetime.datetime.fromisoformat(race['date']+'T'+race['time']+':00+00:00').astimezone(ZoneInfo(tz)).date().isoformat() if race['time'] else race['date'])
  continue
 a=out[key]
 assert race['classified'] and race['grandPrixId'] and a['layout']==race['circuitLayoutId'] and a['circuitId']==race['circuitId']==c
 assert a['sourceDay']==day and a['timezone']==tz and a['release']==s['release']
 assert day==(datetime.datetime.fromisoformat(race['date']+'T'+race['time']+':00+00:00').astimezone(ZoneInfo(tz)).date().isoformat() if race['time'] else race['date'])
 assert a['coordinate']==list(map(float,[lat,lon]))
 assert [a['airMaxC'],a['rainMm'],a['rainHours'],a['windMaxKmh']]==list(map(float,[t,r,h,w]))
assert len(out)==1167==m['count'] and len(seen)==1168 and excluded==['2023/21']
print(json.dumps({'sourceEvents':len(pub['events']),'eventStations':len({r['round'] for r in pub['events']}),'eventsByKind':dict(collections.Counter(r['kind'] for r in pub['events'])),'strategies':len(pub['strategies']),'weatherExactRows':len(out),'weather2026':len(m['coverage']['2026']),'excludedLocalDayMismatch':excluded,'publicAssetLicenses':['CC BY-SA 4.0 editorial facts','CC BY-SA 4.0 modelled daily weather']},indent=2))
