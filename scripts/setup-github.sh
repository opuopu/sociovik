#!/usr/bin/env bash
# Run once per repo: saves the deploy secrets and variables in GitHub with the gh CLI.
# Values come from the arguments and are never written to the repo.
#
#   bash scripts/setup-github.sh --host 203.0.113.10
#   bash scripts/setup-github.sh --host 203.0.113.10 \
#     --supabase-url https://<ref>.supabase.co --supabase-anon-key <anon key>
#
# Options: --host <ip or name> (required)   --user <ssh user> (default: deploy)
#          --key <private key file> (default: ~/.ssh/ci_deploy)
#          --port <ssh port>
#          --supabase-url <url>  --supabase-anon-key <public anon key>
#          --razorpay-key-id <public key id>  --payments-enabled <true|false>
#          --repo <owner/name> (default: this repo)
set -euo pipefail
host="" user="deploy" key="$HOME/.ssh/ci_deploy" port="" repo=""
supabase_url="" anon_key="" razorpay_key_id="" payments_enabled=""
while [ $# -gt 0 ]; do
  [ $# -ge 2 ] || { echo "Missing value for $1" >&2; exit 1; }
  case "$1" in
    --host) host="$2" ;;
    --user) user="$2" ;;
    --key) key="$2" ;;
    --port) port="$2" ;;
    --supabase-url) supabase_url="$2" ;;
    --supabase-anon-key) anon_key="$2" ;;
    --razorpay-key-id) razorpay_key_id="$2" ;;
    --payments-enabled) payments_enabled="$2" ;;
    --repo) repo="$2" ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
  shift 2
done
[ -n "$host" ] || { echo "--host is required" >&2; exit 1; }
[ -f "$key" ] || { echo "Key file not found: $key" >&2; exit 1; }
repo="${repo:-$(gh repo view --json nameWithOwner -q .nameWithOwner)}"

gh secret set VPS_HOST -R "$repo" --body "$host"
gh secret set VPS_USER -R "$repo" --body "$user"
gh secret set VPS_SSH_KEY -R "$repo" < "$key"
if [ -n "$port" ]; then gh secret set VPS_PORT -R "$repo" --body "$port"; fi
if [ -n "$supabase_url" ]; then gh variable set NEXT_PUBLIC_SUPABASE_URL -R "$repo" --body "$supabase_url"; fi
if [ -n "$anon_key" ]; then gh variable set NEXT_PUBLIC_SUPABASE_ANON_KEY -R "$repo" --body "$anon_key"; fi
if [ -n "$razorpay_key_id" ]; then gh variable set NEXT_PUBLIC_RAZORPAY_KEY_ID -R "$repo" --body "$razorpay_key_id"; fi
if [ -n "$payments_enabled" ]; then gh variable set NEXT_PUBLIC_PAYMENTS_ENABLED -R "$repo" --body "$payments_enabled"; fi
echo "Done: $repo"
