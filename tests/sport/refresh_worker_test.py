"""Isolated automatic reader/worker state controls, using a real archived
Shanghai 2026 GFS result from official model rollout, not mock 2027 weather."""
import datetime as dt, hashlib, json, shutil, sys, tempfile, unittest
from pathlib import Path
sys.path.insert(0,'tools/refresh')
from forecast import refresh
from f1db_release import refresh as release_refresh, bootstrap, merge_weather, require_published_continuity, IncompletePublication
UTC=dt.timezone.utc
class Refresh(unittest.TestCase):
 def test_bootstrap_replaces_older_incomplete_same_release_snapshot(self):
  seed=Path('public/sport/v1')
  expected=hashlib.sha256((seed/'manifest.json').read_bytes()).hexdigest()
  with tempfile.TemporaryDirectory()as folder:
   p=Path(folder);m=json.loads((seed/'manifest.json').read_text())
   m['weatherCoverage']={'2026':109};raw=json.dumps(m).encode();old=hashlib.sha256(raw).hexdigest()
   dest=p/'releases'/old;dest.mkdir(parents=True);(dest/'manifest.json').write_bytes(raw)
   (p/'active.json').write_text(json.dumps({'version':1,'manifestSHA256':old,'release':'2027.0.0-beta1'}))
   bootstrap(seed,p)
   active=json.loads((p/'active.json').read_text())
   self.assertEqual(active['manifestSHA256'],expected)
   self.assertFalse((p/'release-status.json').exists()) # bootstrap never claims an upstream HTTP check
   full=json.loads((p/'releases'/expected/'2026-weather.json').read_text())
   self.assertEqual(full['coveredSessions'],114)
 def test_bootstrap_upgrade_complete_legacy_champion_semantics(self):
  seed=Path('public/sport/v1');expected=hashlib.sha256((seed/'manifest.json').read_bytes()).hexdigest()
  with tempfile.TemporaryDirectory()as folder:
   p=Path(folder);m=json.loads((seed/'manifest.json').read_text())
   a=json.loads((seed/'archive.json').read_text());a.pop('championEvidence')
   oldarchive=(json.dumps(a,ensure_ascii=False,separators=(',',':'))+'\n').encode()
   m.pop('championEvidence');m['files']['archive.json']=hashlib.sha256(oldarchive).hexdigest()
   raw=json.dumps(m).encode();old=hashlib.sha256(raw).hexdigest()
   dest=p/'releases'/old;dest.mkdir(parents=True);(dest/'manifest.json').write_bytes(raw)
   for f in m['files']:
    if f=='archive.json':(dest/f).write_bytes(oldarchive)
    else:shutil.copyfile(seed/f,dest/f)
   for f,h in m['files'].items():self.assertEqual(hashlib.sha256((dest/f).read_bytes()).hexdigest(),h)
   (p/'active.json').write_text(json.dumps({'version':1,'manifestSHA256':old,'release':'2027.0.0-beta1'}))
   bootstrap(seed,p)
   committed=json.loads((p/'active.json').read_text())
   self.assertEqual(committed['manifestSHA256'],expected)
   self.assertEqual(json.loads((p/'releases'/expected/'2026-weather.json').read_text())['coveredSessions'],114)
   self.assertFalse((p/'release-status.json').exists())
 def test_station_receipts_survive_new_release_only_if_same_actual_session(self):
  seed=Path('public/sport/v1'); w=json.loads((seed/'2026-weather.json').read_text())
  with tempfile.TemporaryDirectory()as folder:
   p=Path(folder)
   for k in ('2026.json','2026-sessions.json'):shutil.copyfile(seed/k,p/k)
   # Source version label control, not a fabricated race/result. Same real
   # published race/session data are used in both fixtures.
   season=json.loads((p/'2026.json').read_text());season['release']='controlled-successor';(p/'2026.json').write_text(json.dumps(season))
   bad=json.loads(json.dumps(w));bad['races']['2']['RACE']['raceId']=-1
   (p/'manifest.json').write_text(json.dumps({'seasons':{'2026':'controlled-successor'},'files':{}}))
   merge_weather(p,{'2026':[w,bad]})
   actual=json.loads((p/'2026-weather.json').read_text())
   self.assertEqual(actual['release'],'controlled-successor')
   self.assertEqual(actual['coveredSessions'],114)
   self.assertEqual(actual['races']['2']['RACE'],w['races']['2']['RACE'])
   merge_weather(p,{'2026':[bad]})
   actual=json.loads((p/'2026-weather.json').read_text())
   self.assertEqual(actual['coveredSessions'],113)
   self.assertNotIn('RACE',actual['races']['2'])
 def test_each_actual_session_classification_and_identity_is_continuous(self):
  seed=Path('public/sport/v1')
  season=json.loads((seed/'2026.json').read_text());book=json.loads((seed/'2026-sessions.json').read_text())
  # Two real classified weekends cover practice, sprint qualifying,
  # sprint, qualifying, and final race, not a special-cased FP1.
  season['races']=[r for r in season['races']if r['round']in (2,23)]
  book['detail']={n:book['detail'][n]for n in ('2','23')}
  def emit(p,a,b):
   p.mkdir(exist_ok=True)
   files={}
   for name,value in [('2026.json',a),('2026-sessions.json',b)]:
    raw=json.dumps(value).encode();(p/name).write_bytes(raw);files[name]=hashlib.sha256(raw).hexdigest()
   return {'seasons':{'2026':a['release']},'files':files}
  with tempfile.TemporaryDirectory()as folder:
   p=Path(folder);old=p/'old';new=p/'new'
   oldm=emit(old,season,book)
   require_published_continuity(old,oldm,new,emit(new,season,book))
   stages=set()
   for r in season['races']:
    for stage,rows in book['detail'][str(r['round'])]['results'].items():
     if not rows:continue
     stages.add(stage)
     a=json.loads(json.dumps(season));b=json.loads(json.dumps(book))
     b['detail'][str(r['round'])]['results'][stage]=[]
     if stage=='RACE':next(x for x in a['races']if x['id']==r['id'])['classified']=False
     with self.assertRaises(IncompletePublication):
      require_published_continuity(old,oldm,new,emit(new,a,b))
   self.assertTrue({'FP1','FP2','FP3','SQ','SPRINT','QUALIFYING','RACE'}.issubset(stages))
   # Classification source correction within the same published stage is
   # eligible, rather than freezing old rank/time values or inventing rows.
   a=json.loads(json.dumps(season));b=json.loads(json.dumps(book))
   b['detail']['2']['results']['FP1'][0][4]='controlled-correction'
   require_published_continuity(old,oldm,new,emit(new,a,b))
   # Reusing the numeric ID with a different circuit does not mean the same
   # race even if a result looks present.
   a['races'][0]['circuitId']='different-circuit'
   with self.assertRaises(IncompletePublication):
    require_published_continuity(old,oldm,new,emit(new,a,b))
   # Missing or corrupted old result material cannot silently lower the
   # completeness bar, even if the new source is independently well-formed.
   (old/'2026-sessions.json').write_text('{}')
   with self.assertRaisesRegex(ValueError,'snapshot slice digest mismatch'):
    require_published_continuity(old,oldm,new,emit(new,season,book))
 def test_forecast_resume_and_failure(self):
  with tempfile.TemporaryDirectory()as folder:
   p=Path(folder);real=json.loads(Path('tests/sport/fixtures/gfs-shanghai-20260315.json').read_text());source=json.loads(Path('public/sport/v1/2026.json').read_text());r=source['races'][1].copy()
   r['classified']=False;r['sessions']=[k for k in r['sessions']if k[0]=='RACE']
   (p/'2026.json').write_text(json.dumps({'year':2026,'release':source['release'],'races':[r]}))
   (p/'manifest.json').write_text(json.dumps({'seasons':{'2026':source['release']}}))
   out=p/'out.json';progress=p/'progress.json';progress.write_text(json.dumps(real))
   def forbidden(*a):raise AssertionError('unexpected source request on complete checkpoint')
   x=refresh(p,out,dt.datetime(2026,3,15,5,tzinfo=UTC),extractor=forbidden,checkpoint=progress)
   self.assertEqual(x['attempts'],0);old=x['entries']['2026/2/RACE']['data'];self.assertEqual(old['fields'],real['entries']['2026/2/RACE']['data']['fields']);self.assertTrue(all(v['state']=='available'for v in old['fieldStatus'].values()))
   calls=[]
   def offline(*a):calls.append(a);raise OSError('controlled source outage')
   x=refresh(p,out,dt.datetime(2026,3,15,6,30,tzinfo=UTC),extractor=offline,checkpoint=progress)
   self.assertTrue(calls);self.assertEqual(x['entries']['2026/2/RACE']['data']['fields'],real['entries']['2026/2/RACE']['data']['fields']);self.assertEqual(x['entries']['2026/2/RACE']['data']['issuedUTC'],real['entries']['2026/2/RACE']['data']['issuedUTC'])
   self.assertIn(x['status']['2026/2/RACE']['state'],('cached','older_valid'))
   x=refresh(p,out,dt.datetime(2026,3,15,8,tzinfo=UTC),extractor=forbidden,checkpoint=progress)
   self.assertEqual(x['entries'],{})
 def test_future_distant_no_outbound_requests(self):
  with tempfile.TemporaryDirectory()as folder:
   p=Path(folder)
   def forbidden(*a):raise AssertionError('off-window request')
   x=refresh(Path('public/sport/v1'),p/'x.json',dt.datetime(2027,1,2,3,tzinfo=UTC),extractor=forbidden)
   self.assertEqual(x['attempts'],0);self.assertEqual(x['entries'],{});self.assertGreater(len(x['status']),0)
   self.assertTrue(all(v['state']=='outside_window'for v in x['status'].values()))
 def test_release_failure_keeps_atomic_pointer(self):
  with tempfile.TemporaryDirectory()as folder:
   p=Path(folder);web=p/'web';web.mkdir();pointer={'version':1,'manifestSHA256':'a'*64,'release':'2027.0.0-beta1'}
   (web/'active.json').write_text(json.dumps(pointer));before=(web/'active.json').read_bytes()
   def offline(*a):raise OSError('controlled failure')
   root,ok=release_refresh(Path('public/sport/v1'),web,p/'work',fetch=offline)
   self.assertFalse(ok);self.assertEqual((web/'active.json').read_bytes(),before)
   self.assertEqual(json.loads((web/'release-status.json').read_text())['state'],'temporary_error')
if __name__=='__main__':unittest.main()
