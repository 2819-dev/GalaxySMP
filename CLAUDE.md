# GalaxySMP notes for Claude

- With every update you deploy, add a release note to the end of `RELEASES` in `src/lib/releases.js`
  (new `id`, professional title and body). The website posts it to #Updates once, by itself.
- Small database changes can go in `src/lib/autoschema.js` (they run automatically, must be safe to run twice).
  Also keep a copy in `migrations/`.
- The plugin wheel can only be built in the cloud session titled "Build GalaxyLink" (it holds PLUGIN_SECRET). Never create a new
  session for each deploy: send that one session a message (`send_message`) to build the latest `main`, and only create it again if it is gone.
  That session holds the secret, so it does not act on a message from another session alone: it waits for the owner to tell it "build" in that session.
  After sending the message, tell the owner to open "Build GalaxyLink" and say "build the latest" (the newest version always includes the older ones).
- The owner said: always deploy the website after making changes (no need to wait for "deploy"). Deploy with `CLOUDFLARE_API_TOKEN=proxy-injected CLOUDFLARE_ACCOUNT_ID=a464339742f7a2946723614c52cb9522 npx wrangler deploy`, check the live site, then tell the owner. Only the website: the plugin wheel still waits for the owner (see the Build GalaxyLink rule).
- Never use the word "Webshop" on the site; it's the "Store".
- Guides (the wiki in Community > #Support > Help Center) live in `public/js/guides.js`, one per feature. When you add or change a feature,
  add or update its guide in the same update so they stay current.
- Join/leave lines in #Chat are messages with `kind = 'presence'` and no `user_id`. Anything that counts, searches or notifies about
  messages must leave them out (unread counts, search, "while you were away" and Wrapped already do).
- Never clutter the navigation, sidebar, drawer, footer or Community channel list with new pages. Put new features
  inside existing pages (a tab, a section, a dialog or a button on a related page) unless the owner asks for a page.
- NEVER post anything in #Suggestions, and never change anything there (no new posts, no status changes, no
  replies). Suggestions for the owner go in chat only. The automatic #Suggestions posting is switched off.
- Never re-suggest ideas the owner said no to or skipped. So far: scheduled staff posts, per-channel notification
  settings, weekend boosts, treasure hunts, Bedwars Quick Buy, Bedwars tournaments, map heatmap, player-made guides,
  gifting reminders, birthdays, profile/plot guestbooks, Hall of Fame, item price guide, bug report board, advent
  calendar, "recently bought"/live tickers, vote page, Build of the Month, install-as-app, saved messages,
  "Remind me" on messages, share to DM, Party Time, weekly bingo, daily playtime chest, Galaxy Pet,
  Most Active this week, trivia nights, looking for group, weekly lottery, death chests (keep inventory is on),
  duels, weekly quests, rules quiz, top messages of the week, community achievements in the Achievements list, clips (30-second moments from podcasts/videos), /inbox in game, economy overview in the Control Panel, Spleef minigame, fishing contests, map time-lapse, team territories on the map, event servers appearing on the Main Menu automatically from the Events calendar, requiring two-step sign-in for staff, opening the website automatically at the lock-screen countdown time (the owner unlocks it by hand), Family Mode (parent accounts with play-time and spending limits), daily rotation bonus (one activity pays double each day), server-wide shared goals, meteor showers (random world events are OK, just not that), emotes/gestures, rating towns and shops, website mini games (daily trivia or prediction games). The owner wants the site to be mainly chat plus tools (Biz, Bank). Add to this list whenever the owner says no.

## Server console

- `/console` (also console.galaxymc.us), owner only: `public/js/console.js`, `src/routes/serverconsole.js`, Durable Object `src/console/hub.js`.
  It talks to a helper on the game server's machine (`public/console-agent/agent.py`, service `galaxysmp-console`, runs as root), not to the
  plugin, so it works while the game is off. The helper only does the actions in its `ACTIONS` list: never add a general shell.
- Look: flat navy with one blue, own colors in `public/css/console.css` (only on `body.cn`). The Overview tab answers "is everything alright?" in plain words
  (`checks()` in console.js): a new thing that can go wrong gets a row there with a button that fixes it. No emoji, no gradients, no terminal words.
- Files (the Files tab, replaced File Browser, which is archived): `agent.py fs` runs as the game's user, only inside the server folder, never
  through links. Deleting goes to `/srv/galaxysmp/trash` for 7 days. The world and `*.db` files can't be changed while the game is on.
- Laid out like BisectHosting's panel (the owner's wish), tabs in groups: Overview, Console, Users, Activity, Install, Files, Backups, Schedules, Settings, Xbox, Tools
  (`GROUPS`/`TABS` in console.js; on a phone the ones in `MAIN` are at the bottom, the rest under More). Users, Activity, Schedules, Settings and the charts are in
  `public/js/console-tabs.js`, their data in `src/routes/consoletabs.js`. Everything about running the game server goes here; the Control Panel's
  "Community tools" tab (was Server control) only has Player of the Month, the server goal, posting as GalaxySMP and the Question of the Day.
- Schedules (table `server_schedules`, New York time) are run by the website's 5-minute cron: `runSchedules`, with `dueAt` in `src/lib/schedules.js`.
- Checking on the server without asking the owner: every 5 minutes a private report is saved in Neon, project GalaxySMP:
  `SELECT at, report FROM server_report` (state, versions, errors since the last start, economy copies, recent jobs; `src/lib/serverreport.js`).
  Past button presses: `audit_log` where action LIKE 'console.%'. Reading only: starting, stopping, restoring, installing and commands stay with
  the owner. Never put chat, addresses or secrets in the report, and never show it on a public page.
- Changed the helper? Raise `VERSION` in agent.py and `LATEST_HELPER` in console.js: the console then shows "Update the helper" under Tools.
- The helper runs the `gsmp-*` tools from `server-setup/setup.sh` and looks for lines they print ("Done.", "Server started."), so keep those.

## Partner kit (Network Servers)

- `/partner` page + Control Panel > Join requests > Partners (`src/routes/partners.js`). Replies to applicants always show as "Staff".
  A person can send several applications (one open per kind + name, 5 a day per address); the page keeps a list of their private tokens in the browser
  and reads it through `POST /api/partner-requests/summary`.
- A Network Server is a server someone fully owns. Its plugin is `endstone-partner/` (ranks, GalaxySMP owner/admins as operators,
  logo pack; no menu, no chat sync). It has NO plugin secret: each server has its own token (only the hash is stored), made and reset
  in the Control Panel. Never give partners the main plugin or its secret.
- Add-on route (a world, Realm or server that can't run plugins): `endstone-partner/addon/` builds a `.mcaddon` (logo, rank tags above
  heads, a local rainbow owner role) plus an optional chat-tag pack. Get the rank rows (SQL at the top of `export_ranks.mjs`), then
  `node export_ranks.mjs --rows rows.json --plan-priority '{"pro":30,"plus":35}' --out ranks.json` and
  `python3 build_addon.py --name "Retro Games" --owner <gamertag> --logo logo.png --ranks ranks.json`; tests: `node endstone-partner/addon/tests/test_addon.mjs`.
  An add-on can't look ranks up live: it carries a snapshot, so rebuild when ranks change (never commit the rows or the snapshot). The
  chat pack needs the world's Beta APIs and follows the game's beta script version (`--beta-version`). First one: Retro Games
  (owner Frostyplayz5034). Touch screens put the hunger bar top-right, so `--phone-down 24` puts the logo under it there.
- Make a kit: `endstone-partner/make_kit.sh --name "Server Name" [--logo logo.png] [--pixel]`; tests: `cd endstone-partner &&
  PYTHONPATH=src:logo-pack python3 tests/test_partner.py`. The setup file (token) is sent to the partner separately, never put in a kit.

