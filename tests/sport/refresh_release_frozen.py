"""Full publication-path control using the exact official frozen source
archives, with a labelled controlled HTTP metadata reply, not a live API claim.
Requires the two original immutable release archives supplied by the reviewer.
"""
import hashlib,json,os,shutil,sys,tempfile
from pathlib import Path
sys.path.insert(0,'tools/refresh')
from f1db_release import refresh, bootstrap, SOURCE, LOCK, BASE
if len(sys.argv)!=3:raise SystemExit('Usage: refresh_release_frozen.py stable.tgz beta.tgz')
seed=Path('public/sport/v1')
with tempfile.TemporaryDirectory()as d:
 p=Path(d);web=p/'web';work=p/'archives';work.mkdir()
 for src,lock in zip(sys.argv[1:],LOCK):
  b=Path(src).read_bytes();assert hashlib.sha256(b).hexdigest()==lock[1]
  shutil.copyfile(src,work/(lock[0]+'.tgz'))
 actual=work/(LOCK[1][0]+'.tgz')
 metadata=[{'tag_name':'v'+LOCK[1][0],'draft':False,'published_at':LOCK[1][4],'assets':[{'name':'f1db-json-single.tgz','digest':'sha256:'+LOCK[1][1],'browser_download_url':BASE+'v'+LOCK[1][0]+'/f1db-json-single.tgz','size':actual.stat().st_size}]}]
 seen=[]
 def controlled(url,limit):
  seen.append(url);assert url==SOURCE # exact local archives, no duplicate downloads.
  return json.dumps(metadata).encode()
 bootstrap(seed,web)
 root,ok=refresh(seed,web,work,controlled)
 assert ok
 m=json.loads((root/'manifest.json').read_text());w=json.loads((root/'2026-weather.json').read_text())
 assert m['weatherCoverage']['2026']==w['coveredSessions']==114
 assert len(w['races'])==23 and w['races']['15']['RACE']['provider']=='Iowa Environmental Mesonet'
 before=(web/'active.json').read_bytes()
 # Forecast-only metadata check with an otherwise valid seed lacking its
 # weather file cannot erase already published, same-session receipts.
 bare=p/'bare';bare.mkdir()
 root2,ok2=refresh(bare,web,work,controlled)
 assert ok2 and (web/'active.json').read_bytes()==before and root2==root
 print(json.dumps({'control':'frozen real source archives; controlled metadata reply','sourceRequests':seen,'manifestSHA256':root.name,'coverage':m['weatherCoverage'],'cachedBytes':sum(x.stat().st_size for x in root.iterdir()),'retention':'PASS'},indent=2))
