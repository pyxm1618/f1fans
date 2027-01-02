"""Independent pinned-source and actual JS comparison for A2 fixes, zero network."""
import collections,datetime as dt,hashlib,json,subprocess,sys,tarfile
from zoneinfo import ZoneInfo
from pathlib import Path
root=Path('public/sport/v1');manifest=json.loads((root/'manifest.json').read_text())
actual=json.loads(subprocess.check_output(['node','--import','tsx','tests/sport/a2-corpus.mjs']))
source_history=collections.defaultdict(set)
source_observed=collections.defaultdict(set)
kinds={'PQ':'preQualifying','FP1':'freePractice1','FP2':'freePractice2','FP3':'freePractice3','FP4':'freePractice4','Q1':'qualifying1','Q2':'qualifying2','QUALIFYING':'qualifying','SQ':'sprintQualifying','SPRINT':'sprintRace','WU':'warmingUp','RACE':'race'}
j=lambda v:json.dumps(v,ensure_ascii=False,separators=(',',':'))
h=lambda a:hashlib.sha256('\n'.join(sorted(a)).encode()).hexdigest()
counts=collections.Counter(); shared=[];cross=[]
for index,path in enumerate(sys.argv[1:3]):
 src=Path(path)
 assert hashlib.sha256(src.read_bytes()).hexdigest()==manifest['releases'][index]['sha256']
 with tarfile.open(src) as z:raw=json.load(z.extractfile('package/data/f1db.json'))
 byyear=collections.defaultdict(list)
 for race in raw['races']:byyear[race['year']].append(race)
 for s in raw['seasons']:
  y=s['year']
  if index==0 and y>2026 or index==1 and y!=2027:continue
  counts['seasons']+=1
  product=json.loads((root/f"{y}.json").read_text());book=json.loads((root/f"{y}-sessions.json").read_text())['detail']
  a=actual[str(y)];expected_roster=[];nom={};events=[];race_rows=sorted(byyear[y],key=lambda r:r['round'])
  def nomination(key):return nom.setdefault(key,[False,False])
  for entrant in s['entrants'] or []:
   for team in entrant['constructors'] or []:
    for driver in team['drivers'] or []:
     driverid,teamid=driver['driverId'],team['constructorId'];rounds=driver.get('rounds')or[]
     expected_roster.append([driverid,teamid,rounds,driver.get('testDriver'),entrant['entrantId'],team.get('engineManufacturerId')])
     source_history['drivers:'+driverid].add(y);source_history['constructors:'+teamid].add(y)
     for round in rounds:
      if round not in {r['round'] for r in race_rows}:continue
      v=nomination((round,driverid,teamid));v[0]=True;v[1]|=driver.get('testDriver') is True
  assert product['roster']==expected_roster,y
  for r in race_rows:
   n=r['round']; counts['raceCount']+=1; source_history['circuits:'+r['circuitId']].add(y)
   prod_r=next(x for x in product['races'] if x['round']==n);render=next(x for x in a['races'] if x['round']==n)
   ids=list(dict.fromkeys(x['driverId'] for x in r['raceResults']or[] if x['positionNumber']==1))
   assert prod_r['winners']==render['winners']==ids
   assert prod_r['classified']==render['classified']==bool(r['raceResults'])
   if len(ids)>1:shared.append([y,n,ids])
   day=r['date']
   if r['time']:
    day=dt.datetime.fromisoformat(day+'T'+r['time']+'+00:00').astimezone(ZoneInfo('Asia/Shanghai')).date().isoformat()
    if day[5:7]!=r['date'][5:7]:cross.append([y,n,r['date'],day])
   assert render['day']==day,(y,n,render,day)
   if any(r.get(prefix+'Results') for prefix in kinds.values()):source_observed['circuits:'+r['circuitId']].add(y)
   for session,prefix in kinds.items():
    rows=r.get(prefix+'Results')or[]
    got=book[str(n)]['results'].get(session,[])
    cols=manifest['columns']['sessions']
    assert [[x.get(k)for k in cols]for x in rows]==[x+[None]*(len(cols)-len(x))for x in got],(y,n,session)
    for x in rows:
     counts['sessionClassificationRows']+=1
     if session=='RACE':counts['raceClassificationRows']+=1
     d,c=x['driverId'],x['constructorId']
     source_history['drivers:'+d].add(y);source_history['constructors:'+c].add(y)
     source_observed['drivers:'+d].add(y);source_observed['constructors:'+c].add(y)
     nomination((n,d,c))
     events.append(j([n,d,c,session,x.get('positionText') if isinstance(x.get('positionText'),str) else '状态未收录',x.get('sharedCar') is True,bool((x.get('laps')or 0)>0 or x.get('time'))]))
   for kind,name in [('ts','constructorStandings'),('ds','driverStandings')]:
    cols=manifest['columns'][kind];got=book[str(n)][kind]
    assert [[x.get(k)for k in cols]for x in r.get(name)or[]]==[x+[None]*(len(cols)-len(x))for x in got]
  assert len(events)==a['eventCount'] and h(events)==a['eventHash'],(y,'event rows')
  assert len(nom)==a['relations'] and h([j([*key,*v])for key,v in nom.items()])==a['nominationHash'],(y,'nomination/actual relation')
  counts['raceRelations']+=len(nom)
  for kind,name,idkey in [('ts','constructorStandings','constructorId'),('ds','driverStandings','driverId')]:
   source=s.get(name)or[];rendered=[x for x in a['standings'] if x['kind']==kind]
   cols=manifest['columns'][kind]
   assert [[x.get(k)for k in cols]for x in source]==[x+[None]*(len(cols)-len(x))for x in product[kind]]
   assert len(rendered)==len(source)
   for row,v in zip(source,rendered):
    def key(r):return (r[idkey],r.get('engineManufacturerId') if kind=='ts' else None)
    bucket=[r for r in source if key(r)==key(row)];amb=len(bucket)>1
    assert [v['entity'],v['engine'],v['position'],v['points'],v['ambiguous']]==[*key(row),row['positionText'],row['points'],amb],(y,kind,v,row)
    counts['standingRows']+=1;counts['unresolvedIdentities']+=amb
    want=[]
    for r in race_rows:
     same=[q for q in r.get(name)or[] if key(q)==key(row)]
     want.append([same[0]['positionText'],same[0]['points']] if len(same)==1 and not amb else None)
    assert v['trends']==want,(y,kind,v)
    counts['trendCells']+=len(want)
assert len(actual)==counts['seasons']
arc=json.loads((root/'archive.json').read_text())
assert {k:set(v)for k,v in arc['seasons'].items()}==dict(source_history)
assert {k:set(v)for k,v in arc['observedSeasons'].items()}==dict(source_observed)
print(json.dumps({'checks':counts,'sharedWinners':shared,'beijingCrossMonthRaces':cross,'archiveIdentities':len(source_history),'observedArchiveIdentities':len(source_observed),'observedArchiveSeasons':sum(map(len,source_observed.values()))},ensure_ascii=False,indent=2))
