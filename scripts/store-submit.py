"""Upload an update and wait for store submission acceptance, not human review."""
import json
import os
import sys
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen


def request(url, headers, data=None):
    try:
        with urlopen(Request(url, data=data, headers=headers), timeout=90) as response:
            if response.status == 202 and response.headers.get("Location"):
                return response.headers["Location"].rstrip("/").split("/")[-1]
            return json.loads(response.read() or b"{}")
    except HTTPError as error:
        # The response body can contain request details. Log only the API error code.
        try:
            body = json.loads(error.read())
            code = body.get("errorCode") or body.get("error")
            if isinstance(code, dict):
                code = code.get("status")
        except (ValueError, AttributeError):
            code = None
        sys.exit(f"HTTP {error.code} at {url.split('?')[0]} ({code or error.reason})")


def chrome(package):
    form = urlencode(dict(grant_type="refresh_token", **{
        key.lower(): os.environ["CHROME_" + key]
        for key in ("CLIENT_ID", "CLIENT_SECRET", "REFRESH_TOKEN")
    })).encode()
    token = request("https://oauth2.googleapis.com/token", {}, form)["access_token"]
    headers = {"Authorization": "Bearer " + token}
    api = "https://chromewebstore.googleapis.com"
    item = "/v2/publishers/{CHROME_PUBLISHER_ID}/items/{CHROME_EXTENSION_ID}".format(**os.environ)
    state = request(api + "/upload" + item + ":upload",
                    {**headers, "Content-Type": "application/zip"}, package)["uploadState"]
    for _ in range(60):
        if state in ("SUCCEEDED", "UPLOAD_SUCCESS"):
            break
        if state not in ("IN_PROGRESS", "UPLOAD_IN_PROGRESS"):
            sys.exit(f"Chrome upload failed: {state}")
        time.sleep(10)
        state = request(api + item + ":fetchStatus", headers)["lastAsyncUploadState"]
    else:
        sys.exit("Chrome upload timeout")
    result = request(api + item + ":publish", {**headers, "Content-Type": "application/json"},
                     b'{"publishType":"DEFAULT_PUBLISH","skipReview":false}')
    print("Chrome submission accepted", result.get("state", ""))


def edge(package):
    api = ("https://api.addons.microsoftedge.microsoft.com/v1/products/"
           + quote(os.environ["EDGE_PRODUCT_ID"], safe="") + "/submissions")
    headers = {"Authorization": "ApiKey " + os.environ["EDGE_API_KEY"],
               "X-ClientID": os.environ["EDGE_CLIENT_ID"]}
    for url, mime, data in [(api + "/draft/package", "application/zip", package),
                            (api, "application/json", b'{"notes":"Xiaoheihe Plus update"}')]:
        operation = request(url, {**headers, "Content-Type": mime}, data)
        if not isinstance(operation, str) or not operation:
            sys.exit("Edge did not return an operation ID")
        for _ in range(60):
            time.sleep(10)
            result = request(url + "/operations/" + quote(operation, safe=""), headers)
            if result["status"] == "Succeeded":
                break
            if result["status"] != "InProgress":
                sys.exit(f"Edge operation failed: {result.get('errorCode')}")
        else:
            sys.exit("Edge operation timeout")
    print("Edge submission accepted")


if __name__ == "__main__":
    store, archive = sys.argv[1:]
    {"chrome": chrome, "edge": edge}[store](Path(archive).read_bytes())
