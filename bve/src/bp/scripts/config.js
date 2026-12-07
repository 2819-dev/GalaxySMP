// Edit the numbers if you build the box somewhere else (functions/bve/setup.mcfunction must match).
export const CFG = {
  gate: { x: 6, y: 200, z: 0 },   // 2-block-high gate in the east wall of the visitor box
  pad: { x: 12, y: 200, z: 0 },   // emerald block in the starter room
  exit: { x: 0, z: 60 },          // where members land in the world
};
export const HELP_PAGES = [
  { title: "About", body: "Brighter Visuals Experience (BVE) is a GalaxySMP network server with a realistic, beautiful look.\n\nWebsite: bve.galaxymc.us" },
  { title: "Getting whitelisted", body: "Visitors can look around the spawn box. To play, apply at bve.galaxymc.us. A staff member approves you and the door opens." },
  { title: "Rules", body: "Be kind, no griefing, no cheating. Full rules: galaxymc.us/rules" },
  { title: "Tips", body: "Your Help item stays in the last hotbar slot. Tap it any time to read this again." },
];
