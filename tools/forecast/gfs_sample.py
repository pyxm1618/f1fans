"""Bounded public NOAA GFS index/range verification and exact-field receipts.
One damaged field cannot discard other independently verified model values.
No paid APIs, unrelated coordinates or GRIB archive publication."""
import datetime as dt, hashlib, json, math, re, subprocess, urllib.request, xml.etree.ElementTree as ET
from pathlib import Path

CONTRACT=json.loads((Path(__file__).resolve().parents[2]/'sport'/'forecastContract.json').read_text())
HOST=CONTRACT['host']; LICENSE=CONTRACT['source']; SPECS=CONTRACT['fields']
FIELDS={k:(v['variable'],v['level'])for k,v in SPECS.items()}
UTC=dt.timezone.utc
RETRY_STATES={'temporary_error','not_returned','ambiguous_index','retained'}
TERMINAL_STATES={'available','source_nodata','not_applicable'}

def accumulation_start(lead):return ((lead-1)//6)*6 if lead>0 else 0
def valid_issue(t):
 return t.tzinfo is not None and t.utcoffset()==dt.timedelta(0) and t.hour in (0,6,12,18) and t.minute==t.second==t.microsecond==0
def timestamp(value):
 if not isinstance(value,str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|\+00:00)',value):raise ValueError('invalid UTC timestamp')
 return dt.datetime.fromisoformat(value.replace('Z','+00:00')).astimezone(UTC)
def finite(x):return type(x) in (float,int) and math.isfinite(x)
def hash_ok(x):return isinstance(x,str) and re.fullmatch(r'[a-f0-9]{64}',x) is not None
def canonical_run(issued,lead):
 if not valid_issue(issued) or type(lead)is not int or not 0<=lead<=384 or (lead>120 and lead%3):raise ValueError('unsupported forecast cycle/step')
 key=issued.strftime('%Y%m%d%H');valid=issued+dt.timedelta(hours=lead)
 url=f'{HOST}/gfs.{key[:8]}/{key[8:]}/atmos/gfs.t{key[8:]}z.pgrb2.0p25.f{lead:03}'
 return {'issued':issued,'valid':valid,'lead':lead,'key':key,'url':url}
def target_run(issued,start):
 hours=[*range(121),*range(123,385,3)]
 lead=min(hours,key=lambda h:(abs((issued+dt.timedelta(hours=h)-start).total_seconds()),h))
 run=canonical_run(issued,lead)
 if abs((run['valid']-start).total_seconds())>5400:raise ValueError('outside GFS window')
 return run

def grib_matches(field,meta,run):
 try:
  spec=SPECS[field];lead=run['lead'];start=accumulation_start(lead)
  elem=meta['element'];level=meta['level'];forecast=meta['forecastSeconds']
  if level!=spec['gribLevel'] or meta['refSeconds']!=int(run['issued'].timestamp()) or meta['validSeconds']!=int(run['valid'].timestamp()):return False
  if field=='precipitation':
   # GDAL uses APCP01/APCP03/APCP06 (or bare APCP) for the accumulated
   # time layer. Forecast seconds may designate the accumulation start.
   return lead>0 and elem in ('APCP',f'APCP{lead-start:02}') and forecast in (start*3600,lead*3600)
  return elem==spec['variable'] and forecast==lead*3600
 except (KeyError,TypeError,ValueError):return False

def explicit_number(s):
 if not isinstance(s,str):raise ValueError('missing GDAL sample token')
 if s.lower()=='nan':return float('nan')
 if not re.fullmatch(r'[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?',s.strip()):raise ValueError('bad sample token')
 n=float(s)
 if not math.isfinite(n):raise ValueError('not a finite or declared NaN token')
 return n

def raster_cell(lon,lat):
 gt=CONTRACT['geoTransform']
 x,y=math.floor((lon-gt[0])/gt[1]),math.floor((lat-gt[3])/gt[5])
 return (x,y) if 0<=x<CONTRACT['grid'][0] and 0<=y<CONTRACT['grid'][1] else None

def nodata_matches(evidence,lon=None,lat=None):
 try:
  a=explicit_number(evidence['declaredNoData'])
  if evidence.get('method')=='gdal_empty_band_at_valid_pixel':
   # GDAL valonly legitimately emits no token for a masked no-data cell.
   # Accept that only with a declared band nodata and an independently
   # decoded XML BandReport at the expected in-bounds pixel.
   return evidence['sample']=='' and type(evidence['pixel'])is int and type(evidence['line'])is int and raster_cell(lon,lat)==(evidence['pixel'],evidence['line'])
  b=explicit_number(evidence['sample'])
  return a==b or (math.isnan(a) and math.isnan(b))
 except (KeyError,ValueError,TypeError,OverflowError):return False

def receipt_matches(field,item,run,nodata=False,lon=None,lat=None):
 try:
  spec=SPECS[field];lead=run['lead']
  if not isinstance(item,dict) or item['unit']!=spec['unit'] or item['httpStatus']!=206 or not hash_ok(item['sha256']) or item['sourceURL']!=run['url'] or item['grid']!=CONTRACT['grid'] or item['geoTransform']!=CONTRACT['geoTransform']:return False
  cols=item['idxLine'].split(':')
  if len(cols)!=7 or cols[-1]!='' or not re.fullmatch(r'\d+',cols[0]) or not re.fullmatch(r'\d+',cols[1]) or int(cols[0])<1 or cols[2]!='d='+run['key'] or cols[3]!=spec['variable'] or cols[4]!=spec['level']:return False
  if field=='precipitation':
   if lead==0 or cols[5]!=f'{accumulation_start(lead)}-{lead} hour acc fcst' or timestamp(item['accumulationStartUTC'])!=run['issued']+dt.timedelta(hours=accumulation_start(lead)):return False
  elif (cols[5]!=f'{lead} hour fcst' and not(lead==0 and cols[5]=='anl')) or 'accumulationStartUTC'in item:return False
  req=re.fullmatch(r'bytes=(\d+)-(\d+)',item['range']);reply=re.fullmatch(r'bytes (\d+)-(\d+)/(\d+)',item['contentRange'])
  if not req or not reply:return False
  a,b=map(int,req.groups());x,y,total=map(int,reply.groups())
  if a!=int(cols[1]) or (a,b)!=(x,y) or not 0<b-a+1<=2_000_000 or total<=b or any(v>2**53-1 for v in (int(cols[0]),a,b,total)):return False
  # Old locked original source receipts predate the added explicit GRIB
  # metadata. Newly extracted receipts must bind their decoded variable/level.
  if 'objectETag'in item and (not isinstance(item['objectETag'],str) or not re.fullmatch(r'"[\x21\x23-\x7e]{1,128}"',item['objectETag'])):return False
  if 'grib'in item and not grib_matches(field,item['grib'],run):return False
  if nodata:return item['value']is None and 'grib'in item and nodata_matches(item['nodata'],lon,lat)
  value=item['value']
  return finite(value) and (field!='humidity' or 0<=value<=100) and (field!='precipitation' or value>=0) and 'nodata'not in item
 except (KeyError,TypeError,ValueError,AttributeError,OverflowError):return False

def add_wind(data):
 data.pop('windSpeedMps',None);data.pop('windFromDegrees',None)
 fields=data['fields']
 if 'windU'in fields and 'windV'in fields:
  u,v=fields['windU']['value'],fields['windV']['value']
  data['windSpeedMps']=math.hypot(u,v)
  data['windFromDegrees']=math.degrees(math.atan2(-u,-v))%360 if u or v else None
 return data

def normalize_data(data,run,lon,lat):
 if not isinstance(data,dict) or data.get('source')!=LICENSE or data.get('indexStatus')!=200 or data.get('indexUrl')!=run['url']+'.idx' or not hash_ok(data.get('indexSHA256')) or timestamp(data.get('issuedUTC'))!=run['issued'] or timestamp(data.get('validUTC'))!=run['valid'] or data.get('point')!={'lat':lat,'lon':lon} or not isinstance(data.get('fields'),dict):
  raise ValueError('forecast run/source identity mismatch')
 provided=data['fields']; statuses=data.get('fieldStatus')
 if not isinstance(statuses,dict):statuses={}
 fields={}; states={}
 for field in FIELDS:
  supplied=provided.get(field);status=statuses.get(field)
  if not isinstance(status,dict):status={}
  if field=='precipitation' and run['lead']==0:
   states[field]={'state':'not_applicable','reason':'no_accumulation_at_analysis'};continue
  if receipt_matches(field,supplied,run):
   fields[field]=supplied
   states[field]={'state':'retained','reason':status.get('reason','field_recheck_pending')} if status.get('state')=='retained' else {'state':'available'}
  elif supplied is None and status.get('state')=='source_nodata' and receipt_matches(field,status.get('evidence'),run,True,lon,lat):
   states[field]={'state':'source_nodata','evidence':status['evidence'],**({'retryReason':str(status['retryReason'])[:100]} if status.get('retryReason') else {})}
  else:
   state=status.get('state')
   states[field]={'state':state if state in RETRY_STATES and state!='retained' else 'temporary_error' if supplied is not None else 'not_returned','reason':'invalid_field_receipt' if supplied is not None else str(status.get('reason','missing_verified_field'))[:100]}
 objects=[*fields.values(),*(s['evidence']for s in states.values()if s['state']=='source_nodata')]
 if len({v['contentRange'].rsplit('/',1)[1]for v in objects})>1 or len({v['objectETag']for v in objects if 'objectETag'in v})>1:raise ValueError('mixed source object revisions')
 return add_wind({**{k:data[k]for k in ('point','source','indexUrl','indexStatus','indexSHA256')},'issuedUTC':run['issued'].isoformat(),'validUTC':run['valid'].isoformat(),'fields':fields,'fieldStatus':states,**({'revisionPending':True}if data.get('revisionPending')is True else {}),**({'sourceRevision':True}if data.get('sourceRevision')is True else {})})

def informative(data):
 return bool(data['fields']) or any(s['state']=='source_nodata' for s in data['fieldStatus'].values())
def complete(data):return not data.get('revisionPending') and all(s['state']in TERMINAL_STATES and not s.get('retryReason') for s in data['fieldStatus'].values())
def covered(data):
 # A union of independently verified fields of one exact source object
 # can be fully covered even if the most recent range pass was partial.
 return not data.get('revisionPending') and all(k in data['fields'] or s['state'] in ('source_nodata','not_applicable') for k,s in data['fieldStatus'].items())
def field_proof(data,k):
 f=data['fields'].get(k)
 return f if f is not None else data['fieldStatus'].get(k,{}).get('evidence') if data['fieldStatus'].get(k,{}).get('state')=='source_nodata' else None

def object_identity(data):
 proofs=[p for k in FIELDS if (p:=field_proof(data,k))is not None]
 return (next((p['objectETag']for p in proofs if 'objectETag'in p),None),next((p['contentRange'].rsplit('/',1)[1]for p in proofs),None))

def pending_revision(data,reason):
 states={}
 for k,s in data['fieldStatus'].items():
  states[k]={'state':'retained','reason':reason} if k in data['fields'] else ({**s,'retryReason':reason}if s['state']=='source_nodata'else s)
 return add_wind({**data,'fieldStatus':states,'revisionPending':True})

def merge_data(old,new):
 """Both inputs are normalized against the exact actual race binding.
 Never union distinct model runs, indices or source object revisions.
 Complementary receipts of the same source identity remain eligible."""
 if not old:return new
 if not new:return old
 oi=timestamp(old['issuedUTC']);ni=timestamp(new['issuedUTC'])
 same_run=all(old[k]==new[k] for k in ('issuedUTC','validUTC','point','source','indexUrl','indexStatus'))
 if ni<oi:return old
 if ni>oi or not same_run:return new if informative(new) else old
 aetag,alen=object_identity(old);betag,blen=object_identity(new)
 same_index=old['indexSHA256']==new['indexSHA256']
 overlap=[(a,b)for k in FIELDS if (a:=field_proof(old,k))is not None and (b:=field_proof(new,k))is not None]
 # Identical bytes at one exact point cannot deliver two different values
 # or contradictory no-data declarations. Keep the trusted receipt, retry.
 if any(a['sha256']==b['sha256'] and (a['value']!=b['value'] or a.get('nodata')!=b.get('nodata') or (same_index and (a['range']!=b['range'] or a['idxLine']!=b['idxLine'])))for a,b in overlap):
  return pending_revision(old,'same_bytes_conflicting_value')
 revised=bool(aetag and betag and aetag!=betag) or bool(alen and blen and alen!=blen) or any(a['sha256']!=b['sha256']for a,b in overlap)
 if revised:
  # Same strong object tag plus contradictory bytes is not a verified
  # revision. A proven distinct object is shown as its own partial version.
  if aetag and aetag==betag:return pending_revision(old,'conflicting_source_object')
  return add_wind({**new,'sourceRevision':True}) if informative(new) else pending_revision(old,'source_revision_unavailable')
 if not same_index:
  if informative(new) and all(field_proof(old,k)is None or field_proof(new,k)is not None for k in FIELDS):return add_wind({**new,'sourceRevision':True})
  return pending_revision(old,'index_revision_incomplete')
 if bool(aetag)!=bool(betag) and not overlap and informative(old) and informative(new):
  # A legacy receipt can be paired with a tagged one only if at least one
  # overlapping field corroborates the same source bytes.
  return pending_revision(old,'unconfirmed_source_object_identity')
 fields={};states={}
 for k in FIELDS:
  a,b=field_proof(old,k),field_proof(new,k);ns=new['fieldStatus'][k]
  if b is not None:
   if k in new['fields']:fields[k]=new['fields'][k]
   states[k]=ns
  elif a is not None:
   if k in old['fields']:
    fields[k]=old['fields'][k];states[k]={'state':'retained','reason':ns.get('reason','field_recheck_pending')}
   else:states[k]={**old['fieldStatus'][k],'retryReason':ns.get('reason','field_recheck_pending')}
  else:states[k]=ns
 return add_wind({**new,'fields':fields,'fieldStatus':states})

def fetch(url,max_bytes,range_=None):
 req=urllib.request.Request(url,headers={'User-Agent':'F1Fans-verified-public-GFS/1.0',**({'Range':range_}if range_ else {})})
 with urllib.request.urlopen(req,timeout=40)as r:
  if r.geturl()!=url or r.status!=(206 if range_ else 200):raise ValueError('unexpected HTTP source/status')
  body=r.read(max_bytes+1)
  if len(body)>max_bytes:raise ValueError('oversized source response')
  return body,dict(r.headers),r.status

def extract(issued,lead,lon,lat,fetcher=fetch):
 run=canonical_run(issued,lead);url=run['url'];key=run['key'];valid=run['valid']
 if not finite(lon) or not finite(lat) or not -180<=lon<=180 or not -90<=lat<=90:raise ValueError('invalid point')
 idx,_,status=fetcher(url+'.idx',1_000_000)
 if status!=200 or not 0<len(idx)<=1_000_000:raise ValueError('index unavailable')
 lines=idx.decode('ascii').splitlines()
 result={'issuedUTC':issued.isoformat(),'validUTC':valid.isoformat(),'point':{'lat':lat,'lon':lon},'source':LICENSE,'indexUrl':url+'.idx','indexStatus':status,'indexSHA256':hashlib.sha256(idx).hexdigest(),'fields':{},'fieldStatus':{}}
 object_etag=None;object_length=None
 for field,(variable,level)in FIELDS.items():
  states=result['fieldStatus']
  if field=='precipitation' and lead==0:
   states[field]={'state':'not_applicable','reason':'no_accumulation_at_analysis'};continue
  matches=[]
  for i,line in enumerate(lines):
   cols=line.split(':')
   if len(cols)!=7 or cols[2]!='d='+key or cols[3]!=variable or cols[4]!=level:continue
   if field=='precipitation':
    if cols[5]!=f'{accumulation_start(lead)}-{lead} hour acc fcst':continue
   elif cols[5]!=f'{lead} hour fcst' and not(lead==0 and cols[5]=='anl'):continue
   matches.append((i,cols))
  if len(matches)!=1:
   states[field]={'state':'ambiguous_index' if matches else 'not_returned','reason':'ambiguous_or_missing_index_record'};continue
  try:
   i,cols=matches[0];start=int(cols[1]);end=int(lines[i+1].split(':')[1])-1
   if start<0 or not 0<end-start+1<=2_000_000:raise ValueError('invalid indexed range')
   range_=f'bytes={start}-{end}'
   body,headers,code=fetcher(url,end-start+1,range_)
   cr=next((v for k,v in headers.items()if k.lower()=='content-range'),'')
   etag=next((v for k,v in headers.items()if k.lower()=='etag'),None)
   if code!=206 or not re.fullmatch(f'bytes {start}-{end}/[0-9]+',cr) or int(cr.rsplit('/',1)[1])<=end or len(body)!=end-start+1 or body[:4]!=b'GRIB' or body[-4:]!=b'7777':raise ValueError('incomplete range')
   length=cr.rsplit('/',1)[1]
   if (object_length is not None and length!=object_length) or (object_etag and etag and object_etag!=etag) or (object_etag and not etag):raise ValueError('source object changed during range extraction')
   info=json.loads(subprocess.check_output(['gdalinfo','-json','/vsistdin/'],input=body,timeout=30))
   if info['size']!=CONTRACT['grid'] or info['geoTransform']!=CONTRACT['geoTransform'] or len(info['bands'])!=1:raise ValueError('GRIB grid mismatch')
   band=info['bands'][0];metadata=band['metadata']['']
   grib={'element':metadata['GRIB_ELEMENT'],'level':metadata['GRIB_SHORT_NAME'],'refSeconds':int(metadata['GRIB_REF_TIME'].split()[0]),'validSeconds':int(metadata['GRIB_VALID_TIME'].split()[0]),'forecastSeconds':int(metadata['GRIB_FORECAST_SECONDS'].split()[0])}
   if not grib_matches(field,grib,run) or metadata['GRIB_UNIT']!=SPECS[field]['unit']:raise ValueError('GRIB variable/step/level/unit mismatch')
   sampled=subprocess.check_output(['gdallocationinfo','-valonly','-geoloc','/vsistdin/',str(lon),str(lat)],input=body,timeout=30).decode('ascii').strip()
   item={'value':None,'unit':metadata['GRIB_UNIT'],'idxLine':lines[i],'range':range_,'contentRange':cr,'httpStatus':code,'sha256':hashlib.sha256(body).hexdigest(),'grid':info['size'],'geoTransform':info['geoTransform'],'sourceURL':url,'grib':grib}
   if etag is not None:item['objectETag']=etag
   if field=='precipitation':item['accumulationStartUTC']=(issued+dt.timedelta(hours=accumulation_start(lead))).isoformat()
   if 'noDataValue'in band:
    evidence={'declaredNoData':str(band['noDataValue']),'sample':sampled}
    if sampled=='':
     xml=subprocess.check_output(['gdallocationinfo','-xml','-geoloc','/vsistdin/',str(lon),str(lat)],input=body,timeout=30)
     report=ET.fromstring(xml);bands=report.findall('BandReport')
     if report.tag=='Report' and len(bands)==1 and bands[0].attrib.get('band')=='1' and not list(bands[0]) and not (bands[0].text or '').strip():
      evidence.update({'method':'gdal_empty_band_at_valid_pixel','pixel':int(report.attrib['pixel']),'line':int(report.attrib['line'])})
    if nodata_matches(evidence,lon,lat):
     item['nodata']=evidence
     if not receipt_matches(field,item,run,True,lon,lat):raise ValueError('invalid no-data evidence')
     object_length=length;object_etag=etag or object_etag
     states[field]={'state':'source_nodata','evidence':item};continue
   item['value']=float(sampled)
   if not receipt_matches(field,item,run):raise ValueError('invalid model field evidence')
   object_length=length;object_etag=etag or object_etag
   result['fields'][field]=item;states[field]={'state':'available'}
  except Exception as e:
   # Each range is independent. Failure cannot erase previous successful
   # GDAL verification in this run; retry the unresolved part next pass.
   states[field]={'state':'temporary_error','reason':type(e).__name__+': '+str(e)[:76]}
 return normalize_data(result,run,lon,lat)

def forecast_for_race(root,year,round_,session,issued,now=None,extractor=extract):
 now=now or dt.datetime.now(UTC)
 season=json.loads((root/f'{year}.json').read_text())
 if season['year']!=year:raise ValueError('season identity mismatch')
 race=next((r for r in season['races']if r['round']==round_),None)
 if not race or race['classified'] or not race.get('forecastCoordinate'):raise ValueError('not a planned race')
 scheduled=next((s for s in race['sessions']if s[0]==session),None)
 if not scheduled or not scheduled[1] or not scheduled[2]:raise ValueError('unknown session time')
 start=timestamp(scheduled[1]+'T'+scheduled[2]+':00+00:00')
 if not issued<=now<start or now-issued>dt.timedelta(hours=24):raise ValueError('forecast expired or premature')
 run=target_run(issued,start);lat,lon=race['forecastCoordinate']
 result=normalize_data(extractor(issued,run['lead'],lon,lat),run,lon,lat)
 return {'year':year,'round':round_,'session':session,'layout':race['circuitLayoutId'],'release':season['release'],'scheduledStartUTC':start.isoformat(),'data':result}

if __name__=='__main__':
 import argparse
 parser=argparse.ArgumentParser();parser.add_argument('--race',nargs=3,metavar=('YEAR','ROUND','SESSION'));parser.add_argument('--issued',help='UTC model cycle, ISO 8601');args=parser.parse_args()
 if args.race:
  if not args.issued:raise ValueError('issued required')
  y,n,s=args.race;value=forecast_for_race(Path(__file__).resolve().parents[2]/'public/sport/v1',int(y),int(n),s,timestamp(args.issued))
 else:
  value=extract(dt.datetime(2027,1,1,18,tzinfo=UTC),12,121.219722,31.338889)
 print(json.dumps(value,ensure_ascii=False,indent=2))
