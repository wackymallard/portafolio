#!/bin/sh
# Ten minutes after a new version's first start: if nothing has decided to keep
# it, not even to go back, start the version before it again. Plain on purpose.
[ "$(od -An -tx1 /proc/device-tree/chosen/bootloader/tryboot 2>/dev/null | tr -d ' \n')" = 00000001 ] || exit 0
[ -e /run/homeradar/settled ] && exit 0
echo "The new version was never confirmed: going back"
systemctl reboot
