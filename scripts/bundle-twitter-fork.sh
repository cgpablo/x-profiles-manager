#!/usr/bin/env bash
# Empaqueta el fork de Control Panel for Twitter dentro de la APK de Android (assets/control-panel-fork).
# Después hay que regenerar la APK (scripts/update-apk.sh) y subir los cambios de assets al repo.
#
# Uso:  scripts/bundle-twitter-fork.sh [<zip-firefox-del-fork | url>]
#   Sin argumento, descarga del último release de FORK_REPO el .zip cuyo nombre contenga "firefox" (o "mv2").
set -euo pipefail

FORK_REPO="${FORK_REPO:-cgpablo/control-panel-for-twitter}"
FORK_ID="control-panel-for-twitter-fork@xprofiles.local"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEST="$ROOT/apps/mobile/android/app/src/main/assets/control-panel-fork"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

SRC="${1:-}"
if [ -z "$SRC" ]; then
  SRC="$(curl -fsSL "https://api.github.com/repos/$FORK_REPO/releases/latest" \
    | python3 -c 'import json,sys; a=[x["browser_download_url"] for x in json.load(sys.stdin)["assets"] if x["name"].endswith(".zip") and ("firefox" in x["name"] or "mv2" in x["name"])]; print(a[0] if a else "")')"
  [ -n "$SRC" ] || { echo "El último release de $FORK_REPO no tiene un .zip de Firefox/MV2"; exit 1; }
fi

case "$SRC" in
  http*) curl -fsSL "$SRC" -o "$TMP/ext.zip" ;;
  *) cp "$SRC" "$TMP/ext.zip" ;;
esac

unzip -q "$TMP/ext.zip" -d "$TMP/ext"
[ -f "$TMP/ext/manifest.json" ] || { echo "El zip no tiene manifest.json en la raíz"; exit 1; }

# El id debe ser distinto del de la extensión oficial para que convivan (solo una activa a la vez)
python3 - "$TMP/ext/manifest.json" "$FORK_ID" <<'PY'
import json, sys
path, fork_id = sys.argv[1], sys.argv[2]
m = json.load(open(path))
m.setdefault("browser_specific_settings", {}).setdefault("gecko", {})["id"] = fork_id
m.pop("applications", None)
json.dump(m, open(path, "w"), indent=2)
PY

rm -rf "$DEST"
mkdir -p "$DEST"
cp -R "$TMP/ext/." "$DEST/"
echo "Fork empaquetado en $DEST (versión $(python3 -c 'import json;print(json.load(open("'"$DEST"'/manifest.json"))["version"])'))"
