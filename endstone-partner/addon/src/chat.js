// Retro Games chat tags: "[TAG] name: message" in chat for players who have a tag. Everyone else chats as usual.
// Minecraft still labels this part of scripting a beta, so it needs the world's "Beta APIs" experiment (see the guide).
import { world, system } from "@minecraft/server";
import { makeFormatter } from "./format.js";
import { CONFIG } from "./config.js";

const fmt = makeFormatter(CONFIG);

world.beforeEvents.chatSend.subscribe((event) => {
  if (event.targets && event.targets.length) return;   // a private message: leave it as it is
  const line = fmt.chatLineFor(event.sender.name, event.message);
  if (line === null) return;                           // no tag: normal chat
  event.cancel = true;
  system.run(() => world.sendMessage(line));
});
