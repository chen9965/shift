"""Linux-only integration check on ordinary disposable directories. No provider, repository, or task data."""
import json,os,sys,tempfile,subprocess
from pathlib import Path
assert __debug__ and sys.platform=='linux'
guard=Path(sys.argv[1]).resolve(strict=True)
with tempfile.TemporaryDirectory() as d:
    p=Path(d).resolve()
    original,work,peer,scratch=[p/name for name in ('base','writer','other','cache')]
    for f in [original,work,peer,scratch]:f.mkdir(mode=0o700)
    original_file=original/'example.txt'
    original_file.write_text('retained')
    (peer/'example.txt').write_text('peer')
    (work/'shortcut').symlink_to(original,target_is_directory=True)
    q=0
    def run(script,mode='isolated',folder=work,expect=0,tmp=scratch):
        global q
        cmd=[guard,mode,original,tmp,'--',sys.executable,'-I','-B','-S','-c',
            'import sys,os,subprocess;from pathlib import Path;base,peer,tmp=map(Path,sys.argv[1:]);\n'+script,original,peer,scratch]
        v=subprocess.run(cmd,stdout=subprocess.PIPE,stderr=subprocess.PIPE,cwd=folder,timeout=15)
        assert v.returncode==expect,(v.returncode,v.stderr[:500])
        if expect==1:assert b'PermissionError' in v.stderr
        if expect==125:assert b'Command not started' in v.stderr
        q+=1
    run("Path('source.py').write_text('ok'); (tmp/'a').write_text('data');Path('source.py').rename('moved.py')")
    run("assert (base/'example.txt').read_text()=='retained';open('/dev/null','w').write('ok')")
    run("(base/'already').write_text('not allowed')",expect=1)
    run("(base/'example.txt').write_text('not allowed')",expect=1)
    run("(base/'example.txt').unlink()",expect=1)
    run("os.truncate(base/'example.txt',0)",expect=1)
    run("Path('shortcut/example.txt').write_text('not allowed')",expect=1)
    run("(peer/'example.txt').write_text('not allowed')",expect=1)
    run("assert subprocess.run([sys.executable,'-I','-B','-S','-c',\"import pathlib,sys;pathlib.Path(sys.argv[1]).write_text('x')\",base/'child']).returncode!=0")
    run("Path('new.txt').write_text('not allowed')",mode='verify',folder=original,expect=1)
    run("(tmp/'log').write_text('ok')",mode='verify',folder=original)
    run("pass",folder=original,expect=125)
    run("pass",tmp=original,expect=125)
    run("pass",tmp=work,expect=125)
    assert (work/'moved.py').read_text()=='ok' and (scratch/'log').read_text()=='ok'
    assert list(original.iterdir())==[original_file] and original_file.read_text()=='retained'
    assert (peer/'example.txt').read_text()=='peer'
    print(json.dumps(dict(passed=q,originClean=True,peerClean=True)))
