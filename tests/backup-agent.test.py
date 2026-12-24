import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import json

spec=importlib.util.spec_from_file_location("agent",Path(__file__).resolve().parents[1]/"scripts/backup/agent.py")
mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)

class Tests(unittest.TestCase):
    def config(self,path):
        password=path/"pw";password.write_text("fake")
        return {"AMENFY_BACKUP_ENABLED":"yes","AMENFY_ENCRYPTED_STAGING":str(path),
          "AMENFY_STAGING_CONFIRMED_ENCRYPTED":"yes","RESTIC_REPOSITORY":"rclone:amenfy-drive:Amenfy-Backups",
          "RESTIC_PASSWORD_FILE":str(password),"PGHOST":f"db.{mod.REF}.supabase.co","PGUSER":"postgres",
          "PGPORT":"5432","PGDATABASE":"postgres","PGSSLMODE":"verify-full","PGSSLROOTCERT":"fixture",
          "AMENFY_STORAGE_SECRET":"fixture","AMENFY_MAX_SOURCE_BYTES":"100000"}
    def test_config_gate(self):
        with tempfile.TemporaryDirectory() as root:
            env=self.config(Path(root));env["PGHOST"]="other.example"
            with self.assertRaises(mod.Failure): mod.Agent(env)
    def test_quota_before_dump(self):
        with tempfile.TemporaryDirectory() as root:
            a=mod.Agent(self.config(Path(root)))
            with patch.object(a,"inventory",return_value=[]),patch.object(a,"query",return_value="100001"),patch.object(a,"cmd") as cmd:
                with self.assertRaises(mod.Failure) as er:a.backup()
                self.assertEqual(er.exception.code,"quota");cmd.assert_not_called()
    def test_backup_and_drift(self):
        with tempfile.TemporaryDirectory() as root:
            a=mod.Agent(self.config(Path(root)));snapshot="a"*64
            def cmd(args,*unused):
                if "-f" in args:Path(args[args.index("-f")+1]).write_bytes(b"fixture")
                if "backup" in args:return json.dumps({"message_type":"summary","snapshot_id":snapshot}).encode()
                return b""
            with patch.object(a,"inventory",return_value=[]),patch.object(a,"query",return_value="10"),patch.object(a,"cmd",side_effect=cmd),patch.object(a,"snapshots",return_value=[]),patch.object(a,"verify",return_value={"state":"succeeded"}) as verify:
                out=a.backup();self.assertEqual(out["snapshot"],snapshot);self.assertEqual(out["objects"],0);verify.assert_called_once_with(snapshot)
            with patch.object(a,"inventory",side_effect=[[],[{"name":"changed"}]]),patch.object(a,"query",return_value="10"),patch.object(a,"cmd",side_effect=cmd),patch.object(a,"snapshots",return_value=[]),patch.object(a,"verify") as verify:
                with self.assertRaises(mod.Failure):a.backup()
                verify.assert_not_called()
    def test_worker_only_fixed_commands(self):
        with tempfile.TemporaryDirectory() as root:
            a=mod.Agent(self.config(Path(root)))
            with patch.object(a,"rpc",return_value={"id":"0"*36,"kind":"restore-production","lease":"0"*36}), patch.object(a,"backup") as b:
                with self.assertRaises(mod.Failure):a.poll()
                b.assert_not_called()
    def test_lock_and_error_report(self):
        with tempfile.TemporaryDirectory() as root:
            p=Path(root);a=mod.Agent(self.config(p))
            with mod.lock(p):
                with self.assertRaises(mod.Failure):
                    with mod.lock(p):pass
            job={"id":"00000000-0000-0000-0000-000000000001","kind":"backup","lease":"00000000-0000-0000-0000-000000000002"}
            with patch.object(a,"rpc",side_effect=[job,{"ok":True}]) as rpc,patch.object(a,"backup",side_effect=ValueError("untrusted secret")):
                self.assertEqual(a.poll(),{"state":"failed","error_code":"local_failure"})
                self.assertNotIn("secret",str(rpc.call_args))
if __name__=="__main__":unittest.main()
