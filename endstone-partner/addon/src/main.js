// Retro Games ranks: puts each player's rank above their head, and the rainbow SERVER OWNER role on the server's owner.
// Uses only Minecraft's stable scripting, so it needs no experiments or special switches (works on a world, a Realm or a server).
import { world, system } from "@minecraft/server";
import { makeFormatter } from "./format.js";
import { CONFIG } from "./config.js";

const fmt = makeFormatter(CONFIG);

// Sets the tag over one player's head. Players with no tag are left alone.
function apply(player) {
  try {
    const wanted = fmt.nameTagFor(player.name);
    if (wanted !== null && player.nameTag !== wanted) player.nameTag = wanted;
  } catch (e) {
    // the player left in this very moment: nothing to do
  }
}

// When someone joins or comes back after dying...
world.afterEvents.playerSpawn.subscribe((event) => apply(event.player));

// ...and every 5 seconds for everyone in the world, in case Minecraft reset a name.
system.runInterval(() => {
  for (const player of world.getAllPlayers()) apply(player);
}, 100);
