"""Bounded public NOAA GFS index/range probe with GDAL. No paid APIs, no live scheduling.
This verifies one fixed public historical forecast as a data-source capability.
It does not populate unrelated future race weather or publish any GRIB archive.
"""
import datetime as dt, hashlib, json, math, re, subprocess, sys, urllib.request
from pathlib import Path
HOST='https://noaa-gfs-bdp-pds.s3.amazonaws.com'
LICENSE='https://registry.opendata.aws/noaa-gfs-bdp-pds/'
FIELDS={'temperature':('TMP','2 m above ground'),'humidity':('RH','2 m above ground'),'windU':('UGRD','10 m above ground'),'windV':('VGRD','10 m above ground'),'precipitation':('APCP','surface')}
def fetch(url,max_bytes,range_=None):
 req=urllib.request.Request(url,headers={'User-Agent':'F1Fans-verified-public-GFS/1.0',**({'Range':range_} if range_ else {})})
 with urllib.request.urlopen(req,timeout=40) as r:
  assert r.geturl()==url and r.status==(206 if range_ else 200)
  body=r.read(max_bytes+1)
  assert len(body)<=max_bytes
  return body,dict(r.headers),r.status
def extract(issued,lead,lon,lat,fetcher=fetch):
 assert issued.tzinfo==dt.timezone.utc and issued.hour in (0,6,12,18) and issued.minute==issued.second==0
 assert 0<=lead<=384 and (lead<=120 or lead%3==0) and -180<=lon<=180 and -90<=lat<=90
 key=issued.strftime('%Y%m%d%H')
 url=f'{HOST}/gfs.{key[:8]}/{key[8:]}/atmos/gfs.t{key[8:]}z.pgrb2.0p25.f{lead:03}'
 idx,_,status=fetcher(url+'.idx',1_000_000)
 lines=idx.decode('ascii').splitlines()
 valid=issued+dt.timedelta(hours=lead)
 result={'issuedUTC':issued.isoformat(),'validUTC':valid.isoformat(),'point':{'lat':lat,'lon':lon},'source':LICENSE,'indexUrl':url+'.idx','indexStatus':status,'indexSHA256':hashlib.sha256(idx).hexdigest(),'fields':{}}
 for field,(variable,level) in FIELDS.items():
  matches=[]
  for i,line in enumerate(lines[:-1]):
   cols=line.split(':')
   if len(cols)<6 or cols[2]!='d='+key or cols[3]!=variable or cols[4]!=level:continue
   if field=='precipitation':
    m=re.fullmatch(r'(\d+)-(\d+) hour acc fcst',cols[5])
    if not m or int(m[2])!=lead or int(m[1])!=max(0,lead-6):continue
   elif cols[5]!=f'{lead} hour fcst' and not (lead==0 and cols[5]=='anl'):continue
   matches.append((i,cols))
  if len(matches)!=1:continue # unavailable or ambiguous, not inferred
  i,cols=matches[0]; start=int(cols[1]); end=int(lines[i+1].split(':')[1])-1
  if not 0<end-start+1<=2_000_000:raise ValueError('invalid range')
  range_=f'bytes={start}-{end}'
  body,headers,code=fetcher(url,end-start+1,range_)
  cr=next((v for k,v in headers.items() if k.lower()=='content-range'),'')
  assert re.fullmatch(f'bytes {start}-{end}/[0-9]+',cr) and len(body)==end-start+1 and body[:4]==b'GRIB' and body[-4:]==b'7777'
  info=json.loads(subprocess.check_output(['gdalinfo','-json','/vsistdin/'],input=body,timeout=30))
  assert info['size']==[1440,721] and len(info['bands'])==1
  metadata=info['bands'][0]['metadata']['']
  assert int(metadata['GRIB_VALID_TIME'].split()[0])==int(valid.timestamp())
  assert int(metadata['GRIB_REF_TIME'].split()[0])==int(issued.timestamp())
  val=float(subprocess.check_output(['gdallocationinfo','-valonly','-geoloc','/vsistdin/',str(lon),str(lat)],input=body,timeout=30))
  assert math.isfinite(val) and val!=info['bands'][0].get('noDataValue')
  unit=metadata['GRIB_UNIT']; expected={'temperature':'[C]','humidity':'[%]','windU':'[m/s]','windV':'[m/s]','precipitation':'[kg/(m^2)]'}
  assert unit==expected[field],(field,unit)
  item={'value':val,'unit':unit,'idxLine':lines[i],'range':range_,'contentRange':cr,'httpStatus':code,'sha256':hashlib.sha256(body).hexdigest(),'grid':info['size'],'geoTransform':info['geoTransform'],'sourceURL':url}
  if field=='precipitation':item['accumulationStartUTC']=(issued+dt.timedelta(hours=max(0,lead-6))).isoformat()
  result['fields'][field]=item
 fields=result['fields']
 if 'windU' in fields and 'windV' in fields:
  u,v=fields['windU']['value'],fields['windV']['value']
  result['windSpeedMps']=math.hypot(u,v)
  result['windFromDegrees']=(math.degrees(math.atan2(-u,-v))%360) if u or v else None
 return result

def forecast_for_race(root,year,round_,session,issued,now=None,extractor=extract):
    now=now or dt.datetime.now(dt.timezone.utc)
    # Bind data to our published fixture, not arbitrary coordinates or timing.
    season=json.loads((root/f'{year}.json').read_text())
    assert season['year']==year
    race=next((r for r in season['races'] if r['round']==round_),None)
    assert race and not race['classified'] and race.get('forecastCoordinate')
    scheduled=next((s for s in race['sessions'] if s[0]==session),None)
    assert scheduled and scheduled[1] and scheduled[2]
    start=dt.datetime.fromisoformat(scheduled[1]+'T'+scheduled[2]+':00+00:00')
    assert issued<=now<start and now-issued<=dt.timedelta(hours=24)
    # GFS hourly through 120h, 3-hour subsequently. Choose nearest covered valid
    # hour (ties earlier) only within 90 minutes; preserve actual valid time.
    hours=[*range(121),*range(123,385,3)]
    lead=min(hours,key=lambda h:(abs((issued+dt.timedelta(hours=h)-start).total_seconds()),h))
    assert abs((issued+dt.timedelta(hours=lead)-start).total_seconds())<=5400
    lat,lon=race['forecastCoordinate']
    result=extractor(issued,lead,lon,lat)
    return {'year':year,'round':round_,'session':session,'layout':race['circuitLayoutId'],'release':season['release'],'scheduledStartUTC':start.isoformat(),'data':result}
if __name__=='__main__':
 import argparse
 parser=argparse.ArgumentParser()
 parser.add_argument('--race',nargs=3,metavar=('YEAR','ROUND','SESSION'))
 parser.add_argument('--issued',help='UTC model cycle, ISO 8601')
 args=parser.parse_args()
 if args.race:
  assert args.issued
  y,n,s=args.race
  value=forecast_for_race(Path(__file__).resolve().parents[2]/'public/sport/v1',int(y),int(n),s,dt.datetime.fromisoformat(args.issued.replace('Z','+00:00')))
 else:
  value=extract(dt.datetime(2027,1,1,18,tzinfo=dt.timezone.utc),12,121.219722,31.338889)
  assert len(value['fields'])==5,list(value['fields'])
 print(json.dumps(value,ensure_ascii=False,indent=2))
