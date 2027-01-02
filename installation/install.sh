#!/bin/sh
main() {
  set -e
  url="https://raw.githubusercontent.com/theusaoftheworld/crate-dig/main/crateDigLoader.js"

  if ! command -v spicetify >/dev/null 2>&1; then
    echo "Spicetify isn't installed. Get it at https://spicetify.app and run this again."
    exit 1
  fi

  dir="$(dirname "$(spicetify -c)")/Extensions"
  mkdir -p "$dir"
  curl -fsSL "$url" -o "$dir/crateDigLoader.js.tmp"
  mv "$dir/crateDigLoader.js.tmp" "$dir/crateDigLoader.js"

  spicetify config extensions crateDig.js- >/dev/null 2>&1 || true
  spicetify config extensions crateDigLoader.js
  spicetify apply
  echo "Crate Dig is installed."
}
main
