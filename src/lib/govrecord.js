// What the website keeps of a player's in-game record (licenses, cars, fines): only the fields the Government app shows.
export const str = (v, n) => String(v ?? "").slice(0, n);
const int = (v) => Math.max(0, Math.floor(Number(v) || 0));
export const list = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);
// Only the fields the app shows are kept.
export function cleanRecord(d) {
  const L = d?.license, P = d?.police;
  return {
    license: L ? { number: str(L.number, 20), status: L.status === "suspended" ? "suspended" : "valid", issued: int(L.issued) } : null,
    cars: list(d?.cars, 30).map((c) => ({ id: str(c?.id, 20), name: str(c?.name, 40), color: str(c?.color, 20), plate: str(c?.plate, 12), bought: int(c?.bought), broken: Boolean(c?.broken), atDmv: Boolean(c?.atDmv),
      insurance: c?.insurance ? { plan: str(c.insurance.plan, 40), until: int(c.insurance.until) } : null })),
    school: list(d?.school, 20).map((s) => str(s, 40)),
    fines: list(d?.fines, 10).map((f) => ({ id: str(f?.id, 20), cents: int(f?.cents), reason: str(f?.reason, 160), due: int(f?.due), status: str(f?.status, 20) })),
    police: { owed: int(P?.owed), fines: int(P?.fines), arrests: int(P?.arrests), wanted: Boolean(P?.wanted) },
  };
}
