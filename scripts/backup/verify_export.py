"""Offline integrity check of a decrypted export, never connects to a database."""
import argparse
import json
from pathlib import Path
import sys
from agent import sha, REF

def verify(root):
    root=Path(root)
    if not root.is_dir() or root.is_symlink(): raise ValueError()
    manifest=json.loads((root/"manifest.json").read_text(encoding="utf-8"))
    if manifest["format"]!=1 or manifest["project"]!=REF: raise ValueError()
    expected={"manifest.json","database.dump","roles.sql"}
    for name, digest in (("database.dump",manifest["database_sha256"]),("roles.sql",manifest["roles_sha256"])):
        f=root/name
        if not f.is_file() or f.is_symlink() or sha(f)!=digest: raise ValueError()
    for i,row in enumerate(manifest["objects"]):
        name=f"object-{i:06d}.bin"
        f=root/name
        if row["file"]!=name or not f.is_file() or f.is_symlink() or f.stat().st_size!=row["bytes"] or sha(f)!=row["sha256"]:raise ValueError()
        expected.add(name)
    if set(p.name for p in root.iterdir())!=expected:raise ValueError()
    return len(manifest["objects"])

if __name__=="__main__":
    parser=argparse.ArgumentParser();parser.add_argument("directory");args=parser.parse_args()
    try:print(json.dumps({"state":"integrity_ok","objects":verify(args.directory),"restore_validated":False}))
    except Exception:print('{"state":"integrity_failed","restore_validated":false}');sys.exit(1)
