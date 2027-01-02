"""Import an independently sourced Copernicus/Open-Meteo historical daily reanalysis.
Use the distribution's CC BY-SA 4.0 terms conservatively for this separate asset.
No observed on-track weather, no interpolation, no weather forecast, no current feeds.
"""
from pathlib import Path
import collections,datetime,hashlib,json,math,sys,zoneinfo
ROOT=Path(__file__).resolve().parents[2]
PIN='2020337f25520476564e596845141e965e9b236cded488f35e2f84954483c2e0'
LICENSE_PIN='8eb96d27d19ce6539814b06e42655ae95dd0ab7f331e3ce628834505cf789927'
COMMIT='8f79dfb7f88059cc341665293d44431e8d7d06df'
BASE='https://github.com/Alex-Farley/formula-1-data/blob/'+COMMIT
def build(path,license_file):
 data=Path(path).read_bytes();lic=Path(license_file).read_bytes()
 assert hashlib.sha256(data).hexdigest()==PIN and hashlib.sha256(lic).hexdigest()==LICENSE_PIN
 assert hashlib.sha1(b'blob '+str(len(data)).encode()+b'\0'+data).hexdigest()=='185a2d0ba4385a3ed81deea684f3cf4752ae3b7b'
 assert b'Data licence' in lic and b'CC BY-SA 4.0' in lic and b'Contains modified Copernicus Climate Change Service information 2026' in lic
 root=ROOT/'public/sport/v1';manifest=json.loads((root/'manifest.json').read_text());seasons={}
 out={};excluded=[];counts=collections.Counter()
 for line in data.decode().splitlines():
  if not line.strip() or line.startswith('#'):continue
  y,n,day,c,lat,lon,tz,temp,rain,h,wind=line.split('|');y,n=int(y),int(n)
  if y not in seasons:seasons[y]=json.loads((root/f'{y}.json').read_text())
  race=next((r for r in seasons[y]['races'] if r['round']==n),None)
  key=f'{y}/{n}'
  assert key not in out
  if not race or not race['classified'] or race['circuitId']!=c:excluded.append({'identity':key,'reason':'race_or_circuit_mismatch'});continue
  # UTC source time may cross midnight; use the stated local-day timezone.
  local=datetime.datetime.fromisoformat(race['date']+'T'+race['time']+':00+00:00').astimezone(zoneinfo.ZoneInfo(tz)).date().isoformat() if race['time'] else race['date']
  if local!=day:excluded.append({'identity':key,'reason':'local_day_mismatch','sourceDay':day,'expectedDay':local});continue
  lat,lon,temp,rain,h,wind=map(float,(lat,lon,temp,rain,h,wind))
  assert all(math.isfinite(v) for v in (lat,lon,temp,rain,h,wind))
  assert -90<=lat<=90 and -180<=lon<=180 and rain>=0 and 0<=h<=24 and wind>=0
  out[key]={'year':y,'round':n,'circuitId':c,'layout':race['circuitLayoutId'],'release':manifest['seasons'][str(y)],'sourceDay':day,'timezone':tz,'coordinate':[lat,lon],'airMaxC':temp,'rainMm':rain,'rainHours':h,'windMaxKmh':wind}
  counts[y]+=1
 assert len(out)==1167 and counts[2026]==19 and excluded==[{'identity':'2023/21','reason':'local_day_mismatch','sourceDay':'2023-11-18','expectedDay':'2023-11-19'}]
 provenance={'source':BASE+'/harvest/race_weather_modelled.txt','sourceSha256':PIN,'sourceBlob':'185a2d0ba4385a3ed81deea684f3cf4752ae3b7b','license':'CC BY-SA 4.0','licenseUrl':BASE+'/LICENSE-DATA','licenseSha256':LICENSE_PIN,'credit':'Lap Ledger (Alex Farley), Open-Meteo / Copernicus ERA5 / ERA5-Land, F1DB coordinates (Marcel Overdijk and contributors).','upstreamLicense':'CC BY 4.0','modification':'Selected exact matched race identities and local days; mapped units and JSON fields; one mismatched local day excluded. Modelled not measured.','copernicusNotice':'Contains modified Copernicus Climate Change Service information 2026. Neither the European Commission nor ECMWF is responsible for any use that may be made of the Copernicus information or data it contains.'}
 directory=ROOT/'public/sport/modelled-weather';directory.mkdir(parents=True,exist_ok=True)
 hashes={};coverage={}
 for y in sorted(counts):
  records={k:v for k,v in out.items() if v['year']==y}
  buf=(json.dumps({'year':y,'data':records},ensure_ascii=False,separators=(',',':'))+'\n').encode()
  (directory/f'{y}.json').write_bytes(buf)
  hashes[str(y)]=hashlib.sha256(buf).hexdigest()
  coverage[str(y)]=sorted(v['round'] for v in records.values())
 (directory/'manifest.json').write_text(json.dumps({'provenance':provenance,'files':hashes,'coverage':coverage,'count':len(out),'excluded':excluded},ensure_ascii=False,separators=(',',':'))+'\n')
if __name__=='__main__':build(sys.argv[1],sys.argv[2])
