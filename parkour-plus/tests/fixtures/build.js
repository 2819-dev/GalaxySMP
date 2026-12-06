// The blocks for the tiny test map (see levels.js). Format: SPEC.md "Data contract: data/build.js".
export default {
  version: 1,
  palette: ["minecraft:air", "minecraft:stone", "minecraft:oak_stairs", "minecraft:lava", "minecraft:gold_block"],
  states: [{}, { weirdo_direction: 2, upside_down_bit: false }],
  steps: [
    {
      label: "Hub",
      area: [-40, 0, -40, 40, 12, 40], // 81 x 13 x 81 = 85,293 blocks: the builder has to split it
      boxes: [
        [1, 0, -40, 0, -40, 40, 3, 40], // a stone floor: 81 x 4 x 81 = 26,244 blocks (one fill)
        [2, 1, 0, 1, 5, 0, 1, 5], // one stair
        [4, 0, -1, 1, -1, 1, 3, 1], // a gold pillar
      ],
    },
    {
      label: "World 1 - Level 1: First Steps",
      area: [25, 0, -5, 35, 20, 35],
      boxes: [
        [1, 0, 29, 9, -1, 31, 9, 1], // start platform
        [1, 0, 29, 9, 9, 31, 9, 11], // checkpoint 1 platform
        [1, 0, 29, 9, 19, 31, 9, 21], // checkpoint 2 platform
        [1, 0, 29, 9, 29, 31, 9, 31], // finish platform
        [3, 0, 29, 5, 12, 31, 5, 17], // a lava pit under the gap
      ],
    },
    {
      label: "World 1 - Level 2: Second Hop",
      area: [55, 0, -5, 65, 20, 25],
      boxes: [
        [1, 0, 59, 9, -1, 61, 9, 1],
        [1, 0, 59, 9, 9, 61, 9, 11],
        [1, 0, 59, 9, 19, 61, 9, 21],
      ],
    },
    {
      label: "World 2 - Level 1: Cloud Run",
      area: [85, 0, -5, 95, 20, 15],
      boxes: [
        [1, 0, 89, 9, -1, 91, 9, 1],
        [1, 0, 89, 9, 9, 91, 9, 11],
      ],
    },
  ],
};
