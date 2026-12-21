// Plain rules for leagues and fishing tournaments (no database), so they can be tested: test/leagues.test.js.

export const FISH = { cod: "Cod", salmon: "Salmon", tropical_fish: "Tropical fish", pufferfish: "Pufferfish" };

// Round robin by the circle method: every pair meets once per leg. Returns [{ round, home, away }].
export function roundRobin(teamIds, legs = 1) {
  const ids = [...teamIds];
  if (ids.length < 2) return [];
  if (ids.length % 2) ids.push(null);   // a bye
  const n = ids.length;
  const out = [];
  const rounds = n - 1;
  let arr = ids.slice();
  for (let r = 0; r < rounds; r++) {
    for (let i = 0; i < n / 2; i++) {
      const a = arr[i], b = arr[n - 1 - i];
      if (a == null || b == null) continue;
      const flip = (r + i) % 2 === 1;
      out.push({ round: r + 1, home: flip ? b : a, away: flip ? a : b });
    }
    arr = [arr[0], arr[n - 1], ...arr.slice(1, n - 1)];
  }
  if (legs > 1) {
    const first = out.slice();
    for (const m of first) out.push({ round: m.round + rounds, home: m.away, away: m.home });
  }
  return out;
}

// Standings from final matches: points (3/1/0), then score difference, then scored, then name.
export function standings(teams, matches) {
  const row = new Map(teams.map((t) => [Number(t.id), { id: Number(t.id), name: t.name, tag: t.tag || "", played: 0, won: 0, drawn: 0, lost: 0, scored: 0, against: 0, points: 0 }]));
  for (const m of matches) {
    if (m.status !== "final" || m.home_score == null || m.away_score == null) continue;
    const h = row.get(Number(m.home_id)), a = row.get(Number(m.away_id));
    if (!h || !a) continue;
    const hs = Number(m.home_score), as = Number(m.away_score);
    h.played++; a.played++;
    h.scored += hs; h.against += as; a.scored += as; a.against += hs;
    if (hs > as) { h.won++; a.lost++; h.points += 3; } else if (hs < as) { a.won++; h.lost++; a.points += 3; } else { h.drawn++; a.drawn++; h.points++; a.points++; }
  }
  return [...row.values()].sort((x, y) => y.points - x.points || (y.scored - y.against) - (x.scored - x.against) || y.scored - x.scored || x.name.localeCompare(y.name))
    .map((r, i) => ({ ...r, place: i + 1, diff: r.scored - r.against }));
}

// The best catch per player, heaviest first: [{ place, xuid, name, fish, fishName, length, weight, catches }]
export function ranking(catches) {
  const best = new Map();
  const count = new Map();
  for (const c of catches) {
    count.set(c.xuid, (count.get(c.xuid) || 0) + 1);
    const b = best.get(c.xuid);
    if (!b || Number(c.weight_g) > Number(b.weight_g) || (Number(c.weight_g) === Number(b.weight_g) && new Date(c.caught_at) < new Date(b.caught_at))) best.set(c.xuid, c);
  }
  return [...best.values()].sort((a, b) => Number(b.weight_g) - Number(a.weight_g) || new Date(a.caught_at) - new Date(b.caught_at))
    .map((c, i) => ({ place: i + 1, xuid: c.xuid, name: c.name, fish: c.fish, fishName: FISH[c.fish] || "Fish", length: Number(c.length_cm), weight: Number(c.weight_g), catches: count.get(c.xuid) }));
}

