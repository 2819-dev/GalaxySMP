// How a rank looks above a player's head and in chat. No Minecraft calls in here (it only builds text), so it can be tested anywhere.
// It is a port of GalaxySMP's own rank painting (endstone-plugin/.../ranks.py: gradient_code and paint), so a rank looks the
// same here as on GalaxySMP: one flat colour, or a gradient where every letter gets its own step along a chain of Bedrock colours.

export function normalizeName(name) {
  return String(name ?? "").toLowerCase().replace(/\s+/g, " ").trim();
}

// The Bedrock colour code for letter k of n: spread over the whole chain, every letter a new colour while there are colours
// left, then even blocks of each colour for long names.
export function gradientCode(chain, k, n) {
  const m = chain.length;
  if (n <= 1 || m === 1) return chain[0];
  if (n <= m) return chain[Math.floor((k * (m - 1)) / (n - 1) + 0.5)];
  return chain[Math.min(m - 1, Math.floor((k * m) / n))];
}

// Colours text with the rank's colour, or one gradient colour per letter (spaces keep their own look).
export function paint(text, rank, gradients, bold = false) {
  const b = bold ? "§l" : "";
  const chain = gradients[(rank && rank.gradient) || ""];
  if (!chain) return `§${(rank && rank.color) || "f"}${b}${text}`;
  const n = [...text].filter((ch) => !/\s/.test(ch)).length;
  let k = 0;
  let out = "";
  for (const ch of text) {
    if (/\s/.test(ch)) { out += ch; continue; }
    out += `§${gradientCode(chain, k, n)}${b}${ch}`;
    k += 1;
  }
  return out;
}

// What a player may write in chat: no colour codes of their own, no control characters.
export function cleanMessage(text) {
  return String(text ?? "").replace(/§./g, "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 512);
}

// config: { owner, ownerLabel, ranks: { "<lowercase gamertag>": { prefix, color, gradient } }, gradients: { name: [colour codes] } }
export function makeFormatter(config) {
  const gradients = config.gradients || {};
  const ownerKey = normalizeName(config.owner);
  const ownerRank = { prefix: config.ownerLabel || "SERVER OWNER", color: "c", gradient: "rainbow", owner: true };

  // The tag a player shows, or null when they have none (then nothing about them is touched).
  function rankFor(playerName) {
    const key = normalizeName(playerName);
    if (ownerKey && key === ownerKey) return ownerRank;   // this server's own owner, over any GalaxySMP rank they have
    const r = config.ranks[key];
    return r ? { prefix: r.prefix, color: r.color || "f", gradient: r.gradient || null } : null;
  }

  const tagText = (rank) => paint(`[${rank.prefix}]`, rank, gradients, Boolean(rank.owner));

  // The name above the head: the tag on one line, the name under it.
  function nameTagFor(playerName) {
    const rank = rankFor(playerName);
    return rank ? `${tagText(rank)}§r\n§f${playerName}` : null;
  }

  // A chat line: [TAG] name: message (the same look as chat on GalaxySMP).
  function chatLineFor(playerName, message) {
    const rank = rankFor(playerName);
    return rank ? `${tagText(rank)}§r §f${playerName}§r§7:§r ${cleanMessage(message)}` : null;
  }

  return { rankFor, tagText, nameTagFor, chatLineFor };
}
