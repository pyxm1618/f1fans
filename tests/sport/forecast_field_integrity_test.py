"""Actual frozen GFS receipt-based controls; new runs/revisions/no-data are
explicit local protocol controls, not real NOAA corrections or race results."""
import copy,datetime as dt,hashlib,json,sys,tempfile,unittest
from pathlib import Path
sys.path.insert(0,'tools/refresh')
from forecast import refresh,validated_entry,merge_entry
import gfs_sample as g
ROOT=Path('public/sport/v1')
PACKET=json.loads(Path('tests/sport/fixtures/gfs-shanghai-20260315.json').read_text())
KEY='2026/2/RACE';BASE=PACKET['entries'][KEY];DATA=BASE['data'];UTC=dt.timezone.utc
STAMP=g.timestamp(PACKET['checkedUTC']);ISSUE=g.timestamp(DATA['issuedUTC']);START=g.timestamp(BASE['scheduledStartUTC'])
RUN=g.target_run(ISSUE,START);LON=DATA['point']['lon'];LAT=DATA['point']['lat']
ETAG='"8c1ccf8719e752278143f84ee15b328c"';OTHER='"'+('2'*32)+'"'
def raw_subset(keys,etag=None):
 d=copy.deepcopy(DATA);d['fields']={k:copy.deepcopy(DATA['fields'][k])for k in keys}
 if etag:
  for f in d['fields'].values():f['objectETag']=etag
 return d
def norm(d,run=RUN):return g.normalize_data(d,run,LON,LAT)
def fake_hash(label):return hashlib.sha256(('isolated protocol control '+label).encode()).hexdigest()
def receipt_for(key,issue=ISSUE,run=None):
 # New cycle shape constructed from an existing exact source receipt solely
 # for identity rejection/selection tests. Not published as real data.
 run=run or g.target_run(issue,START)
 f=copy.deepcopy(DATA['fields'][key]);cols=f['idxLine'].split(':')
 cols[2]='d='+run['key'];cols[5]=f"{run['lead']} hour fcst"
 f['idxLine']=':'.join(cols);f['sourceURL']=run['url'];f['sha256']=fake_hash(key+run['key'])
 return f
class Fields(unittest.TestCase):
 def test_complement_and_checkpoint_recovery_no_cross_slot(self):
  a=norm(raw_subset(['temperature','humidity','windU']))
  b=norm(raw_subset(['temperature','windU','windV']))
  merged=g.merge_data(a,b)
  self.assertEqual(set(merged['fields']),{'temperature','humidity','windU','windV'})
  self.assertEqual(merged['fields']['humidity'],DATA['fields']['humidity'])
  self.assertAlmostEqual(merged['windSpeedMps'],DATA['windSpeedMps'])
  self.assertEqual(merged['fieldStatus']['humidity']['state'],'retained')
  self.assertFalse(g.complete(merged))
  full=g.merge_data(merged,norm(DATA));self.assertTrue(g.complete(full));self.assertEqual(full['fields'],DATA['fields'])
  with tempfile.TemporaryDirectory()as folder:
   p=Path(folder);s=json.loads((ROOT/'2026.json').read_text());r=s['races'][1].copy();r['classified']=False;r['sessions']=[x for x in r['sessions']if x[0]=='RACE']
   (p/'2026.json').write_text(json.dumps({'year':2026,'release':s['release'],'races':[r]}));(p/'manifest.json').write_text(json.dumps({'seasons':{'2026':s['release']}}))
   emit=lambda dest,d:g_json(dest,{**PACKET,'entries':{KEY:{**BASE,'data':d}}})
   out=p/'out.json';cp=p/'cp.json';emit(out,a);emit(cp,b)
   precise=STAMP+dt.timedelta(microseconds=123456)
   x=refresh(p,out,precise,budget=0,checkpoint=cp)
   self.assertEqual(set(x['entries'][KEY]['data']['fields']),set(merged['fields']))
   self.assertEqual(x['status'][KEY]['state'],'budget_deferred')
   calls=[]
   def restore(*args):calls.append(args);return copy.deepcopy(DATA)
   x=refresh(p,out,precise,extractor=restore,checkpoint=cp)
   self.assertEqual(len(calls),1);self.assertEqual(x['entries'][KEY]['data']['fields'],DATA['fields'])
   # A later unrelated model/race identity in checkpoint cannot supersede.
   bad=copy.deepcopy(BASE);bad['round']=99
   g_json(cp,{**PACKET,'entries':{KEY:bad}})
   x=refresh(p,out,precise,extractor=lambda *args:self.fail('complete exact receipt should be reused'),checkpoint=cp)
   self.assertEqual(x['entries'][KEY]['data']['fields'],DATA['fields'])
   emit(out,a);emit(cp,norm(raw_subset(['windV','precipitation'])))
   x=refresh(p,out,precise,extractor=lambda *args:self.fail('all exact fields verified from complementary receipts'),checkpoint=cp)
   self.assertEqual(x['attempts'],0);self.assertEqual(x['status'][KEY]['state'],'complete_retained');self.assertEqual(set(x['entries'][KEY]['data']['fields']),set(DATA['fields']))
 def test_strict_field_and_object_evidence_conflicts(self):
  a=norm(raw_subset(list(DATA['fields']),ETAG))
  for patch in [{'unit':'[K]'},{'sha256':'wrong'},{'sourceURL':'https://invalid.example/'},{'range':'bytes=0-2'},{'grid':[1,2]},{'value':float('nan')},{'grib':{'element':'VGRD','level':'2-HTGL','refSeconds':int(ISSUE.timestamp()),'validSeconds':int(START.timestamp()),'forecastSeconds':25200}}]:
   b=raw_subset(['temperature','humidity'],ETAG);b['fields']['temperature'].update(patch)
   v=norm(b);self.assertNotIn('temperature',v['fields'])
   m=g.merge_data(a,v);self.assertEqual(m['fields']['temperature'],a['fields']['temperature']);self.assertFalse(g.complete(m))
  b=raw_subset(['temperature','humidity'],ETAG);b['fields']['humidity']['objectETag']=OTHER
  with self.assertRaisesRegex(ValueError,'mixed source object revisions'):norm(b)
  # Same raw bytes cannot validate a contradictory model value.
  b=raw_subset(['temperature','humidity'],ETAG);b['fields']['temperature']['value']+=1
  v=g.merge_data(a,norm(b));self.assertEqual(v['fields'],a['fields']);self.assertTrue(v['revisionPending'])
  # A changed digest with same strong ETag is contradictory, not a revision.
  b['fields']['temperature']['sha256']=fake_hash('different bytes same etag')
  v=g.merge_data(a,norm(b));self.assertEqual(v['fields'],a['fields']);self.assertTrue(v['revisionPending'])
  # Distinct real object identity is a new receipt, NEVER combine old
  # missing humidity/wind fields with a newer revised partial.
  b=raw_subset(['temperature'],OTHER);b['fields']['temperature']['sha256']=fake_hash('revised temperature');b['fields']['temperature']['value']+=1
  v=g.merge_data(a,norm(b));self.assertEqual(set(v['fields']),{'temperature'});self.assertTrue(v['sourceRevision'])
  self.assertEqual(v['fields']['temperature']['value'],DATA['fields']['temperature']['value']+1)
  # Different index with same source object: incomplete changed index
  # cannot borrow old fields to claim the new index.
  b=raw_subset(['temperature'],ETAG);b['indexSHA256']=fake_hash('revised index')
  v=g.merge_data(a,norm(b));self.assertEqual(v['indexSHA256'],a['indexSHA256']);self.assertTrue(v['revisionPending'])
  b=raw_subset(list(DATA['fields']),ETAG);b['indexSHA256']=fake_hash('revised complete index')
  v=g.merge_data(a,norm(b));self.assertEqual(v['indexSHA256'],b['indexSHA256']);self.assertTrue(v['sourceRevision'])
 def test_real_model_nodata_protocol_not_invented_from_error(self):
  # Positive is a hypothetical independently decoded source-missing cell;
  # NOAA historical bytes in this fixture are non-missing. Actual source
  # verification of the five original fields is covered by the raw control.
  a=norm(raw_subset(list(DATA['fields']),ETAG))
  b=raw_subset([],OTHER)
  b['fieldStatus']={'temperature':{'state':'source_nodata'}} # no proof
  v=g.merge_data(a,norm(b));self.assertEqual(v['fields']['temperature'],a['fields']['temperature'])
  missing=copy.deepcopy(DATA['fields']['temperature']);missing.update({'value':None,'objectETag':OTHER,'sha256':fake_hash('hypothetical decoded nodata object'),'grib':{'element':'TMP','level':'2-HTGL','refSeconds':int(ISSUE.timestamp()),'validSeconds':int(START.timestamp()),'forecastSeconds':25200},'nodata':{'declaredNoData':'NaN','sample':'NaN'}})
  b['fieldStatus']['temperature']['evidence']=missing
  v=g.merge_data(a,norm(b));self.assertNotIn('temperature',v['fields']);self.assertEqual(v['fieldStatus']['temperature']['state'],'source_nodata');self.assertTrue(v['sourceRevision'])
  # A mismatched sample or same original bytes cannot authorize a withdrawal.
  bad=copy.deepcopy(b);bad['fieldStatus']['temperature']['evidence']['nodata']['sample']='0'
  self.assertEqual(g.merge_data(a,norm(bad))['fields']['temperature'],a['fields']['temperature'])
  same=copy.deepcopy(b);same['fieldStatus']['temperature']['evidence']['sha256']=DATA['fields']['temperature']['sha256']
  self.assertEqual(g.merge_data(a,norm(same))['fields']['temperature'],a['fields']['temperature'])
 def test_new_cycle_point_time_and_release_are_not_mixable(self):
  old=norm(DATA);latest=ISSUE+dt.timedelta(hours=6);run=g.target_run(latest,START)
  src=copy.deepcopy(DATA);src.update({'issuedUTC':latest.isoformat(),'validUTC':START.isoformat(),'indexUrl':run['url']+'.idx','indexSHA256':fake_hash('new cycle index'),'fields':{'temperature':receipt_for('temperature',latest,run)}})
  new=norm(src,run)
  v=g.merge_data(old,new);self.assertEqual(set(v['fields']),{'temperature'});self.assertEqual(v['issuedUTC'],latest.isoformat())
  self.assertEqual(g.merge_data(v,old)['fields'],v['fields'])
  for change in [{'point':{'lon':-99,'lat':0}},{'validUTC':'2026-03-15T08:00:00Z'},{'source':'https://unapproved.example/'}]:
   bad={**src,**change}
   with self.assertRaises(ValueError):norm(bad,run)
  r=json.loads((ROOT/'2026.json').read_text())['races'][1];r['classified']=False
  for change in [{'year':2025},{'layout':'other'},{'session':'FP1'},{'release':'wrong'},{'scheduledStartUTC':'2026-03-15T08:00:00Z'}]:
   self.assertIsNone(validated_entry({**BASE,**change},2026,r,'RACE',START,STAMP,BASE['release']))
  self.assertIsNone(validated_entry(BASE,2026,r,'RACE',START,START,BASE['release']))
 def test_all_range_failures_retain_verified_partial_and_retry(self):
  old=norm(raw_subset(['temperature','humidity','windU']))
  missing=norm(raw_subset([]))
  self.assertFalse(g.informative(missing))
  v=g.merge_data(old,missing);self.assertEqual(v['fields'],old['fields'])
  self.assertTrue(all(v['fieldStatus'][k]['state']=='retained' for k in old['fields']))
  self.assertNotIn('windSpeedMps',v);self.assertFalse(g.complete(v))
  self.assertTrue(g.complete(g.merge_data(v,norm(DATA))))
  union=g.merge_data(v,norm(raw_subset(['windV','precipitation'])));self.assertTrue(g.covered(union));self.assertFalse(g.complete(union));self.assertEqual(set(union['fields']),set(DATA['fields']))
def g_json(p,v):p.write_text(json.dumps(v))
if __name__=='__main__':unittest.main()
