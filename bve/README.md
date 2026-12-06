# Brighter Visuals Experience (BVE) add-on

Build: `python3 bve/build_bve.py --out bve/dist` makes `BVE.mcaddon` (resource pack + behavior pack). Import it, add both packs to the world or Realm (script API is stable; no experiments).

Set up (once, as an operator, in the world): `/function bve/setup` builds the visitor box at 0,200,0, the gate, starter room, chest and exit pad.

Approve a player (after you accept their application): `/tag <gamertag> add bve_member`. Remove: `/tag <gamertag> remove bve_member`.

- Visitors spawn in adventure mode in the box with a welcome title. Members get survival, the Help item (locked in the last hotbar slot), and the gate opens when they are near.
- The emerald block in the starter room sends members to the world at `CFG.exit` (scripts/config.js).
- Coordinates must match between `scripts/config.js` and `functions/bve/setup.mcfunction`.

Visuals so far: bright dirt/stone/sand/wood, minty grass and leaf colour maps, bright sky and water colours, rounded hotbar. More blocks, water/sun/clouds and the rounded UI come next. Not tested in-game yet.
