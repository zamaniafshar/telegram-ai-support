git fetch origin
git switch main
git reset --hard origin/main

npm install --no-save --no-audit --no-fund prisma@6.19.3
TOKIO_WORKER_THREADS=1 RAYON_NUM_THREADS=1 node ./node_modules/prisma/build/index.js generate

npx prisma generate

npx prisma migrate deploy

## 🚀 1. First-Time Setup & Deployment

Run these steps once when setting up the project on the server:

### Step 1: Clone or Upload Files

```bash
git clone <your-repo-url> app
cd app
```

### Step 2: Configure Environment Variables

Copy and configure `.env`:

```bash
cp .env.example .env
nano .env   # or edit via cPanel File Manager
```

> **Key Shared-Host Settings in `.env`:**
>
> - `NODE_ENV=production`
> - `TELEGRAM_TRANSPORT=webhook`
> - `PUBLIC_BASE_URL=https://yourdomain.com`
> - `RUN_WORKERS_IN_API=true` (runs API and worker in 1 process to save RAM)
> - `SYSTEM_LOG_DB_LEVEL=warn` (prevents database storage bloat)
> - Make sure `MINI_APP_DEV_ADMIN_ID` is **commented out / deleted**!

### Step 3: Install Dependencies

```bash
npm ci
```

### Step 4: Run Database Migrations

```bash
npm run prisma:migrate
```

### Step 5: Initialize Qdrant Collection

Creates and prepares the vector collection in Qdrant:

```bash
npm run qdrant:init
```

### Step 6: Register Telegram Webhooks

Registers your production HTTPS endpoint with Telegram:

```bash
npm run telegram:set-webhooks
```

### Step 7: Build Application

Compiles the TypeScript backend into `dist/` and builds the React Mini App into `web/dist/`:

```bash
npm run build
```

### Step 8: Start the Process

#### Option A: Using PM2 (Recommended)

```bash
pm2 start dist/main.js --name telegram-ai-support --max-memory-restart 300M
pm2 save
pm2 startup
```

#### Option B: Using cPanel "Setup Node.js App"

- **Application root**: `app` (your project directory)
- **Application startup file**: `dist/main.js`
- **Application mode**: `Production`
- Click **Run NPM Install**, then click **Restart**.

---

## 🔄 2. How to Update the Project on Host

Whenever you push new code or want to update the server, run this quick sequence:

```bash
# 1. Fetch latest changes
git pull origin main

# 2. Update dependencies (only if package.json changed)
npm ci

# 3. Regenerate Prisma Client and apply the checked-in MySQL migrations
npm run prisma:generate
npm run prisma:migrate

# 4. Rebuild server and frontend
npm run build

# 5. Restart application
pm2 restart telegram-ai-support
```

### ⚡ One-Liner Update Command

You can run this all at once:

```bash
git pull && npm ci && npm run prisma:generate && npm run prisma:migrate && npm run build && pm2 restart telegram-ai-support
```

_(If using cPanel Node.js selector instead of PM2, click the **Restart** button in cPanel after running the build)._

If saving conversation continuations fails after upgrading, run `npx prisma migrate status` from the app directory. The host database needs `20261204000000_approved_continuations`, which adds the columns used by the editor and conversation worker. Run `npm run prisma:migrate` if it is pending. The system log shows the original failure under the log entry's message and stores the longer text in `errorText` under its details.

---

## 🩺 3. Verification & Health Checks

Verify your deployment is running healthy:

1. **Check process status**:

   ```bash
   pm2 status
   pm2 logs telegram-ai-support --lines 50
   ```

2. **Check HTTP Health endpoints**:

   ```bash
   curl -i http://127.0.0.1:3000/health/live
   curl -i http://127.0.0.1:3000/health/ready
   ```

   Both should return HTTP `200` with `{"ready":true}`.

3. **Check Webhook URL**:
   Test in browser: `https://yourdomain.com/mini-app` (should display the login/dashboard screen).

---

## ⚠️ Important Troubleshooting on Low Resources

- **Out of Memory during `npm run build`**:
  If your host limits RAM during builds, build locally on your computer first (`npm run build`), then upload the compiled `dist/` and `web/dist/` folders to the host.
- **App crashes on startup with `MINI_APP_DEV_ADMIN_ID` error**:
  In `.env`, comment out `MINI_APP_DEV_ADMIN_ID` (it is strictly forbidden in `production`).
- **Telegram updates not arriving**:
  Re-run `npm run telegram:set-webhooks` to ensure Telegram has your exact public HTTPS domain and secret token.

### Recovering the ordered reply migration on MariaDB

If Prisma reports P3018 for `20261204010000_ordered_reply_messages` with syntax error 1064 near `AS JSON`, deploy the corrected migration file to the server first. The original migration can leave the `messages` column in place. The corrected migration reuses it and fills only rows where `messages` is SQL NULL.

From the application directory, using the same database configuration that reported P3018, run:

```bash
npx prisma migrate resolve --rolled-back 20261204010000_ordered_reply_messages
npx prisma migrate deploy
npx prisma migrate status
```

The first command records the failed attempt as rolled back in Prisma's migration history. The second runs the corrected SQL. Confirm that the final command reports the schema is up to date before restarting the application.
