"""Build same-origin fact slices from two immutable CC BY 4.0 releases.
Usage: python3 scripts/sport/import_f1db.py stable.tgz beta.tgz [output]
No network; unknown downloads/schema, incomplete identity and namespace collisions fail.
"""
import hashlib, json, sys, tarfile
from pathlib import Path
from collections import defaultdict
from datetime import date
BASE=Path(__file__).resolve().parents[2]
CHAMPION_EVIDENCE='f1db-season-championshipWon-v1'
LOCK=[
 ("2026.23.0","7022e151425230121c92fcedf0f5705b9bd1cfe8b93b0fa2a855e47145bef665","v6.5.0","4f8f4ad5fe1a35295485ba50e293751a361b33d368747fc4231fe17add2460b8","2026-12-06T21:45:59Z"),
 ("2027.0.0-beta1","49cf46308c83199cc28551e36a2979456b9b4bc10dd7360a53ac4fc9e76b4324","v7.0.0","58e32459350c013af91f63c9577dd2a15ecf99a6daa0fe85a5c82d43c348864c","2026-12-28T11:45:10Z")]
# Fields are deliberately allow-listed; no photos, media URLs, artwork or editorial text.
FIELDS={
 'sessions':'positionText driverId constructorId driverNumber time q1 q2 q3 laps gap points gridPositionText polePosition reasonRetired pitStops sharedCar engineManufacturerId interval timePenalty tyreManufacturerId qualificationPositionText fastestLap driverOfTheDay grandSlam gapLaps timeMillis gapMillis intervalMillis timePenaltyMillis',
 'grid':'positionText driverId constructorId driverNumber',
 'fast':'positionText driverId lap time constructorId driverNumber timeMillis gap interval',
 'pit':'driverId lap timeMillis stop constructorId driverNumber time',
 'lead':'driverId constructorId driverNumber fromLap toLap lapsLed',
 'dotd':'positionText driverId constructorId driverNumber percentage',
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
def confirmed_champion(standings,key):
    """Official season classification, not a ranking/remaining-round heuristic.
    Multiple contradictory winners or missing identities are not confirmed.
    Require an actual JSON true rather than a truthy string or integer."""
    won=[r.get(key) for r in standings or [] if r.get('championshipWon') is True]
    return won[0] if len(won)==1 and isinstance(won[0],str) and won[0] else None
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
def identity(row):
    return tuple(row.get(k) for k in ('driverId','constructorId','driverNumber'))
def historical_extras(stable,beta):
    # Historical classification remains stable. The beta supplies only separately
    # attributed facts absent in the stable schema. Do not blend a mismatched race.
    if not beta or any(stable.get(k)!=beta.get(k) for k in ('id','year','round','grandPrixId','circuitId','circuitLayoutId')):return {}
    result={}
    for session,prefix,leads,laps,fast in (
        ('RACE','race','leadingLaps','laps','fastestLaps'),
        ('SPRINT','sprintRace','sprintLeadingLaps','sprintRaceLaps','sprintFastestLaps')):
        old=stable.get(prefix+'Results') or []; new=beta.get(prefix+'Results') or []
        if not old or not new:continue
        if stable.get(laps)!=beta.get(laps):continue
        rows=beta.get(leads) or []; segs=[]; counts=defaultdict(int); next_lap=1; valid=bool(rows)
        old_ids={identity(v) for v in old}
        for r in rows:
            k=identity(r); begin,end,count=(r.get(a) for a in ('fromLap','toLap','lapsLed'))
            if k not in old_ids or not all(isinstance(n,int) and n>0 for n in (begin,end,count)) or begin!=next_lap or end-begin+1!=count:
                valid=False;break
            next_lap=end+1;counts[k]+=count;segs.append(r)
        # Shared driving in early races: the race-level distance is authoritative.
        # Where a sole winner completed fewer than scheduled, use the actual
        # winner's independently agreeing lap count (e.g. shortened sprint).
        winners=lambda r:[v for v in r if v.get('positionNumber')==1]
        a,b=winners(old),winners(new); total=stable.get(laps)
        if len(a)==len(b)==1 and a[0].get('laps')==b[0].get('laps') and isinstance(a[0].get('laps'),int):
            total=a[0]['laps']
        if next_lap-1!=total:valid=False
        for k,n in counts.items():
            actual=[v.get('lapsLed') for v in new if identity(v)==k]
            if len(actual)!=1 or actual[0]!=n:valid=False
        if valid:
            result.setdefault(session,{})['leading']={'laps':total,'rows':compact(segs,'lead')}
        elif rows:
            result.setdefault(session,{})['leading']={'invalid':True}
        if session=='SPRINT':
            xs=beta.get(fast) or []
            # Validate exact car identity and lap against both sources. No
            # RACE substitution and no speculative fastest lap for unclassified sessions.
            if xs and all(
                len([v for v in old if identity(v)==identity(x)])==1 and
                len([v for v in new if identity(v)==identity(x)])==1 and
                (x.get('lap') is None or isinstance(x['lap'],int) and 0<x['lap']<=total)
                for x in xs
            ):
                result.setdefault(session,{})['fast']=compact(xs,'fast')
    return result
def build(stable,beta,out,lock=LOCK):
    years={}; history={}; observed={}; profiles={}; champs={}
    snapshots=(snap(stable,lock[0]),snap(beta,lock[1]))
    base_year=int(lock[0][0][:4]); next_year=int(lock[1][0][:4]); assert next_year==base_year+1
    beta_races={(r['year'],r['round']):r for r in snapshots[1]['races']}

    for idx,z in enumerate((stable,beta)):
        version=lock[idx][0]; data=snapshots[idx]
        if idx==0:
            for key in ('drivers','constructors','circuits'):
                profiles[key]={r['id']:r['name'] for r in data[key]}
        else:
            for key in profiles:
                for r in data[key]: profiles[key].setdefault(r['id'],r['name'])
        circuitCoordinates={v['id']:(v.get('latitude'),v.get('longitude')) for v in data['circuits']}
        for s in data['seasons']:
            y=s['year']
            if (idx==0 and y>base_year) or (idx==1 and y!=next_year):continue
            roster=[]; technical=[]
            for ent in s['entrants'] or []:
                for c in ent['constructors'] or []:
                    technical.append({
                        'entrantId':ent['entrantId'],'constructorId':c['constructorId'],'engineManufacturerId':c.get('engineManufacturerId'),
                        'chassis':[{'id':x['chassisId'],'rounds':x.get('rounds')} for x in (c.get('chassis') or [])],
                        'engines':[{'id':x['engineId'],'rounds':x.get('rounds')} for x in (c.get('engines') or [])],
                        'tyres':[{'id':x['tyreManufacturerId'],'rounds':x.get('rounds')} for x in (c.get('tyreManufacturers') or [])]
                    })
                    for dr in c['drivers'] or []:
                        roster.append([dr['driverId'],c['constructorId'],dr.get('rounds') or [],dr.get('testDriver'),ent['entrantId'],c.get('engineManufacturerId')])
            seas={'year':y,'release':version,'races':[],'ds':compact(s['driverStandings'],'ds'),'ts':compact(s['constructorStandings'],'ts'),'roster':roster,'technical':technical}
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
                race={k:r[k] for k in ('id','round','grandPrixId','circuitId','circuitLayoutId','date','time','courseLength','turns','laps','distance','scheduledLaps','scheduledDistance','sprintRaceLaps','sprintRaceDistance','sprintRaceScheduledLaps','sprintRaceScheduledDistance','circuitType','direction','qualifyingFormat','sprintQualifyingFormat','driversChampionshipDecider','constructorsChampionshipDecider')}
                if r['circuitId'] in circuitCoordinates:
                    lat,lon=circuitCoordinates[r['circuitId']]
                    if isinstance(lat,(float,int)) and isinstance(lon,(float,int)) and -90<=lat<=90 and -180<=lon<=180:race['forecastCoordinate']=[lat,lon]
                race.update({'sessions':sessions,'winners':list(dict.fromkeys(v['driverId'] for v in (r['raceResults'] or []) if v.get('positionNumber')==1)),'classified':bool(r.get('raceResults'))})
                # Same-source published session classifications are stronger
                # archive navigation evidence than registration or calendar alone.
                if any(results.values()):
                    h=observed.setdefault('circuits:'+r['circuitId'],[])
                    if y not in h:h.append(y)
                for table in results.values():
                    for row in table:
                        for identity,id in [('drivers',row[1]),('constructors',row[2])]:
                            years_of=history.setdefault(identity+':'+id,[])
                            if y not in years_of:years_of.append(y)
                            actual=observed.setdefault(identity+':'+id,[])
                            if y not in actual:actual.append(y)
                seas['races'].append(race)
                detail[n]={'results':results,'grid':compact(r.get('startingGridPositions'),'grid'),'sprintGrid':compact(r.get('sprintStartingGridPositions'),'grid'),'fast':compact(r.get('fastestLaps'),'fast'),'pit':compact(r.get('pitStops'),'pit'),'dotd':compact(r.get('driverOfTheDayResults'),'dotd'),'ds':ds,'ts':ts}
                extra=historical_extras(r,beta_races.get((y,r['round']))) if idx==0 else historical_extras(r,r)
                if extra:detail[n]['historicalExtras']=extra
            for dr,team,rs,is_test,entrant,engine in roster:
                for key,id in [('drivers',dr),('constructors',team)]:
                    if y not in history.setdefault(key+':'+id,[]):history[key+':'+id].append(y)
            for r in seas['races']:
                h=history.setdefault('circuits:'+r['circuitId'],[])
                if y not in h:h.append(y)
            if idx==1 and '-beta' in version and (seas['ds'] or seas['ts'] or any(any(d['results'].values())for d in detail.values()) or any(r['winners'] or r['classified'] for r in seas['races'])):raise ValueError('beta cannot publish standings/results')
            champs[y]=[confirmed_champion(s['driverStandings'],'driverId'),confirmed_champion(s['constructorStandings'],'constructorId')]
            emit(out/f'{y}.json',seas);emit(out/f'{y}-sessions.json',{'year':y,'release':version,'detail':detail})
    emit(out/'archive.json',{'profiles':profiles,'seasons':history,'observedSeasons':observed,'champions':champs,'championEvidence':CHAMPION_EVIDENCE})
    historical=max(y for y in years if any(r['classified'] for r in json.loads((out/f'{y}.json').read_text())['races']))
    emit(out/'manifest.json',{'championEvidence':CHAMPION_EVIDENCE,'weatherCoverage':{p.name[:4]:json.loads(p.read_text())['coveredSessions'] for p in sorted(out.glob('*-weather.json'))},'lastHistoricalSeason':historical,'files':{p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(out.glob('*.json')) if p.name!='manifest.json'},'seasons':years,'latest':max(years),'releases':[{ 'tag':'v'+r[0],'sha256':r[1],'schema':r[2],'schemaSha256':r[3],'published':r[4],'license':'CC-BY-4.0','url':'https://github.com/f1db/f1db/releases/tag/v'+r[0]} for r in lock],'columns':{k:v.split() for k,v in FIELDS.items()}})
if __name__=='__main__':build(sys.argv[1],sys.argv[2],Path(sys.argv[3]) if len(sys.argv)>3 else BASE/'public/sport/v1')
