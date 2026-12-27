#!/usr/bin/env bash
# Tests the feed and the screens on a computer, with no display. Leaves pictures of every screen in build/.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build
json=${ARDUINOJSON:-build/ArduinoJson}
[ -d "$json" ] || git clone -q --depth 1 --branch v7.4.2 https://github.com/bblanchon/ArduinoJson "$json"
node --test test/feed.test.mjs
# The board's compiler is an old one, so this keeps to the same C++.
g++ -std=gnu++11 -Wall -Wextra -Werror -fsanitize=address,undefined -isystem "$json/src" \
  test/screens.cpp firmware/src/{canvas,day,fonts,screens}.cpp -o build/screens
build/screens
