# BVE test checklist

Nothing in the add-on has been run in Minecraft yet. Work top to bottom and note what fails. Use a **new test world** first, not the real one.

## 0. Build and install
- [ ] `python3 bve/build_bve.py --out bve/dist` finishes and makes `bve/dist/BVE.mcaddon`.
- [ ] Open the file on a device with Minecraft Bedrock. It imports both packs (a "Brighter Visuals" resource pack and a "Brighter Visuals Experience" behavior pack) with no error.
- [ ] New world: add **both** packs under Resource Packs and Behavior Packs. Turn **cheats on**. No experiments are needed. If the game asks for one, note which.
- [ ] The world loads and the pack icon (blue "?" tile) shows in the pack list.

## 1. Setup function
- [ ] Run `/function bve/setup`. A chat line says the box was built.
- [ ] You land at 0, 201, 0 inside a white quartz box with a sea lantern above. East wall has a glass gate two blocks high. Behind it: a starter room with a chest and an emerald block on the floor.
- [ ] The chest holds iron tools and armour, 32 cooked beef and 32 torches.
- [ ] If the box is cut off or the chest is empty, the area wasn't loaded: stand at 0, 200, 0 and run the function again.

## 2. Visitor (use a second account or remove your tag)
- [ ] `/tag @s remove bve_member` and `/tag @s remove bve_welcomed`, then leave and rejoin.
- [ ] On join: title "Welcome to Brighter Visuals", subtitle with bve.galaxymc.us, and the chat welcome message.
- [ ] You are in adventure mode (can't break blocks). Walk into the gate: you can't pass.
- [ ] You have no Help item.

## 3. Approval
- [ ] `/tag <gamertag> add bve_member` (use the exact gamertag).
- [ ] Within about a second: title "You're in!", level-up sound, survival mode, Help item in the last hotbar slot.
- [ ] The gate disappears while you are within about 4 blocks, and comes back when you walk away.
- [ ] The chest opens and items can be taken.
- [ ] Step on the emerald block: you are teleported to 0, 60 in the world and fall slowly onto the ground. (If you land underground or in water, note the spot; the exit coordinates are in `scripts/config.js`.)
- [ ] Rejoin: no second welcome title, Help item is still in the last slot.

## 4. Help item
- [ ] Right-click or tap the Help item: a form opens with four pages (About, Getting whitelisted, Rules, Tips) and Close.
- [ ] Each page shows its text. Close works.
- [ ] You can't drop it or move it out of the last slot.
- [ ] Icon shows a white "?" on a blue rounded tile.

## 5. UI look
- [ ] Hotbar slots are rounded, and the selected slot has a blue outline.
- [ ] The Help form has a light rounded panel and blue rounded buttons with a hover/press change (on touch, press only).
- [ ] Button text is readable. If it is dark on blue, or the panel is still the old grey, note which screen.
- [ ] Check the pause menu, inventory and chat on **phone and PC** if you have both.

## 6. World look
The pack is Minecraft's own art with richer colour, so everything should look exactly like normal Minecraft, only more saturated.
- [ ] Grass and leaves are a stronger green than normal. Dirt, sand, planks, logs and ores are visibly richer in colour, with the same patterns as normal Minecraft.
- [ ] Sky and water are a more vivid blue; water and lava still animate as normal.
- [ ] Sun is a soft round glow. Wait for night: moon phases look smooth. Clouds are soft and white.
- [ ] Crafting table, furnace (lit and unlit), doors, trapdoors, torch, ladder, TNT, glowstone look new.
- [ ] Flowers, tall grass, wheat growing stages, farmland, cactus, pumpkin and melon look new.
- [ ] Note any block that still looks vanilla, and any that looks broken (missing, black/purple, stretched).
- [ ] Spawn a creeper, zombie, skeleton, pig and chicken (`/summon creeper`, etc.), plus a cow, sheep (shear it too), spider, enderman, slime, a wolf (tame it with bones) a cat, a horse (check the head, mane and legs line up), a rabbit, fox, squid, bat, snow golem, blaze, donkey, a mooshroom, an iron golem, a husk and a drowned, and villagers of a few jobs (`/summon villager`, then place workstations) and put on a full set of armour: faces, bodies and limbs line up, nothing looks scrambled or stretched.
- [ ] Mixed look is expected for: chests, beds, other mobs, lava, fire.

## 7. Realm (only after the world test passes)
- [ ] Upload the world to a Realm. Check that both packs are attached and applied (Realm settings > Resource packs / Behavior packs).
- [ ] Repeat sections 2 to 4 on the Realm. Scripts don't need beta APIs, so nothing should be switched on.
- [ ] Remember: approving someone in the add-on does not invite them to the Realm. Invite them separately.

## 8. Website (after deploy and bve.galaxymc.us points at the Worker)
- [ ] Open `bve.galaxymc.us`: the bright Brighter Visuals home page loads (hero, look, how it works, request form, questions) on phone and desktop.
- [ ] Send a request with a test gamertag. A private chat opens, and the link has `server=bve`.
- [ ] Control Panel > Join requests: the request shows a "BVE" badge. Reply in chat: the person sees it within about 8 seconds.
- [ ] Approve: it says to run `/tag <gamertag> add bve_member`, does NOT try the Minecraft server's allowlist, and the person sees the approval message.
- [ ] A normal GalaxySMP join request still works and has no BVE badge.
- [ ] Send a second request with the same gamertag while the first is open: it is refused.

## If something fails
Write down: the step number, device (phone, console, PC), game version, and a screenshot. Most likely first fixes:
- Texture not showing: the game uses a different texture name than the file. Send the name of the block.
- Water not animated: flipbook entry doesn't match the game's. Send what you see.
- Gate or pad in the wrong place: change the numbers in `scripts/config.js` and `functions/bve/setup.mcfunction` together.
- Scripts not running: check Behavior Packs is on, and that the game version is at least 1.21.100.

## Realism (PBR)
- [ ] On a device that supports Vibrant Visuals, turn it on in Settings > Video. Stone, bricks and logs show visible relief under light; gold and iron blocks look metallic; glowstone and sea lanterns glow.
- [ ] On a device without Vibrant Visuals the world still looks natural and nothing is missing or pink.
