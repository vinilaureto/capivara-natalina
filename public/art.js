// Toda a arte do jogo é desenhada por código em telas pequenas, pixel a pixel.
import { WORLD, OBSTACLES } from "./shared.js";

// ---------- pincéis ----------

function canvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

const rect = (g, x, y, w, h, color) => { g.fillStyle = color; g.fillRect(x, y, w, h); };

/** Elipse sem suavização, linha a linha. */
function oval(g, cx, cy, rx, ry, color) {
  g.fillStyle = color;
  for (let y = Math.ceil(cy - ry); y < cy + ry; y++) {
    const half = rx * Math.sqrt(Math.max(0, 1 - ((y + 0.5 - cy) / ry) ** 2));
    const x0 = Math.round(cx - half), x1 = Math.round(cx + half);
    if (x1 > x0) g.fillRect(x0, y, x1 - x0, 1);
  }
}

/** Retângulo com cantos cortados. */
function block(g, x, y, w, h, color, cut = 1) {
  g.fillStyle = color;
  for (let i = 0; i < h; i++) {
    const c = Math.max(0, cut - Math.min(i, h - 1 - i));
    g.fillRect(x + c, y + i, w - c * 2, 1);
  }
}

/** Contorna tudo o que foi desenhado com 1px da cor escolhida. */
function outline(src, color) {
  const { width: w, height: h } = src;
  const out = canvas(w, h);
  const g = out.getContext("2d");
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) g.drawImage(src, dx, dy);
  g.globalCompositeOperation = "source-in";
  rect(g, 0, 0, w, h, color);
  g.globalCompositeOperation = "source-over";
  g.drawImage(src, 0, 0);
  return out;
}

function sprite(w, h, ink, draw) {
  const c = canvas(w, h);
  draw(c.getContext("2d"));
  return ink ? outline(c, ink) : c;
}

/** Espelha na horizontal ou, com `vertical`, de cabeça para baixo. */
function flip(src, vertical = false) {
  const c = canvas(src.width, src.height);
  const g = c.getContext("2d");
  g.translate(vertical ? 0 : src.width, vertical ? src.height : 0);
  g.scale(vertical ? 1 : -1, vertical ? -1 : 1);
  g.drawImage(src, 0, 0);
  return c;
}

function seeded(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

// ---------- capivara ----------

const FUR = "#a8713f", FUR_LIGHT = "#c08a52", FUR_DARK = "#81522c", SNOUT = "#6b4226";
const INK = "#3a2116", RED = "#d6453d", RED_DARK = "#a82f33", WHITE = "#f7f4ea";

const SCARVES = [
  ["#2f9e63", "#207547"], ["#3b7dd8", "#2a5aa3"], ["#f0b13c", "#c4832a"], ["#a95bd0", "#7d3da0"],
  ["#22b0b5", "#187f86"], ["#ee7fa6", "#c2567e"], ["#f2f0e6", "#c3c4c9"], ["#ec7a32", "#b95722"],
];

export const CAPY = { w: 40, h: 40, footX: 20, footY: 36 };

function capySide([scarf, scarfDark], f) {
  // f: 0 parado, 1 e 2 passos alternados
  const up = f === 0 ? 0 : 1;
  return sprite(CAPY.w, CAPY.h, INK, (g) => {
    const a = f === 1 ? 2 : f === 2 ? -2 : 0;
    rect(g, 9 - a, 30, 3, 5, FUR_DARK);
    rect(g, 22 - a, 30, 3, 5, FUR_DARK);
    rect(g, 6 + a, 30, 4, 6, SNOUT);
    rect(g, 19 + a, 30, 4, 6, SNOUT);
    const y = -up;
    block(g, 3, 17 + y, 23, 15, FUR, 4);
    block(g, 6, 17 + y, 17, 3, FUR_LIGHT, 1);
    rect(g, 7, 29 + y, 15, 2, FUR_DARK);
    rect(g, 9, 23 + y, 2, 1, FUR_DARK);
    rect(g, 14, 25 + y, 2, 1, FUR_DARK);
    // cabeça quadradona
    block(g, 20, 11 + y, 17, 13, FUR, 2);
    rect(g, 23, 12 + y, 9, 1, FUR_LIGHT);
    block(g, 31, 14 + y, 7, 10, SNOUT, 1);
    rect(g, 36, 15 + y, 1, 2, INK);
    rect(g, 33, 21 + y, 4, 1, INK);
    rect(g, 28, 15 + y, 2, 3, INK);
    rect(g, 28, 15 + y, 1, 1, WHITE);
    block(g, 19, 10 + y, 4, 5, FUR_DARK, 1);
    // cachecol
    rect(g, 18, 21 + y, 5, 5, scarf);
    rect(g, 22, 24 + y, 8, 3, scarf);
    rect(g, 18, 25 + y, 11, 1, scarfDark);
    rect(g, 18, 26 + y, 4, 5, scarf);
    rect(g, 18, 30 + y, 4, 1, scarfDark);
    // gorro
    rect(g, 23, 8 + y, 10, 3, WHITE);
    rect(g, 24, 5 + y, 8, 3, RED);
    rect(g, 23, 3 + y, 6, 3, RED);
    rect(g, 21, 3 + y, 4, 2, RED_DARK);
    rect(g, 18, 4 + y, 4, 4, WHITE);
  });
}

function capyFront([scarf, scarfDark], f) {
  const y = f === 0 ? 0 : -1;
  return sprite(CAPY.w, CAPY.h, INK, (g) => {
    rect(g, 12, 31, 5, f === 1 ? 3 : 5, SNOUT);
    rect(g, 23, 31, 5, f === 2 ? 3 : 5, SNOUT);
    block(g, 9, 18 + y, 22, 15, FUR, 4);
    block(g, 14, 25 + y, 12, 7, FUR_LIGHT, 2);
    rect(g, 12, 25 + y, 16, 3, scarf);
    rect(g, 12, 27 + y, 16, 1, scarfDark);
    rect(g, 22, 27 + y, 4, 5, scarf);
    rect(g, 22, 31 + y, 4, 1, scarfDark);
    block(g, 9, 10 + y, 4, 5, FUR_DARK, 1);
    block(g, 27, 10 + y, 4, 5, FUR_DARK, 1);
    block(g, 11, 10 + y, 18, 16, FUR, 2);
    block(g, 13, 17 + y, 14, 9, SNOUT, 2);
    rect(g, 16, 18 + y, 2, 2, INK);
    rect(g, 22, 18 + y, 2, 2, INK);
    rect(g, 19, 22 + y, 2, 2, INK);
    rect(g, 12, 14 + y, 2, 3, INK);
    rect(g, 26, 14 + y, 2, 3, INK);
    rect(g, 12, 14 + y, 1, 1, WHITE);
    rect(g, 26, 14 + y, 1, 1, WHITE);
    rect(g, 13, 9 + y, 14, 3, WHITE);
    rect(g, 14, 6 + y, 12, 3, RED);
    rect(g, 16, 4 + y, 10, 2, RED);
    rect(g, 19, 3 + y, 8, 2, RED);
    rect(g, 24, 5 + y, 4, 2, RED_DARK);
    rect(g, 26, 6 + y, 4, 4, WHITE);
  });
}

function capyBack([scarf, scarfDark], f) {
  const y = f === 0 ? 0 : -1;
  return sprite(CAPY.w, CAPY.h, INK, (g) => {
    rect(g, 12, 31, 5, f === 1 ? 3 : 5, SNOUT);
    rect(g, 23, 31, 5, f === 2 ? 3 : 5, SNOUT);
    block(g, 11, 10 + y, 18, 14, FUR, 2);
    block(g, 9, 10 + y, 4, 5, FUR_DARK, 1);
    block(g, 27, 10 + y, 4, 5, FUR_DARK, 1);
    rect(g, 13, 9 + y, 14, 3, WHITE);
    rect(g, 14, 6 + y, 12, 3, RED);
    rect(g, 14, 4 + y, 10, 2, RED);
    rect(g, 13, 3 + y, 8, 2, RED);
    rect(g, 12, 5 + y, 4, 2, RED_DARK);
    rect(g, 10, 6 + y, 4, 4, WHITE);
    block(g, 9, 20 + y, 22, 13, FUR, 4);
    block(g, 13, 24 + y, 14, 4, FUR_LIGHT, 2);
    rect(g, 14, 30 + y, 12, 2, FUR_DARK);
    rect(g, 11, 19 + y, 18, 3, scarf);
    rect(g, 11, 21 + y, 18, 1, scarfDark);
    rect(g, 13, 21 + y, 4, 6, scarf);
    rect(g, 13, 26 + y, 4, 1, scarfDark);
  });
}

const capyCache = new Map();

/** Quadros [direção][passo] da capivara; a cor do cachecol sai do nome. */
export function capyFor(name) {
  let hash = 7;
  for (const ch of name.toLowerCase()) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
  const i = hash % SCARVES.length;
  if (!capyCache.has(i)) {
    const s = SCARVES[i], frames = [0, 1, 2];
    const right = frames.map((f) => capySide(s, f));
    capyCache.set(i, [
      frames.map((f) => capyFront(s, f)), right.map((c) => flip(c)), right, frames.map((f) => capyBack(s, f)),
    ]);
  }
  return capyCache.get(i);
}

/** Godvara, a capivara deus: pelo claro, auréola e asas, sobre uma nuvem. */
export const GODVARA = sprite(56, 48, "#6b4a1c", (g) => {
  const FUR = "#f4e6c4", LIGHT = "#fffaf0", DARK = "#d3b98f", GOLD = "#f7c531";
  for (const side of [-1, 1]) {
    for (const [out, y, w] of [[22, 16, 11], [21, 20, 11], [18, 24, 9], [15, 28, 7]]) {
      const x = side < 0 ? 28 - out - 4 : 28 + out + 4 - w;
      block(g, x, y, w, 5, WHITE, 1);
      rect(g, x + 1, y + 4, w - 2, 1, "#cfd9ea");
    }
  }
  block(g, 17, 22, 22, 17, FUR, 4);
  block(g, 17, 14, 4, 5, DARK, 1);
  block(g, 35, 14, 4, 5, DARK, 1);
  block(g, 19, 13, 18, 17, FUR, 2);
  rect(g, 22, 14, 12, 1, LIGHT);
  block(g, 21, 21, 14, 9, DARK, 2);
  rect(g, 24, 22, 2, 2, INK);
  rect(g, 30, 22, 2, 2, INK);
  rect(g, 27, 26, 2, 2, INK);
  // olhos fechados, em paz
  rect(g, 20, 19, 3, 1, INK);
  rect(g, 33, 19, 3, 1, INK);
  rect(g, 20, 31, 16, 3, GOLD);
  rect(g, 20, 33, 16, 1, "#dc9c1b");
  // auréola
  oval(g, 28, 6, 10, 3.5, GOLD);
  g.clearRect(22, 5, 12, 2);
  // nuvem
  for (const [x, y, r] of [[15, 42, 7], [28, 41, 9], [41, 42, 7]]) oval(g, x, y, r + 2, r - 3, LIGHT);
  rect(g, 10, 43, 36, 3, "#cfd9ea");
});

// ---------- mordida ----------

/** Arcada de roedor: gengiva, dentes de lado e os dois dentões no meio. */
export const JAW_TOP = sprite(30, 15, INK, (g) => {
  block(g, 2, 1, 26, 6, RED, 2);
  rect(g, 4, 2, 22, 1, "#ee7a6c");
  for (const [x, w, h] of [[3, 5, 6], [22, 5, 6], [9, 6, 9], [15, 6, 9]]) {
    block(g, x, 5, w, h, WHITE, 1);
    rect(g, x, 5, w, 1, WHITE);
    rect(g, x + w - 1, 6, 1, h - 2, "#cfc8b4");
  }
  rect(g, 4, 5, 22, 1, RED_DARK);
});

export const JAW_BOTTOM = flip(JAW_TOP, true);

/** Estrelinha de tontura de quem foi mordido. */
export const STAR = sprite(9, 9, INK, (g) => {
  rect(g, 4, 1, 1, 7, "#ffd84d");
  rect(g, 1, 4, 7, 1, "#ffd84d");
  rect(g, 3, 3, 3, 3, "#ffd84d");
  rect(g, 4, 4, 1, 1, "#fffbe0");
});

// ---------- panetone ----------

function panetone(c) {
  return sprite(22, 22, c.ink, (g) => {
    oval(g, 11, 8, 9, 6.5, c.crust);
    rect(g, 3, 7, 16, 4, c.crust);
    oval(g, 9, 6, 5, 2.6, c.shine);
    for (const [x, y, k] of [[6, 7, 0], [10, 4, 1], [14, 7, 0], [11, 9, 1], [16, 9, 1], [5, 10, 1]]) {
      rect(g, x, y, 2, 2, c.fruit[k]);
    }
    rect(g, 4, 11, 14, 9, c.paper);
    for (let x = 6; x < 18; x += 4) rect(g, x, 11, 1, 9, c.fold);
    rect(g, 4, 14, 14, 3, c.ribbon);
    rect(g, 10, 13, 2, 5, c.bow);
  });
}

export const PANETONE = panetone({
  ink: "#4a2415", crust: "#c97a35", shine: "#eba95b", fruit: ["#d6453d", "#3f9c58"],
  paper: "#f3e3c3", fold: "#d3b98f", ribbon: "#d6453d", bow: "#8f2731",
});
export const PANETONE_GOLD = panetone({
  ink: "#7a4a08", crust: "#f7c531", shine: "#fff3a8", fruit: ["#fffbe0", "#e79a12"],
  paper: "#ffdf62", fold: "#dc9c1b", ribbon: "#fff6c9", bow: "#dc9c1b",
});

// ---------- cenário ----------

const PINE_INK = "#16323a";

/** Camadas de pinheiro com neve, de cima para baixo. */
function pineLayers(g, cx, layers, greens, snow) {
  for (const [top, h, half] of layers) {
    for (let i = 0; i < h; i++) {
      const w = Math.max(1, Math.round((half * (i + 1)) / h));
      const y = top + i;
      rect(g, cx - w, y, w * 2, 1, greens[0]);
      rect(g, cx, y, w, 1, greens[1]);
      if (snow && i < h * 0.45) rect(g, cx - w, y, Math.ceil(w * 1.3), 1, snow);
    }
    const y = top + h;
    for (let x = cx - half + 1; x < cx + half - 1; x += 4) rect(g, x, y, 2, 1, x < cx ? greens[0] : greens[1]);
    if (snow) for (let x = cx - half; x < cx + half - 2; x += 6) rect(g, x, y - 2, 3, 1, snow);
  }
}

const art = {
  pine: sprite(38, 52, PINE_INK, (g) => {
    rect(g, 16, 42, 6, 8, "#6b4226");
    rect(g, 19, 42, 3, 8, "#4d2d1b");
    pineLayers(g, 19, [[24, 18, 16], [13, 17, 13], [3, 15, 9]], ["#2f7a5b", "#215c4a"], "#edf5fb");
  }),
  tree: sprite(80, 112, PINE_INK, (g) => {
    rect(g, 34, 98, 12, 12, "#6b4226");
    rect(g, 40, 98, 6, 12, "#4d2d1b");
    pineLayers(g, 40, [[68, 30, 37], [50, 30, 31], [32, 28, 24], [15, 24, 16]], ["#2b7d52", "#1e6044"], null);
    for (const [y, half] of [[37, 13], [57, 18], [77, 25], [94, 31]]) {
      for (let x = -half; x <= half; x++) {
        rect(g, 40 + x, y - Math.round((1 - (x / half) ** 2) * -4), 1, 2, "#f0b13c");
      }
    }
    // estrela
    rect(g, 38, 3, 4, 14, "#ffd84d");
    rect(g, 33, 7, 14, 4, "#ffd84d");
    rect(g, 35, 11, 10, 3, "#f0b13c");
    rect(g, 38, 6, 3, 5, "#fff6c9");
  }),
  cabin: sprite(96, 82, "#2b1a18", (g) => {
    rect(g, 9, 36, 78, 44, "#8a5432");
    for (let y = 40; y < 80; y += 5) rect(g, 9, y, 78, 1, "#663a24");
    for (let y = 36; y < 80; y += 10) { rect(g, 9, y, 3, 5, "#a96c41"); rect(g, 84, y, 3, 5, "#663a24"); }
    rect(g, 70, 4, 10, 20, "#8b4a42");
    rect(g, 70, 10, 10, 1, "#6a332f");
    rect(g, 70, 16, 10, 1, "#6a332f");
    rect(g, 68, 2, 14, 4, "#edf5fb");
    for (let i = 0; i < 30; i++) {
      const w = 24 + Math.round(i * 0.8);
      rect(g, 48 - w, 11 + i, w * 2, 1, i < 21 ? "#edf5fb" : i < 25 ? "#c9dbec" : "#9b3b38");
    }
    for (let x = 6; x < 90; x += 9) rect(g, x, 36, 5, 3 + (x % 4), "#edf5fb");
    block(g, 40, 50, 16, 30, "#4d2d1b", 2);
    rect(g, 42, 53, 12, 27, "#a5423b");
    rect(g, 51, 66, 2, 2, "#f0b13c");
    oval(g, 48, 59, 5, 5, "#2f7a5b");
    oval(g, 48, 59, 2.2, 2.2, "#a5423b");
    rect(g, 47, 62, 3, 2, "#f0b13c");
    for (const x of [17, 65]) {
      rect(g, x, 51, 15, 14, "#4d2d1b");
      rect(g, x + 2, 53, 11, 10, "#ffd26b");
      rect(g, x + 2, 53, 11, 3, "#ffe9a6");
      rect(g, x + 7, 53, 1, 10, "#4d2d1b");
      rect(g, x + 2, 58, 11, 1, "#4d2d1b");
      rect(g, x - 1, 64, 17, 3, "#edf5fb");
    }
  }),
  snowman: sprite(30, 38, "#6d86a8", (g) => {
    oval(g, 15, 28, 10, 8.5, "#f4f8fc");
    oval(g, 18, 30, 6, 5, "#d5e3f0");
    oval(g, 15, 15, 7, 7, "#f4f8fc");
    rect(g, 9, 20, 13, 3, "#2f9e63");
    rect(g, 18, 22, 3, 6, "#207547");
    rect(g, 12, 13, 2, 2, "#26303f");
    rect(g, 17, 13, 2, 2, "#26303f");
    rect(g, 15, 16, 6, 2, "#ec7a32");
    rect(g, 14, 25, 2, 2, "#26303f");
    rect(g, 14, 30, 2, 2, "#26303f");
    rect(g, 8, 7, 14, 2, "#26303f");
    rect(g, 10, 1, 10, 7, "#26303f");
    rect(g, 10, 5, 10, 2, "#d6453d");
  }),
  lamp: sprite(16, 46, "#1c2733", (g) => {
    rect(g, 7, 14, 3, 28, "#3c4c5e");
    rect(g, 5, 41, 7, 3, "#3c4c5e");
    rect(g, 4, 5, 9, 10, "#ffd26b");
    rect(g, 6, 7, 4, 5, "#fff6c9");
    rect(g, 3, 3, 11, 2, "#edf5fb");
    rect(g, 5, 2, 7, 1, "#edf5fb");
    rect(g, 6, 18, 5, 3, "#d6453d");
  }),
  gifts: [["#d6453d", "#a82f33", "#ffe08a"], ["#3b7dd8", "#2a5aa3", "#f7f4ea"], ["#f0b13c", "#c4832a", "#d6453d"]]
    .map(([a, b, ribbon]) => sprite(20, 20, "#2b1a28", (g) => {
      rect(g, 3, 8, 14, 10, a);
      rect(g, 3, 14, 14, 4, b);
      rect(g, 2, 6, 16, 4, a);
      rect(g, 9, 6, 3, 12, ribbon);
      rect(g, 5, 3, 4, 3, ribbon);
      rect(g, 12, 3, 4, 3, ribbon);
      rect(g, 9, 4, 3, 2, ribbon);
    })),
};

const TREE_LIGHTS = [
  [32, 43], [46, 44], [28, 62], [40, 65], [52, 62], [22, 81], [34, 85], [48, 85], [59, 81],
  [15, 97], [28, 101], [42, 102], [56, 100], [66, 96],
];
const LIGHT_COLORS = ["#ff5a4f", "#6fd3ff", "#ffe46b", "#ff9ad1"];

export function drawObstacle(g, o, time) {
  const img = o.type === "gift" ? art.gifts[o.v] : art[o.type];
  const x = Math.round(o.x - img.width / 2), y = o.y - img.height + 3;
  g.drawImage(img, x, y);
  if (o.type !== "tree") return;
  TREE_LIGHTS.forEach(([lx, ly], i) => {
    const on = (Math.floor(time * 1.6) + i) % 3 !== 0;
    rect(g, x + lx, y + ly, 3, 3, on ? LIGHT_COLORS[i % 4] : "#174a38");
    if (on) rect(g, x + lx, y + ly, 1, 1, "#ffffff");
  });
}

/** Chão de neve: desenhado uma vez só. */
export function makeGround() {
  const c = canvas(WORLD.w, WORLD.h);
  const g = c.getContext("2d");
  const rnd = seeded(2512);
  rect(g, 0, 0, WORLD.w, WORLD.h, "#c3d7ea");
  for (let i = 0; i < 70; i++) {
    const x = rnd() * WORLD.w, y = rnd() * WORLD.h, r = 14 + rnd() * 30;
    oval(g, x, y, r, r * 0.45, rnd() < 0.5 ? "#cbddee" : "#bbd1e6");
  }

  // trilhas de neve pisada até a árvore
  const trail = (x0, y0, x1, y1) => {
    const n = Math.hypot(x1 - x0, y1 - y0) / 5;
    for (let i = 0; i <= n; i++) {
      const t = i / n, wob = Math.sin(t * 9) * 4;
      oval(g, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t + wob, 15 + rnd() * 3, 9 + rnd() * 2, "#a9c2dc");
    }
  };
  trail(118, 126, 320, 212);
  trail(-10, 262, 320, 214);
  trail(320, 212, 650, 176);
  trail(320, 212, 330, 370);
  oval(g, 320, 212, 88, 44, "#a9c2dc");
  oval(g, 320, 212, 80, 38, "#b1c9e1");
  for (let i = 0; i < 90; i++) {
    const a = rnd() * 7, d = Math.sqrt(rnd());
    rect(g, Math.round(320 + Math.cos(a) * 78 * d), Math.round(212 + Math.sin(a) * 36 * d), 3, 1, "#9db8d5");
  }

  // laguinho congelado
  oval(g, 498, 270, 64, 36, "#e4eff8");
  oval(g, 498, 270, 59, 32, "#5f9fc8");
  oval(g, 498, 272, 57, 29, "#86c1e0");
  oval(g, 490, 266, 42, 18, "#9bd0ea");
  g.fillStyle = "#d9f1fb";
  for (const [x, y, n] of [[462, 262, 12], [506, 280, 16], [520, 258, 9], [478, 284, 8]]) {
    for (let i = 0; i < n; i++) g.fillRect(x + i, y - Math.floor(i / 2), 2, 1);
  }

  // tufos de capim e brilhos na neve
  for (let i = 0; i < 80; i++) {
    const x = Math.round(rnd() * WORLD.w), y = Math.round(rnd() * WORLD.h);
    if (Math.hypot((x - 498) / 70, (y - 270) / 42) < 1 || Math.hypot((x - 320) / 95, (y - 212) / 50) < 1) continue;
    if (i % 4 === 0) {
      rect(g, x, y, 1, 3, "#6d9a8c"); rect(g, x + 2, y - 1, 1, 4, "#5a877c"); rect(g, x + 4, y + 1, 1, 2, "#6d9a8c");
    } else rect(g, x, y, i % 3 ? 1 : 2, 1, "#ffffff");
  }

  for (const o of OBSTACLES) {
    const w = o.rw ? o.rw / 2 + 8 : o.type === "tree" ? 38 : o.w / 2 + 1;
    oval(g, o.x + 2, o.y, w, Math.max(4, w * 0.26), "#8eabcb");
  }

  // cerca nas bordas de cima e de baixo
  for (let x = 4; x < WORLD.w; x += 20) {
    rect(g, x + 4, 13, 16, 3, "#7a4e33");
    rect(g, x, 6, 5, 16, "#8f5f3e");
    rect(g, x + 4, 7, 1, 15, "#5f3b27");
    rect(g, x - 1, 4, 7, 3, "#f4f8fc");
    rect(g, x + 5, 11, 15, 2, "#f4f8fc");
  }
  return c;
}

/** Luz quente suave usada na árvore, nos postes, nas janelas e no ouro. */
export const GLOW = (() => {
  const c = canvas(128, 128);
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(255,214,80,.75)");
  grad.addColorStop(0.5, "rgba(255,205,70,.28)");
  grad.addColorStop(1, "rgba(255,200,60,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return c;
})();

/** Pontos de luz fixos do mapa: [x, y, raio]. */
export const LIGHTS = OBSTACLES.flatMap((o) => {
  if (o.type === "tree") return [[o.x, o.y - 45, 95]];
  if (o.type === "lamp") return [[o.x, o.y - 32, 46]];
  if (o.type === "cabin") return [[o.x - 24, o.y - 20, 34], [o.x + 24, o.y - 20, 34]];
  return [];
});
