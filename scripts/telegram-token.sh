#!/bin/bash
# Turns the Telegram alerts on: takes the bot token from the clipboard
# (or asks for it, hidden), saves it in .env.local and in Vercel, and publishes.
# The token is never printed.
set -euo pipefail
cd "$(dirname "$0")/.."

ok() { [[ "$1" =~ ^[0-9]{6,}:[A-Za-z0-9_-]{30,}$ ]]; }

TOKEN="$( (pbpaste 2>/dev/null || true) | tr -d '[:space:]')"
if ! ok "$TOKEN"; then
  printf 'Paste the bot token and press Enter (it stays hidden): '
  read -rs TOKEN
  echo
  TOKEN="$(printf %s "$TOKEN" | tr -d '[:space:]')"
fi
ok "$TOKEN" || { echo "That is not a bot token. Nothing changed."; exit 1; }

# Ask Telegram whose token it is, without putting it on a command line.
NAME="$(printf 'url = "https://api.telegram.org/bot%s/getMe"\n' "$TOKEN" | curl -s -K - \
  | sed -n 's/.*"username":"\([^"]*\)".*/\1/p')"
[ -n "$NAME" ] || { echo "Telegram does not know that token. Nothing changed."; exit 1; }
echo "Bot: @$NAME"

touch .env.local
grep -v '^TELEGRAM_BOT_TOKEN=' .env.local > .env.local.tmp || true
printf 'TELEGRAM_BOT_TOKEN=%s\n' "$TOKEN" >> .env.local.tmp
mv .env.local.tmp .env.local
chmod 600 .env.local
echo "Saved in .env.local"

printf %s "$TOKEN" | npx vercel env add TELEGRAM_BOT_TOKEN production --force --sensitive
echo "Saved in Vercel"

npx vercel --prod --yes
echo "Published. The alerts turn on within 15 minutes."
