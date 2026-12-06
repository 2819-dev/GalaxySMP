PARKOUR PLUS
Owner guide. Written for a phone.

Parkour Plus is a parkour map for Minecraft Bedrock.
It has 10 worlds with 10 levels each. World 1 comes first.
It is an add-on. No plugin. No server software. No experiments.
It works on a normal world now and on a Realm later.


WHAT YOU GET
------------
One file: ParkourPlus.mcaddon
It holds two packs:
  Parkour Plus Logo   the logo in the corner, and the look of the boards
  Parkour Plus        the game itself (levels, timer, ranks, menus)
You need both. They come in together.

There are also two small pictures that show where the logo sits
(desktop and phone). They are only for looking at.


STEP 1. PUT IT ON YOUR PHONE
-----------------------------
1. Save ParkourPlus.mcaddon to your phone.
2. Tap the file. Choose Minecraft to open it.
3. Minecraft says it imported two packs. Wait for it to finish.

If tapping does not work, open the Files app, find the file and tap it there.


STEP 2. MAKE THE WORLD
----------------------
1. In Minecraft tap Play, then Create New, then Create New World.
2. World Type: Flat. Choose the Classic Flat preset.
3. Game Mode: Adventure.
4. Difficulty: Peaceful.
5. Turn ON Activate Cheats. This makes you an operator.
   (On a Realm: set your own permission to Operator.)
6. Turn OFF Mob Spawning, Daylight Cycle and Weather Cycle.
   These are nice to have, not a must.
7. Do NOT turn on any Experiments. You do not need them.
8. Scroll down to Add-Ons. Open Behavior Packs.
   Tap Parkour Plus and tap Activate.
9. Open Resource Packs.
   Tap Parkour Plus Logo and tap Activate.
10. Tap Create.

Use the same steps for an existing world: open its settings, then Add-Ons.


STEP 3. SET THE MAP POSITION (one time)
----------------------------------------
The map is built where you tell it to be.
1. Stand on flat ground in the Overworld. Pick a wide open spot.
   Nothing should be near you. The map is big.
2. Find the Admin Menu item in your hotbar. It is the enchanted book,
   8th slot from the left. Only operators have it.
   Not there? Type this in chat:   /scriptevent pp:admin
   (It needs cheats on. It adds the book and remembers you.)
3. Use the item. Tap Set map position here.
4. The game says: Map position saved.

The spot you stand on becomes the map's 0,0,0.
The hub (the lobby) is built around it.

On a flat world the whole map floats in the sky above the ground.
The hub is a floating island that hangs 23 blocks down underneath,
and the world's floor is only a few blocks below the flat ground.
So the game raises the map position by itself until the island fits.
It tells you: "it was raised from height -60 to -34". That is normal.
You do not need to climb or build anything first.

If you set it again later, the game asks you to confirm.
Blocks that are already built do not move. Build the map again after.


STEP 4. BUILD THE MAP
---------------------
1. Use the Admin Menu item again.
2. Tap Build the whole map. Confirm with Yes, build.
3. Stay near the map position. Do not walk far away.
   It takes about a minute or more. The game tells you when it is done.

What it does:
- It clears each area and builds it again. It is safe to repeat.
- It builds a little at a time, so the game does not freeze.
- It keeps the ground around you loaded while it works.
- Chunks that are not loaded yet are waited for, then tried again.
  If one never loads, the game stops that part and tells you which one.
  Walk closer and tap Build again. Nothing breaks.
- If the map would be too high or too low for the world, nothing is built.
  The game tells you. Set the map position again, a bit higher or lower.

Other build buttons in the Admin Menu:
- Build only the hub
- Build one world
- Build or rebuild one level
Use them if only one part changed.

When the build is done, the leaderboard boards are put up.
Boards far from you appear when somebody walks near them.


STEP 5. PLAY
------------
Everybody who joins lands in the hub. The hub is the safe place.

Your hotbar has these items. You cannot move them or lose them.
(Slots are counted from the left, 1 to 9.)
  1  Compass         Level Menu. Pick a world and a level.
  2  Clock           Restart Level. Back to the start of this level.
  3  Feather         Last Checkpoint. Back to your last checkpoint.
  4  Nether Star     Rewards and Rank. Your rank, trails and name colour.
  8  Enchanted Book  Admin Menu. Operators only.
  9  Emerald         Back to the Hub.

How a level goes:
1. Open the Level Menu and tap a level.
   You are taken to its start.
2. The timer starts when you step off the start platform.
   It shows on the action bar, above your hotbar, like 0:12.4
3. Touch the checkpoints on the way. Each one is saved.
   Falling or touching lava sends you back to your last checkpoint.
   The timer keeps running.
4. Touch the finish. You see your time, your points and your rank.
5. Your best time is saved. The top 10 for each level go on its board.

Nobody dies. You are always safe and fed. You cannot break or place blocks.


LEVELS, WORLDS AND LOCKS
------------------------
Level 1 is open. You open the next level by finishing the one before.
Finishing all 10 levels of a world opens the next world.
Worlds that are not made yet say Coming soon.
Operators can play every level at any time.

To open everything for everybody, ask me. It is one setting (unlockMode "open").


POINTS AND RANKS
----------------
First clear of a level: 10 points times the world number.
  World 1 gives 10. World 10 gives 100.
Beat the par time for the first time: a bonus of half of that.
Playing a level again gives no extra points. It can still improve your best time.

Ranks (your name tag above your head shows it, like [Runner] Steve):
  Rookie 0     Runner 100    Jumper 300     Climber 600    Acrobat 1000
  Pro 1600     Expert 2400   Master 3500    Legend 5000    Mythic 7000

When you rank up, the whole server gets a message in chat.
You get a title, a sound and some particles.
The rank is NOT put in front of chat messages. That needs Beta features.
A Realm should not need those, so this add-on leaves it out.


REWARDS
-------
Open the Nether Star item. You can:
- See your rank and the points to the next one.
- Choose a particle trail. You unlock one for each rank.
- Choose a name colour. You can use the colour of any rank you have reached.
- See the whole ladder.
Trails and colours are only for looks. They change nothing in the game.


LEADERBOARDS
------------
Every level has a top 10 board.
Boards hang in the hub and next to each level's start.
There is also a welcome board in the hub. It explains how to play.
Boards change a few seconds after a new best time.
If a board looks wrong, use Admin Menu, then Rebuild leaderboard boards.


ADMIN MENU (operators only)
---------------------------
- Set map position here
- Build the whole map, the hub, one world or one level
- Go to the hub
- Show the map position
- Reset a player's progress. Pick someone online or type a name.
- Rebuild leaderboard boards
- Flagged runs. A list of times that were too fast to believe.

If the menu says Only operators can use the Admin Menu,
you are not an operator. Turn on cheats, or set yourself to Operator on a Realm.
If that still does not work, type /scriptevent pp:admin in chat.
It adds the Admin Menu book and remembers you. To undo it, type
/scriptevent pp:admin off
If even that does not work, tell me your gamertag. I can put it on a list.


WHAT IS CHECKED, AND WHAT IS NOT
--------------------------------
Checked:
- You must touch every checkpoint in order. If you skip one, the finish does not count.
- A time under a quarter of the par time is too fast to believe.
  It is not saved and not counted. Operators get a message. It goes on the flagged list.
- Falling below the level and lava send you back. They do not count as cheating.
- Checks only run for people who are in a level. The hub costs almost nothing.
- Only operators can use the Admin Menu. It is checked again at every step.

NOT checked:
- Nothing watches for fly hacks, speed hacks or teleport hacks.
  The add-on has no way to see them. The timer and the quarter-par rule are the safety net.
- A cheater who is slower than a quarter of par is not caught.
- Anyone who is an operator on your world can do anything. Only give Operator to people you trust.
- Times use the game clock. If the server lags, a run can be a little off.


IF SOMETHING GOES WRONG
-----------------------
The build says "that area would not load"
  The game could not load that far part of the world in time.
  Stay in the game with the screen on (a phone that sleeps pauses the
  world). Then use Build or rebuild one level for the parts it lists.
  The message names the part and also the game's own answer. Send me that
  text if it happens again.

How do I know the world runs the newest Parkour Plus?
  When you join, a small grey line says "Parkour Plus {{VERSION}} is running."
  (the number is the version, and it is also in the pack name when the file
  name has a version in it, like ParkourPlus_v{{VERSION}}.mcaddon). No line, or an
  older number, means the world
  still uses an old copy of the pack. A world keeps the copy it was given.
  Fix: open the world's settings, Add-Ons. Under Behavior Packs tap
  Parkour Plus, then Deactivate. Do the same under Resource Packs
  (Parkour Plus Logo). Then activate them again from the list: pick the
  newest version. Or make a new world, which is the surest way.

The Admin Menu item is not in my hotbar
  Type /scriptevent pp:admin in chat. That adds it.
  If the game says it does not know the command, the Parkour Plus pack
  is not active, or cheats are off. Check Add-Ons in the world settings.
  Both packs must say Active.

Nothing happens when I use the compass
  Close the menu and try again. If you were in another menu, the game
  can say "busy". Parkour Plus waits and tries again by itself.

The boards are empty or missing
  Walk close to them. Then use Admin Menu, Rebuild leaderboard boards.
  No board shows a time until someone finishes a level.

The map is built in the wrong place
  Stand where you want it and use Set map position here again.
  Then Build the whole map. The old blocks stay where they were.

A build stopped part way
  Stand near the map position and tap Build the whole map again. It is safe to repeat.

Particles or sounds do not show
  Some names may be different in your game version. The game skips them
  without stopping. Tell me which one and I will change it.

Logo is in the wrong spot on a phone
  The logo sits a little lower on touch screens so it is under the hunger bar.
  If it is still in the way, tell me and I will move it.


PLEASE TELL ME WHAT YOU SEE
---------------------------
This was tested with a pretend Minecraft on a computer. Not in the real game.
Please test it on your phone and tell me what you see.
These are the things I most want to hear about:
  1. Does the Admin Menu open for you?
  2. Does the map build, and how long does it take?
  3. Do you land in the hub when you join?
  4. Does the timer count on the action bar?
  5. Do the checkpoints and the finish work?
  6. Do the boards show names and times?
  7. Do the trails and the rank-up show?
  8. Is the logo in the right place?

If one part does not work, say which one and what you did. I will fix it.


FOR ME (HOW THIS IS BUILT)
--------------------------
Build the add-on:   python3 parkour-plus/build_addon.py
Raise the version:  python3 parkour-plus/build_addon.py --version 1.0.1
Run the tests:      cd parkour-plus && npm test
The map files data/levels.js and data/build.js come from the map generator.
The logo is assets/logo.png. The build stops if it is missing.
It never uses the GalaxySMP logo.
