# Deploying Babu Kobe

Main host: **Azure App Service** (Linux, Node 22 LTS, East US) on the B1 plan the sibling entry already uses, paid from the Azure for Students credit. Fallback: **Render** (`render.yaml`).

Why App Service: ConversationRelay needs a public `wss://` endpoint that stays up, the scheduler must be awake to ring callbacks, and `/home` on App Service persists across restarts, so the default JSON store keeps every caller's memory without a database.

Every value in `<angle brackets>` is a placeholder. Never paste real secrets into this file, a commit, or a shared terminal log.

## 0. Before you start

- Azure CLI 2.60+ (`az version`), logged in: `az login`, then `az account set --subscription "<subscription name or id>"`.
- Node 22.9+ locally.
- Pick the app name now: `babukobe-<suffix>` (lowercase letters and digits, globally unique, e.g. `babukobe-rtx`). It becomes `https://babukobe-<suffix>.azurewebsites.net`.

The commands below are for Git Bash or any POSIX shell. In PowerShell, set the variables with `$RG = "rytrix-hackathons"` etc. and use a backtick instead of `\` at line ends.

```bash
RG=rytrix-hackathons
PLAN=rytrix-voice-plan
APP=babukobe-<suffix>
LOCATION=eastus
```

## 1. Plan and web app

The resource group and the B1 plan already exist (created for Chama Line). Check:

```bash
az appservice plan show -g $RG -n $PLAN --query "{sku:sku.name, linux:reserved, location:location}" -o table
```

Only if that fails (the plan does not exist yet):

```bash
az group create -n $RG -l $LOCATION
az appservice plan create -g $RG -n $PLAN --is-linux --sku B1 -l $LOCATION
```

Create the app on the shared plan:

```bash
az webapp list-runtimes --os linux --query "[?contains(@, 'NODE')]" -o tsv   # confirm NODE:22-lts is offered
az webapp create -g $RG -p $PLAN -n $APP --runtime "NODE:22-lts"
```

Two small Node apps fit on one B1 (1.75 GB RAM).

## 2. Settings: WebSockets, Always On, startup, health check, HTTPS

```bash
az webapp config set -g $RG -n $APP \
  --web-sockets-enabled true \
  --always-on true \
  --startup-file "npm start" \
  --min-tls-version 1.2 \
  --ftps-state Disabled

az webapp config set -g $RG -n $APP --generic-configurations '{"healthCheckPath": "/healthz"}'

az webapp update -g $RG -n $APP --https-only true
```

- **WebSockets ON**: `/relay` (ConversationRelay) and `/sim` (the page's simulator) are WebSockets.
- **Always On ON**: without it the app unloads after 20 idle minutes and promised callbacks never ring.
- App Service sets `PORT` (8080) itself and the server listens on `process.env.PORT`. Do not set `WEBSITES_PORT`.

## 3. App settings (environment variables)

Set them in one go. `PUBLIC_URL` must be the exact https origin, no trailing slash. Twilio values come from GO-LIVE.md steps 2–3; until then leave the Twilio lines out and the site runs in simulator mode.

```bash
az webapp config appsettings set -g $RG -n $APP --settings \
  SCM_DO_BUILD_DURING_DEPLOYMENT=false \
  NODE_ENV=production \
  PUBLIC_URL="https://$APP.azurewebsites.net" \
  DATA_FILE=/home/data/kobe.json \
  LLM_MODE=claude \
  LLM_MODEL=claude-opus-5-5 \
  LLM_EFFORT=low \
  LLM_FAST=0 \
  LLM_FIRST_WORD_TIMEOUT_MS=3000 \
  LLM_STALL_TIMEOUT_MS=8000 \
  FILLER_AFTER_MS=650 \
  LOG_LATENCY=0 \
  LLM_DAILY_TURN_CAP=3000 \
  RELAY_EVENTS=speaker-events \
  IDLE_NUDGE_SECONDS=20 \
  IDLE_GOODBYE_SECONDS=25 \
  MAX_CALL_SECONDS=900 \
  MAX_SIM_SESSIONS=16 \
  TRUST_PROXY_HOPS=1 \
  SIM_MAX_PER_IP_PER_HOUR=60 \
  SIM_CLAUDE_PER_IP_PER_HOUR=20 \
  SIM_CLAUDE_CONCURRENT_PER_IP=3 \
  CALL_ME_ALLOWED_PREFIXES="+1,+44,+254" \
  CALL_ME_MAX_PER_HOUR=20 \
  CALL_ME_MAX_PER_IP_PER_HOUR=3 \
  CALLBACK_MAX_PENDING=200 \
  TTS_PROVIDER=ElevenLabs \
  VOICE_EN="<elevenlabs-english-voice-id>" \
  VOICE_SW="<elevenlabs-kiswahili-voice-id>-v4" \
  LANG_EN=en-US \
  LANG_SW=sw-KE \
  STT_PROVIDER=Deepgram \
  SPEECH_MODEL_EN=nova-3-general \
  SPEECH_MODEL_SW=nova-3-general
```

Secrets, set separately so they are not mixed into the long command (and clear your shell history afterwards, or type them in the Portal under **Settings → Environment variables** instead):

```bash
az webapp config appsettings set -g $RG -n $APP --settings \
  ANTHROPIC_API_KEY="<anthropic-api-key>" \
  TWILIO_ACCOUNT_SID="<AC...>" \
  TWILIO_AUTH_TOKEN="<auth-token>" \
  TWILIO_PHONE_NUMBER="<+1XXXXXXXXXX, Babu Kobe's own number>" \
  TWILIO_API_KEY_SID="<SK...>" \
  TWILIO_API_KEY_SECRET="<api-key-secret>" \
  TWILIO_TWIML_APP_SID="<AP...>" \
  TWILIO_VALIDATE_SIGNATURES=1
```

Optional: `DATABASE_URL="<postgres-url>"` switches storage to Postgres; not needed on App Service because `/home` persists. `STT_PROVIDER_SW=Google` if Deepgram does not accept `sw-KE` on the account.

The full list with comments is `.env.example`.

## 4. Build and deploy (zip, no build on the server)

```bash
npm ci
npm run package:azure          # typecheck + bundles + production node_modules -> deploy/babukobe.zip (~15 MB)
az webapp deploy -g $RG -n $APP --src-path deploy/babukobe.zip --type zip
```

The zip holds `dist/`, `public/`, `package.json`, `package-lock.json` and production `node_modules/` (all plain JavaScript, so a zip made on Windows runs on Linux). `SCM_DO_BUILD_DURING_DEPLOYMENT=false` stops App Service from trying to rebuild it. The script refuses to pack a `.env`.

## 5. Check it

```bash
curl -s "https://$APP.azurewebsites.net/healthz"
# {"ok":true,"brain":"claude","storage":"json"}

az webapp log config -g $RG -n $APP --application-logging filesystem --level information
az webapp log tail -g $RG -n $APP      # look for "Babu Kobe is under the baobab" and "twilio: on"
```

Then open `https://$APP.azurewebsites.net` at phone width, press **Call Babu Kobe**, and run GO-LIVE.md step 6.

Redeploy after a change: steps 4 and 5 again. Restart: `az webapp restart -g $RG -n $APP`. Memory survives both (it is in `/home/data/kobe.json`).

## 6. Optional: babukobe.rytrix.co.ke

Not needed for the hackathon (the azurewebsites.net URL works). If wanted:

1. At HostAfrica: CNAME `babukobe` → `babukobe-<suffix>.azurewebsites.net`, and TXT `asuid.babukobe` → the value from `az webapp show -g $RG -n $APP --query customDomainVerificationId -o tsv`.
2. `az webapp config hostname add -g $RG --webapp-name $APP --hostname babukobe.rytrix.co.ke`
3. `az webapp config ssl create -g $RG -n $APP --hostname babukobe.rytrix.co.ke` (free managed certificate), then `az webapp config ssl bind -g $RG -n $APP --certificate-thumbprint <thumbprint> --ssl-type SNI`.
4. Change `PUBLIC_URL` to `https://babukobe.rytrix.co.ke` and update the Twilio number and TwiML App URLs to match.

## Render fallback

Only if Azure is unavailable. `render.yaml` describes one free web service. On the free plan:

- the disk is **ephemeral**: set `DATABASE_URL` (a free Postgres, e.g. Neon) or Kobe forgets everyone on every restart;
- the service **sleeps** after 15 idle minutes, so callbacks cannot ring and the first call waits about 50 s. Set the repository variable `KEEPALIVE_URL` to the Render URL to turn on `.github/workflows/keepalive.yml` (pings `/healthz` every 10 minutes), or use a paid instance during judging.

Steps: Render dashboard → **New → Blueprint** → pick the repo → fill the `sync: false` values → deploy → set `PUBLIC_URL` to the `onrender.com` URL → redeploy.

## Keep-alive workflow

`.github/workflows/keepalive.yml` runs every 10 minutes but does nothing unless the repository variable `KEEPALIVE_URL` is set. Not needed on Azure (Always On).
