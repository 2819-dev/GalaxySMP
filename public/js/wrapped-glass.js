// The moving glass behind Galaxy Wrapped: a slow field of colour with drops of clear glass drifting over it, and one big
// glass card in front. It is one WebGL shader, so the glass really bends what is behind it (in every browser), and the drops
// melt together when they meet. Without WebGL the page still works: the CSS shows a plain colour field and a flat card.

// Colours are [field, second colour, ribbon, card tint, ink]. Ink is the text colour, chosen to stay readable on the tint.
export const PALETTES = {
  cherry: ["#e3163f", "#ff7a3d", "#ffb199", "#8f0a2c", "#ffffff"],
  butter: ["#ffcf33", "#ff9447", "#fff4bd", "#ffe99a", "#2d1700"],
  cobalt: ["#1b46f5", "#31b4ff", "#a9dcff", "#0c2399", "#ffffff"],
  rose: ["#ff8fba", "#ff5d7e", "#ffe3ec", "#ffd3e2", "#45061f"],
  mint: ["#63dca6", "#17b3a0", "#e6ffdc", "#c9f7dd", "#02301f"],
  sky: ["#86ccff", "#4c8fff", "#eefaff", "#d3ecff", "#071f4d"],
  forest: ["#0b6a4e", "#47cf8c", "#c5f7b8", "#063d2d", "#ffffff"],
  ember: ["#ff6a2b", "#e3163f", "#ffd9a3", "#a32708", "#ffffff"],
  berry: ["#8a1c7c", "#ff5c9a", "#ffc2dc", "#4f0c4a", "#ffffff"],
};
export const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };

const VERT = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";
const FRAG = `
precision highp float;
uniform vec2 uR; uniform float uD, uT, uCr, uOn, uRay;
uniform vec3 uA, uB, uC, uK, uG[6];
uniform vec4 uCard;                       // middle x, middle y, half width, half height (CSS pixels)

vec3 field(vec2 p) {                      // the colour behind everything: two colours and a slow ribbon
  vec2 q = p + .30 * vec2(sin(p.y * 1.6 + uT * .13), cos(p.x * 1.4 - uT * .11));
  float a = .5 + .5 * sin(q.x * 1.25 + q.y * .95 + uT * .08);
  float r = sin(q.y * 2.0 - q.x * 1.3 + uT * .10 + 1.3 * sin(q.x * 1.1 - uT * .06));
  vec3 c = mix(uA, uB, smoothstep(.2, .95, a));
  c = mix(c, uC, smoothstep(.52, .74, r) * smoothstep(1.12, .70, r) * .62);
  c = mix(c, uA * .78, smoothstep(-.35, -1., r) * .45);
  if (uRay < .01) return c;
  float an = atan(p.y + .15, p.x), l = length(p + vec2(0., .15));        // a burst of light from the middle (first and last cards)
  float beam = pow(max(0., sin(an * 7. + uT * .05) * sin(an * 4. - uT * .035 + 1.)), 7.) + pow(max(0., sin(an * 11. - uT * .04 + 2.)), 40.) * .7;
  return mix(c, mix(uC, vec3(1.), .5), uRay * (beam * smoothstep(.15, .9, l) * .75 + .30 * exp(-l * 1.6)));
}
float drops(vec2 p) {                     // distance to the drops; they melt together when they meet
  float d = 9.;
  for (int i = 0; i < 6; i++) {
    float q = length(p - uG[i].xy) - uG[i].z, h = clamp(.5 + .5 * (d - q) / .2, 0., 1.);
    d = mix(d, q, h) - .2 * h * (1. - h);
  }
  return d;
}
vec3 scene(vec2 p, float soft) {
  vec3 c = field(p);
  float d = drops(p), e = .006 + soft * .10;
  c *= 1. - .20 * exp(-max(d, 0.) * 9.) * (1. - soft * .6);
  float inside = smoothstep(e, -e, d);
  if (inside < .002) return c;
  vec2 g = vec2(drops(p + vec2(.01, 0.)) - d, drops(p + vec2(0., .01)) - d) / .01;
  float t = clamp(-d / .24, 0., 1.), bend = (1. - t) * (1. - t);
  vec2 o = -g * bend * .62;
  vec3 k = vec3(field(p + o * .90).r, field(p + o).g, field(p + o * 1.10).b);      // the edge splits the light a little
  k = mix(k, uC, .10 + .10 * t);
  vec2 L = normalize(vec2(-.55, -.83));
  float up = max(dot(g, L), 0.), dn = max(dot(g, -L), 0.), sharp = 1. - soft * .75;
  k += pow(up, 3.) * exp(-t * 11.) * .75 * sharp + pow(dn, 4.) * exp(-t * 14.) * .45 * sharp;
  k *= 1. - .16 * exp(-t * 26.) * (1. - up) * sharp;
  k += .10 * smoothstep(.55, 1., dot(normalize(g + vec2(.0001)), L)) * (1. - t) * sharp;
  return mix(c, k, inside);
}
void main() {
  vec2 px = vec2(gl_FragCoord.x, uR.y * uD - gl_FragCoord.y) / uD;
  float S = .5 * sqrt(uR.x * uR.y);
  vec2 p = (px - uR * .5) / S;
  vec3 col;
  vec2 rel = px - uCard.xy, q = abs(rel) - uCard.zw + uCr;
  float sd = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - uCr;
  if (uOn < .5 || sd > 1.) {
    col = scene(p, 0.);
    if (uOn > .5) {
      vec2 qs = abs(rel - vec2(0., 16.)) - uCard.zw + uCr;
      float ss = length(max(qs, 0.)) + min(max(qs.x, qs.y), 0.) - uCr;
      col *= 1. - .24 * exp(-max(ss, 0.) / 34.);
    }
  } else {
    vec2 sg = vec2(rel.x < 0. ? -1. : 1., rel.y < 0. ? -1. : 1.);
    vec2 n = (q.x > 0. && q.y > 0.) ? normalize(q) * sg : (q.x > q.y ? vec2(sg.x, 0.) : vec2(0., sg.y));
    float t = clamp(-sd / 30., 0., 1.), bend = (1. - t) * (1. - t);
    vec2 o = -n * bend * 95. / S;
    vec3 k = vec3(scene(p + o * .93, .3 + .7 * t).r, scene(p + o, .3 + .7 * t).g, scene(p + o * 1.07, .3 + .7 * t).b);
    k = mix(k, uK, mix(.22, .74, smoothstep(0., .55, t)));
    vec2 L = normalize(vec2(-.5, -.86));
    float rim = exp(-abs(sd + 1.2) * 1.1);
    k += rim * (.16 + .62 * pow(max(dot(n, L), 0.), 2.) + .38 * pow(max(dot(n, -L), 0.), 3.));
    col = mix(scene(p, 0.), k, smoothstep(.6, -.6, sd));
  }
  float z = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  gl_FragColor = vec4(col + (z - .5) / 26., 1.);
}`;

const SETS = {        // where the drops live: [x, y, size, sway x, sway y, speed], in units of about half a screen
  story: [[-.62, -1.12, .30, .10, .09, .19], [.66, -.62, .22, .08, .13, .23], [-.74, .30, .20, .09, .16, .17], [.58, .98, .36, .12, .08, .15], [-.30, 1.28, .19, .15, .06, .21], [.10, -.10, .27, .20, .22, .12]],
  hero: [[.95, -.32, .40, .10, .07, .19], [1.42, .34, .30, .08, .08, .23], [.52, .46, .17, .10, .06, .17], [1.62, -.55, .15, .06, .08, .15], [-1.5, .62, .20, .12, .05, .21], [-.2, -.68, .13, .16, .04, .12]],
};

export class Glass {
  constructor(canvas, { still = false, set = "story", scale = null, seed = 0 } = {}) {
    this.cv = canvas; this.still = still; this.set = SETS[set]; this.t = 8 + seed; this.scale = scale;
    this.cur = null; this.to = null; this.card = null; this.goal = null; this.vel = [0, 0, 0, 0]; this.radius = 34;
    this.kick = 0; this.turn = 0; this.ray = 0; this.rayTo = 0; this.running = false; this.pt = [0, 0]; this.ptTo = [0, 0];
    const gl = canvas.getContext("webgl", { alpha: false, antialias: false, powerPreference: "low-power" });
    if (!gl) return;
    const make = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const pr = gl.createProgram();
    gl.attachShader(pr, make(gl.VERTEX_SHADER, VERT)); gl.attachShader(pr, make(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return;
    gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.bindAttribLocation(pr, 0, "a");
    gl.vertexAttribPointer(gl.getAttribLocation(pr, "a"), 2, gl.FLOAT, false, 0, 0);
    this.gl = gl; this.u = {};
    for (const n of ["uR", "uD", "uT", "uCr", "uOn", "uA", "uB", "uC", "uK", "uG", "uCard", "uRay"]) this.u[n] = gl.getUniformLocation(pr, n);
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); this.pause(); this.gl = null; });
    this.resize();
  }
  get ok() { return Boolean(this.gl); }
  resize(w = this.cv.clientWidth, h = this.cv.clientHeight) {
    if (!this.gl || !w || !h) return;
    this.w = w; this.h = h;
    // big screens are drawn a little smaller and stretched: the picture is soft anyway, and it keeps phones and laptops cool
    this.d = this.scale || Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(1.5e6 / (w * h)));
    this.cv.width = Math.round(w * this.d); this.cv.height = Math.round(h * this.d);
    this.gl.viewport(0, 0, this.cv.width, this.cv.height);
    if (!this.running) this.draw();
  }
  colors(name, rays = false) {
    this.rayTo = rays ? 1 : 0;
    if (!this.cur || this.still) this.ray = this.rayTo;
    this.to = PALETTES[name].slice(0, 4).map(rgb);
    if (!this.cur || this.still) this.cur = this.to.map((c) => [...c]);
    if (!this.running) this.draw();
  }
  // where the glass card is (a DOMRect-like box); it flows to the new shape like a drop of water
  shape(box, now = false) {
    if (!box) { this.card = this.goal = null; return; }
    this.goal = [box.left + box.width / 2, box.top + box.height / 2, box.width / 2, box.height / 2];
    if (!this.card || now || this.still) { this.card = [...this.goal]; this.vel = [0, 0, 0, 0]; }
    if (!this.running) this.draw();
  }
  // a push when the slide changes: the drops swirl a bit and the card wobbles
  nudge(dir = 1, power = 1) {
    if (this.still) return;
    this.kick = Math.max(-0.7, Math.min(0.7, this.kick + dir * power * 0.4));
    this.vel[2] -= 150 * power; this.vel[3] += 210 * power; this.vel[0] -= dir * 260 * power;
  }
  point(x, y) { this.ptTo = [x, y]; }                 // -1 to 1: the drops lean a little towards the pointer
  step(dt) {
    this.t += dt;
    this.turn += this.kick * dt * 1.6; this.kick *= Math.exp(-dt * 1.7); this.turn *= Math.exp(-dt * 0.35);
    for (let k = 0; k < 2; k++) this.pt[k] += (this.ptTo[k] - this.pt[k]) * Math.min(1, dt * 1.5);
    if (this.cur && this.to) for (let c = 0; c < 4; c++) for (let k = 0; k < 3; k++) this.cur[c][k] += (this.to[c][k] - this.cur[c][k]) * Math.min(1, dt * 4.2);
    this.ray += (this.rayTo - this.ray) * Math.min(1, dt * 3);
    if (this.card && this.goal) for (let k = 0; k < 4; k++) {
      this.vel[k] += ((this.goal[k] - this.card[k]) * 190 - this.vel[k] * 19) * dt;
      this.card[k] += this.vel[k] * dt;
    }
  }
  draw() {
    const { gl, u } = this;
    if (!gl || !this.cur || !this.w) return;
    const g = new Float32Array(18), ca = Math.cos(this.turn), sa = Math.sin(this.turn), wide = this.w / this.h;
    // on a wide screen the story drops spread out sideways instead of up and down
    const flip = this.set === SETS.story && wide > 1;
    this.set.forEach(([x, y, r, ax, ay, sp], k) => {
      let px = x + ax * Math.sin(this.t * sp + k * 1.7) + this.pt[0] * 0.05 * (1 + (k % 3)), py = y + ay * Math.cos(this.t * sp * 0.83 + k * 2.3) + this.pt[1] * 0.05 * (1 + (k % 3));
      if (flip) [px, py] = [py * Math.min(1.15, wide * 0.72), px];
      g[k * 3] = px * ca - py * sa; g[k * 3 + 1] = px * sa + py * ca; g[k * 3 + 2] = r * (1 + 0.05 * Math.sin(this.t * sp * 1.3 + k));
    });
    gl.uniform2f(u.uR, this.w, this.h); gl.uniform1f(u.uD, this.d); gl.uniform1f(u.uT, this.t); gl.uniform1f(u.uCr, this.radius); gl.uniform1f(u.uRay, this.ray);
    gl.uniform1f(u.uOn, this.card ? 1 : 0); gl.uniform4fv(u.uCard, this.card || [0, 0, 0, 0]); gl.uniform3fv(u.uG, g);
    gl.uniform3fv(u.uA, this.cur[0]); gl.uniform3fv(u.uB, this.cur[1]); gl.uniform3fv(u.uC, this.cur[2]); gl.uniform3fv(u.uK, this.cur[3]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  play() {
    if (this.running || !this.gl) return;
    if (this.still) { this.draw(); return; }
    this.running = true;
    let last = performance.now();
    const loop = (now) => {
      if (!this.running) return;
      const dt = Math.min(0.04, Math.max(0, (now - last) / 1000)); last = now;
      this.step(dt); this.draw();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }
  pause() { this.running = false; cancelAnimationFrame(this.raf); }
  stop() { this.pause(); this.gl?.getExtension("WEBGL_lose_context")?.loseContext(); this.gl = null; }
}
