// The only place that imports the game's scripting modules. A namespace import (import * as) never breaks when the
// game version does not have one of the names: the missing one is simply undefined and the code that needs it copes.
import * as server from "@minecraft/server";
import * as serverUi from "@minecraft/server-ui";

export const world = server.world;
export const system = server.system;
export const ItemStack = server.ItemStack;
export const ItemLockMode = server.ItemLockMode;
export const BlockPermutation = server.BlockPermutation;
export const BlockVolume = server.BlockVolume; // may be missing in some versions: builder.js has a fallback
export const GameMode = server.GameMode;
export const PlayerPermissionLevel = server.PlayerPermissionLevel; // module 2.1.0 and newer (2.0.0 has neither this nor isOp)

export const ActionFormData = serverUi.ActionFormData;
export const ModalFormData = serverUi.ModalFormData;
export const FormCancelationReason = serverUi.FormCancelationReason;
