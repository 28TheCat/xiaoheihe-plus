import hashlib
import json
import sys
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parent.parent
out = root / "output" / "firefox"
out.mkdir(parents=True, exist_ok=True)
repo = "https://github.com/28TheCat/xiaoheihe-plus"
addon = "xiaoheihe-plus@28thecat.github.io"
manifest = json.loads((root / "manifest.json").read_text("utf8"))
version = manifest["version"]
name = f"xiaoheihe-plus-{version}"
manifest["browser_specific_settings"] = {"gecko": {
    "id": addon,
    "strict_min_version": "142.0",
    "update_url": f"{repo}/releases/download/firefox-updates/updates.json",
    "data_collection_permissions": {"required": ["none"]},
}}

if len(sys.argv) == 1:
    files = {"popup.html", "popup.js", "popup.css", *manifest["icons"].values()}
    for script in manifest["content_scripts"]:
        files.update(script.get("js", []))
        files.update(script.get("css", []))
    with ZipFile(out / f"{name}-unsigned.zip", "w", ZIP_DEFLATED) as package:
        package.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))
        for file in sorted(files):
            package.write(root / file, file)
else:
    signed = Path(sys.argv[1])
    with ZipFile(signed) as package:
        if json.loads(package.read("manifest.json")) != manifest or "META-INF/mozilla.rsa" not in package.namelist():
            raise SystemExit("Unexpected XPI manifest or missing Mozilla signature file")
    data = signed.read_bytes()
    (out / f"{name}.xpi").write_bytes(data)
    update = {"version": version, "update_link": f"{repo}/releases/download/v{version}/{name}.xpi",
              "update_hash": "sha256:" + hashlib.sha256(data).hexdigest()}
    (out / "updates.json").write_text(json.dumps({"addons": {addon: {"updates": [update]}}}, indent=2), "utf8")
