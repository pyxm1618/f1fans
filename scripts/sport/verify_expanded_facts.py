"""Independently check extended product tables against both pinned raw source archives."""
import collections,hashlib,json,sys,tarfile
from pathlib import Path
root=Path('public/sport/v1')
manifest=json.load(open(root/'manifest.json'))
src=[]
for i,f in enumerate(sys.argv[1:3]):
 assert hashlib.sha256(Path(f).read_bytes()).hexdigest()==manifest['releases'][i]['sha256']
 with tarfile.open(f) as z:src.append(json.load(z.extractfile('package/data/f1db.json')))
beta={(r['year'],r['round']):r for r in src[1]['races']}
counts=collections.Counter(); seen=set(); books={}; seasons={}
def decode(a,kind):return [dict(zip(manifest['columns'][kind],r+[None]*(len(manifest['columns'][kind])-len(r)))) for r in a]
def project(r,kind):return {k:r.get(k) for k in manifest['columns'][kind]}
def ident(r):return (r['driverId'],r['constructorId'],r['driverNumber'])
for r in src[0]['races']:
 y,n=r['year'],r['round']
 if y>2026:continue
 if y not in books:books[y]=json.load(open(root/f'{y}-sessions.json'))['detail']
 d=books[y][str(n)];b=beta[y,n]
 assert all(r[k]==b[k] for k in ['id','grandPrixId','circuitId','circuitLayoutId'])
 counts['races']+=1
 for t,k in [('fast','fastestLaps'),('pit','pitStops'),('dotd','driverOfTheDayResults')]:
  assert decode(d[t],t)==[project(a,t) for a in r.get(k)or[]]
  counts[t]+=len(d[t])
 for session,prefix,l,leader in [('RACE','race','laps','leadingLaps'),('SPRINT','sprintRace','sprintRaceLaps','sprintLeadingLaps')]:
  classes=r.get(prefix+'Results')or[]
  assert decode(d['results'].get(session,[]),'sessions')==[project(a,'sessions') for a in classes]
  counts['classifications']+=len(classes)
  counts['intervals']+=sum(a.get('interval') is not None for a in classes)
  counts['penaltyValues']+=sum(a.get('timePenalty') is not None for a in classes)
  sections=d.get('historicalExtras',{}).get(session,{})
  lead=sections.get('leading',{}); source=b.get(leader)or[]
  if not source:
   assert not lead; continue
  assert 'rows' in lead,(y,n,session,lead)
  out=decode(lead['rows'],'lead'); assert out==[project(a,'lead') for a in source]
  laps=[v for a in out for v in range(a['fromLap'],a['toLap']+1)]
  assert laps==list(range(1,lead['laps']+1))
  for a in out:assert ident(a) in {ident(v) for v in classes}
  grouped=collections.Counter()
  for v in out:grouped[ident(v)]+=v['lapsLed']
  for v,nlaps in grouped.items():
   assert [x['lapsLed'] for x in b[prefix+'Results'] if ident(x)==v]==[nlaps]
  p1old=[x for x in classes if x['positionNumber']==1];p1new=[x for x in b[prefix+'Results'] if x['positionNumber']==1]
  if len(p1old)==len(p1new)==1:
   assert p1old[0]['laps']==p1new[0]['laps']==lead['laps']
  else:assert r[l]==b[l]==lead['laps']
  counts[session+'RecordedSessions']+=1;counts['segments']+=len(out);counts['leaderLaps']+=lead['laps']
  if session=='SPRINT':
   if 'fast' in sections:
    assert decode(sections['fast'],'fast')==[project(a,'fast') for a in b['sprintFastestLaps']]
    counts['sprintFastSessions']+=1
   else:counts['sprintFastAbsent']+=1
for i,source in enumerate(src):
 for s in source['seasons']:
  y=s['year']
  if (i==0 and y>2026) or (i==1 and y!=2027):continue
  current=json.load(open(root/f'{y}.json'))
  raw=[(e,c) for e in s['entrants']or[] for c in e['constructors']or[]]
  assert len(current['technical'])==len(raw)
  for a,(ent,c) in zip(current['technical'],raw):
   assert (a['entrantId'],a['constructorId'],a['engineManufacturerId'])==(ent['entrantId'],c['constructorId'],c.get('engineManufacturerId'))
   for key,sourceKey,idKey in [('chassis','chassis','chassisId'),('engines','engines','engineId'),('tyres','tyreManufacturers','tyreManufacturerId')]:
    assert a[key]==[{'id':v[idKey],'rounds':v.get('rounds')} for v in c.get(sourceKey)or[]]
   counts['technicalRows']+=1
  indexed={r['id']:r for r in source['races'] if r['year']==y}
  for race in current['races']:
   rawRace=indexed[race['id']]
   for key in ('distance','scheduledLaps','scheduledDistance','sprintRaceLaps','sprintRaceDistance','sprintRaceScheduledLaps','sprintRaceScheduledDistance','circuitType','direction','qualifyingFormat','sprintQualifyingFormat','driversChampionshipDecider','constructorsChampionshipDecider'):
    assert race.get(key)==rawRace.get(key),(y,race['round'],key)
    counts['raceSpecificationFields']+=1
  if y==2027:
   assert all(not v.get('historicalExtras') for v in json.load(open(root/'2027-sessions.json'))['detail'].values())
   circuits={c['id']:[c.get('latitude'),c.get('longitude')] for c in source['circuits']}
   for race in current['races']:
    assert race.get('forecastCoordinate')==circuits[race['circuitId']]
    counts['forecastCoordinates']+=1
env=json.load(open('sport/historicalEnvironment.json'))
for y in (2026,2027):
 for r in json.load(open(root/f'{y}.json'))['races']:
  layout=r['circuitLayoutId'];a=env['layouts'][layout];blob=Path('public/sport/layouts',layout+'.svg').read_bytes()
  assert a['sha256']==hashlib.sha256(blob).hexdigest()
  assert a['blob']==hashlib.sha1(b'blob '+str(len(blob)).encode()+b'\0'+blob).hexdigest()
  counts['verifiedLayoutRaceBindings']+=1
assert len(env['layouts'])==28 # 27 modern identifiers + historical Yas Marina-1.
for key,w in env['weather'].items():
 y,n=key.split('/');r=next(x for x in json.load(open(root/f'{y}.json'))['races'] if x['round']==int(n))
 assert w['layout']==r['circuitLayoutId'] and w['date']==r['date']
 assert all(o['time'].startswith(r['date']) for o in w['observations'])
 counts['weatherObservations']+=len(w['observations'])
assert counts['RACERecordedSessions']==1172 and counts['SPRINTRecordedSessions']==30
print(json.dumps({'checks':dict(counts),'uniqueLayouts':len(env['layouts'])},indent=2))
