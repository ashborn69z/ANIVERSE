#!/usr/bin/env bash
# Publishes this local ANIVERSE repository to GitHub using the GitHub CLI.
# Usage:
#   ./PUBLISH_TO_GITHUB.sh [repo-name] [--private]
# Examples:
#   ./PUBLISH_TO_GITHUB.sh
#   ./PUBLISH_TO_GITHUB.sh ANIVERSE
#   ./PUBLISH_TO_GITHUB.sh my-aniverse --private
set -euo pipefail

cd "$(dirname "$0")"

REPO_NAME="${1:-ANIVERSE}"
VISIBILITY_FLAG="--public"
if [[ "${2:-}" == "--private" ]]; then
  VISIBILITY_FLAG="--private"
elif [[ -n "${2:-}" ]]; then
  echo "Unsupported second argument: $2 (expected --private)" >&2
  exit 2
fi

if ! command -v gh >/dev/null 2>&1; then
  echo "GitHub CLI (gh) is not installed or not on PATH." >&2
  echo "Install it from https://cli.github.com/ or use the ZIP upload instead." >&2
  exit 1
fi

if ! gh auth status >/dev/null 2>&1; then
  echo "GitHub CLI is not authenticated. Run: gh auth login" >&2
  exit 1
fi

# Support running from the exported ZIP (which contains no .git directory).
if [[ ! -d .git ]]; then
  echo "Initializing a local Git repository for this exported copy..."
  git init -b main >/dev/null
  if ! git config user.email >/dev/null; then
    git config user.email "aniverse@users.noreply.github.com"
  fi
  if ! git config user.name >/dev/null; then
    git config user.name "ANIVERSE Maintainer"
  fi
  git add .
  git commit -m "ANIVERSE initial release" >/dev/null
fi

if git remote get-url origin >/dev/null 2>&1; then
  echo "Remote 'origin' already exists; pushing current branch instead of creating a repository."
  echo "Existing remote: $(git remote get-url origin)"
else
  echo "Creating GitHub repository '$REPO_NAME' and pushing..."
  # shellcheck disable=SC2086
  gh repo create "$REPO_NAME" $VISIBILITY_FLAG --source=. --remote=origin
fi

git push -u origin main

REPO_URL="$(gh repo view --json url -q .url)"
echo
echo "ANIVERSE pushed to: $REPO_URL"
echo "Final GitHub settings step:"
echo "  1. Open $REPO_URL/settings/pages"
echo "  2. Under 'Build and deployment', choose 'GitHub Actions'"
echo "  3. Push to main or run the 'Deploy ANIVERSE to GitHub Pages' workflow"
echo "Your site URL will then be shown on the repository home page / Pages settings."
