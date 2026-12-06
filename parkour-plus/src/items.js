// The hotbar items. Vanilla items with custom names, locked to their slot and kept on death.
import { ItemStack, ItemLockMode } from "./mc.js";
import { CONFIG } from "./config.js";
import { isAdmin, safe } from "./util.js";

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
export function giveHotbar(player) {
  safe(() => {
    const box = container(player);
    const admin = isAdmin(player);
    for (const [action, def] of Object.entries(CONFIG.hotbar)) {
      const current = box.getItem(def.slot);
      const right = current && current.typeId === def.item && current.nameTag === def.name;
      if (def.adminOnly && !admin) {
        if (right) box.setItem(def.slot, undefined); // no longer an operator: take the admin item away
        continue;
      }
      if (!right) box.setItem(def.slot, makeItem(def));
    }
  });
}

// Which of our items is this? Returns the action name ("menu", "restart", ...) or null for any other item.
export function actionForItem(itemStack) {
  if (!itemStack) return null;
  for (const [action, def] of Object.entries(CONFIG.hotbar)) {
    if (itemStack.typeId === def.item && itemStack.nameTag === def.name) return action;
  }
  return null;
}
