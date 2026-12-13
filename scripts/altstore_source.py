"""Writes site/altstore.json, the AltStore/SideStore source, from the GitHub releases.

Run by the Pages workflow on every deploy, so a new release with a Larpify.ipa
appears in AltStore without editing anything by hand.
"""
import json
import os
import pathlib
import urllib.request

REPO = "LarpClient/larpify"
SITE = "https://larpclient.github.io/larpify"
OUT = pathlib.Path(__file__).resolve().parent.parent / "site" / "altstore.json"
# Older .ipa files carried the wrong icon or needed a different iOS version.
OLDEST = (1, 10, 7)
KEEP = 5


def releases():
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "larpify-pages"}
    if os.environ.get("GITHUB_TOKEN"):
        headers["Authorization"] = "Bearer " + os.environ["GITHUB_TOKEN"]
    request = urllib.request.Request(f"https://api.github.com/repos/{REPO}/releases?per_page=30", headers=headers)
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)


def versions():
    found = []
    for release in releases():
        if release["draft"] or release["prerelease"]:
            continue
        version = release["tag_name"].lstrip("v")
        ipa = next((a for a in release["assets"] if a["name"] == "Larpify.ipa"), None)
        if not ipa or tuple(int(p) for p in version.split(".")) < OLDEST:
            continue
        found.append({
            "version": version,
            "date": release["published_at"],
            "localizedDescription": (release.get("body") or "").replace("**", "").replace("## ", "").strip()[:1500],
            "downloadURL": ipa["browser_download_url"],
            "size": ipa["size"],
            "minOSVersion": "16.4",
        })
    found.sort(key=lambda v: tuple(int(p) for p in v["version"].split(".")), reverse=True)
    return found[:KEEP]


def main():
    builds = versions()
    if not builds:
        raise SystemExit("no release with Larpify.ipa found")
    latest = builds[0]
    icon = f"{SITE}/altstore-icon.png"
    app = {
        "name": "Larpify",
        "bundleIdentifier": "app.larpify.desktop",
        "developerName": "LarpClient",
        "subtitle": "Your music. Your rules.",
        "localizedDescription": "Odtwarzacz muzyki: YouTube Music, SoundCloud, Bandcamp i własne pliki w jednej bibliotece. "
                                "A music player for YouTube Music, SoundCloud, Bandcamp and your own files.",
        "iconURL": icon,
        "tintColor": "#b5ff65",
        "screenshots": [],
        "versions": builds,
        "appPermissions": {
            "entitlements": [],
            "privacy": {"NSLocalNetworkUsageDescription": "Larpify connects to your computer to copy your library over Wi-Fi."},
        },
        # Older SideStore builds read these instead of "versions".
        "version": latest["version"],
        "versionDate": latest["date"],
        "versionDescription": latest["localizedDescription"],
        "downloadURL": latest["downloadURL"],
        "size": latest["size"],
    }
    source = {
        "name": "Larpify",
        "identifier": "app.larpify.source",
        "subtitle": "Oficjalne źródło Larpify",
        "iconURL": icon,
        "website": SITE,
        "tintColor": "#b5ff65",
        "apps": [app],
        "news": [],
    }
    OUT.write_text(json.dumps(source, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{OUT.name}: {', '.join(v['version'] for v in builds)}")


if __name__ == "__main__":
    main()
