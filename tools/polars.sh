#!/bin/sh
# All polars in parallel.
d=$(mktemp -d); for b in laser skiff49 j70 dragon comfortina39 swan60; do node "$(dirname "$0")/polar.ts" $b > $d/$b 2>&1 & done; wait; cat $d/*
