// Ideas for the logo maker: looks that work together, and icons that match what the business is called and does.
import { ICON_GROUPS, ICONS } from "/biz/logo-icons.js";
import { DEFAULT, PALETTES, contrast, normSpec } from "/biz/logo-render.js";

const BY_INDUSTRY = { mining: ["hammer", "diamond", "cube", "mountains", "hard-hat"], farming: ["carrot", "leaf", "cow", "plant", "grains", "barn"], building: ["house", "buildings", "crane", "ruler", "hammer", "wall"], retail: ["storefront", "shopping-bag", "tag", "basket", "handbag"],
  food: ["fork-knife", "coffee", "pizza", "cooking-pot", "chef-hat", "bread"], tech: ["cube", "lightning", "rocket", "gear", "cpu"], gaming: ["game-controller", "sword", "trophy", "target", "joystick"], finance: ["bank", "coins", "chart-line-up", "vault", "piggy-bank"], other: ["star", "planet", "crown", "briefcase", "sparkle"] };
// words in a name (the start of a word is enough) and the icons they bring up; also what the icon search understands
const WORDS = {
  bak: ["bread", "cookie", "cake", "chef-hat"], bread: ["bread", "grains"], cake: ["cake", "cookie"], sweet: ["cookie", "ice-cream", "popsicle"], candy: ["cookie", "popsicle"], cafe: ["coffee", "coffee-bean"], coffee: ["coffee", "coffee-bean"], tea: ["tea-bag", "coffee"], pizz: ["pizza"], burger: ["hamburger"],
  sushi: ["fish", "onigiri", "shrimp"], fish: ["fish", "fish-simple", "anchor"], restaurant: ["fork-knife", "chef-hat"], food: ["fork-knife", "hamburger", "pizza"], kitchen: ["cooking-pot", "chef-hat"], grill: ["fire", "campfire", "flame"], farm: ["barn", "tractor", "cow", "grains", "carrot"], egg: ["egg"], milk: ["cow"], ice: ["ice-cream", "snowflake"],
  build: ["hammer", "crane", "buildings", "hard-hat"], construct: ["crane", "hard-hat", "bulldozer"], wood: ["tree", "axe", "tree-evergreen"], lumber: ["axe", "tree-evergreen"], mine: ["hammer", "diamond", "mountains"], mining: ["hammer", "diamond", "mountains"], diamond: ["diamond"], gem: ["diamond"], gold: ["coins", "crown"], stone: ["wall", "mountains"], brick: ["wall"],
  home: ["house", "door", "couch"], hous: ["house"], real: ["house", "key", "buildings"], furnit: ["armchair", "couch", "lamp"], hotel: ["bed", "building"], decor: ["lamp", "paint-brush"], paint: ["paint-roller", "palette", "paint-bucket"], art: ["palette", "paint-brush"], tool: ["wrench", "toolbox", "hammer"], repair: ["wrench", "gear"], plumb: ["pipe-wrench", "pipe"], electric: ["lightning", "plug"], power: ["lightning", "plug"],
  car: ["car", "steering-wheel", "tire"], auto: ["car", "steering-wheel", "tire"], motor: ["car", "motorcycle", "engine"], race: ["flag-checkered", "car"], racing: ["flag-checkered", "steering-wheel"], truck: ["truck"], deliver: ["package", "truck"], ship: ["package", "boat"], boat: ["sailboat", "boat", "anchor"], fly: ["airplane", "rocket"], air: ["airplane", "wind"], travel: ["suitcase", "globe", "airplane"], gas: ["gas-pump"], fuel: ["gas-pump", "flame"], train: ["train"],
  bank: ["bank", "vault", "coins"], money: ["money", "coins"], pay: ["credit-card", "wallet"], credit: ["credit-card"], invest: ["chart-line-up"], insur: ["shield-check", "umbrella"], law: ["scales", "gavel"], legal: ["scales", "gavel"], news: ["newspaper", "megaphone"], media: ["broadcast", "camera", "megaphone"], post: ["envelope"], mail: ["envelope"],
  game: ["game-controller", "joystick"], arcade: ["joystick", "game-controller"], music: ["music-notes", "guitar", "headphones"], record: ["vinyl-record", "microphone-stage"], movie: ["film-slate", "popcorn"], film: ["film-slate", "camera"], photo: ["camera"], cinema: ["film-slate", "popcorn", "ticket"], party: ["confetti", "balloon", "disco-ball"], club: ["disco-ball", "music-notes"], sport: ["trophy", "basketball", "soccer-ball"], gym: ["barbell"], fitness: ["barbell", "heartbeat"], book: ["book"], school: ["graduation-cap", "book"], magic: ["magic-wand", "sparkle"], potion: ["flask", "magic-wand"],
  cloth: ["t-shirt", "hoodie", "dress"], fashion: ["dress", "t-shirt", "sunglasses"], wear: ["t-shirt", "hoodie"], shoe: ["sneaker", "boot"], hat: ["baseball-cap"], hair: ["scissors", "hair-dryer"], barber: ["scissors"], salon: ["scissors", "hair-dryer"], doctor: ["stethoscope", "first-aid-kit"], medic: ["first-aid-kit", "heartbeat"], pet: ["paw-print", "dog", "cat"], cat: ["cat"], dog: ["dog"], bird: ["bird", "feather"],
  flower: ["flower", "flower-tulip", "flower-lotus"], garden: ["plant", "flower-tulip", "leaf"], plant: ["potted-plant", "plant", "leaf"], tree: ["tree"], forest: ["tree-evergreen"], mountain: ["mountains"], sun: ["sun", "sun-horizon"], moon: ["moon", "moon-stars"], star: ["star", "shooting-star"], galaxy: ["planet", "shooting-star", "star-four"], space: ["rocket", "planet", "alien"], fire: ["fire", "flame"], water: ["drop", "waves"], ocean: ["waves", "anchor"], beach: ["island", "sun-horizon", "tree-palm"], island: ["island"], snow: ["snowflake"], storm: ["cloud-lightning"],
  king: ["crown", "castle-turret"], royal: ["crown", "crown-simple"], castle: ["castle-turret"], knight: ["sword", "shield"], guard: ["shield", "shield-check"], secur: ["shield-check", "lock"], tech: ["cpu", "laptop", "robot"], comput: ["computer-tower", "laptop"], robot: ["robot"], market: ["basket", "storefront"], shop: ["storefront", "shopping-bag"], store: ["storefront", "shopping-cart"], gift: ["gift"], toy: ["puzzle-piece", "robot"], clean: ["sparkle", "drop"], time: ["clock", "watch"], watch: ["watch"],
};
const GROUP_OF = new Map(ICON_GROUPS.flatMap(([label, ids]) => ids.map((id) => [id, label.toLowerCase()])));

export function searchIcons(q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  const extra = new Set(Object.entries(WORDS).filter(([w]) => words.some((x) => x.length > 2 && (x.startsWith(w) || w.startsWith(x)))).flatMap(([, ids]) => ids));
  return Object.keys(ICONS).filter((id) => words.every((w) => id.includes(w) || GROUP_OF.get(id)?.split(" ").includes(w)) || extra.has(id));
}
export function iconsFor(name, industry) {
  const words = String(name || "").toLowerCase().split(/[^a-z]+/).filter(Boolean);
  const hits = Object.entries(WORDS).filter(([w]) => words.some((x) => x === w || (w.length > 2 && x.startsWith(w)))).flatMap(([, ids]) => ids).filter((id) => ICONS[id]);
  return { hits: [...new Set(hits)], rest: BY_INDUSTRY[industry] || BY_INDUSTRY.other };
}

// each look: settings that suit each other. `shape` can be a list to pick from.
const LOOKS = [
  { layout: "stack", font: "modern", shape: ["circle", "rounded", "hexagon"] }, { layout: "stack", font: "slab", shape: "burst", bgs: "glow", caps: true, trim: "stars" }, { layout: "stack", font: "round", shape: "scallop", bgs: "dots" },
  { layout: "stack", font: "tall", shape: "shield", caps: true, border: "corners", trim: "lines", sp: 6 }, { layout: "stack", font: "roman", shape: "none", border: "double", trim: "lines", sp: 4 },
  { layout: "side", font: "modern", shape: ["rounded", "circle"], ratio: "wide" }, { layout: "side", font: "tech", shape: "hexagon", ratio: "wide", bgs: "split" }, { layout: "side", font: "diner", shape: "circle", ratio: "wide", fx: "shadow" },
  { layout: "badge", font: "classic", shape: "none" }, { layout: "badge", font: "roman", shape: "none", sp: 3 }, { layout: "badge", font: "slab", shape: "none", ratio: "wide" },
  { layout: "seal", font: "strong", shape: ["circle", "scallop"], caps: true, sp: 8 }, { layout: "seal", font: "roman", shape: "burst", caps: true, sp: 4 }, { layout: "seal", font: "modern", shape: "circle", caps: true, sp: 6 },
  { layout: "arch", font: "slab", shape: "none", bgs: "rays", caps: true, sp: 3 }, { layout: "arch", font: "strong", shape: "circle", caps: true, border: "line", trim: "stars", sp: 6 }, { layout: "arch", font: "comic", shape: "none", fx: "block", sp: 4 },
  { layout: "ribbon", font: "strong", shape: "none", caps: true, sp: 4, trim: "lines" }, { layout: "ribbon", font: "classic", shape: "circle", border: "double" }, { layout: "ribbon", font: "round", shape: "burst", bgs: "rays" },
  { layout: "crest", font: "tall", shape: "none", caps: true, trim: "stars", sp: 4 }, { layout: "crest", font: "classic", shape: "none", bgs: "checks" },
  { layout: "split", font: "wide", shape: "none", ratio: "wide" }, { layout: "split", font: "tall", shape: "none", caps: true, sp: 6 }, { layout: "split", font: "round", shape: "circle" },
  { layout: "word", font: "diner", fx: "block", bgs: "rays" }, { layout: "word", font: "block", fx: "block" }, { layout: "word", font: "comic", fx: "outline", bgs: "dots" }, { layout: "word", font: "fancy", border: "double" }, { layout: "word", font: "neon", fx: "glow", dark: true, ratio: "wide" },
  { layout: "mark", font: "classic", mark: "letters", shape: "ring", border: "double" }, { layout: "mark", font: "modern", shape: ["rounded", "hexagon", "scallop"], bgs: "fade" }, { layout: "stack", font: "pixel", shape: "square", border: "thick" }, { layout: "stack", font: "stencil", shape: "octagon", caps: true, bgs: "stripes" },
];
const any = (a) => (Array.isArray(a) ? a[Math.floor(Math.random() * a.length)] : a);
const mixUp = (a) => { const o = [...a]; for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; } return o; };

// n ideas from what's in the maker now. `keep` holds back the parts the player already likes: { icon, colors, letters }
export function ideasFor(s, industry, n, keep = {}) {
  const { hits, rest } = iconsFor(s.name, industry), icons = [...mixUp(hits), ...mixUp(rest)], pals = mixUp(PALETTES);
  // no two of the same layout next to each other, and every layout seen before one comes back
  const seen = {}, looks = mixUp(LOOKS).map((l) => [(seen[l.layout] = (seen[l.layout] || 0) + 1), l]).sort((a, b) => a[0] - b[0]).map(([, l]) => l).slice(0, n);
  return looks.map((look, i) => {
    const { dark, ...rest2 } = look;
    let pal = pals[i % pals.length];
    if (dark) pal = pals.find((p) => contrast(p[0], "#ffffff") > 9) || pal;
    const o = { ...DEFAULT, name: s.name, tag: s.tag, ini: s.ini, px: s.px, ...rest2, shape: any(look.shape || "circle"), icon: icons[i % icons.length], mark: look.mark || "icon", bg: pal[0], sc: pal[1], ic: pal[2], tc: pal[3] };
    if (keep.icon) Object.assign(o, { mark: s.mark, icon: s.icon });
    if (keep.colors) Object.assign(o, { bg: s.bg, sc: s.sc, ic: s.ic, tc: s.tc, bg2: s.bg2, ec: s.ec });
    if (keep.letters) Object.assign(o, { font: s.font, caps: s.caps, sp: s.sp, fx: s.fx });
    return normSpec(o);
  });
}
