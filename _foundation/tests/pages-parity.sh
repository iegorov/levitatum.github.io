#!/usr/bin/env bash
set -euo pipefail

# Same image and inputs as the legacy Pages build of f796a13.
image=ghcr.io/actions/jekyll-build-pages@sha256:6791ebfd912185ed59bfb5fb102664fa872496b79f87ff8b9cfba292a7345041
base=$(git rev-parse --verify "${1:?base revision}^{commit}")
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT

build() {
    local revision=$1 dir=$2
    mkdir "$dir"
    git archive "$revision" | tar -x -C "$dir"
    # Hold revision metadata constant so only source changes affect the comparison.
    docker run --rm --network none --dns 127.0.0.1 --user "$(id -u):$(id -g)" -v "$dir:/github/workspace" -w /github/workspace \
        -e GITHUB_WORKSPACE=/github/workspace -e GITHUB_REPOSITORY=iegorov/levitatum.github.io \
        -e GITHUB_API_URL=https://api.github.com -e INPUT_BUILD_REVISION="$base" \
        -e INPUT_SOURCE=. -e INPUT_DESTINATION=./_site -e INPUT_FUTURE=false \
        -e INPUT_VERBOSE=true "$image"
    (
        cd "$dir/_site"
        test -s index.html
        test -s assets/img/moy-mir.jpg
        test ! -e _foundation
        test ! -e .github
        find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum > "$dir.sha256"
    )
}

echo "Comparing $base and $(git rev-parse HEAD)"
build "$base" "$tmp/base"
build HEAD "$tmp/candidate"
diff -u "$tmp/base.sha256" "$tmp/candidate.sha256"
wc -l < "$tmp/candidate.sha256"
sha256sum < "$tmp/candidate.sha256"
