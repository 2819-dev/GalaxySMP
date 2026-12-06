"""100 level names, ten per world. (No GalaxySMP words: no penguin, no galaxy.)"""
LEVEL_NAMES = {
    1: ["First Steps", "Daisy Chain", "Buttercup Bridge", "Hopscotch Hill", "Clover Crossing",
        "Picnic Panic", "Ladybug Leap", "Windmill Walk", "Honeybee Hop", "Rainbow Ridge"],
    2: ["Mossy Trail", "Fern Gully", "Canopy Climb", "Owl's Perch", "Mushroom Mile",
        "Vine Valley", "Firefly Run", "Hollow Log Hop", "Acorn Alley", "Treetop Tangle"],
    3: ["Dune Dash", "Scorpion Steps", "Mesa Markers", "Oasis Overlook", "Cactus Corner",
        "Mirage Run", "Pharaoh's Path", "Tumbleweed Trail", "Red Rock Rush", "Canyon Crown"],
    4: ["Snowdrift Start", "Icicle Alley", "Glacier Glide", "Yeti Pass", "Frostbite Bridge",
        "Blizzard Bend", "Cold Snap", "Aurora Ascent", "Powder Peak", "Summit Shiver"],
    5: ["Gumdrop Gardens", "Lollipop Lane", "Sprinkle Sprint", "Cupcake Climb", "Marshmallow March",
        "Licorice Leap", "Jellybean Jump", "Caramel Canyon", "Frosting Flats", "Sugar Rush"],
    6: ["Cumulus Crossing", "Skyward Steps", "Drifting Isles", "Silver Lining", "Windward Way",
        "Feather Fall", "Rainbow Rail", "Zephyr Run", "Stratus Stretch", "Heaven's Hop"],
    7: ["Cinder Start", "Ash Walk", "Magma Mile", "Obsidian Overpass", "Smolder Steps",
        "Ember Edge", "Basalt Break", "Inferno Incline", "Molten Mayhem", "Fireforge Finale"],
    8: ["Insert Coin", "Pixel Parade", "Joystick Jump", "High Score Hop", "Glitch Gauntlet",
        "Retro Rush", "Combo Chain", "Laser Lane", "Level Up", "Boss Rush"],
    9: ["Stardust Start", "Nebula Narrows", "Comet Crossing", "Void Walker", "Orbit Hop",
        "Eclipse Edge", "Meteor Mile", "Gravity Well", "Lunar Leap", "Event Horizon"],
    10: ["Gauntlet Gate", "Mixed Bag", "Triple Threat", "Razor's Edge", "No Mercy",
         "Tightrope Tour", "The Long Haul", "Last Stand", "Legend's Lane", "The Final Leap"],
}


def level_name(world, index):
    return LEVEL_NAMES[world][index - 1]
