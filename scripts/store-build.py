"""Build store packages without including repository files or self-hosted updates."""
import json
import os
import re
import sys
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
manifest = json.loads((root / "manifest.json").read_text("utf-8"))
version = manifest["version"]
if len(sys.argv) > 1:
    version += "." + sys.argv[1]
if not re.fullmatch(r"(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){2,3}", version) or any(
    int(part) > 65535 for part in version.split(".")
):
    sys.exit("Expected a three-part manifest version and optional build number <= 65535")
manifest["version"] = version
files = {"popup.html", "popup.css", "popup.js", *manifest["icons"].values()}
for script in manifest["content_scripts"]:
    files.update(script.get("js", []))
    files.update(script.get("css", []))

for store in ("chrome", "edge", "firefox"):
    item = manifest.copy()
    if store == "firefox":
        item["browser_specific_settings"] = {"gecko": {
            "id": os.getenv("FIREFOX_ADDON_ID") or "xiaoheihe-plus@28thecat.github.io",
            "strict_min_version": "142.0",
            "data_collection_permissions": {"required": ["none"]},
        }}
    directory = root / "output" / "stores" / store
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / f"xiaoheihe-plus-{store}-{version}.zip"
    with ZipFile(path, "w", ZIP_DEFLATED) as package:
        package.writestr("manifest.json", json.dumps(item, ensure_ascii=False, indent=2))
        for file in sorted(files):
            package.write(root / file, file)
    print(path.name)
