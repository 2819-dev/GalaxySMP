// Helpers for the menus (forms): wait while the player's screen is busy, and a simple Yes/Cancel question.
import { system, ActionFormData, FormCancelationReason } from "./mc.js";
import { debugLog, describeError } from "./util.js";

export function wait(ticks) {
  return new Promise((resolve) => system.runTimeout(resolve, ticks));
}

// Shows a form. If the game says "the player is busy" (for example the chat is open) it tries again a few times.
export async function showForm(player, form) {
  const busy = FormCancelationReason ? FormCancelationReason.UserBusy : "UserBusy";
  for (let tries = 0; tries < 8; tries++) {
    let response;
    try {
      response = await form.show(player);
    } catch (e) {
      debugLog(`form: ${describeError(e)}`);
      return { canceled: true };
    }
    if (response.canceled && response.cancelationReason === busy) {
      await wait(10);
      continue;
    }
    return response;
  }
  return { canceled: true };
}

// "Are you sure?" with two buttons. (A plain button form: the two-button message form numbers its buttons in a confusing way.)
export async function confirm(player, titleText, body, yesText) {
  const form = new ActionFormData().title(titleText).body(body).button(`§a${yesText}`).button("§cCancel");
  const response = await showForm(player, form);
  return !response.canceled && response.selection === 0;
}
