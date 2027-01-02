# Waddle

[![CI](https://github.com/Fraai/Waddle/actions/workflows/ci.yml/badge.svg)](https://github.com/Fraai/Waddle/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-f6a80a)](LICENSE)

[![Waddle in 20 seconds: ask Claude for a reminder, check tasks off, see your stats](docs/brag.gif)](docs/brag.mp4)

<sub>▶ <a href="docs/brag.mp4">Watch with sound</a> (20s)</sub>

**[Try it with Claude](#try-it-with-claude)** · **[Features](#features)** · **[How it works](#how-it-works)** · **[Deploy your own](#deploying-your-own-instance)** · **[Commands](#commands)**

A self-hosted Todoist alternative that talks to Claude natively: task management as an MCP server, not just a web app. Built by [Fraai Agency](https://fraai.agency), a web studio in Flanders, and used daily by the team in production since it shipped.

![Statistics page: streaks, a GitHub-style activity heatmap, and day/hour breakdowns](docs/screenshot.png)

Astro SSR on Cloudflare Workers, D1 for storage, GitHub OAuth (with optional Google/Microsoft providers) restricted to one domain of your choosing (no forking required, see below). Runs comfortably on Cloudflare's free tier for a small team, so self-hosting costs $0 where a per-seat SaaS plan doesn't.

## Try it with Claude

Connect Waddle as an MCP server, then just ask. Click one to see what happens:

<details>
<summary>💬 "What's due today?"</summary>

Claude calls `list_today` and gets your overdue and due-today tasks.
</details>

<details>
<summary>💬 "Remind me to send the invoice on Friday at 9."</summary>

Claude calls `create_task` with a due date and time. With notifications on, you get a push at that moment, even with the app closed.
</details>

<details>
<summary>💬 "Set up a project for the office move."</summary>

Claude calls `create_project`, then `create_section` and `create_task` to fill it in.
</details>

<details>
<summary>⚙️ Connect it (claude.ai, Claude Code or Desktop)</summary>

In claude.ai, add a custom connector with `https://<your-domain>/api/mcp` as its URL, then sign in and click Allow (needs the `OAUTH_KV` namespace from the setup steps). For Claude Code or Desktop with a fixed token instead: set the `MCP_TOKEN` and `MCP_USER_EMAIL` secrets, sign in once in the browser, then add:

```json
{
  "mcpServers": {
    "todo": {
      "url": "https://<your-domain>/api/mcp",
      "headers": { "Authorization": "Bearer <MCP_TOKEN>" }
    }
  }
}
```
</details>

## Why this instead of Todoist/Things/Linear's task view

- **It's an MCP server first.** `/api/mcp` exposes the same tasks to Claude Code, Claude Desktop, or a custom connector, which can list, create, edit, and complete them. Ask Claude what's due today, or have it file a task mid-conversation, without switching apps. No other open-source todo app does this natively.
- **You own the data.** Cloudflare D1 in your own account, not a third party's database.
- **It's not a toy.** Recurring tasks, real Web Push notifications (works with the app fully closed), drag-and-drop, subtasks, and a statistics page with a GitHub-style completion heatmap. These are the things a team actually asks for after a week of daily use, not launch-day extras.

## Features

<details>
<summary><b>🤖 Claude and MCP</b></summary>

- **MCP server, not just a web UI.** `/api/mcp` gives Claude (Code, Desktop, or a custom connector) tools to list, create, edit, and complete your tasks — ask what's due today or file one mid-conversation, no app-switching. See `CLAUDE.md` for the tool list and setup.
</details>

<details>
<summary><b>✅ Planning your work</b></summary>

- **Today / Upcoming / Week views.** Overdue and due-today tasks, a rolling agenda grouped by date, and a 7-day board you can drag tasks across.
- **Projects**, personal to each user and marked private or work (filterable from the sidebar), with a colour you can set per project and a readable URL (`/app/projects/fitness`, not `/app/projects/7`). Every user gets an un-renameable, un-deletable Inbox on first login.
- **Favorites and one level of nesting.** Star a project to also show it in a "Favorites" section above the main list; group related projects under a parent (one level deep, no grandchildren). Edit everything about a project, including its parent, from a single modal.
- **Sections, subtasks, descriptions, links, recurring tasks.** Sections group tasks within a project (drag to reorder); tasks can have subtasks, a free-text description, a link, and a repeat rule, all editable from a detail modal.
</details>

<details>
<summary><b>🔔 Notifications, stats and apps</b></summary>

- **Push notifications.** A task with a due date and time sends a real Web Push notification, even with the app closed.
- **Statistics**: completion streaks, a GitHub-style activity heatmap, and breakdowns by project, priority, day, and hour.
- **Installable.** Has a manifest and icons, so it can be added to your home screen (iPhone/iPad) or dock (Mac) as a standalone app.
</details>

<details>
<summary><b>⚙️ Accessibility and configuration</b></summary>

- **Keyboard-accessible, not just drag-and-drop.** Reordering projects, favorites, tasks, and sections all have a "move up"/"move down" button alongside the drag handle, sidebar navigation has proper landmarks, and there's a skip-to-content link.
- **Timezone and date format are config, not code.** Defaults are Belgian (`Europe/Brussels`, `en-GB`); running it somewhere else is one env var, not a fork.
</details>

## How it works

```mermaid
flowchart LR
    B[Browser / installed app] --> W[Cloudflare Worker<br>Astro SSR]
    C[Claude] -- MCP --> W
    W --> D[(D1 database)]
    W -- sign in --> O[GitHub OAuth<br/>Google / Microsoft optional]
    T[Cron, every 5 min] --> W
    W -- Web Push --> B
```

## Deploying your own instance

> [!TIP]
> Open one step at a time and work down the list.

No prior Cloudflare experience needed: every piece is explained as you hit it. About 15-20 minutes, almost all of it waiting on web forms, not code.

**What you'll need**, all free:
- A [Cloudflare account](https://dash.cloudflare.com/sign-up). This is where the app actually runs (Cloudflare Workers is their serverless hosting; think "Vercel/Netlify, but also gives you a free database").
- A [GitHub](https://github.com) account, used to create the OAuth App for browser sign-in. Google Cloud and Azure accounts are only needed if you opt into those optional providers.
- Node.js 22+ installed locally.

### 1. Get the code and log in to Cloudflare

<details>
<summary>Show steps</summary>

```bash
git clone <this-repo-url>
cd <cloned-directory>   # whatever git named the folder it just created
npm install
npx wrangler login   # opens your browser to connect this CLI to your Cloudflare account
```
`wrangler` is Cloudflare's command-line tool for deploying and configuring Workers. It's already installed as part of `npm install`, so there's nothing extra to set up.

</details>

### 2. Create your own database

<details>
<summary>Show steps</summary>

This app needs one required Cloudflare resource under your own account (also free), plus an optional KV namespace for MCP sign-in. Start from the example config, then create them:

```bash
cp wrangler.example.toml wrangler.toml
npx wrangler d1 create todo-app
npx wrangler kv namespace create OAUTH_KV   # optional: sign-in for MCP clients
```

- **D1** is Cloudflare's hosted SQL database (think "free hosted SQLite"). Every project and task lives here.
- **KV** is a simple key-value store: `OAUTH_KV` holds the sign-ins of MCP clients. Skip it by deleting its block from `wrangler.toml`; browser login uses signed JWT cookies and needs no KV.

Each command prints a block of TOML like this. Copy the `database_id` (from the first command) and the optional `id` (from the KV command) into `wrangler.toml`, replacing the placeholders on those same lines:

```toml
database_id = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"   # from `wrangler d1 create`
id = "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"                # from `wrangler kv namespace create`
```

Also change `name` at the top of `wrangler.toml` to whatever you want your Worker called. There's no custom domain configured, on purpose: `npm run deploy` gives your Worker a free URL like `todo-app.<your-subdomain>.workers.dev` the moment you deploy, which is good enough to actually use. Want a real domain instead? Set it via an environment variable at deploy time, not in the file: `WORKER_DOMAIN=your-domain.com npm run deploy`.

</details>

### 3. Set up sign-in

<details>
<summary>Show steps</summary>

GitHub OAuth is required for browser sign-in in the GitHub-only deployment. Google and Microsoft are optional additional providers and are omitted unless you configure them. Use your actual `workers.dev` URL from step 2 wherever you see `<your-app>`.

**GitHub (required)**: in GitHub → Settings → Developer settings → OAuth Apps → New OAuth App, set the Homepage URL to `https://<your-domain>` and the Authorization callback URL to `https://<your-domain>/api/auth/callback/github`. The callback path is `/api/auth/callback/github`, i.e. `${origin}/api/auth/callback/github` relative to the deployment origin.

**Google (optional, omitted for this deployment)**: in [Google Cloud Console](https://console.cloud.google.com/apis/credentials), create a project if you don't have one, then **Create Credentials → OAuth client ID → Application type: Web application**. Add these under "Authorized redirect URIs":
- `https://<your-app>.<your-subdomain>.workers.dev/api/auth/callback`
- `http://localhost:4321/api/auth/callback`

**Microsoft** (optional): in the Azure Portal → Entra ID → App registrations → New registration, add a Web redirect URI: `https://<your-app>.<your-subdomain>.workers.dev/api/auth/callback/microsoft`. Also set `AUTH_MICROSOFT_TENANT` to your own tenant ID (the "Directory (tenant) ID" on the app registration); without it the Microsoft button stays off.

Each configured provider gives you a client ID and client secret, needed in the next step.

</details>

### 4. Configure secrets

<details>
<summary>Show steps</summary>

Copy `.env.example` to `.dev.vars` and fill in the required GitHub-only values: a random 32+ character string for `JWT_SECRET`, the exact email addresses allowed to sign in (comma-separated) for `ALLOWED_EMAILS` (this is the server-side gate for every provider; missing or empty fails closed), and the GitHub client ID/secret from step 3 as `AUTH_GITHUB_ID` and `AUTH_GITHUB_SECRET`. Google credentials are not required for this deployment and are omitted from `.env.example`; optional Google/Microsoft values are commented out if you want to enable them later. See the comments in that file and `CLAUDE.md` for what everything else does; most of it is optional.

`.dev.vars` only covers your local machine. For the live deployment, push each one individually. This prompts you to paste the value; it doesn't take it as a command argument:
```bash
npx wrangler secret put JWT_SECRET
npx wrangler secret put ALLOWED_EMAILS
npx wrangler secret put AUTH_GITHUB_ID
npx wrangler secret put AUTH_GITHUB_SECRET
# Optional, only if you enable Google and/or Microsoft sign-in:
# npx wrangler secret put AUTH_GOOGLE_ID
# npx wrangler secret put AUTH_GOOGLE_SECRET
# npx wrangler secret put AUTH_MICROSOFT_ID
# npx wrangler secret put AUTH_MICROSOFT_SECRET
# npx wrangler secret put AUTH_MICROSOFT_TENANT
```

</details>

### 5. Run it

<details>
<summary>Show steps</summary>

```bash
npm run db:migrate:local
npm run dev
```
Open `http://localhost:4321` and sign in. When you're ready to put it online for real:
```bash
npm run db:migrate:remote   # applies the database schema to your live D1 database
npm run deploy              # builds and deploys the Worker
```
Wrangler prints your live URL when this finishes.

</details>

## Commands

```bash
npm run dev               # Astro dev server on http://localhost:4321
npm run build              # Production build
npm test                   # Vitest unit + DB tests (local D1, no Cloudflare account needed)
npm run test:e2e           # Browser tests of every page (Playwright + axe)
npx wrangler dev            # Preview against a Cloudflare Worker runtime locally
npm run deploy             # Build and deploy to Cloudflare
npm run db:migrate:local   # Apply migrations to the local D1 database
npm run db:migrate:remote  # Apply migrations to production
```

See `CLAUDE.md` for architecture, the full list of required secrets, and the MCP tool reference.

## Why "Waddle"

Getting your ducks in a row is the whole point of a task list. The name's the idiom, the pace is the point: steady, one task at a time, rather than everything at once.

## License

MIT, see [LICENSE](LICENSE).

---

Built by [Fraai Agency](https://fraai.agency). We build and host Astro sites for clients in Flanders; this is one of our own internal tools, open-sourced as-is.
