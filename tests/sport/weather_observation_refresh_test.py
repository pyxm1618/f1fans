"""R9 same-source weather controls. All station/time values are genuine frozen
2026 Australia FP1 observations, supplied as a minimal isolated PSV fixture;
not new live observations or a claim about the actual upstream archive."""
import copy, csv, datetime as dt, io, json, sys, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,'scripts/sport');sys.path.insert(0,'tools/refresh')
import harvest_nearby_weather as h
from f1db_release import merge_weather
ROOT=Path('public/sport/v1')
def read(n):return json.loads((ROOT/n).read_text())
UTC=dt.timezone.utc
NOW=dt.datetime(2027,1,2,4,tzinfo=UTC)
class Recheck(unittest.TestCase):
 def setUp(self):
  self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
  self.p=Path(self.temp.name);self.s=read('2026.json');self.b=read('2026-sessions.json')
  self.obs=read('2026-weather.json')['races']['1']['FP1'];self.c=[]
  self.contr=1;self.fail=False;self.correct=False
  self.s['races']=self.s['races'][:1]
  self.b['detail']={'1':{'results':{'FP1':self.b['detail']['1']['results']['FP1']}}}
  self.write()
 def write(self):
  (self.p/'2026.json').write_text(json.dumps(self.s));(self.p/'2026-sessions.json').write_text(json.dumps(self.b))
 def req(self,url,cap):
  self.assertEqual(url,self.obs['sourceUrl']);self.c.append(url)
  if self.fail:raise OSError('controlled actual source request failure')
  v=io.StringIO();w=csv.writer(v,delimiter='|')
  w.writerow(['STATION','DATE','LATITUDE','LONGITUDE','Station_name','temperature','temperature_Quality_Code'])
  for i,o in enumerate(self.obs['observations'][:self.contr]):
   temperature=o['fields']['temperature']['value']
   if self.correct and i==0:temperature+=.5
   w.writerow([self.obs['station'],o['time'],*self.obs['coordinate'],self.obs['stationName'],temperature,'1'])
  return v.getvalue().encode()
 def candidates(self,*a):
  return [(self.obs['distanceKm'],self.obs['station'],self.obs['sourceUrl'],self.obs['coordinate'])],{'simulation':'fixed real station'}
 def cycle(self,now=NOW,**opts):
  with patch.object(h,'candidates',side_effect=self.candidates) as c,patch.object(h,'request',side_effect=self.req):
   result=h.run(self.p,2026,self.p/'cp',1,now=now,**opts)
   self.searches=c.call_count
  v=json.loads((self.p/'2026-weather.json').read_text())
  return result,v
 def one(self,v):return v['races']['1']['FP1']
 def test_late_real_times_and_failure_correction(self):
  result,v=self.cycle();initial=self.one(v);self.assertEqual(len(initial['observations']),1)
  self.contr=7;r,v=self.cycle(NOW+dt.timedelta(hours=1))
  self.assertEqual(r['racesChecked'],0);self.assertEqual(len(self.c),1)
  # Historical windows are eligible after the explicit bounded interval.
  r,v=self.cycle(NOW+h.RECHECK_HISTORICAL);seven=self.one(v)
  self.assertEqual((len(seven['observations']),len(self.c),self.searches),(7,2,0))
  self.assertEqual([x['time']for x in seven['observations']],[x['time']for x in self.obs['observations']])
  self.fail=True;r,v=self.cycle(NOW+2*h.RECHECK_HISTORICAL)
  self.assertEqual(r['failures'],1);self.assertEqual(self.one(v),seven)
  failed_at=NOW+2*h.RECHECK_HISTORICAL
  r,v=self.cycle(failed_at+dt.timedelta(hours=1))
  self.assertEqual(r['racesChecked'],0);self.assertEqual(r['unresolvedFailures'],1)
  self.fail=False;self.contr=1;r,v=self.cycle(failed_at+h.RECHECK_RECENT)
  self.assertEqual(r['failures'],1);self.assertEqual(self.one(v),seven)
  self.contr=7;self.correct=True;r,v=self.cycle(failed_at+2*h.RECHECK_RECENT)
  corrected=self.one(v)
  self.assertEqual(r['failures'],0);self.assertEqual(len(corrected['observations']),7)
  self.assertNotEqual(seven['fileSHA256'],corrected['fileSHA256'])
  self.assertAlmostEqual(corrected['observations'][0]['fields']['temperature']['value'],seven['observations'][0]['fields']['temperature']['value']+.5)
  self.assertEqual(h.select_receipt(corrected,initial),corrected)
  self.assertEqual(h.select_receipt(seven,corrected),corrected)
  # A normal release rebuild with the older packaged source cannot undo
  # the newly verified receipt.
  (self.p/'manifest.json').write_text(json.dumps({'seasons':{'2026':self.s['release']},'files':{}}))
  pack=lambda x:{'races':{'1':{'FP1':x}}}
  merge_weather(self.p,{'2026':[pack(corrected),pack(initial)]})
  self.assertEqual(self.one(json.loads((self.p/'2026-weather.json').read_text())),corrected)
 def test_recent_interval_and_future_unpublished(self):
  t=h.actual_sessions(self.s['races'][0],self.b['detail']['1'])[0][1]
  r,v=self.cycle(t+dt.timedelta(hours=3));self.assertEqual(len(self.one(v)['observations']),1)
  self.contr=7;r,v=self.cycle(t+dt.timedelta(hours=4));self.assertEqual(r['racesChecked'],0)
  r,v=self.cycle(t+dt.timedelta(hours=15));self.assertEqual(len(self.one(v)['observations']),7)
  self.b['detail']['1']['results']['FP1']=[];self.write()
  r,v=self.cycle(t+dt.timedelta(hours=27));self.assertEqual(r['racesChecked'],0);self.assertEqual(v['coveredSessions'],0)
  self.assertEqual(v['races']['1'],{});self.assertEqual(len(self.c),2)
 def test_budget_rotation_without_published_data_loss(self):
  self.s=read('2026.json');self.b=read('2026-sessions.json');self.write()
  complete=read('2026-weather.json');(self.p/'2026-weather.json').write_text(json.dumps(complete))
  # All 114 receipts are seeded. Not yet due, so nothing downloads.
  with patch.object(h,'gather',side_effect=AssertionError('must not fetch')):
   a=h.run(self.p,2026,self.p/'cp',1,max_races=2,now=NOW,seed_published=True)
  self.assertEqual(a['racesChecked'],0)
  calls=[]
  def outage(r,*a):
   calls.append(r['round']);return {'status':'temporary_error','sessions':{},'attempts':[{'error':'isolated'}]}
  later=NOW+dt.timedelta(days=31)
  with patch.object(h,'gather',side_effect=outage):
   a=h.run(self.p,2026,self.p/'cp',1,max_races=2,now=later,seed_published=True)
   b=h.run(self.p,2026,self.p/'cp',1,max_races=2,now=later,seed_published=True)
  self.assertEqual((a['racesChecked'],b['racesChecked'],len(set(calls))),(2,2,4))
  self.assertEqual((a['failures'],b['failures']),(2,2))
  a=json.loads((self.p/'2026-weather.json').read_text())
  self.assertEqual(a['coveredSessions'],114);self.assertEqual(a['races'],complete['races'])
  # Reopening the same checkpoint must not instantly repeat those four requests.
  self.assertEqual(sum(len(v['observations'])for a in a['races'].values()for v in a.values()),708)
 def test_scheduled_worker_reaches_previous_season_with_unpublished_latest(self):
  # Exercise actual worker dispatch and actual parser/checkpoint/merge; only
  # upstream release service, model forecast, and station responses are isolated.
  import run as worker
  for name in ('2027.json','2027-sessions.json'):
   (self.p/name).write_bytes((ROOT/name).read_bytes())
  m={'latest':2027,'seasons':{'2026':self.s['release'],'2027':read('2027.json')['release']},'files':{}}
  (self.p/'manifest.json').write_text(json.dumps(m));work=self.p/'work';web=self.p/'web';work.mkdir();web.mkdir()
  stages=[]
  def fake_release(seed,*args):
   if seed!=self.p:
    stages.append(seed.name)
    dest=self.p/'2026-weather.json'
    prev=[json.loads(dest.read_text())] if dest.exists() else []
    new=json.loads((seed/'2026-weather.json').read_text())
    merge_weather(self.p,{'2026':[*prev,new]})
    self.assertFalse((seed/'2027-weather.json').exists())
   return self.p,True
  def cycle(t):
   with patch.object(worker,'bootstrap'),patch.object(worker,'release_refresh',side_effect=fake_release),patch.object(worker,'forecast_refresh',return_value={'entries':{}}),patch.object(h,'utcnow',return_value=t),patch.object(h,'candidates',side_effect=self.candidates),patch.object(h,'request',side_effect=self.req):
    status=worker.once(self.p,web,work,observe=True)
   return status,self.one(json.loads((self.p/'2026-weather.json').read_text()))
  status,one=cycle(NOW);self.assertEqual(len(one['observations']),1);self.assertTrue(status['observationRefreshOK'])
  self.contr=7;status,seven=cycle(NOW+h.RECHECK_HISTORICAL);self.assertEqual(len(seven['observations']),7);self.assertTrue(status['observationRefreshOK'])
  self.fail=True;status,held=cycle(NOW+2*h.RECHECK_HISTORICAL);self.assertFalse(status['observationRefreshOK']);self.assertEqual(held,seven)
  self.assertEqual(len(self.c),3);self.assertEqual(len(stages),3)
if __name__=='__main__':unittest.main()
