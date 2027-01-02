"""Portable scheduled F1Fans data-only worker. Run once or continuously on
an authorized persistent host. Serves no network port itself, touches only
explicit cache/work directories. No deployment, branch pushes, subscriptions,
third-party live timing or media. Use a webroot mounted at /sport/refresh.
"""
import argparse, datetime as dt, fcntl, json, shutil, sys, tempfile, time
from pathlib import Path
from f1db_release import refresh as release_refresh, bootstrap
from forecast import refresh as forecast_refresh, atom
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'scripts'/'sport'))
from harvest_nearby_weather import run as weather_backfill
UTC=dt.timezone.utc
def now():return dt.datetime.now(UTC)
def once(seed,web,work,observe=False):
    stamp=now().isoformat()
    bootstrap(seed,web)
    root,ok=release_refresh(seed,web,work/'archives')
    # Licensed result source publication is a distinct event from forecast
    # refresh. Use last fully validated cache when source is unavailable.
    weather_ok=None;observation_checked=None
    if not observe:
        # Ordinary 15-minute release/forecast polls must not erase the
        # last observation attempt (which runs every 12 hours).
        try:
            prior=json.loads((web/'worker-status.json').read_text())
            t=dt.datetime.fromisoformat(prior['observationCheckedUTC'])
            if isinstance(prior['observationRefreshOK'],bool) and t<=dt.datetime.fromisoformat(stamp):
                weather_ok=prior['observationRefreshOK'];observation_checked=t.isoformat()
        except (OSError,KeyError,TypeError,ValueError):pass
    if observe:
        observation_checked=stamp
        try:
            m=json.loads((root/'manifest.json').read_text())
            y=m['latest']
            # The reviewed previous full season and the current season share
            # a fixed two-race source-request budget per observation cycle.
            # Current published sessions take priority, with a slot reserved
            # for historical rechecks when both seasons have published data.
            with tempfile.TemporaryDirectory(prefix='weather-stage-',dir=work)as folder:
                stage=Path(folder); remaining=2; had_work=False; failures=0
                years=[v for v in (y,y-1) if str(v) in m['seasons']]
                for year in years:
                    detail=json.loads((root/f'{year}-sessions.json').read_text())['detail']
                    if not any(any(d['results'].values())for d in detail.values()):continue
                    had_work=True
                    for name in (f'{year}.json',f'{year}-sessions.json',f'{year}-weather.json'):
                        if (root/name).exists():shutil.copyfile(root/name,stage/name)
                    limit=min(remaining,1) if year==y and len(years)>1 else remaining
                    result=weather_backfill(stage,year,work/'observations',workers=2,max_races=limit,seed_published=True)
                    remaining-=result['racesChecked'];failures+=result['unresolvedFailures']
                if had_work:
                    newer,checked=release_refresh(stage,web,work/'archives')
                    if checked:root=newer
                    weather_ok=checked and failures==0
                else:weather_ok=True
        except Exception as e:
            weather_ok=False
            atom(work/'observations-error.json',{'checkedUTC':stamp,'error':str(e)[:200]})
    try:
        f=forecast_refresh(root,web/'forecasts.json',checkpoint=work/'forecast-progress.json')
        forecast_ok=True;fields=len(f['entries'])
    except Exception as e:
        forecast_ok=False;fields=None
        atom(work/'forecast-error.json',{'checkedUTC':stamp,'error':str(e)[:200]})
    receipt={'checkedUTC':stamp,'releaseOK':ok,'observationRefreshOK':weather_ok,'observationCheckedUTC':observation_checked,'forecastOK':forecast_ok,'forecastSessions':fields}
    atom(web/'worker-status.json',receipt);return receipt
if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--seed',type=Path,required=True);p.add_argument('--web',type=Path,required=True);p.add_argument('--work',type=Path,required=True)
    p.add_argument('--once',action='store_true');p.add_argument('--interval',type=int,default=900)
    p.add_argument('--observations',action='store_true')
    a=p.parse_args();assert 900<=a.interval<=86400
    assert a.seed.resolve()!=a.web.resolve() and a.web.resolve()!=a.work.resolve()
    a.work.mkdir(parents=True,exist_ok=True);a.web.mkdir(parents=True,exist_ok=True)
    with (a.work/'refresh.lock').open('a+')as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        last_obs=None
        while True:
            start=time.monotonic(); t=now()
            observe=a.observations and (last_obs is None or t-last_obs>=dt.timedelta(hours=12))
            result=once(a.seed,a.web,a.work,observe)
            print(json.dumps(result,ensure_ascii=False),flush=True)
            if observe:last_obs=t
            if a.once:break
            time.sleep(max(0,a.interval-(time.monotonic()-start)))
