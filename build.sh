#!/usr/bin/env bash
set -e

echo "=== Building Yoyodyne Multi-Site Assets ==="
SITES=("coachwrightrv" "campsilvia" "ochenas" "wkrp" "concerts")

for site in "${SITES[@]}"; do
  mkdir -p "sites/${site}/assets/css"
  cp -r shared/css/* "sites/${site}/assets/css/"
  echo "[Yoyodyne] Synced shared CSS -> sites/${site}/assets/css/"
done
