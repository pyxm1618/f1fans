"""Verify actual product aggregates against fixed original F1DB archival records.
Usage: python3 scripts/sport/verify_history.py /path/to/f1db-json-single.tgz
No network; source archive validated by checksum.
"""
import collections,hashlib,json,subprocess,sys,tarfile
from pathlib import Path
root=Path('public/sport/v1')
m=json.loads((root/'manifest.json').read_text()); src=Path(sys.argv[1])
assert hashlib.sha256(src.read_bytes()).hexdigest()==m['releases'][0]['sha256']
with tarfile.open(src) as z:raw=json.load(z.extractfile('package/data/f1db.json'))
no_start={'DNS','DNQ','DNPQ','DNP','WD','EX','DNA'}
def dq(r):return r['positionText'] in {'DQ','DSQ'}
def eligible(r):return r['positionText'] not in no_start and (not dq(r) or (r['laps'] or 0)>0 or bool(r['time']))
def ident(r):return (r['driverId'],r['constructorId'],r['driverNumber'])
source_count=collections.defaultdict(set); confirmed=collections.defaultdict(set)
expected=collections.defaultdict(lambda:collections.defaultdict(list))
grid={}; books={}; n=duplicate_driver=duplicate_car=shared_only=cross=0
status=collections.Counter();unknown=0; no_start_reason=0
for race in raw['races']:
    y,round=race['year'],race['round']
    if y>2026:continue
    if y not in books:books[y]=json.loads((root/f'{y}-sessions.json').read_text())
    detail=books[y]['detail'][str(round)]
    cols=m['columns']['sessions'];rows=race['raceResults'] or []
    actual=detail['results'].get('RACE',[])
    assert [[r.get(k) for k in cols] for r in rows]==[r+[None]*(len(cols)-len(r)) for r in actual],(y,round)
    grid[y,round]=set(map(ident,race['startingGridPositions'] or []))
    by_driver=collections.defaultdict(list);by_car=collections.defaultdict(list)
    for r in rows:
        n+=1;status[r['positionText']]+=1
        if dq(r) and not eligible(r):unknown+=1
        if r['positionText'] in no_start and r['reasonRetired'] is not None:no_start_reason+=1
        if r['positionText'] not in no_start:source_count[r['driverId']].add((y,round))
        if eligible(r):
            confirmed[r['driverId']].add((y,round))
            by_driver[r['driverId']].append(r);by_car[(r['constructorId'],r['driverNumber'])].append(r)
        assert r['driverNumber'] # all fixed source entries have vehicle identity
        expected[y,'driverId',r['driverId']][round,None].append(r)
        expected[y,'constructorId',r['constructorId']][round,r['driverNumber']].append(r)
    for rs in by_driver.values():
        if len(rs)>1:
            duplicate_driver+=1
            shared_only+=not any(ident(r) in grid[y,round] for r in rs)
        cross+=len({r['constructorId'] for r in rs})>1
    duplicate_car+=sum(len(rs)>1 for rs in by_car.values())
actual=json.loads(subprocess.check_output(['node','--import','tsx','tests/sport/history-stats.mjs']))
assert len(actual)==len(expected),(len(actual),len(expected))
for (y,k,id),groups in expected.items():
    val=collections.Counter(dict.fromkeys('entries starts wins podiums poles dsq unknownStarts retirements gridConfirmed withShared unidentified'.split(),0))
    for (round,_),rs in groups.items():
        ok=[r for r in rs if eligible(r)]
        val['entries']+=1;val['starts']+=bool(ok)
        val['wins']+=any(r['positionText']=='1' for r in rs)
        val['podiums']+=any(r['positionText'] in {'1','2','3'} for r in rs)
        val['poles']+=any(r['polePosition'] is True for r in rs)
        val['dsq']+=any(dq(r) for r in rs)
        val['unknownStarts']+=not ok and any(dq(r) for r in rs)
        val['retirements']+=any(not dq(r) and (r['positionText'] in {'DNF','RET'} or r['reasonRetired'] is not None) for r in ok)
        val['gridConfirmed']+=any(r['sharedCar'] is False and ident(r) in grid[y,round] for r in ok)
        val['withShared']+=any(r['sharedCar'] is True for r in ok)
    got=actual[json.dumps([y,k,id],separators=(',',':'))]
    assert dict(val)==got,((y,k,id),dict(val),got)
assert all(len(source_count[d['id']])==d['totalRaceStarts'] for d in raw['drivers'])
disagreement=[{'id':d['id'],'source':d['totalRaceStarts'],'confirmed':len(confirmed[d['id']])}for d in raw['drivers']if len(confirmed[d['id']])!=d['totalRaceStarts']]
get=lambda y,k,id:actual[json.dumps([y,k,id],separators=(',',':'))]
controls={'Rosier1950':get(1950,'driverId','louis-rosier'),'Lotus1964':get(1964,'constructorId','lotus'),'Heidfeld2000':get(2000,'driverId','nick-heidfeld'),'Mercedes2026':get(2026,'constructorId','mercedes')}
print(json.dumps({'sourceHash':hashlib.sha256(src.read_bytes()).hexdigest(),'rawRaceRowsIdentical':n,'allProductAggregationGroups':len(actual),'metricChecks':len(actual)*11,'allDriverSourceStartsMatched':len(raw['drivers']),'explicitConservativeDqDifference':disagreement,'duplicateDriverRaceGroups':duplicate_driver,'multipleCarMembershipGroups':duplicate_car,'duplicateDriversWithoutInitialGrid':shared_only,'crossConstructorSameDriverRace':cross,'nonStartReasons':no_start_reason,'unknownDsqRows':unknown,'controls':controls},indent=2))
