"""R6 actual source projection controls. Counterfactual 2027 snapshots carry
actual historical published source rows solely for isolated reproduction.
No 2027 result is claimed, written to public/, or published.
Usage: refresh_championship_control.py stable.tgz beta.tgz private-output
"""
import copy, hashlib, json, os, shutil, sys
from pathlib import Path
sys.path.insert(0, 'scripts/sport')
import import_f1db as lib
assert len(sys.argv)==4
stable=lib.snap(Path(sys.argv[1]),lib.LOCK[0])
beta=lib.snap(Path(sys.argv[2]),lib.LOCK[1])
output=Path(sys.argv[3]);output.mkdir(parents=True,exist_ok=True)
seed=Path('public/sport/v1')
old_archive=os.environ.get('F1_PREVIOUS_ARCHIVE')
old=json.loads(Path(old_archive).read_text()) if old_archive else None
new=json.loads((seed/'archive.json').read_text())
keys=('driverStandings','constructorStandings')
idkeys=('driverId','constructorId')
assert lib.confirmed_champion([{'driverId':'leader','positionText':'1','championshipWon':False}], 'driverId') is None
assert lib.confirmed_champion([{'driverId':'leader','positionText':'1','championshipWon':1}], 'driverId') is None
assert lib.confirmed_champion([{'driverId':'leader','positionText':'1','championshipWon':'true'}], 'driverId') is None
assert lib.confirmed_champion([{'driverId':'leader','positionText':'1'},{'driverId':'winner','positionText':'2','championshipWon':True}], 'driverId')=='winner'
assert lib.confirmed_champion([{'driverId':'a','championshipWon':True},{'driverId':'b','championshipWon':True}], 'driverId') is None
assert lib.confirmed_champion([{'championshipWon':True}], 'driverId') is None
# All historical actual final standings and previous product champion index
# must agree with the repaired source-based result. No pre-1958 fabricated title.
historical=[]
for s in stable['seasons']:
    y=str(s['year'])
    expected=[next((row[idkey] for row in s[k] or [] if row.get('championshipWon') is True),None) for k,idkey in zip(keys,idkeys)]
    assert new['champions'][y]==expected
    if old is not None:assert old['champions'][y]==expected
    historical.append([y,*expected])
assert len(historical)==77
assert sum(x[1] is not None for x in historical)==77
assert sum(x[2] is not None for x in historical)==69
assert new['champions']['1950']==['nino-farina',None]
assert new['champions']['2027']==[None,None]
# R6 reproduction, real source evidence where one class clinched before the
# other, then real year-end. The last case intentionally removes title flags
# in a complete-season control to prove "all races done" is not the criterion.
cases=[
 ('first',2026,1,[None,None],False),
 ('driver-only',2026,19,['kimi-antonelli',None],False),
 ('team-only',2025,18,[None,'mclaren'],False),
 ('final',2025,24,['lando-norris','mclaren'],False),
 ('finished-unconfirmed',2025,24,[None,None],True),
]
target=next(x for x in beta['seasons'] if x['year']==2027)
targets=sorted([r for r in beta['races'] if r['year']==2027],key=lambda r:r['round'])
real_archive=[copy.deepcopy(r) for r in targets]
real_target=copy.deepcopy(target)
results=[]
orig=lib.snap
try:
    for i,(name,y,n,expected,clear) in enumerate(cases,1):
        past=sorted([r for r in stable['races'] if r['year']==y and r['round']<=n],key=lambda r:r['round'])
        assert len(past)==n
        src=past[-1]; template=next(z for z in stable['seasons']if z['year']==y)
        # Exactly R6's source-field shape; preserve the actual 2027 season/race
        # identity in the test snapshot and use real old classification rows.
        for k in keys:
            target[k]=[{f:x.get(f)for f in template[k][0]}for x in src[k]]
            if clear:
                for x in target[k]:x['championshipWon']=False
        for j,r in enumerate(targets):
            r.clear();r.update(copy.deepcopy(real_archive[j]))
            if j<n:
                for k in (*keys,'raceResults'):r[k]=copy.deepcopy(past[j][k])
        out=output/name;out.mkdir(exist_ok=True)
        shutil.copyfile(seed/'2026-weather.json',out/'2026-weather.json')
        lib.snap=lambda path,lock:stable if path=='stable' else beta
        release=f'2027.{i}.0'
        lib.build('stable','controlled-successor',out,[lib.LOCK[0],(release,lib.LOCK[1][1],*lib.LOCK[1][2:4],f'2027-12-{i:02}T00:00:00Z')])
        archive=json.loads((out/'archive.json').read_text())
        season=json.loads((out/'2027.json').read_text())
        assert archive['champions']['2027']==expected
        assert len(season['races'])==24 and sum(x['classified']for x in season['races'])==n
        assert season['ds'][0][1:3]==[src['driverStandings'][0]['driverId'],src['driverStandings'][0]['points']]
        assert season['ts'][0][1:3]==[src['constructorStandings'][0]['constructorId'],src['constructorStandings'][0]['points']]
        results.append({'name':name,'controlledSuccessor':release,'sourceYearRound':[y,n],'completedRaces':n,'scheduledStations':24,'sourceDriver':src['driverStandings'][0],'sourceConstructor':src['constructorStandings'][0],'controlledFlags':[target[k][0]['championshipWon']for k in keys],'projected':archive['champions']['2027'],'expected':expected,'manifestSHA256':hashlib.sha256((out/'manifest.json').read_bytes()).hexdigest()})
        target.clear();target.update(copy.deepcopy(real_target))
finally:lib.snap=orig
# Also verify the new manifest's legacy semantic gate is needed even if
# total source coverage is unchanged. The old product bytes are verifiable.
report={'scope':'offline product importer; actual old official standings in isolated counterfactual successors, not 2027 results','historicalChampions':historical,'previousArchiveCompared':old is not None,'driverTitles':77,'constructorTitles':69,'missingFlagCases':'strict True only; unmarked rank1, missing, contradictory maxima all refused; marked non-rank1 preserved','cases':results}
(output/'champ-control.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
print(json.dumps({k:v for k,v in report.items()if k!='historicalChampions'},ensure_ascii=False,indent=2))
