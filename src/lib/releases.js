// Release notes. Each entry is posted once to #Updates (tag "release") by the 5-minute timer after the update
// goes live, and members who get "Updates & polls" notifications are told about it.
// Add a new entry at the end with every update.
import { notify } from "../routes/notify.js";
import { isOwner } from "./names.js";

export const RELEASES = [
  {
    id: "2026-11-14",
    title: "What's new: #Jobs, Galaxy Wrapped, a new Store and Season Pass looks",
    body: `**#Jobs**
Post a job in the new #Jobs channel (under Market) and pay another player to gather, build or craft for you. The reward is held from your balance when you post and only paid out once you confirm the job is done, so nobody can run off with your money. You choose whether the first player to accept gets the job, or you pick from everyone who offers.

**Galaxy Wrapped**
Your time on GalaxySMP, told as a story. Every two months you get a recap of your playtime, blocks, best friend on the server and your player type, plus how the whole server did. The full yearly Wrapped arrives on December 1. Open it at galaxymc.us/wrapped.

**A new Store**
The Store has been redesigned from the ground up: browse ranks and items in simple rows, compare every plan side by side, and buy in one tap. Every rank and item now has a heart: tap it to add it to your wishlist, which appears on your profile so friends can gift it to you. The Galaxy Cube is now listed as coming soon.

**Season Pass looks**
The Season Pass now unlocks website themes, profile titles and profile frames as well as money and keys. Choose yours in Account settings > Looks. The most exclusive looks are on the Galaxy Pro+ track.

**Invites**
Invite links now open the request-to-join page, so every new player is still approved before they can play. You'll still earn your reward once they've played for an hour.

**Polish**
- Cleaner headlines, cards and wording across the whole website.
- The Galaxy Cube page now explains the new way consoles connect.
- Names without a rank are now easy to read in light mode.`,
  },
  {
    id: "2026-11-14b",
    title: "Store update: new artwork, all perks at a glance and easier browsing",
    body: `- **New artwork.** Every rank and item in the Store now has its own pixel-art picture.
- **See all perks.** Each plan has a "See all perks" button that lists everything it includes, grouped by category.
- **Easier browsing.** A category bar stays at the top as you scroll and shows where you are. Tap "See all" on any row to see every item at once instead of swiping.`,
  },
  {
    id: "2026-11-15",
    title: "Gift cards, #Chat in game, public plots on the map and more",
    body: `**Gift cards**
Send Galaxy Credits as a beautifully designed gift card, with designs for birthdays, thank-yous, the winter holidays, Chanukah, Pesach, Rosh Hashanah, Purim and more. Add a personal message, pay with credits or a card, and share the private link. Your friend opens a wrapped gift box on screen and redeems the credits in one tap. Find them in the Store under Gift cards.

**#Chat is now part of the game**
Messages in #Chat appear in Minecraft chat, and what players say in game appears in #Chat, so you can talk with everyone online from your phone.

**Public plots on the map**
Free plots now show as green boxes on the map. Want others to see your build? Type /plot public in game, or tap your plot on the map. Public plots show your plot's name, photos and likes when someone taps them. Private plots no longer appear on the map.

**Auction House prices**
Every listing now shows the item's average price over the last 30 days and whether it's a good deal. Tap "Price history" for a chart.

**Achievement rarity**
Profiles now show how rare each achievement is, with Rare, Epic and Legendary tags for the hardest ones.

**Also new**
- "Add to calendar" on every event in #Events.
- New members get a Getting Started checklist with a $2,500 reward for finishing it.
- The Store is back to clean line icons.`,
  },
  {
    id: "2026-11-15b",
    title: "Gift cards get a new premium look",
    body: `Every gift card design has been redrawn with bold abstract artwork, rich gradients and a glassy finish. When someone opens your gift, the card now spins out of the box to show its designed back before landing in front of them.`,
  },
  {
    id: "2026-11-15c",
    title: "Design your own gift card",
    body: `Gift cards are now yours to design. Choose a background, add abstract artwork, pick a foil finish (gold, silver, rose gold or holographic) with a foil pattern, and choose a greeting or write your own. The ready-made designs are still there as one-tap starting points. Open the Store and tap "Design your own" under Gift cards.`,
  },
  {
    id: "2026-11-15d",
    title: "Gift card text limits",
    body: `Custom greetings on gift cards can now be up to 22 characters and personal messages up to 160, so every card looks great. A live counter under each field shows how many characters you've used and turns orange as you get close to the limit.`,
  },
  {
    id: "2026-11-16",
    title: "Plots can now change hands with their builds",
    body: `Staff can now unclaim a plot without clearing it. The builds stay in place and the plot becomes available to claim again, builds included. This is useful when a player leaves the server but their build is worth keeping for someone else.`,
  },
  {
    id: "2026-11-16b",
    title: "Rank badges in game and a more stable server",
    body: `- **Rank badges.** Rank badges now show as pictures above players' heads and in chat, at normal text size. They appear after the next server restart.
- **Rank order.** The member list on the website now follows the rank order exactly, and rank changes show the right tag straight away.
- **Stability.** The live map no longer reads parts of the world that aren't loaded, and unexpected server stops are now reported to staff so they can be fixed quickly.`,
  },
  {
    id: "2026-11-16c",
    title: "The live map is now in 3D",
    body: `Tap **3D** on the live map to see the world as blocks at their real heights: hills, mountains, lakes and builds, with players, spawn and plots on top. Drag to turn, use two fingers to move and pinch to zoom. Tap **2D** to go back to the flat map. The 3D view fills in as players explore, so new areas appear over the next few days.`,
  },
  {
    id: "2026-11-17",
    title: "Build Contests and Friends",
    body: `**Build Contests**
A new minigame you can host. Galaxy+ and Pro+ members choose Build Contest in the Minigame Center, pick a theme, a build time and an optional prize, and Minigame Staff approve it like any hosted game. Everyone who joins gets their own plot and builds in Creative. Your own items are kept safe and returned at the end. When time is up, everyone tours the builds with the builders' names hidden and rates each one from 1 to 5. The top three share the prize, and wins appear on profiles, the leaderboard and #Timeline.

**Friends**
Add friends from their profile or from the new Friends page under Messages in Community. You'll see who is in game right now and get a notification when a friend joins the server.`,
  },
  {
    id: "2026-11-17b",
    title: "Clearer notices during big updates",
    body: `When GalaxySMP closes for a big update, the website now shows a simple notice explaining what's happening and when we expect to be back, and the server shows the same message if you try to join.`,
  },
  {
    id: "2026-11-18",
    title: "Notifications inbox, anniversaries, crate odds and two-step sign-in",
    body: `**Notifications inbox**
A new bell at the top of every page keeps your recent notifications: messages, friend requests, jobs, trades and more, so you never miss anything even without phone notifications. Tap one to go straight to it.

**Join anniversaries**
Every year on the day you first joined GalaxySMP, you get an anniversary badge, a post on #Timeline and a gift in game ($500 for each year). The badge looks better every year you stay.

**Crate odds**
A new Crate Odds page (in the footer under Play) lists every prize in each crate and the exact chance of winning it.

**Two-step sign-in**
Protect your account with codes from an authenticator app. Turn it on in Account settings > Security. It's optional.

**New badge looks**
Badges now come in 20 colors, with holographic, glow and sparkle finishes and many more icons.`,
  },
  {
    id: "2026-11-19",
    title: "Teams, Streak Freezes, the Plot Showcase and more",
    body: `**Teams**
Make a team of up to 8 players in Community > Friends > Team. Pick a name and a tag of up to 5 letters and numbers, which shows in gray before your name in chat. Teams get a private team chat on the website (also /tc in game), teammates can build on each other's plots, and there's a Top Teams leaderboard.

**Daily streaks, upgraded**
Your profile now shows your streak with this week's days. Streak Freezes save your streak by themselves if you miss a day: you earn one every 7 days, Galaxy Pro+ gets one each month, and you can get more in the Store. Big milestones are celebrated on #Timeline. Streak reminders are now at most one gentle note in the evening, and only when your streak would end that night.

**Plot Showcase**
Tap Showcase on the map to see everyone's builds, most liked first. Plot owners choose what's shown: Public, Location Hidden (photos and likes, but not where it is) or Plot Hidden. In game: /plot public, /plot nolocation or /plot private.

**Achievements guide and Compare**
Every profile has an Achievements guide showing how to get each achievement and how many players have it, with yours ticked. Tap Compare on any profile to see two players' stats side by side.`,
  },
  {
    id: "2026-11-20",
    title: "Off-Topic channels and a more reliable Friends tab",
    body: `**Off-Topic**
A new Off-Topic category at the bottom of Community: **OT | General** for chatting about anything that isn't GalaxySMP, **OT | Media** for pictures, memes and clips, and **OT | Announcements** for off-topic news from the staff team.

**Joining from the Friends tab**
The account that shows GalaxySMP under Play > Friends now runs alongside the server itself, so it's online whenever the server is. Add GalaxyPRO#9842 as a friend to see GalaxySMP in your Friends tab.`,
  },
  {
    id: "2026-11-20b",
    title: "Light and dark mode moved to Account settings",
    body: `Choose Auto, Light or Dark in Account settings > Appearance. Auto follows your device's setting, and it's the default. The button at the top of every page has been removed to keep the header clean.`,
  },
  {
    id: "2026-11-21",
    title: "Threads, voice messages, slow mode and holiday decorations",
    body: `**Threads**
Tap "Reply in thread" on any message to start a side conversation without filling up the channel. The original message shows how many replies it has; tap it to open the thread. You'll get a notification when someone replies to your thread.

**Voice messages**
Galaxy+ and Galaxy Pro+ members can now send voice messages of up to 1 minute in chat and in DMs. Tap the microphone next to the message box, listen back, then send. Everyone can play them.

**Slow mode**
Staff can turn on slow mode in a busy channel, so members can only send one message every few seconds. You'll see a note above the message box when it's on.

**Holiday decorations**
On Jewish holidays the website now wears a small gold emblem next to the logo and a greeting on the home page. On Chanukah, the menorah lights one more candle each night.

**Vote on our ideas**
The GalaxySMP team will now post some ideas in #Suggestions for you to vote on. The first one is Auction House price alerts: tell us if you'd use it!`,
  },
  {
    id: "2026-11-21b",
    title: "A cleaner header on every screen size",
    body: `- The notifications bell and your profile picture now keep their full size on every screen, instead of getting squeezed on laptops and smaller computers.
- The header is less crowded on computers: the server address now lives on the home page and in the menu.
- The "Get the GalaxySMP app" banner is easy to read again in light mode.`,
  },
  {
    id: "2026-11-21c",
    title: "Member profiles open every time",
    body: `- Tapping one member after another in the Members list now opens each profile straight away. Before, the second tap could close the card instead.
- Profile cards now have a close button, and on phones they leave the list visible above them so you can tap the next member.`,
  },
  {
    id: "2026-11-21d",
    title: "Plot Showcase is easier to find on phones",
    body: `The map buttons now fit on every phone screen, and **Showcase** sits first in the top-left corner of the map with its own icon. On phones, pinch to zoom the map. You can also go straight to it at galaxymc.us/map#showcase.`,
  },
  {
    id: "2026-11-22",
    title: "Vote for Player of the Month",
    body: `Look for the **Voting Computers** in game. When voting is open, tap one, choose **Start Voting** and pick the player who made GalaxySMP better this month. You can search by name or browse everyone who has played on the server.

You get one vote each month, and you can change it while voting is open. Your vote is secret: no other players can see who you voted for. When voting is closed, the computers say so, and the floating label above them shows whether voting is open.`,
  },
  {
    id: "2026-11-22b",
    title: "A more stable server",
    body: `We fixed a cause of unexpected server restarts. Shop NPCs and floating labels (leaderboards, crates, shop signs and Voting Computers) are now handled more safely when nobody is nearby. If the server ever does stop unexpectedly, staff now get the full details straight away so it can be fixed quickly.`,
  },
  {
    id: "2026-11-22c",
    title: "Server stability fix",
    body: `We found and fixed the cause of the recent unexpected restarts, which happened while floating labels (leaderboards, crates, shop signs) were being updated. Labels and shop NPCs now work in a way that can't crash the server.`,
  },
  {
    id: "2026-11-22d",
    title: "Uptime on the Status page",
    body: `The Status page now shows how much GalaxySMP has been online over the last 7 and 30 days, a bar for each of the last 30 days, and any recent outages or unexpected restarts. We're also making the server lighter on memory so it stays online more reliably.`,
  },
  {
    id: "2026-11-22e",
    title: "Rank badges above heads",
    body: `Rank badges above players' heads now stay in place. If anything else changes a player's name tag, the badge is put back straight away. As always, a player with more than one rank shows the highest one in the server's rank order.`,
  },
  {
    id: "2026-11-23",
    title: "Bedwars: team upgrades, parties, modes and more",
    body: `**Team Upgrades**
Each island now has a Team Upgrades NPC. Spend diamonds on Sharpened Swords, Reinforced Armor, Maniac Miner (faster mining), a Heal Pool at your base, and traps that blind and slow the next enemy who comes near your bed.

**Parties and modes**
Make a party in /bedwars > Party and you'll always be on the same team. In the waiting room, vote for Solo, Duos or 4v4.

**Faster games**
Sudden Death now starts after 10 minutes: every remaining bed breaks, so games always finish.

**Rejoin and spectate**
If you disconnect while your bed stands, you have 2 minutes to come back to your team. Knocked-out players can watch anyone still playing with /bedwars > Watch a player.

**Quests and effects**
New daily quests: play, win, get kills and break beds in Bedwars. Victory and kill effects can be won by playing (10, 25 and 50 wins), found in the Season Pass, or bought in the Store. Pick yours with /cosmetics.

**On the website**
- Every profile now shows recent Bedwars games. Tap one for the full recap.
- The Leaderboards page shows the game being played right now, live.
- Bedwars leaderboards now have This week and This month. The weekly #1 in wins gets $5,000 and the Weekly Bedwars Champion badge.
- Turn on "Bedwars games" in Account settings > Notifications to hear when players are waiting for a game.`,
  },
  {
    id: "2026-11-23b",
    title: "Screenshots wall, who's online and achievement compare",
    body: `**Screenshots wall**
#Builds now has a Screenshots tab for your best moments on GalaxySMP: sunsets, funny fails, Bedwars wins. Post up to 4 screenshots with a caption and like your favorites.

**Who's online**
The home page shows who's playing right now and what they're doing, like playing Bedwars or building on their plot. Sign in to see names.

**Compare achievements**
Compare on any profile now also lists the achievements you both have, and the ones only one of you has.`,
  },
  {
    id: "2026-11-23c",
    title: "Private polls",
    body: `Some polls are now private, marked with a lock. On a private poll, you only see your own vote: the results and who voted for what stay with the server owner. Vote as usual, and change your vote any time until it closes.`,
  },
  {
    id: "2026-11-23d",
    title: "Rank badges fixed in game",
    body: `Rank badges in game chat and above heads now always show your highest rank, including right after a server restart. The server also remembers everyone's ranks, so they show correctly even before it reconnects to the website.`,
  },
  {
    id: "2026-11-24a",
    title: "Friend Streaks and Happening now",
    body: `**Friend Streaks:** invite a friend from Community > Friends to start a Friend Streak. Every day you both play on GalaxySMP, your streak grows by one; miss a day and it starts again. You can have up to 5. If your friend hasn't played yet today, tap Remind to send them a nudge. Reach 7, 30, 100 and 365 days to earn game money for both of you, plus a badge at 100 days.

**Happening now:** the top of #Timeline now shows what's on right now (events, minigames, Build Contests and Bedwars games), with a Join button.`,
  },
  {
    id: "2026-11-24b",
    title: "GalaxySMP merch is coming to the Store",
    body: `The Store is getting a Merch section with real GalaxySMP gear, made to order and shipped to your door. You'll see the exact shipping cost before you pay, can pay with a card or Galaxy Credits, and get a notification with tracking when your order ships. The first items will appear in the Store soon.`,
  },
  {
    id: "2026-11-25a",
    title: "Store cart, packs, bundles and a fairer economy",
    body: `**Shopping cart:** every Store item now has Add to cart next to Buy now. Check out everything at once with one payment, by card or Galaxy Credits, and one promo code for the whole cart. To send a gift, use Buy now on the item.

**Packs and bundles:** new item packs (Food, Tool, Builder, Miner, Rare and Legendary) and money-saving bundles are in the Store. In-game money in the Store is also cheaper.

**Rewards rebalanced:** daily rewards, quests, achievements, the Season Pass, Friend Streaks, invites and the weekly Bedwars champion now give item packs and crate keys, with smaller amounts of money. This keeps money valuable for everyone. Jobs still pay the same.

**AFK:** if you don't move for 3 minutes, you're marked AFK, and /afk switches it yourself. AFK time doesn't count as playtime.

**Also new:** rate the help you got when a support ticket closes, the Merch Supporter badge for buying 2 or more merch items, and #OT | Advertising now allows links, with one post every 20 minutes.`,
  },
  {
    id: "2026-11-26a",
    title: "A livelier Community",
    body: `**Question of the Day:** every morning @GalaxySMP asks a fun question in #Chat. Tap Answer to reply in its thread.

**Welcome waves:** when a new player joins for the first time, a welcome card appears in #Chat. Tap Wave to say hi, and they'll see how many people waved.

**Thanks:** tap the handshake on a helpful message to thank its author. At 25 thanks you earn the Helpful badge.

**Chat levels:** chatting earns XP (once a minute), and your level shows next to your name. Level-ups are announced in the new #Bot Commands channel, where you can type !level, !top and !help.

**While you were away:** come back after a day or more and Community shows you what you missed.

**Friend Streaks:** a day now also counts if you spend 15 minutes on Community and send at least one message.`,
  },
  {
    id: "2026-11-26b",
    title: "Meet GalaxySMP, the server's own account",
    body: `GalaxySMP is now a member of the Community, with a verified BOT tag. It posts the Question of the Day, welcomes new players, announces chat level-ups and answers !commands in #Bot Commands. Official posts, like these update notes, come from it too. Tap its name to see its profile. To join GalaxySMP from the Friends tab on Xbox, add GalaxyPRO#9842 as a friend.`,
  },
  {
    id: "2026-11-27-mobile",
    title: "A better fit on phones and in the app",
    body: `We went through every page on phone-sized screens and tidied up what didn't feel right.

**In the app:** pages no longer slide under the iPhone status bar or the home bar, and the message box sits clear of the bottom edge.

**Community:** tap a message to show its buttons, which are now bigger and easier to hit. The app banner no longer covers the newest messages, and channels like #Timeline no longer show chat-only buttons.

**Elsewhere:** the app banner only appears on the home and voice pages and never covers anything, profile names no longer overlap the banner picture, and the Store's cart button no longer sits on top of the category tabs.`,
  },
  {
    id: "2026-11-27-loading",
    title: "A new loading screen",
    body: `When you open the website, a grass block now drops in, breaks apart into the GalaxySMP letters and fills with the logo's colors. It plays in full the first time you open the site. After that it only appears if a page takes a moment to load, so moving around the site stays quick.`,
  },
  {
    id: "2026-11-27-rare-loading",
    title: "Rare loading screens",
    body: `Every so often, the loading screen is a rare one. Instead of grass, you might see a **Diamond** block that turns into a gold logo, a **Gold** block with a shiny gold logo, or the super rare **Galaxy** block with a starry purple logo. About 1 in 50 loading screens is rare, and Galaxy is the rarest of the three. If you catch one, share a screenshot in #Chat!`,
  },
  {
    id: "2026-11-17-startup-fix",
    title: "Server connection fix",
    body: `We fixed a problem that stopped the server from connecting to the website after a restart. While it was happening, the website showed the server as offline and in-game features linked to the website were unavailable. Everything is back to normal once the server updates. Thanks for your patience!`,
  },
  {
    id: "2026-11-17-stages",
    title: "Stages are here",
    body: `Host live talks, podcasts and shows in the new **#Stages** channel, under the new **Voice & Stages** category next to #Voice Chat.

**How it works:** speakers talk on the stage while everyone else listens in the audience, chats live and sends reactions. Speakers can **share their screen** (great for showing a build) or turn on their **camera**.

**Want to speak?** Tap **Request to speak** to raise your hand, and a host can invite you up.

**Who can host:** Galaxy+ and Galaxy Pro+ members can host their own stage and build a crew. Editors help run your stages, and Speakers can speak on them any time. Teams can host stages together: the organizer and Admins start them, and every team member can speak.

**Never miss one:** follow your favorite hosts and teams to get a notification (and a message in game) when they go live. Stages can also be scheduled ahead of time; they show in #Events with a Notify me button.

**Coming soon:** recorded episodes you can listen to any time.`,
  },
  {
    id: "2026-11-17-team-admins",
    title: "Team Admins",
    body: `Team organizers can now make members **Admins**. Admins can invite and remove members, change the team's name and tag, and host the team's stages. Only the organizer can make Admins, hand the team over or close it. When an organizer hands the team over, they stay on as an Admin.`,
  },
  {
    id: "2026-11-17-suggestions",
    title: "A tidier #Suggestions",
    body: `**#Suggestions** is easier to browse now:

**Status tabs:** Open, Planned, In progress, Done and Declined, each with a count. **In progress** is new, so you can see what's being worked on right now.

**Categories:** every idea has a category (Gameplay, Minigames, Website, Events, Store or Other). Tap one to see only those ideas, and pick one when you post.

**Search:** find ideas by any word.

**No more duplicates:** staff can merge an idea into one that was already posted, and its votes and comments move over.`,
  },
  {
    id: "2026-11-17-smarter-filter",
    title: "A smarter chat filter",
    body: `We made the chat filter smarter, on the website and in game.

**Catches more tricks:** fancy fonts, look-alike letters from other alphabets, letter emoji, and symbols or emoji hidden inside words.

**Fewer wrong blocks:** normal sentences like "hello from my phone", "my school starts at 8" or "I forgot my password" are fine now. The filter only steps in when real personal details follow, like a phone number, an address or a school's name.

**Less spam:** sending the same message over and over (even with different capitals or extra letters) is blocked.`,
  },
  {
    id: "2026-11-17-already-implemented",
    title: "\"Already implemented\" in #Suggestions",
    body: `Some ideas are already on the server! Staff can now mark a suggestion as **Already implemented** and tell you where to find it. These show in the **Done** tab, and you get a notification if it was your idea.`,
  },
  {
    id: "2026-11-17-stage-captions-recording",
    title: "Live captions and recording on Stages",
    body: `**Live captions:** what speakers say now shows as captions on the stage, as they talk. Tap **CC** to turn captions on or off. Captions work when the speaker uses Chrome, Edge or Safari (including phones).

**Recording:** stage hosts can now **record** a stage. The recording has everyone's voices, the screen share or cameras, and the captions, and it saves as a video on the host's device. When a stage is being recorded, everyone sees a red **Recording** sign.`,
  },
  {
    id: "2026-11-17-play-sessions",
    title: "Play Sessions: you voted, we built it",
    body: `You voted yes in #Suggestions, so **Play Sessions** are here, in **#Events**.

Post a plan like "Bedwars at 7 pm, who's in?" and others tap **I'm in**. You can set a **player limit**; when it's full, people join a waitlist and move up if someone leaves. Each plan has its own **chat** to get organized, and everyone who's in gets a reminder 10 minutes before it starts.`,
  },
  {
    id: "2026-11-17-episodes",
    title: "Podcast episodes on Stages",
    body: `Stage hosts can now post recorded **episodes** in **#Stages** so people can listen any time. Upload your podcast to YouTube as **Unlisted** and add the link. Episodes play right on GalaxySMP, and followers get a notification when a new one is out.

Also: when staff change the status of your suggestion, you now always get a notification.`,
  },
  {
    id: "2026-11-17-recordings-privacy",
    title: "Stage recordings and your privacy",
    body: `When a stage host records a stage (you'll always see the red **Recording** sign), the recording may be kept on GalaxySMP so staff can review it. Only the server owner and staff can watch these recordings. Our privacy policy has the details.`,
  },
  {
    id: "2026-11-17-hosting-pro",
    title: "Hosting stages is now a Galaxy Pro+ perk",
    body: `Hosting your own stage and posting podcast episodes are now **Galaxy Pro+** perks (the Owner can also allow other members). Team stages are still open to every team's organizer and Admins. Posting episodes for a team also needs Galaxy Pro+.`,
  },
  {
    id: "2026-11-17-episodes-upload",
    title: "Episodes: no YouTube needed",
    body: `Podcast episodes in **#Stages** are now uploaded straight to GalaxySMP, so you don't need a YouTube account. Tap **Add an episode** and either upload an audio file (MP3, M4A, WAV and more) or tap **Record now** to record one right there on your phone or computer. Episodes play right on the site.`,
  },
  {
    id: "2026-11-17-notif-history",
    title: "Smarter notifications",
    body: `**Choose how long notifications stay:** in **Account settings > Notifications**, pick what the bell keeps: the past day, week or month, everything, or only unread (each one is deleted once you've read it).

**No more notifications for what you're already looking at:** if you have a channel, DM or page open in Community, you won't get a notification about it.`,
  },
  {
    id: "2026-11-17-stages-library",
    title: "A new home for Stages",
    body: `**#Stages is now a library**, organized into three tabs:

- **Live:** stages happening now, coming up and recently live.
- **Episodes:** every podcast episode, with search and a Newest / Most played sort.
- **Shows:** every host and team gets their own show page with all their episodes, past stages and a Follow button.

**Continue listening:** the new player at the bottom remembers where you stopped, so you can pick up an episode right where you left off. It has buttons to skip back 15 seconds or forward 30.

**Covers:** every show gets its own colorful cover automatically.`,
  },
  {
    id: "2026-11-17-stages-types",
    title: "Stages: Podcasts, Live Streams and More",
    body: `#Stages now has three sections:

- **Podcasts:** hosts and speakers talk, voice only. A live podcast is saved as an episode automatically when it ends, so anyone can listen later. Podcasts can also be uploaded or recorded on the website.
- **Live:** live streams with screen sharing and cameras. They can only be watched while they're live, unless the host chooses **Save as a video**; saved streams appear under **Watch again**.
- **More:** other videos and audio, such as a team's rules or a build tour. Teams can make a post visible to their members only.

**A new setup before going live:** choose Podcast or Live Stream, add a title, description and category, set the rules (who can speak, live chat on or off, everyone or team members only), then check your microphone and camera. You start **backstage** with your speakers, where nobody else can join, and press **Go live** for a 3, 2, 1 countdown. Followers are notified at that moment.

**Also new:**
- **Playback speed** (1x to 2x) and **chapters**: hosts can add chapter times, and listeners tap a chapter to jump to it.
- **Comments** on episodes and videos.
- **Live polls:** hosts can ask a quick question during a stage and everyone sees the results live.`,
  },
  {
    id: "2026-11-17-server-diagnostics",
    title: "Better tools for keeping the server running",
    body: `We've improved how the server reports problems, so outages can be found and fixed faster.

- **Clearer crash reports:** when the server stops unexpectedly, the report now says what most likely caused it and how long the server was down.
- **Error tracking:** errors are now recorded with full details, so they can be found and fixed even when nobody was online to report them.
- **Health checks:** the server records its performance every minute, which helps us find the cause of lag.

Server logs are kept for 3 days and error reports for 30 days. See the Privacy Policy for details.`,
  },
  {
    id: "2026-11-23-the-sift",
    title: "The Sift is here: Dumplings, Blubs and new creatures",
    body: `A brand-new land has opened far beyond the edge of the world: **the Sift**. Pick **The Sift** under Featured Servers on the Main Menu, or step through a Sift portal.

- **The Sift:** a glowing island with three areas to explore: the teal Glow Meadow, the pink Rose Hills and the Bone Flats.
- **Dumplings:** soft, squishy little friends in eight colors that boing when they hop. Tame one with a **Dumpling Treat** (wheat, kelp and sugar makes 4). Jump on top of a Dumpling for a big bounce, with no fall damage.
- **Blubs:** glowing, chirpy creatures. Tame one with glow berries, then crouch and tap it to carry it on your shoulder.
- **Name your pet:** when you tame a Dumpling, Blub or Penguin, you'll be asked what you'd like to name it. No name tag or anvil needed.
- **Babies:** feed two of your tamed Dumplings or Penguins to get a baby. It belongs to you, grows up in 20 minutes, and baby Dumplings take one of their parents' colors.
- **Wildlife:** Seedlings scurry away from you, and Trills fly around in flocks.
- **Watch out at night:** Baby Sifters bite, Bearded Sifters fire glowing orbs, and Nesters pounce. They drop amethyst, bones and glow berries, and sometimes a Dumpling Treat.

Your pets are yours alone: other players can't feed, ride or hurt them.`,
  },
  {
    id: "2026-11-23-main-menu-phones",
    title: "Main Menu fixes for phones and tablets",
    body: `The Main Menu now fits smaller screens properly.

- **Fits your screen:** the title screen is more compact, and its buttons scroll when there isn't enough room, so nothing is cut off or overlapping.
- **Safer trips to the Sift:** if the Sift isn't finished yet when you arrive, you're brought straight back to spawn instead of falling.`,
  },
  {
    id: "2026-11-24-main-menu-fixes",
    title: "Main Menu fixes",
    body: `We've fixed several problems with the Main Menu.

- **No more crashes when joining:** fixed a problem that could close Minecraft on some phones and tablets.
- **Join Server works:** joining from Featured Servers is now reliable. You can also tap a server a second time to join it.
- **The menu shows right away:** you can no longer walk around while the Main Menu is still loading.
- **Simpler title screen:** Social and Link Account are now in the friends box at the bottom, so everything fits on smaller screens.
- **The Sift:** if it's still being built, the menu now tells you instead of sending you back to the server list.`,
  },
  {
    id: "2026-11-24-main-menu-social-join",
    title: "Main Menu: linked accounts and joining fixed",
    body: `More fixes for the Main Menu:

- **Linked accounts are recognized:** the friends box no longer asks you to link an account that's already linked. Your friends, requests and party now load properly too.
- **Easier joining:** there's now a **Join** button at the top of the Featured Servers list. Join Server and tapping a selected server again still work too, and you'll see the server's name when you arrive.
- **New button style:** the Main Menu buttons now use the GalaxySMP colors.`,
  },
  {
    id: "2026-11-24-sift-join-fix",
    title: "Joining the Sift fixed",
    body: `Picking **The Sift** on the Main Menu now takes you there. Before, you stayed where you were.

If a trip ever can't be completed, you'll now see a message instead of nothing happening.`,
  },
  {
    id: "2026-11-24-new-blub",
    title: "A brand-new look for Blubs",
    body: `Blubs have been completely redesigned. They're now chunky blue creatures with tall bunny ears, a teal belly, a small sleepy face and four stubby feet.

We've also simplified the Sift's wildlife: for now, Dumplings and Blubs are the creatures you'll find there. The Sift itself is getting a full redesign soon.`,
  },
  {
    id: "2026-11-24-sift-redesign-borders",
    title: "The Sift, reimagined, and world borders",
    body: `**The Sift has been completely rebuilt.** It's now a dreamy valley surrounded by tall red cliffs:

- **Salmon-pink ground** with mossy meadows full of blue, purple and yellow flowers, and fireflies at night.
- **Huge red rock pillars** with wide, flat tops covered in white weeping trees.
- **White weeping trees** with long hanging curtains, and **tall pink grass** everywhere.
- **A teal sky** while you're inside.
- Dumplings and Blubs live there. Pick **The Sift** on the Main Menu to visit.

**World borders.** Each server now has its own border, and the Sift and other servers sit outside the main world. Use the Main Menu to travel between them. If you reach a border, a glowing wall appears and you'll be gently moved back inside.`,
  },
  {
    id: "2026-11-24-sift-build-fix",
    title: "The Sift: building fixed",
    body: `We fixed a problem that stopped the Sift from being built, so it can now be visited from the Main Menu once it's ready.

Staff can also now name world borders and teleport to them.`,
  },
  {
    id: "2026-11-24-borders-visible-join-list",
    title: "Visible world borders and one-tap joining",
    body: `- **See the border:** a blue striped wall now appears when you get close to the edge of a world.
- **One-tap joining:** tap any server in the Featured Servers list to join it right away.`,
  },
  {
    id: "2026-11-24-smoother-sift-build",
    title: "Smoother server while the Sift is built",
    body: `The Sift is now built in the background more gently, so the server stays smooth and responsive while it's being made. It takes about 10 minutes after a restart.`,
  },
  {
    id: "2026-11-24-party-command-fix",
    title: "/party works again",
    body: `We fixed a problem that stopped the **/party** command from working in game. You can use **/party invite <player>**, **/party accept** and **/party leave** again, as well as **/p <message>** for party chat.`,
  },
  {
    id: "2026-11-24-bigger-sift",
    title: "The Sift is now much bigger",
    body: `- **A huge valley:** the Sift is now about 600 blocks across, with over 40 giant red rock pillars, endless meadows and tall cliffs all around.
- **Rounder Blubs:** Blubs now have a square face and a slightly longer body.

The bigger Sift is built in the background after the update, which takes about half an hour.`,
  },
  {
    id: "2026-11-24-new-main-menu",
    title: "A brand-new Main Menu",
    body: `The Main Menu has a fresh new layout.

- **Play:** three tabs in one place. **Homes** lists your homes, so you can teleport, rename, move or delete them with one tap. **Warps** shows My Warps, Featured Warps and All Warps. **Servers** shows each server with its picture, ping, players and a big Play button.
- **Mail:** your website messages and notifications, right in the game. Open a conversation and reply without leaving the menu.
- **Profile:** your player card, money and privacy setting.
- **Tutorial & Commands:** the tutorial, the commands you can use, the rules, what's new and the Store, all in one page.
- **Help:** send a message to staff from the menu.
- **Social** is now in the top-right corner. Settings are coming soon.`,
  },
  {
    id: "2026-11-24-menu-compass-fix",
    title: "Menu compass fix",
    body: `- The Menu compass is now always added to the last hotbar slot, even when that slot already has an item in it (the item is moved to a free slot).`,
  },
  {
    id: "2026-11-24-activity-cards",
    title: "Activity cards on the Servers screen",
    body: `- **Picture cards:** in **Play > Servers**, each server's activities now show as big cards with a picture, a name, a subtitle and a short description.
- GalaxySMP shows Survival, Plots, Jobs & Shops and Minigames. The Sift shows Adventure and Pets.`,
  },
  {
    id: "2026-11-24-chat-link-fix",
    title: "Fewer messages blocked as links",
    body: `- Normal sentences are no longer mistaken for links. Messages like "help. me" or "...buildings. One person..." now send as usual.
- You can now share **galaxymc.us** (and pages on it) in chat and DMs.
- Real links from other websites are still blocked, as before.`,
  },
  {
    id: "2026-11-24-mod-reasons",
    title: "Clearer reasons for mutes and bans",
    body: `- When staff mute or ban a member on the website, they can now add a reason that the member sees. Muted members see it in a notification and when they try to send a message. Banned members see it when they try to sign in.
- Staff can also add a separate note that only staff can see.`,
  },
  {
    id: "2026-11-24-menu-settings-pets",
    title: "Settings, home icons, My Pets and more",
    body: `- **Settings** in the Main Menu: turn the menu music on or off, pick your favorite wallpaper, and choose whether the Main Menu opens when you join.
- **Home icons:** give each home in **Play > Homes** its own icon, like a bed, a farm or a diamond.
- **Popular warps:** the most-visited warps this week are marked "Popular this week" in **Play > Warps**.
- **Profile:** the in-game Profile now shows your rank, your top achievements and your pets.
- **My Pets:** the Dumplings, Blubs and Penguins you tame now show on your galaxymc.us profile, with their names.
- **Back online alerts:** if the server stops suddenly, players who were online get a notification when it's back.
- **One mute everywhere:** a mute now applies in game and on the website, including DMs.`,
  },
  {
    id: "2026-11-24-staff-rank-icons",
    title: "New staff rank icons",
    body: `- **A new shield:** the shield icon has been redrawn as a proper knight's shield with a gold rim and a gold star.
- **13 new staff icons** for ranks: Ban Hammer, Gavel, Knight Helmet, Sheriff Badge, Siren, Handcuffs, Ban Sign, Scales of Justice, Padlock, Wrench, Headset, Megaphone and Verified Shield.
- They show in chat, on rank badges in game and on the website.`,
  },
  {
    id: "2026-11-24-meet-the-team-ranks",
    title: "#Meet The Team follows our ranks",
    body: `- **#Meet The Team** is now organized by rank, in the same order as our rank list: Ownership first, then Admins, then Moderators.
- Each rank has its own heading with its badge and how many members it has.`,
  },
  {
    id: "2026-11-24-rank-badges-in-game",
    title: "Rank badges in game, regular names",
    body: `- **Rank badges** (the icon and rank name on a colored pill) now show in game chat and above players' heads.
- **Names** are now shown in regular white text next to the badge, instead of in the rank's color.`,
  },
  {
    id: "2026-11-24-more-gradients",
    title: "17 new rank gradients",
    body: `Ranks can now use 17 new gradient colors: Mint, Magma, Neon, Cotton Candy, Toxic, Midnight, Peach, Emerald, Diamond, Amethyst, Copper, Netherite, Sunrise, Sky, Ruby, Tropical and Nebula. They show on rank badges in game and on the website.`,
  },
  {
    id: "2026-11-24-quick-jump-link-cards",
    title: "Quick jump, link previews and signed-in devices",
    body: `- **Quick jump:** press **Ctrl+K** (or tap the search button at the top) and type a few letters to jump to any page, channel or player profile.
- **Link previews:** links to galaxymc.us in chat and DMs now show a small card. Player profiles show the player's head, rank and whether they're playing. Links to the Store, Map, Leaderboards and other pages show a card with a button. You can type galaxymc.us links without "https://" too.
- **Signed-in devices:** Account settings now lists every device you're signed in on, so you can sign out of any one of them, or everywhere else at once.
- **For staff:** the rank editor shows the badge exactly as it looks in game, and each member's card has private staff notes and their full history of mutes, bans, warnings and kicks from the website and the game.`,
  },
  {
    id: "2026-11-25-server-stability",
    title: "Server stability update",
    body: `The server was restarting far too often over the last two days. This update fixes the main cause and adds safeguards.
- **Fewer restarts:** the heavy background job that builds The Sift no longer starts by itself. It only runs when staff start it, goes much more gently, and pauses automatically whenever the server is busy or using a lot of memory.
- **Memory guard:** if the server ever gets close to its memory limit, heavy background work pauses right away and staff are alerted in game.
- **The Sift:** it's coming soon. Until it opens, the Main Menu and /sift show a "coming soon" note instead.
- **For staff:** crash reports in #Staff Logs now include a second-by-second memory chart for the last two minutes and the game's own crash file when there is one, so the cause of any stop is clear. **/sift build**, **/sift stop** and **/sift status** control the build.`,
  },
  {
    id: "2026-11-25-modern-menus",
    title: "A modern look in game",
    body: `Every menu on the server has a new, modern look, and the Main Menu shows what's happening right now.
- **Main Menu:** a cleaner design with smooth animations when it opens, a bold Play button, and buttons that slide gently when you point at them.
- **Live tiles:** under the buttons you can see how many friends are online, whether your daily reward is ready (tap it to claim), a countdown to the next event, and how many players are on.
- **Every menu matches:** shops, the Auction House, homes, moderation and every other pop-up now use the same dark glass style with rounded buttons and a gradient Submit button.
- **Feel:** a soft whoosh and sparkles when you teleport, a coin sound when you buy something or get paid, a chime for rewards, and a fanfare for achievements and job level-ups. You can switch the sparkles off in Main Menu > Settings.
- **Chat and HUD:** cleaner join and leave lines in chat, and a rounded style for the action bar and item names above the hotbar.`,
  },
  {
    id: "2026-11-25-speed-and-fixes",
    title: "Smoother server and many fixes",
    body: `A full check of the game for slow spots and bugs.
- **Smoother:** pets, penguins, the live map, leaderboards, saving, the chat filter and world borders all do much less work, so the server stays smooth with more players on. **/rtp** now has a one-minute wait between uses (each one makes the server create new land).
- **Items are safe in minigames:** items you get while you're in Bedwars or the Build Contest (rewards, Store packs, trades, purchases) are kept and given to you after the game, instead of being lost.
- **Big deliveries:** large amounts from shop chests and buy orders now fill your free space and the rest waits for you, instead of dropping on the ground.
- **Plots:** a plot reset or upgrade that a server restart interrupted now finishes by itself (or the upgrade is refunded).
- **Main Menu:** fixed being stuck on the join menu after closing a Social pop-up, Mail replies opening the wrong conversation, homes being replaced by a new home with the same name, and portals repeating. Home and warp teleports from /menu now use the normal 3-second teleport, and /back works after them.
- **Fairness:** fixed an elevator and a farming trick that created free items or money, and nobody leaves a minigame in Creative mode any more.
- **Also fixed:** the Main Menu music and pet bounce sounds sometimes not playing, Night Vision ending removing your other potion effects, and messages to a player whose name starts like another player's going to the wrong person.`,
  },
  {
    id: "2026-11-25-calls",
    title: "Calls",
    body: `You can now call your friends, just like a phone call, and add more friends to make a group call.
- **Call a friend:** tap **Call** in your DMs or on a friend's profile. The call opens on the Voice page, and only the people in the call can hear each other.
- **Group calls:** anyone in the call can tap **Add someone** to bring in more friends, up to 4 people.
- **When someone calls you:** you'll see who's calling on the website (with Answer and Decline), get a notification on your phone or computer if you've turned them on, and hear it ring in game.
- **In game:** \`/call <player>\` calls a friend, \`/call accept\` or \`/call decline\` answers, \`/call add <player>\` adds someone, and \`/call hangup\` leaves. You talk on galaxymc.us/voice on your phone or computer. Friends also have a Call button in Main Menu > Social.
- **Call history:** every call shows in your DMs: "Call · 12 min", "Missed call" or "Declined", with a Call back button.
- Calls are for friends. You can switch call notifications on or off in Account settings.`,
  },
  {
    id: "2026-11-25-short-mutes",
    title: "Shorter and custom mutes for staff",
    body: `Staff can now give much shorter mutes, or exactly the length they want.
- **Quick picks:** 1, 3 and 5 minutes join 10 minutes, 1 hour, 1 day, 7 days and 30 days.
- **Custom:** pick Custom and type any length, like 2m, 45m, 3h, 1h30m or 2d (up to 1 year).
- Works everywhere you mute: chat and voice mutes on the website, the player card in the Staff Panel, and /mod in game. The muted player is told exactly how long.`,
  },
  {
    id: "2026-11-25-calls-in-dms",
    title: "Calls now happen right in your messages",
    body: `Calls are now separate from voice chat, and they happen right where you are.
- **Call from your DMs or a profile:** tap **Call** and a small call bar appears at the bottom of the page (at the top on phones). Nothing else opens.
- **When a friend calls:** the call bar shows who's calling with **Answer** and **Decline**. Answering starts the call right there.
- **In the call:** see who's talking, mute yourself, add up to 4 people, or hang up, all from the call bar. If you open a profile during a call, tap **Join** on its call bar to keep talking.
- **Voice chat** (proximity and groups) is back to just voice chat, and calls don't use it any more.
- **In game:** \`/call\` works the same. You talk from your DMs on galaxymc.us, on your phone or computer.`,
  },
  {
    id: "2026-11-25-sift-finishing",
    title: "The Sift is being finished",
    body: `We're putting the finishing touches on The Sift, and it now completes itself in the background.
- **Built from the middle out:** the landing area and the heart of the valley are finished first, then the land grows toward the cliffs.
- **Built at quiet times:** it builds only while the server is quiet and running smoothly, and pauses as soon as more players join, so your game isn't affected.
- **Its border is always right:** The Sift's border follows the valley at the foot of its red cliffs, all the way around, and always matches the land.
- **Opening soon:** the Main Menu shows how far along it is. When it's ready, **The Sift** card takes you straight there.`,
  },
  {
    id: "2026-11-25-pvp",
    title: "Introducing GalaxySMP PvP",
    body: `Our own PvP server is here, with arenas floating in space.
- **Free-for-all:** jump into the Potion, Classic, Sumo or Build arena any time. Kill streaks pay more. In Build, placed blocks fade after 10 seconds.
- **Duels and Ranked:** casual 1v1s in five kits (Potion, Classic, Sumo, Boxing and Build), or ranked duels for a rating and a tier from Bronze up to Galaxy. Challenge anyone with \`/duel <name>\`.
- **Party fights:** split your party into two teams, or have a party free-for-all.
- **Events:** staff host Sumo events and Knockout tournaments in the Starfall Colosseum. The last player standing wins $300.
- **Kit Editor:** put each kit's items where you like them, and every match uses your layout.
- **On your profile:** your rating, tier, wins, kills, best streak and recent matches, plus new PvP leaderboards. Wins count toward the season pass, and five new achievements are waiting.
- **Effects:** your kill and victory effects play in PvP too, and two new ones are in the Store: Galaxy Burst and Confetti.
Find it on the Main Menu under **Play > PvP**. It opens as soon as its arenas finish building. Your survival items are kept safe while you play and come back when you leave.`,
  },
  {
    id: "2026-11-26-blub-piles",
    title: "Blub piles in the Sift",
    body: `Keep an eye out in the Sift: now and then, wild Blubs resting close together climb on top of each other into a little pile.
- **Usually 2 or 3:** a tower of 5 is a rare sight.
- **Every Blub faces its own way:** they lean a little, and the ones at the bottom get squished.
- **Bump it:** walk into the pile or tap a Blub and they tumble off in every direction with a squeak. Leave them be and they climb down by themselves after a few minutes.
Only grown-up, untamed Blubs join a pile. Your own Blubs stay with you.`,
  },
  {
    id: "2026-11-26-blub-piles-lying",
    title: "Comfier Blub piles",
    body: `Blubs in a pile now lie down on each other with their little feet out in front, instead of standing on top of each other.`,
  },
  {
    id: "2026-11-27-partner-page",
    title: "Partner with GalaxySMP",
    body: `We've opened a new Partner page for communities and servers that want to work with us.
- **Partner:** cross-promotion, with a listing on the website and a shout-out here in #Updates.
- **Network Server:** bring your own server into our network, with GalaxySMP ranks and a small network logo on every player's screen.
- **Apply in a minute:** fill in a short form and chat privately with our staff. No account needed.
Find it at galaxymc.us/partner.`,
  },
  {
    id: "2026-11-27-map-addon-blocks",
    title: "The server map now recognizes every block",
    body: `The live map at galaxymc.us/map now shows blocks from our add-ons in their real colors. Custom blocks used to appear as plain grey stone. The server now reads each block's own texture, so builds look the way they do in game.
- **Both views:** the 2D map and the 3D view use the same colors.
- **Automatic:** new blocks are recognized the first time anyone builds with them.
- **Redrawing:** the land around players is refreshed gradually, so older areas update as people explore.`,
  },
  {
    id: "2026-11-28-partner-multiple",
    title: "Send more than one partner application",
    body: `The Partner page now takes more than one application from the same person.
- **Several servers:** send an application for each server or community you run.
- **Both options:** the same name can apply as a Partner and as a Network Server.
- **Your applications:** come back to the page any time to see every application you sent, its status, and a "New reply" marker when our staff has written back. Each one keeps its own private chat.
Find it at galaxymc.us/partner.`,
  },
  {
    id: "2026-11-28-chat-joins-leaves",
    title: "Joins and leaves now show in the website chat",
    body: `When someone joins or leaves the game, #Chat on the website now shows a small line, like "Steve joined the game".
- **Your own join message:** if you've set one from the Store, it shows there too, for example "has entered the galaxy!".
- **Quiet by design:** these lines never count as unread messages, never send notifications and clear out after two days.
- **No flicker:** if someone reconnects within a few seconds, nothing is shown.`,
  },
  {
    id: "2026-12-02-wrapped-animations",
    title: "Galaxy Wrapped is now more alive",
    body: `Your recap has a fresh look, with smoother motion from the first slide to the last.
- **A living night sky:** twinkling stars, drifting lights and shooting stars, and the whole sky pulses gently with the music.
- **Slides that flow:** each slide glides out and the next one comes in, with headings arriving word by word and everything appearing one piece at a time.
- **Numbers that count up:** hours, blocks and money count up and finish with a little sparkle.
- **Celebrations:** confetti for your player type and at the end, plus a burst for your gaming partner and achievements.
- **A nicer share card:** a new design with a glowing frame, colored stat cards and a spotlight on your player type. On a computer it tilts towards your mouse.
- **Gentle on request:** if your device is set to reduce motion, Wrapped plays without the moving parts and shows every number straight away.`,
  },
  {
    id: "2026-12-02-wrapped-recap",
    title: "Galaxy Wrapped: a richer recap",
    body: `Your recap now tells more of your story, with new slides and details.
- **Your year in months:** a chart of your playtime month by month (week by week in a 2-month recap), with your busiest one highlighted.
- **When you play:** your hour-by-hour pattern and your peak hour.
- **Dedication:** your longest streak of days in a row and your biggest single day.
- **How you stack up:** rings showing where you rank among all players in playtime, mining, building, fighting and earning.
- **More of what you did:** PvP and Bedwars games, new pets and collection items, your top three rarest achievements, and how many different players you shared the server with.
- **Compared with before:** how your playtime changed since your last recap, plus a fun comparison for your hours.
- **Server leaders:** a new slide with who mined, built, fought, earned and won the most.
- **Updated recaps:** if you've already watched yours, it's refreshed with the new details the next time you open it.`,
  },
  {
    id: "2026-12-02-wrapped-party",
    title: "Galaxy Wrapped now has a soundtrack and a whole new look",
    body: `Wrapped is louder, brighter and more fun to watch.
- **New music:** an upbeat dance track with a build-up, big drops and a breakdown, all made in your browser. The screen pulses with the beat and flashes when the music drops.
- **Living backgrounds:** every slide has its own moving scene, like a hyperspace jump, northern lights, a spinning sunburst, a glowing grid road and rolling waves.
- **Brighter colors:** new neon color palettes that glide from one slide to the next, with colorful icons, charts and neon-glow numbers.
- **Text with attitude:** headings now drop, spin, flip or zoom in letter by letter, with a wave of color running through them. Lines wipe open and every title gets a glowing accent bar.
- **Still gentle on request:** with reduce motion turned on you get the same colors and the same recap, without the moving parts.`,
  },
  {
    id: "2026-12-02-plot-photo-moderation",
    title: "Plot photos: new moderation tools",
    body: `Plot photos are for showing off your builds, and staff now have more ways to keep them friendly.
- **Removing photos:** staff can remove photos and descriptions that don't follow the rules. You get a notification if one of yours is removed.
- **Photo pauses:** if a player keeps adding unsuitable photos, staff can stop them from adding more for a while. You'll see how long and why when you open your plot's photos, and you can always take your own photos down.
- **A calmer map:** photos can be paused for everyone during a wave of trolling, so please keep photos about your plot.`,
  },
  {
    id: "2026-12-02-map-true-colors",
    title: "The live map shows every block in its real color",
    body: `The map on the website now draws each block the way it really looks.
- **True colors:** oak, birch and spruce planks, stone, deepslate and granite, wool and concrete all look like themselves, instead of being squeezed into a few paper-map colors. Blocks from add-ons use their own pictures.
- **Air is drawn as air:** empty space and the void now show as a dark sky color, so it's clear the place is empty and not just unexplored.
- **Fills in as you play:** each area is redrawn the next time someone explores near it, so the new look spreads across the map over time.`,
  },
  {
    id: "2026-12-02-map-redraw",
    title: "Redraw the whole map in one go",
    body: `The map no longer has to wait for players to walk around to show its new look.
- **One button:** the Control Panel now has a "Redraw the whole map" button on the Overview. The server goes through every area that is already on the map and draws it again with the current colors.
- **Gentle on the server:** it loads a few areas at a time, pauses whenever the server slows down, and never explores or creates new land. You can stop it at any time and start it again later: it carries on with what is left.
- **Shows its progress:** the Overview shows how many areas are done, and says when it has finished.`,
  },
  {
    id: "2026-12-03-server-stuff",
    title: "New #Server Stuff channel for server news",
    body: `There is a new temporary channel, **#Server Stuff**, right under #Announcements.
- **What it's for:** news about the server and how it's doing: restarts, maintenance, fixes and when things are back.
- **Who can post:** the GalaxySMP team posts there. Everyone can read it and react to messages.
- **Temporary:** we'll remove it once the server is steady again.`,
  },
  {
    id: "2026-12-03-new-look",
    title: "A brand-new look for GalaxySMP",
    body: `The whole website has been redesigned.
- **New home page:** a fresh front page with live server status, the server address and port in one tap, live player numbers and a clear tour of everything you can do on GalaxySMP.
- **A deep-space look everywhere:** new typography, softer glass cards, rounded buttons and a calmer, more polished feel on every page. Dark is now the default; you can still choose Light or Auto in **Account > Looks**.
- **Community chat, refined:** a calmer glass look for the channel list, messages and message box, with a clearer highlight for the channel you're in. In Light mode, pale rank colours are now easier to read.
- **Smoother on your phone:** layouts, menus and the footer were refined for small screens.
- **Same features:** your account, chat, Marketplace, Store and everything else work exactly as before.`,
  },
  {
    id: "2026-12-03-account-levels",
    title: "Account levels for new players",
    body: `To keep the community friendly and safe, accounts now have a level.
- **Level 1 (New):** every new account starts here. You can chat in the community, message your friends and staff, and reply to anyone who messages you first. Starting a conversation with a stranger and having more than 5 friend requests waiting at once need Level 2.
- **Level 2 (Member):** you get there automatically after 3 hours of play, once your account is a day old and has a clean record for 14 days. Staff and Galaxy+ and Galaxy Pro+ members are Level 2 from the start.
- **Your progress:** see exactly what is left in **Account > Privacy**.`,
  },
  {
    id: "2026-12-03-boss-raids",
    title: "Boss raids",
    body: `A new kind of event has arrived: boss raids.
- **How it works:** staff schedule a raid in the **Events** calendar. At the start time a huge boss appears and everyone fights it together. Join with **/raid**.
- **Live on the website:** the Events page shows the boss's health bar and the top fighters while the fight is on, and the raid history afterwards.
- **Loot for everyone who helps:** money and keys, with the most for the top fighters and a bonus for the final blow. If the boss gets away, fighters still get a small thank-you.
- **Leaderboards:** the new **Raids** tab ranks the most damage dealt to bosses, all time and this week.
- **Achievements:** four new ones, from your first raid to the final blow.`,
  },
  {
    id: "2026-12-03-co-op-dungeons",
    title: "Co-op dungeons",
    body: `Grab your friends and take on a dungeon.
- **Start one:** type **/dungeon**, choose **Easy**, **Normal** or **Hard**, and bring up to 3 friends with a party (Main Menu > Social). You can also go solo.
- **What's inside:** three rooms of monsters (the third with a mini-boss), then **The Hollow King**. Each gate opens when the room is cleared, and more players mean tougher monsters.
- **Three lives each:** if you are knocked out you restart at the room's entrance. Out of lives means out of the run, so look after each other.
- **Loot for every clear:** money and keys. The first 3 clears each day pay in full; after that the money is halved and there are no keys.
- **Leaderboards:** the new **Dungeons** tab shows the fastest clears for each difficulty, solo and in teams, and your best times are on your profile.
- **Achievements:** four new ones, including clearing Hard and clearing with a full party of four.`,
  },
  {
    id: "2026-12-03-calendar-progress-times",
    title: "Events calendar, achievement progress and busiest times",
    body: `Four new ways to plan your play and see how far you've come.
- **Events month calendar:** in **#Events**, switch from **List** to **Month** to see every event, Bedwars night, build contest, boss raid and stage on a calendar. Tap a day to read the details, set a reminder or add it to your own calendar.
- **Achievement progress:** locked achievements on a profile now show a progress bar, and a short **Next up** strip points to the ones you are closest to finishing.
- **Best times to play:** on the **Status** page, a weekly chart shows when the server is busiest so you can find a lively hour, or a quiet one.
- **Download my data:** in **Account**, under **Your data**, you can download a copy of your account information as a file. Passwords and sign-in secrets are never included.`,
  },
  {
    id: "2026-12-03-finishing-touches",
    title: "A refreshed look across the website",
    body: `More of the website now shares the same cosmic look as the Home page, Store and Community.
- **Player profiles:** a new hero with a glowing banner, a quick stats strip and tidier sections.
- **Channels:** **News**, **Polls** and **Builds** have clearer cards, gradient poll bars and a highlighted Build of the Week.
- **Map and Voice:** a glass side panel and controls on the map, and refreshed call controls, member list and rooms on the Voice page.
- **Season Pass, Galaxy Wrapped, Crate Odds and gift cards:** richer progress bars, glowing reward cards, colour-coded crates and a friendlier gift page.
- Everything works in dark and light mode and on phones.`,
  },
  {
    id: "2026-12-03-bring-your-pets",
    title: "Bring your pets to you with /pet",
    body: `Named Penguins, Dumplings and Blubs now come when you call them.
- **/pet:** opens a list of your named pets. Tap one to bring it to you, or choose **Bring everyone**.
- **/pet <name>:** brings one pet, for example **/pet Bubbles**. A shortened name works too. **/pet all** brings every pet at once.
- **Far away is fine:** the server remembers where each pet was last seen and loads that spot for a moment, so a pet left behind on an old adventure still finds its way to you.
- **Good to know:** pets stay out of spawn and can't cross into another dimension, and you can call every few seconds. A pet that hasn't been seen since this update is remembered the first time you are near it.
- Your **Pets** page in the Profile menu now reminds you about the command.`,
  },
  {
    id: "2026-12-04-new-server-port",
    title: "GalaxySMP has a new port: 1025",
    body: `The server address stays the same, but the **port is now 1025**.
- **Address:** galaxymc.smp.live
- **Port:** 1025
- **Already saved the server?** Open **Play > Servers**, edit GalaxySMP and change the port to **1025**.
- **Console players:** if you join through a friend or the Galaxy Cube, nothing changes on your side.
- The Join page, Status page and the in-game help already show the new port.`,
  },
  {
    id: "2026-12-04-pets-play",
    title: "Pets that play, stay safe and can stay little",
    body: `Your Penguins, Dumplings and Blubs now have a life of their own.
- **Playtime:** give your pets a little room with water, ice, trees, fish and other pets, and they will go off and play: splashing in the water, sliding across the ice, chasing fish, hopping around trees and frolicking with friends. Playing fills their **Fun** meter, which you can see in **/pet**, and keeps them in good health. A bare pen leaves them bored.
- **Smarter pets:** they stop at the edge of a drop that is too high to jump, and a penguin that still falls from up high flaps its wings and lands safely.
- **Stay little forever:** open **/pet**, tap a pet and choose **Keep little forever**. Choose **Let it grow up** to change your mind.
- **More freedom:** pets now follow you only when you are more than 12 blocks away. **/pet** brings them back whenever you like.`,
  },
  {
    id: "2026-12-04-community-emoji-drafts",
    title: "Community: emoji picker, drafts and picture viewer",
    body: `Community chat is now more comfortable to use, on computers and on phones.
- **Emoji picker:** tap the smile button next to the message box to search emoji, browse them by group, find the ones you used lately and use the GalaxySMP emoji. Or type **:** and a few letters (like **:fire**) and pick from the list.
- **React with any emoji:** tap **React** on a message, then **+** to choose any emoji, not only the first six.
- **Big emoji:** a message with just a few emoji now shows them large.
- **Drafts:** what you started typing is kept for each channel, so switching channels or reloading the page no longer loses it.
- **Picture viewer:** tap a picture to see it large, then swipe or use the arrow keys to move through the pictures in the channel.
- **Copy text and copy link:** the **...** button on a message copies its text, or a link that opens the channel right at that message.`,
  },
  {
    id: "2026-12-04-pet-habitats-steadier-server",
    title: "Pet habitats, a fresh look for menus and a steadier server",
    body: `A big round of care for your pets, the in-game menus and the server itself.
- **Pet habitats:** every pet now has a natural habitat. **Penguins** love an icy shore (water, ice, snow and fish), **Dumplings** a sunny meadow (grass, flowers, trees and friends) and **Blubs** a glowing grove (trees, moss, grass and friends). A pet that spends time in a spot it likes gets used to it and becomes **settled in**: New here, Settling in, At home, Totally settled. Settled pets have more fun, play more often, get bored more slowly and heal a little.
- **A home for each pet:** open **/pet**, tap a pet and choose **Set its home here**. **Send home** walks a pet back to its home.
- **A new pet manager:** **/pet** now shows every pet with its mood and how settled in it is. Each pet has its own page with its Fun meter, its Habitat (what it likes around it, and what to add) and its Home. **Habitat guide** explains what each kind loves.
- **A fresh look for in-game menus:** the Shop, Auction House, Daily Reward, Quests, Achievements, Stats, Jobs, Warps, Plots, Crates, Cosmetics, PvP, Bedwars and Help now share one clean layout: a coloured title, a short line of explanation, clear sections, progress bars and the same Back and Close buttons everywhere.
- **A steadier server:** we went through the whole plugin to remove everything that could stop or slow the server down. Pets, player menus and website replies now always look a player up again before touching them, the live map and the Sift builder pause when the server is busy, low on memory or short of disk space, and a planned restart can no longer run twice. Nightly backups now check that the world is really ready, always release it afterwards, and clean up after themselves.
- **Holidays on the website:** the Jewish holiday decorations were redesigned. The logo gets a small holiday emblem, and the home page shows a calm greeting band with the holiday name, its dates and a candle row for Chanukah. You can close it for the rest of the holiday.`,
  },
  {
    id: "2026-12-04-pet-settle",
    title: "Pets: stand in their room and type /pet settle",
    body: `Giving a pet a habitat is now a single command.
- **/pet settle:** build the pet a little room (a pond, ice, trees, fish, friends), stand inside it and type **/pet settle**. The pets close to you look around, tell you what they recognise ("It spots a pond, ice and trees") and make the place their home.
- **Settles in faster:** a pet that likes the place starts out already a little used to it, and gets more at home the longer it lives there. A bare room still becomes a home, with a tip about what to add.
- **Choose who:** **/pet settle Bubbles** settles one pet by name, even if it is far away. **/pet settle all** settles every pet you have.
- **In the menu:** the new **Settle in here** button in **/pet** does the same.`,
  },
  {
    id: "2026-12-04-pet-fish-crash-fix",
    title: "Server stability: a crash fix for pets playing near fish",
    body: `A rare server crash has been fixed.
- **The cause:** a pet that started playing with a fish could, in a very small number of cases, touch that fish a moment after it had despawned. The plugin now remembers only where the fish was, looks the fish up again each time, and stops playing if it has gone.
- **Safer pets:** pet effects, particles and messages now confirm the pet is still in the world before they use it.
- **Plugin update:** this ships in **GalaxyLink 2.104.1**. Replace the plugin file on the server and restart once to use it.`,
  },
  {
    id: "2026-12-04-pets-live-at-home",
    title: "Pets: they live at home and explore their whole room",
    body: `Pets are now smarter about the place you give them.
- **They stay home:** a pet whose home you chose with **/pet settle** (or its page in **/pet**) now lives there. It no longer follows you around or teleports to you while you build somewhere else. **/pet follow Bubbles** lets one come along again, and **/pet stay Bubbles** sends it back to its home. Calling a pet with **/pet Bubbles** makes it follow you until you send it home.
- **They explore the whole room:** a pet at home now looks across its entire room for water, ice, snow, trees and fish, and walks there to play, around walls and fences. Penguins also love playing in the snow.
- **They find their way back:** a pet that wanders too far from its home walks back, and a pet that is shut out goes home.
- **A fairer habitat score:** a pet at the far end of its room is judged by the room it lives in, not by the spot it happens to stand on.
- **Needs the add-on:** this uses **behavior pack 1.0.36** (in the new GalaxySMP.mcaddon) together with **GalaxyLink 2.105.0**.`,
  },
  {
    id: "2026-12-06-chanukah-redesign",
    title: "A brighter Chanukah on the website",
    body: `The Chanukah look has been redesigned.
 - **A real chanukiah:** a large, hand-drawn chanukiah with blue-white candles. Only tonight's candles are placed, the newest is lit first, and the flames light up one after another.
 - **A new greeting banner:** deep blue with gold, with a new line for each of the eight nights and the night counter lit up.
 - **A festive home page:** the chanukiah glows in front of the planet, with floating stars of David and dreidels and a gentle golden sparkle. Everything is switched off for visitors who prefer reduced motion, and it works in dark and light mode and on phones.`,
  },
  {
    id: "2026-12-06-laptop-block",
    title: "New in game: the Laptop",
    body: `A modern laptop is now available as a decoration.
- **What it looks like:** a thin silver laptop with a galaxy desktop on its screen, a backlit keyboard with a trackpad, and a glowing planet on the lid. It faces you when you place it, so it sits nicely on desks and in offices, bedrooms and shops.
- **Where to get it:** buy it in **/shop** under **Decoration**, or craft it: a glass pane on top, redstone in the middle with an iron ingot on each side, and a full row of iron ingots underneath.
- **Needs the add-on:** this uses **blocks pack 1.0.37** and **icons pack 1.34.0** (both in the new GalaxySMP.mcaddon) together with **GalaxyLink 2.107.0**. Players will download the updated pack the next time they join.`,
  },
  {
    id: "2026-12-06-pets-hello-play",
    title: "Pets: hello, tricks and happy faces",
    body: `Pets have more to do, and you can see how they feel.
- **A warm welcome:** a pet that lives at its home runs over, hops for joy and shows hearts when you come back after a few minutes away.
- **Play with your pet:** the new **Play** button on a pet's page in **/pet** (or **/pet play Bubbles**) makes it trot over, spin around, hop and show off a trick. It fills its Fun meter, and it needs a short rest before the next trick.
- **Moods you can see:** an overjoyed pet shows hearts now and then, and a happy pet sparkles.
- **Plugin update:** this ships in **GalaxyLink 2.107.0**. Replace the plugin file on the server and restart once to use it. No new add-on is needed for this part.`,
  },
  {
    id: "2026-12-06-pixel-cosmos",
    title: "A brand new look for the website",
    body: `Every page of the website has been redrawn with a new pixel-art look. It is the same GalaxySMP space theme and colours, with new shapes, type and artwork.
- **A pixel sky:** the background is now a hand-drawn nebula with twinkling pixel stars, in both Dark and Light mode.
- **New home page art:** a pixel planet with its ring, and floating diamond, amethyst, emerald and gold blocks.
- **Clean buttons and pixel cards:** buttons are round and flat, and cards have crisp pixel outlines with a hard shadow.
- **New headings:** bold page and section headings, pixel-style card titles, and a floating menu bar at the top of every page. All other text keeps its familiar look.
- **Easy on phones:** the new look fits phone screens, and animations stay still if your device asks for reduced motion.`,
  },
  {
    id: "2026-12-06-in-game-redesign",
    title: "A new look in game: menus, icons, blocks and pets",
    body: `The in-game art has been redrawn to match the website's new look. It keeps the GalaxySMP space theme and colours, with new shapes, shading and detail.
- **Menus:** buttons, panels, cards and dialogs have crisp bevelled pixel edges, and the menu backgrounds have new stars and nebula clouds. The GalaxySMP logo is unchanged.
- **Icons:** all rank badges, staff icons, voice chat icons, the sidebar and ping icons, the Play screen pictures and the holiday pictures have a new hand-drawn look. The Border Axe, Portal Axe and Menu item were redrawn as well.
- **Blocks:** the Minigame Computer and the Computer are now sleek all-in-one desktop computers, and the Laptop is slimmer. All three have clean, modern screens.
- **Pets and snacks:** dumplings and blubs have new faces and details, and the potato chip bags and the dumpling treat were redrawn. Penguins keep their classic look.
- **Website:** the rank, voice and Play pictures on the site were updated to match.
- **Needs the add-on:** this uses **blocks pack 1.0.45** and **icons pack 1.42.0** (both in the new GalaxySMP.mcaddon). Players will download the updated packs the next time they join.`,
  },
  {
    id: "2026-12-06-pets-know-their-place",
    title: "Pets know which habitat is theirs",
    body: `Pets now understand which kind of place suits them, instead of wandering wherever they like.
- **They know their own side:** a penguin that lives at home knows its icy shore with water, ice and fish. If it wanders into a blubs' grove, or a blub ends up on the ice, it notices within seconds and walks back to its own part of the room.
- **No more pointless trips:** pets no longer set out for trees, water or snow in a place that belongs to another kind of pet.
- **Fewer complaints:** a pet that can walk back no longer says it isn't comfortable. It only gives its building advice when it has nowhere better to go. Pets that follow their owner are never pulled away from them.
- **Plugin update:** this ships in **GalaxyLink 2.111.0**. Replace the plugin file on the server and restart once to use it.`,
  },
  {
    id: "2026-12-06-modern-decor-blocks",
    title: "New decoration blocks: TV, Game Console, Tablet and Smart Speaker",
    body: `Four new everyday gadgets are available for your builds. They look like the real thing, with clean modern designs.
- **TV:** a flat-screen TV on a stand.
- **Game Console:** a sleek console with a glowing power light.
- **Tablet:** a slim tablet standing on a desk.
- **Smart Speaker:** a fabric speaker with a soft light ring.
- **Where to get them:** open /shop and choose Decoration, or craft them at a crafting table. They face you when you place them.
- **Needs the add-on:** this uses **blocks pack 1.0.45** and **icons pack 1.42.0** (both in the new GalaxySMP.mcaddon), and **GalaxyLink 2.111.0** adds them to the shop. Existing shops get the four blocks added once, and your own prices are kept.`,
  },
  {
    id: "2026-12-06-bunnies",
    title: "Meet the Bunnies, a new kind of pet",
    body: `Bunnies join the Penguins, Dumplings and Blubs as pets you can tame, name and look after.
- **Minecraft's own rabbit look:** Bunnies use the game's original rabbit model and coats: brown, white, black, black and white, gold, and salt and pepper. Babies are tiny rabbits too.
- **How to get one:** hand a wild Bunny a carrot or a golden carrot. Wild Bunnies live on mossy, grassy ground. A carrot is never used up on someone else's Bunny.
- **Their favourite place:** a "Clover burrow" with plenty of grass or moss, flowers (dandelions most of all), a veggie patch or hay bales, a cozy nook with a roof or hedge over it, a Bunny friend and room to hop. They don't like lots of water, lava, fire or cactus, and a wolf or fox close by scares them. Open /pet and pick a Bunny to see how it feels and what to add.
- **Moss counts as grass:** moss blocks and moss carpet count as grass for pets. They stay green in every biome, so they work well in the Dappled Forest.
- **Needs the add-on:** this uses **blocks pack 1.0.45** and **icons pack 1.42.0** (both in the new GalaxySMP.mcaddon) and **GalaxyLink 2.111.0**. Replace the plugin file on the server and restart once to use it.`,
  },
  {
    id: "2026-12-06-partner-network-list",
    title: "Network Servers can now appear on the Partner page",
    body: `The Partner page can now list the servers on our network, each with its name and a short description.
- **How it works:** the owner switches a Network Server on from the Control Panel (Join requests, Partners) and writes its description.
- **Private by default:** a server stays hidden until it is switched on, and only its name and description are shown.`,
  },
  {
    id: "2026-12-06-remove-pets",
    title: "Remove a pet, and pets that die leave My Pets for good",
    body: `Looking after your pet list is easier now.
- **Remove button:** open /pet, pick a pet and tap **Remove**. After you confirm, the pet is taken out of the world and your pet list for good, and it never comes back. A pet that is far away disappears as soon as that land loads.
- **When a pet dies:** it leaves My Pets straight away, in game and on your website profile, and you get a short message. It can't reappear later.
- **If a pet goes missing:** a pet that vanishes while you are standing next to its spot is taken off the list too.
- **Website list:** if the website could not be reached when your list changed, it is told again a little later.
- **Needs:** **GalaxyLink 2.111.0**. Replace the plugin file on the server and restart once.`,
  },
  {
    id: "2026-12-07-calmer-look",
    title: "A calmer look for the website",
    body: `The website keeps its pixel sky, planet and blocks, with a quieter finish.
- **Nothing blinks:** the stars and the little status dots stay still, and the floating planet, blocks and labels on the home page now drift smoothly.
- **Lighter outlines:** cards, chips and inputs use thin outlines and soft shadows instead of heavy borders and hard offset shadows.
- **Cleaner buttons:** the faint lines along the top and bottom of the blue buttons are gone.
- **Taller screens:** the sky now fills the whole height of a phone screen, without a hard edge part-way down.`,
  },
  {
    id: "2026-12-07-refined-top-bar",
    title: "A refined top bar",
    body: `The bar at the top of every page has a tidier, more consistent look.
- **One shape:** a softly rounded bar with a single thin outline, and the search, notifications, profile and Sign in buttons now share the same size, outline and hover.
- **Clearer current page:** the page you are on is marked with a quiet highlight instead of a bright block.
- **Cleaner scrolling:** as you scroll, a soft fade sits behind the bar so text never pokes out around it.
- **Small phones:** everything now fits inside the bar, including Sign in on the narrowest screens.
- **Home page:** a hard line of glow that showed under the bar on phones is gone.`,
  },
  {
    id: "2026-12-07-no-holiday-decorations",
    title: "Holiday decorations removed",
    body: `The holiday decorations are gone: the gold emblem next to the logo, the greeting band and menorah on the home page, and the holiday picture and greeting on the in-game Play screen.
- **Loading screens stay:** on Jewish holidays, New Year and the first day of each season, a holiday block still appears while pages load.
- **Control Panel:** the "Holiday decorations" switch is removed, since there is nothing left to turn on or off.`,
  },
  {
    id: "2026-12-07-stages-seek-bar",
    title: "Stages: the listening bar now follows the episode",
    body: `In Community > Stages, the knob on the player's listening bar now moves along as an episode plays, including podcasts recorded live on a stage.
- **Drag to jump:** drag the knob (or tap the bar) to skip to any part of the episode, and it keeps moving from there.
- **Clearer bar:** the part you have already heard is filled in, and the time shows how long the episode is.`,
  },
  {
    id: "2026-12-07-wrapped-rewind",
    title: "Galaxy Wrapped: now a playable, Minecraft-style rewind",
    body: `Galaxy Wrapped has been rebuilt as an interactive recap of your year on GalaxySMP.
- **Minecraft look:** every part of the recap now has its own pixel scene (night sky, hills, caves, the Nether, the End and the ocean), block and item icons, and a hotbar along the bottom that you can use to jump between sections.
- **Things to play with:** mine a block, open a chest, craft your player type and answer a quick quiz about your own year. Collect the green orbs and finish games to earn XP and level up.
- **Advancements:** milestones such as hours played or mobs defeated pop up as advancements while you watch.
- **Sound:** short block-style sound effects join the music. Both follow the existing sound button.
- **Share card:** the picture you can share now matches the new look and shows your XP level.
- **Small screens and reduced motion:** slides resize to fit small phones and phones held sideways, and people who prefer less motion get the calm version without floating orbs.`,
  },
  {
    id: "2026-12-10-soft-cosmos-redesign",
    title: "A fresh, easier-on-the-eyes look for the whole site",
    body: `The website has a new design that is calmer and more modern, in dark and light mode.
- **Softer background:** the busy pixel night sky is gone. The page now rests on a smooth, gentle blue wash with no stars or dots. Chat has a calm, solid backdrop.
- **A calmer home page:** the pixel planet and floating blocks were replaced by a soft glowing planet.
- **Softer colors and type:** a gentler midnight blue, softer white text, lighter headlines and rounder corners.
- **Fixed buttons:** the shiny gradient buttons are now clean, solid buttons with clear hover, pressed and keyboard-focus states. Selected tabs and filters use the same blue.
- **Everywhere:** it covers the home page, store, rules, leaderboards, status, account, community chat and the rest, and it works with Season Pass website themes.`,
  },
  {
    id: "2026-12-10-soft-gradients",
    title: "A richer, more polished look",
    body: `The calm new design now has more depth, while staying easy on the eyes.
- **Soft gradients:** a smooth blue-to-violet sky, gently lit cards, and colourful panels for Voice and the Join call-to-action. Buttons stay solid and clean.
- **A new planet:** the home page planet has more depth, a lit edge and a thin ring.
- **Light mode:** the same polish, with bright cards and soft colour washes.`,
  },
  {
    id: "2026-12-10-original-hero",
    title: "The original home page hero is back",
    body: `The top of the home page is back to how it first looked.
- **The hero:** the big GalaxySMP logo, "A Minecraft community for Bedrock players." and the Server details card with the address, port and edition.
- **The sky:** the original night-blue background, with its soft blue and violet glows.`,
  },
  {
    id: "2026-12-10-gradient-buttons",
    title: "Gradient buttons",
    body: `Buttons across the site now have smooth blue-to-violet gradients.
- **Everywhere:** main buttons, secondary buttons, selected tabs and filters, in dark and light mode.
- **Clean:** no shiny strips or lines, just a soft gradient. Season themes tint the gradient with their own colour.`,
  },
  {
    id: "2026-12-10-gradient-background",
    title: "A gradient background",
    body: `The site background is now a smooth gradient: deep blue into indigo and violet, with soft glows. Light mode has a matching soft blue-to-lavender gradient.`,
  },
  {
    id: "2026-12-10-discord-style",
    title: "A clean, colourful look inspired by Discord",
    body: `The site now has a cleaner layout and simpler type, inspired by Discord, with plenty of colour.
- **Colourful:** a blue-to-violet gradient background and gradient buttons, in dark and light mode.
- **Clean:** simple headings, rounded buttons and a tidy top bar.
- **Community chat:** the channel list, messages and member list follow Discord's layout, in deep indigo.
- **Season themes** keep their own accent colour.`,
  },
  {
    id: "2026-12-13-mobile-polish",
    title: "Better on phones: Store, Direct Messages and Community",
    body: `The whole site has been tidied up for phones, with the most work on Community and Direct Messages.
- **Direct Messages:** a slimmer header with a one-tap back arrow, a status line that no longer wraps, roomier message bubbles, and a message box with a bigger Send button that stays clear of the phone's bottom edge.
- **Friends:** a friend's name is no longer cut off. The Accept, Decline and Message buttons sit on their own line.
- **Store:** fixed the page being slightly wider than the screen, so it no longer wobbles sideways.
- **Easier to tap:** small buttons and toggles are larger on touch screens, taps respond right away without a double-tap delay, and text boxes no longer make the page zoom in when you tap them.`,
  },
  {
    id: "2026-12-13-aurora-cotton-candy",
    title: "New look: Aurora and Cotton Candy",
    body: "The whole website has a new look. Dark mode is now Aurora, with deep teal-navy skies drifting into violet and glowing mint and cyan accents. Light mode is Cotton Candy, with soft pink, lavender and sky-blue pastels and bubblegum buttons. Buttons, cards, the Community chat and Direct Messages all use the new colours, and season themes still work.",
  },
  {
    id: "2026-12-13-aurora-lock-wrapped",
    title: "Aurora look for the closed page and Galaxy Wrapped",
    body: "The page shown while the site is closed and Galaxy Wrapped now match the new Aurora look. The closed page has the aurora sky and a teal-and-violet planet, and follows your device's light or dark setting (Cotton Candy in light). Wrapped uses Aurora colours for its story slides and the pixel night sky.",
  },
  {
    id: "2026-12-13-aurora-account-staff",
    title: "Aurora look for Account settings and the staff area",
    body: "Account settings and the staff area now match the Aurora look (Cotton Candy in light mode). Side menus, selected sections, tabs, badges, tables and pop-up cards use the new teal-and-violet colours, and the buttons are smooth gradients.",
  },
  {
    id: "2026-12-13-premium-polish",
    title: "A more premium look",
    body: "The whole site has a richer, more refined finish. Headings use Space Grotesk again, the night sky is deeper with a faint starfield, and the top bar is a full-width frosted-glass bar. Cards have softer corners with a glassy edge and lift gently when you hover, and buttons are round with a soft glow. Aurora in dark mode and Cotton Candy in light mode keep their colours.",
  },
  {
    id: "2026-12-13-light-aurora",
    title: "Light mode is now Light Aurora",
    body: "Light mode has moved from pink to a light version of Aurora: soft mint, sky and lavender backgrounds with white cards, teal accents and the same teal-to-violet gradient buttons as dark mode. The closed-site page, Community, Account and the staff area follow along.",
  },
  {
    id: "2026-12-13-polish-pass",
    title: "Polish pass: readability and phone layout",
    body: "A full tidy-up across the site. Text is easier to read in light mode (crate key names, Coming soon tags and the Cube label), header buttons are bigger on small phones, and the footer lines up neatly on phones. In Community on phones, Direct Messages and Friends no longer show the channel list faintly behind them, and the Send button always shows its arrow.",
  },
  {
    id: "2026-12-13-stock-market",
    title: "New: the Stock Market",
    body: "The Marketplace has a new Stocks tab. Start your own company or shop with some starting money, or buy shares in other players' businesses and watch the price move as people trade. Every company has 1,000 shares, prices rise when people buy and fall when they sell, and each trade has a small 2% fee. Founders can pay dividends to their shareholders. You can earn money or lose it, so only invest what you can afford to lose. Buying and starting a company needs the game server online.",
  },
  {
    id: "2026-12-13-stock-offline",
    title: "Stock Market works while the server is offline",
    body: "Starting a company, buying shares and paying dividends no longer need the game server to be online. If it is offline, the action waits under \"Your recent actions\" in the Stocks tab and goes through by itself within a few minutes of the server coming back. Your money is only taken at that moment, and you can cancel a waiting action at any time. Waiting actions are cancelled after 48 hours.",
  },
  {
    id: "2026-12-13-stock-pro",
    title: "Stock Market: orders, watchlist and market stats",
    body: "The Stocks tab now works more like a real exchange. Place limit orders (buy when the price falls to your price, sell when it rises to it) and stop-losses (sell automatically if the price drops). They are checked every few minutes and last 30 days. Star companies to build a watchlist, see price charts for 1 day, 1 week, 1 month or all time, all-time high and low, and dividend yield. There is also a Galaxy Market summary (total value, how many are rising or falling), a history of your trades and dividends, and a Top investors list.",
  },
  {
    id: "2026-12-13-company-communities",
    title: "Company communities, and a security tune-up",
    body: "Every company on the Stock Market now has its own small community, right inside the company page (Stocks tab > open a company > Open community). It has a Board for messages and announcements and a Members list, with three simple roles: Founder, Co-Founder and Shareholder. Only people who own shares can read or post. The Founder can name up to three Co-Founders; Founder and Co-Founders can post and pin announcements and remove posts. Behind the scenes we also tightened security: moderators only see moderation entries in the audit log, staff whose rank is changed reconnect with their new permissions straight away, the server health page shows details only to the owner, and reports and hidden channels respect staff-only privacy.",
  },
  {
    id: "2026-12-13-company-slots",
    title: "Company limits by plan, and Company slots in the Store",
    body: "How many companies you can run on the Stock Market now depends on your plan: Free 1, Galaxy+ 3 and Galaxy Pro+ 5. Need more? The Store has a new Company slots shelf: 1 extra company for $1.00, or save with bundles: 3 slots for $2.50, 5 for $4.00 and 10 for $7.00. Bought slots are yours to keep and add on top of your plan. Companies that were already running are not affected.",
  },
  {
    id: "2026-12-13-companies-channel",
    title: "The Stock Market has its own channel: #Companies",
    body: "The Stock Market moved out of the Marketplace into its own channel, #Companies, in the Market category. Everything is the same: start a company, trade shares, set limit orders, follow your watchlist and open each company's community. Old links to Marketplace > Stocks open #Companies automatically.",
  },
  {
    id: "2026-12-13-company-management",
    title: "Companies: management, filing fees, private companies and employees",
    body: "#Companies has a cleaner layout with Market, Portfolio, My companies, Activity and Leaders tabs, plus search and industry filters. Founders and Co-Founders get a Manage dialog: hire employees with a job title and a wage and run payroll once a day, invite people to a private company, rename it, switch it between public and private, change its industry, read the activity log, and close it after the first 3 days (shareholders are paid out). Starting a company now has a filing fee of 2% of the starting money (minimum $50, maximum $2,000), shown before you confirm. Renaming costs $500 and switching public or private costs $100. Private companies are only visible to their shareholders, employees and invited players. Employees can join their company's community. Fees and payroll are paid from your in-game balance, so the game server needs to be online and GalaxyLink 2.112.0 installed.",
  },
  {
    id: "2026-12-14-company-business-tools",
    title: "Companies: profiles, products, news and a job board",
    body: "Founders and Co-Founders can now give their company a public profile with an icon, a tagline and where to find it in game, list up to 20 products or services with prices, and post company news. Founders can also post jobs. Players who can see the company can apply, and the Founder can hire or decline from Manage > Jobs; hiring gives the person the job's title and wage. Everything is on the company page and in the Manage dialog. None of this moves money, so it works even when the game server is offline.",
  },
  {
    id: "2026-12-14-company-manage-refined",
    title: "Companies: simpler management",
    body: "Managing a company is now organised into four tabs. Overview shows your cash, share price, team and payroll at a glance, a To do list (job applications waiting, payday ready, missing profile) and recent activity. Team has your employees, payroll, open jobs and applications together. Storefront holds your profile, products and news. Settings has rename, public or private, industry, invites and closing the company. In My companies, a company that needs you is marked on its Manage button and on the tab.",
  },
  {
    id: "2026-12-14-companies-app",
    title: "Companies is now its own app",
    body: "Companies has a new full-screen layout. A top bar has a Back button that returns you to the channel list and a + button to start a company, and a bottom navigation bar switches between Market, Portfolio, Mine, Activity and Leaders. A red dot on Mine means one of your companies needs you. Summary cards show only where they help, and your own companies are grouped into single cards with Manage and Community buttons.",
  },
  {
    id: "2026-12-14-company-b2b",
    title: "Companies: business to business, partnerships and reviews",
    body: "Companies can now do business with each other. The new B2B tab has a business board where public companies post what they offer or need (listings last 30 days), invoices between companies, and partnerships. Invoices are up to $5,000: the other company's Founder pays from their in-game balance and the seller receives the amount minus a 1% fee. Partnership requests must be accepted, and partners are shown on each other's company page. Players can also leave a 1 to 5 star review on any company they can see (one each, editable), and company pages show how many people follow them. Paying an invoice needs the game server online. The bottom bar now has Market, Portfolio, B2B, Mine and More (Activity and Top investors).",
  },
  {
    id: "2026-12-14-business-channel",
    title: "#Companies is now #Business",
    body: "The #Companies channel has been renamed #Business, since it now covers companies, shops, employees, invoices, partnerships and the business board. Old links to #Companies still open it. Everything inside works the same.",
  },
  {
    id: "2026-12-14-business-extras",
    title: "Business: rankings, badges, review replies and a ledger",
    body: "More for #Business. Company pages now show badges earned automatically (Hiring, Employer, Well connected, Top rated, Popular, Trusted seller, Veteran), and Founders and Co-Founders can reply to customer reviews. You can send an invoice or ask for a partnership straight from another company's page. The Manage overview has a 30-day ledger of invoices paid to you and by you, and warns you about invoices waiting to be paid. Under More there is a new Rankings view: top sellers, top rated and most followed companies.",
  },
  {
    id: "2026-12-14-galaxy-business-app",
    title: "Galaxy Business: a separate app for companies, with BIZ+ and BIZ Pro+",
    body: "Companies now have their own home at biz.galaxymc.us, a separate installable app with a calmer, more professional design. Discover companies, open full business profiles (cover and brand, key numbers, price chart, products, team, reviews, careers and partners), trade shares, run your own businesses and use the business network. Sign in with your normal GalaxySMP account, then add it to your home screen from your browser menu (Share > Add to Home Screen on iPhone). Your Galaxy plan now carries over: Galaxy+ is BIZ+ and Galaxy Pro+ is BIZ Pro+. BIZ+ adds more employees, products, listings and jobs, invoices up to $15,000 with a 0.5% fee, cover colours and a contact line. BIZ Pro+ adds the most room, invoices up to $50,000 with no invoice fee, a custom accent colour, analytics (profile views, trading volume, audience) and featured placement in Discover.",
  },
  {
    id: "2026-12-14-galaxy-id",
    title: "Galaxy Business: sign in with Galaxy ID",
    body: "The Galaxy Business app (biz.galaxymc.us) no longer asks for your username and password. If you are already signed in on galaxymc.us, tap Sign in with Galaxy ID and you are in straight away, with nothing to type. If you are not, sign in on galaxymc.us once (two-step sign-in included) and try again. The app only receives a one-time sign-in that lasts two minutes and never sees your password. There is also a Sign out button in the app.",
  },
  {
    id: "2026-12-15-galaxy-business-v2",
    title: "Galaxy Business 2.0",
    body: "Galaxy Business (biz.galaxymc.us) has a new Home screen with a daily briefing, a workspace for every company you run or work at, and a lot more. Money: recurring invoices, quotes and orders, bulk orders with volume discounts, escrow, company loans and a profit and loss report. Team: roles and permissions, shifts and time off, bonuses, raises and private reviews, referral hiring, and a work history on player profiles. Reputation: verified companies, a trust score, disputes, search filters with saved searches, and company themes with a pinned announcement. Investing: dividend history and a standing dividend, share splits, buybacks and shareholder votes. Insights: price alerts, a watchlist, a weekly digest, portfolio insights and company analytics. The app also works offline for what you last opened, sends alerts to your phone, shares company cards, and staff can freeze a company and see an activity log. The #Business channel in the community is now just the stock market, with a button to get the Galaxy Business app.",
  },
  {
    id: "2026-12-16-galaxy-business-marketplace",
    title: "Galaxy Business 3.0: talent, projects and showcase",
    body: "Galaxy Business (biz.galaxymc.us) has a new look and a marketplace. Talent: freelancer profiles with services, a portfolio, skill badges and talent levels. Projects: post a job, get proposals and pay in safe milestones with revisions and disputes. Showcase: an image feed of the best work, with collections you can follow and weekly awards. Store: companies sell products with coupons, sales, stock, repeat orders and gift cards. Workspace tools: tasks, goals, notes, a calendar, customer notes, team chat and a weekly report. Plus: tips, sponsored spots, referrals, selling by the hour, pay-what-you-want, limited editions, share gifts and a cash calendar. New plans: BIZ Studio and BIZ Creator, a 7-day trial and the Founder badge. Press Ctrl or Cmd and K to jump anywhere. Money features need the game server online.",
  },
  {
    id: "2026-12-17-notifications-per-app",
    title: "Notifications are now separate for each app",
    body: "If you use both GalaxySMP and Galaxy Business, each app now only sends its own notifications. Business alerts such as invoices, payments, applicants and price alerts go to the Business app. Everything else, such as messages, events and the server status, goes to the GalaxySMP app. Open the Business app once so your phone is matched to it. If you only use one of the apps, you still get what you need.",
  },
  {
    id: "2026-12-20-bigger-menus",
    title: "Bigger, clearer menus in game",
    body: `Every pop-up menu in game is now bigger and easier to use.
- **More room:** menus open wider and taller, so text and buttons are easier to read and tap, especially on phones. They still leave the world visible around them.
- **Bigger buttons:** taller buttons with larger icons, and longer descriptions under each one.
- **One look everywhere:** Moderation, Ranks, Pets, Shop Chests, Crates, PvP, Bedwars, Minigames, Elevators, Parkour, Trades and more now share the same colours, headings and layout.
- **Easy to get around:** every page now has a Back or Close button in the same place at the bottom.
- **Clearer commands:** shorter descriptions when you type a / command.
- **Needs the update:** this uses **icons pack 1.43.0** (in the new GalaxySMP.mcaddon) and **GalaxyLink 2.113.0**. Players get the new pack the next time they join.`,
  },
  {
    id: "2026-12-20-business-in-game",
    title: "Run your business from inside the game",
    body: `Galaxy Business now has a menu in game. Type **/business** (or /biz) to open it.
- **Your companies:** see each one at a glance, with a note when someone applied for a job or payday is ready.
- **Start a business:** pick a name, ticker, industry and starting money. You see the filing fee and the total before you pay.
- **Your team:** hire a player with a job title and a wage, change a wage, or let someone go. Founders pay wages from the menu once a day.
- **Jobs and applications:** apply for a job at another company, and hire or decline people who applied to yours.
- **Shares:** buy or sell shares of any company you can see.
- **Same rules everywhere:** everything uses your Galaxy Business account, so changes show on biz.galaxymc.us straight away. Invoices, the store and the other bigger tools stay on the website.
- **Needs:** a linked account and **GalaxyLink 2.114.0**.`,
  },
  {
    id: "2026-12-20-giant-size",
    title: "New staff power: Giant size",
    body: `There is a new command, **/giant**, that makes you three times bigger. Your whole body, hitbox and stride grow together.
- **Who can use it:** nobody by default except the owner. To hand it out, add the **giant** command to a rank in the rank editor, like any other command. Taking it off the rank shrinks those players back.
- **Pick players up:** as a giant, hit or use (RT or LT on a controller) a player to pick them up. They are held in front of you and can't walk off or use commands while you hold them.
- **Eat them:** press RT or LT again to eat the player you are holding. They die, and chat shows who ate them.
- **Put them down:** crouch to set them down gently. Players are also let go after 45 seconds.
- **Fair play:** players in Bedwars, PvP or a dungeon can't be picked up, and giants shrink back if they join one. Type **/giant** again (or /giant off) to return to normal size.
- **Needs the update:** this uses **blocks pack 1.0.46** (in the new GalaxySMP.mcaddon) and **GalaxyLink 2.115.0**.`,
  },
  {
    id: "2026-12-21-giant-hitbox",
    title: "Giants now have a giant hitbox",
    body: `Giant size now changes your hitbox too, not just how you look.
- **Bigger hitbox:** a giant's hitbox is three times taller and wider, so other players hit the whole body and giants no longer fit through one-block gaps.
- **Back to normal:** /giant off returns the hitbox to normal size as well.
- **Needs the update:** this uses **blocks pack 1.0.47** (in the new GalaxySMP.mcaddon).`,
  },
  {
    id: "2026-12-21-app-style-menus",
    title: "A cleaner, modern look for every in-game menu",
    body: `Every menu in the game has a new design in the GalaxySMP colours, from the Main Menu to shops, plots, pets and confirmations.
- **Clean text:** menus use a smooth, modern font instead of the blocky one.
- **New windows and buttons:** dark navy windows with rounded corners, and each option is a row with an icon on the left and an arrow on the right.
- **New icons:** simple line icons replace the old pixel pictures (shop items still show the real item).
- **Main Menu:** buttons, server cards and tiles have the same look.
- **Needs the update:** this uses **icons pack 1.44.0** (in the new GalaxySMP.mcaddon) and **GalaxyLink 2.116.0**. Players get the new look the next time they join.`,
  },
  {
    id: "2026-12-21-giant-view",
    title: "Giants see from the top",
    body: `Giant size now feels like being a giant.
- **A giant's view:** your camera moves up to the top of your giant body, so you look down on the world instead of seeing from normal height.
- **Still in control:** you still face and walk wherever you look, and you can still pick players up and eat them.
- **Held players:** the player you're holding now sits right in front of your eyes.
- **Back to normal:** /giant off puts your camera back too.
- **Needs the update:** this uses **blocks pack 1.0.48** (in the new GalaxySMP.mcaddon) and **GalaxyLink 2.117.0**.`,
  },
  {
    id: "2026-12-21-shop-furniture",
    title: "New craftable Shop Furniture",
    body: `Ten new modern furniture blocks to make your shop look the part. Craft them at a crafting table (they're in the recipe book), and each one turns to face you when placed.
- **Glass Door:** a two-block-tall door with a dark frame and a push bar. Tap it to open and close it, like any door. Plot visitors can use it the same way they use other doors. Recipe: 3 iron ingots and 3 glass (makes 2).
- **Checkout Counter:** a slatted wood counter with a quartz top and cubbies on the staff side. Recipe: 3 quartz slabs and 5 birch planks.
- **Cash Register:** a till with a keypad, drawer and lit screen. Put it on your counter. Recipe: 3 stone buttons, 5 iron ingots and 1 redstone.
- **Display Case:** a white cabinet with a glass case full of gold, gems and a watch. Recipe: 5 glass panes, 1 gold nugget and 3 quartz slabs.
- **Store Shelf:** steel shelving stocked with products and price strips. Recipe: 4 iron ingots and 3 birch slabs.
- **Drinks Fridge:** a softly lit, glass-door cooler full of bottles and cans. Recipe: 5 iron ingots, 2 glass, 1 glass bottle and 1 redstone.
- **Clothes Rack:** a chrome rail with five shirts. Recipe: 5 iron ingots and 3 white wool.
- **Open Sign:** a glowing neon OPEN sign for your window or wall. Recipe: 3 glass panes, 2 red dye and 1 glowstone dust.
- **Pendant Light:** a black lamp that hangs from the ceiling and gives full light. Recipe: 3 iron nuggets and 1 glowstone.
- **Shopping Basket:** a red basket with a little shopping inside. Recipe: 4 iron nuggets and 1 red dye.
- **Made to fit in:** every texture is drawn in Minecraft's own style, at the same pixel size as normal blocks.
- **Needs the update:** this uses **blocks pack 1.0.49** and **icons pack 1.45.0** (in the new GalaxySMP.mcaddon), and **GalaxyLink 2.118.0** for the Glass Door.`,
  },
  {
    id: "2026-12-21-shop-checkout",
    title: "Cash Registers now run your shop's checkout, with cashier jobs",
    body: `The Cash Register is now a working checkout for your shop, and the Shop Furniture got a sharper look.
- **Set it up:** place a Cash Register in a plot you own and tap it. Pick which of your businesses runs it, give it a name, and choose who can work the till.
- **Hire cashiers:** in **/business**, hire players with the job title **Cashier**. They can tap your register to ring up sales. Founders and Co-Founders can always ring up sales, and you can open the till to your whole team instead.
- **Ringing up a sale:** the cashier picks a customer standing nearby and an item from your shop chests (or a custom amount with a note). The customer gets a bill to pay or decline.
- **Getting paid:** when the customer pays, the items come out of your shop chest stock and go into their inventory, and the money goes to you. Cashiers earn a cut of every sale they ring up (you set it, from 0% to 25%).
- **Self checkout:** customers can also tap the register to buy anything your shop chests sell, all in one place. You can switch this off.
- **Sales report:** see how many sales each cashier made and what they earned.
- **Sharper furniture:** every piece has cleaner edges and more detail. The Glass Door has a long pull handle and a steel kick plate, the shelves hold cans, boxes and bottles, and the Pendant Light has a wider shade with a brass band.
- **Needs the update:** this uses **blocks pack 1.0.50** and **icons pack 1.46.0** (in the new GalaxySMP.mcaddon), and **GalaxyLink 2.119.0**.`,
  },
  {
    id: "2026-12-21-giant-views",
    title: "Giant size: better camera and third person",
    body: `Being a giant looks and feels right now.
- **No more seeing inside yourself:** the giant's camera now sits just above your head, so you see the world from the top of your body.
- **Third person:** type **/giant view third** to see your giant from behind. Swing the camera all the way round to see yourself from the front.
- **Your choice:** **/giant view top** (from the top of your head), **third**, or **normal** (the game's own camera, where F5 works). Just **/giant view** switches to the next one, and your choice is remembered.
- **Right-sized:** a giant's hitbox and name tag now match the giant body exactly, instead of being far too tall.
- **Needs the update:** this uses **blocks pack 1.0.51** (in the new GalaxySMP.mcaddon) and **GalaxyLink 2.120.0**.`,
  },
  {
    id: "2026-12-21-glass-double-doors",
    title: "Simpler Glass Doors that pair up into double doors",
    body: `The Glass Door is now a plain, modern glass door, and two of them join up like normal Minecraft doors.
- **New look:** a slim light frame, clear glass right down to the floor and a slim pull handle. No more heavy dark frame or bottom panel.
- **Double doors:** place a Glass Door right next to another one facing the same way, and it becomes its mirror image, hinged on the outside. Opening either door opens both, and closing one closes both.
- **Softer edges:** the rest of the Shop Furniture has gentler edge shading, closer to normal blocks.
- **Needs the update:** this uses **blocks pack 1.0.52** and **icons pack 1.47.0** (in the new GalaxySMP.mcaddon), and **GalaxyLink 2.121.0**. Doors placed before this update keep working as single doors.`,
  },
  {
    id: "2026-12-21-slim-register",
    title: "A slimmer Cash Register, and registers in protected areas",
    body: `The Cash Register has a new, slimmer design, and staff can now run registers in protected areas.
- **Slimmer design:** a low cash drawer, a thin touch screen on a small stand and a card reader, so it sits neatly on a counter.
- **Protected areas:** staff (and players on an area's bypass list) can set up a register inside a protected area, like a shop at spawn, and own it just like in a plot. Cashiers and customers use it the same way.
- **Needs the update:** this uses **blocks pack 1.0.53** and **icons pack 1.48.0** (in the new GalaxySMP.mcaddon), and **GalaxyLink 2.122.0**.`,
  },
  {
    id: "2026-12-21-staff-company-settings",
    title: "Staff can edit any company, and registers work for any business",
    body: `Staff can now change any Galaxy Business company's settings, and Cash Registers work with every kind of business.
- **Staff company settings:** on the website, open a company and pick **Settings (staff)**. In game, open **/business**, pick the company and tap **Settings (staff)**. Staff can change the name, whether it's a company or a shop, public or private, the industry and the description, with no filing fees. The owners see "Staff" in their company log.
- **Private companies:** staff can now see and open private companies too, so they can help or switch them back.
- **Cash Registers for any business:** a register can be linked to any company you run, not only shops. Staff can link a register to any company on the server.
- **Needs the update:** the in-game part uses **GalaxyLink 2.123.0**.`,
  },
  {
    id: "2026-12-21-faster-main-menu",
    title: "A faster Main Menu when you join",
    body: `Getting into the game from the Main Menu is quicker and simpler.
- **Play in one tap:** the big **Play** button now takes you straight into GalaxySMP.
- **Everything else in one place:** other servers, your homes and warps are under **Servers, Homes & Warps**.
- **Less waiting:** the Main Menu shows up sooner after you join, its animations are quicker, and the joining screen takes about a second instead of two and a half.
- **Needs the update:** this uses **icons pack 1.49.0** (in the new GalaxySMP.mcaddon) and **GalaxyLink 2.124.0**.`,
  },
  {
    id: "2026-12-21-new-main-menu",
    title: "A redesigned Main Menu",
    body: `The Main Menu you see when you join has a new layout.
- **Everything in one panel:** the GalaxySMP logo, the big **Play** button and the other options sit together in a clean panel on the left, with your character on the right.
- **Clearer buttons:** each button has an icon and its name, so you can find Servers, Settings, the Tutorial and Help at a glance.
- **Live info:** friends online, your daily reward, the next event and players online are right under the buttons.
- **Needs the update:** this uses **icons pack 1.50.0** (in the new GalaxySMP.mcaddon) and **GalaxyLink 2.125.0**.`,
  },
  {
    id: "2026-12-21-calmer-menus",
    title: "Cleaner menus everywhere",
    body: `More polish for the in-game menus.
- **Servers, Homes & Warps:** quieter headings and a navy info strip on the pictures, in the same style as the new Main Menu.
- **Every menu:** the dashed line under a menu's description is gone, so menus look cleaner.
- **Needs the update:** this uses **icons pack 1.51.0** (in the new GalaxySMP.mcaddon) and **GalaxyLink 2.126.0**.`,
  },
  {
    id: "2026-12-21-giant-hunt",
    title: "New minigame: Giant Hunt",
    body: `A new minigame: one player becomes a giant, and everyone else tries not to get eaten.
- **How to join:** when a Giant Hunt is announced, open the **Minigame Center** (/minigames) and tap **Giant Hunt** before sign-ups close.
- **Head start:** survivors get to the arena first and have 10 seconds to scatter before the giant arrives.
- **The giant:** picks survivors up and eats them with the usual giant controls (RT/LT). Being eaten just puts you out of the round: you go back to where you were and lose nothing.
- **Winning:** the giant wins by eating everyone. If time runs out, every survivor still standing wins. Staff can add a money prize for each winner.
- **Fair play:** players can't hurt each other during the hunt, and leaving the arena pulls you back in. Type **/leave** to drop out.
- **For staff:** start one from **Minigame Center > Minigame Staff > Giant Hunt**. The arena is where you stand, and you choose the giant (or a random player), the sign-up time, the length and the prize.
- **Needs:** **GalaxyLink 2.127.0** and the giant size add-on.`,
  },
  {
    id: "2026-12-21-shop-jobs",
    title: "Shop jobs, delivery, receipts and live price signs",
    body: `Shops with a Cash Register get new jobs, delivery, receipts and price signs, and wages can now pay themselves.
- **New shop jobs:** give an employee the job title **Stocker**, **Security** or **Delivery** in **/business > Team** (Cashier works like before). Founders and Co-Founders can do every job.
  - **Stocker:** restocks the shop's chests from their own inventory at the register. The stock still belongs to the shop owner.
  - **Security:** can ask a player who's causing trouble to leave, which moves them just outside the shop.
  - **Delivery:** picks up delivery orders at the register, finds the customer and hands the order over, and earns the delivery fee.
- **Order for delivery:** turn on Delivery in the register's settings and set a fee. Customers then order from **/business > the company > Order for delivery**. They pay up front, and if nobody delivers within 24 hours they get everything back. Customers can cancel while an order waits.
- **Receipts:** every sale (at the till, self checkout or delivery) gives the customer a paper receipt.
- **Sales history:** the register owner sees the last 100 sales, with who bought what, when and from whom.
- **Live price signs:** your shop's floating sign now lists what you sell, the prices and what's sold out, and it updates by itself. You can turn it off in your plot's **Shop name and sign** settings.
- **Automatic payday:** Founders can turn on automatic payday (in **/business > Wages**, or in Manage company on the website). Wages are then paid from the Founder's balance once a day.
- **Needs the update:** the in-game part uses **GalaxyLink 2.128.0**.`,
  },
  {
    id: "2026-12-21-winter-event",
    title: "The Winter Event: daily gifts, a Snowball Fight and winter furniture",
    body: `The Winter Event is here, running until 6 January. Type **/winter** in game to see everything.
- **A gift every day:** the first time you join each day in December, that day's gift is opened for you: money, crate keys, item packs, snowballs and winter furniture. Christmas Eve, Christmas Day and New Year's Eve are the biggest. Your calendar in /winter shows which days you've opened.
- **Snowball Fight:** a new free-for-all in PvP, in the Frost Fort. Snowballs only, and they never run out: knock everyone else off the fort. Find it at the top of PvP > Free-for-all, or in /winter.
- **Limited winter furniture:** a Fireplace with a real fire, a Decorated Tree with lights and a star, a Gift Box and a Snow Globe. You can't craft them: they come from the daily gifts and the Winter Shop in /winter, only while the event runs. Anything you place stays for good.
- **Needs the update:** this uses **icons pack 1.52.0** and **blocks pack 1.0.54** (in the new GalaxySMP.mcaddon), and **GalaxyLink 2.129.0**.`,
  },
  {
    id: "2026-12-21-pet-levels",
    title: "Pet levels and perks",
    body: `Your Penguins, Dumplings, Blubs and Bunnies now level up, from Level 1 to Level 20.
- **How pets earn XP:** by spending time near you (AFK time doesn't count), playing, doing tricks with you and running over to say hello.
- **Perks:** Level 5 **Quick healer** (slowly heals while you're around), Level 10 **Sturdy** (4 extra hearts, and it gets bored more slowly), Level 15 **Tough** (takes less damage) and Level 20 **Best friend** (8 extra hearts and a golden sparkle).
- **Where to see it:** each pet's level, XP and perks are in **/pet**, and the Habitat guide there lists every perk. Pet levels also show under **My Pets** on player profiles.
- **Needs the update:** the in-game part uses **GalaxyLink 2.130.0**.`,
  },
  {
    id: "2026-12-21-apartments",
    title: "Apartments: your own space in a building",
    body: `Plots used to reach from the sky all the way down, so a building could only ever have one owner. Apartments fix that.
- **Stacked floors:** an apartment covers only its own floors, so a whole tower can hold many apartments, each with its own owner and members. Look for the white concrete edge on the floor, and claim it with your Plot Claiming Shovel like a plot.
- **Buy or rent:** some apartments are free, some have a price, and some are rented from the server by the day. Rent is paid up to 30 days ahead and can renew itself from your balance. If it runs out and isn't paid for 3 days, the apartment is freed.
- **Your own allowance:** everyone can have one apartment, on top of their plots and shop plots. Manage it with the Plot Manager. Apartments you own can be sold or rented out in the Marketplace, where they show their floor.
- **For staff:** pick **Apartment** when saving with the Plot Axe (click the floor and the ceiling), then use **Copy to the floors above** to fill a whole building at once. Apartments can sit inside a protected area like a city.
- **Needs the update:** the in-game part uses **GalaxyLink 2.131.0**.`,
  },
  {
    id: "2026-12-21-post-office-friends-profiles",
    title: "The Post Office, friend alerts and player profiles",
    body: `Three new ways to stay in touch with other players.
- **The Post Office:** tap a **Mailbox** in a Post Office to send a letter or a parcel (up to 3 stacks of items) to any player, even when they're offline. Your mail waits for you at every Mailbox: read letters, keep them as a paper note, reply, and pick up parcels. If a parcel hasn't been picked up yet, you can take it back from **Sent**. You get a notification on galaxymc.us when mail arrives (switch it off in Account settings > Notifications).
- **Friend alerts:** when a friend joins or leaves, you see it in chat, and when you join you see which friends are on. Turn them off in Main Menu > Social > Friends. A teleport request from a friend now pops up with **Accept** and **Not now** buttons.
- **Player profiles:** type **/profile <name>** (or crouch and tap a player) to see anyone's profile, even when they're offline: their company, badges, staff role, bio, what they like to play, playtime and more. Friends have a **View profile** button in Social, and you can add someone as a friend straight from their profile. On galaxymc.us, a player's profile now also shows the companies they founded.
- **Needs the update:** this uses **icons pack 1.53.0** and **blocks pack 1.0.55** (in the new GalaxySMP.mcaddon), and **GalaxyLink 2.132.0**.`,
  },
  {
    id: "2026-12-21-spleef-races",
    title: "New in the Minigame Center: Spleef, Boat Races and Elytra Races",
    body: `The Minigame Center (/minigames) has three new games that need no host: join any time, and the game starts by itself.
- **Spleef:** everyone gets a shovel on a snow floor. Dig the snow out from under the other players. Fall through both floors and you're out. The last player standing wins. It starts 30 seconds after the second player joins.
- **Boat Races:** each racer gets their own boat on the start line. Pass every checkpoint in order, over one or more laps. Your next checkpoint sparkles, and the distance to it shows above your hotbar. If you get out of your boat, you go back to your last checkpoint.
- **Elytra Races:** fly through every ring with an elytra and rockets. Your rockets are topped up at each checkpoint. If you land, you go back to your last checkpoint.
- **Race alone or together:** you can race on your own against the clock. Every course keeps your best time, and the top 5 times are shown in the course's menu.
- **Your things are safe:** your items, armour and game mode are put away when a game starts and given back afterwards, even if you disconnect. Nobody can get hurt during these games, and **/leave** takes you back.
- **Parkour and Build Contest buttons:** Parkour courses and records, and the Build Contest, now have their own buttons in the Minigame Center.
- **For staff:** build the Spleef arena where you stand in **Minigame Staff > Set up minigames > Spleef arena**. Build a race track, then add it in **Race courses**. Stand at the start, then add each checkpoint in order. You can also set laps, checkpoint size, rockets, a time limit and a prize for the winner (the prize is only paid when 2 or more players race).
- **Needs the update:** this uses **GalaxyLink 2.133.0**.`,
  },
  {
    id: "2026-12-21-player-towns",
    title: "Player towns: found a town, become mayor, and hold elections",
    body: `You can now found a town with your friends, run it as mayor and let the town choose its leader. Open **#Town Chat** in the Community.
- **Found a town:** pick a name, a motto and a colour. You become its first mayor. You can be in one town at a time.
- **Citizens and government officials:** ask to join a town, or the mayor invites you. The mayor marks each person as a **citizen** or a **government official**.
- **Town Chat:** every town has its own chat. Anyone can browse the towns and read their chats, but only a town's citizens, officials and mayor can post. In game, **/town** shows your town and **/town <message>** talks in the town chat.
- **Shared plots:** open your **Plot Manager** in game and choose **Share with my town**. Everyone in your town can then build there, and you stay the owner. Sharing stops by itself if you leave the town.
- **Mayor elections:** an election starts when the mayor calls one, when a third of the town asks for one, when the mayor leaves, or after 30 days in office. Candidates sign up for a day, then the town votes for two days. Results are posted in the town chat.
- **Needs the update:** /town and shared plots use **GalaxyLink 2.134.0**. The website part works now.`,
  },
  {
    id: "2026-12-21-holiday-events",
    title: "Holiday events all year round",
    body: `Every holiday on the calendar now comes with its own event in game: New Year's, Valentine's Day, Easter, Rosh Hashanah, Sukkot, Chanukah, Tu BiShvat, Purim, Pesach, Lag BaOmer and Shavuot. Type **/holiday** to see what's on now and what's coming up. The first one is New Year's, from 31 December to 2 January.
- **A gift every day of the holiday:** the first time you join on each day of a holiday, that day's gift is opened for you. On longer holidays like Chanukah and Pesach, the last day is the biggest.
- **A holiday game every day:** Spin the Dreidel on Chanukah, Crack an Egg at Easter, Find the Afikoman on Pesach, the Party Popper at New Year's and more. On Valentine's Day, Purim and Rosh Hashanah you send a gift to another player instead (a Valentine, Mishloach Manot or a Shana Tova card), and you both get something.
- **Limited holiday furniture:** a Menorah with all nine candles lit, a Dreidel, a Seder Plate, an Easter Basket, a Painted Egg, Apples & Honey, a Sukkah Lantern, a Fruit Bowl, a Purim Basket, a Cheesecake, a Rose Vase and a Firework Crate. They can't be crafted: they come from the holiday gifts and the Holiday Shop, only while that holiday runs. Anything you place stays for good.
- **New Year's countdown:** the last ten seconds of the year count down on screen, then fireworks go up over everyone online.
- **Needs the update:** this uses **icons pack 1.54.0** and **blocks pack 1.0.56** (in the new GalaxySMP.mcaddon), and **GalaxyLink 2.135.0**.`,
  },
  {
    id: "2026-12-21-cars-and-dmv",
    title: "Cars and the DMV",
    body: `You can now drive around GalaxySMP. Cars can't be crafted: you get them at the **DMV**.
- **Four cars, eight colours:** the Golf Cart (2 seats), the Sedan (4 seats), the Sports Car (2 seats, the fastest) and the Pickup (2 in the cab, 2 in the back). Pick Galaxy Blue, Red, Black, White, Silver, Green, Yellow or Purple.
- **Driver's license:** you need one to drive any car, even your own. Get it at the DMV for $1,000. Passengers don't need one. Staff can suspend a license for reckless driving.
- **Your cars:** type **/car** to bring a car to you, put it away, lock the doors or give a friend a key. Every car has its own number plate. You can own up to 3, and one is out at a time.
- **Getting in:** tap a car to get in. The first person in drives and steers with the camera; crouch to get out. Locked cars only open for the owner and people with a key. Unlocked cars let anyone ride along.
- **At the DMV:** buy a car, repaint it, order a custom plate or sell it back for half of what you paid.
- **Needs the update:** this uses **icons pack 1.55.0** and **blocks pack 1.0.57** (in the new GalaxySMP.mcaddon), and **GalaxyLink 2.136.0**.`,
  },
  {
    id: "2026-12-21-galaxy-bank-black-card",
    title: "Galaxy Bank, Space Express and the Galaxy Black card",
    body: `Banking now runs on the server's own bank and card network.
- **Galaxy Bank is the main bank:** everyone who hasn't picked a bank now banks with Galaxy Bank. Your money and account numbers stay the same.
- **Space Express:** Galaxy Bank's cards run on the Space Express card network.
- **Charge cards:** a new card type with high spending power and no preset limit. Pay it in full every week, or it's frozen with a late fee until it's paid.
- **Invite-only cards:** some cards can only be opened with an invite from the bank, starting with the **Galaxy Black** card (3% back). If you're invited, it shows up in **#Bank > Cards > Get a card**.
- **Daily limits:** set the most each card can spend in a day.
- **Card benefits:** cards can list their perks, shown on the card in #Bank.`,
  },
  {
    id: "2026-12-21-card-designer-cleaner-bank",
    title: "Design your own bank card, and a simpler #Bank",
    body: `Your bank cards can now look the way you want, and #Bank is easier to use.
- **Card designer:** open **#Bank > Cards > Design** to pick a background, artwork, foil and foil pattern, or start from a ready-made look like Black, Gold or Platinum. You can give the card a nickname too. Designing is free, and your card keeps its number, money and perks. In game, pick **Get the updated card** in /bank > Cards.
- **Banks design their cards:** banks can set the default look of each card type. Your own design always wins.
- **Simpler #Bank:** your total balance is at the top, with one-tap buttons to deposit, withdraw, move, send and set up repeat payments. Card tools (pay, design, freeze, settings) sit under the card, and the long explanations are tucked into "How it works".
- **Bigger deposits for higher ranks:** how much you can deposit at a time now goes up with your rank. Galaxy+ and Pro+ members can deposit more, and so can higher ranks.`,
  },
  {
    id: "2026-12-21-business-banks",
    title: "Businesses now bank with a bank",
    body: `Every business now needs a business account at one of the server's banks.
- **No bank, no income:** until a business opens its account at a bank, it can't take money in. That means no sales from Cash Registers or shop chests, no invoices, no payments and no business loans.
- **Pick a bank:** Founders choose their bank in **#Bank > Business > Choose a bank**, or in game with /bank > Company accounts. The account keeps its money and number, and you can switch banks at any time.
- **Card designs come from the banks:** each bank designs its card types, and every card of a type looks the same, like real bank cards. Players no longer design their own.`,
  },
  {
    id: "2026-12-21-galaxy-bank-app",
    title: "The Galaxy Bank app and an easier credit score",
    body: `Banking now has its own app, and building a good credit score is easier.
- **Galaxy Bank app:** open **bank.galaxymc.us** (or galaxymc.us/bank) and sign in with your Galaxy ID. Your accounts, cards, loans and business banking are all in one place. On a phone, use Add to Home Screen to keep it like an app.
- **Manage your bank:** if you run a bank or card network, the new Manage page shows its balance, money in and out, customers, cards, loans and ATMs, and lets you add money, edit card types and send invites.
- **Cleaner design:** new icons and a tidier layout across #Bank.
- **Easier credit score:** your account age now counts from day one, savings raise your score, and banking regularly earns points. Paying a card bill or a loan on time counts for more than before. **#Bank** now shows tips on how to raise your score.`,
  },
  {
    id: "2026-12-21-get-a-card-organized-bank",
    title: "Getting a card, step by step, and a tidier bank",
    body: `Getting a card is now its own page, and the bank is easier to find your way around.
- **Get a card:** choose a card, check the details, then use it in game. Filter by Debit, Credit, Charge or Prepaid, and see each card's design, fee, cashback and spending at a glance.
- **Know what you need:** cards you can't get yet show why, such as the credit score they need or the bank your accounts must be at, with a button to fix it.
- **Organized app:** the Galaxy Bank app now groups its pages under Personal, Business and Banks. On phones, the main pages are in the tab bar and the rest are under More.
- **Home at a glance:** your credit score, main card and what's due soon now sit right under your balance. The full credit score and tips are on the Credit page.`,
  },
  {
    id: "2026-12-21-bank-management-card-requests",
    title: "Running a bank, and asking for invite-only cards",
    body: `Bank owners get a proper control room, and every player can now ask for an invite-only card.
- **Manage, reorganized:** the Galaxy Bank app's Manage page shows everything you run side by side, then splits each bank into Overview, Card types, Customers, Loans, ATMs and branches, and Settings.
- **Bank controls:** pause lending or new cards with one switch, keep money in reserve that's never lent, and cap the biggest single loan. Overview warns you when the account runs low, a loan goes into default or someone is waiting for an answer.
- **Know your customers:** see each customer's deposits, savings, cards and what they owe, your business customers, every loan with its progress, and where your ATMs and branches are.
- **Request a card:** invite-only cards now show in **Get a card** with a Request button. Tell the bank why you want it, and it can ask you questions before it approves or declines.
- **The bank speaks as the bank:** messages from a bank always show the bank's name, never the person who wrote them.`,
  },
  {
    id: "2026-12-21-cleaner-card-designs",
    title: "Cleaner bank card designs",
    body: `Bank cards now look like real bank cards: clean, simple and easy to design.
- **Ready-made looks:** banks pick from ten looks, such as Classic, Midnight, Black, Platinum, Gold, Pearl and Reserve.
- **Or customize in three steps:** a finish (navy, matte black, brushed silver, champagne gold, pearl white and more), one quiet accent (sheen, fine lines, rings, a side band or a soft wave, or none) and a metal for the chip and lines.
- **Existing cards updated:** cards made with the old designs switch to the closest new look automatically.`,
  },
  {
    id: "2026-12-21-card-designer-more-options",
    title: "Many more ways to design a bank card",
    body: `The card designer has a lot more options, tucked into folding sections so it stays tidy.
- **Colour and finish:** 26 finishes, from matte black and brushed titanium to aurora, nebula and holographic, or pick your own two colours, a direction and light or dark text.
- **Texture:** brushed metal, carbon fibre, dot grid, linen, hexagons, pinstripes or matte grain.
- **Accent:** 16 accents, including stars, orbit, chevrons, contours, two-tone and a big initial of the bank, each subtle, normal or bold.
- **Metal:** silver, gold, rose gold, white, copper, black or blue steel for the chip and lines.
- **Layout and lettering:** full number, last 4 or numberless; modern, serif, typewriter or wide lettering; a metal edge or soft glow; and the chip and contactless mark on or off.
- **More ready-made looks,** plus Surprise me for a random design.`,
  },
  {
    id: "2026-12-21-space-express-wordmark",
    title: "Space Express has a new look",
    body: `The Space Express card network has its own wordmark: SPACE in bold, wide letters with EXPRESS set small underneath. It now appears on every Space Express card in #Bank and the Galaxy Bank app, in place of the plain network name. The contactless mark on cards now also shows on light designs.`,
  },
  {
    id: "2026-12-21-galaxy-bank-logo",
    title: "Galaxy Bank has a new logo",
    body: `Galaxy Bank has its own logo: GALAXY in bold, wide letters, with BANK set small underneath. It now appears on every Galaxy Bank card, on your balance in #Bank, and across the Galaxy Bank app, in the same style as the Space Express mark.`,
  },
  {
    id: "2026-12-21-pm-bank-logo",
    title: "PM Bank has a new logo",
    body: `PM Bank now has its own logo: a green monogram where the P and the M share one stem, next to PM in bold letters with BANK set small underneath. It appears on every PM Bank card and on your balance in #Bank and the Galaxy Bank app when PM Bank is your bank.`,
  },
  {
    id: "2026-12-21-pm-bank-logo-blocky",
    title: "PM Bank logo redrawn",
    body: `The PM Bank monogram has been redrawn in bold, blocky shapes: a square P whose bowl leads straight into the M. It replaces the earlier rounded version everywhere PM Bank's logo appears.`,
  },
  {
    id: "2026-12-21-maple-international-logo",
    title: "Maple International has a new logo",
    body: `Maple International now has its own logo: a two-tone orange maple leaf next to MAPLE in bold letters, with INTERNATIONAL set small underneath. It appears on every Maple International card and on your balance in #Bank and the Galaxy Bank app when Maple International is your bank.`,
  },
  {
    id: "2026-12-21-maple-international-wordmark",
    title: "Maple International wordmark refreshed",
    body: `Maple International's logo has new lettering: "Maple" in bold title case with INTERNATIONAL spelled out in orange underneath, so it has a look of its own next to the other banks.`,
  },
  {
    id: "2026-12-21-paymaster-wordmark",
    title: "Paymaster has a new wordmark",
    body: `Paymaster cards now carry the Paymaster wordmark in the bottom corner: "Paymaster" in clean, upright bold letters, in place of the plain network name.`,
  },
  {
    id: "2026-12-21-pm-bank-logo-interlock",
    title: "PM Bank has a new logo",
    body: `PM Bank's logo has been redesigned: a bold P set in front of an M so the two letters interlock, in two shades of green, next to the name PM Bank. It appears on every PM Bank card and on your balance in #Bank and the Galaxy Bank app when PM Bank is your bank.`,
  },
  {
    id: "2026-12-21-map-places",
    title: "The Server Map now shows towns, businesses, landmarks and player places",
    body: `The Server Map has new places to find and visit. Towns appear around their shared plots in the town's colour, businesses can pin where they are, staff mark official landmarks with a gold star, and every player can add up to 5 places worth a visit: a build, a farm or a view. Use "Add a place" on the map and tap the spot. Filter the Places list by Towns, Businesses, Landmarks or Player places, and tap any place to read about it or visit it in game. The map legend colours are fixed too.`,
  },
  {
    id: "2026-12-21-car-crashes-insurance-fuel",
    title: "Cars: crashes, insurance, fuel and gas stations",
    body: `Driving just got more real. Type **/car** to see your car's fuel, condition and insurance.
- **Crashes:** drive into a wall fast and your car breaks down. Nobody gets hurt, but it won't start. Call a tow truck from **/car** to take it to the DMV, then repair it there. A repair costs 10% of the car's price.
- **Insurance:** insure each car with **Galaxy Insurance** at the DMV, or with a plan sold by a company or bank. Insurance pays its share of tows and repairs, and renews every week. Founders and Co-Founders can sell their own plans in **/car > Insurance**: premiums go to the company's bank account, and claims are paid from the owner's balance.
- **Fuel:** every car has a tank that empties as you drive. Fill up at a gas station, or call emergency fuel from /car if you run dry.
- **Gas stations:** buy a **Fuel Pump** at the DMV, place it in your plot and tap it to open your station. You set the price, and sales can go to your company's bank account. Drivers park nearby, tap the pump and pay by cash or card.
- **Needs the update:** this uses **icons pack 1.57.0** and **blocks pack 1.0.59** (in the new GalaxySMP.mcaddon), and **GalaxyLink 2.142.0**.`,
  },
  {
    id: "2026-12-21-galaxy-gazette",
    title: "The Galaxy Gazette: a daily newspaper written by players",
    body: `GalaxySMP now has its own newspaper, **The Galaxy Gazette**. Open **#Updates** and choose **The Galaxy Gazette** at the top.
- **Write for the paper:** send an article with a headline and a section (News, Business, Towns, Events, Builds, Opinion or Fun & games). You can write up to 3 a day, on the website or in game.
- **Reviewed by staff:** staff read every article before it's printed. They accept it, or send it back with a note so you can fix it.
- **A new paper every morning:** accepted articles come out together at 8:00 AM Eastern. Each paper also has **Around GalaxySMP**: new players, new towns and mayor elections, new companies, big share price moves and today's events.
- **In game:** type **/paper** to read today's paper, look at older ones, write an article or see where your articles are. Everyone online hears when a new paper is out.
- **Notifications:** you'll hear when the paper is out and when your article is accepted. Turn it off in Account settings > Notifications > The Galaxy Gazette.
- **Needs the update:** /paper uses **GalaxyLink 2.144.0**. The website part works now.`,
  },
  {
    id: "2026-12-21-police-and-courts",
    title: "Police and courts",
    body: `GalaxySMP now has a police force and a court, with furniture for the police stations and courthouses being built in the city.
- **Police officers** can fine players near them and arrest them. Fines are due in a few days: pay them with **/police** (cash or card) or contest them in court. Overdue fines are taken from your money, and until then you're on the Wanted Board.
- **Jail:** prisoners stay in their cell until their time is up, and their time only counts while they're online. Bail can get you out early after an arrest.
- **Report a crime** at a Police Desk or with /police, and officers will look into it.
- **Courts:** take a player to court for a crime or for money they owe you with **/court**, or contest a fine. Tell your side at a Witness Stand. Judges rule from the Judge's Bench and can order a fine, jail time or a payment to the other side. Rulings are public.
- **New furniture:** Police Desk, Jail Bunk, Cell Door (only police can open it), Wanted Board, Police Barrier, Judge's Bench, Witness Stand and Court Bench. Staff place them, so they can't be crafted.
- Fines, bail and court fees go into the government's account in #Bank.
- **Needs the update:** this uses **icons pack 1.58.0** and **blocks pack 1.0.60** (in the new GalaxySMP.mcaddon), and **GalaxyLink 2.145.0**.`,
  },
  {
    id: "2026-12-21-stock-exchange",
    title: "The Stock Exchange: trade shares with other players",
    body: `Every company page in #Business now has a Stock Exchange. Offer to buy or sell shares at the price you choose, and when a buyer's price meets a seller's price, they trade automatically. You can see the order book, the last exchange price and recent trades.

Buy offers are paid from your bank checking (the money is held until the offer trades or you cancel it), and sales are paid into your checking. A 1% trading tax on each sale goes to the government. Offers last 30 days, and your open offers are listed under Portfolio. The instant market maker is still there if you'd rather trade right away.`,
  },
  {
    id: "2026-12-21-real-estate-agents",
    title: "New job: Real estate agent",
    body: `Players can now work as real estate agents. Open Marketplace > Plots > Real estate agents to get your license (a one-time $1,000 fee to the government), set your commission between 0.5% and 10%, and write a short pitch.

Plot and apartment owners can hire an agent for any of their plots. Once the agent accepts, they can list the plot for sale or rent, change the price and take it off the market. When it sells or rents, the agent's commission is paid out of the price automatically and the owner gets the rest. Listings show which agent is handling them, and either side can end a deal at any time.

- **Needs the update:** paying agents their commission in game uses **GalaxyLink 2.146.0**. Everything else works now.`,
  },
  {
    id: "2026-12-21-public-budget",
    title: "Public government budget",
    body: `You can now see exactly where the government's money comes from and where it goes. Open #Bank > Banks and choose "See the public budget" (or "Where your tax goes" under Property tax).

The budget shows the government's balance, money in and out over the last 8 weeks, income by source (property tax, police fines and court fees, the stock trading tax and agent licenses) and spending by category. Every payment is listed with who received it and why. Town mayors can ask the government to fund town projects, and every request and answer is public. Whoever runs the government handles payments and project requests in the Galaxy Bank app under Manage > Budget.`,
  },
  {
    id: "2026-12-21-tuning-shops-airports",
    title: "Tuning shops and airports",
    body: `Two new ways to get around in style.
- **Tuning shops:** buy a **Tuning Station** at the DMV, place it in your plot and tap it to open your shop. You set a markup on top of the parts, and the profit can go to your company's bank account.
- **Upgrades:** park by a tuning shop and tap the station. Tune your engine to Stage 1, 2 or 3 (each one is 10% faster), paint your car in a special colour only tuning shops sell (Matte Black, Chrome, Gold, Hot Pink, Sunset Orange, Teal), or fit a new horn (Air Horn, Goat Horn, Melody, Bell).
- **Car Horn:** get the Car Horn item from **/car**. Hold it while driving and press use to honk.
- **Airports:** check in at an airport desk or type **/airport** at the airport, pick a destination on the departures board, pay the fare and fly across the map. The fare depends on how far you go.
- **Needs the update:** this uses **icons pack 1.59.0** and **blocks pack 1.0.61** (in the new GalaxySMP.mcaddon), and **GalaxyLink 2.147.0**.`,
  },
  {
    id: "2026-12-21-seasonal-fashion",
    title: "Seasonal Fashion and clothing stores",
    body: `Every season now has its own limited fashion collection: three outfits, each with a hat, a top, bottoms and shoes. You wear them in your armor slots. They're cosmetic only and give no protection. Type **/fashion** in game to see this season's lookbook.

- **Winter (December to February):** Northern Lights, Cozy Cabin and Midnight Gala.
- **Spring (March to May):** Cherry Blossom, Rainy Day and Garden Party.
- **Summer (June to August):** Beach Day, Festival and Ocean Sailor.
- **Fall (September to November):** Harvest, Varsity and Pumpkin Spice.

**Clothing stores:** if you're the Founder or Co-Founder of a business, open **/fashion > Stock my store** (or **/business > Seasonal Fashion**) to buy the season's pieces at wholesale. Then sell them at your own price in shop chests, at a Cash Register or by trade. Every store that stocks the collection is listed in /fashion. The Galaxy Fashion outlet sells each piece at twice the wholesale price, so stores can always offer a better deal.

**Limited:** when the season ends, its collection leaves the shelves until the same season next year. Pieces you already own are yours to keep or resell.

- **Needs the update:** Seasonal Fashion needs **GalaxyLink 2.148.0** and the new add-on (icons pack 1.60.0, blocks pack 1.0.62).`,
  },
  {
    id: "2026-12-21-restaurants",
    title: "Restaurants, real dishes and the Farmers Market",
    body: `You can now open a restaurant. Stand in your own plot and type **/restaurant** to set one up: give it a name, link it to your company if you like (its bank account then gets the takings), choose the waiter's cut and build your menu with prices.

- **Cooking:** craft a **Cooking Stove** (5 iron ingots, a furnace and 3 smooth stone) and cook 12 new dishes on it: Burger, Pizza Slice, Spaghetti, Taco, Sushi, Fries, Salad, Pancakes, Fried Chicken, Ice Cream, Hot Cocoa and the Steak Dinner. The Kitchen guide in /restaurant shows what each one needs.
- **Food that counts:** every dish fills a different amount of hunger and keeps you full for a different time. A Steak Dinner fills your whole bar; Hot Cocoa is just a snack. You see how much any food filled when you eat it, and the Food guide lists them all.
- **Chefs and waiters:** hire staff in /business with the job title Chef or Waiter. Customers order from the menu inside the restaurant and pay up front, with an optional tip. Chefs cook and mark orders ready, and waiters bring the food to the table and earn their cut plus the tip. Orders nobody serves within 30 minutes are refunded.
- **Farmers Market (/farmers):** restaurants and stores post the crops they want to buy and their price. Farmers sell straight from their inventory and get paid at once.
- **Needs the update:** this uses **icons pack 1.61.0** and **blocks pack 1.0.63** (in the new GalaxySMP.mcaddon), and **GalaxyLink 2.149.0**.`,
  },
  {
    id: "2026-12-21-home-furniture-roommates",
    title: "Home Furniture, working appliances and roommates",
    body: `Apartments now feel like home.
- **Home Furniture:** a Sofa, an Armchair, a Coffee Table, a Bed, a Floor Lamp, a Kitchen Counter, a Kitchen Sink, an Oven and a Fridge. Craft them at a crafting table.
- **Sit and sleep:** tap a sofa or armchair to sit down (sneak to stand up). The Bed is two blocks long: place the foot and the head is added behind it. Tap it to make it your respawn point.
- **Working kitchen:** hold raw meat, fish, potatoes or kelp and tap the Oven to cook the whole stack. Tap the Sink with an empty bucket or bottle to fill it with water. The Fridge is two blocks tall and keeps up to 27 stacks of food and drinks, shared by everyone who lives there.
- **The TV works:** tap the Flat-screen TV for channels: The Galaxy Gazette, top players, the time, and music for everyone in the room.
- **Roommates:** apartment owners can invite up to 3 roommates in the Plot Manager. Roommates can build, open the chests and share the fridge, and server rent is split evenly between everyone. If a roommate can't pay their share, the owner covers it.
- **Needs the update:** this uses **icons pack 1.62.0**, **blocks pack 1.0.64** (in the new GalaxySMP.mcaddon) and **GalaxyLink 2.150.0**.`,
  },
  {
    id: "2026-12-21-school-and-licenses",
    title: "The school: courses and job licenses",
    body: `GalaxySMP now has a school. Take a short course, pass the test and get a license that unlocks a job. Type **/school** in game, or visit the school once it opens in the city.
- **Police Academy** gives a **Police license**, needed to become a Police Officer or Police Chief.
- **Law School** gives a **Law degree**, needed to become a Judge.
- **Flight School** gives a **Pilot license**, which unlocks the new **Pilot** job in /jobs: Pilots earn money for every block they fly with an elytra.
- **Driving School** is free and gives a **Driving certificate**. You need it before the DMV gives you a driver's license. If you already have a driver's license, you keep it.
- **How it works:** read a few short lessons, then answer 5 questions. Get 4 right to pass. The fee is paid once and covers retakes, and you can try again after 10 minutes.
- Your licenses show on your profile card. Officers and judges who already had the job got their license automatically.
- Course fees go into the government's account in #Bank.
- **Needs the update:** this uses **GalaxyLink 2.151.0**.`,
  },
  {
    id: "2026-12-21-town-government",
    title: "Town government: treasuries, upgrades, utilities, building permits and local laws",
    body: `Towns can now run like real towns. Open your town in **#Town Chat** to find the new **Laws**, **Permits** and **Treasury** tabs.
- **Treasury:** citizens put money in from their bank checking account. The treasury pays for upgrades and utility bills, and nobody can take money out.
- **Town upgrades:** towns grow from level 1 to level 5. Each level makes room for more people. **Level 2** adds a town warp (**/town setwarp** for the mayor, **/town warp** for everyone). **Level 3** takes 10% off utility bills. **Level 4** adds town announcements (**/town announce**). **Level 5** makes the town a **Capital**.
- **Utilities:** power and water for the town's shared plots are billed daily from the treasury. Without power, furnaces, hoppers and redstone stop working on those plots. Without water, buckets and cauldrons stop working. Bills left unpaid for more than 2 days cut off both until the town pays.
- **Building permits:** big builds need a permit approved by both the mayor and staff (the government). The mayor can require permits on the town's shared plots. Then only the plot's owner, its members and people with an approved permit can build there.
- **Local laws:** towns vote on laws for their shared plots: **No PvP**, **Curfew** (10 PM to 6 AM Eastern, people from outside the town can't come on) and **No fire**. A vote lasts 2 days.
- **Needs the update:** the in-game part uses **GalaxyLink 2.152.0**. The website part works now.`,
    id: "2026-12-21-phones",
    title: "Phones: Community, Biz, Bank, Delivery, Camera and Notes in your pocket",
    body: `You can now carry a **Phone** in game. Type **/phone** to buy one for $250, then use it (or type /phone) to open it anywhere.
- **Community:** read the website's channels with unread counts, and write in them from the game. The same chat rules apply as on the website.
- **Biz** and **Bank:** your businesses and your bank accounts, one tap away. Cash in and out still happens at an ATM or a bank branch.
- **Delivery:** order from any shop that delivers, and a Delivery worker brings it to you wherever you are. Your orders are listed here too.
- **Camera:** take a real photo of what you're looking at. Keep up to 30 in your Gallery, **print** one to hold it, hang it in an item frame or give it away, or **share** it in a Community channel.
- **Notes:** write your own notes. Only you can see them.
- Your photos and notes belong to you, not the phone, so a new phone has them too.
- **Needs the update:** this uses **icons pack 1.63.0** and **blocks pack 1.0.65** (in the new GalaxySMP.mcaddon), and **GalaxyLink 2.153.0**. Community on the website side works now.`,
    id: "2026-12-21-mortgages",
    title: "Mortgages: buy a plot now, pay for it weekly",
    body: `You can now buy a plot or an apartment with a mortgage. Stand in a plot that's for sale (or tap it with your Plot Claiming Shovel), or open an apartment that has a price, and choose Buy with a mortgage. You pay a down payment (from 10% with an Excellent credit score to 30% with a Fair one), your bank pays the seller the rest, and you pay the bank back over 4, 8 or 12 weeks. The weekly payment comes out of your bank checking, then savings.

While a plot has a mortgage, it can't be sold, rented out or given up. Miss a weekly payment and a late fee is added and your credit score drops. Miss three and the bank takes the plot back and sells it. Your mortgages, what's left to pay and the next payment date are in #Bank > Credit and the Galaxy Bank app, where you can also pay one off early. You can also use /plot buy while standing in a plot that's for sale.`,
  },
  {
    id: "2026-12-21-events-leagues-clubs-fishing",
    title: "Player events with tickets, sports leagues, clubs and fishing tournaments",
    body: `Four new ways to get together on GalaxySMP.
- **Player events:** host a concert, party, show or meetup, as yourself or as your business. Open **#Events** and choose **Player events**. Set a ticket price (or make it free) and how many people can come. **Tickets are paid by card.** The host gets the money when the event starts, and if it's cancelled, everyone gets their money back. In game, **/events** lets you get a ticket, and ticket holders can teleport to the venue from 15 minutes before it starts. Hosts set the venue and check guests in at the door.
- **Sports leagues:** in **#Events > Leagues**, teams play a minigame through a season. Every team plays every other team, and each league has its own standings (3 points a win, 1 a draw). Team captains report scores and the other team confirms them. The champion team shares the prize. In game: **/league**.
- **Clubs:** in **#Town Chat > Clubs**, start a club for anything you love. Each club has a badge, a members-only chat and a hangout in game. Members teleport to the hangout and talk with **/club**.
- **Fishing tournaments:** in **#Events > Fishing**. While one runs, every fish you reel in gets a size and weight, and the heaviest catch wins. Fish can't be dropped during a tournament. **/fishing** shows the standings.
- **Needs the update:** the in-game parts use **GalaxyLink 2.155.0**. The website parts work now.`,
  },
  {
    id: "2026-12-21-industry",
    title: "Factories, wholesale, job application forms, business licenses, permits and franchises",
    body: `Galaxy Business has new tools for running a real company. Open your company in Galaxy Business (or **/business** in game) to find them.
- **Goods: warehouse and factories:** every company has a warehouse. Put items in and take them out in game (/business > your company > Goods). Build a factory and it turns raw materials into goods with a better yield than crafting and no fuel: ingots, glass, planks, paper, bread, steak, rails, torches and more. Orders finish on their own, even when nobody is online, and employees with **Factory Worker** in their job title make them faster.
- **Wholesale:** sell goods from your warehouse in bulk to other companies, or buy theirs to stock your shop. The money moves bank account to bank account.
- **Job applications:** a job can now have a short form of up to 3 questions that every applicant answers. Applicants hear when they are hired or declined (with an optional note). **Companies hiring** on the Galaxy Business home page and **Find a job** in /business list every open job.
- **Business licenses:** the government (staff) issues licenses for factories, gas stations, insurance, restaurants and franchising. Apply in the new **Licenses** tab; the fee is held until staff decide and comes back if they say no. A license lasts 30 days and renews without a new review. Gas stations need a Gas station license to sell fuel, and companies need an Insurance license to sell car insurance.
- **Permits:** apply for an event, street vendor, advertising or other permit for the days you choose. A street vendor permit lets you set up a Cash Register in a public city area, like a food cart.
- **Branches and franchises:** open branches your company runs itself (each with a manager), or sell franchises: another player's company joins your brand, pays a one-time fee, and a royalty of what it earns goes to you automatically. See the **Locations** tab, and **Open a franchise** on a brand's page.
- **Needs the update:** the in-game parts use **GalaxyLink 2.156.0**. The website part works now.`,
  },
  {
    id: "2026-12-21-staff-dashboard-appeals",
    title: "Ban appeals you can follow, and a fuller staff dashboard",
    body: `Ban appeals on **galaxymc.us/appeal** now work like a conversation.
- **Your appeals:** the appeal page remembers the appeals you sent from this device and lists them with their status, so you don't need the link to check on them.
- **Add details:** while your appeal is open you can add more information, and staff can ask you a question before they decide. You'll see "Staff asked you something" next to the appeal, and you can answer on the same page.
- **For staff:** the Control Panel Overview now shows open ban appeals, everyone banned right now (in game and on the website, with the reason and who banned them), and, for staff with the Economy permission, an economy summary: money held as cash and in banks, loans owed, Auction House sales, money moved each day for the last two weeks and the richest players. In **Appeals**, staff can message the player before accepting or declining.`,
  },
  {
    id: "2026-12-21-dashboard-gallery-guides",
    title: "Your dashboard, one place for notifications, live server status, the Gallery and Guides",
    body: `The website has a set of new everyday tools.
- **Your dashboard:** signed in, the home page now opens with your dashboard: your cash and bank balance, unread notifications and messages, what's on today, your town, your work and the newest photos.
- **Notifications in one place:** the bell now has filters for Mentions, Mail, Bank, Permits, Court, Towns and more. New alerts: **Bank** (money in and out, statements, missed payments), **Licenses & permits** (answers to licenses, permits and town building permits) and **Police & court** (being taken to court, called to court, rulings and fines). Choose what reaches your phone in Account > Notifications.
- **Live server status:** the Status page shows how smoothly the server is running (Smooth, A little slow or Laggy), who's online right now, and #Chat as it happens.
- **Gallery:** **#Builds > Gallery** has every photo from around GalaxySMP in albums: Camera shots from phones in game, the Screenshots wall, Builds, plot photos and pictures shared in chat. Filter by player and tap a photo to see it large.
- **Guides:** the Help Center in **#Support** now has a guide for every part of GalaxySMP, from joining to banking, towns, cars, courts and events. Search guides and answers together, or find them with the search button at the top of every page.
- **Light and dark mode** can now be switched right from your profile menu (tap your picture at the top right), and phones open faster: the loading animation plays in full once a day instead of every time the app opens.
- **Needs the update:** Police & court notifications from the game use **GalaxyLink 2.157.0**. Everything else works now.`,
  },
  {
    id: "2026-12-21-home-channel",
    title: "Your dashboard has moved to #Home",
    body: `Your dashboard now has its own place in Community: open **#Home** at the top of the channel list to see your money, notifications and messages, what's on today, your town, your work and the newest photos. The galaxymc.us home page is back to how it was.`,
  },
  {
    id: "2026-12-21-galaxy-business-network",
    title: "Galaxy Business is now a professional network",
    body: `The Galaxy Business app (**biz.galaxymc.us**) has been redesigned around people, jobs and companies, and the extras have been taken out so running your business is simpler.
- **Home feed:** share posts and photos, like and comment, and follow people and companies. The feed shows Following, Recent or Top posts, with jobs for you and people you may know on the side.
- **Your profile:** every player now has a business profile with a headline, About, skills, Open to work, and Experience that fills in by itself from the companies you founded or work at. Open it from your picture at the top right.
- **My Network:** find people by name, headline or skill, see who works with you, and manage who you follow and who follows you.
- **Jobs:** every open job in one list with search, and one-tap applications.
- **Companies:** all your companies in one place with Manage and Page buttons, plus Start a company and company search. Company pages have a new **Posts** tab, and the company workspace now shows its main tabs up front with the rest under **More tools**.
- **Removed:** Projects and gigs, the Showcase, the Talent marketplace, mentors, co-founder matching, hiring fairs, trending skills, sponsored spots, referrals, bookings, share gifts, streaks, collections and saved replies.`,
  },
  {
    id: "2026-12-21-business-plans-store",
    title: "Business plans in the Store, company logos and a new #Business",
    body: `More updates for Galaxy Business.
- **Business plans in the Store:** BIZ Studio and BIZ Creator are now in the Store under **Shop > Business plans**, for 30 days or a year. BIZ+ and BIZ Pro+ still come with Galaxy+ and Galaxy Pro+. Extra company slots (add-ons) are in **Shop > Company slots**.
- **#Business** in Community is now the same professional network as the Galaxy Business app: Feed, People, Jobs, Companies and the Market.
- **Company logos:** companies can now show a logo, and the GalaxySMP banks and card networks show theirs.`,
  },
  {
    id: "2026-12-21-biz-network-hq",
    title: "Galaxy Business: reactions, reposts, endorsements and a company HQ",
    body: `Galaxy Business (**biz.galaxymc.us**) works even more like a professional network.
- **Same picture and banner everywhere:** your Biz profile now uses your GalaxySMP profile picture and banner. Change them on galaxymc.us in Account > Profile.
- **New top bar:** Home, My Network, Jobs, Companies, Messaging, Notifications and Me, with your picture.
- **Reactions and reposts:** react to posts with Like, Celebrate, Support, Love, Insightful or Funny, see who reacted, and repost with or without your own thoughts.
- **Profiles:** skill endorsements, written recommendations, a #Hiring badge, a Message button, People also viewed, and private Analytics with profile views, post impressions and who viewed your profile (you can browse privately).
- **Jobs:** the list and the chosen job side by side, with Easy apply.
- **Company HQ:** every company opens to an HQ with sales, money owed, payroll, what needs you (payday, applications, orders, bills, licenses, overdue tasks), quick actions, a setup checklist, your team and recent activity.
- **#Business** in Community now takes you straight to the app.`,
  },
  {
    id: "2026-12-21-biz-new-icon",
    title: "A new icon for Galaxy Business",
    body: `The Galaxy Business app has a new icon: a pixel briefcase in GalaxySMP blue with the creeper face. If you added the app to your home screen before, remove it and add it again to see the new icon.`,
  },
  {
    id: "2026-12-21-biz-auto-dark-mode",
    title: "Galaxy Business follows your light or dark mode",
    body: `The Galaxy Business app now switches between light and dark by itself, matching your phone or computer. Prefer one look? Tap **Me > Appearance** and choose Automatic, Light or Dark.`,
  },
  {
    id: "2026-12-21-biz-tidier-mobile",
    title: "Galaxy Business is tidier on phones",
    body: `The Galaxy Business app fits phones better, down to the smallest screens.
- Nothing is cut off: post buttons (Like, Comment, Repost, Share) always fit, long names and text wrap, and page titles have more room.
- Your company's name is at the top of its HQ, and **All tools** at the end of the tabs lists every tool, grouped.
- The **Me** menu is grouped into Business, Account and This app.
- People you may know shows two to a row, and the empty job panel is hidden until you pick a job.`,
  },

  {
    id: "2026-12-21-economy-balance",
    title: "Economy balance: more ways to earn, no single best one",
    body: `We went through the whole economy so the best way to earn is a mix of everything GalaxySMP has, not one activity all day.
- **Shop demand:** the server shop pays full price for your first **$400** of sales each day, half price up to $1,500, then a fifth. **/sell** shows where you are. Selling to other players (shop chests, the Auction House, the Farmers Market) has no limit.
- **Jobs pay more evenly:** Lumberjack $0.20 a log (was $0.08), Farmer $0.10 a crop (was $0.04), Builder $0.04 a block (was $0.02) and Pilot $2 per 1,000 blocks (was $1). Every job still pays up to $300 a day.
- **New job: Fisher.** $1 for every fish you reel in with a rod, any day.
- **Daily quests from all over the server:** new quests for fishing, restaurant dishes, the Post Office, player shops, driving, the School, dungeons and flights. Your three quests always come from three different parts of the server, and they pay more: $15, $35 and $75.
- **Cars cost less:** Golf Cart $3,000, Sedan $10,000, Pickup $12,500, Sports Car $30,000, and a driver's license is $500. Galaxy Insurance now costs 1.5% of your car's price a week (at least $50) instead of $400 for every car.
- **Towns:** power is $15 and water $10 a day per shared plot (was $40 and $25).
- **PvP** now tops out at $300 a day, like a job.

**Needs the update:** everything except the town utility prices uses **GalaxyLink 2.158.0**.`,
  },

  {
    id: "2026-12-21-logo-maker-and-signs",
    title: "Logo maker, Logo Signs and Logo Banners",
    body: `Give your business a real brand, then put it on your building.
- **Logo maker:** make a logo in the Galaxy Business app, under **Logo and brand** in your company or **Settings > Logo maker**. Start from a ready-made idea or choose your own icon, layout, font and colors. You can also upload a picture. Founders and Co-Founders can set a design as the company's logo.
- **Logo Sign, Logo Banner and Hanging Logo Sign:** place one where the top right corner should be, choose the size (up to 6 blocks high by 10 blocks long) and pick a logo or picture. It is scaled to fit.
- **Hanging Logo Signs** show the picture on both sides.
- **Change it any time:** tap your sign to change the picture, the size or the look, or to take it down. Other players can't break it.
- Buy them in **/business > Logo signs** (Logo Banner $60, Logo Sign $75, Hanging Logo Sign $120) or craft them.

**Needs the update:** the logo maker works now. The signs and banners need **GalaxyLink 2.159.0** and the new GalaxySMP add-on (icons 1.64.0, blocks 1.0.66).`,
  },
  {
    id: "2026-12-21-skills-events-bounties",
    title: "Skills, world events, bounties, teamwork and a rest bonus",
    body: `New ways to play together and to mix things up in game.
- **Skills (/skills):** Mining, Farming, Cooking, Driving and Fishing level up from what you do, whatever your job. Each has a small perk: Haste for miners, extra crops, more filling food, less fuel and bonus fish. Levels go from 1 to 20.
- **World events:** every few hours something happens for a while: a **Traveling Merchant** (**/merchant**) with rare items below Shop prices, a **market boom** or **crash** for one Shop category, a **fishing frenzy**, a **gold rush** for Miners and Diggers, or **double XP** for one skill. **/worldevent** shows what's on.
- **Bounties (/bounty):** post the items you need and a reward, or hand over items for someone else's bounty and get paid at once. Items arrive by post, so nobody has to be online at the same time.
- **Teamwork:** work near another player with the same job for **+25%** pay.
- **Rest bonus:** back after 3 or more days away? Your first hour pays +50% job pay and double skill XP.
- **/jobs** now has buttons for Bounties and Skills.

All of this uses **GalaxyLink 2.160.0**.`,
  },

  {
    id: "2026-12-21-logo-maker-2",
    title: "A bigger, better logo maker",
    body: `The logo maker in Galaxy Business has been rebuilt.
- **Ideas first:** it opens with ready-made logos for your business name, with icons that match it. Like one part? **Show me more** can keep your icon, colors or letters.
- **New looks:** round seals, arched names, ribbons, crests and two-part logos, with 3D, shadow, outline and glow letters, patterned backgrounds and borders.
- **More to choose from:** 18 fonts, 24 color sets and more than 300 icons you can search.
- **Draw your own icon:** a pixel editor with fill, mirror and undo.
- **Cleaner uploads:** take away a plain background and cut off empty edges.
- **Easier to use:** undo and redo, a preview on a wall, hanging or at small sizes, and a warning with a one-tap fix when the colors are hard to read.

Logos you already made stay as they are, and you can open them in the new editor. Find it under **Logo and brand** in your company or **Settings > Logo maker**.`,
  },

  {
    id: "2026-12-21-streets-addresses-gps",
    title: "Streets, addresses and GPS",
    body: `The city now has real streets, and everyone can find their way.
- **Street Signs:** green, New York style. Place one, type the street's name and pick the ending: St, Ave, Rd, Way, Ct and more. Add a cross street for a corner. Only admins can get them; they can't be bought or crafted.
- **Addresses:** plots along a street get a house number by themselves, and apartments get an Apt number. Change yours in the Plot Manager, or make it unlisted.
- **GPS on your phone:** type an address, or pick a shop, street, warp or one of your own places. An arrow shows the way along the streets. You can also type **/gps 123 Galaxy Ave**.
- **Addresses in chat:** you can now type addresses that exist in the game. In website chat they open the map. Real-life addresses stay blocked, for your safety.
- **Server Map:** streets are drawn on the map, and you can search for an address.

**Needs the update:** streets, addresses and GPS need **GalaxyLink 2.163.0** and the new GalaxySMP add-on (icons 1.65.0, blocks 1.0.67).`,
  },
  {
    id: "2026-12-21-malls-roles-permits",
    title: "Run a mall, more roles and more permits",
    body: `Galaxy Business now has everything you need to run a mall, plus more ways to share the work.
- **Malls:** a new **Mall** tab holds all your stores, floor by floor. Add a whole row at once, set the weekly rent and see who rents what.
- **Rent by itself:** rent is collected every week from each store's bank account, and you can see who is late.
- **Applications and offers:** companies can apply for a free store on your company page, or you can offer them one.
- **Requests and announcements:** stores can ask for a repair or a change, and you can notify every store at once.
- **Eight new team roles,** such as Assistant Manager, Human Resources, Warehouse Manager and Mall Manager. Founders can also **make their own roles** and pick what each one can do.
- **Eight new permits:** pop-up store, market day, construction, demolition, street closure, live show, fireworks and filming. There are new licenses for malls, hotels and entertainment too.
- **Easier to manage:** your company's HQ lists every tool in one place, and settings open right in the workspace.

If you rent a store in a mall, you find it in your company's **Locations** tab.`,
  },
  {
    id: "2026-12-21-mall-buildings-industries",
    title: "Mall buildings, and tools for every industry",
    body: `Running a mall is better organized, and every industry has its own management card.
- **Buildings and levels:** a mall now has buildings, each with its own levels. Pick a building and see its stores level by level.
- **Faster setup:** add stores to every level at once, with numbers like B2-301 given for you, and change the rent of a whole level in one go.
- **Find any store:** search by store number or company name.
- **Made for your industry:** your company's HQ shows the tools for what it does, such as **Mall management**, **Restaurant management** or **Hotel management**. New industries: Mall, Manufacturing, Hotels, Entertainment, Gas stations and Insurance.
- **Licenses need approval:** paying isn't enough. The owner approves every license and every renewal, and the fee comes back if the answer is no. Tools that need a license stay locked until then.

Set your industry in your company's **Settings**.`,
  },
  {
    id: "2026-12-21-licenses-control-panel",
    title: "Licenses and permits in the Control Panel",
    body: `Business licenses and permits are now decided in the **Control Panel**, under **Economy**.
- The **Overview** shows how many are waiting, and the Economy tab has a number next to it.
- Notifications about new applications open the right place.

Companies still apply the same way, in their **Licenses** tab in Galaxy Business.`,
  },
  {
    id: "2026-12-21-biz-my-business",
    title: "Galaxy Business: My business overview, weekly money and job invites",
    body: `Running a company in Galaxy Business just got easier.
- **My business:** the top of Companies adds up every company you run (sales, money owed, payroll, team and who's online) and lists everything that needs you across all of them.
- **Money, last 8 weeks:** each company's HQ shows money in and money out week by week, with this week compared to last week.
- **Invite to apply:** Founders and Co-Founders can invite anyone to apply for an open job straight from their profile.`,
  },
  {
    id: "2026-12-21-biz-automations",
    title: "Galaxy Business: Automations in the company HQ",
    body: `Companies can now do more by themselves. The HQ has a new **Automations** card for Founders and Co-Founders:
- **Invoice reminders:** companies that haven't paid your invoice get a reminder every few days (you pick how often, 3 reminders at most).
- **Automatic payday**, **bills that pay themselves** and **low stock alerts** are now switched on and checked from the same place.`,
  },
  {
    id: "2026-12-22-biz-team-board-books",
    title: "Galaxy Business: Team board and real profit",
    body: `Two upgrades for running a company in Galaxy Business:
- **Team board:** every company's HQ now shows the team's announcements (acknowledge them right there), who works today and your next shift.
- **Real profit:** costs and income your team logs in **Books** now count in the HQ money chart and in Profit and loss. Books entries can repeat every month (like rent), and the HQ tells you when a budget goes over.`,
  },
  {
    id: "2026-12-22-biz-store-customers",
    title: "Galaxy Business: Know your customers",
    body: `The Store in Galaxy Business has a new **Customers** tab. It lists everyone who bought from you, with their orders, how much they spent and when they last came, plus how many customers came back.
- Filter for **Regulars**, **New** customers and people who **haven't been back**.
- **Send a coupon** to one customer: they get a notification with a code only they can use, once.`,
  },
  {
    id: "2026-12-22-complete-logo",
    title: "Complete and Complete Network have new logos",
    body: `Complete bank cards now show the COMPLETE wordmark, with a glowing orange orb as the O. Cards on the Complete Network carry the same wordmark with NETWORK spaced out underneath, in place of the plain network name.`,
  },
  {
    id: "2026-12-22-delete-card-types",
    title: "Banks can now retire a card for everyone",
    body: `Whoever runs a bank can delete one of its card types from bank management (open the card type, then Delete for everyone). Every card of that type closes, and money loaded on a card goes back to its holder's checking. A card that still owes money stops working right away and closes by itself once it's paid off, so no debt is lost. Holders are told by message.`,
  },
  {
    id: "2026-12-22-get-card-by-bank",
    title: "Get a card is now organized by bank",
    body: `On the Get a card page, cards now sit under the bank that offers them, with your own bank first. A new row of bank filters shows one bank's cards at a time, alongside the card type filters.`,
  },
  {
    id: "2026-12-22-more-card-designs",
    title: "More ways to design bank cards",
    body: `The bank card designer has more to choose from: nine new finishes (Sapphire, Ruby, Amber, Slate blue, Ivory, Ice, Obsidian, Olive and White marble), three new metals, four new textures, eight new accents, two new letterings, two new edges, a Shine setting (gloss, frosted or dark corners), and an optional middle colour for your own colours. There are eight new ready-made looks too. Cards that are already designed look exactly as before.`,
  },
  {
    id: "2026-12-22-better-card-accents",
    title: "Better and more card accents",
    body: `The card designer has 33 accents now. Twelve are new: Light beam, Silk, Art deco, Bubbles, Ocean waves, Horizon grid, Comet, Big sparkle, Soft glow, Petals, Ripple and Sound bars. Sixteen others got finer, more detailed drawings with soft fades, including Rings, Orbit, Stars, Contours, Rosette, Globe, Mountains and Crest frame. Accents already used on saved cards keep their exact look.`,
  },
  {
    id: "2026-12-22-card-backs-3d",
    title: "Cards now have a back, and you can flip them",
    body: `Big cards in #Bank and the Galaxy Bank app are now 3D: tap a card, drag it sideways or press Flip card to turn it over. The back has a magnetic stripe, a signature strip with your name, the security code, the bank's words, a hologram and the network's logo. Banks can design the back in the card designer (its colour, accent, stripe colour, signature strip and the words on it); cards designed before get a back that matches their front. The designer also has ten new elegant accents: Filigree, Laurel, Damask, Deco frame, Fine pinstripe, Seal, Swirl, Crown, Jewel and Arc lines.`,
  },
  {
    id: "2026-12-22-card-layouts",
    title: "Design every part of a card",
    body: `The card designer has a new Layout section: put the card number on the front, the back or both sides; change its size, style (flat, raised, glow, spaced out) and alignment; move the bank logo left, centre or right and resize it; put the chip on either side; hide or resize the name; move the network logo to the top; mirror or resize the accent; and pick sharp or extra-round corners. You can also choose your own colours for the lettering on each side and for the accent, and there are four new letterings (Display, Grotesk, Script and Pixel). The words on the back can now be up to 300 characters. Cards already designed look exactly the same.`,
  },
  {
    id: "2026-12-22-card-bulk-changes",
    title: "Change many card types at once",
    body: `Banks can now update several card types in one go. In #Bank > Manage > Card types, tap Change many at once, pick what to change (the back, the layout, colours, the accent, lettering, or metal and shine), copy it from one of your card types or a new design, and choose which card types get it. Only the parts you pick change; everything else stays as each card was designed. You see every card before and after, and can undo the change right after.`,
  },
  {
    id: "2026-12-22-biz-run-it-remotely",
    title: "Galaxy Business: Run your company from anywhere",
    body: `You can do more with your company in Galaxy Business when you're not in game:
- **While you were away:** the HQ shows what happened since you last looked, like orders, invoices paid, factory output and new applications.
- **Keep making this:** factory orders can repeat by themselves while the warehouse has the materials. You get a notification if one stops.
- **Buy orders:** post what your company needs at your price, and other companies sell it to you. The money is held safely until it's filled or you close the order. You can also sell your goods into other companies' buy orders.`,
  },
  {
    id: "2026-12-22-fair-prices",
    title: "Fairer prices across GalaxySMP",
    body: `Every price on the server now sits on one scale, so money feels worth earning. An hour of mixed play earns about $250, and a big goal takes about a week.

- Shop items, cars, gas, tuning, phones, crate keys, flights, plot upgrades, school courses and clothing all cost less and make sense next to each other.
- Rare gear like elytra, beacons and netherite is still a real goal.
- Business licenses, permits, the realtor license, town levels, utilities and property tax were lowered to match.

See "What things cost" in the Help Center for the full list.`,
  },
  {
    id: "2026-12-22-balance-cleanup",
    title: "Balance cleanup",
    body: "To match the new prices, a few balances far outside the normal range were set back to $2,500. Everyone else keeps their money.",
  },
  {
    id: "2026-12-22-government-app",
    title: "The Government app, and companies like in the US",
    body: "The government has its own app: gov.galaxymc.us. See your ID, driver's license, cars and fines, start a company, vote on laws and sign petitions, all in one place.\n\nThere are now three kinds of companies. A sole proprietorship ($100) starts right away and stays small. An LLC ($500) or a corporation ($2,000) is approved by the government first. Every 30 days a company files a short report and an income tax return, and both are filled in for you. Filing a week late adds a late fee, and after two weeks the company can't sell until it files.\n\nCompanies that were already open were registered for free: public ones are corporations and private ones are LLCs. Their first filings are due in 30 days.\n\nWith the next game update you can get an ID at the DMV. You'll need one for a driver's license, to start a company or to get a loan. If you already have a license or a company, you already have an ID. It only shows your gamertag and a number.",
  },
  {
    id: "2026-12-23-government-app-2",
    title: "A better Government app",
    body: `Everything about the government now lives in one place, the Government app (gov.galaxymc.us). It's no longer in the Bank.

- **For you:** My ID starts with what you can do right now, like a company report to file or a law to vote on.
- **Budget:** the public budget and town project requests moved here from the Bank. Old links still work.
- **For officials:** the Desk is organized in tabs. One list holds everything that waits for an answer, now including town projects and petitions, and there are pages for how each agency is doing, officials, companies and recent activity.
- **Records:** part of a gamertag is enough to find someone.

We also fixed the Desk not opening while a company application was waiting.`,
  },
  { id: "2026-12-23-logo-signs-fixed", title: "Logo signs, fixed",
    body: `Arriving with the next server update (GalaxyLink 2.169.0):

- **Logo Signs, Logo Banners and Hanging Logo Signs keep their picture.** They could turn into empty frames after you left the area or the server restarted. Signs that are already up repair themselves when someone comes near.
- **Place them low, too.** A sign placed on the ground now moves up to fit the size you choose.
- **/car, /winter and /holiday** work as commands again.` },
  {
    id: "2026-12-23-government-app-3",
    title: "Finding things in the Government app",
    body: `The Government app is easier to get around.

- **Agencies:** type what you need, like "inspection" or "permit", and see every paper that fits, with its price.
- **Government:** a clearer front page that leads to the agencies, laws, petitions and budget. For players it's now in the bottom bar on phones.
- **For agency teams:** each agency's page has tabs for requests, papers, the team, money and settings.
- **For officials:** look an applicant up straight from the Desk, use ready answers when you say no, and the list keeps itself up to date.`,
  },
  {
    id: "2026-12-23-government-app-4",
    title: "A more realistic government",
    body: `The Government app now looks and works like a real government.

- **New look:** an official government site, with a seal, clear white pages and a page about the three branches of government.
- **Bills become laws:** players vote on a bill, then the President has 3 days to sign or veto it. A bill that two thirds voted for can't be vetoed. The President can also issue executive orders.
- **Official papers:** approved permits, company certificates and the full text of every law open as documents with a seal and a signature. You can print them.
- **ID cards and licenses** look like the real thing, still with only your gamertag and a number on them.
- **Applications** have form numbers and show each step, from received to decided.`,
  },
  {
    id: "2026-12-23-government-app-5",
    title: "A much better Government app",
    body: `The Government app has a new front page and a lot more to do.

- **New front page:** search for anything the government does, tap a service to see how it works, and read the latest news.
- **Government jobs:** agencies post jobs, you apply in the app, and the team is paid from the agency's own account.
- **Public alerts:** the government can put a warning on top of every page, for a storm, an event or danger.
- **Property tax** can be paid in the app.
- **Emblems** for every agency, and an "I Voted" sticker when you vote.
- **The government isn't a company:** it and its agencies have no ticker or shares, and they're no longer in Galaxy Business or the company lists.

Arriving with the next server update (GalaxyLink 2.170.0): apply for government jobs and run an agency's team with /government.`,
  },
  { id: "2026-12-23-logo-signs-look", title: "Logo signs show the right picture, and look better",
    body: `Arriving with the next server update (GalaxyLink 2.171.0):

- **Pictures are drawn correctly.** Logo Signs, Logo Banners and Hanging Logo Signs could show scrambled lines, wrong colors and a black strip. The same problem is fixed for printed phone photos and the /map item.
- **Bigger logos.** Empty space around a logo is trimmed, so it fills more of the sign.
- **A new look.** Signs have a metal frame, and banners hang from a wooden rod like real cloth.

Signs that are already up change by themselves.` },
  {
    id: "2026-12-23-blub-dumpling-looks",
    title: "Squishy Dumplings, and the original Blubs are back",
    body: `- **Dumplings** now look like dumpling squishies: round and plump, with pleats twisted together on top, a smile and rosy cheeks, in all 8 colors. When they land from a hop, they squish flat and slowly rise back.
- **Blubs** have their original look back: the simple, square body with the sleepy face.

Your pets keep their names, levels and homes.

**Needs the update:** this uses **icons pack 1.68.0** and **blocks pack 1.0.70** (both in the new GalaxySMP.mcaddon).`,
  },
  {
    id: "2026-12-24-home-utilities",
    title: "Light switches, doorbells and door locks",
    body: `Four new pieces for apartments and houses, all simple and made to look at home next to vanilla blocks. Craft them at a crafting table.
- **Light Switch:** put it on a wall and tap it to turn every Floor Lamp and Ceiling Light in the room on or off. A switch only reaches lights in its own plot or apartment, never the neighbours'.
- **Ceiling Light:** a flat light under the ceiling. Use a switch, or tap the light itself.
- **Doorbell:** anyone can ring it. Everyone who lives there hears about it, wherever they are. If you're home, you can tap **Let them in** to open your locked doors for that visitor for one minute.
- **Door Lock:** put it next to a door. While it shows a red light, only the owner, roommates and Builders can open doors next to it. Residents tap it to lock or unlock it, and it shows a green light when unlocked.
- **Needs the update:** this uses **icons pack 1.69.0**, **blocks pack 1.0.71** (in the new GalaxySMP.mcaddon) and **GalaxyLink 2.172.0**.`,
  },
  {
    id: "2026-12-24-store-baskets-alarms",
    title: "Shopping baskets and anti-theft alarms",
    body: `Stores with a Cash Register now work like real stores: fill a basket from the shelves, pay at the register, and alarms catch anyone who walks out without paying.
- **Add to basket:** tap a shop chest in a store and pick **Add to basket**. Nothing is charged until you pay. Tap a **Shopping Basket** block to see your basket or remove things.
- **Pay at the register:** tap the Cash Register and pick **Pay for your basket**, or ask a cashier to ring it up. You pay for everything at once and get a paper receipt.
- **Anti-Theft Alarm:** a new block you craft from 3 iron ingots, 2 redstone and a note block. Put it on the wall above your store's door and tap it to turn it on. If someone walks out under it with an unpaid basket, it beeps and flashes red, the items go back on the shelves, and the owner gets a message.
- **Leaving without paying:** a basket you don't pay for goes back on the shelves when you leave the store. Nothing can be stolen.
- **Needs the update:** this uses **icons pack 1.70.0**, **blocks pack 1.0.72** (in the new GalaxySMP.mcaddon) and **GalaxyLink 2.173.0**.`,
  },
  {
    id: "2026-12-24-search-everything",
    title: "Search: find anything without typing commands",
    body: `You no longer need to remember commands to find things on GalaxySMP.
- **Search:** open the GalaxySMP Menu (the compass in your last hotbar slot), tap **Search** and type a word like bank, car, job or fish. Tap a result and it opens.
- **Browse:** the Search page also shows popular features and groups like Getting around, Money and work, City life, and Friends and fun.
- **Everywhere:** Search is also the first app on your phone and a button in the help menu.
- **No typing names:** paying a player, teleport requests, calls and messages ask for the name in a short form.
- **Fewer commands:** your homes list, quests, achievements, stats, skills, cosmetics, your membership, the server goal and the richest players now open from Search instead of a command.
- **Help:** "Ask staff for help" moved from the Main Menu into Search.
- **Needs the update:** this uses **icons pack 1.71.0** (in the new GalaxySMP.mcaddon) and **GalaxyLink 2.174.0**.`,
  },
  {
    id: "2026-12-24-simpler-art",
    title: "Simpler, cleaner furniture and cars",
    body: `Furniture and cars now share one simple style, so they look at home next to vanilla blocks. Everything you've already placed or bought updates by itself.
- **Calmer surfaces:** the speckled noise on sofas, fridges, counters, car paint and more is much softer.
- **Less clutter:** store shelves, drinks fridges, clothes racks, display cases, the fireplace, the decorated tree, bank and police furniture and the holiday pieces lost their busy little extras.
- **Cars:** rounder wheels, clearer windows and plain bumpers. Speeds and seats haven't changed.
- **Screens:** the TV, Tablet, Laptop and Computers show one clean picture instead of tiny icons.
- **No more flickering:** we fixed surfaces that flickered on cars, beds, the police barrier, fruit bowls, street signs and other pieces.
- **Needs the update:** this uses **icons pack 1.72.0** and **blocks pack 1.0.73** (both in the new GalaxySMP.mcaddon).`,
  },
  {
    id: "2026-12-24-pet-care",
    title: "Pet care: feed, wash and play with your pets",
    body: `Your Penguins, Dumplings, Blubs and Bunnies now need a little looking after, and there are new Pet Supplies to do it with.
- **Fed and Clean:** every pet has two new meters next to Fun, shown on its page in **/pet**. They only go down while your pet is with you, never while you're away. A hungry or dirty pet gets bored faster, and a hungry one levels up more slowly.
- **Pet Food:** tap your pet with it to feed it.
- **Food Bowl:** tap it with Pet Food to fill it (4 servings). Hungry pets nearby walk over and eat by themselves, so pets that live at home stay fed while you're out.
- **Pet Shampoo:** tap your pet with it for a bubbly bath. Penguins also get a little cleaner when they play in the water.
- **Toy Ball:** tap your pet with it, and it runs after the ball and brings it back. The ball is never used up.
- **Pet Bed:** at night, pets near a bed curl up and sleep. They heal while they sleep and don't get hungry or bored. Play with a pet to wake it up.
- **Where to get them:** Pet Supplies can't be crafted. Buy them in a store, or under **Pet Supplies** in the Shop. Companies can make them in a factory (the new Pet Supplies line) and sell them in their stores.
- **Needs the update:** this uses **icons pack 1.73.0** and **blocks pack 1.0.74** (both in the new GalaxySMP.mcaddon), and **GalaxyLink 2.175.0**.`,
  },
  {
    id: "2026-12-24-first-steps",
    title: "First Steps: a guided start for new players",
    body: `New players now get a short guide that takes them from their first join to a life in the city. Arriving with the next server update (GalaxyLink 2.176.0):

- **Four steps:** get an ID, start a first job, open a bank account and find a home. Do them in any order, or skip any of them.
- **A phone to start with.** First Steps is the first app on it, and a bar at the top of the screen shows what to do next.
- **GPS leads the way** to the DMV, an ATM or a free plot, and tells you what to do when you get there.
- **Tools for your first job** are included.
- **Rewards:** $50 for each step, and $250 more for doing all four.
- **Fixed:** the bed in the starter kit now arrives. New players weren't getting it.

Already playing? Find First Steps in Search or the Help menu to see what you haven't done yet. The rewards are for new players.`,
  },
  {
    id: "2026-12-24-trucks-and-freight",
    title: "Trucks, deliveries and better driving",
    body: `Cars can now do real work for businesses.
- **Trucks:** the DMV now sells the **Box Truck** ($5,000) and the **Semi Truck** ($10,000), the vehicles with the most cargo space.
- **Cargo:** every vehicle carries goods. A Pickup holds 9 stacks, a Box Truck 27 and a Semi Truck 54.
- **Loading Docks:** businesses buy one at the DMV and place it at their factory, warehouse or store. Park by it to load goods from your company's warehouse or your inventory, unload, and collect deliveries into the warehouse.
- **Freight jobs:** Founders and Co-Founders can pay a driver to take goods to another business's dock. Drivers find jobs in **/car > Freight jobs**, follow the GPS, and get paid when they deliver.
- **Better driving:** stopping close to a wall no longer counts as a crash, cars no longer hop, and driving into deep water floods the engine (call a tow truck).
- **Needs the update:** this uses **icons pack 1.74.0** and **blocks pack 1.0.75** (in the new GalaxySMP.mcaddon), and **GalaxyLink 2.177.0**.`,
  },
  {
    id: "2026-12-24-pet-fixes",
    title: "Pet fixes: no fall damage again, and Dumpling Treats in the recipe book",
    body: `Two small fixes for pets, found on the test server.
- **No fall damage:** Dumplings, Blubs and Bunnies are safe from falls again, and Penguins from drowning and freezing. The game had stopped reading that setting.
- **Dumpling Treats:** the recipe (wheat, kelp and sugar) now shows in the recipe book once you have kelp.
- **Needs the update:** this uses **blocks pack 1.0.76** (in the new GalaxySMP.mcaddon).`,
  },
  {
    id: "2026-12-24-car-dealerships",
    title: "Car dealerships",
    body: `You can now run your own car dealership.
- **Open one:** buy a **Dealer Desk** at the DMV and place it in your showroom. Tap it to name the dealership, choose what you pay for used cars, and send sales to your company's bank account if you like.
- **Stock the lot:** order new cars at 85% of the DMV price and set each car's price. A lot holds 12 cars.
- **Test drives:** customers can take any car on the lot for a free 2-minute drive. They need a driver's license, and the car goes back by itself.
- **Used cars:** players can sell their car to a dealership for its offer, and the dealership resells it.
- **Needs the update:** this uses **icons pack 1.75.0** and **blocks pack 1.0.77** (in the new GalaxySMP.mcaddon), and **GalaxyLink 2.179.0**.`,
  },
  {
    id: "2026-12-24-work-uniforms",
    title: "Work uniforms for police, firefighters, chefs and cashiers",
    body: `Jobs now come with a uniform. Open **Search** in the GalaxySMP Menu and pick **Work shift**, or use the Police menu if you're an officer, then start your shift.

- **Four uniforms:** Police (cap, shirt with a badge, trousers and duty shoes), Firefighter (red helmet and a turnout coat with reflective stripes), Chef (chef's hat and jacket) and Cashier (store visor, polo with a name tag and khakis).
- **Who can wear them:** police officers and chiefs, firefighters, and business employees whose job title says Chef, Cook or Cashier. Founders and Co-Founders can wear the chef and cashier uniforms.
- **Your things are safe:** what you're wearing is put into safekeeping when the shift starts and goes back on when it ends. If you leave or the server restarts mid-shift, everything comes back the next time you join. The uniform stays on during the shift and gives no armor protection.

- **Needs the update:** work uniforms need **GalaxyLink 2.180.0** and the new add-on (icons pack 1.76.0, blocks pack 1.0.78).`,
  },
  {
    id: "2026-12-24-road-builder",
    title: "City building: roads in one go",
    body: "Our builders can now lay a complete road between two spots: lanes, center line, sidewalks and street signs. Roads that cross get an intersection with crosswalks and a corner sign, and roads follow gentle slopes. Expect the city streets to grow, and any plot next to a named street gets its address automatically. Needs the update: GalaxyLink 2.178.0 or newer.",
  },
  {
    id: "2026-12-24-traffic",
    title: "Traffic lights, speed limits and street lights",
    body: "City roads now have working traffic lights, stop signs, speed limit signs and street lights that turn on at night. Watch your speed: go well over the limit and you get a warning first, then a speeding ticket. You can pay it or contest it in court with /police. The guide is in Community > #Support > Help Center: Streets, addresses and GPS. Needs the update: GalaxyLink 2.182.0 and the new add-on (icons pack 1.77.0, blocks pack 1.0.79).",
  },
  {
    id: "2026-12-24-moving-day",
    title: "Moving day: take your furniture to your new home",
    body: `Moving to a new plot or apartment no longer means breaking and carrying every piece by hand. Open **/plot** and tap **Moving day**.
- **Pack up a room:** stand in a room of your home and the furniture around you goes into moving boxes, 8 pieces a box. Beds and fridges go in whole, and a fridge's food goes into the box with it.
- **Load a truck:** park a vehicle next to the boxes and load them. Each box takes one stack of cargo space, so a Pickup carries 9 boxes, a Box Truck 27 and a Semi Truck 54. Bigger moves can take more than one trip.
- **Unpack:** drive to your new home, unload the boxes there and unpack them. Everything goes back to your inventory. If it's full, the rest waits in the box, so nothing is ever lost.
- A vehicle with moving boxes in it can't be sold until they're unloaded.
- **Needs the update:** this uses **GalaxyLink 2.181.0**. No new packs are needed.`,
  },
  {
    id: "2026-12-24-parking",
    title: "Parking, tickets and towing",
    body: `Cars now need a place to park.
- **Meters and garages:** park, tap the Parking Meter or Pay Station, and pick how long. You get a reminder before your time runs out. **/car > Find parking** shows the closest places with GPS.
- **Open your own garage:** buy a **Pay Station** at the DMV ($1,000), place it in your plot, set your price and paint parking spaces on the ground. The money goes to you or your company, and you can sell 7-day passes.
- **Parking tickets:** police officers can ticket cars that haven't paid, block the way or stand by a **No Parking sign**. Crouch and tap a parked car to start. You always get 5 minutes to pay first at a meter or garage.
- **Towing:** a towed car goes to the impound. Pay its tickets or contest them in court with **/police**, then pick it up at a Police Desk or the DMV.
- **Needs the update:** this uses **icons pack 1.79.0** and **blocks pack 1.0.81** (in the new GalaxySMP.mcaddon), and **GalaxyLink 2.185.0**.`,
  },
  {
    id: "2026-12-24-editor",
    title: "A new Editor for building the city",
    body: "Our builders have a new tool: the Editor. They can fill, replace, copy, move and level whole areas with a few taps, build roads from the same menu, and undo any change. Expect new streets, parks and buildings to go up faster. The Editor is for admins only, and it never changes other players' plots, chests or furniture. The guide is in Community > #Support > Help Center: The Editor. Needs the update: GalaxyLink 2.184.0.",
  },
  {
    id: "2026-12-24-hotels",
    title: "Hotels: rooms by the night, key cards and room service",
    body: `You can now stay at a hotel, or run your own.
- **Stay the night:** pick a room at the **Front Desk** and pay by the night (24 hours). Your **Key Card** opens your door, and only yours. Find hotels in **Search > Hotels**.
- **Your key card does the rest:** use it for room service, extra cards for friends, more nights, or to check out. Nights you haven't started are refunded if you leave early.
- **Run a hotel:** craft a Front Desk and **Key Card Locks**. Put a lock next to a room's door and tap it: the space behind the door becomes a room with your price.
- **Hotel staff:** Receptionists check guests in and earn a cut. Housekeepers can open every room. Waiters bring room service to the door.
- **License:** a hotel needs an approved **Hotel** license before guests can check in.
- **Needs the update:** this uses **icons pack 1.78.0** and **blocks pack 1.0.80** (in the new GalaxySMP.mcaddon), and **GalaxyLink 2.183.0**.`,
  },
  {
    id: "2026-12-24-build-jobs",
    title: "Construction companies: get something built",
    body: `Need a house, a shop or a park, but no time to build it? Post it as a **build job** and hire a construction company.
- **Post it:** say what you want, where, and your budget. Open **Jobs > Build jobs** in the Galaxy Business app, or **/business** > **Build jobs** in game.
- **Pick a plan:** construction companies send plans with a price, a number of days and up to 6 stages. Ask for changes, or approve the one you like.
- **Pay in stages:** the bank holds the money and pays each stage once you approve it. If a company runs out of time, you can end the job and get back what isn't paid yet.
- **A safe building site:** while the job runs, the company's team can build on your plot. Your chests stay closed to them.
- **Start your own:** any company in the **Construction** industry can take build jobs. Building in a public place needs a Construction permit from the government.

The guide is in Community > #Support > Help Center: Build jobs and construction companies.
- **Needs the update:** build jobs in game need **GalaxyLink 2.186.0**. No new packs are needed.`,
  },
  {
    id: "2026-12-24-fire-department",
    title: "The fire department: put out fires for pay",
    body: `GalaxySMP now has a fire department, and you can join it.
- **Become a firefighter:** pass the **Fire Academy** at the school ($250), then tap a **Gear Locker** at a fire station to start your shift. You get your uniform and a **Fire Hose**.
- **Answer the call:** while firefighters are on duty, small fires start in buildings that have a **Fire Alarm**. You get an alert and GPS directions.
- **Put it out:** aim the hose at the bottom of the flames. It needs a **Fire Hydrant** or the **Fire Truck** close by. Each fire pays $20 plus $2 for every flame you put out, up to $300 a day.
- **The Fire Truck:** call one at the station and drive it to the fire with your crew. You need a driver's license to drive it.
- **Nothing gets damaged:** fires never spread, never burn blocks and never hurt anyone. If nobody comes, they go out by themselves.
- **For your own building:** craft a **Fire Alarm** if you'd like firefighters to visit. Tap it to switch its fires off at any time. Anyone can buy a **Fire Extinguisher** at a Fire Desk for $25.
- **Needs the update:** this uses **icons pack 1.80.0** and **blocks pack 1.0.82** (in the new GalaxySMP.mcaddon), and **GalaxyLink 2.187.0**.`,
  },
  {
    id: "2026-12-24-real-phone",
    title: "Your phone now looks like a real phone",
    body: `Opening your phone now brings up a real phone on your screen.
- **A home screen:** the clock, your cash and your apps as icons. Tap one to open it.
- **Its size fits your screen:** the phone is as tall as your screen allows. On a tablet it almost fills the screen.
- **Each app has its own look:** Bank, Biz, Community, Government, GPS, Delivery, Camera and Notes each have their own header, icon and colours, in the style of the Galaxy Bank and Galaxy Business apps.
- **The same with commands:** **/bank**, **/business**, **/gps** and **/government** open in the same app look.
- **Put it away:** tap the **X** at the top or the bar at the bottom.
- **Needs the update:** this uses **icons pack 1.81.0** (in the new GalaxySMP.mcaddon) and **GalaxyLink 2.188.0**.`,
  },
  {
    id: "2026-12-24-phone-apps-like-the-real-apps",
    title: "Phone apps now look like the real Galaxy Bank and Galaxy Business apps",
    body: `The apps on your phone are now laid out like the real apps on bank.galaxymc.us and biz.galaxymc.us.
- **A normal phone shape:** the phone is tall and narrow on every screen, like a real phone. On a tablet it's simply bigger.
- **Bank:** a Home page with your total in a blue balance card, round **Deposit**, **Withdraw**, **Send** and **Cards** buttons, your credit score, main card and what's due, and your recent activity. The **Cards** page shows your card like a real card. Switch pages with the tabs at the bottom: Home, Cards, Credit, Business and More.
- **Biz:** the Companies page from the Business app, with a "My business" card, quick buttons (Start, Jobs, Browse, Build), your companies, a **+ Start a company** button and tabs at the bottom.
- **The real app icons:** Bank, Biz, Government and Community use the same icons as their apps on the website.
- **The same with commands:** **/bank** and **/business** open these same pages. Bank branches and ATMs keep their own screens.
- **Needs the update:** this uses **icons pack 1.82.0** (in the new GalaxySMP.mcaddon) and **GalaxyLink 2.189.0**.`,
  },
  {
    id: "2026-12-24-phone-becomes-ipad",
    title: "On an iPad, your phone becomes an iPad",
    body: `On iPad-shaped screens, the phone now opens as an iPad.
- **A wide tablet:** it almost fills the screen, with a slim frame and a small camera at the top.
- **More room:** in Bank and Biz, the tabs move to a sidebar on the left (like the apps on a computer), and the page uses the full width.
- **Phones stay phones:** on a phone, it's still the tall phone.
- **How it decides:** the game can't tell which device you have, only the shape of your screen. Screens that are close to square (iPads and most tablets) get the iPad. Wide screens (phones held sideways and most computers) get the phone.
- **Needs the update:** this uses **icons pack 1.83.0** (in the new GalaxySMP.mcaddon) and **GalaxyLink 2.190.0**.`,
  },
  {
    id: "2026-12-24-a-phone-for-everyone",
    title: "Everyone gets a phone, with an app for almost everything",
    body: `Your phone now lives in the **last slot of your hotbar**, where the Menu compass used to be. It's free, it stays in that slot, and you keep it when you die.
- **More apps:** besides Community, Biz, Bank, Government, GPS, Delivery, Camera and Notes, the home screen now has **Main Menu**, **Jobs**, **Cars**, **Homes**, **My Plot**, **Shop**, **Mail**, **Friends**, **Quests**, **Pets**, **Events**, **Minigames**, **News**, **Profile** and **Help**. Staff also get a **Staff** app.
- **The Main Menu is an app:** servers, minigames and your settings are one tap away, and **/menu** still works.
- **Fixed:** the home screen showed only some of its apps. It now shows them all, three to a row, and scrolls.
- **Your old things:** a Menu compass turns into your phone, and a phone you bought before is replaced by the one in your hotbar. Your photos and notes stay.
- **Needs the update:** this uses **icons pack 1.84.0** (in the new GalaxySMP.mcaddon) and **GalaxyLink 2.191.0**.`,
  },
  {
    id: "2026-12-24-phone-apps-that-stay-open",
    title: "Phone apps stay open and tell you what to do",
    body: `Phone apps no longer close with a line in chat when something is missing.
- **Account not linked:** Community, Biz, Bank and Government show a page with a **Link my account** button.
- **Website busy:** you get a **Try again** button instead of waiting for a chat message.
- **Nothing yet:** My Plot, Pets and Government explain what to do when you don't have one yet. My Plot has a button for a Plot Claiming Shovel.
- **Phone home:** apps have a **Phone home** button that takes you back to your home screen. The X still puts the phone away.
- **Homes** opens your homes, where you can go home or set a new one.
- **Jobs** and the **Shop** are now laid out like the other apps: your job or balance at the top, then quick buttons and the list. Cars, the DMV, My Plot, Police, Pets, Quests and the staff tools also open inside the phone.
- **Fixed:** a Community message that couldn't be sent is kept so you can fix it, Biz no longer shows two Start buttons, and the clock shows US Eastern time.
- **Needs the update:** this uses **icons pack 1.85.0** (in the new GalaxySMP.mcaddon) and **GalaxyLink 2.192.0**.`,
  },
  {
    id: "2026-12-24-every-menu-in-the-phone",
    title: "Every menu now looks like an app",
    body: `All the menus in the game got the same new look as the phone apps.
- **One look everywhere:** every menu opens on your phone screen, with a big title, its details in a card, and rows you can tap. Hotels, Parking, the Fire Department, Restaurants, Cash Registers, Towns, the Editor and Biz pages (malls, factories, construction) each show their own app icon.
- **New layouts:** **Cars**, the **DMV**, the **Police**, **My Plot**, **Pets** and **Daily Quests** now work like Bank and Biz: the important number at the top (your license, fines to pay, your plot, quests done), round quick buttons, and lists in cards.
- **Still the same:** what each menu does hasn't changed. The Main Menu keeps its own full-screen look.
- **Needs the update:** this uses **icons pack 1.86.0** (in the new GalaxySMP.mcaddon) and **GalaxyLink 2.193.0**.`,
  },
  {
    id: "2026-12-24-menu-fixes-after-testing",
    title: "Menu fixes after testing",
    body: `We tapped through about 700 menus on a test server. Fixes:
- **Bricks** can be bought in the Shop again (Building Blocks).
- **Back to your phone:** closing Link Account, Mail, Friends or Homes after opening them from the phone takes you back to the phone, not the Main Menu.
- **No more chat-only answers:** Town, Clubs, Leagues, Warps, the Airport, Trades, the Traveling Merchant and Fishing now show a page when there's nothing yet, with what to do next.
- **Needs the update:** **GalaxyLink 2.194.0** (the icons pack stays 1.86.0).`,
  },
  {
    id: "2026-12-25-server-console",
    title: "Quicker server updates and restarts",
    body: `Behind the scenes, the server is now run from a new console on the website.
- **Restarts with a warning:** you see a countdown in chat before the server restarts, so you can get somewhere safe.
- **Less waiting:** updates and fixes can be installed faster, and the server can be started again right away if something goes wrong.`,
  },
  {
    id: "2026-12-25-only-the-phone-opens-the-phone",
    title: "Menus are normal menus again",
    body: `Only your phone opens the phone screen now. Fixes:
- **Shops, elevators, registers, hotels, cars and every other menu** you open from a block, a person or a command open as normal menus again, not on the phone.
- **Close** closes the menu. It no longer sends you to your phone.
- **Holding the phone** no longer gets in the way: tapping an elevator button, a shop chest or a register with the phone in your hand uses that block.
- The phone's own apps (Bank, Biz, Community, Delivery, Government, GPS, Camera, Notes and Search) still open on the phone.
- **Needs the update:** **GalaxyLink 2.195.0** (the icons pack stays 1.86.0).`,
  },
  {
    id: "2026-12-25-console-files",
    title: "Safer server files",
    body: `Behind the scenes, the way we manage the server's files moved into our own website. It replaces an outside tool that no longer gets security fixes. Nothing changes for you in the game.`,
  },
  {
    id: "2026-12-25-server-health-report",
    title: "Quicker fixes for server problems",
    body: `Behind the scenes, the game server now sends us a short private health report every few minutes, so problems can be noticed and fixed sooner. Your chat messages are not part of it. Nothing changes for you in the game.`,
  },
  {
    id: "2026-12-25-console-new-look",
    title: "A clearer view of the server for the owner",
    body: `The private page we use to run the server has a new design. It shows at a glance if everything is running well and points out problems with a button to fix them. Nothing changes for you in the game.`,
  },
  // New release notes go right above this line. (The list below is NOT for release notes and never posts anything.)
];

// Ideas the server team posts in #Suggestions as @GalaxySMP so players can vote on them (each posted once).
// Old list, kept for reference only. Posting in #Suggestions is switched off: the owner said never to post there.
export const OFFICIAL_SUGGESTIONS = [
  {
    id: "ah-price-alerts",
    title: "Auction House price alerts",
    body: "Pick an item and the most you'd pay, and get a notification (on the website and in game) as soon as someone lists it at or below that price. Vote below to tell us if you'd use this.",
  },
  {
    id: "play-sessions",
    title: "Play Sessions",
    body: "Post a plan like \"Bedwars at 7 pm, who's in?\" in #Events. Other players tap I'm in, and everyone who joined gets a reminder 10 minutes before it starts. Vote below to tell us if you'd use this.",
  },
  {
    id: "2026-11-17-community-app",
    title: "Community feels like an app",
    body: `Getting around Community is faster, especially on phones.

**On phones:**
- **Bottom tabs:** Home, Messages, Friends, Alerts and You, like a chat app. The chat now uses the whole screen.
- **Home** is your channel list. Tap a channel and it slides in; tap the arrow or swipe right to go back.
- **Swipe left** in a channel to see who's online.
- **Your phone's Back button** now goes back to the previous screen and closes open menus, instead of leaving the page.

**Everywhere:**
- **Unread counts:** channels with new messages show how many you missed, and a **red badge** when someone @mentions you or replies to you. They're remembered between visits, and **Mark all as read** clears them.
- **Quick switcher:** tap **Find a channel or person** above the channels (or press Ctrl+K, or Cmd+K on a Mac) to jump to any channel or start a message with anyone.
- **Back and Forward** in your browser move between the channels you visited.`,
  },
  {
    id: "2026-11-17-friend-bot-fix",
    title: "Friend list joining is back",
    body: `Joining GalaxySMP from **Play > Friends** (for Xbox, PlayStation and Switch players) works again. It stopped working after the Xbox friend bot updated to a newer version; the server now gives it the room it needs, and recovers on its own if it happens again.`,
  },
  {
    id: "2026-11-17-friend-bot-signin",
    title: "Friend list joining: setup improvements",
    body: `The Xbox friend bot that lets Xbox, PlayStation and Switch players join from **Play > Friends** is now easier for staff to set up and keep running, and it still shows GalaxySMP correctly when the server's details can't be read.`,
  },
  {
    id: "2026-11-17-community-menu",
    title: "Leaving Community on phones",
    body: `On phones, tap the **menu button** (three lines) at the top of the Community home screen to open the website menu and go to any page: Home, the Store, the Map and more.`,
  },
  {
    id: "2026-11-17-headings-admins",
    title: "Message headings are for Admins",
    body: `Big headings (**#**, **##**, **###**) and small text (**-#**) in Community messages and DMs now only format for Admins, so announcements stand out and chats stay easy to read. For everyone else, those lines show as normal text. Bold, italics, lists, quotes and code still work for everyone.`,
  },
  {
    id: "2026-11-18-explosion-crash-fix",
    title: "Server stability fix",
    body: `Fixed a server crash that could happen when something exploded (a creeper or TNT) near a protected plot. Explosions that would damage a protected plot or the Build Contest area are now stopped completely, and explosions everywhere else work as before.`,
  },
  {
    id: "2026-11-18-stability",
    title: "More server stability fixes",
    body: `We went through the server's plugin looking for anything that could cause a crash, and made several situations safer: staff rollbacks when the staff member leaves partway through, newly placed signs and shop helpers, and updates that arrive from the website.`,
  },
  {
    id: "2026-11-18-xbox-broadcast",
    title: "Friend list joining now runs on our host",
    body: `Joining GalaxySMP from **Play > Friends** (for Xbox, PlayStation and Switch players) is now handled by our server host's built-in Xbox Broadcast instead of a bot inside our plugin. This keeps the server lighter and simpler. Joining works the same way as before.`,
  },
  {
    id: "2026-11-18-command-plates",
    title: "Pressure plates that do things",
    body: `Some pressure plates around the server now do something when you step on them, like opening the **Guide** or taking you to **spawn**. Just walk onto them.`,
  },
  {
    id: "2026-11-18-rtp",
    title: "Random teleport: /rtp",
    body: `Looking for fresh land? Type **/rtp** (or **/wild**) to be teleported to a random safe spot in the wild, between 500 and 5,000 blocks from spawn, never on someone's plot and never in water or lava. You can use it every 5 minutes, and **/back** takes you back. Some pressure plates around spawn do it too: just step on one.`,
  },
  {
    id: "2026-11-18-rtp-command-blocks",
    title: "Random teleport plates fixed",
    body: `Random teleport pressure plates now work. Staff can also use **rtp @p** and **guide @p** in command blocks.`,
  },
  {
    id: "2026-11-18-rtp-no-wait",
    title: "/rtp: no more waiting",
    body: `**/rtp** now works every time, with no wait between uses. If the first spot isn't safe, it finds another one by itself.`,
  },
  {
    id: "2026-11-18-support-and-map",
    title: "New in game: /support and /map",
    body: `**/support** — Need help? Type **/support**, write what you need, and it goes straight to the staff team. Staff online in game see it right away, and the rest get a notification.

**/map** — Get the server map as a map item. Hold it to see the area around you, with other players and spawn marked. It's the same map as the Map page on the website. Type **/map** again to zoom in or out.`,
  },
  {
    id: "2026-11-18-ah-price-alerts",
    title: "Auction House price alerts",
    body: `You voted for it, so it's here. Pick an item and the most you'd pay for each one, and we'll let you know as soon as someone lists it at or below that price.

- **On the website:** open **#Auction House** and tap **Price alerts**, or **Alert me** on any listing.
- **In game:** open **/ah** and tap **Price alerts**.

You get the alert in game if you're playing, and as a notification on the website. You can set up to 10 alerts.`,
  },
  {
    id: "2026-11-18-marketplace",
    title: "Introducing the Marketplace",
    body: `**#Auction House** is now **#Marketplace**: one place to buy, sell, trade and find work.

- **Discover:** great deals, the newest Auction House items, player shops and open jobs, in rows you can swipe through.
- **Auction House**, **Shops**, **Trades** and **Jobs** each have their own tab.
- **One search** finds items and shops at once. Tap any item to see its details, price history and a **Buy** button.

Player Shops, Trades and #Jobs have moved here, and your old links still work.`,
  },
  {
    id: "2026-11-18-sell-orders-parkour",
    title: "Sell from the website, buy orders, parkour and a sharper map",
    body: `**Sell from the website.** In #Marketplace, tap **Sell**, pick an item from your inventory, then sell it to the Shop or list it on the Auction House. You need to be online in Minecraft.

**Buy orders.** Post "I'll buy 64 diamonds at $90 each" and the money is held. Anyone can sell to your order in game (**/ah > Buy orders**) or in the Marketplace, and they're paid right away. The items go into your inventory.

**Price alerts** now check player shops too, not just the Auction House.

**Parkour courses.** Type **/parkour** to see the courses, record times and your best. Step on the start plate to begin, hit every checkpoint, and reach the finish. Your first finish pays a reward, best times appear on **Leaderboards > Parkour**, and there are three new achievements to earn.

**The map** now has the right colour for every block in the game. Glass, rails, torches and buttons show the ground underneath, just like a real Minecraft map. Your plots and public plots are also outlined on the **/map** item.`,
  },
  {
    id: "2026-11-18-ratings-visit-collection",
    title: "Seller ratings, Visit from the map, and your Collection book",
    body: `**Seller ratings.** After you buy something in the Marketplace (Auction House, a shop chest or a buy order), you can rate the seller with 👍 or 👎. Ratings show next to sellers' names. Tap a seller to see their store: everything they're selling in one place.

**Visit from the map.** Public plots, shops and warps now have a **Visit in game** button on the Map page. If you're online you're teleported right away, and if not, it happens the next time you join. **Warps** now show on the map too.

**Follow a player.** Tap a player's head on the map, or pick them from the Players list, and the map follows them. It keeps following in 3D.

**Teleport from the Friends list.** When a friend is in game, tap **Teleport** to send them a teleport request without typing a command.

**Collection book.** Your profile now shows every kind of item you've had in your inventory, out of every item in the game, with a list of what's still missing. There are new achievements at 100, 250 and 500 items.`,
  },
  {
    id: "2026-11-19-loading-screens-plots",
    title: "New loading screens, and sell, rent or upgrade your plot",
    body: `**More loading screens.** The block that breaks into the GalaxySMP logo has new looks to find:
- **Rare** (about 1 in 333 each): Diamond, Gold, Emerald, Netherite, Amethyst, Lava, Ice
- **Super rare** (about 1 in 667 each): Galaxy, Ender
- **Mythic** (1 in 1,000): Rainbow

On Jewish holidays, New Year and the first day of each season, a holiday block shows up instead. Every screen you see is saved to your profile under **Loading screens**.

**Sell or rent your plot.** In the Plot Manager tap **Sell or rent**, or type **/plot sell <price>** or **/plot rent <price per day> <days>**. Listings appear in the new **Plots** tab of #Marketplace. Renters can build until their days run out, then the plot is all yours again.

**Upgrade your plot.** In the Plot Manager tap **Upgrade plot** to make it 8 blocks wider, 8 blocks longer or 16 blocks taller. The first upgrade costs $5,000 and each one after that costs double.`,
  },
  {
    id: "2026-11-19-security-stability",
    title: "Security and stability improvements",
    body: `This update makes GalaxySMP safer and more reliable, on the website and in game.

- **More stable server.** Plots, Bedwars, elevators and rollbacks now wait for the world to load before changing blocks, so they can't cause a crash. The server also keeps running smoothly if a single feature runs into a problem.
- **Fairer play.** Minigame items stay in their minigames, plots are better protected (pistons, animals, armor stands and buckets), and parkour times have to be earned on foot.
- **Safer trading.** When you buy or rent a plot from the website, you always pay the price you saw. Damaged gear can't go into shop chests or buy orders.
- **Website protection.** Live chat, voice chat and Stages are protected against message flooding, and permissions, promo codes and gifts have extra checks.

Thanks for playing on GalaxySMP. If you ever find a bug, please report it to staff instead of using it.`,
  },
  {
    id: "2026-11-19-giveaways-commands",
    title: "New: #Giveaways and chat commands",
    body: `**#Giveaways.** The GalaxySMP team now runs giveaways in the new #Giveaways channel. Tap **Enter** on a giveaway to join. When it ends, winners are picked at random and get their prize automatically: in-game money, crate keys, Galaxy Credits or Store items. You'll get a notification if you win.

**Chat commands.** Commands now start with **/** and work in any chat:
- Tap **+** next to the message box, then **Commands**, to pick one from a list. No typing needed.
- Or type **/** in the message box to see suggestions.

Try **/level**, **/top**, **/stats**, **/online**, **/status**, **/coinflip**, **/roll** and **/8ball**. Some answers are just for you, like **/balance**. Type **/help** to see everything you can use.`,
  },
  {
    id: "2026-11-20-reapply-moderator",
    title: "Apply for Moderator again any time",
    body: `If your Moderator application wasn't accepted before, you no longer have to wait to try again. Open #Applications and send a new one whenever you're ready, and tell us what's changed since last time.`,
  },
  {
    id: "2026-11-20-chat-levels-spam",
    title: "Fairer chat levels and better spam protection",
    body: `- **#Bot Commands is for commands only.** Type **/** to pick a command, or tap **+** › **Commands**.
- **Chat levels count real conversation.** Commands, very short messages (like "k" or a single emoji), repeated messages and deleted messages no longer earn chat XP. If a message is removed, the XP it earned is removed too.
- **Smarter spam protection.** The chat now catches near-copies of the same message, floods of one-word messages, repeated words and mass mentions. Members who keep spamming are muted for 10 minutes automatically.`,
  },
  {
    id: "2026-11-22-dm-pictures",
    title: "Galaxy Pro+: pictures in direct messages",
    body: `Galaxy Pro+ members can now send pictures in direct messages. Open a conversation, tap **+** next to the message box, then **Choose a photo**. You'll see a preview before you send it, and you can add a message too. The person you're talking to sees the picture right in the conversation (in game they get a note to view it on galaxymc.us).`,
  },
  {
    id: "2026-11-22-quiet-mode",
    title: "Quiet Mode for busy times",
    body: `Staff can now turn on **Quiet Mode** to keep the community calm during busy moments. While it's on, everyone can send one message every few minutes in each channel, and a note under the message box shows how long it lasts. When it ends, every channel goes back to normal by itself.`,
  },
  {
    id: "2026-11-23-secure-forms",
    title: "Secure forms in direct messages",
    body: `The GalaxySMP owner can now send a **secure form** in direct messages, for example to collect details needed to deliver a prize. Answering is always optional: you can tap **Decline**. Your answers are encrypted, and only the owner can read them.`,
  },
  {
    id: "2026-11-23-penguins-chips",
    title: "Penguins and Potato Chips have arrived",
    body: `**Penguins 🐧** Tame a penguin by feeding it fish. Once it's yours, nobody else can take it or hurt it. It follows you, waddles around, swims, and fights monsters and anyone who attacks you. Keep it close for **Penguin's Grace**: you swim fast in water and slide even faster on ice.

**Potato Chips 🥔** Four flavors, each with its own power:
- **Classic: Potato Power** (Strength III, Resistance II, Regeneration II and 8 extra hearts)
- **Flamin' Spicy: Fire Crunch** (Strength IV, Fire Resistance and Speed II)
- **Salt & Vinegar: Sour Rush** (Speed III, Haste III and Jump Boost II)
- **Galaxy Flavor: Cosmic Crunch** (all of the above and more, with 20 extra hearts)

Penguins and chips are super rare prizes in Galaxy Crates, and staff may hand them out at events. Both can be traded and sold. Chips can't be eaten during minigames.`,
  },
  {
    id: "2026-11-23-penguin-visuals",
    title: "Penguins and Chips: hearts and visible powers",
    body: `- **Taming hearts:** hearts now float up from a penguin when you tame it.
- **See your powers:** while a chip power is active, its name and time left appear above your hotbar (for example **Potato Power 2:41**), with matching particles around you that everyone nearby can see.
- **Penguin's Grace** also shows above your hotbar, with a splash of snow and water around you.`,
  },
  {
    id: "2026-11-23-chip-powers-v2",
    title: "Chip powers rebuilt, plus a penguin pointer",
    body: `**Cleaner chip powers.** Potato chip powers are now their own powers instead of a stack of regular effects, so your effects list stays clear and only the power's name and time left show above your hotbar.
- **Potato Power:** 60% more damage, 30% less damage taken, fast healing and 8 extra hearts (3 minutes)
- **Fire Crunch:** 90% more damage, immune to fire and lava, 40% faster (3 minutes)
- **Sour Rush:** 60% faster, no fall damage, 20% less damage taken (5 minutes)
- **Cosmic Crunch:** 70% more damage, 45% less damage taken, very fast healing, 10 extra hearts, 40% faster, and immune to fire, lava, drowning and fall damage (5 minutes)

**Penguin's Grace** works the same way: keep your penguin within 16 blocks to move faster in water (and never drown) and even faster on ice.

**Penguin pointer.** If your penguin wanders more than 16 blocks away, a small penguin icon and an arrow above your hotbar point you back to it. Only you can see it.`,
  },
  {
    id: "2026-11-23-pets-spawn",
    title: "Pets wait outside spawn, and chip powers now show up",
    body: `- **Pets wait outside spawn.** Tamed-type animals (wolves, cats, parrots, horses, penguins and more) no longer follow you into spawn, where they wouldn't survive. They wait just outside the edge until you come back.
- **Chip powers now show.** The power name, time left and Penguin's Grace now appear under your money above the hotbar, instead of being covered by it.`,
  },
  {
    id: "2026-11-23-welcome-screen",
    title: "A new welcome screen",
    body: `Every time you join, a full-screen welcome screen now greets you with the GalaxySMP logo, the website, who's online, your money, the latest news and the next event.

Use the tabs to learn the basics (Getting Started, Plots, Money & Store, Voice Chat, Minigames and Rules), then press **Continue** to start playing. New players are taken to spawn, and everyone else picks up right where they left off.`,
  },
  {
    id: "2026-11-23-title-screen",
    title: "A brand-new title screen",
    body: `The join screen has been rebuilt to feel like Minecraft's own title screen: the GalaxySMP logo over a slowly moving night landscape, with **Play**, **How to Play**, **Rules** and **What's New**.

**Play** opens a Featured Servers list with a picture, description and player count for each server. Keep an eye on it: special event servers will appear there too.

Also fixed: your view no longer looks zoomed in after joining.`,
  },
  {
    id: "2026-11-23-title-screen-3d",
    title: "The title screen, now in full 3D",
    body: `The join screen has a brand-new look: a real 3D view of a GalaxySMP valley at sunset, with snowy mountains, forests, a lake and the spawn tower glowing in the evening light, slowly drifting behind the logo. It now fills your whole screen, edge to edge.

The Featured Servers list has new 3D pictures too.`,
  },
  {
    id: "2026-11-23-main-menu",
    title: "The new GalaxySMP Main Menu",
    body: `Joining GalaxySMP now starts at a brand-new Main Menu:
- **3D scenes:** a different one every time you join: the Trial Chambers, the Deep Dark, Lush Caves, the Nether, the End, a desert of giant bones inspired by The Sift, and our own valley at sunset. Each one has GalaxySMP adventurers exploring it.
- **Your character** stands on the right, menu music plays, and a new yellow splash line appears under the logo each time.
- **Featured Servers:** pick a server to see its banner, your ping, how many players are there and its activities, then press **Join Server**. Event servers will show up here too.
- **A joining animation** like our website's loading screen: the server's block cracks and bursts, and rare blocks can appear.
- **Store**, **How to Play**, **Rules** and **What's New** are all one tap away.

Open the menu any time with **/menu**, with the new **GalaxySMP Menu** compass in your last hotbar slot, or from **/guide**.`,
  },
  {
    id: "2026-11-23-main-menu-wallpapers",
    title: "Main Menu: new backgrounds",
    body: `The Main Menu now shows official Minecraft artwork in the background: **The Copper Age**, **Wilderness Bound**, **Chaos Cubed** and **The Sift**, with a different one each time you join. The Featured Servers pictures use them too.`,
  },
  {
    id: "2026-11-23-social-backups",
    title: "Social, parties and easy account linking",
    body: `**Social** is now on the Main Menu (/menu):
- **Friends:** see who's online and where they are, send a teleport request, invite them to your party, or send a message. Friends are shared with galaxymc.us.
- **Requests:** accept or decline friend requests right in game.
- **Parties** (up to 4): when the party leader joins a server from the Main Menu, everyone comes along. Party chat with **/p**. Parties also keep you on the same Bedwars team.
- **Recent players:** people you played near lately, so you can add them as friends.
- **My Card:** your rank, playtime, money and achievements, and you choose whether friends can see it.

**Link Account:** not linked yet? The Main Menu shows a QR code. Scan it with your phone, pick a password, and you're done.

Also new: holiday greetings and decorations on the Main Menu, a notice when a server restart is coming, and nightly world backups kept safe in two places.`,
  },
  {
    id: "2026-12-21-galaxy-bank",
    title: "Galaxy Bank: accounts, the Galaxy Card, loans and contracts",
    body: `Introducing **Galaxy Bank**, a complete banking system for GalaxySMP. Open the new **#Bank** channel in the Market category, or type **/bank** in game.
- **Accounts:** every player now has a checking and a savings account. Deposit from your in-game cash, withdraw back to it, and send money to any player or company instantly, even while the server is offline. Savings earn 0.5% interest a week.
- **Galaxy Card:** a real card in your inventory that pays in game at shops, shop chests and Cash Registers. It spends your checking first, then a credit line. You get a weekly statement that is paid automatically from your checking.
- **Credit score:** a score from 300 to 850 based on your account age, on-time payments and card use. A better score means bigger loans, lower interest and a higher card limit.
- **Loans:** borrow for 7, 14 or 28 days with automatic daily payments.
- **Company accounts:** sales at Cash Registers and shop chests, and paid invoices, now go into the company's own bank account instead of straight to the Founder. Payroll is paid from it.
- **Business loans:** repaid automatically from 20% of every sale.
- **Profit sharing:** a company can share part of its weekly sales with its shareholders, paid into their checking accounts.
- **Contracts:** companies post paid jobs, such as "build us a house for $5,000". The pay is held by the bank from the start and goes to the player when the work is approved.
- **Property tax:** plots larger than 32 by 32 blocks pay a small weekly tax on the extra area, so land doesn't sit empty. The first bills arrive in a week.`,
  },
  {
    id: "2026-12-21-banks-cards-atms",
    title: "Banks, card types, ATMs and standing orders",
    body: `The bank grew into a full banking system, with real banks, card networks and places to visit in game.
- **Banks and card networks:** the server can now open banks and card networks, each run like a company. Pick the bank that holds your checking and savings in **#Bank > Banks**. Your money and account numbers move with you. Banks lend to their customers from their own money, pay savings interest and set their own rates.
- **More card types:** banks design their own debit, credit, prepaid and business cards, with their own name, colour, network, cashback and weekly fee. You can carry up to 6 cards and choose a main card. Every card is a real item in game.
- **Cards first, cash still works:** new cards pay before your cash, like in real life, and you can change that for each card. Cash is still the money you carry and can hand to other players.
- **ATMs and bank branches:** ATMs and Bank Counters are now in game. Staff place them, so they can't be crafted. Once they're in the world, cash goes in and out of the bank there. Another bank's ATM may charge a small fee.
- **Standing orders:** pay a player or a company automatically every day, week, 2 weeks or 30 days.
- **Government:** property tax now goes into the government's account.`,
  },
  {
    id: "2026-12-21-quick-actions",
    title: "Quick actions in Community",
    body: `Getting around is now one tap away. **#Home** opens with quick actions for the Live Map, Wrapped, Bank, Biz, Store, Season Pass, Leaderboards, Events, Gallery, Voice Chat, Server Status and Help. In any channel, tap the **lightning button** in the top bar to open the same list.`,
  },
  {
    id: "2026-12-21-plan-milestones-polls",
    title: "Plan your day, Milestones, polls for everyone and a busier Timeline",
    body: `- **Plan your day** opens **#Home**: bills and loan payments due, trade offers and town votes waiting, your event tickets, the daily reward and your next milestone, most urgent first.
- **Milestones** on every profile: goals for Biz, the Bank, towns, clubs, events, trades and Community, like starting a company, paying off a loan or becoming a mayor. They unlock by themselves.
- **Polls for everyone**: tap **+** next to the message box and choose Poll in any channel. Everyone gets one a day; Galaxy+ and Galaxy Pro+ members can post as many as they like.
- **#Timeline** now shows new businesses, big stock trades, new towns and mayors, new clubs, player events and league champions, with filters at the top.`,
  },
  {
    id: "2026-12-21-trades-money-items",
    title: "Trades: offer money and ask for items",
    body: `Trades in **#Marketplace** do more now. Offer an item, some money or both, and ask for money, an item (like 16 diamonds) or both back. Leave the ask empty to give a gift. Money offers work while you're offline. Everything is held safely until the other player accepts, declines, or 24 hours pass. The new options start working after the next server update.`,
  },
  {
    id: "2026-12-21-government",
    title: "A full government",
    body: `The government now has its own page in **#Bank > Banks** and the Galaxy Bank app.

- **Agencies**: the government can open its own agencies, like a DMV, a police department, courts, schools, an aviation authority or public works. Each has a director, a team, an office, hours and its own account.
- **Papers**: apply to an agency for a certificate or permit. A person there approves it, and you get your fee back if the answer is no. Every paper has a number that anyone can check.
- **Laws**: officials propose laws and players vote on them.
- **Petitions**: ask the government for something and collect signatures. It answers in public.
- **Officials**: the President appoints officials with a title, powers and a salary.
- **Taxes and budget**: the President can set the sales tax and property tax, and every payment stays public.

**Needs the update:** /government in game, police fines by law, and DMV, court, school and airport fees going to their agencies need **GalaxyLink 2.164.0**.`,
  },
  {
    id: "2026-12-21-pizza-drinks",
    title: "Pizza, Crafty Cola and real ingredients",
    body: `Food in GalaxySMP now starts with ingredients.

- **Ingredients:** flour, pizza dough, pizza sauce, cheese, pepperoni, sausage, buns, pasta and tortillas. They can't be crafted: factories make them and stores sell them. The Shop also has them under Groceries, at a higher price.
- **Pizza:** cook cheese, pepperoni or veggie slices at a Cooking Stove. Put slices on the new **Pizza Tray**, and 8 of them make a whole pie. Tap the pie to take one slice at a time and eat it.
- **Drinks:** Crafty Cola, Berry Soda, Citrus Soda, Root Beer, Apple Juice and Milkshakes, from factories and stores only.
- **New dishes:** Hot Dog, Grilled Cheese and Donut. Burgers, spaghetti, tacos, pancakes and fried chicken now use the new ingredients too.
- **Factories:** 20 new recipes for ingredients, ready food and drinks. Milk buckets come back empty.

**Needs the update:** this uses **icons pack 1.66.0** and **blocks pack 1.0.68** (both in the new GalaxySMP.mcaddon) with **GalaxyLink 2.165.0**.`,
  },
  {
    id: "2026-12-22-wrapped-glass",
    title: "Galaxy Wrapped, redesigned",
    body: `Galaxy Wrapped has a completely new look: bright cards of moving glass, with slow drops of colour drifting behind them.

- **How well do you know yourself?** Before you see your numbers, you guess them: how many hours you played, your busiest month, your closest friend, your player type and more. You get a score at the end.
- **Your player type** is hidden behind fogged glass. Wipe it with your finger to see it.
- **New share picture** with your numbers, your player type and your quiz score.
- **New music**, calmer and smoother.

Your 2026 Wrapped and your past recaps all have the new design. Watch them at galaxymc.us/wrapped.`,
  },
  {
    id: "2026-12-22-wrapped-year",
    title: "Galaxy Wrapped: finishing touches",
    body: "Galaxy Wrapped now opens with your year in big glossy pieces and a burst of light. Card titles and questions sit in bold white ovals, headlines are larger, and the share picture matches.",
  },
  {
    id: "2026-12-24-new-server-home",
    title: "GalaxySMP has moved to a new server",
    body: `GalaxySMP now runs on our own server, so the address has changed. Your world, money, plots, homes, shops and items all came with it.
- **New address:** play.galaxymc.us
- **New port:** 19132
- **Already saved the server?** Open **Play > Servers**, edit GalaxySMP and change the address and port.
- **Console players (Xbox, PlayStation, Switch):** joining from the Friends tab isn't set up on the new server yet. We'll post here as soon as it is.
- The old address (galaxymc.smp.live) no longer works.`,
  },
  {
    id: "2026-12-25-server-care",
    title: "Behind the scenes: looking after the server",
    body: "Our team has new tools for running the server: a clearer view of how it performs, faster help for players, and restarts that can be planned ahead with a warning in game. Nothing changes in how you play.",
  },
];

// Official posts come from the GalaxySMP member account (or the owner, if it doesn't exist yet).
async function officialAuthor(env, sql) {
  const [bot] = await sql`SELECT id, username FROM users WHERE is_bot ORDER BY id LIMIT 1`.catch(() => []);
  if (bot) return bot;
  const people = await sql`SELECT id, username, platform FROM users WHERE NOT banned ORDER BY id LIMIT 200`;
  return people.find((u) => isOwner(env, u.username, u.platform === "bedrock"));
}

async function postOfficialSuggestions(sql, author) {
  return;  // switched off: never post in #Suggestions
  if (!author) return;
  for (const s of OFFICIAL_SUGGESTIONS) {
    const claimed = await sql`INSERT INTO economy_config (key, value, updated_by) VALUES (${`suggestion:${s.id}`}, ${JSON.stringify(new Date().toISOString())}::jsonb, 'server')
                              ON CONFLICT (key) DO NOTHING RETURNING key`;
    if (claimed.length) await sql`INSERT INTO suggestions (user_id, title, body, anonymous, official) VALUES (${author.id}, ${s.title}, ${s.body}, false, true)`;
  }
}

// Posts any release note that hasn't been posted yet (oldest first). Safe to call often.
// While the website is locked (the server console) nothing is announced: the notes wait and go out after unlocking.
export async function postReleases(env, sql) {
  try { if ((await (await import("./lockdown.js")).lockdownState(env)).on) return; } catch { /* no answer: carry on */ }
  const keys = RELEASES.map((r) => `release:${r.id}`);
  const done = new Set((await sql`SELECT key FROM economy_config WHERE key = ANY(${[...keys, ...OFFICIAL_SUGGESTIONS.map((x) => `suggestion:${x.id}`)]})`).map((r) => r.key));
  if (OFFICIAL_SUGGESTIONS.some((x) => !done.has(`suggestion:${x.id}`))) {
    await postOfficialSuggestions(sql, await officialAuthor(env, sql));
  }
  for (const r of RELEASES) {
    const key = `release:${r.id}`;
    if (done.has(key)) continue;
    const claimed = await sql`INSERT INTO economy_config (key, value, updated_by) VALUES (${key}, ${JSON.stringify(new Date().toISOString())}::jsonb, 'server')
                              ON CONFLICT (key) DO NOTHING RETURNING key`;
    if (!claimed.length) continue; // another run got it first
    const author = await officialAuthor(env, sql);
    await sql`INSERT INTO news_posts (title, body, tag, author_id) VALUES (${r.title}, ${r.body}, 'release', ${author?.id || null})`;
    await notify(env, "all", "news", { title: "New update", body: r.title, url: "/community#updates", tag: `release-${r.id}` }).catch(() => {});
  }
}
