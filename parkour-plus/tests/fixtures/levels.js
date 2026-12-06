// A tiny map for the tests, written by hand to follow the contract in SPEC.md:
// a hub, World 1 with two levels, World 2 with one level, and the rest "coming soon".
const box = (cx, cy, cz, r = 1) => [cx - r, cy, cz - r, cx + r, cy + 2, cz + r];

export default {
  version: 1,
  worlds: [
    { id: 1, name: "Sunny Meadow", theme: "nature", color: "§a", levels: [1, 2] },
    { id: 2, name: "Frost Valley", theme: "cold", color: "§b", levels: [3] },
    { id: 3, name: "Sky Islands", theme: "sky", color: "§e", levels: [] },
  ],
  hub: {
    spawn: { pos: [0, 1, 0], yaw: 0 },
    bounds: [-10, 0, -10, 10, 12, 10],
    boards: [
      { levelId: 1, pos: [-5.5, 4, -8.5] },
      { levelId: 2, pos: [-2.5, 4, -8.5] },
      { levelId: 3, pos: [0.5, 4, -8.5] },
    ],
    welcomeBoard: [4.5, 4, -8.5],
    killY: -30,
  },
  levels: [
    {
      id: 1, world: 1, index: 1, name: "First Steps", difficulty: 1, par: 20,
      start: { pos: [30, 10, 0], yaw: 0, box: box(30, 10, 0) },
      checkpoints: [
        { pos: [30, 10, 10], yaw: 0, box: box(30, 10, 10) },
        { pos: [30, 10, 20], yaw: 0, box: box(30, 10, 20) },
      ],
      finish: { pos: [30, 10, 30], box: box(30, 10, 30) },
      killY: 0,
      hazards: ["minecraft:lava", "minecraft:magma"],
      bounds: [25, 0, -5, 35, 20, 35],
      board: [30.5, 13, -3.5],
    },
    {
      id: 2, world: 1, index: 2, name: "Second Hop", difficulty: 1, par: 30,
      start: { pos: [60, 10, 0], yaw: 90, box: box(60, 10, 0) },
      checkpoints: [{ pos: [60, 10, 10], yaw: 90, box: box(60, 10, 10) }],
      finish: { pos: [60, 10, 20], box: box(60, 10, 20) },
      killY: 0,
      bounds: [55, 0, -5, 65, 20, 25],
      board: [60.5, 13, -3.5],
    },
    {
      id: 3, world: 2, index: 1, name: "Cloud Run", difficulty: 2, par: 40,
      start: { pos: [90, 10, 0], yaw: 0, box: box(90, 10, 0) },
      checkpoints: [],
      finish: { pos: [90, 10, 10], box: box(90, 10, 10) },
      killY: 0,
      hazards: ["minecraft:lava"],
      bounds: [85, 0, -5, 95, 20, 15],
      board: [90.5, 13, -3.5],
    },
  ],
};
