// The hotbar items. Vanilla items with custom names, locked to their slot and kept on death.
import { ItemStack, ItemLockMode } from "./mc.js";
import { CONFIG } from "./config.js";
import { isAdmin, safe, debugLog, describeError } from "./util.js";

function makeItem(def) {
  const item = new ItemStack(def.item, 1);
  item.nameTag = def.name;
  item.setLore(def.lore || []);
  item.lockMode = ItemLockMode ? ItemLockMode.slot : "slot";
  item.keepOnDeath = true;
  return item;
}

function container(player) {
  return player.getComponent("minecraft:inventory").container;
}

// Puts every item in its slot (only the ones that are missing or wrong). Admin items only for admins.
// Returns a list of problems in plain words (empty when everything is in place), so a caller can tell the player.
export function giveHotbar(player) {
  const problems = [];
  let box;
  try {
    box = container(player);
  } catch (e) {
    debugLog(describeError(e));
    return [`the inventory could not be reached (${describeError(e)})`];
  }
  const admin = isAdmin(player);
  for (const [action, def] of Object.entries(CONFIG.hotbar)) {
    try {
      const current = box.getItem(def.slot);
      const right = current && current.typeId === def.item && current.nameTag === def.name;
      if (def.adminOnly && !admin) {
        if (right) box.setItem(def.slot, undefined); // no longer an operator: take the admin item away
        continue;
      }
      if (!right) box.setItem(def.slot, makeItem(def));
    } catch (e) {
      debugLog(describeError(e));
      problems.push(`${action}: ${describeError(e)}`);
    }
  }
  return problems;
}

// Is the admin book in its slot right now?
export function hasAdminBook(player) {
  return safe(() => {
    const def = CONFIG.hotbar.admin;
    const item = container(player).getItem(def.slot);
    return !!item && item.typeId === def.item && item.nameTag === def.name;
  }, false);
}

// Which of our items is this? Returns the action name ("menu", "restart", ...) or null for any other item.
export function actionForItem(itemStack) {
  if (!itemStack) return null;
  for (const [action, def] of Object.entries(CONFIG.hotbar)) {
    if (itemStack.typeId === def.item && itemStack.nameTag === def.name) return action;
  }
  return null;
}
