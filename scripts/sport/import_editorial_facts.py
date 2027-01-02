"""Import the reviewed, separately licensed editorial fact selection.
No copyrighted report text, raw timing feeds, mirror tables, media, estimates,
or unverified source-reported start/stop laps are copied into the public asset.
"""
import hashlib,json,sys
from pathlib import Path
from urllib.parse import urlsplit
ROOT=Path(__file__).resolve().parents[2]
PIN='d5ee3c0d4c099382df9ff7fb289550d4d6aa30814e3061c34300928a77458ff5'
KINDS={'SAFETY_CAR','RED_FLAG','VIRTUAL_SAFETY_CAR','START_DELAY','OVERTAKE','STEWARDS_DECISION'}
PRECISION={'crosschecked','occurrence_and_resume','reported_lap','conflict','occurrence_and_start','occurrence','official_editorial_report','occurrence_and_reported_lap','verified_during_lap'}
def source_urls(urls):
 assert isinstance(urls,list) and 1<=len(urls)<=15
 for u in urls:
  q=urlsplit(u);assert q.scheme=='https' and q.netloc and not q.username and not q.password and not q.fragment.startswith('javascript:')
 return list(dict.fromkeys(urls))
def build(file):
 raw=Path(file).read_bytes(); assert hashlib.sha256(raw).hexdigest()==PIN
 src=json.loads(raw)
 season=json.loads((ROOT/'public/sport/v1/2026.json').read_text());book=json.loads((ROOT/'public/sport/v1/2026-sessions.json').read_text())
 manifest=json.loads((ROOT/'public/sport/v1/manifest.json').read_text())
 races={r['round']:r for r in season['races']}
 def identity(r):
  race=races[r['round']]
  assert r['season']==2026 and r['session']=='R' and r['raceId']==race['grandPrixId'] and race['classified']
  return race
 def decode(row,kind):return dict(zip(manifest['columns'][kind],row+[None]*(len(manifest['columns'][kind])-len(row))))
 def bounded(lap,total):return lap is None or type(lap)==int and 1<=lap<=total
 events=[];ids=set()
 for r in src['events']:
  race=identity(r);assert race['laps']==r['raceTotalLaps'] and r['id'] not in ids
  ids.add(r['id'])
  kind,precision,placement=r['kind'],r['precision'],r['placement']
  assert kind in KINDS and precision in PRECISION and placement in ('race','prestart','postrace')
  lap,restart=r['lap'],r['restartRacingLap']
  assert bounded(lap,race['laps']) and bounded(restart,race['laps'])
  assert (placement=='race' or lap is None and restart is None)
  # Keep uncertain candidate raw values internal. A separately evidenced restart
  # can be shown even if the deployment/start lap is unknown.
  if precision in ('reported_lap','conflict','occurrence','occurrence_and_resume'):assert lap is None
  if lap is not None and restart is not None:assert restart>=lap
  detail=r.get('details')
  if kind=='STEWARDS_DECISION':
   assert placement=='postrace' and detail['penaltyPoints'] is None
   finals=[decode(a,'sessions') for a in book['detail'][str(r['round'])]['results']['RACE']]
   final=next(a for a in finals if a['driverId']==detail['driverId'])
   assert float(final['timePenalty'])==detail['timePenaltySeconds'] and int(final['positionText'])==detail['finalPosition']
   assert detail['reviewResult']=='unchanged'
  if kind=='OVERTAKE':
   # This one isolated overtaking fact is public-report-specific; the actual
   # lead change confirms race identity and lap (never infers other overtakes).
   leads=book['detail'][str(r['round'])]['historicalExtras']['RACE']['leading']
   before=next(decode(a,'lead') for a in leads['rows'] if decode(a,'lead')['fromLap']<=lap-1<=decode(a,'lead')['toLap'])
   after=next(decode(a,'lead') for a in leads['rows'] if decode(a,'lead')['fromLap']<=lap<=decode(a,'lead')['toLap'])
   assert before['driverId']=='oscar-piastri' and after['driverId']=='max-verstappen'
  events.append({'id':r['id'],'year':2026,'round':r['round'],'raceId':r['raceId'],'layout':race['circuitLayoutId'],'session':'RACE','kind':kind,'placement':placement,'summary':r['summaryZh'],'precision':precision,'lap':lap,'restartLap':restart,'sources':source_urls(r['sourceUrls']),'identitySource':source_urls([r['raceIdentitySource']])[0]})
 strategies=[]
 for t in src['reportedTyreStrategies']:
  race=identity(t);assert t['scope']=='selected_editorial_strategy_not_full_feed'
  assert all(x is None for x in t['tyreAgeOnFitLaps'])
  seq=t['reportedCompoundSequence'];condition=t['reportedSetCondition'];laps=t['f1dbPitLaps']
  assert len(seq)==len(condition)==len(laps)+1 and all(x in ('soft','medium','hard','intermediate','wet') for x in seq)
  assert all(x is None or x in ('used','new') for x in condition)
  detail=book['detail'][str(t['round'])]
  result=[decode(x,'sessions') for x in detail['results']['RACE']]
  same=[x for x in result if x['driverId']==t['driverId']];assert len(same)==1
  car=same[0]
  pits=[decode(x,'pit') for x in detail['pit']]
  stops=sorted((x for x in pits if all(x[k]==car[k] for k in ('driverId','constructorId','driverNumber'))),key=lambda x:x['stop'])
  assert [x['lap'] for x in stops]==laps and all(bounded(l,race['laps']) for l in laps)
  # Independent reported sequence is deliberately disconnected from exact pit
  # lap transitions; the source may disagree about tyre or lap boundaries.
  conflict='compound_and_pit_lap' if t['confidence']=='reported_with_disagreement' else None
  if (t['round'],t['driverId'])==(23,'oscar-piastri'):
   assert 'FIA报告L35' in t['notes'] and laps==[34]
   conflict='pit_lap_only'
  strategies.append({'conflict':conflict,'year':2026,'round':t['round'],'raceId':t['raceId'],'layout':race['circuitLayoutId'],'session':'RACE','driver':t['driverId'],'reportedSequence':seq,'reportedCondition':condition,'sourcePitLaps':laps,'confidence':t['confidence'],'note':t['notes'],'sources':source_urls(t['sourceUrls'])})
 context=[]
 for r in src['strategyContext']:
  race=races[r['round']];assert r['season']==2026 and r['raceId']==race['grandPrixId']
  # Qualify rule scope as past specific race only; no broad strategy simulator input.
  if 'constraints' in r:assert r['constraints']['raceDistanceLaps']==race['laps']
  # The original Abu Dhabi context includes disputed compound claims; the
  # two-one-stop contrast is confirmed by exact pit records already displayed.
  if r['round']==23:continue
  context.append({'year':2026,'round':r['round'],'raceId':r['raceId'],'layout':race['circuitLayoutId'],'session':'RACE','summary':r['fact'],'sources':source_urls(r['sources'])})
 out={'edition':'selected-source-crosschecks-v2','sourceInputSha256':PIN,'sourceRelease':season['release'],'license':src['license'],'scope':src['scope'],'events':events,'strategies':strategies,'context':context}
 assert len(events)==26 and len({r['round'] for r in events})==14 and len(strategies)==6
 (ROOT/'public/sport/editorial-facts-2026.json').write_text(json.dumps(out,ensure_ascii=False,separators=(',',':'))+'\n')
if __name__=='__main__':build(sys.argv[1])
