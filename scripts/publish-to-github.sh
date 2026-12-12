#!/usr/bin/env bash
set -euo pipefail

BRANCH="${1:-main}"
COMMIT_MSG="${2:-chore: publish MARUTHAM update ($(date -u +%Y-%m-%dT%H:%M:%SZ))}"

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "Error: Not inside a Git repository. Run 'git init' and add your GitHub remote first."
  exit 1
fi

if ! git remote get-url origin >/dev/null 2>&1; then
  echo "Error: No 'origin' remote configured."
  echo "Run: git remote add origin https://github.com/<YOUR_USERNAME>/<YOUR_REPO>.git"
  exit 1
fi

echo "1/4 Running TypeScript quality gate (npm run lint)..."
npm run lint

echo "2/4 Verifying production Vite PWA build (npm run build)..."
npm run build

echo "3/4 Staging safe workspace files (excluding secrets & build outputs)..."
git add -A

# Security guard: ensure private .env files are never accidentally staged
if git diff --cached --name-only | grep -qE '(^|/)\.env($|\.)' && ! git diff --cached --name-only | grep -qE '\.env\.example$'; then
  echo "Security abort: .env file detected in staged changes! Remove it from git index before pushing."
  exit 1
fi

if git diff --cached --quiet; then
  echo "No new file changes to commit. Pushing existing commits on branch '$BRANCH'..."
else
  git commit -m "$COMMIT_MSG"
fi

echo "4/4 Pushing to origin/$BRANCH to trigger automatic GitHub Pages deployment..."
git push -u origin "$BRANCH"
echo "Done! Check GitHub -> Actions tab for live deployment status."
