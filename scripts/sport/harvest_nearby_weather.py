"""NOAA GHCNh progressively backfills actual station observations for every
published session of a selected season. Public NOAA CC0; no track temperature,
time interpolation, rain-as-zero, or protected race timing. The user sees the
actual station, coordinates, distance, UTC timestamp, QC and source receipt.
Writes atomic per-race checkpoints; existence of a sample is not finality.
Recent/missing windows are rechecked at most every 12 hours, historic windows
rotate every 30 days. A newer verified source receipt may update its full window.
"""
import argparse, csv, datetime as dt, hashlib, io, json, math, os, re, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

BASE='https://www.ncei.noaa.gov'
SEARCH=BASE+'/access/services/search/v1/data'
PREFIX=BASE+'/oa/global-historical-climatology-network/hourly/access/by-year/'
DATASET='global-historical-climatology-network-hourly'
LICENSE='https://www.ncei.noaa.gov/access/metadata/landing-page/bin/iso?id=gov.noaa.ncdc:C01688'
IEM='https://mesonet.agron.iastate.edu'
IEM_LICENSE=IEM+'/disclaimer.php'
# Verified public-domain IEM station observations, official METAR airport ICAO.
# NOAA GHCNh did not have an actual 2026 station-year file for this area.
IEM_FALLBACKS={'baku':('AZ__ASOS','UBBB','Baku Heydar Aliyev Airport')}
FIELDS=('temperature','relative_humidity','wind_speed','wind_direction','sea_level_pressure','station_level_pressure','dew_point_temperature','wind_gust','visibility')
# Same two independently verified sources for the existing 2026 pages, so the
# expanded weekend windows cannot silently change the original station.
KNOWN={'shanghai':'CHI0000ZSSS','yas-marina':'AEI0000OMAA'}
# Baku search index did not return candidates. These exact three station IDs
# and coordinates are recorded in official GHCNh ghcnh-station-list.txt.
# Their actual 2026 files and observation windows still have to pass parsing.
STATION_LIST='https://www.ncei.noaa.gov/oa/global-historical-climatology-network/hourly/doc/ghcnh-station-list.txt'
def station_list_near(coords,year,existing):
    raw=request(STATION_LIST,8_000_000);out=[]
    for line in raw.decode('utf-8',errors='replace').splitlines():
        parts=line.split()
        if len(parts)<4:continue
        sid=parts[0]
        if not re.fullmatch(r'[A-Z0-9]{11}',sid) or sid in existing:continue
        try:where=(float(parts[1]),float(parts[2]))
        except ValueError:continue
        if not -90<=where[0]<=90 or not -180<=where[1]<=180:continue
        d=distance(coords,where)
        if d<=85:out.append((d,sid,PREFIX+f'{year}/psv/GHCNh_{sid}_{year}.psv',where))
    return sorted(out)[:5],{'stationListUrl':STATION_LIST,'stationListSHA256':sha(raw)}
def sha(b): return hashlib.sha256(b).hexdigest()
def utcnow(): return dt.datetime.now(dt.timezone.utc)
def utc(s):
    d=dt.datetime.fromisoformat(s.replace('Z','+00:00'))
    return d.replace(tzinfo=dt.timezone.utc) if d.tzinfo is None else d.astimezone(dt.timezone.utc)
def atomic(path,obj):
    path.parent.mkdir(parents=True,exist_ok=True)
    tmp=path.with_suffix(path.suffix+'.tmp'); tmp.write_text(json.dumps(obj,ensure_ascii=False,separators=(',',':'),allow_nan=False)+'\n'); os.replace(tmp,path)
def request(url,cap):
    req=urllib.request.Request(url,headers={'User-Agent':'F1Fans-NOAA-public-observation-backfill/1.0'})
    with urllib.request.urlopen(req,timeout=75)as r:
        if r.status!=200 or not r.geturl().startswith(BASE+'/'): raise ValueError('unexpected NOAA response')
        body=r.read(cap+1)
        if len(body)>cap: raise ValueError('NOAA response exceeds bounded size')
        return body
def distance(a,b):
    a,b=tuple(map(math.radians,a)),tuple(map(math.radians,b))
    return 6371*2*math.asin(min(1,math.sqrt(math.sin((a[0]-b[0])/2)**2+math.cos(a[0])*math.cos(b[0])*math.sin((a[1]-b[1])/2)**2)))
def actual_sessions(r,detail):
    return [(k,utc(day+'T'+tm+':00Z'))for k,day,tm in r['sessions']if day and tm and detail['results'].get(k)]
def valid_station_url(url,year):
    m=re.fullmatch(re.escape(PREFIX)+str(year)+r'/psv/GHCNh_([A-Z0-9]{11})_'+str(year)+r'\.psv',url)
    return m.group(1) if m else None
def candidates(r,year,windows):
    lat,lon=r['forecastCoordinate']; start=min(t for _,t in windows)-dt.timedelta(hours=1); end=max(t for _,t in windows)+dt.timedelta(hours=4)
    delta_lat=.7; delta_lon=min(3, .7/max(.2,math.cos(math.radians(lat))))
    q=urllib.parse.urlencode({'dataset':DATASET,'startDate':start.strftime('%Y-%m-%dT%H:%M:%S'),'endDate':end.strftime('%Y-%m-%dT%H:%M:%S'),'bbox':f'{min(90,lat+delta_lat)},{max(-180,lon-delta_lon)},{max(-90,lat-delta_lat)},{min(180,lon+delta_lon)}','dataTypes':'temperature','limit':100})
    receipt=SEARCH+'?'+q
    raw=request(receipt,8_000_000); j=json.loads(raw)
    possible=[]
    for x in j.get('results',[]):
        url=x.get('filePath',''); station=valid_station_url(url,year)
        pts=x.get('boundingPoints') or []
        if not station or len(pts)!=1: continue
        lon_,lat_=pts[0]['coordinates']
        d=distance((lat,lon),(lat_,lon_))
        if d<=85:possible.append((d,station,url,(lat_,lon_)))
    extra={}
    if not possible:
        possible,extra=station_list_near(r['forecastCoordinate'],year,[])
    preferred=KNOWN.get(r['circuitId'])
    if preferred and not any(p[1]==preferred for p in possible):
        # Previously verified station identity, source path still must return
        # raw station-specific records and matching coordinates/distance.
        possible.append((0,preferred,PREFIX+f'{year}/psv/GHCNh_{preferred}_{year}.psv',None))
    possible.sort(key=lambda x:(x[1]!=preferred,x[0],x[1]))
    return possible[:5],{'searchUrl':receipt,'searchSHA256':sha(raw),'candidateCount':len(possible),**extra}
# NOAA GHCNh documentation, section VI, Table 3. Codes vary by
# component source. In particular 4/5 are not universal rejection codes.
# IEM explicitly serves M when requested with missing=M; blank/absent
# cells are not evidence of an authoritative withdrawal.
FIELD_EVIDENCE=1
QC_CORE={'temperature','dew_point_temperature','station_level_pressure','sea_level_pressure','wind_direction','wind_speed'}
QC_CORE_FLAGS=set('abcdefhiklmnop rstuvwxz'.replace(' ',''))
QC_A={'313','314','315','322','335','343','344','346'}
QC_B={'220','221','222','223','347','348'}
LIMITS={'temperature':(-90,65),'relative_humidity':(0,100),'wind_speed':(0,150),'wind_direction':(0,360),'sea_level_pressure':(800,1100),'station_level_pressure':(300,1100),'dew_point_temperature':(-100,65),'wind_gust':(0,150),'visibility':(0,300000)}
IEM_FIELDS={'temperature':'tmpc','relative_humidity':'relh','wind_speed':'sknt','wind_direction':'drct','sea_level_pressure':'mslp','dew_point_temperature':'dwpc'}
EXPLICIT={'quality_rejected','explicit_missing'}

def as_number(raw,f,*,knots=False):
    try:
        if isinstance(raw,bool):return None
        v=float(raw)
        if knots:v*=.5144444444444445
        return v if math.isfinite(v) and LIMITS[f][0]<=v<=LIMITS[f][1] else None
    except (ValueError,TypeError,KeyError,OverflowError):return None

def noaa_rejected(f,q,source):
    if f in QC_CORE and q and all(c in QC_CORE_FLAGS for c in q):return True
    if f=='relative_humidity' and source in QC_A|QC_B and q in ('o','f'):return True
    if source in QC_A and q in ('2','3','6','7'):return True
    if source in QC_B and q in ('2','3','5'):return True
    return source=='345' and f in ('relative_humidity','wind_speed') and q=='3'

def noaa_cell(f,raw,q,source):
    if raw is None or q is None:return 'structural_missing',None
    if noaa_rejected(f,q,source):return 'quality_rejected',None
    if not raw.strip():return 'unspecified_missing',None
    # Keep the existing conservative eligibility policy for measurements.
    # Unknown flag meanings are not proof that a previous value was revoked.
    if q not in ('','1') or (source=='345' and f in ('relative_humidity','wind_speed') and q=='1'):return 'unknown_quality',None
    value=as_number(raw,f)
    return ('reported',value) if value is not None else ('invalid_value',None)

def iem_cell(f,raw):
    if raw is None:return 'structural_missing',None
    if raw=='M':return 'explicit_missing',None
    if not raw.strip():return 'unspecified_missing',None
    value=as_number(raw,f,knots=f=='wind_speed')
    return ('reported',value) if value is not None else ('invalid_value',None)

def field(row,f):
    q=row.get(f+'_Quality_Code');raw=row.get(f);src=row.get(f+'_Source_Code') or ''
    state,value=noaa_cell(f,raw,q,src)
    return {'value':value,'qualityCode':q or '','measureCode':row.get(f+'_Measurement_Code') or '','reportType':row.get(f+'_Report_Type') or '','source':src,'sourceStation':row.get(f+'_Source_Station_ID') or '', 'sourceValue':raw,'qualityCodePresent':q is not None,'cellState':state}

def checked_reader(raw,delimiter,required):
    reader=csv.DictReader(io.StringIO(raw.decode('utf-8-sig')),delimiter=delimiter,strict=True)
    header=reader.fieldnames or []
    if len(header)!=len(set(header)) or not set(required).issubset(header):raise ValueError('invalid station file header')
    return reader

def valid_row(row):
    # DictReader uses None for cells lost in a physically short row and as
    # a key for extra trailing cells. Explicit empty strings are different.
    return None not in row and all(v is not None for v in row.values())

def evidence_in(item):
    return any(f['value'] is not None or f.get('cellState') in EXPLICIT for f in item['fields'].values())

def window_ok(items,damaged,t,session,allow_unavailable):
    end=t+dt.timedelta(hours=4 if session=='RACE' else 2)
    start=t-dt.timedelta(hours=1)
    if any(start<=v<=end for v in damaged):return []
    window=[v for v in items if start<=v[0]<=end]
    if not window:return []
    # Discovery still requires actual reported temperature. The already
    # verified station can later explicitly withdraw it; the receipt
    # comparison then requires evidence for every prior confirmed cell.
    if not allow_unavailable and not any(v[1]['fields']['temperature']['value'] is not None for v in window):return []
    return window

def parse(raw,r,year,station,url,where,windows,search,allow_unavailable=False):
    sha256=sha(raw); start=min(t for _,t in windows)-dt.timedelta(hours=1); end=max(t for _,t in windows)+dt.timedelta(hours=4)
    rows={};damaged=set()
    for row in checked_reader(raw,'|',('STATION','DATE','LATITUDE','LONGITUDE','Station_name','temperature')):
        if row.get('STATION')!=station:raise ValueError('station identity mismatch')
        t=utc(row['DATE'])
        if not start<=t<=end:continue
        if not valid_row(row):damaged.add(t);continue
        try:coordinates=(float(row['LATITUDE']),float(row['LONGITUDE']))
        except (ValueError,TypeError):damaged.add(t);continue
        if not all(math.isfinite(v)for v in coordinates) or not -90<=coordinates[0]<=90 or not -180<=coordinates[1]<=180:damaged.add(t);continue
        if where and distance(where,coordinates)>1:damaged.add(t);continue
        km=distance(r['forecastCoordinate'],coordinates)
        if km>85:damaged.add(t);continue
        item={'time':t.isoformat().replace('+00:00','Z'),'fields':{f:field(row,f)for f in FIELDS}}
        if not evidence_in(item):continue
        # Conflicting reports are not authoritative corrections. An
        # incomplete affected window will not replace its prior receipt.
        if t in rows and (rows[t][0]!=item or distance(rows[t][1],coordinates)>.1):damaged.add(t);continue
        if t not in rows: rows[t]=(item,coordinates,km,row['Station_name'])
    vals=[(t,*v)for t,v in sorted(rows.items())]
    result={}
    for session,t in windows:
        window=window_ok(vals,damaged,t,session,allow_unavailable)
        if not window:continue
        coords,km,name=window[0][2:]
        if any(distance(coords,x[2])>.1 for x in window):continue
        result[session]={'station':station,'stationName':name,'raceId':r['id'],'layout':r['circuitLayoutId'],'scheduledStartUTC':t.isoformat(),'coordinate':list(coords),'distanceKm':round(km,2),'sourceUrl':url,'fileSHA256':sha256,'retrievedUtc':utcnow().isoformat(),'license':'CC0 1.0','licenseUrl':LICENSE,'search':search,'fieldEvidenceVersion':FIELD_EVIDENCE,'observations':[x[1]for x in window]}
    return result

def parse_iem(raw,r,windows,station,name,url,allow_unavailable=False):
    vals={};damaged=set()
    for row in checked_reader(raw,',',('station','valid','lat','lon')):
        if row['station']!=station:raise ValueError('IEM station mismatch')
        instant=utc(row['valid'].replace(' ','T')+':00Z')
        if not valid_row(row):damaged.add(instant);continue
        try:coord=(float(row['lat']),float(row['lon']))
        except (ValueError,TypeError):damaged.add(instant);continue
        if not all(math.isfinite(v)for v in coord) or not -90<=coord[0]<=90 or not -180<=coord[1]<=180:damaged.add(instant);continue
        km=distance(r['forecastCoordinate'],coord)
        if km>85:damaged.add(instant);continue
        fields={}
        for f,src in IEM_FIELDS.items():
            raw_value=row.get(src)
            state,value=iem_cell(f,raw_value)
            fields[f]={'value':value,'qualityCode':'未提供','measureCode':'IEM-derived' if f=='relative_humidity' else 'knots→m/s' if f=='wind_speed' else '','reportType':'METAR','source':'IEM','sourceStation':station,'sourceValue':raw_value,'sourceUnit':'knots' if f=='wind_speed' else '', 'cellState':state}
        item={'time':instant.isoformat().replace('+00:00','Z'),'fields':fields}
        if not evidence_in(item):continue
        if instant in vals and (vals[instant][0]!=item or distance(vals[instant][1],coord)>.1):damaged.add(instant);continue
        vals.setdefault(instant,(item,coord,km,name))
    result={}
    for session,t in windows:
        items=window_ok([(tm,*v)for tm,v in sorted(vals.items())],damaged,t,session,allow_unavailable)
        if not items:continue
        coords,km,_=items[0][2:]
        if any(distance(coords,x[2])>.1 for x in items):continue
        result[session]={'station':station,'stationName':name,'raceId':r['id'],'layout':r['circuitLayoutId'],'scheduledStartUTC':t.isoformat(),'coordinate':list(coords),'distanceKm':round(km,2),'sourceUrl':url,'fileSHA256':sha(raw),'retrievedUtc':utcnow().isoformat(),'license':'Public domain','licenseUrl':IEM_LICENSE,'provider':'Iowa Environmental Mesonet','fieldEvidenceVersion':FIELD_EVIDENCE,'observations':[x[1]for x in items]}
    return result

def iem_fallback(r,windows,allow_unavailable=False):
    network,station,name=IEM_FALLBACKS[r['circuitId']]
    start=min(t for _,t in windows)-dt.timedelta(hours=1);end=max(t for _,t in windows)+dt.timedelta(hours=4)
    begin=start.date();until=end.date()+dt.timedelta(days=1)
    q=[('station',station),('network',network),*[('data',x)for x in IEM_FIELDS.values()],('year1',begin.year),('month1',begin.month),('day1',begin.day),('year2',until.year),('month2',until.month),('day2',until.day),('tz','Etc/UTC'),('format','onlycomma'),('latlon','yes'),('missing','M'),('trace','T'),('report_type','3'),('report_type','4')]
    url=IEM+'/cgi-bin/request/asos.py?'+urllib.parse.urlencode(q)
    req=urllib.request.Request(url,headers={'User-Agent':'F1Fans-public-weather/1.0'})
    with urllib.request.urlopen(req,timeout=60)as response:
        if response.status!=200 or not response.geturl().startswith(IEM+'/'):raise ValueError('IEM response unavailable')
        raw=response.read(2_000_001)
    if len(raw)>2_000_000:raise ValueError('IEM response exceeds bound')
    result=parse_iem(raw,r,windows,station,name,url,allow_unavailable)
    return result,{'station':station,'url':url,'sha256':sha(raw),'bytes':len(raw),'sessions':list(result),'license':IEM_LICENSE}
def same_station(old,new):
    """Same licensed source/station/window; never combine separate raw receipts."""
    try:
        if any(old[k]!=new[k] for k in ('station','raceId','layout','license','licenseUrl')):return False
        if utc(old['scheduledStartUTC'])!=utc(new['scheduledStartUTC']) or distance(old['coordinate'],new['coordinate'])>.1:return False
        a,b=old['sourceUrl'],new['sourceUrl']
        if a.startswith(PREFIX):return a==b
        # The IEM request date span may expand to include another published
        # session. Station and its exact per-session window are still bound.
        api=IEM+'/cgi-bin/request/asos.py?'
        return a.startswith(api) and b.startswith(api) and old.get('provider')==new.get('provider')=='Iowa Environmental Mesonet'
    except (KeyError,TypeError,ValueError):return False

def receipt_index(receipt):
    """Validate the immutable normalized receipt before trusting coverage.
    Legacy reviewed receipts retain their original schema with numeric cells
    protected; only new source-cell evidence authorizes a loss of a value."""
    try:
        if not isinstance(receipt,dict):return None
        station=receipt['station'];url=receipt['sourceUrl'];start=utc(receipt['scheduledStartUTC'])
        if not re.fullmatch(r'[a-f0-9]{64}',receipt['fileSHA256']):return None
        utc(receipt['retrievedUtc'])
        coords=receipt['coordinate']
        if len(coords)!=2 or not all(isinstance(v,(float,int)) and not isinstance(v,bool) and math.isfinite(v)for v in coords) or not -90<=coords[0]<=90 or not -180<=coords[1]<=180:return None
        iem=receipt.get('provider')=='Iowa Environmental Mesonet'
        if iem:
            p=urllib.parse.urlparse(url);q=urllib.parse.parse_qs(p.query)
            if p.scheme!='https' or p.netloc!='mesonet.agron.iastate.edu' or p.path!='/cgi-bin/request/asos.py' or q.get('station')!=[station] or q.get('missing')!=['M'] or q.get('tz')!=['Etc/UTC'] or receipt['license']!='Public domain' or receipt['licenseUrl']!=IEM_LICENSE:return None
        elif receipt.get('provider') is not None or valid_station_url(url,start.year)!=station or receipt['license']!='CC0 1.0' or receipt['licenseUrl']!=LICENSE:return None
        version=receipt.get('fieldEvidenceVersion')
        if version is not None and (type(version) is not int or version!=FIELD_EVIDENCE):return None
        seen={}
        for o in receipt['observations']:
            instant=utc(o['time'])
            if instant in seen or not start-dt.timedelta(hours=1)<=instant<=start+dt.timedelta(hours=4):return None
            cells=o['fields'];known=set(IEM_FIELDS if iem else FIELDS)
            if not isinstance(cells,dict) or not cells or not set(cells).issubset(known):return None
            protected={}
            for f,cell in cells.items():
                value=cell['value']
                if value is not None and (not isinstance(value,(int,float)) or isinstance(value,bool) or as_number(value,f) is None):return None
                if version==FIELD_EVIDENCE:
                    raw=cell['sourceValue']
                    if raw is not None and not isinstance(raw,str):return None
                    if iem:state,expected=iem_cell(f,raw)
                    else:
                        present=cell['qualityCodePresent']
                        if not isinstance(present,bool) or not isinstance(cell['qualityCode'],str) or not isinstance(cell['source'],str):return None
                        state,expected=noaa_cell(f,raw,cell['qualityCode'] if present else None,cell['source'])
                    if cell.get('cellState')!=state or expected!=value:return None
                    if state in EXPLICIT:protected[f]='explicit_unavailable'
                if value is not None:protected[f]='reported'
            if not protected:return None
            seen[instant]=protected
        return seen or None
    except (KeyError,TypeError,ValueError,AttributeError,OverflowError):return None

def evaluate_receipt(old,new):
    """One decision for harvest, checkpoints and release publication.
    Every prior protected instant and field must remain covered by a valid
    value or explicit, source-specific unavailable evidence. Never splice
    values from two raw hashes. Return a reason for all rejected updates."""
    before=receipt_index(old)
    after=receipt_index(new)
    if not before:old=None
    if not after:return old,False,'source_unavailable_or_invalid_receipt'
    if not old:return new,True,'verified_source'
    if not same_station(old,new):return old,False,'different_source_or_session'
    if utc(new['retrievedUtc'])<utc(old['retrievedUtc']):return old,False,'older_receipt'
    for tm,prior_fields in before.items():
        if tm not in after:return old,False,'missing_verified_instant'
        if not set(prior_fields).issubset(after[tm]):return old,False,'missing_verified_field_evidence'
    if old['observations']==new['observations']:return old,True,'same_verified_observations'
    if old.get('fieldEvidenceVersion')==FIELD_EVIDENCE and new.get('fieldEvidenceVersion')!=FIELD_EVIDENCE:return old,False,'legacy_candidate_cannot_displace_field_evidence'
    if utc(new['retrievedUtc'])==utc(old['retrievedUtc']) and new['fileSHA256']!=old['fileSHA256']:return old,False,'ambiguous_same_retrieval'
    return new,True,'verified_successor'

def select_receipt(old,new):
    return evaluate_receipt(old,new)[0]

def gather(r,year,detail,retained=None):
    windows=actual_sessions(r,detail)
    if not windows or not r.get('forecastCoordinate'):return {'status':'not_covered','sessions':{},'attempts':[]}
    retained=retained or {}; selected={};attempts=[];search={}
    # Re-read the already verified, exact station source for its original
    # windows, without repeating broad station searches. Each annual source
    # file is fetched only once per race; do not replace a station on failure.
    raw_files={}; groups={};iem_windows=[]
    for k,t in windows:
        old=retained.get(k)
        if not old:continue
        url=old['sourceUrl']; station=old['station']
        if valid_station_url(url,year)==station:
            groups.setdefault((station,url),[]).append((k,t))
        elif r['circuitId'] in IEM_FALLBACKS and old.get('provider')=='Iowa Environmental Mesonet' and station==IEM_FALLBACKS[r['circuitId']][1] and url.startswith(IEM+'/cgi-bin/request/asos.py?'):
            iem_windows.append((k,t))
    for (station,url),own in groups.items():
        try:
            raw=request(url,30_000_000);raw_files[url]=raw
            prior=retained[own[0][0]]
            result=parse(raw,r,year,station,url,prior['coordinate'],own,prior.get('search',{}),allow_unavailable=True)
            attempts.append({'station':station,'url':url,'sha256':sha(raw),'bytes':len(raw),'sessions':list(result),'recheck':True})
            selected.update(result)
        except Exception as e:attempts.append({'station':station,'url':url,'error':str(e),'recheck':True})
    if iem_windows:
        try:
            result,receipt=iem_fallback(r,iem_windows,allow_unavailable=True);attempts.append({**receipt,'recheck':True}); selected.update(result)
        except Exception as e:attempts.append({'source':'IEM','error':str(e),'recheck':True})
    missing=[(k,t)for k,t in windows if k not in retained]
    if missing:
        try: possible,search=candidates(r,year,missing)
        except Exception as e:
            possible=[];attempts.append({'stage':'search','error':str(e)})
        for km,station,url,where in possible:
            try:
                raw=raw_files.get(url)
                if raw is None:raw=request(url,30_000_000);raw_files[url]=raw
                result=parse(raw,r,year,station,url,where,missing,search)
                attempts.append({'station':station,'url':url,'sha256':sha(raw),'bytes':len(raw),'sessions':list(result)})
                for k,v in result.items():selected.setdefault(k,v)
                if all(k in selected for k,_ in missing):break
            except Exception as e:attempts.append({'station':station,'url':url,'error':str(e)})
        still_missing=[(k,t)for k,t in missing if k not in selected]
        if still_missing and r['circuitId'] in IEM_FALLBACKS:
            try:
                result,receipt=iem_fallback(r,still_missing);attempts.append(receipt)
                for k,v in result.items():selected.setdefault(k,v)
            except Exception as e:attempts.append({'source':'IEM','error':str(e)})
    return {'status':'complete' if set(selected)=={s for s,_ in windows} else 'partial' if selected else 'temporary_error','sessions':selected,'attempts':attempts,'search':search}

def matching_receipts(r,windows,receipts):
    out={}
    for k,v in (receipts or {}).items():
        try:
            idx=receipt_index(v)
            if not idx or k not in windows or v['raceId']!=r['id'] or v['layout']!=r['circuitLayoutId'] or utc(v['scheduledStartUTC'])!=windows[k]:continue
            if not r.get('forecastCoordinate') or distance(r['forecastCoordinate'],v['coordinate'])>85:continue
            if any(tm>windows[k]+dt.timedelta(hours=4 if k=='RACE' else 2) for tm in idx):continue
            if v.get('provider')=='Iowa Environmental Mesonet':
                if r['circuitId'] not in IEM_FALLBACKS or v['station']!=IEM_FALLBACKS[r['circuitId']][1]:continue
                q=urllib.parse.parse_qs(urllib.parse.urlparse(v['sourceUrl']).query)
                if q.get('network')!=[IEM_FALLBACKS[r['circuitId']][0]]:continue
            out[k]=v
        except (KeyError,TypeError,ValueError,AttributeError):continue
    return out

RECHECK_RECENT=dt.timedelta(hours=12)
RECHECK_HISTORICAL=dt.timedelta(days=30)
RECENT=dt.timedelta(days=7)

def run(root,year,checkpoints,workers=3,only=None,*,max_races=None,now=None,seed_published=False):
    s=json.loads((root/f'{year}.json').read_text()); b=json.loads((root/f'{year}-sessions.json').read_text())
    assert s['year']==b['year']==year and s['release']==b['release']
    stamp=now or utcnow()
    check=checkpoints;check.mkdir(parents=True,exist_ok=True)
    baseline={}
    if seed_published and (root/f'{year}-weather.json').exists():
        prior=json.loads((root/f'{year}-weather.json').read_text())
        if prior.get('year')==year and prior.get('dataset')==DATASET:baseline=prior.get('races',{})
    planning=[]
    for r in s['races']:
        n=r['round']
        if only and n not in only:continue
        p=check/f'{year}-{n}.json'
        identity=[s['release'],r['id'],r['circuitLayoutId'],r['sessions']]
        detail=b['detail'][str(n)]
        windows=dict(actual_sessions(r,detail))
        wanted=[[k,t.isoformat()] for k,t in windows.items()]
        old=json.loads(p.read_text())if p.exists()else None
        # Match date/layout/race and published classification, never carry a
        # receipt from a displaced or unpublished session.
        retained=matching_receipts(r,windows,baseline.get(str(n),{}))
        same=bool(old and old['identity'][1:3]==identity[1:3])
        checkpoint_rejected={}
        if same:
            previous=old['result']['sessions']
            candidates=matching_receipts(r,windows,previous)
            for k,v in candidates.items():
                accepted,ok,reason=evaluate_receipt(retained.get(k),v)
                if accepted:retained[k]=accepted
                if not ok and reason!='older_receipt':checkpoint_rejected[k]=reason
            # A matching but malformed stored receipt is a failed prior
            # attempt, not a reason to replace the full published seed.
            for k in set(previous)-set(candidates):
                try:
                    v=previous[k]
                    if k in windows and v['raceId']==r['id'] and v['layout']==r['circuitLayoutId'] and utc(v['scheduledStartUTC'])==windows[k]:
                        checkpoint_rejected[k]='invalid_checkpoint_receipt'
                except (KeyError,TypeError,ValueError,AttributeError):continue
        last=None
        if same:
            try:last=utc(old['lastAttemptUTC'])
            except (KeyError,TypeError,ValueError):pass
        elif seed_published and windows and set(retained)==set(windows):
            try:last=min(utc(v['retrievedUtc'])for v in retained.values())
            except (KeyError,TypeError,ValueError):pass
        if last and last>stamp:last=None
        queued=bool(same and old['result'].get('refreshState')=='queued')
        changed=bool(same and old.get('wantedSessions') is not None and old['wantedSessions']!=wanted)
        missing=set(retained)!=set(windows)
        recent=bool(windows and max(windows.values())>=stamp-RECENT)
        last_failed=bool(checkpoint_rejected or (same and old.get('lastAttemptState')=='retained_or_partial'))
        interval=RECHECK_RECENT if recent or missing or last_failed else RECHECK_HISTORICAL
        due=bool(windows and r.get('forecastCoordinate') and (not last or changed or queued or stamp-last>=interval))
        # First new/missing windows and recent rounds are urgent. Older
        # retries rotate by oldest check time; one failing source cannot
        # permanently monopolize the historic recheck budget.
        priority=0 if changed or (missing and not last) else 1 if recent else 2
        planning.append({'r':r,'path':p,'identity':identity,'detail':detail,'windows':windows,'wanted':wanted,'retained':retained,'old':old if same else None,'last':last,'due':due,'priority':priority,'lastFailed':last_failed,'checkpointRejected':checkpoint_rejected})
    oldest=dt.datetime.min.replace(tzinfo=dt.timezone.utc)
    ordered=sorted([x for x in planning if x['due']],key=lambda x:(x['priority'],x['last'] or oldest,x['r']['round']))
    chosen={x['r']['round']for x in (ordered if max_races is None else ordered[:max(0,max_races)])}
    def job(x):
        r=x['r']; n=r['round']; windows=x['windows']; retained=x['retained']; old=x['old']
        last=x['last']; failed=False; last_failed=x['lastFailed']
        if n in chosen:
            new=gather(r,year,x['detail'],retained);last=stamp
            actual=matching_receipts(r,windows,new['sessions']);accepted={};rejected={}
            for k in windows:
                value,ok,reason=evaluate_receipt(retained.get(k),actual.get(k))
                if value:accepted[k]=value
                if not ok:rejected[k]=reason
            failed=bool(rejected)
            new['sessions']=accepted;new['rejectedSessions']=rejected;new['refreshState']='retained_or_partial' if failed else 'verified';last_failed=failed
        else:
            new={'sessions':retained,'attempts':old['result']['attempts'] if old else [],'search':old['result'].get('search') if old else None,'refreshState':'not_due' if windows else 'not_published','rejectedSessions':{**(old['result'].get('rejectedSessions',{}) if old and windows else {}),**x['checkpointRejected']}}
            if x['due']:new['refreshState']='queued'
        new['status']='complete' if windows and set(new['sessions'])==set(windows) else 'partial' if new['sessions'] else 'temporary_error' if windows else 'not_covered'
        # Queued work with a changed publication remains due on the next run
        # rather than acknowledging the new wanted session list prematurely.
        recorded_wanted=x['wanted'] if n in chosen or not x['due'] else (old or {}).get('wantedSessions')
        atomic(x['path'],{'identity':x['identity'],'wantedSessions':recorded_wanted,'lastAttemptUTC':last.isoformat() if last else None,'lastAttemptState':'retained_or_partial' if last_failed else 'verified' if last else None,'result':new})
        return n,new,failed,last_failed and bool(windows)
    data={};failures=0;pending_failures=0
    with ThreadPoolExecutor(max_workers=workers)as pool:
        futures=[pool.submit(job,x)for x in planning]
        for f in as_completed(futures):
            n,x,failed,pending=f.result();data[str(n)]=x;failures+=int(failed);pending_failures+=int(pending);print(year,n,x['status'],len(x['sessions']),flush=True)
    published={}
    for r in s['races']:
        n=r['round'];p=check/f"{year}-{n}.json"
        if not p.exists():continue
        x=json.loads(p.read_text())
        if x['identity']==[s['release'],r['id'],r['circuitLayoutId'],r['sessions']]:
            published[str(n)]=matching_receipts(r,dict(actual_sessions(r,b['detail'][str(n)])),x['result']['sessions'])
    counts=sum(len(v)for v in published.values())
    atomic(root/f'{year}-weather.json',{'year':year,'release':s['release'],'dataset':DATASET,'licenseUrl':LICENSE,'races':published,'coveredSessions':counts})
    print('TOTAL',year,len([v for v in published.values()if v]),counts,flush=True)
    return {'racesChecked':len(chosen),'dueRemaining':len(ordered)-len(chosen),'failures':failures,'unresolvedFailures':pending_failures,'coveredSessions':counts}

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--root',type=Path,required=True);p.add_argument('--year',type=int,required=True);p.add_argument('--checkpoints',type=Path,required=True);p.add_argument('--workers',type=int,default=3);p.add_argument('--rounds',type=int,nargs='+')
    args=p.parse_args();assert 1<=args.workers<=4
    run(args.root,args.year,args.checkpoints,args.workers,args.rounds)
