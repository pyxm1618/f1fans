"""Fetch F1DB's actual published, CC BY 4.0 release metadata and digest,
validate the known JSON schema, build versioned immutable slices, atomically
switch the local web-readable manifest pointer. No git pushes, deployments,
credentials or auto-acceptance of unknown schema/license changes.
"""
import datetime as dt, hashlib, json, os, re, shutil, sys, tempfile, urllib.request, urllib.error
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'scripts'/'sport'))
from import_f1db import LOCK, build, snap, emit
from harvest_nearby_weather import actual_sessions, select_receipt, matching_receipts
from forecast import atom
SOURCE='https://api.github.com/repos/f1db/f1db/releases?per_page=30'
BASE='https://github.com/f1db/f1db/releases/download/'
KNOWN_SCHEMA=LOCK[1][2:4]
LICENSE_SHA='9e5f1b3c610b9c2da5c313bf81d577a7d1acec686bdb0384edefa6df0f90cd94'
LICENSE_URL='https://raw.githubusercontent.com/f1db/f1db/v'
def digest(data):return hashlib.sha256(data).hexdigest()
def checked():
    return dt.datetime.now(dt.timezone.utc).isoformat()
def get(url,cap):
    headers={'User-Agent':'F1Fans-licensed-release-refresh/1.0','Accept':'application/vnd.github+json'} if url.startswith('https://api.github.com/') else {'User-Agent':'F1Fans-licensed-release-refresh/1.0'}
    with urllib.request.urlopen(urllib.request.Request(url,headers=headers),timeout=90)as r:
        if r.status!=200:raise ValueError('source not available')
        b=r.read(cap+1)
        if len(b)>cap:raise ValueError('source exceeds size limit')
        return b
def version(v):
    m=re.fullmatch(r'(20\d{2})\.(\d+)\.(\d+)(?:-(alpha|beta|rc)(\d+))?',v)
    if not m:raise ValueError('unsupported release tag')
    y,r,p,stage,n=m.groups()
    return (int(y),int(r),int(p),{'alpha':0,'beta':1,'rc':2,None:3}[stage],int(n or 0))
def listing(raw):
    data=json.loads(raw)
    next_year=int(LOCK[0][0][:4])+1
    out=[]
    for x in data:
        v=x.get('tag_name','').removeprefix('v')
        try:key=version(v)
        except ValueError:continue
        if key[0]!=next_year or x.get('draft') or re.search(r'-(?:alpha)\d+$',v):continue
        # A published stable successor wins over a pre-release whenever actual
        # stable results exist. Never downgrade to draft/alpha.
        a=[a for a in x.get('assets',[])if a.get('name')=='f1db-json-single.tgz']
        if len(a)!=1:continue
        a=a[0];url=BASE+'v'+v+'/f1db-json-single.tgz'
        h=a.get('digest','')
        if a.get('browser_download_url')!=url or not isinstance(h,str) or not re.fullmatch('sha256:[0-9a-f]{64}',h):continue
        size=a.get('size');pub=x.get('published_at')
        if not isinstance(size,int) or not 0<size<=20_000_000 or not pub:continue
        out.append((key,(v,h[7:],*KNOWN_SCHEMA,pub),url,size))
    if not out:raise ValueError('no verified supported release advertised')
    stable=[x for x in out if x[0][3]==3]
    return max(stable or out,key=lambda x:x[0])
def obtain(path,lock,url,size,fetch=get):
    if path.exists() and digest(path.read_bytes())==lock[1]:
        snap(path,lock);return
    b=fetch(url,20_000_000)
    if len(b)!=size or digest(b)!=lock[1]:raise ValueError('release digest/size mismatch')
    path.parent.mkdir(parents=True,exist_ok=True)
    tmp=path.with_suffix('.tmp');tmp.write_bytes(b)
    try:snap(tmp,lock)
    except Exception:
        tmp.unlink(missing_ok=True);raise
    os.replace(tmp,path)
def publish_snapshot(out,web,m):
    """Publish complete reviewed bytes under their content-addressed identity."""
    h=digest((out/'manifest.json').read_bytes());dest=web/'releases'/h
    for f,h0 in m['files'].items():
        if not re.fullmatch(r'(?:archive|(?:19|20)\d{2}(?:-sessions|-weather)?)\.json',f) or digest((out/f).read_bytes())!=h0:raise ValueError('snapshot slice invalid')
    if not dest.exists():
        dest.parent.mkdir(parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(prefix='.candidate-',dir=dest.parent)as temp:
            tmp=Path(temp)/'snapshot';tmp.mkdir()
            for file in ['manifest.json',*m['files']]:shutil.copyfile(out/file,tmp/file)
            if digest((tmp/'manifest.json').read_bytes())!=h:raise ValueError('candidate manifest mismatch')
            os.replace(tmp,dest)
    elif digest((dest/'manifest.json').read_bytes())!=h:raise ValueError('existing manifest hash mismatch')
    for f,h0 in m['files'].items():
        if digest((dest/f).read_bytes())!=h0:raise ValueError('existing slice digest mismatch')
    return dest,h

def bootstrap(seed,web):
    """The reviewed in-package snapshot is a complete initial source, even if
    the upstream metadata endpoint is temporarily unavailable. Never replace
    a newer valid source cache, and never replace its greater coverage."""
    m=json.loads((seed/'manifest.json').read_text())
    web.mkdir(parents=True,exist_ok=True)
    active=web/'active.json'; old=None
    if active.exists():
        try:
            a=json.loads(active.read_text()); h=a['manifestSHA256']
            if not re.fullmatch(r'[0-9a-f]{64}',h):raise ValueError('pointer')
            raw=(web/'releases'/h/'manifest.json').read_bytes()
            if digest(raw)!=h:raise ValueError('old digest')
            old=json.loads(raw)
            oldroot=web/'releases'/h
            for file,d in old['files'].items():
                if not re.fullmatch(r'(?:archive|(?:19|20)\d{2}(?:-sessions|-weather)?)\.json',file) or digest((oldroot/file).read_bytes())!=d:raise ValueError('old cached slice invalid')
            if version(a['release'])>version(m['seasons'][str(m['latest'])]):return
            compatible=old.get('championEvidence')==m.get('championEvidence') and old['columns']==m['columns'] and all(old['seasons'].get(y)==v for y,v in m['seasons'].items())
            if compatible and all(old.get('weatherCoverage',{}).get(y,0)>=n for y,n in m.get('weatherCoverage',{}).items()):return
        except (ValueError,KeyError,TypeError,OSError):pass
    dest,h=publish_snapshot(seed,web,m)
    release=m['seasons'][str(m['latest'])]; meta=next(x for x in m['releases']if x['tag']=='v'+release)
    atom(active,{'version':1,'manifestSHA256':h,'release':release,'publishedUTC':meta['published'],'source':SOURCE})
    # No synthetic successful provider health: only immutable source content.

def merge_weather(out,weather_candidates):
    """Station observations themselves are independent of F1DB release IDs.
    Keep only source receipts still matching the actual new session identity
    and classified published session; no extrapolation or fabricated values."""
    manifest=json.loads((out/'manifest.json').read_text())
    for year,candidates in weather_candidates.items():
        if year not in manifest['seasons']:continue
        seas=json.loads((out/(year+'.json')).read_text())
        details=json.loads((out/(year+'-sessions.json')).read_text())['detail']
        records={}
        for r in seas['races']:
            n=str(r['round']);windows=dict(actual_sessions(r,details[n]))
            selected={}
            for candidate in candidates:
                for k,receipt in matching_receipts(r,windows,candidate.get('races',{}).get(n,{})).items():
                    selected[k]=select_receipt(selected.get(k),receipt)
            if selected:records[n]=selected
        if records:
            weather={'year':int(year),'release':seas['release'],'dataset':'global-historical-climatology-network-hourly','licenseUrl':'https://www.ncei.noaa.gov/access/metadata/landing-page/bin/iso?id=gov.noaa.ncdc:C01688','races':records,'coveredSessions':sum(map(len,records.values()))}
            name=year+'-weather.json';emit(out/name,weather)
            manifest['files'][name]=digest((out/name).read_bytes())
            manifest.setdefault('weatherCoverage',{})[year]=weather['coveredSessions']
    emit(out/'manifest.json',manifest)

class IncompletePublication(ValueError):
    """A known, verified previously published classification is missing."""

def verified_slice(root,manifest,name):
    raw=(root/name).read_bytes()
    if digest(raw)!=manifest['files'].get(name):
        raise ValueError('snapshot slice digest mismatch: '+name)
    return json.loads(raw)

def published_sessions(season,book):
    """The stable event identity and each nonempty actual classification.
    Schedule date/time/round are not identity. No result is inferred from
    a future calendar entry, and new authoritative table values may change."""
    if season['year']!=book['year'] or season['release']!=book['release']:
        raise ValueError('snapshot season/session identity mismatch')
    all_ids=set();published={}
    for race in season['races']:
        identity=tuple(race.get(k) for k in ('id','grandPrixId','circuitId','circuitLayoutId'))
        if identity[0] in all_ids or any(v is None for v in identity):
            raise ValueError('ambiguous snapshot race identity')
        all_ids.add(identity[0])
        detail=book['detail'][str(race['round'])]['results']
        if not isinstance(detail,dict) or any(not isinstance(v,list) for v in detail.values()):
            raise ValueError('invalid snapshot session classifications')
        classified={k for k,v in detail.items() if v}
        # A published table must still have an actual navigable session.
        if not classified.issubset({x[0] for x in race['sessions']}) or bool(race['classified'])!=('RACE'in classified):
            raise ValueError('snapshot session classification identity mismatch')
        if classified:published[identity]=classified
    return published

def require_published_continuity(oldroot,oldmanifest,out,newmanifest):
    """No source-verified result may disappear silently. Reject an incomplete
    edition wholesale, rather than combine old rows with inconsistent new
    dates or identities. All authoritative corrections within a surviving
    published classification and all purely planned calendar changes remain
    eligible. The known F1DB schema has no explicit withdrawal record."""
    for year,release in oldmanifest['seasons'].items():
        oldseason=verified_slice(oldroot,oldmanifest,year+'.json')
        oldbook=verified_slice(oldroot,oldmanifest,year+'-sessions.json')
        if oldseason['year']!=int(year) or oldseason['release']!=release:
            raise ValueError('snapshot previous season identity mismatch')
        previous=published_sessions(oldseason,oldbook)
        if not previous:continue
        if year not in newmanifest['seasons']:
            raise IncompletePublication('previously published season missing: '+year)
        newseason=verified_slice(out,newmanifest,year+'.json')
        newbook=verified_slice(out,newmanifest,year+'-sessions.json')
        if newseason['year']!=int(year) or newseason['release']!=newmanifest['seasons'][year]:
            raise ValueError('snapshot successor season identity mismatch')
        successor=published_sessions(newseason,newbook)
        for identity,stages in previous.items():
            missing=stages-successor.get(identity,set())
            if missing:
                raise IncompletePublication('previously published race/session missing: '+year+'/'+str(identity[0])+'/'+str(identity[1])+' '+','.join(sorted(missing)))

def refresh(seed,web,work,fetch=get):
    """seed contains the reviewed v1 data files; web is the F1 public refresh
    directory; work stores private release archives and candidate build.
    A failed check leaves the existing active pointer and all source files intact."""
    web.mkdir(parents=True,exist_ok=True);work.mkdir(parents=True,exist_ok=True)
    active=web/'active.json'; status=web/'release-status.json'
    current=None;attempted=None
    try:
        if active.exists():
            current=json.loads(active.read_text())
            if current.get('version')!=1 or not re.fullmatch(r'[0-9a-f]{64}',current.get('manifestSHA256','')) or not isinstance(current.get('release'),str):
                raise ValueError('invalid existing active pointer')
            version(current['release'])
        if status.exists():
            old_status=json.loads(status.read_text())
            retry=old_status.get('retryAtUTC')
            if retry and dt.datetime.fromisoformat(retry)>dt.datetime.now(dt.timezone.utc):
                return (web/'releases'/current['manifestSHA256']if current else seed),False
        raw=fetch(SOURCE,3_000_000);_,next_lock,url,size=listing(raw);attempted=next_lock[0]
        if current and version(next_lock[0])<version(current['release']):raise ValueError('provider returned older release; preserve current')
        if next_lock[0]==LOCK[1][0] and next_lock[1]!=LOCK[1][1]:
            raise ValueError('fixed release bytes changed; preserve reviewed version')
        if next_lock[0]!=LOCK[1][0]:
            # Future releases may change rights independently of their schema.
            # Validate the exact release-tag data license before import.
            lic=fetch(LICENSE_URL+next_lock[0]+'/LICENSE',100_000)
            if digest(lic)!=LICENSE_SHA:raise ValueError('new release license differs; review required')
        if current and current['release']==next_lock[0]:
            oldm=json.loads((web/'releases'/current['manifestSHA256']/'manifest.json').read_text())
            oldrelease=next(x for x in oldm['releases']if x['tag']=='v'+next_lock[0])
            if oldrelease['sha256']!=next_lock[1]:raise ValueError('published release asset digest changed; review required')
        stable=work/(LOCK[0][0]+'.tgz');new=work/(next_lock[0]+'.tgz')
        # The fixed historical base can be supplied from the already verified
        # archives or recovered via exact official digest.
        obtain(stable,LOCK[0],BASE+'v'+LOCK[0][0]+'/f1db-json-single.tgz',6802505,fetch)
        obtain(new,next_lock,url,size,fetch)
        with tempfile.TemporaryDirectory(prefix='f1-release-',dir=work)as d:
            out=Path(d)
            # Carry only already-reviewed NOAA historical data slices tied to
            # the same release; collect new-season observations separately.
            # Keep the previously published immutable weather for the exact
            # same source release when a forecast-only poll runs. Explicit
            # newly harvested weather in seed takes precedence.
            oldroot=web/'releases'/current['manifestSHA256'] if current else None
            oldfiles={};oldmanifest=None
            if oldroot:
                oldbytes=(oldroot/'manifest.json').read_bytes()
                if digest(oldbytes)!=current['manifestSHA256']:raise ValueError('active manifest digest mismatch')
                oldmanifest=json.loads(oldbytes);oldfiles=oldmanifest['files']
            weather_candidates={}
            for src in (oldroot,seed):
                if not src:continue
                for p in src.glob('*-weather.json'):
                    raw_weather=p.read_bytes()
                    if src==oldroot and digest(raw_weather)!=oldfiles.get(p.name):raise ValueError('active weather digest mismatch')
                    j=json.loads(raw_weather)
                    if j.get('year')==int(p.name[:4]) and j.get('dataset')=='global-historical-climatology-network-hourly':
                        weather_candidates.setdefault(p.name[:4],[]).append(j)
            build(stable,new,out,(LOCK[0],next_lock))
            merge_weather(out,weather_candidates)
            m=json.loads((out/'manifest.json').read_text())
            # Cover every published practice/qualifying/sprint/RACE table,
            # even before any RACE result exists, using verified old slices.
            if oldmanifest:require_published_continuity(oldroot,oldmanifest,out,m)
            dest,h=publish_snapshot(out,web,m)
            pointer={'version':1,'manifestSHA256':h,'release':next_lock[0],'publishedUTC':next_lock[4],'source':SOURCE}
            atom(active,pointer)
            atom(status,{'version':1,'checkedUTC':checked(),'state':'available','release':next_lock[0],'sha256':next_lock[1],'metadataSHA256':digest(raw),'manifestSHA256':h})
            return dest,True
    except Exception as e:
        valid_current=bool(current and isinstance(current.get('manifestSHA256'),str) and re.fullmatch(r'[0-9a-f]{64}',current['manifestSHA256']))
        oldroot=web/'releases'/current['manifestSHA256'] if valid_current else seed
        receipt={'version':1,'checkedUTC':checked(),'state':'temporary_error','error':str(e)[:200],'release':current.get('release')if valid_current else None}
        if isinstance(e,IncompletePublication):
            receipt['reasonCode']='incomplete_publication';receipt['attemptedRelease']=attempted
        if isinstance(e,urllib.error.HTTPError) and e.code in (403,429):
            # Respect the actual provider rate limit, never switch identity or
            # access path to bypass a refused metadata request.
            now=dt.datetime.now(dt.timezone.utc);until=None
            reset=e.headers.get('X-RateLimit-Reset') if e.headers else None
            retry=e.headers.get('Retry-After')if e.headers else None
            try:
                if reset and reset.isdigit():until=dt.datetime.fromtimestamp(int(reset),dt.timezone.utc)
                if retry and retry.isdigit():until=max(until or now,now+dt.timedelta(seconds=int(retry)))
            except (ValueError,OverflowError,OSError):pass
            if until and now<until<=now+dt.timedelta(days=2):receipt['retryAtUTC']=until.isoformat()
        atom(status,receipt)
        return (oldroot if (oldroot/'manifest.json').is_file() else seed),False
if __name__=='__main__':
    import argparse
    p=argparse.ArgumentParser();p.add_argument('--seed',type=Path,required=True);p.add_argument('--web',type=Path,required=True);p.add_argument('--work',type=Path,required=True);a=p.parse_args()
    path,ok=refresh(a.seed,a.web,a.work);print(path,ok);raise SystemExit(0 if ok else 1)
