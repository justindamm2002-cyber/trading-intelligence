#!/usr/bin/env python3
"""Replay-safe atomic state adapter for collector-v2. No live invocation or publishing on import.
One distinct bundle holds both markets and persisted cooldown; never relabel a legacy cache.
"""
import importlib.util,json,os,pathlib,tempfile
spec=importlib.util.spec_from_file_location('collector_v2',pathlib.Path(__file__).with_name('collector-v2.py'))
c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c)
SCHEMA='ti-collection-bundle-1'
def validate(bundle,now):
    if not isinstance(bundle,dict) or bundle.get('schema')!=SCHEMA:raise ValueError('bundle schema')
    if set(bundle.get('markets',{}))!=set(c.SYMBOLS):raise ValueError('market set')
    at=c.integer(bundle['writtenAt'])
    if not 0<at<=now:raise ValueError('bundle timestamp')
    control=bundle['control']
    if not 0<=c.integer(control['failureStreak'])<=5 or c.integer(control['retryAt'])<0:raise ValueError('cooldown')
    for s,p in bundle['markets'].items():
        if p.get('schema')!=c.SCHEMA:raise ValueError('frame schema')
        frames=c.read_prior(p,s,at)
        if max(x[0] for x in frames.values())!=p['asof']:raise ValueError('global provenance')
    return bundle
def read(path,now):
    return validate(json.loads(path.read_text()),now)
def advance(path,prior,now,fetch_page,clock):
    """Caller provides an exclusive lock/serialized workflow. Persist one atomic bundle.
    Clock is real completion time, not the cycle-start cutoff. Network adapter injected.
    """
    path=pathlib.Path(path);now=c.integer(now)
    prev=read(path,now) if path.exists() else None
    markets=prev['markets'] if prev else prior
    control=prev['control'] if prev else None
    out,report=c.collect(markets,now,fetch_page,control)
    written=c.integer(clock())
    if not now<=written<=now+120000:raise ValueError('cycle duration out of bounds')
    bundle={'schema':SCHEMA,'writtenAt':written,'markets':out,'control':report['control'],'lastCycle':{'complete':report['complete'],'failure':report['failure'],'requests':len(report['calls']),'blockedByCooldown':report['blockedByCooldown']}}
    validate(bundle,written)
    path.parent.mkdir(parents=True,exist_ok=True)
    tmp=None
    try:
        with tempfile.NamedTemporaryFile(mode='w',dir=path.parent,delete=False) as f:
            tmp=pathlib.Path(f.name);json.dump(bundle,f,separators=(',',':'),allow_nan=False);f.write('\n');f.flush();os.fsync(f.fileno())
        os.replace(tmp,path);tmp=None
    finally:
        if tmp is not None:tmp.unlink(missing_ok=True)
    return bundle,report
