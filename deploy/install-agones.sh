#!/usr/bin/env bash
# Install or upgrade Agones in the current kubectl context (one game region), then apply the
# region's fleet. The release pipeline runs this per region after Terraform:
#   deploy/install-agones.sh eu-west
set -euo pipefail
region="${1:?usage: install-agones.sh <region>}"
version="${AGONES_VERSION:-1.44.0}"
here="$(cd "$(dirname "$0")" && pwd)"

helm repo add agones https://agones.dev/chart/stable >/dev/null
helm repo update agones >/dev/null
helm upgrade --install agones agones/agones \
  --version "$version" --namespace agones-system --create-namespace \
  --set 'gameservers.namespaces={spectrum}' \
  --set agones.allocator.install=true \
  --wait
kubectl create namespace spectrum --dry-run=client -o yaml | kubectl apply -f -
# The fleet key secret (spectrum-game) is created by the pipeline from its secret store.
kubectl apply -k "$here/k8s/regions/$region"
