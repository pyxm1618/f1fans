"""Build same-origin fact slices from two immutable CC BY 4.0 releases.
Usage: python3 scripts/sport/import_f1db.py stable.tgz beta.tgz [output]
No network; unknown downloads/schema, incomplete identity and namespace collisions fail.
"""
import hashlib, json, sys, tarfile
from pathlib import Path
from collections import defaultdict
from datetime import date
BASE=Path(__file__).resolve().parents[2]
LOCK=[
 ("2026.23.0","7022e151425230121c92fcedf0f5705b9bd1cfe8b93b0fa2a855e47145bef665","v6.5.0","4f8f4ad5fe1a35295485ba50e293751a361b33d368747fc4231fe17add2460b8","2026-12-06T21:45:59Z"),
 ("2027.0.0-beta1","49cf46308c83199cc28551e36a2979456b9b4bc10dd7360a53ac4fc9e76b4324","v7.0.0","58e32459350c013af91f63c9577dd2a15ecf99a6daa0fe85a5c82d43c348864c","2026-12-28T11:45:10Z")]
# Fields are deliberately allow-listed; no photos, media URLs, artwork or editorial text.
FIELDS={
 'sessions':'positionText driverId constructorId driverNumber time q1 q2 q3 laps gap points gridPositionText polePosition reasonRetired pitStops sharedCar engineManufacturerId',
 'grid':'positionText driverId constructorId driverNumber',
 'fast':'positionText driverId lap time',
 'pit':'driverId lap timeMillis stop',
 'ds':'positionText driverId points',
 'ts':'positionText constructorId points engineManufacturerId',
}
PREFIXES={'PQ':'preQualifying','FP1':'freePractice1','FP2':'freePractice2','FP3':'freePractice3','FP4':'freePractice4','Q1':'qualifying1','Q2':'qualifying2','QUALIFYING':'qualifying','SQ':'sprintQualifying','SPRINT':'sprintRace','WU':'warmingUp','RACE':'race'}
def compact(rows,kind):
    out=[]
    for row in rows or []:
        a=[row.get(k) for k in FIELDS[kind].split()]
        while a and a[-1] is None:a.pop()
        out.append(a)
    return out
def snap(z,lock):
    tag,digest,version,schema,_=lock
    if hashlib.sha256(Path(z).read_bytes()).hexdigest()!=digest:raise ValueError('Unexpected release archive '+tag)
    with tarfile.open(z) as t:
        sc=t.extractfile('package/data/f1db.schema.json').read()
        if hashlib.sha256(sc).hexdigest()!=schema or json.loads(sc)['$id']!=f'https://www.f1db.com/schema/{version}/single/f1db.schema.json':raise ValueError('Unsupported schema')
        if json.load(t.extractfile('package/package.json'))['version']!=tag:raise ValueError('Wrong package')
        return json.load(t.extractfile('package/data/f1db.json'))
def emit(path,v):
    path.parent.mkdir(parents=True,exist_ok=True); path.write_text(json.dumps(v,ensure_ascii=False,separators=(',',':'),allow_nan=False)+'\n')
def build(stable,beta,out):
    years={}; history={}; profiles={}; champs={}
    for idx,z in enumerate((stable,beta)):
        version=LOCK[idx][0]; data=snap(z,LOCK[idx])
        if idx==0:
            for key in ('drivers','constructors','circuits'):
                profiles[key]={r['id']:r['name'] for r in data[key]}
        else:
            for key in profiles:
                for r in data[key]: profiles[key].setdefault(r['id'],r['name'])
        for s in data['seasons']:
            y=s['year']
            if (idx==0 and y>2026) or (idx==1 and y!=2027):continue
            roster=[]
            for ent in s['entrants'] or []:
                for c in ent['constructors'] or []:
                    for dr in c['drivers'] or []:
                        roster.append([dr['driverId'],c['constructorId'],dr.get('rounds') or [],dr.get('testDriver'),ent['entrantId'],c.get('engineManufacturerId')])
            seas={'year':y,'release':version,'races':[],'ds':compact(s['driverStandings'],'ds'),'ts':compact(s['constructorStandings'],'ts'),'roster':roster}
            years[y]=version
            detail={}
            for r in sorted((v for v in data['races'] if v['year']==y),key=lambda r:r['round']):
                n=str(r['round'])
                if n in detail:raise ValueError('duplicate race '+str(y)+'/'+n)
                date.fromisoformat(r['date']); sessions=[]; results={}
                for kind,p in PREFIXES.items():
                    d=r.get('date' if kind=='RACE' else p+'Date'); tm=r.get('time' if kind=='RACE' else p+'Time'); rows=r.get(p+'Results')
                    if not(d or rows):continue
                    sessions.append([kind,d,tm]); results[kind]=compact(rows,'sessions')
                sessions.sort(key=lambda a: (a[1] or r['date'],a[2] or '24:00', list(PREFIXES).index(a[0])))
                ds,ts=compact(r['driverStandings'],'ds'),compact(r['constructorStandings'],'ts')
                race={k:r[k] for k in ('id','round','grandPrixId','circuitId','circuitLayoutId','date','time','courseLength','turns','laps')}
                race.update({'sessions':sessions,'winners':list(dict.fromkeys(v['driverId'] for v in (r['raceResults'] or []) if v.get('positionNumber')==1)),'classified':bool(r.get('raceResults'))})
                for table in results.values():
                    for row in table:
                        for identity,id in [('drivers',row[1]),('constructors',row[2])]:
                            years_of=history.setdefault(identity+':'+id,[])
                            if y not in years_of:years_of.append(y)
                seas['races'].append(race)
                detail[n]={'results':results,'grid':compact(r.get('startingGridPositions'),'grid'),'sprintGrid':compact(r.get('sprintStartingGridPositions'),'grid'),'fast':compact(r.get('fastestLaps'),'fast'),'pit':compact(r.get('pitStops'),'pit'),'ds':ds,'ts':ts}
            for dr,team,rs,is_test,entrant,engine in roster:
                for key,id in [('drivers',dr),('constructors',team)]:
                    if y not in history.setdefault(key+':'+id,[]):history[key+':'+id].append(y)
            for r in seas['races']:
                h=history.setdefault('circuits:'+r['circuitId'],[])
                if y not in h:h.append(y)
            if idx==1 and (seas['ds'] or seas['ts'] or any(r['winners'] or r['classified'] for r in seas['races'])):raise ValueError('beta cannot publish standings/results')
            champs[y]=[next((r[1] for r in seas['ds'] if r[0]=='1'),None),next((r[1] for r in seas['ts'] if r[0]=='1'),None)]
            emit(out/f'{y}.json',seas);emit(out/f'{y}-sessions.json',{'year':y,'release':version,'detail':detail})
    emit(out/'archive.json',{'profiles':profiles,'seasons':history,'champions':champs})
    emit(out/'manifest.json',{'files':{p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(out.glob('*.json')) if p.name!='manifest.json'},'seasons':years,'latest':max(years),'releases':[{ 'tag':'v'+r[0],'sha256':r[1],'schema':r[2],'schemaSha256':r[3],'published':r[4],'license':'CC-BY-4.0','url':'https://github.com/f1db/f1db/releases/tag/v'+r[0]} for r in LOCK],'columns':{k:v.split() for k,v in FIELDS.items()}})
if __name__=='__main__':build(sys.argv[1],sys.argv[2],Path(sys.argv[3]) if len(sys.argv)>3 else BASE/'public/sport/v1')
