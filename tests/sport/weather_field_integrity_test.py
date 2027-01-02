"""R10: real 2026 Australia and Baku receipt data projected into isolated
NOAA/IEM input shapes. No live upstream anomaly or new published measurements.
Source-specific explicit QC/missing controls use documented flags."""
import copy,csv,datetime as dt,io,json,sys,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,'scripts/sport');sys.path.insert(0,'tools/refresh')
import harvest_nearby_weather as h
from f1db_release import merge_weather
ROOT=Path('public/sport/v1')
def read(name):return json.loads((ROOT/name).read_text())
FULL=read('2026-weather.json')
SEASON=read('2026.json')
BOOK=read('2026-sessions.json')
def count(v):return sum(f['value']is not None for o in v['observations'] for f in o['fields'].values())
def window(round):
 r=SEASON['races'][round-1]; old=FULL['races'][str(round)]['FP1']
 return r,old,[('FP1',h.utc(old['scheduledStartUTC']))]
def fixture(old,iem=False,omit=None,short=False,change=None):
 fields=list(h.IEM_FIELDS if iem else h.FIELDS)
 if omit:fields.remove(omit)
 stream=io.StringIO();w=csv.writer(stream,delimiter=',' if iem else '|')
 if iem:w.writerow(['station','valid','lat','lon']+[h.IEM_FIELDS[k] for k in fields])
 else:w.writerow(['STATION','DATE','LATITUDE','LONGITUDE','Station_name']+[col for f in fields for col in (f,f+'_Quality_Code',f+'_Source_Code')])
 for i,o in enumerate(old['observations']):
  if iem:row=[old['station'],h.utc(o['time']).strftime('%Y-%m-%d %H:%M'),*old['coordinate']]
  else:row=[old['station'],o['time'],*old['coordinate'],old['stationName']]
  for f in fields:
   cell=o['fields'][f]
   raw=cell.get('sourceValue') if iem else cell['value'] if cell['value'] is not None else ''
   q=cell.get('qualityCode','');src=cell.get('source','')
   if change:raw,q,src=change(i,f,raw,q,src)
   row.extend([raw] if iem else [raw,q,src])
  if short and i==len(old['observations'])-1:row=row[:5 if iem else 8]
  w.writerow(row)
 return stream.getvalue().encode()
def parse(r,old,windows,raw,when,iem=False,known=True):
 with patch.object(h,'utcnow',return_value=when):
  try:
   if iem:return h.parse_iem(raw,r,windows,old['station'],old['stationName'],old['sourceUrl'],known).get('FP1')
   return h.parse(raw,r,2026,old['station'],old['sourceUrl'],old['coordinate'],windows,{},known).get('FP1')
  except ValueError:return None  # gather's actual invalid-header rejection
class FieldIntegrity(unittest.TestCase):
 def test_noaa_whole_field_matrix_and_documented_corrections(self):
  r,old,windows=window(1);when=h.utc(old['retrievedUtc'])+dt.timedelta(days=34)
  self.assertEqual(count(old),42)
  def take(raw):return h.evaluate_receipt(old,parse(r,old,windows,raw,when))
  value,ok,why=take(fixture(old))
  self.assertTrue(ok);self.assertEqual(count(value),42)
  self.assertEqual(value['fileSHA256'],h.sha(fixture(old)))
  for f in [f for f in h.FIELDS if any(o['fields'][f]['value']is not None for o in old['observations'])]:
   broken=fixture(old,omit=f)
   v,ok,why=take(broken);self.assertFalse(ok,(f,why));self.assertEqual(v,old)
  self.assertEqual(take(fixture(old,short=True))[0],old)
  # Genuine numeric correction at the same known time: no blanket freeze.
  def change(i,f,v,q,src):return (v+.5,q,src) if (i,f)==(0,'temperature') else (v,q,src)
  v,ok,_=take(fixture(old,change=change));self.assertTrue(ok);self.assertEqual(v['observations'][0]['fields']['temperature']['value'],21.5)
  # Correct source-specific legacy QC: source 223 code 3 is erroneous, 5
  # removed; 4 is calculated and must not become a fake withdrawal.
  for q,src,allowed in [('3','223',True),('5','223',True),('4','223',False),('4','313',False),('5','313',False),('3','',False),('x','223',True)]:
   def change(i,f,v,old_q,old_src):return (v,q,src) if (i,f)==(0,'temperature') else (v,old_q,old_src)
   v,ok,reason=take(fixture(old,change=change));self.assertEqual(ok,allowed,(q,src,reason))
   if allowed:
    self.assertEqual(count(v),41);self.assertEqual(v['observations'][0]['fields']['temperature']['cellState'],'quality_rejected')
   else:self.assertEqual(v,old)
  for bad in ('','oops','500'):
   def change(i,f,v,q,src):return (bad,q,src) if (i,f)==(0,'temperature') else (v,q,src)
   self.assertEqual(take(fixture(old,change=change))[0],old)
  # Explicit QC evidence is valid even if all old temperature measurements
  # become explicitly unavailable; the remaining measured fields stay intact.
  def withdraw(i,f,v,q,src):return ('','3','223') if f=='temperature' else (v,q,src)
  v,ok,_=take(fixture(old,change=withdraw));self.assertTrue(ok);self.assertEqual(count(v),35)
  # The identical now-unknown bare empty cells cannot erase the QC receipts.
  def blank(i,f,v,q,src):return ('','','') if f=='temperature' else (v,q,src)
  new=parse(r,old,windows,fixture(old,change=blank),when+dt.timedelta(hours=12))
  self.assertEqual(h.evaluate_receipt(v,new)[0],v)
  self.assertFalse(h.evaluate_receipt(v,new)[1])
 def test_iem_declared_missing_vs_absent_short_bad_and_corrected(self):
  r,old,windows=window(15);when=h.utc(old['retrievedUtc'])+dt.timedelta(days=34)
  initial=count(old)
  def take(raw):return h.evaluate_receipt(old,parse(r,old,windows,raw,when,True))
  v,ok,_=take(fixture(old,True));self.assertTrue(ok);self.assertEqual(count(v),initial)
  for f in ('temperature','relative_humidity','wind_speed','wind_direction','dew_point_temperature'):
   v,ok,_=take(fixture(old,True,omit=f));self.assertFalse(ok);self.assertEqual(v,old)
  v,ok,_=take(fixture(old,True,short=True));self.assertFalse(ok);self.assertEqual(v,old)
  for raw,allowed in [('M',True),('',False),('oops',False),('501',False),('30.5',True)]:
   def change(i,f,v,q,src):return (raw,q,src)if (i,f)==(0,'temperature')else(v,q,src)
   v,ok,reason=take(fixture(old,True,change=change));self.assertEqual(ok,allowed,(raw,reason))
   if raw=='M':
    self.assertEqual(count(v),initial-1);self.assertEqual(v['observations'][0]['fields']['temperature']['cellState'],'explicit_missing')
   elif allowed:self.assertEqual(v['observations'][0]['fields']['temperature']['value'],30.5)
   else:self.assertEqual(v,old)
  # An IEM missing marker is source-defined only with the real missing=M
  # request. A serialized forged receipt cannot change the query contract.
  bad=copy.deepcopy(v);bad['sourceUrl']=bad['sourceUrl'].replace('missing=M','missing=empty')
  self.assertEqual(h.select_receipt(old,bad),old)
 def test_merge_and_checkpoint_cannot_bypass_cell_proof(self):
  r,old,windows=window(1);when=h.utc(old['retrievedUtc'])+dt.timedelta(days=34)
  raw=fixture(old,omit='relative_humidity');bad=parse(r,old,windows,raw,when)
  self.assertIsNotNone(bad)
  forged=copy.deepcopy(bad)
  f=forged['observations'][0]['fields']['relative_humidity']
  f.update({'cellState':'explicit_missing','sourceValue':''})
  self.assertIsNone(h.receipt_index(forged))
  for candidate in (bad,forged):
   with tempfile.TemporaryDirectory()as folder:
    p=Path(folder)
    s=copy.deepcopy(SEASON);s['races']=[r]
    b=copy.deepcopy(BOOK);b['detail']={'1':{'results':{'FP1':BOOK['detail']['1']['results']['FP1']}}}
    for name,content in [('2026.json',s),('2026-sessions.json',b),('2026-weather.json',{'year':2026,'dataset':h.DATASET,'races':{'1':{'FP1':old}}}),('manifest.json',{'seasons':{'2026':s['release']},'files':{}})]: (p/name).write_text(json.dumps(content))
    cp=p/'cp';cp.mkdir()
    # Direct old-code/partial checkpoint now cannot replace the published seed.
    h.atomic(cp/'2026-1.json',{'identity':[s['release'],r['id'],r['circuitLayoutId'],r['sessions']],'wantedSessions':[['FP1',windows[0][1].isoformat()]],'lastAttemptUTC':when.isoformat(),'result':{'sessions':{'FP1':candidate},'attempts':[]}})
    with patch.object(h,'request',side_effect=AssertionError('not due')):
     x=h.run(p,2026,cp,1,max_races=1,now=when,seed_published=True)
    self.assertEqual(x['racesChecked'],0);self.assertEqual(x['unresolvedFailures'],1)
    rejected=json.loads((cp/'2026-1.json').read_text())['result']['rejectedSessions'];self.assertIn('FP1',rejected)
    after=json.loads((p/'2026-weather.json').read_text())['races']['1']['FP1'];self.assertEqual(after,old)
    merge_weather(p,{'2026':[{'races':{'1':{'FP1':old}}},{'races':{'1':{'FP1':candidate}}}]})
    self.assertEqual(json.loads((p/'2026-weather.json').read_text())['races']['1']['FP1'],old)
 def test_last_observation_failure_survives_unrelated_worker_poll(self):
  import run as worker
  with tempfile.TemporaryDirectory()as folder:
   p=Path(folder);web=p/'web';web.mkdir();work=p/'work';work.mkdir()
   oldtime=dt.datetime(2027,1,2,5,tzinfo=dt.timezone.utc)
   now=oldtime+dt.timedelta(minutes=15)
   h.atomic(web/'worker-status.json',{'checkedUTC':oldtime.isoformat(),'observationCheckedUTC':oldtime.isoformat(),'observationRefreshOK':False})
   with patch.object(worker,'now',return_value=now),patch.object(worker,'bootstrap'),patch.object(worker,'release_refresh',return_value=(ROOT,True)),patch.object(worker,'forecast_refresh',return_value={'entries':{}}),patch.object(worker,'weather_backfill',side_effect=AssertionError('unrelated cycle')):
    st=worker.once(ROOT,web,work,observe=False)
   self.assertFalse(st['observationRefreshOK']);self.assertEqual(st['observationCheckedUTC'],oldtime.isoformat())
   self.assertEqual(st['checkedUTC'],now.isoformat());self.assertTrue(st['forecastOK'])
 def test_full_frozen_legacy_receipts_are_eligible_without_fabricated_flags(self):
  total=fields=0
  for race in SEASON['races']:
   n=str(race['round']);windows=dict(h.actual_sessions(race,BOOK['detail'][n]))
   checked=h.matching_receipts(race,windows,FULL['races'][n])
   self.assertEqual(checked,FULL['races'][n])
   total+=len(checked);fields+=sum(count(v)for v in checked.values())
  self.assertEqual((total,fields),(114,3900))
if __name__=='__main__':unittest.main()
