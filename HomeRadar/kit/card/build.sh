#!/usr/bin/env bash
# Builds the kit's memory card.
#
#   kit/card/build.sh 1.0.0 [https://where.updates/live/]
#
# Runs on 64-bit Linux: Ubuntu, Debian or Raspberry Pi OS. Needs Node.js 22+, pnpm, and
# what rpi-image-gen's install_deps.sh installs.
#
# Makes, in kit/card/out:
#   homeradar-card-<version>.img.xz  to write to a memory card
#   update-parts/                    for pack-update.py
#   packages.txt                     every package on the card, with its version
set -euo pipefail

VERSION=${1:?Which version? For example: kit/card/build.sh 1.0.0}
UPDATES=${2:-}
[[ $VERSION =~ ^[0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5}$ ]] || { echo "A version looks like 1.2.0" >&2; exit 1; }
[[ -z $UPDATES || $UPDATES == https://* ]] || { echo "The updates' address has to start with https://" >&2; exit 1; }

# Exactly these, so a card built twice has the same tools and the same Node.js.
GENERATOR=42aff1e6fc044f80e07d2666e162bbf9170bf5b2
NODE=v26.15.1
NODE_SHA256=47740c479c839dec174bfffccda8207540211c4d33031759fa168472f2fa6420

CARD=$(cd "$(dirname "$0")" && pwd)
APP=$(cd "$CARD/../.." && pwd)
WORK=${CARD_WORK:-$CARD/work}
STAGE=$WORK/stage
OUT=$CARD/out
mkdir -p "$WORK" "$OUT"

if [[ ! -x $WORK/generator-$GENERATOR/rpi-image-gen ]]; then
  mkdir -p "$WORK/generator-$GENERATOR"
  curl -fsSL "https://codeload.github.com/raspberrypi/rpi-image-gen/tar.gz/$GENERATOR" | tar -xz --strip-components 1 -C "$WORK/generator-$GENERATOR"
fi
NODE_FILE=$WORK/node-$NODE-linux-arm64.tar.xz
[[ -f $NODE_FILE ]] || curl -fsSL -o "$NODE_FILE" "https://nodejs.org/dist/$NODE/node-$NODE-linux-arm64.tar.xz"
echo "$NODE_SHA256  $NODE_FILE" | sha256sum --check --quiet

(cd "$APP" && pnpm install --frozen-lockfile && pnpm addon)

LIB=$STAGE/usr/lib/homeradar
rm -rf "$STAGE"
mkdir -p "$LIB" "$STAGE/etc/homeradar" "$STAGE/usr/share/doc/homeradar"
cp -r "$APP/apps/bridge/addon/app" "$LIB/bridge"
cp "$APP/apps/bridge/scripts/phone-key.py" "$APP/apps/bridge/scripts/box-wifi.py" "$LIB/"
tar -xJf "$NODE_FILE" -C "$LIB" --strip-components 2 "node-$NODE-linux-arm64/bin/node"
tar -xJf "$NODE_FILE" -O "node-$NODE-linux-arm64/LICENSE" > "$STAGE/usr/share/doc/homeradar/node-LICENSE"
# The room boxes' newest program, if make-box.py pack has made one.
mkdir -p "$LIB/box-program"
[[ ! -d $APP/box-program ]] || cp "$APP"/box-program/* "$LIB/box-program/"
printf '{"version":"%s","updates":"%s"}\n' "$VERSION" "$UPDATES" > "$STAGE/etc/homeradar/card.json"
if [[ -f $CARD/update-key.pem ]]; then
  cp "$CARD/update-key.pem" "$STAGE/etc/homeradar/update-key.pem"
else
  echo "No kit/card/update-key.pem: this card can't be updated later (see pack-update.py)." >&2
fi
chmod -R u=rwX,go=rX "$STAGE"

cd "$WORK/generator-$GENERATOR"
./rpi-image-gen build -S "$CARD" -c homeradar-card.yaml -B "$WORK/build" -- \
  IGconf_homeradar_stage="$STAGE" IGconf_artefact_version="$VERSION" IGconf_image_compression=none IGconf_sbom_enable=n

IMAGE=$WORK/build/image-homeradar-card-$VERSION
rm -rf "$OUT/update-parts"
mkdir -p "$OUT/update-parts"
cp --sparse=always "$IMAGE/boot.vfat" "$OUT/update-parts/boot.img"
cp --sparse=always "$IMAGE/system.erofs" "$OUT/update-parts/system.img"
cp "$STAGE/etc/homeradar/card.json" "$OUT/update-parts/card.json"
find "$WORK/build" -name manifest -type f -exec cp {} "$OUT/packages.txt" \;
xz -T0 -4 -c "$IMAGE/homeradar-card.img" > "$OUT/homeradar-card-$VERSION.img.xz"
(cd "$OUT" && sha256sum "homeradar-card-$VERSION.img.xz" > "homeradar-card-$VERSION.img.xz.sha256" && ls -lh .)
