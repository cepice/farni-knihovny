#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")/.."
project_dir=$(pwd)
output=${1:-"$project_dir/farni-knihovna-wordpress.zip"}
case "$output" in
    /*) ;;
    *) output="$project_dir/$output" ;;
esac
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir -p "$stage/moje-knihovna"
cp wordpress/moje-knihovna/moje-knihovna.php "$stage/moje-knihovna/"
if [ -d wordpress/moje-knihovna/assets ]; then
    cp -R wordpress/moje-knihovna/assets "$stage/moje-knihovna/"
fi
(cd "$stage" && zip -q -r farni-knihovna-wordpress.zip moje-knihovna)
mv "$stage/farni-knihovna-wordpress.zip" "$output"
