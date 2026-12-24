"""Amenfy owner-operated backup executor. No production execution by default.
Requires an encrypted staging volume, separately configured restic/rclone and
local secrets. Run --once-local before deploying the SQL queue.
"""
import argparse
import contextlib
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
import urllib.request
from urllib.parse import quote

REF = "piqlrjzlepcpqootpyvq"
URL = f"https://{REF}.supabase.co"
HEX = re.compile(r"^[a-f0-9]{64}$")
UUID = re.compile(r"^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$")
INVENTORY = """select coalesce(json_agg(row_to_json(x) order by bucket_id,name),'[]') from
(select bucket_id,name,id,updated_at,version,metadata->>'size' as bytes,
metadata->>'eTag' as etag from storage.objects) x;"""
MAX_OBJECTS = 100000
class Failure(Exception):
    def __init__(self, code="local_failure"):
        self.code = code

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise Failure()

def require(condition, code="configuration"):
    if not condition:
        raise Failure(code)

def sha(path):
    h = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024*1024), b""):
            h.update(block)
    return h.hexdigest()

class Agent:
    def __init__(self, env=None):
        self.env = dict(os.environ if env is None else env)
        self.deadline = time.monotonic() + 6300
        self.stage = Path(self.env.get("AMENFY_ENCRYPTED_STAGING", ""))
        repo = self.env.get("RESTIC_REPOSITORY", "")
        require(self.env.get("AMENFY_BACKUP_ENABLED") == "yes")
        require(self.stage.is_absolute() and self.stage.is_dir() and not self.stage.is_symlink()
                and self.env.get("AMENFY_STAGING_CONFIRMED_ENCRYPTED") == "yes")
        # Explicit dedicated remote (configure rclone locally). No arbitrary paths from queue.
        require(repo == "rclone:amenfy-drive:Amenfy-Backups")
        require(bool(self.env.get("RESTIC_PASSWORD_FILE")) and Path(self.env["RESTIC_PASSWORD_FILE"]).is_file())
        # Disallow paths/settings that silently redirect the database connection.
        host, user = self.env.get("PGHOST", ""), self.env.get("PGUSER", "")
        require((host == f"db.{REF}.supabase.co" and user == "postgres")
                or (host.endswith(".pooler.supabase.com") and user == f"postgres.{REF}"))
        require(self.env.get("PGPORT") == "5432" and self.env.get("PGDATABASE") == "postgres"
                and self.env.get("PGSSLMODE") == "verify-full" and bool(self.env.get("PGSSLROOTCERT")))
        require(not any(self.env.get(k) for k in ("PGHOSTADDR","PGSERVICE","PGSERVICEFILE","PGOPTIONS")))
        require(bool(self.env.get("AMENFY_STORAGE_SECRET")))
        try:
            self.max_source = int(self.env.get("AMENFY_MAX_SOURCE_BYTES", "0"))
        except ValueError:
            raise Failure("configuration") from None
        require(0 < self.max_source <= 10_000_000_000)
        self.opener = urllib.request.build_opener(NoRedirect())
        self.automatic = self.env.get("AMENFY_AUTOMATIC_BACKUP") == "yes"
        # First backup / integrity checks can be run locally without queue credentials.
    def remaining(self):
        seconds = int(self.deadline-time.monotonic())
        require(seconds > 0, "local_failure")
        return seconds
    def cmd(self, args, limit=1200):
        # No shell, no output of child stderr or argv, no secret arguments.
        # Restrict secret inheritance to the relevant programs.
        env = self.env.copy()
        for k in ("AMENFY_WORKER_TOKEN","AMENFY_STORAGE_SECRET","AMENFY_PUBLISHABLE_KEY"):
            env.pop(k,None)
        if args[0] == "restic":
            for k in list(env):
                if k.startswith("PG"): env.pop(k)
        else:
            for k in list(env):
                if k.startswith(("RESTIC_","RCLONE_")): env.pop(k)
        try:
            result = subprocess.run(args, env=env, stdin=subprocess.DEVNULL,
                                    stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                    timeout=min(limit,self.remaining()), check=True)
            return result.stdout
        except (OSError,subprocess.SubprocessError):
            raise Failure() from None
    def query(self, statement):
        return self.cmd(["psql","-X","-w","-At","-v","ON_ERROR_STOP=1","-c",statement],120).decode().strip()
    def inventory(self):
        try: rows = json.loads(self.query(INVENTORY))
        except (ValueError,TypeError): raise Failure() from None
        require(isinstance(rows,list) and len(rows)<=MAX_OBJECTS,"quota")
        seen=set()
        for row in rows:
            key=(row["bucket_id"],row["name"])
            require(all(isinstance(v,str) and v and "\x00" not in v for v in key) and key not in seen,"local_failure")
            seen.add(key)
            require(str(row["bytes"]).isdigit(),"local_failure")
        return rows
    def request(self, path, headers, data=None):
        # Fixed origin, HTTPS verification enabled by urllib; never follow redirect.
        req=urllib.request.Request(URL+path, data=data, headers=headers)
        return self.opener.open(req, timeout=min(60,self.remaining()))
    def download(self, row, target):
        bucket=quote(row["bucket_id"],safe="")
        segments=row["name"].split("/")
        require(all(part not in ("",".","..") for part in segments),"local_failure")
        name="/".join(quote(part,safe="") for part in segments)
        secret=self.env["AMENFY_STORAGE_SECRET"]
        headers={"apikey":secret}
        if secret.startswith("eyJ"): headers["Authorization"]="Bearer "+secret
        expected=int(row["bytes"]); count=0
        with self.request(f"/storage/v1/object/authenticated/{bucket}/{name}",headers) as response, target.open("xb") as out:
            while True:
                self.remaining()
                chunk=response.read(1024*1024)
                if not chunk: break
                count += len(chunk)
                require(count<=expected,"local_failure")
                out.write(chunk)
        require(count==expected,"local_failure")
        return {"file":target.name,"sha256":sha(target),"bytes":count}
    def snapshots(self):
        rows=json.loads(self.cmd(["restic","snapshots","--tag","amenfy","--json"],120))
        require(isinstance(rows,list),"local_failure")
        return rows
    def verify(self, snapshot=None):
        rows=self.snapshots()
        if snapshot is None:
            require(bool(rows),"configuration")
            snapshot=max(rows,key=lambda x:x["time"])["id"]
        require(isinstance(snapshot,str) and HEX.fullmatch(snapshot) and any(r["id"]==snapshot for r in rows),"local_failure")
        self.cmd(["restic","check","--read-data"],3600)
        return {"state":"succeeded","snapshot":snapshot,"bytes":0,"objects":0}
    def backup(self):
        # Refuse unbounded exports. Source size is a conservative local guard, not billing measurement.
        rows=self.inventory()
        total=int(self.query("select pg_database_size(current_database());"))+sum(int(r["bytes"]) for r in rows)
        require(total<=self.max_source,"quota")
        self.snapshots() # Ensure initialized/reachable before any dump.
        with tempfile.TemporaryDirectory(prefix="amenfy-export-",dir=self.stage) as directory:
            root=Path(directory)
            self.cmd(["pg_dumpall","--roles-only","--no-role-passwords","--no-password","-f",str(root/"roles.sql")])
            self.cmd(["pg_dump","--format=custom","--no-password","-f",str(root/"database.dump")])
            self.cmd(["pg_restore","--list",str(root/"database.dump")],120)
            files=[]
            for i,row in enumerate(rows):
                target=root/f"object-{i:06d}.bin"
                files.append({"object":row,**self.download(row,target)})
            require(self.inventory()==rows,"local_failure")
            manifest={"format":1,"project":REF,"objects":files,"database_sha256":sha(root/"database.dump"),"roles_sha256":sha(root/"roles.sql")}
            (root/"manifest.json").write_text(json.dumps(manifest,ensure_ascii=False),encoding="utf-8")
            size=sum(f.stat().st_size for f in root.iterdir())
            output=self.cmd(["restic","backup","--tag","amenfy","--json",str(root)],3600)
            summary=next((x for x in (json.loads(line) for line in output.splitlines()) if x.get("message_type")=="summary"),{})
            snapshot=summary.get("snapshot_id","")
            require(isinstance(snapshot,str) and HEX.fullmatch(snapshot),"local_failure")
            self.verify(snapshot)
            return {"state":"succeeded","snapshot":snapshot,"bytes":size,"objects":len(rows)}
    def rpc(self, action, **kwargs):
        key=self.env.get("AMENFY_PUBLISHABLE_KEY","")
        token=self.env.get("AMENFY_WORKER_TOKEN","")
        require(key.startswith("sb_publishable_") and HEX.fullmatch(token))
        body={"p_token":token,"p_action":action,**kwargs}
        with self.request("/rest/v1/rpc/amenfy_infra_worker",
                          {"apikey":key,"Content-Type":"application/json"},json.dumps(body).encode()) as response:
            return json.loads(response.read(8192))
    def poll(self):
        job=self.rpc("poll",p_automatic=self.automatic)
        if job is None: return None
        require(isinstance(job,dict) and set(job)=={"id","kind","lease"} and
                all(isinstance(job[k],str) and UUID.fullmatch(job[k]) for k in ("id","lease")) and
                job["kind"] in ("backup","verify"),"local_failure")
        try: result=self.backup() if job["kind"]=="backup" else self.verify()
        except Failure as e: result={"state":"failed","error_code":e.code}
        except Exception: result={"state":"failed","error_code":"local_failure"}
        # A lost response is NOT retried as a new backup; database lease will expire if needed.
        ack=self.rpc("finish",p_job=job["id"],p_lease=job["lease"],p_result=result)
        require(ack=={"ok":True},"local_failure")
        return result

@contextlib.contextmanager
def lock(stage):
    marker=stage/"amenfy-backup.lock"
    try: fd=os.open(marker,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600)
    except FileExistsError: raise Failure("configuration") from None
    os.close(fd)
    try: yield
    finally: marker.unlink(missing_ok=True)

def main():
    parser=argparse.ArgumentParser()
    group=parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--once-local",action="store_true")
    group.add_argument("--verify-local",action="store_true")
    group.add_argument("--poll",action="store_true")
    mode=parser.parse_args()
    os.umask(0o077)
    try:
        agent=Agent()
        with lock(agent.stage):
            result=agent.backup() if mode.once_local else agent.verify() if mode.verify_local else agent.poll()
        print(json.dumps(result or {"state":"idle"}))
        return int(bool(result and result["state"]!="succeeded"))
    except Failure as err:
        print(json.dumps({"state":"failed","error_code":err.code}))
    except Exception:
        print('{"state":"failed","error_code":"local_failure"}')
    return 1

if __name__=="__main__":
    sys.exit(main())
