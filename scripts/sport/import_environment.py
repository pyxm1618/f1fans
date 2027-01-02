"""Reproducible, offline import of individually verified CC BY layout and CC0 observation facts.
The evidence package contains no restricted sources. Its entire SHA-256 and per-asset
source identity must match. Never downloads an annual file at runtime.
"""
from pathlib import Path
from xml.etree import ElementTree
from datetime import datetime
import hashlib,json,sys,zipfile,math
ROOT=Path(__file__).resolve().parents[2]
PIN='5dcb280b28aac55d441926befee41441177feec5f2b96fa53925af9fb6829221'
LAYOUTS_PIN='b39b4724c6e9ab685d7181fb5dc0c300e87f55efc683fda8db487165169e6ff9'
COMMIT='1d456ade96225c8b2a104e5c026169a2ffbee0a2'
LAYOUTS={
 'yas-marina-2':'6ea90cc992d5b673d8085c3b6459c844109ae27c',
 'yas-marina-1':'ed0fd0e6f01f02bbf0a0e80dfe7b06abff6078f3',
 'shanghai-1':'bd7d52f9562d26aacb01b4327db6fbc9767653b8',
}
STATIONS={
 '2026/23':('AEI0000OMAA','2026-12-06','yas-marina-2','db8b09231279f509f795975e372ab137f56e0436dd55c5d33c53e7fd402e445b'),
 '2026/2':('CHI0000ZSSS','2026-03-15','shanghai-1','a93989c298f54ad98227d85d5ffd732aef940303d07608be5c98f47391fe9f36')
}
def git_blob(raw):return hashlib.sha1(b'blob '+str(len(raw)).encode()+b'\0'+raw).hexdigest()
def write_layout(out,layout,data,url,blob,sha):
 assert blob==git_blob(data) and hashlib.sha256(data).hexdigest()==sha
 root=ElementTree.fromstring(data)
 assert root.tag=='{http://www.w3.org/2000/svg}svg' and all(x.tag in {'{http://www.w3.org/2000/svg}svg','{http://www.w3.org/2000/svg}path'} for x in root.iter())
 assert all('url(' not in v.lower() and 'javascript:' not in v.lower() and not k.lower().startswith('on') and 'href' not in k.lower() for x in root.iter() for k,v in x.attrib.items())
 dest=ROOT/'public/sport/layouts'/f'{layout}.svg';dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(data)
 out['layouts'][layout]={'url':url,'blob':blob,'sha256':sha,'creator':'Jules Roy / F1DB','license':'CC BY 4.0','sourceCommit':COMMIT}
def build(path,layouts_path):
 raw=Path(path).read_bytes()
 assert hashlib.sha256(raw).hexdigest()==PIN
 out={'layouts':{},'weather':{}}
 with zipfile.ZipFile(path) as z:
  m=json.loads(z.read('manifest.json'));assert m['f1dbCommit']==COMMIT
  manifest={r['name']:r for r in m['records']}
  for layout,blob in LAYOUTS.items():
   n=f'src/assets/circuits/black-outline/{layout}.svg';data=z.read(n);ref=manifest[n]
   assert ref['gitBlobSha']==git_blob(data)==blob
   assert ref['sha256']==hashlib.sha256(data).hexdigest()
   write_layout(out,layout,data,ref['url'],blob,ref['sha256'])
  for key,(station,day,layout,sha) in STATIONS.items():
   season,round=map(int,key.split('/'))
   year=json.loads((ROOT/f'public/sport/v1/{season}.json').read_text())
   race=next(x for x in year['races'] if x['round']==round)
   assert race['date']==day and race['circuitLayoutId']==layout and race['classified']
   data=json.loads(z.read(f'noaa/{station}-{day}.json'));e=data['evidence'];obs=data['observations']
   assert e['station']==station and e['sha256']==sha and e['selectedCount']==len(obs)
   assert e['status']==200 and len(obs)>0 and all(x['STATION']==station and x['DATE'][:10]==day for x in obs)
   assert all(obs[i-1]['DATE']<obs[i]['DATE'] for i in range(1,len(obs)))
   lat,lon=map(float,(obs[0]['LATITUDE'],obs[0]['LONGITUDE']))
   a,b=e['raceCircuit'];rad=math.radians;d=2*6371*math.asin(math.sqrt(math.sin(rad(lat-a)/2)**2+math.cos(rad(lat))*math.cos(rad(a))*math.sin(rad(lon-b)/2)**2))
   assert abs(d-e['distance_km'])<.1
   fields=('temperature','relative_humidity','wind_speed','wind_direction','sea_level_pressure')
   values=[]
   for o in obs:
    fieldsOut={}
    for field in fields:
     r=o[field];v=r['value'];q=r['qualityCode']
     # Only source values with blank/no adverse flag or quality flag 1 (passed).
     val=float(v) if v is not None and q in ('','1') else None
     fieldsOut[field]={'value':val,'qualityCode':q,'measureCode':r['measureCode'],'reportType':r['reportType'],'source':r['source'],'sourceStation':r['sourceStation']}
    values.append({'time':o['DATE']+'Z','fields':fieldsOut})
   out['weather'][key]={'station':station,'stationName':obs[0]['Station_name'],'layout':layout,'date':day,'coordinate':[lat,lon],'distanceKm':e['distance_km'],'sourceUrl':e['url'],'fileSHA256':sha,'retrievedUtc':e['retrievedUtc'],'license':'CC0 1.0','observations':values}
 assert hashlib.sha256(Path(layouts_path).read_bytes()).hexdigest()==LAYOUTS_PIN
 with zipfile.ZipFile(layouts_path) as z:
  m=json.loads(z.read('manifest.json')); assert m['commit']==COMMIT
  expected={(y,r['round'],r['grandPrixId'],r['circuitLayoutId']) for y in (2026,2027) for r in json.loads((ROOT/f'public/sport/v1/{y}.json').read_text())['races']}
  actual=set()
  for ref in m['refs']:
   layout=ref['layoutId'];path=ref['sourcePath'];assert path==f'src/assets/circuits/black-outline/{layout}.svg'
   actual.update((y,n,g,layout) for y,n,g in ref['races'])
   data=z.read(path);write_layout(out,layout,data,f'https://raw.githubusercontent.com/f1db/f1db/{COMMIT}/{path}',ref['gitBlobSha'],hashlib.sha256(data).hexdigest())
  assert actual==expected and len(m['refs'])==27
 (ROOT/'sport/historicalEnvironment.json').write_text(json.dumps(out,ensure_ascii=False,separators=(',',':'))+'\n')
if __name__=='__main__':build(sys.argv[1],sys.argv[2])
