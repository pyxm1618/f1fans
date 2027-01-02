"""R7 real frozen-input refresh chain, plus positive successor controls.
All 2027 classifications and calendar variations here are isolated controls,
not a real 2027 result; nothing touches public/ or a production service.
Usage: script stable.tgz R7-extracted-input-root private-output
The R7 input root contains raw/<release>/<release>.tgz & input-listing.json.
"""
import copy,datetime as dt,gzip,hashlib,io,json,shutil,sys,tarfile
from pathlib import Path
sys.path.insert(0,'tools/refresh')
import f1db_release as f
assert len(sys.argv)==4
stable=Path(sys.argv[1]);inputs=Path(sys.argv[2]);out=Path(sys.argv[3]);out.mkdir(parents=True,exist_ok=True)
seed=Path('public/sport/v1');web=out/'web';work=out/'work';work.mkdir(exist_ok=True)
assert not (web/'active.json').exists(),'Use a fresh private output path'
shutil.copyfile(stable,work/(f.LOCK[0][0]+'.tgz'))
assert hashlib.sha256(stable.read_bytes()).hexdigest()==f.LOCK[0][1]
license_bytes=(inputs/'F1DB-CC-BY-4.0.txt').read_bytes()
assert hashlib.sha256(license_bytes).hexdigest()==f.LICENSE_SHA
def encode(x):return json.dumps(x,ensure_ascii=False,separators=(',',':')).encode()
def digest(b):return hashlib.sha256(b).hexdigest()
def read_archive(tag):
    p=inputs/'raw'/tag/(tag+'.tgz')
    listing=json.loads((inputs/'raw'/tag/'input-listing.json').read_text())
    assert listing[0]['assets'][0]['digest']=='sha256:'+digest(p.read_bytes())
    with tarfile.open(p)as t:
        return (t.extractfile('package/data/f1db.schema.json').read(),
            json.load(t.extractfile('package/package.json')),json.load(t.extractfile('package/data/f1db.json')))
schema,pkg,data=read_archive('2027.1.0')
_,_,second=read_archive('2027.1.1')
def race(obj,round):return next(r for r in obj['races'] if r['year']==2027 and r['round']==round)
first=race(data,1);same_id=first['id'];same_gp=first['grandPrixId']
assert len(first['freePractice1Results'])==21 and not first['raceResults']
assert len(race(second,1)['freePractice2Results'])==22
f.bootstrap(seed,web)
receipts=[]
def call(tag,listing_bytes,expected,description):
    def fetch(url,cap):
        if url==f.SOURCE:return listing_bytes
        assert url==f.LICENSE_URL+tag+'/LICENSE',url
        return license_bytes
    previous=(web/'active.json').read_bytes()
    active,ok=f.refresh(seed,web,work,fetch)
    pointer=json.loads((web/'active.json').read_text());health=json.loads((web/'release-status.json').read_text())
    assert ok is expected,(tag,health)
    if expected:
        assert pointer['release']==tag and health['state']=='available'
    else:
        assert (web/'active.json').read_bytes()==previous and health['reasonCode']=='incomplete_publication'
        assert health['attemptedRelease']==tag and health['state']=='temporary_error'
    cy=json.loads((active/'2027.json').read_text());sessions=json.loads((active/'2027-sessions.json').read_text())
    r=next(x for x in cy['races']if x['id']==same_id)
    assert r['grandPrixId']==same_gp
    results=sessions['detail'][str(r['round'])]['results']
    fp1=results.get('FP1',[]);fp2=results.get('FP2',[])
    assert len(fp1)==21
    m=json.loads((active/'manifest.json').read_text())
    assert m['weatherCoverage']['2026']==114 and m['championEvidence']=='f1db-season-championshipWon-v1'
    assert json.loads((active/'archive.json').read_text())['champions']['2027']==[None,None]
    step=out/'receipts'/tag;step.mkdir(parents=True,exist_ok=True)
    (step/'input-listing.json').write_bytes(listing_bytes)
    for name in ('active.json','release-status.json'):shutil.copyfile(web/name,step/name)
    for name in ('manifest.json','2027.json','2027-sessions.json'):shutil.copyfile(active/name,step/name)
    readback={'input':tag,'description':description,'accepted':ok,'pointer':pointer,'health':health,'events':len(cy['races']),'FP1':len(fp1),'FP2':len(fp2),'FP1_first':fp1[0][:5],'retainedWeather':m['weatherCoverage']['2026'],'retainedChampions':[None,None]}
    receipts.append(readback)
    print(json.dumps(readback,ensure_ascii=False),flush=True)
    return readback
# Actual unmodified original independent negative/positive archives and listing.
for tag,valid,label in [('2027.1.0',True,'original R7 first practice'),('2027.1.1',False,'original R7 FP1 lost despite FP2'),('2027.1.2',False,'original R7 entire started station missing')]:
    shutil.copyfile(inputs/'raw'/tag/(tag+'.tgz'),work/(tag+'.tgz'))
    b=(inputs/'raw'/tag/'input-listing.json').read_bytes()
    current=call(tag,b,valid,label)
    assert current['events']==24 and current['FP2']==0

def generate(tag,obj):
    p=work/(tag+'.tgz');pack={**pkg,'version':tag}
    with p.open('wb')as raw, gzip.GzipFile(filename='',mode='wb',fileobj=raw,compresslevel=1,mtime=0)as gz,tarfile.open(fileobj=gz,mode='w')as tar:
        for name,b in [('package/data/f1db.schema.json',schema),('package/package.json',encode(pack)),('package/data/f1db.json',encode(obj))]:
            i=tarfile.TarInfo(name);i.size=len(b);tar.addfile(i,io.BytesIO(b))
    return encode([{'tag_name':'v'+tag,'published_at':'2027-03-18T01:01:01Z','assets':[{'name':'f1db-json-single.tgz','digest':'sha256:'+digest(p.read_bytes()),'size':p.stat().st_size,'browser_download_url':f.BASE+'v'+tag+'/f1db-json-single.tgz'}]}])
# Add a newly published session without removing the earlier FP1.
first['freePractice2Results']=copy.deepcopy(race(second,1)['freePractice2Results'])
r3=call('2027.1.3',generate('2027.1.3',data),True,'new FP2 and previous FP1 both present')
assert r3['FP2']==22 and r3['events']==24
# Controlled authoritative correction: transfer two complete recorded timing
# assignments (including source rank/time/gap fields) between actual rows.
# Participants remain the same and all 21 classifications still exist.
a,b=first['freePractice1Results'][:2]
assert a['positionNumber']==1 and b['positionNumber']==2
prior=a['driverId'];corrected=b['driverId']
for key in set(a)&set(b):
    if key.startswith(('position','time','gap','interval')):
        a[key],b[key]=b[key],a[key]
first['freePractice1Results'].sort(key=lambda x:x['positionDisplayOrder'])
r4=call('2027.1.4',generate('2027.1.4',data),True,'same published FP1 authoritative rank/time correction')
assert r3['FP1_first'][1]==prior and r4['FP1_first'][1]==corrected and r4['FP2']==22
# The remaining plan is not protected as historical results: deliberately
# move a future meeting, remove another never-started one, and replace a
# third with the real historical Zandvoort GP identity (no results copied).
moved=race(data,2);old_date=moved['date']
for k,v in list(moved.items()):
    if k.lower().endswith('date') and isinstance(v,str):
        moved[k]=(dt.date.fromisoformat(v)+dt.timedelta(days=1)).isoformat()
removed=race(data,24);assert not any(v for k,v in removed.items()if k.endswith('Results'))
data['races'].remove(removed)
replacement=race(data,23);donor=next(r for r in data['races']if r['year']==2026 and r['grandPrixId']=='netherlands')
assert not any(v for k,v in replacement.items()if k.endswith('Results'))
identity_fields=('grandPrixId','officialName','circuitId','circuitLayoutId','circuitName','circuitFullName','circuitType','direction','courseLength','turns')
for k in identity_fields:replacement[k]=copy.deepcopy(donor[k])
r5=call('2027.1.5',generate('2027.1.5',data),True,'pure future plan date move, cancellation and replacement')
assert r5['events']==23 and r5['FP2']==22
published_year=json.loads((out/'receipts'/'2027.1.5'/'2027.json').read_text())
assert next(r for r in published_year['races']if r['round']==2)['date']!=old_date
assert not any(r['round']==24 for r in published_year['races'])
assert next(r for r in published_year['races']if r['round']==23)['grandPrixId']=='netherlands'
# A replacement after published classifications is different: even if the
# numerical ID is recycled and the tables appear nonempty, do not attach
# them to the other event/track identity.
for k in identity_fields:first[k]=copy.deepcopy(donor[k])
r6=call('2027.1.6',generate('2027.1.6',data),False,'attempted replacement of already-started race')
assert r6['events']==23 and r6['FP2']==22 and r6['pointer']==r5['pointer']
report={'scope':'Original R7 archived controls plus controlled positive successors; no real 2027 data; original license and SHA checks executed with no external network','receipts':receipts,'plannedChange':{'movedRound':2,'oldDate':old_date,'newDate':moved['date'],'removedRound':24,'replacementRound':23,'replacementGrandPrix':'netherlands'},'rankCorrection':{'previousFirst':prior,'correctedFirst':corrected}}
(out/'summary.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
