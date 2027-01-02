"""Automatic race-bound NOAA forecast cache. Verify each field against the
exact model run and race binding before atomic publication. Partial results
are available and resumable; never mix distinct model runs or index hashes."""
import datetime as dt,json,os,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'forecast'))
from gfs_sample import forecast_for_race,extract,timestamp,target_run,normalize_data,merge_data,informative,complete,covered,FIELDS

UTC=dt.timezone.utc
def now_utc():return dt.datetime.now(UTC)
def parse(s):return timestamp(s)
def atom(path,value):
 path.parent.mkdir(parents=True,exist_ok=True)
 tmp=path.with_suffix(path.suffix+'.tmp')
 with tmp.open('w')as f:
  json.dump(value,f,ensure_ascii=False,separators=(',',':'),allow_nan=False);f.write('\n');f.flush();os.fsync(f.fileno())
 os.replace(tmp,path)
def cycle(t):return t.replace(hour=(t.hour//6)*6,minute=0,second=0,microsecond=0)
def window(start,issue):return -dt.timedelta(minutes=90)<=start-issue<=dt.timedelta(hours=385,minutes=30)
def eligible(root,now):
 m=json.loads((root/'manifest.json').read_text())
 for year in sorted(map(int,m['seasons'])):
  if year<now.year:continue
  s=json.loads((root/f'{year}.json').read_text())
  assert s['release']==m['seasons'][str(year)] and s['year']==year
  for r in s['races']:
   if r['classified'] or not r.get('forecastCoordinate'):continue
   for session,day,tm in r['sessions']:
    if not day or not tm:continue
    start=parse(day+'T'+tm+':00Z')
    if start<=now:continue
    yield f"{year}/{r['round']}/{session}",year,r,session,start

def validated_entry(v,year,r,k,start,now,release):
 try:
  if not v or v['year']!=year or v['round']!=r['round'] or v['session']!=k or v['layout']!=r['circuitLayoutId'] or v['release']!=release or parse(v['scheduledStartUTC'])!=start:return None
  issued=parse(v['data']['issuedUTC'])
  if not now-dt.timedelta(hours=24)<=issued<=now<start:return None
  run=target_run(issued,start);lat,lon=r['forecastCoordinate']
  data=normalize_data(v['data'],run,lon,lat)
  if not informative(data):return None
  return {'year':year,'round':r['round'],'session':k,'layout':r['circuitLayoutId'],'release':release,'scheduledStartUTC':start.isoformat(),'data':data}
 except (KeyError,ValueError,TypeError,AttributeError,OverflowError):return None

def merge_entry(old,new):
 if not old:return new
 if not new:return old
 return {**new,'data':merge_data(old['data'],new['data'])}

def read_cache(path,now):
 if not path or not path.exists():return {},None
 try:
  cache=json.loads(path.read_text());checked=parse(cache['checkedUTC'])
  if cache.get('version')==1 and checked<=now+dt.timedelta(minutes=1) and isinstance(cache.get('entries'),dict):return cache['entries'],checked
 except (OSError,ValueError,TypeError,KeyError):pass
 return {},None

def state_of(entry,errors,default=None):
 if not entry:return {'state':default or 'unavailable','errors':errors}
 data=entry['data']
 state=default or ('updated' if complete(data) and data['fields'] else 'source_nodata' if complete(data) else 'complete_retained' if covered(data) else 'partial')
 return {'state':state,'fields':sorted(data['fields']),'fieldStatus':data['fieldStatus'],'errors':errors}

def refresh(root,target,now=None,extractor=extract,budget=120,checkpoint=None):
 now=now or now_utc()
 # Crash recovery can contain a later same-cycle complementary partial, not
 # merely a newer issuance. Preserve whole exact source receipts from both.
 previous,oldtime=read_cache(target,now);saved,savedtime=read_cache(checkpoint,now)
 m=json.loads((root/'manifest.json').read_text())
 entries={};statuses={};attempts=0;pending={}
 for key,year,r,k,start in eligible(root,now):
  release=m['seasons'][str(year)]
  a=validated_entry(previous.get(key),year,r,k,start,now,release)
  b=validated_entry(saved.get(key),year,r,k,start,now,release)
  v=merge_entry(b,a) if oldtime and savedtime and oldtime>savedtime else merge_entry(a,b)
  if v:pending[key]=v
 for key,year,r,k,start in eligible(root,now):
  release=m['seasons'][str(year)];cached=pending.get(key)
  if cached:entries[key]=cached
  dates=[cycle(now)-dt.timedelta(hours=6*i)for i in range(4)]
  dates=[t for t in dates if now-t<=dt.timedelta(hours=24) and window(start,t)]
  if not dates:statuses[key]={'state':'outside_window'};continue
  errors=[]
  for issued in dates:
   old=entries.get(key)
   if old and parse(old['data']['issuedUTC'])>issued:
    statuses[key]=state_of(old,errors,'older_valid' if errors else 'cached');break
   if old and parse(old['data']['issuedUTC'])==issued and covered(old['data']):
    statuses[key]=state_of(old,errors,'older_valid' if errors else 'cached' if complete(old['data']) else 'complete_retained');break
   if attempts>=budget:
    statuses[key]=state_of(old,errors,'budget_deferred');break
   attempts+=1
   try:
    v=forecast_for_race(root,year,r['round'],k,issued,now,extractor)
    if not informative(v['data']):
     errors.append({'issuedUTC':issued.isoformat(),'type':'NoVerifiedFields','fieldStatus':v['data']['fieldStatus']})
     if old and parse(old['data']['issuedUTC'])==issued:
      # If this is an identical run with all ranges temporarily unavailable,
      # retain its verified fields and the actual unresolved check outcomes.
      kept=merge_entry(old,v);entries[key]=kept;statuses[key]=state_of(kept,errors,'partial');break
     continue
    new=merge_entry(old,v);entries[key]=new
    statuses[key]=state_of(new,errors)
    break
   except Exception as e:
    errors.append({'issuedUTC':issued.isoformat(),'type':type(e).__name__,'message':str(e)[:160]})
  else:statuses[key]=state_of(entries.get(key),errors,'older_valid' if key in entries else 'unavailable')
  # Save the exact progress of all eligible sessions, not just those
  # already processed, so a mid-run interruption loses neither valid
  # prior fields nor complementary receipts for the currently checked key.
  if checkpoint:atom(checkpoint,{'version':1,'checkedUTC':now.isoformat(),'source':'NOAA GFS','entries':{**pending,**entries},'status':statuses,'attempts':attempts})
 value={'version':1,'checkedUTC':now.isoformat(),'source':'NOAA GFS','entries':entries,'status':statuses,'attempts':attempts}
 atom(target,value)
 if checkpoint:atom(checkpoint,value)
 return value

if __name__=='__main__':
 import argparse
 p=argparse.ArgumentParser();p.add_argument('--root',type=Path,required=True);p.add_argument('--out',type=Path,required=True);p.add_argument('--checkpoint',type=Path);a=p.parse_args()
 v=refresh(a.root,a.out,checkpoint=a.checkpoint);print(json.dumps({'checkedUTC':v['checkedUTC'],'attempts':v['attempts'],'entries':len(v['entries']),'status':v['status']},ensure_ascii=False,indent=2))
