// Toda a arte do jogo é desenhada por código em telas pequenas, pixel a pixel.
import { WORLD, OBSTACLES, HOUSE_OBSTACLES, inSea, shore } from "./shared.js";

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

const STRAW = "#f0cf7a", STRAW_DARK = "#c99a45";

/** Cores das flores do colar. */
export const FLOWERS = [
  ["#2f9e63", "#207547"], ["#3b7dd8", "#2a5aa3"], ["#f0b13c", "#c4832a"], ["#a95bd0", "#7d3da0"],
  ["#22b0b5", "#187f86"], ["#ee7fa6", "#c2567e"], ["#f2f0e6", "#c3c4c9"], ["#ec7a32", "#b95722"],
];

export const CAPY = { w: 40, h: 40, footX: 20, footY: 36 };

/** Colar havaiano: florzinhas nas posições dadas, com miolo claro. */
function lei(g, points, y, color, dark) {
  points.forEach(([px, py], i) => {
    rect(g, px, py + y, 3, 3, i % 2 ? dark : color);
    rect(g, px + 1, py + 1 + y, 1, 1, "#fff6cf");
  });
}

// ---------- acessórios ----------
// Cada um desenha em três vistas: "front", "back" e "side" (olhando para a direita).
// `y` acompanha o passo da capivara. Os das costas recebem `under`: verdadeiro
// antes de desenhar o corpo, falso depois.
const GOLD = "#f7c531", GOLD_DARK = "#d1921c";

function strawHat(g, view, y) {
  const side = view === "side";
  block(g, side ? 22 : 13, (side ? 3 : 2) + y, side ? 11 : 14, side ? 6 : 7, STRAW, 2);
  rect(g, side ? 22 : 13, 7 + y, side ? 11 : 14, 2, RED);
  block(g, side ? 17 : 7, 9 + y, side ? 21 : 26, 3, STRAW, 1);
  rect(g, side ? 18 : 8, 11 + y, side ? 19 : 24, 1, STRAW_DARK);
  for (const x of side ? [25, 29] : [16, 20, 24]) rect(g, x, (side ? 4 : 3) + y, 1, 3, STRAW_DARK);
}

const HEAD = {
  semchapeu() {},
  flor(g, view, y) {
    const x = view === "side" ? 25 : view === "front" ? 25 : 14;
    for (const [dx, dy] of [[0, -3], [3, 0], [0, 3], [-3, 0]]) rect(g, x + dx - 1, 8 + dy + y - 1, 3, 3, "#ff8fb8");
    rect(g, x - 1, 7 + y, 3, 3, "#ffe07a");
    rect(g, x + 3, 11 + y, 3, 1, "#5a9a5b");
  },
  laranja(g, view, y) {
    const x = view === "side" ? 28 : 20;
    oval(g, x, 7.5 + y, 5.5, 4.5, "#ff9a2e"); oval(g, x - 1.5, 6 + y, 2, 1.5, "#ffc27a");
    rect(g, x, 2 + y, 1, 2, "#6b4226"); rect(g, x + 1, 2 + y, 4, 2, "#5cb85a");
  },
  melancia(g, view, y) {
    // meia melancia virada para baixo: casca listrada em cima, polpa na aba
    const x = view === "side" ? 20 : 11, w = 18;
    block(g, x, 3 + y, w, 7, "#3f9a4e", 3);
    for (const dx of [3, 8, 13]) rect(g, x + dx, 4 + y, 2, 5, "#24693a");
    rect(g, x - 1, 9 + y, w + 2, 1, "#e9f7c8");
    rect(g, x - 1, 10 + y, w + 2, 2, "#f0524f");
    for (const dx of [2, 7, 12, 16]) rect(g, x + dx, 10 + y, 1, 1, "#2a1a16");
  },
  passarinho(g, view, y) {
    const C = "#ffd23f", D = "#e09a1f", x = view === "side" ? 27 : 20;
    oval(g, x, 7.5 + y, 4.2, 3.6, C);
    if (view === "front") {
      rect(g, x - 2, 5 + y, 1, 2, INK); rect(g, x + 1, 5 + y, 1, 2, INK); rect(g, x - 1, 7 + y, 2, 1, "#ff7a2e");
      rect(g, x - 4, 7 + y, 1, 2, D); rect(g, x + 3, 7 + y, 1, 2, D);
    }
    if (view === "side") { oval(g, x + 2.5, 5 + y, 2.6, 2.6, C); rect(g, x + 5, 5 + y, 2, 1, "#ff7a2e"); rect(g, x + 3, 4 + y, 1, 1, INK); rect(g, x - 3, 7 + y, 4, 2, D); rect(g, x - 6, 6 + y, 3, 2, D); }
    if (view === "back") { rect(g, x - 3, 6 + y, 2, 3, D); rect(g, x + 1, 6 + y, 2, 3, D); rect(g, x - 1, 9 + y, 2, 2, D); }
    rect(g, x - (view === "side" ? 1 : 0), 2 + y, 1, 2, view === "side" ? C : D);
  },
  patinho(g, view, y) {
    const C = "#ffd84d", D = "#e0a92c", side = view === "side";
    // boia em volta da cabeça, com o patinho na frente
    block(g, side ? 18 : 8, 7 + y, side ? 20 : 24, 5, C, 2);
    rect(g, side ? 20 : 10, 10 + y, side ? 16 : 20, 1, D);
    const x = side ? 33 : 20;
    if (view === "back") { rect(g, 18, 5 + y, 4, 3, C); rect(g, 19, 4 + y, 3, 1, C); return; }
    oval(g, x, 5 + y, 4.2, 3.8, C);
    if (side) { rect(g, 36, 5 + y, 3, 2, "#ff8f3d"); rect(g, 34, 3 + y, 1, 2, INK); }
    else { rect(g, 18, 6 + y, 4, 2, "#ff8f3d"); rect(g, 17, 3 + y, 1, 2, INK); rect(g, 22, 3 + y, 1, 2, INK); }
  },
  coroa(g, view, y) {
    const x = view === "side" ? 22 : 13, w = view === "side" ? 12 : 14;
    rect(g, x, 7 + y, w, 4, GOLD); rect(g, x, 10 + y, w, 1, GOLD_DARK);
    for (const dx of [0, Math.floor(w / 2) - 1, w - 2]) { rect(g, x + dx, 3 + y, 2, 4, GOLD); rect(g, x + dx, 2 + y, 2, 1, "#fff3a8"); }
    rect(g, x + 3, 8 + y, 1, 1, "#e8447a"); rect(g, x + Math.floor(w / 2) - 1, 8 + y, 2, 2, "#3fb6e8"); rect(g, x + w - 4, 8 + y, 1, 1, "#e8447a");
  },
};

const FACE = {
  bigode(g, view, y) {
    const C = "#f6f0e2", D = "#cfc3ac";
    if (view === "front") { rect(g, 14, 20 + y, 12, 2, C); rect(g, 13, 19 + y, 2, 2, C); rect(g, 25, 19 + y, 2, 2, C); rect(g, 19, 20 + y, 2, 1, D); }
    if (view === "side") { rect(g, 31, 19 + y, 7, 2, C); rect(g, 29, 18 + y, 3, 2, C); rect(g, 33, 20 + y, 4, 1, D); }
  },
  oculos(g, view, y) {
    const D = "#1d1b21";
    if (view === "front") {
      rect(g, 10, 13 + y, 20, 1, D); rect(g, 11, 13 + y, 7, 5, D); rect(g, 22, 13 + y, 7, 5, D); rect(g, 18, 14 + y, 4, 1, D);
      for (const x of [12, 23]) { rect(g, x, 14 + y, 2, 1, "#7fd0ff"); rect(g, x, 15 + y, 1, 1, "#7fd0ff"); }
    }
    if (view === "side") { rect(g, 20, 14 + y, 7, 1, D); rect(g, 26, 14 + y, 7, 5, D); rect(g, 27, 15 + y, 2, 1, "#7fd0ff"); }
    if (view === "back") { rect(g, 10, 14 + y, 2, 1, D); rect(g, 28, 14 + y, 2, 1, D); }
  },
  snorkel(g, view, y) {
    const F = "#ff5f7a", G = "#a9e6f7", T = "#ffd23f";
    if (view === "front") {
      rect(g, 10, 14 + y, 20, 1, F); block(g, 11, 12 + y, 18, 6, F, 1); rect(g, 12, 13 + y, 7, 4, G); rect(g, 21, 13 + y, 7, 4, G);
      for (const x of [13, 24]) rect(g, x, 14 + y, 2, 2, INK);
      rect(g, 13, 13 + y, 1, 1, "#ffffff"); rect(g, 22, 13 + y, 1, 1, "#ffffff");
      rect(g, 31, 6 + y, 2, 14, T); rect(g, 31, 5 + y, 2, 2, "#ff7a2e"); rect(g, 26, 21 + y, 7, 2, T);
    }
    if (view === "side") {
      rect(g, 20, 14 + y, 7, 1, F); block(g, 25, 12 + y, 8, 7, F, 1); rect(g, 27, 13 + y, 5, 5, G); rect(g, 28, 15 + y, 2, 2, INK); rect(g, 27, 13 + y, 1, 1, "#ffffff");
      rect(g, 22, 7 + y, 2, 14, T); rect(g, 22, 6 + y, 2, 2, "#ff7a2e"); rect(g, 22, 20 + y, 11, 2, T);
    }
    if (view === "back") { rect(g, 10, 14 + y, 20, 2, F); rect(g, 7, 6 + y, 2, 12, T); rect(g, 7, 5 + y, 2, 2, "#ff7a2e"); }
  },
};

const BACK = {
  asas(g, view, y, under) {
    // três penas de cada lado, como as da Godvara
    const W = "#ffffff", D = "#cfd9ea";
    if ((view === "front" && under) || (view === "back" && !under)) {
      for (const [out, fy, w] of [[19, 13, 12], [18, 18, 11], [15, 23, 9]]) {
        for (const x of [20 - out, 20 + out - w]) { block(g, x, fy + y, w, 5, W, 1); rect(g, x + 1, fy + 4 + y, w - 2, 1, D); }
      }
      if (view === "back") rect(g, 18, 18 + y, 4, 8, D);
    }
    if (view === "side" && !under) {
      for (const [x, fy, w] of [[2, 10, 15], [4, 15, 13], [7, 20, 10]]) { block(g, x, fy + y, w, 5, W, 1); rect(g, x + 1, fy + 4 + y, w - 2, 1, D); }
    }
  },
  capa(g, view, y, under) {
    const C = "#d6335a", D = "#a02244";
    if (view === "front" && under) {
      // abre dos ombros até a barra reta
      for (let i = 0; i < 16; i++) { const half = 10 + Math.floor(i / 3); rect(g, 20 - half, 19 + i + y, half * 2, 1, i > 13 ? D : C); }
      for (const x of [8, 31]) rect(g, x, 25 + y, 1, 8, D);
    }
    if (view === "front" && !under) { rect(g, 11, 23 + y, 3, 2, C); rect(g, 26, 23 + y, 3, 2, C); }
    if (view === "side" && !under) { for (let i = 0; i < 15; i++) rect(g, 2 + Math.max(0, 3 - i), 16 + i + y, 17 - Math.floor(i / 4), 1, i > 12 ? D : C); rect(g, 6, 20 + y, 1, 9, D); rect(g, 12, 20 + y, 1, 9, D); }
    if (view === "back" && !under) { block(g, 8, 19 + y, 24, 15, C, 2); rect(g, 14, 22 + y, 1, 10, D); rect(g, 25, 22 + y, 1, 10, D); rect(g, 8, 32 + y, 24, 1, D); }
  },
};

/** Uma peça sozinha, para a prateleira da lojinha. */
const itemArt = (id) => sprite(CAPY.w, CAPY.h, INK, (g) => (HEAD[id] ?? FACE[id] ?? BACK[id])(g, HEAD[id] || FACE[id] ? "front" : "back", 0, false));

function capySide([flower, flowerDark], f, look) {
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
    look.back?.(g, "side", y, false);
    lei(g, [[17, 20], [18, 23], [21, 25], [24, 26], [27, 25]], y, flower, flowerDark);
    look.face?.(g, "side", y);
    look.head(g, "side", y);
  });
}

function capyFront([flower, flowerDark], f, look) {
  const y = f === 0 ? 0 : -1;
  return sprite(CAPY.w, CAPY.h, INK, (g) => {
    rect(g, 12, 31, 5, f === 1 ? 3 : 5, SNOUT);
    rect(g, 23, 31, 5, f === 2 ? 3 : 5, SNOUT);
    look.back?.(g, "front", y, true);
    block(g, 9, 18 + y, 22, 15, FUR, 4);
    block(g, 14, 25 + y, 12, 7, FUR_LIGHT, 2);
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
    lei(g, [[10, 24], [13, 26], [16, 28], [19, 28], [22, 28], [25, 26], [28, 24]], y, flower, flowerDark);
    look.back?.(g, "front", y, false);
    look.face?.(g, "front", y);
    look.head(g, "front", y);
  });
}

function capyBack([flower, flowerDark], f, look) {
  const y = f === 0 ? 0 : -1;
  return sprite(CAPY.w, CAPY.h, INK, (g) => {
    rect(g, 12, 31, 5, f === 1 ? 3 : 5, SNOUT);
    rect(g, 23, 31, 5, f === 2 ? 3 : 5, SNOUT);
    block(g, 11, 10 + y, 18, 14, FUR, 2);
    block(g, 9, 10 + y, 4, 5, FUR_DARK, 1);
    block(g, 27, 10 + y, 4, 5, FUR_DARK, 1);
    look.face?.(g, "back", y);
    look.head(g, "back", y);
    block(g, 9, 20 + y, 22, 13, FUR, 4);
    block(g, 13, 24 + y, 14, 4, FUR_LIGHT, 2);
    rect(g, 14, 30 + y, 12, 2, FUR_DARK);
    look.back?.(g, "back", y, false);
    lei(g, [[10, 19], [13, 20], [16, 20], [19, 20], [22, 20], [25, 20], [28, 19]], y, flower, flowerDark);
  });
}

const capyCache = new Map();

/** Cor do colar de quem ainda não escolheu: sai do nome. */
export function colorOf(name) {
  let hash = 7;
  for (const ch of name.toLowerCase()) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
  return hash % FLOWERS.length;
}

/** Quadros [direção][passo] da capivara, com o colar e os acessórios de `look`. */
export function capyFor(name, look = {}) {
  const color = FLOWERS[look.color] ? look.color : colorOf(name);
  const key = [color, look.head, look.face, look.back].join();
  if (!capyCache.has(key)) {
    // Um acessório que este navegador ainda não conhece é ignorado.
    const wear = { head: HEAD[look.head] ?? strawHat, face: FACE[look.face], back: BACK[look.back] };
    const s = FLOWERS[color], frames = [0, 1, 2];
    const right = frames.map((f) => capySide(s, f, wear));
    capyCache.set(key, [
      frames.map((f) => capyFront(s, f, wear)), right.map((c) => flip(c)), right, frames.map((f) => capyBack(s, f, wear)),
    ]);
  }
  return capyCache.get(key);
}

/** Mãos, agulha e a peça de crochê crescendo no colo; `since` é há quantos segundos está sentada. */
export function drawCrochet(g, x, y, since, time, basket) {
  const COLORS = [["#e88d7d", "#fff6e3"], ["#8fb8d6", "#f3c66a"], ["#8fbf8a", "#f3a6b8"], ["#c79be0", "#fff6e3"]];
  const LOOP = 24, [main, trim] = COLORS[Math.floor(since / LOOP) % COLORS.length], grown = (since % LOOP) / LOOP;
  const stitch = Math.sin(time * 7), up = stitch > 0 ? 1 : 0;
  // fio do novelo até o colo, balançando
  for (let i = 0; i <= 24; i++) {
    const t = i / 24, fx = x + 5 + (basket.x - x - 5) * t, fy = y - 9 + (basket.y - y + 9) * t + Math.sin(t * Math.PI) * (9 + stitch);
    rect(g, Math.round(fx), Math.round(fy), 1, 1, main);
  }
  // a peça cresce para baixo, carreira por carreira
  const rows = 3 + Math.floor(grown * 11);
  rect(g, x - 8, y - 10, 16, rows + 2, INK);
  for (let r = 0; r < rows; r++) for (let c = 0; c < 14; c++) rect(g, x - 7 + c, y - 9 + r, 1, 1, r % 3 === 2 || (c % 4 === 1 && r % 3 === 0) ? trim : main);
  // patinhas segurando, e a agulha com gancho
  rect(g, x - 11, y - 11 - (1 - up), 6, 5, INK); rect(g, x - 10, y - 10 - (1 - up), 4, 3, FUR_LIGHT);
  rect(g, x + 5, y - 11 - up, 6, 5, INK); rect(g, x + 6, y - 10 - up, 4, 3, FUR_LIGHT);
  for (let i = 0; i < 9; i++) rect(g, x + 8 - i, y - 15 + Math.floor(i / 2) - up * 2, 2, 1, i < 3 ? "#b06bb8" : "#e8eef2");
  rect(g, x - 1, y - 12 - up * 2, 1, 2, "#e8eef2");
}

/** Patinha levantada, para dançar. */
export const PAW = sprite(7, 11, INK, (g) => {
  rect(g, 2, 3, 3, 7, FUR);
  oval(g, 3.5, 2.5, 2.2, 1.8, SNOUT);
});

// Coreografia: [direção, passo, deslocamento x, y, patas levantadas (1 esquerda, 2 direita, 3 as duas)].
const sway = [[0, 1, -2, 0, 1], [0, 0, -1, -3, 1], [0, 2, 2, 0, 2], [0, 0, 1, -3, 2]];
const spin = [[1, 0, 0, -2, 0], [3, 0, 0, 0, 0], [2, 0, 0, -2, 0], [0, 0, 0, 0, 3]];
const slide = [[2, 1, -1, 0, 0], [2, 2, -3, 0, 0], [2, 1, -5, 0, 0], [2, 2, -3, -1, 0], [1, 1, 1, 0, 0], [1, 2, 3, 0, 0], [1, 1, 5, 0, 0], [1, 2, 3, -1, 0]];
const jump = [[0, 0, 0, -4, 3], [0, 0, 0, -7, 3], [0, 0, 0, -4, 3], [0, 1, 0, 0, 0]];
const DANCE = [...sway, ...sway, ...spin, ...spin, ...slide, ...jump, ...jump];
export const danceStep = (beat) => DANCE[((beat % DANCE.length) + DANCE.length) % DANCE.length];

/** Notinhas subindo em volta de quem dança; x,y é o alto da cabeça. */
export function drawNotes(g, x, y, time) {
  ["#ff7fae", "#ffd84d", "#6fd3ff"].forEach((color, i) => {
    const t = (time * 0.55 + i / 3) % 1, nx = Math.round(x + [-19, 17, -12][i] + Math.sin(t * 6 + i) * 3), ny = Math.round(y + 12 - t * 24);
    g.globalAlpha = Math.min(1, 2.5 * (1 - t));
    for (const [grow, c] of [[1, INK], [0, color]]) {
      rect(g, nx - grow, ny + 5 - grow, 3 + grow * 2, 2 + grow * 2, c);
      rect(g, nx + 2 - grow, ny - grow, 1 + grow * 2, 6 + grow * 2, c);
      rect(g, nx + 2 - grow, ny - grow, 4 + grow * 2, 2 + grow * 2, c);
    }
  });
  g.globalAlpha = 1;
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

// ---------- itens ----------

/** Lata de cola zero gelada: preta e vermelha, com letreiro branco cursivo e gotinhas. */
export const COLA = sprite(22, 22, "#0d0c10", (g) => {
  const colors = { s: "#eef2f5", S: "#a9b3bd", k: "#1d1b21", h: "#4a4752", r: "#e61d2b", R: "#b3121f", w: "#ffffff", d: "#a8e4f7" };
  [
    "...sSSSSs...", "..ssssssss..", ".SSSSSSSSSS.",
    "hkkkkkkkkkkk", "hkdkkkkkkkdk", "rrrrrrrrrrrR", "rrwwwrrrrrrR", "rwrrwrrrrrrR", "rwrrrwwrwwwR", "rwrrwrwwrrwR", "rrwwrwwrwwwR",
    "rrrrrrrrrrrR", "wwwrrrrrwwwR", "hkkwwwwwkkkk", "hkkkkkkkkkkk", "hwwkwwkwkwwk", "hkwkwkkwkwwk", "hkkkkdkkkkkk", ".SSSSSSSSSS.", "..ssssssss..",
  ].forEach((row, y) => [...row].forEach((c, x) => { if (c !== ".") rect(g, x + 5, y + 1, 1, 1, colors[c]); }));
});

/** Drink raro: a taça é sempre dourada, e a cor do líquido varia. */
function drink(liquid, light) {
  return sprite(22, 22, "#7a4a08", (g) => {
    for (let i = 0; i < 7; i++) rect(g, 14 + Math.floor(i / 2), 6 - i, 2, 1, i % 2 ? "#ffffff" : "#ff7d9b"); // canudo
    for (let i = 0; i < 9; i++) {
      rect(g, 3 + i, 6 + i, 16 - i * 2, 1, "#f7c531"); // vidro dourado
      if (i < 7) rect(g, 4 + i, 6 + i, 14 - i * 2, 1, i < 2 ? light : liquid);
    }
    rect(g, 7, 9, 2, 2, "#ffffff"); rect(g, 12, 8, 2, 2, "#ffffff"); // gelo
    rect(g, 10, 14, 2, 4, "#e0a11d");
    rect(g, 6, 18, 10, 2, "#f7c531"); rect(g, 7, 18, 6, 1, "#fff3a8");
    oval(g, 4.5, 5.5, 3.5, 3.5, "#7ccf4f"); oval(g, 4.5, 5.5, 2.2, 2.2, "#e9f7a8"); // limão
  });
}
const DRINKS = [
  ["#ffb52e", "#ffe28a"], ["#ff5fa2", "#ffb0d0"], ["#2f9df0", "#9fdcff"], ["#36bf6a", "#a5efb4"], ["#ff6b3d", "#ffb48a"], ["#9a5cf0", "#d3b2ff"],
].map(([liquid, light]) => drink(liquid, light));

/** A cor sai do número do item, então todo mundo vê o mesmo drink. */
export const drinkFor = (id) => DRINKS[id % DRINKS.length];

/** Caranguejo beliscando para a esquerda, com as garras para cima. */
export const CRAB = sprite(30, 22, "#5a1a16", (g) => {
  const RED = "#ee5a3c", LIGHT = "#ff9272", DARK = "#b93a26";
  for (const [x, y] of [[8, 16], [11, 18], [20, 18], [23, 16]]) { rect(g, x, y, 2, 3, DARK); rect(g, x + (x < 15 ? -1 : 1), y + 2, 2, 1, DARK); } // patas
  oval(g, 16, 13, 8, 5.5, RED); oval(g, 15, 11, 5, 2, LIGHT);
  for (const x of [13, 18]) { rect(g, x, 5, 1, 4, DARK); rect(g, x - 1, 3, 3, 3, "#ffffff"); rect(g, x - 1, 4, 2, 2, "#1a1420"); } // olhos
  rect(g, 14, 15, 4, 1, "#7a2018");
  // garra da frente, aberta em cima da capivara, e a de trás
  rect(g, 6, 10, 4, 2, DARK); oval(g, 4.5, 7, 3.6, 4.2, RED); rect(g, 1, 5, 4, 2, "#ffffff"); g.clearRect(1, 5, 4, 2); rect(g, 4, 4, 2, 1, LIGHT);
  rect(g, 22, 10, 3, 2, DARK); oval(g, 25.5, 7, 3, 3.6, RED); g.clearRect(25, 2, 1, 4); rect(g, 26, 5, 1, 2, LIGHT);
});
/** O mesmo caranguejo vindo da esquerda, para quem está na beirada direita do mapa. */
export const CRAB_LEFT = flip(CRAB);

// ---------- cenário ----------

const LEAF_INK = "#1f4a33", ROOM_INK = "#4a2a1c";

/** Folha de coqueiro: arco que sai do topo do tronco e cai na ponta. */
function frond(g, cx, cy, dx, drop, color, dark) {
  const n = Math.abs(dx);
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = cx + Math.sign(dx) * i, y = Math.round(cy - Math.sin(t * Math.PI * 0.75) * 7 + drop * t * t);
    rect(g, x, y, 1, 2, color);
    if (i % 2) rect(g, x, y + 2, 1, Math.round(2 + 3 * (1 - t)), dark);
  }
}

/** Balcão de cozinha com gavetas; o tampo ocupa a parte de cima. */
function drawCounter(g, w) {
  rect(g, 2, 14, w - 4, 24, "#8ccab1");
  rect(g, 1, 10, w - 2, 5, "#fff0d2");
  rect(g, 1, 14, w - 2, 1, "#c9ab80");
  for (let x = 5; x < w - 12; x += 16) {
    rect(g, x, 18, 14, 17, "#6cab94"); rect(g, x + 1, 19, 12, 15, "#a4d9c4"); rect(g, x + 6, 22, 2, 2, "#8a5230");
  }
  rect(g, 2, 36, w - 4, 2, "#5f9e87");
}

const ARMCHAIR = sprite(44, 46, ROOM_INK, (g) => {
    rect(g, 7, 40, 5, 4, "#8a5230");
    rect(g, 32, 40, 5, 4, "#8a5230");
    block(g, 6, 3, 32, 28, "#5f9e87", 6);
    block(g, 9, 6, 26, 20, "#7bb8a0", 5);
    for (const [x, y] of [[15, 13], [22, 13], [28, 13], [18, 19], [25, 19]]) rect(g, x, y, 1, 1, "#4a8270");
    block(g, 9, 25, 26, 12, "#8ccab1", 2);
    rect(g, 9, 34, 26, 6, "#5f9e87");
    block(g, 3, 20, 9, 21, "#6cab94", 3);
    block(g, 32, 20, 9, 21, "#6cab94", 3);
    // manta de crochê no braço, de quadradinhos com franja, e almofada
    rect(g, 32, 20, 9, 15, "#fff6e3");
    for (const [y, c, d] of [[21, "#f3c66a", "#e88d7d"], [28, "#8fb8d6", "#f3c66a"]]) {
      rect(g, 33, y, 7, 6, c); rect(g, 34, y + 1, 5, 4, "#fff6e3"); rect(g, 35, y + 1, 3, 4, d); rect(g, 36, y + 2, 1, 2, "#fff6e3");
    }
    for (let x = 32; x < 41; x += 2) rect(g, x, 35, 1, 2, "#fff6e3");
    block(g, 14, 18, 13, 11, "#e88d7d", 2);
    rect(g, 19, 22, 3, 3, "#fff6e3");
  });

const art = {
  palm: sprite(48, 60, LEAF_INK, (g) => {
    // tronco levemente curvo, com anéis
    for (let i = 0; i < 38; i++) {
      const x = 22 + Math.round(Math.sin((i / 38) * 1.7) * 4), w = 4 + Math.floor(i / 16);
      rect(g, x - 1, 19 + i, w, 1, "#b58350"); rect(g, x + w - 3, 19 + i, 2, 1, "#8f6238");
      if (i % 5 === 0) rect(g, x - 1, 19 + i, w, 1, "#75502c");
    }
    frond(g, 23, 17, -20, 17, "#3f9a4e", "#2c7a40"); frond(g, 23, 17, 21, 17, "#3f9a4e", "#2c7a40");
    frond(g, 23, 16, -21, 7, "#57b85a", "#379048"); frond(g, 23, 16, 22, 7, "#57b85a", "#379048");
    frond(g, 23, 14, -14, -2, "#7bd36c", "#4aa653"); frond(g, 23, 14, 15, -2, "#7bd36c", "#4aa653");
    for (const [x, y] of [[20, 20], [26, 20], [23, 22]]) { oval(g, x, y, 2.6, 2.6, "#7a4b2a"); rect(g, x - 1, y - 1, 1, 1, "#b58350"); }
  }),
  // guarda-sol gigante no centro, com uma mesinha redonda em volta do cabo
  parasol: sprite(90, 110, "#5a2f26", (g) => {
    rect(g, 43, 36, 4, 66, "#f3e3c3"); rect(g, 46, 36, 1, 66, "#c9ab80");
    const colors = ["#ff6f59", "#fff6e3", "#ffc94d", "#fff6e3", "#2fb5b0", "#fff6e3", "#ff6f59", "#fff6e3"];
    for (let i = 0; i < 36; i++) {
      const half = Math.round(42 * Math.sqrt(1 - (1 - i / 36) ** 2)) + 1;
      for (let x = -half; x < half; x++) rect(g, 45 + x, 6 + i, 1, 1, colors[Math.min(7, Math.floor(((x / half + 1) / 2) * 8))]);
    }
    for (let k = 0; k < 8; k++) for (let i = 0; i < 4; i++) rect(g, 3 + k * 10.5 + i, 42 + i, Math.max(1, 10 - i * 2), 1, colors[k]); // babado
    for (let x = -38; x < 38; x++) rect(g, 45 + x, 41, 1, 1, "#d9a37a");
    rect(g, 43, 2, 4, 5, "#ffc94d");
    // mesa com coco gelado e fatia de melancia
    oval(g, 45, 90, 19, 6, "#c98a52"); oval(g, 45, 89, 18, 5, "#e5ad72");
    rect(g, 32, 95, 3, 11, "#8a5230"); rect(g, 56, 95, 3, 11, "#8a5230"); rect(g, 43, 95, 4, 13, "#a8693c");
    oval(g, 35, 84, 5, 5, "#6fae4a"); rect(g, 32, 80, 6, 2, "#fff6e3"); rect(g, 36, 75, 1, 6, "#ff7d9b");
    for (let i = 0; i < 6; i++) rect(g, 51 + i, 82 + i, 12 - i * 2, 1, "#f0524f"); rect(g, 50, 81, 14, 1, "#58b05c"); rect(g, 54, 83, 1, 1, INK); rect(g, 58, 83, 1, 1, INK);
  }),
  cabin: sprite(96, 82, "#2b1a18", (g) => {
    rect(g, 9, 36, 78, 44, "#8a5432");
    for (let y = 40; y < 80; y += 5) rect(g, 9, y, 78, 1, "#663a24");
    for (let y = 36; y < 80; y += 10) { rect(g, 9, y, 3, 5, "#a96c41"); rect(g, 84, y, 3, 5, "#663a24"); }
    for (let i = 0; i < 30; i++) {
      const w = 24 + Math.round(i * 0.8);
      rect(g, 48 - w, 11 + i, w * 2, 1, i % 6 < 4 ? "#a8443d" : "#8f3532");
    }
    // telhas
    for (let i = 3; i < 30; i += 6) {
      const w = 24 + Math.round(i * 0.8);
      for (let x = 48 - w + (i % 8 ? 2 : 5); x < 48 + w - 3; x += 7) rect(g, x, 11 + i, 1, 3, "#74282a");
    }
    for (let x = 6; x < 90; x += 9) rect(g, x, 36, 5, 2, "#74282a");
    // caixa do ar-condicionado no telhado; a hélice gira em `drawObstacle`
    rect(g, 63, 14, 3, 3, "#5d6b78"); rect(g, 76, 14, 3, 3, "#5d6b78");
    block(g, 60, 1, 22, 14, "#2b1a18", 1);
    block(g, 61, 2, 20, 12, "#eef2f3", 1); rect(g, 61, 12, 20, 2, "#c3ccd2");
    oval(g, 67.5, 7.5, 5, 5, "#5d6b78"); oval(g, 67.5, 7.5, 4, 4, "#2f3a44");
    for (let y = 4; y < 11; y += 2) rect(g, 75, y, 4, 1, "#9aa7b0");
    // base de pedra
    for (let x = 9, i = 0; x < 87; x += 8, i++) {
      rect(g, x, 74, Math.min(8, 87 - x), 6, i % 2 ? "#9a9aa8" : "#868695");
      rect(g, x + 1, 74, 5, 1, "#c3c5d0");
    }
    block(g, 40, 50, 16, 30, "#4d2d1b", 2);
    rect(g, 42, 53, 12, 27, "#a5423b");
    rect(g, 51, 66, 2, 2, "#f0b13c");
    rect(g, 44, 56, 8, 8, "#b9564c"); rect(g, 44, 67, 8, 10, "#b9564c");
    for (const x of [17, 65]) {
      rect(g, x, 51, 15, 14, "#4d2d1b");
      rect(g, x + 2, 53, 11, 10, "#ffd26b");
      rect(g, x + 2, 53, 11, 3, "#ffe9a6");
      rect(g, x + 7, 53, 1, 10, "#4d2d1b");
      rect(g, x + 2, 58, 11, 1, "#4d2d1b");
      rect(g, x - 1, 67, 17, 5, "#a8693c");
      rect(g, x - 1, 64, 17, 3, "#d9a968");
      for (let i = 0; i < 4; i++) { rect(g, x + i * 4, 64, 3, 3, "#5a9a5b"); rect(g, x + 1 + i * 4, 63, 2, 2, i % 2 ? "#f3c66a" : "#e8796f"); }
    }
  }),
  // castelo de areia com balde e pazinha
  castle: sprite(42, 42, "#8a5a2c", (g) => {
    const SAND = "#f2cf8a", MID = "#dcb068", DARK = "#b98842";
    block(g, 5, 22, 30, 17, SAND, 2);
    for (const [x, y, h] of [[3, 16, 23], [27, 16, 23], [14, 9, 26]]) {
      rect(g, x, y, 11, h, SAND); rect(g, x + 8, y, 3, h, MID);
      for (let k = 0; k < 3; k++) rect(g, x + k * 4, y - 3, 3, 3, SAND);
      rect(g, x + 4, y + 5, 2, 4, DARK);
    }
    block(g, 16, 29, 7, 10, DARK, 2);
    rect(g, 5, 37, 30, 2, MID);
    rect(g, 19, 1, 1, 7, "#fff6e3"); rect(g, 20, 1, 6, 4, "#ff6f59");
    rect(g, 33, 30, 7, 9, "#2fb5b0"); rect(g, 32, 29, 9, 2, "#8ce0da");
  }),
  // tocha de bambu; a chama é desenhada em `drawObstacle`
  torch: sprite(16, 46, "#4a3218", (g) => {
    rect(g, 7, 14, 3, 30, "#d9a95a"); rect(g, 9, 14, 1, 30, "#b07c36");
    for (const y of [20, 27, 34, 41]) rect(g, 6, y, 5, 1, "#8a5c28");
    block(g, 4, 9, 9, 7, "#b07c36", 1); rect(g, 4, 11, 9, 1, "#7a5024");
  }),
  // plaquinha da trilha, apontando para a lojinha
  sign: sprite(30, 32, "#4a2f1e", (g) => {
    rect(g, 14, 14, 3, 16, "#8a5c33");
    block(g, 5, 3, 23, 12, "#d9a95a", 1); rect(g, 6, 13, 21, 1, "#b07c36");
    for (let i = 0; i < 5; i++) rect(g, 1 + i, 9 - i, 5 - i + 1, 1 + i * 2 > 9 ? 9 : 1 + i * 2, "#d9a95a");
    const L = "#6b3f1e"; // LOJA
    rect(g, 7, 6, 1, 5, L); rect(g, 7, 10, 3, 1, L);
    rect(g, 11, 6, 3, 5, L); rect(g, 12, 7, 1, 3, "#d9a95a");
    rect(g, 17, 6, 1, 5, L); rect(g, 15, 10, 2, 1, L); rect(g, 15, 9, 1, 1, L);
    rect(g, 19, 6, 3, 1, L); rect(g, 19, 6, 1, 5, L); rect(g, 21, 6, 1, 5, L); rect(g, 19, 8, 3, 1, L);
  }),
  // boia de flamingo, balançando no mar
  flamingo: sprite(42, 42, "#8f2c58", (g) => {
    oval(g, 20, 31, 18, 7, "#ff7fae"); oval(g, 20, 29, 11, 3.5, "#2ba7c4"); oval(g, 20, 34, 15, 3, "#ff9dc1");
    rect(g, 28, 12, 5, 18, "#ff7fae"); rect(g, 28, 12, 1, 16, "#ffb3cf");
    oval(g, 30, 10, 6, 5, "#ff7fae"); rect(g, 33, 9, 2, 2, INK);
    rect(g, 36, 10, 4, 3, "#fff6e3"); rect(g, 37, 12, 3, 3, "#3a2116");
    block(g, 3, 22, 8, 8, "#ff9dc1", 2);
  }),
  flamingoFront: sprite(42, 42, "#8f2c58", (g) => {
    oval(g, 20, 31, 18, 7, "#ff7fae"); oval(g, 20, 34, 15, 3, "#ff9dc1");
    g.clearRect(0, 0, 42, 31); // só a borda da frente
  }),
  // A cama tem duas camadas: a capivara fica entre a cabeceira e a colcha.
  bedBack: sprite(50, 76, ROOM_INK, (g) => {
    block(g, 3, 3, 44, 24, "#a8693c", 5);
    block(g, 7, 7, 36, 14, "#c98a52", 3);
    rect(g, 4, 20, 42, 52, "#a8693c");
    rect(g, 6, 20, 38, 48, "#fff6e3");
    block(g, 9, 19, 32, 14, "#ffffff", 3);
    rect(g, 12, 31, 26, 1, "#e5d3bd");
  }),
  bedFront: sprite(50, 76, ROOM_INK, (g) => {
    // colcha de retalhos
    const patch = ["#e88d7d", "#f3c66a", "#8fbf8a", "#8fb8d6", "#d9a0c3"];
    rect(g, 4, 40, 42, 30, "#fff6e3");
    for (let i = 0; i < 4; i++) {
      for (let k = 0; k < 3; k++) {
        const x = 5 + i * 10, y = 43 + k * 9;
        rect(g, x, y, 10, 9, patch[(i * 2 + k * 3) % 5]);
        rect(g, x + 4, y + 4, 2, 2, "#fff6e3");
      }
    }
    for (let x = 5; x < 45; x += 4) rect(g, x, 43, 2, 1, "#fff6e3");
    block(g, 3, 67, 44, 7, "#c98a52", 2);
  }),
  bookshelf: sprite(42, 66, ROOM_INK, (g) => {
    block(g, 2, 2, 38, 62, "#a8693c", 2);
    rect(g, 3, 3, 36, 2, "#d99c62");
    const books = ["#d6655a", "#5f9e87", "#f0b95a", "#6f93bd", "#b57ba6", "#fff0d2"];
    for (const [k, y] of [[0, 8], [1, 26], [2, 44]]) {
      rect(g, 5, y, 32, 15, "#6b3f27");
      rect(g, 5, y + 15, 32, 2, "#d99c62");
      let x = 6;
      for (let i = 0; x < (k === 1 ? 24 : 34); i++) {
        const w = 3 + ((i + k) % 2), h = 10 + ((i * 3 + k) % 4);
        rect(g, x, y + 15 - h, w, h, books[(i * 2 + k) % 6]);
        rect(g, x, y + 17 - h, w, 1, "#fff0d2");
        x += w;
      }
    }
    // vasinho na prateleira do meio
    rect(g, 28, 36, 6, 5, "#d6785a");
    oval(g, 31, 33, 5, 4, "#6fae6a");
    rect(g, 30, 31, 2, 2, "#f3a6b8");
  }),
  armchair: ARMCHAIR,
  // braços e barra da frente, para a capivara ficar sentada dentro da poltrona
  armchairFront: sprite(44, 46, null, (g) => {
    g.drawImage(ARMCHAIR, 0, 0);
    g.clearRect(0, 0, 44, 19); g.clearRect(12, 0, 20, 35);
  }),
  // cesto de crochê: novelos, uma agulha só (com gancho) e um quadradinho pela metade
  yarn: sprite(30, 30, ROOM_INK, (g) => {
    const ball = (x, y, c, d) => {
      oval(g, x, y, 5, 5, c);
      rect(g, x - 3, y - 2, 6, 1, d); rect(g, x - 2, y, 6, 1, d); rect(g, x - 1, y - 4, 1, 7, d);
    };
    // agulha: cabo grosso no cesto, haste prateada e gancho na ponta
    for (let i = 0; i < 12; i++) rect(g, 14 + Math.round(i * 0.7), 14 - i, 2, 1, i < 4 ? "#b06bb8" : "#dfe8ee");
    rect(g, 23, 2, 3, 1, "#dfe8ee"); rect(g, 25, 3, 1, 2, "#dfe8ee");
    ball(8, 14, "#e88d7d", "#c46457");
    ball(18, 15, "#8fb8d6", "#6590b3");
    block(g, 3, 17, 21, 11, "#c98a52", 2);
    for (let y = 18; y < 27; y += 2) for (let x = 4 + (y % 4 ? 2 : 0); x < 23; x += 4) rect(g, x, y, 2, 1, "#8a5230");
    // quadradinho de crochê pendurado, com a borda em ondinhas e o fio solto
    rect(g, 10, 16, 11, 11, "#fff6e3");
    for (let i = 10; i < 21; i += 2) { rect(g, i, 27, 1, 1, "#fff6e3"); rect(g, 21, i + 6, 1, 1, "#fff6e3"); }
    rect(g, 11, 17, 9, 9, "#e88d7d"); rect(g, 12, 18, 7, 7, "#fff6e3");
    rect(g, 13, 19, 5, 5, "#8fbf8a"); rect(g, 14, 20, 3, 3, "#f3c66a");
    for (const [x, y] of [[13, 19], [17, 19], [13, 23], [17, 23]]) rect(g, x, y, 1, 1, "#fff6e3");
    for (const [x, y] of [[12, 17], [15, 17], [18, 17], [12, 25], [15, 25], [18, 25]]) rect(g, x, y, 1, 1, "#c46457");
  }),
  plant: sprite(28, 40, ROOM_INK, (g) => {
    for (const [x, y, rx, ry, c] of [[8, 14, 6, 5, "#5a9a5b"], [20, 13, 6, 5, "#5a9a5b"], [14, 8, 6, 6, "#7cbc6f"], [10, 20, 6, 5, "#7cbc6f"], [19, 20, 6, 5, "#6aac64"]]) {
      oval(g, x, y, rx, ry, c);
      rect(g, x - 2, y - 2, 3, 1, "#a6d98f");
    }
    rect(g, 13, 20, 2, 7, "#4b7d48");
    block(g, 6, 26, 16, 12, "#d6785a", 2);
    rect(g, 5, 25, 18, 4, "#ea9673");
    rect(g, 9, 32, 10, 1, "#fff0d2");
  }),
  nightstand: sprite(20, 38, ROOM_INK, (g) => {
    rect(g, 2, 20, 16, 15, "#a8693c");
    rect(g, 1, 18, 18, 3, "#d99c62");
    rect(g, 4, 23, 12, 5, "#6b4226");
    rect(g, 9, 25, 2, 1, "#f0b13c");
    rect(g, 9, 11, 2, 7, "#4d2d1b");
    rect(g, 6, 3, 8, 3, "#ffe9a6");
    rect(g, 5, 6, 10, 5, "#ffd26b");
  }),
  // vara de pesca encostada na parede, com o balde e um peixinho
  fishing: sprite(36, 56, ROOM_INK, (g) => {
    for (let i = 0; i < 48; i++) rect(g, 7 + Math.round(i * 0.42), 51 - i, i < 14 ? 3 : 2, 1, i < 12 ? "#d6785a" : i < 14 ? "#f3c66a" : "#c98a52");
    oval(g, 15, 36, 3.5, 3.5, "#8b93a3"); rect(g, 14, 35, 2, 2, "#dfe8ee"); // molinete
    rect(g, 28, 4, 1, 22, "#fff6e3"); // linha e boia
    rect(g, 26, 26, 5, 3, "#d6453d"); rect(g, 26, 29, 5, 2, "#ffffff");
    block(g, 21, 32, 5, 9, "#8fb8d6", 2); rect(g, 20, 31, 7, 2, "#6590b3"); rect(g, 24, 35, 1, 1, "#3a2116"); // peixe
    rect(g, 15, 40, 17, 13, "#6cab94");
    rect(g, 14, 39, 19, 3, "#a4d9c4"); rect(g, 15, 46, 17, 1, "#4f8a74"); rect(g, 16, 51, 15, 2, "#4f8a74");
  }),
  aquarium: sprite(30, 38, ROOM_INK, (g) => {
    rect(g, 4, 24, 3, 12, "#8a5230"); rect(g, 23, 24, 3, 12, "#8a5230");
    rect(g, 2, 21, 26, 4, "#d99c62"); rect(g, 2, 24, 26, 1, "#8a5230");
    block(g, 3, 4, 24, 17, "#74bfe0", 1); rect(g, 4, 6, 22, 1, "#d8f3fb");
    rect(g, 4, 18, 22, 3, "#f0d49a"); rect(g, 19, 15, 4, 3, "#b39fc8"); rect(g, 20, 13, 2, 2, "#b39fc8");
    rect(g, 3, 3, 24, 2, "#5b4a4a");
    rect(g, 5, 8, 1, 6, "#d8f3fb");
  }),
  desk: sprite(44, 50, ROOM_INK, (g) => {
    rect(g, 4, 28, 3, 19, "#8a5230"); rect(g, 36, 28, 3, 19, "#8a5230");
    rect(g, 2, 25, 40, 4, "#d99c62"); rect(g, 2, 28, 40, 1, "#8a5230");
    // gabinete embaixo da mesa
    rect(g, 9, 32, 12, 15, "#4b4f5e"); rect(g, 10, 33, 10, 1, "#6d7285");
    rect(g, 17, 36, 2, 2, "#7dff9b"); rect(g, 11, 40, 8, 1, "#31343f"); rect(g, 11, 42, 8, 1, "#31343f");
    // monitor de perfil, com a tela acesa virada para a cadeira
    rect(g, 7, 23, 11, 2, "#c9d0db"); rect(g, 11, 15, 2, 8, "#9aa2b1");
    rect(g, 12, 4, 3, 17, "#4b4f5e"); rect(g, 15, 5, 2, 15, "#8fe3ff");
    // teclado, caneca e bilhetinho
    rect(g, 22, 23, 11, 2, "#fff6e3"); rect(g, 23, 23, 9, 1, "#c9d0db");
    rect(g, 35, 20, 5, 5, "#e88d7d"); rect(g, 35, 20, 5, 1, "#6b3f27");
    rect(g, 3, 20, 4, 5, "#7cbc6f"); rect(g, 3, 22, 4, 3, "#d6785a");
  }),
  chairSeat: sprite(40, 38, ROOM_INK, (g) => {
    block(g, 9, 22, 22, 5, "#8f7fd0", 2); rect(g, 11, 22, 17, 1, "#b7abe8");
    rect(g, 18, 27, 3, 5, "#4b4f5e");
    rect(g, 11, 31, 17, 2, "#4b4f5e");
    for (const x of [10, 18, 26]) rect(g, x, 33, 3, 3, "#2f2526");
  }),
  chairBack: sprite(40, 38, ROOM_INK, (g) => {
    rect(g, 31, 18, 3, 7, "#4b4f5e"); rect(g, 27, 24, 6, 2, "#4b4f5e");
    block(g, 30, 2, 6, 18, "#8f7fd0", 2); rect(g, 31, 4, 1, 13, "#b7abe8");
  }),
  petBed: sprite(42, 26, ROOM_INK, (g) => {
    block(g, 2, 8, 38, 16, "#8fb8d6", 5);
    oval(g, 21, 14, 16, 6, "#fff6e3");
    // gatinho tigrado, enroladinho, com listras nas costas, na testa e no rabo
    const TABBY = "#b39470", STRIPE = "#4a3526";
    oval(g, 14, 13, 7, 5, TABBY);
    for (const [x, y, h] of [[13, 8, 4], [15, 8, 5], [17, 9, 5], [19, 10, 4]]) rect(g, x, y, 1, h, STRIPE);
    rect(g, 13, 15, 8, 2, TABBY); for (const x of [14, 16, 18, 20]) rect(g, x, 15, 1, 2, STRIPE);
    oval(g, 8, 11, 4.5, 4, TABBY);
    rect(g, 4, 5, 2, 3, TABBY); rect(g, 10, 5, 2, 3, TABBY); rect(g, 5, 6, 1, 1, "#f3a6b8"); rect(g, 10, 6, 1, 1, "#f3a6b8");
    rect(g, 6, 7, 1, 2, STRIPE); rect(g, 8, 7, 1, 2, STRIPE); rect(g, 4, 11, 1, 1, STRIPE); rect(g, 12, 11, 1, 1, STRIPE);
    rect(g, 5, 10, 2, 1, INK); rect(g, 9, 10, 2, 1, INK);
    rect(g, 6, 12, 4, 2, "#fff6e3"); rect(g, 7, 12, 1, 1, "#e07f70");
    // shih tzu: pelo comprido marronzinho, focinho claro e lacinho
    block(g, 23, 10, 13, 8, "#b98352", 3); rect(g, 29, 10, 5, 3, "#8a5a35");
    block(g, 22, 6, 9, 9, "#b98352", 2);
    rect(g, 20, 8, 3, 7, "#4d2d19"); rect(g, 30, 8, 3, 7, "#4d2d19"); // orelhas escuras, claras por dentro
    rect(g, 22, 10, 1, 4, "#dcb486"); rect(g, 30, 10, 1, 4, "#dcb486");
    rect(g, 24, 9, 1, 2, INK); rect(g, 28, 9, 1, 2, INK); rect(g, 25, 11, 3, 3, "#f0d9b8"); rect(g, 26, 11, 1, 1, INK);
    rect(g, 26, 13, 1, 1, "#f3a6b8"); rect(g, 24, 12, 1, 3, "#dcb486"); rect(g, 28, 12, 1, 3, "#dcb486");
    rect(g, 26, 4, 1, 2, "#b98352"); rect(g, 24, 3, 2, 2, "#e8609a"); rect(g, 27, 3, 2, 2, "#e8609a");
    // borda da frente da caminha
    block(g, 2, 17, 38, 7, "#a9cbe3", 3); rect(g, 5, 18, 32, 1, "#cfe3f1");
    rect(g, 19, 20, 4, 2, "#fff6e3"); rect(g, 20, 19, 2, 4, "#fff6e3");
  }),
  surfboard: sprite(26, 92, ROOM_INK, (g) => {
    for (let i = 0; i < 88; i++) {
      // bico fino em cima, mais larga no meio, rabeta arredondada
      const t = i / 87, half = Math.max(1, Math.round(10 * Math.sin(Math.PI * Math.min(1, 0.06 + t * 0.86)) ** 0.6));
      rect(g, 13 - half, 2 + i, half * 2, 1, "#8fd0d8");
      if (half > 3) rect(g, 13 - half + 2, 2 + i, half * 2 - 4, 1, "#fff6e3");
      if (i > 50 && i < 57) rect(g, 13 - half, 2 + i, half * 2, 1, "#e88d7d");
      if (i > 58 && i < 62) rect(g, 13 - half, 2 + i, half * 2, 1, "#f3c66a");
    }
    rect(g, 13, 6, 1, 80, "#d9b98a"); // longarina
    // flor de hibisco
    for (const [x, y] of [[13, 26], [9, 30], [17, 30], [11, 34], [16, 34]]) oval(g, x, y, 3, 3, "#e88d7d");
    rect(g, 12, 29, 3, 3, "#f3c66a");
  }),
  // garrafa verde-escura de licor de ervas: retangular, ombros largos e cervo no rótulo
  bottle: sprite(18, 34, "#0b1710", (g) => {
    rect(g, 6, 2, 6, 4, "#1c3b29"); rect(g, 6, 2, 6, 1, "#c9a24a"); rect(g, 6, 5, 6, 1, "#c9a24a");
    rect(g, 7, 6, 4, 4, "#1f5236");
    block(g, 2, 9, 14, 23, "#1f5236", 2);
    rect(g, 3, 12, 1, 18, "#4c9168"); rect(g, 8, 6, 1, 3, "#4c9168");
    // rótulo: moldura laranja, cervo com a luz entre os chifres e faixa creme
    rect(g, 3, 14, 12, 15, "#e2822c");
    rect(g, 4, 15, 10, 8, "#173a27");
    rect(g, 8, 15, 2, 2, "#fff3b0"); // luz
    rect(g, 5, 16, 1, 2, "#e8c27a"); rect(g, 12, 16, 1, 2, "#e8c27a"); rect(g, 6, 18, 2, 1, "#e8c27a"); rect(g, 10, 18, 2, 1, "#e8c27a"); rect(g, 7, 17, 1, 1, "#e8c27a"); rect(g, 10, 17, 1, 1, "#e8c27a");
    rect(g, 7, 19, 4, 2, "#c98a52"); rect(g, 8, 21, 2, 2, "#c98a52");
    rect(g, 4, 24, 10, 4, "#f3e8cc"); rect(g, 5, 25, 8, 1, "#2a2018"); rect(g, 6, 27, 6, 1, "#a9612a");
  }),
  // calopsita: corpo cinza, cara amarela, bochecha laranja e topete
  bird: sprite(18, 18, "#4a4650", (g) => {
    rect(g, 13, 12, 3, 2, "#8d8a96"); rect(g, 11, 11, 3, 2, "#8d8a96");
    oval(g, 9, 11, 4, 4, "#a9a6b2");
    rect(g, 9, 9, 3, 4, "#ffffff");
    oval(g, 6, 7, 3, 3, "#ffe27a");
    rect(g, 7, 2, 1, 3, "#ffe27a"); rect(g, 8, 3, 2, 1, "#f3c33c");
    rect(g, 5, 6, 1, 1, "#241d24");
    rect(g, 6, 8, 2, 2, "#f0803c");
    rect(g, 2, 7, 1, 2, "#8d7c70");
    rect(g, 7, 15, 1, 1, "#d98a6a"); rect(g, 10, 15, 1, 1, "#d98a6a");
  }),
  dresser: sprite(66, 54, ROOM_INK, (g) => {
    rect(g, 6, 48, 6, 4, "#8a5230"); rect(g, 54, 48, 6, 4, "#8a5230");
    block(g, 3, 20, 60, 29, "#b97a48", 2);
    rect(g, 2, 18, 62, 4, "#d99c62");
    for (const x of [6, 34]) {
      for (const y of [25, 36]) {
        rect(g, x, y, 26, 9, "#94592f"); rect(g, x + 1, y + 1, 24, 7, "#cb8f5a"); rect(g, x + 11, y + 4, 4, 2, "#f3c66a");
      }
    }
    // toca-discos com um disco tocando
    block(g, 6, 10, 28, 8, "#e88d7d", 1);
    rect(g, 7, 16, 26, 1, "#c46457");
    oval(g, 18, 11, 10, 4, "#3a2b30"); oval(g, 18, 11, 6, 2.2, "#57434a"); oval(g, 18, 11, 2.5, 1.2, "#f3c66a");
    rect(g, 30, 7, 2, 5, "#fff6e3"); rect(g, 26, 11, 5, 1, "#fff6e3");
    // vaso de flores
    rect(g, 45, 9, 9, 9, "#8fb8d6"); rect(g, 44, 9, 11, 2, "#b5d3e8");
    for (const [x, y, c] of [[43, 4, "#f3a6b8"], [48, 2, "#f3c66a"], [53, 4, "#fff6e3"]]) {
      rect(g, x + 1, y + 2, 1, 5, "#5a9a5b"); rect(g, x, y, 4, 3, c); rect(g, x + 1, y + 1, 1, 1, "#c98a52");
    }
  }),
  sink: sprite(58, 40, ROOM_INK, (g) => {
    drawCounter(g, 58);
    rect(g, 16, 9, 24, 5, "#a9bccb");
    rect(g, 18, 10, 20, 3, "#7d95a8");
    rect(g, 27, 2, 2, 8, "#dfe8ee");
    rect(g, 27, 2, 7, 2, "#dfe8ee");
    rect(g, 45, 4, 5, 7, "#8fbf8a"); rect(g, 46, 2, 3, 2, "#fff6e3");
  }),
  counter: sprite(58, 40, ROOM_INK, (g) => {
    drawCounter(g, 58);
    // potes, tábua e tigela
    for (const [x, h, c] of [[6, 9, "#d6655a"], [14, 7, "#f0b95a"], [21, 5, "#8fb8d6"]]) {
      rect(g, x, 12 - h, 6, h, c); rect(g, x, 11 - h, 6, 2, "#fff6e3");
    }
    block(g, 28, 7, 10, 5, "#fff6e3", 2);
    rect(g, 29, 6, 3, 2, "#d6655a"); rect(g, 32, 5, 3, 3, "#f0b95a"); rect(g, 35, 6, 2, 2, "#7cbc6f");
  }),
  stove: sprite(42, 44, ROOM_INK, (g) => {
    block(g, 3, 12, 36, 30, "#e88d7d", 2);
    rect(g, 3, 12, 36, 5, "#5b4a4a");
    rect(g, 6, 13, 12, 2, "#2f2526"); rect(g, 24, 13, 12, 2, "#2f2526");
    for (let x = 8; x < 36; x += 8) rect(g, x, 19, 3, 3, "#fff6e3");
    block(g, 8, 25, 26, 12, "#fff6e3", 2);
    rect(g, 11, 27, 20, 8, "#6b3f27");
    rect(g, 13, 31, 16, 3, "#ec9a4a");
    // chaleira
    block(g, 22, 4, 13, 9, "#8fbf8a", 3);
    rect(g, 34, 6, 3, 2, "#8fbf8a"); rect(g, 27, 2, 3, 2, "#5a9a5b");
  }),
  fridge: sprite(38, 64, ROOM_INK, (g) => {
    block(g, 2, 2, 34, 60, "#a9d6cf", 5);
    block(g, 4, 4, 30, 18, "#c6e8e2", 4);
    rect(g, 2, 24, 34, 2, "#7fb0a8");
    rect(g, 7, 12, 2, 8, "#fff6e3"); rect(g, 7, 30, 2, 12, "#fff6e3");
    rect(g, 18, 32, 8, 9, "#fff6e3"); rect(g, 20, 35, 4, 3, "#e88d7d");
    rect(g, 28, 30, 3, 3, "#f3c66a"); rect(g, 20, 31, 3, 2, "#d6655a");
  }),
  kitchenTable: sprite(82, 50, ROOM_INK, (g) => {
    rect(g, 8, 36, 6, 12, "#8a5230");
    rect(g, 68, 36, 6, 12, "#8a5230");
    block(g, 2, 14, 78, 28, "#fff6e3", 3);
    // toalha xadrez
    for (let x = 3; x < 79; x += 8) rect(g, x, 15, 4, 26, "#f1b3a6");
    for (let y = 17; y < 40; y += 8) for (let x = 3; x < 79; x += 8) { rect(g, x, y, 4, 4, "#e07f70"); rect(g, x + 4, y, 4, 4, "#f1b3a6"); }
    rect(g, 2, 35, 78, 1, "#d9c3a2");
    for (let x = 4; x < 78; x += 4) rect(g, x, 41, 2, 2, "#fff6e3");
    // prato com a fatia de pão
    oval(g, 25, 26, 15, 7, "#c9d8e4");
    oval(g, 25, 25, 14, 6, "#ffffff");
    block(g, 16, 11, 18, 8, "#a9642f", 3);
    rect(g, 18, 17, 14, 10, "#a9642f");
    block(g, 18, 13, 14, 5, "#f7d9a0", 2);
    rect(g, 20, 17, 10, 8, "#f7d9a0");
    rect(g, 22, 16, 2, 1, "#dcb271"); rect(g, 26, 19, 2, 1, "#dcb271"); rect(g, 22, 22, 2, 1, "#dcb271");
    // smartwatch deitado na toalha, com a tela acesa
    block(g, 40, 23, 36, 9, "#3a2116", 1);
    block(g, 41, 24, 34, 7, "#8f7fd0", 1);
    rect(g, 42, 24, 32, 1, "#b7abe8");
    for (const x of [43, 46, 69, 72]) rect(g, x, 27, 1, 1, "#5d4f9c");
    block(g, 49, 18, 18, 19, "#8b93a3", 3);
    block(g, 50, 19, 16, 17, "#15171f", 2);
    rect(g, 67, 25, 1, 4, "#c9d0db"); // coroa
    // 10:10 e a barrinha de atividade
    for (const x of [52, 60]) {
      rect(g, x, 22, 1, 5, "#ffffff");
      rect(g, x + 2, 22, 3, 5, "#ffffff"); rect(g, x + 3, 23, 1, 3, "#15171f");
    }
    rect(g, 58, 23, 1, 1, "#ffffff"); rect(g, 58, 25, 1, 1, "#ffffff");
    rect(g, 53, 30, 10, 2, "#31443a"); rect(g, 53, 30, 7, 2, "#7dff9b");
    rect(g, 53, 33, 10, 1, "#4a2f3a"); rect(g, 53, 33, 5, 1, "#ff7d9b");
  }),
  stool: sprite(20, 22, ROOM_INK, (g) => {
    rect(g, 4, 11, 3, 9, "#8a5230"); rect(g, 13, 11, 3, 9, "#8a5230");
    oval(g, 10, 8, 8, 4.5, "#c98a52");
    oval(g, 10, 7, 7, 3.5, "#8fbf8a");
  }),
  // Miniatura do Fiat 500 clássico, de lado: teto em bolha, capô curto e farol redondo
  fiat: sprite(48, 34, ROOM_INK, (g) => {
    const RED = "#dc4f45", LIGHT = "#f08a7d", DARK = "#a93a33", CHROME = "#e6edf2";
    // contorno de cima da lataria, da traseira (esquerda) até o farol
    const shape = [[3, 20], [4, 15], [6, 11], [9, 7], [13, 5], [18, 4], [23, 5], [27, 7], [30, 11], [32, 15], [36, 16], [40, 18], [43, 21]];
    const top = (x) => {
      const i = Math.max(1, shape.findIndex((p) => p[0] >= x)), [ax, ay] = shape[i - 1], [bx, by] = shape[i];
      return Math.round(ay + ((by - ay) * (x - ax)) / (bx - ax));
    };
    for (let x = 3; x <= 43; x++) {
      rect(g, x, top(x), 1, 28 - top(x), RED);
      rect(g, x, top(x), 1, 1, LIGHT);
      rect(g, x, 26, 1, 2, DARK);
    }
    for (let x = 11; x < 24; x++) rect(g, x, top(x), 1, 2, "#fff0d2"); // teto de lona
    // vidros acompanhando a curva do teto
    for (let x = 8; x < 30; x++) {
      if (x === 17 || x === 18) continue;
      const y = Math.max(8, top(x) + 3);
      if (y < 15) { rect(g, x, y, 1, 15 - y, "#cdeaf4"); rect(g, x, y, 1, 1, "#ffffff"); }
    }
    rect(g, 18, 15, 1, 11, DARK); rect(g, 30, 15, 1, 11, DARK); rect(g, 20, 18, 3, 1, CHROME); // porta e maçaneta
    rect(g, 4, 21, 37, 1, CHROME); // friso
    rect(g, 1, 24, 5, 2, CHROME); rect(g, 41, 24, 5, 2, CHROME); // para-choques
    rect(g, 4, 17, 2, 3, "#f3c66a"); // lanterna
    oval(g, 40, 20, 3, 3, CHROME); oval(g, 40, 20, 2, 2, "#fff3a8"); // farol
    for (const x of [11, 35]) {
      oval(g, x, 27, 6, 6, DARK);
      oval(g, x, 27, 5, 5, "#2f2526"); oval(g, x, 27, 3, 3, "#ffffff"); oval(g, x, 27, 1.6, 1.6, "#b9c4cc");
    }
  }),
  coffeeTable: sprite(46, 36, ROOM_INK, (g) => {
    rect(g, 8, 25, 5, 9, "#8a5230");
    rect(g, 33, 25, 5, 9, "#8a5230");
    block(g, 2, 12, 42, 14, "#c98a52", 4);
    rect(g, 5, 13, 36, 1, "#e5ad72");
    rect(g, 4, 24, 38, 3, "#8a5230");
    oval(g, 23, 18, 13, 5, "#fff6e3");
    for (let x = 12; x < 35; x += 3) rect(g, x, 22, 2, 1, "#e88d7d");
    // canecas de chocolate quente
    for (const [x, c] of [[13, "#d6655a"], [26, "#6f93bd"]]) {
      rect(g, x, 11, 7, 7, c);
      rect(g, x + 7, 12, 2, 4, c);
      rect(g, x + 1, 11, 5, 2, "#6b3f27");
      rect(g, x + 2, 10, 3, 2, "#ffffff");
    }
  }),
  puff: sprite(28, 24, ROOM_INK, (g) => {
    const base = "#e88d7d", dark = "#c46457";
    block(g, 2, 6, 24, 15, base, 5);
    rect(g, 5, 18, 18, 2, dark);
    for (const x of [7, 13, 19]) rect(g, x, 11, 1, 8, dark); // gomos
    oval(g, 14, 8, 11, 5, "#f6b3a6");
    oval(g, 14, 8, 8, 3.2, base);
    rect(g, 13, 7, 2, 2, dark); // botão
  }),
  // bebezinha sentada, de lacinho e macacão, com os pezinhos virados para a frente
  baby: sprite(21, 24, ROOM_INK, (g) => {
    const colors = {
      H: "#8a5636", h: "#b27a50", P: "#f07fa8", p: "#c2567e", S: "#f8cfae", E: "#3a2116", W: "#ffffff",
      B: "#f6a5a0", M: "#c4574f", Y: "#ffe08a", y: "#e6b955", c: "#ffffff", R: "#f07fa8", F: "#fbd9bc", T: "#f3a39a", o: "#efbd9c",
    };
    [
      "...PP.PP...........",
      "...PPpPPHHHHH......",
      "...PPpPPHHHHHHH....",
      "....HHHHHHHHHHHH...",
      "...HHhhhHHHHHHHHH..",
      "..HHHHHHHHHHHHHHH..",
      "..HHHSSHHHSSHHSHH..",
      ".SSSSSSSSSSSSSSSSS.",
      ".SSSWESSSSSSSWESSS.",
      "..SSEESSSSSSSEESS..",
      "..SSEESSSSSSSEESS..",
      "..SBBBSSMSMSSBBBS..",
      "...SBBSSSMSSSBBS...",
      "....SSSSSSSSSSS....",
      ".....cccYYYccc.....",
      "....YYYYRYRYYYY....",
      "...SYYYYRRRYYYYS...",
      "...SSoooYRYoooSS...",
      "..YYoFFFoYoFFFoYY..",
      "..YoFTFTFoFTFTFoY..",
      "..YoFFFFFoFFFFFoY..",
      "...yoFFFoyoFFFoy...",
    ].forEach((row, y) => [...row].forEach((k, x) => { if (k !== ".") rect(g, x + 1, y + 1, 1, 1, colors[k]); }));
  }),
  // banquinhos de praia: pés de bambu e almofada listrada
  seats: [["#ff6f59", "#d04f3c"], ["#2fb5b0", "#1f8a86"], ["#ffc94d", "#d79a2b"], ["#f07fa8", "#c2567e"]]
    .map(([color, dark]) => sprite(22, 22, "#4a2f1e", (g) => {
      for (const x of [4, 15]) { rect(g, x, 11, 3, 9, "#d9a95a"); rect(g, x + 2, 11, 1, 9, "#b07c36"); }
      rect(g, 9, 13, 3, 7, "#b07c36"); rect(g, 5, 16, 12, 1, "#b07c36");
      block(g, 2, 6, 18, 7, dark, 3);
      oval(g, 11, 7, 9, 4.5, color);
      for (const x of [5, 10, 15]) rect(g, x, 4 + (x === 10 ? -1 : 0), 2, x === 10 ? 8 : 6, "#fff6e3");
    })),
};

/** Quanto a boia sobe com o mar; a capivara em cima dela sobe junto. */
export const floatHop = (time) => Math.round(Math.sin(time * 1.8) * 1.4);

export function drawObstacle(g, o, time) {
  const img = o.type === "seat" ? art.seats[o.v] : art[o.type];
  const x = Math.round(o.x - img.width / 2), floats = o.type.startsWith("flamingo");
  // a calopsita dá uns pulinhos, e a boia sobe e desce com o mar
  const hop = floats ? floatHop(time) : o.type === "bird" && time % 5 < 0.6 && Math.floor(time * 6) % 2 ? 1 : 0;
  const y = o.y - img.height + 3 - hop;
  g.drawImage(img, x, y);
  if (o.type === "petBed") {
    // rabinho do shih tzu abanando de vez em quando
    const wag = time % 4 < 1.5 ? Math.floor(time * 8) % 2 : 0;
    rect(g, x + 35 + wag, y + 8, 3, 4, "#dcb486");
    rect(g, x + 35 + wag, y + 7, 2, 4, "#b98352");
    return;
  }
  if (o.type === "aquarium") return drawFish(g, x, y, time);
  if (o.type === "cabin") {
    if (Math.floor(time * 10) % 2) { rect(g, x + 64, y + 7, 7, 1, "#c3ccd2"); rect(g, x + 67, y + 4, 1, 7, "#c3ccd2"); }
    else for (let i = -2; i < 3; i++) { rect(g, x + 67 + i, y + 7 + i, 1, 1, "#c3ccd2"); rect(g, x + 67 + i, y + 7 - i, 1, 1, "#c3ccd2"); }
    return;
  }
  if (o.type !== "torch") return;
  for (const [color, half, tall] of [["#ff6f3d", 4, 10], ["#ffb03b", 3, 8], ["#fff0a0", 1, 4]]) {
    for (let i = -half; i <= half; i++) {
      const flick = Math.floor(time * 8 + i * 1.7 + o.x) % 3;
      const h = Math.max(1, Math.round(tall * (1 - Math.abs(i) / (half + 1))) + flick - 1);
      rect(g, x + 8 + i, y + 10 - h, 1, h, color);
    }
  }
}

// Céu da janela ao longo do dia: [hora, cor de cima, cor de baixo, quanto é noite].
const SKY = [
  [0, [27, 32, 74], [52, 62, 118], 1], [5, [27, 32, 74], [66, 66, 124], 1],
  [6.5, [138, 140, 206], [255, 190, 160], 0.2], [8, [126, 200, 240], [214, 241, 250], 0],
  [15.5, [110, 188, 238], [208, 238, 250], 0], [17.5, [240, 134, 108], [255, 210, 128], 0],
  [18.5, [108, 74, 142], [240, 128, 116], 0.4], [19.5, [27, 32, 74], [66, 66, 124], 1], [24, [27, 32, 74], [52, 62, 118], 1],
];

/** Janela do quarto; `hour` (0 a 24, com fração) define o céu. */
export function drawWindow(g, hour, time) {
  const jx = 362, left = jx - 13, top = 58, w = 26, h = 28;
  const k = Math.max(1, SKY.findIndex((s) => s[0] > hour)), a = SKY[k - 1], b = SKY[k];
  const t = (hour - a[0]) / (b[0] - a[0]), mix = (p, q, m) => p + (q - p) * m;
  const night = mix(a[3], b[3], t);
  block(g, jx - 16, 55, 32, 34, "#8a5230", 2);
  for (let y = 0; y < h; y += 4) {
    const m = y / (h - 4);
    const c = [0, 1, 2].map((i) => Math.round(mix(mix(a[1][i], b[1][i], t), mix(a[2][i], b[2][i], t), m)));
    rect(g, left, top + y, w, 4, `rgb(${c})`);
  }
  g.save();
  g.beginPath();
  g.rect(left, top, w, h);
  g.clip();
  if (night > 0) {
    [[4, 4], [9, 9], [3, 14], [15, 13], [22, 11], [10, 18], [20, 20], [16, 3], [6, 22]].forEach(([x, y], i) => {
      g.globalAlpha = night * (0.55 + 0.45 * Math.sin(time * 1.7 + i * 2)); // piscam devagar
      rect(g, left + x, top + y, 1, 1, "#ffffff");
    });
    g.globalAlpha = Math.max(0, night * 2 - 1);
    oval(g, left + 20, top + 6, 3.5, 3.5, "#fff6cf");
    rect(g, left + 20, top + 4, 1, 1, "#e6d79a"); rect(g, left + 18, top + 7, 2, 1, "#e6d79a");
    g.globalAlpha = 1;
  }
  if (hour > 5.8 && hour < 18.6) {
    // o sol nasce de um lado, sobe e se põe do outro
    const d = (hour - 5.8) / 12.8, low = Math.abs(d - 0.5) * 2;
    oval(g, left + 3 + d * 20, top + 5 + low ** 2 * 18, 4, 4, low > 0.75 ? "#ffb45e" : "#ffe678");
  }
  if (night < 0.5) {
    g.globalAlpha = 0.85 * (1 - night * 2);
    for (const [x, y] of [[2, 9], [17, 17]]) {
      const cx = left - 8 + ((x + time * 0.5 + 8) % (w + 12));
      rect(g, Math.round(cx), top + y, 9, 2, "#ffffff"); rect(g, Math.round(cx) + 2, top + y - 1, 5, 1, "#ffffff");
    }
  }
  g.restore();
  rect(g, jx - 1, top, 2, h, "#c98a52");
  rect(g, left, 71, w, 2, "#c98a52");
  for (const s of [-1, 1]) {
    for (let i = 0; i < 28; i++) {
      const cw = i < 16 ? 9 - Math.floor(i / 3) : 4 + Math.floor((i - 16) / 4);
      rect(g, s < 0 ? jx - 18 : jx + 18 - cw, 56 + i, cw, 1, i === 16 ? "#f3c66a" : "#e88d7d");
    }
  }
  rect(g, jx - 20, 53, 40, 3, "#d99c62");
  rect(g, jx - 14, 87, 28, 4, "#a8693c");
  for (let i = 0; i < 6; i++) { rect(g, jx - 13 + i * 5, 84, 3, 3, "#7cbc6f"); rect(g, jx - 12 + i * 5, 83, 2, 2, ["#f3a6b8", "#fff6e3", "#f3c66a"][i % 3]); }
}

/** Ar-condicionado em cima da janela, com o visor em 21 graus e um ventinho. */
export function drawAircon(g, time) {
  const x = 341, y = 31;
  block(g, x, y, 42, 15, ROOM_INK, 2);
  block(g, x + 1, y + 1, 40, 13, "#f4f7f8", 2);
  rect(g, x + 3, y + 2, 36, 1, "#ffffff");
  rect(g, x + 3, y + 9, 36, 3, "#5d6b78"); // saída de ar
  rect(g, x + 3, y + 9 + (Math.floor(time * 1.5) % 2), 36, 1, "#c3d0d8"); // aleta
  rect(g, x + 28, y + 3, 10, 5, "#24323a");
  for (const [dx, dy, w] of [[29, 3, 3], [31, 4, 1], [29, 5, 3], [29, 6, 1], [29, 7, 3], [35, 3, 1], [35, 4, 1], [35, 5, 1], [35, 6, 1], [35, 7, 1]]) {
    rect(g, x + dx, y + dy, w, 1, "#8dffcf");
  }
  for (let i = 0; i < 4; i++) {
    const t = (time * 0.7 + i / 4) % 1;
    g.globalAlpha = 0.75 * (1 - t);
    rect(g, x + 5 + i * 9 + Math.round(Math.sin(t * 6 + i) * 1.5), y + 15 + Math.round(t * 9), 1, 3, "#8fc4e0");
  }
  g.globalAlpha = 1;
}

/** Moldura da parede; vazia, mostra um "+" convidando a pôr uma foto. */
export function drawFrame(g, { x, y, w, h }, i, filled) {
  const [light, dark] = [["#d99c62", "#8a5230"], ["#f3c66a", "#b9812f"], ["#8ccab1", "#4f8a74"], ["#e8a08f", "#a85a4d"]][(i * 3) % 4];
  rect(g, x + 1, y + 2, w, h, "#c9a97c");
  rect(g, x, y, w, h, dark);
  rect(g, x, y, w - 1, h - 1, light);
  rect(g, x + 2, y + 2, w - 4, h - 4, dark);
  rect(g, x + 3, y + 3, w - 6, h - 6, "#fff6e3");
  if (filled) return;
  const cx = x + Math.floor(w / 2), cy = y + Math.floor(h / 2);
  rect(g, cx - 3, cy - 1, 6, 2, "#d9c3a2");
  rect(g, cx - 1, cy - 3, 2, 6, "#d9c3a2");
}

/** Dois peixinhos, uma alga e uma bolha; x,y é o canto do desenho do aquário. */
function drawFish(g, x, y, time) {
  for (let i = 0; i < 6; i++) rect(g, x + 9 + Math.round(Math.sin(time * 1.5 + i * 0.7) * 0.7), y + 17 - i, 1, 1, "#4c9a5f");
  for (const [color, row, speed, shift] of [["#ff9a3d", 9, 0.45, 0], ["#ffe06b", 13, 0.33, 2.2]]) {
    const a = time * speed + shift, right = Math.cos(a) > 0, fx = x + 15 + Math.round(Math.sin(a) * 7);
    rect(g, fx - 1, y + row, 3, 2, color);
    rect(g, right ? fx - 2 : fx + 2, y + row - 1, 1, 3, color);
  }
  rect(g, x + 13, y + 16 - Math.round(((time * 0.4) % 1) * 9), 1, 1, "#e6f8fd");
}

/** Quarto da casinha: papel de parede, piso, janela e tapetes, desenhados uma vez só. */
export function makeHouse() {
  const c = canvas(WORLD.w, WORLD.h);
  const g = c.getContext("2d");
  const x0 = 88, x1 = 552, top = 16, floor = 118, y1 = 312, w = x1 - x0;
  rect(g, 0, 0, WORLD.w, WORLD.h, "#1f1519");
  block(g, x0 - 10, top - 10, w + 20, y1 - top + 20, "#6b3f27", 4);
  block(g, x0 - 8, top - 8, w + 16, y1 - top + 16, "#a8693c", 3);
  rect(g, x0 - 6, top - 7, w + 12, 2, "#d99c62");
  rect(g, x0 - 3, top - 3, w + 6, y1 - top + 6, "#5a3422");

  // papel de parede listrado com florzinhas; lambri de madeira embaixo
  rect(g, x0, top, w, floor - top, "#f2dfb6");
  for (let x = x0, i = 0; x < x1; x += 16, i++) {
    rect(g, x, top, 8, 94 - top, "#e9cfa0");
    for (let y = top + 8 + (i % 2) * 8; y < 94; y += 16) {
      rect(g, x + 11, y, 3, 1, "#e08f7e");
      rect(g, x + 12, y - 1, 1, 3, "#e08f7e");
      rect(g, x + 12, y + 2, 1, 2, "#8fae76");
    }
  }
  rect(g, x0, top, w, 4, "#c98a52");
  rect(g, x0, top + 4, w, 1, "#8a5230");
  rect(g, x0, 94, w, 3, "#d99c62");
  rect(g, x0, 97, w, floor - 97, "#b97a48");
  for (let x = x0; x < x1; x += 10) { rect(g, x, 98, 1, 16, "#94592f"); rect(g, x + 1, 98, 1, 16, "#cb8f5a"); }
  rect(g, x0, floor - 4, w, 4, "#8a5230");

  // piso de tábuas azul-acinzentadas: os itens precisam se destacar
  const rnd = seeded(77), planks = ["#a9b9c9", "#a1b2c3", "#b2c1cf"];
  for (let y = floor, i = 0; y < y1; y += 12, i++) {
    for (let x = x0 - Math.floor(rnd() * 40); x < x1;) {
      const len = 44 + Math.floor(rnd() * 34), a = Math.max(x, x0), b = Math.min(x + len, x1), h = Math.min(12, y1 - y);
      if (b > a) {
        rect(g, a, y, b - a, h, planks[Math.floor(rnd() * 3)]);
        rect(g, a, y, b - a, 1, "#c3d0db");
        rect(g, a, y + h - 1, b - a, 1, "#8799ab");
        rect(g, b - 1, y, 1, h, "#8799ab");
        if (b - a > 26) {
          rect(g, a + 6, y + 4 + Math.floor(rnd() * 4), 10, 1, "#94a6b8");
          rect(g, a + 2, y + 5, 1, 1, "#75889b");
          rect(g, b - 4, y + 5, 1, 1, "#75889b");
        }
      }
      x += len;
    }
  }
  rect(g, x0, floor, w, 3, "#74879a");

  // ladrilhos da cozinha
  for (let y = floor + 3; y < y1; y += 12) {
    for (let x = 344; x < x1; x += 13) {
      const odd = (((x - 344) / 13) + ((y - floor - 3) / 12)) % 2;
      rect(g, x, y, 13, Math.min(12, y1 - y), odd ? "#a9c9c0" : "#d5e4e2");
      rect(g, x, y, 13, 1, odd ? "#bdd8d0" : "#e6f0ee");
      rect(g, x + 12, y, 1, Math.min(12, y1 - y), "#93b0a9");
    }
  }
  rect(g, 342, floor + 3, 3, y1 - floor - 3, "#74879a");

  // bandeirinhas
  const flags = ["#e88d7d", "#f3c66a", "#8fbf8a", "#8fb8d6"];
  for (let x = x0, i = 0; x < x1; x += 16, i++) {
    rect(g, x, top + 6, 16, 1, "#fff6e3");
    for (let k = 0; k < 5; k++) rect(g, x + 3 + k, top + 7 + k, 10 - k * 2, 1, flags[i % 4]);
  }

  // tapete redondo de crochê
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    oval(g, 258 + Math.cos(a) * 62, 214 + Math.sin(a) * 32, 5, 3, "#fff0d2");
  }
  for (const [rx, ry, color] of [[62, 32, "#fff0d2"], [56, 28, "#e88d7d"], [48, 24, "#fff0d2"], [42, 21, "#8fbf8a"], [32, 16, "#fff0d2"], [26, 13, "#f3c66a"], [14, 7, "#e88d7d"]]) {
    oval(g, 258, 214, rx, ry, color);
  }

  // saída: vão claro e capacho com setinha
  rect(g, 302, y1, 36, 10, "#f2d9a2");
  rect(g, 299, y1, 3, 10, "#d99c62");
  rect(g, 338, y1, 3, 10, "#d99c62");
  block(g, 302, 297, 36, 14, "#5f9e87", 2);
  block(g, 304, 299, 32, 10, "#8ccab1", 1);
  for (let i = 0; i < 5; i++) rect(g, 315 + i, 302 + i, 10 - i * 2, 1, "#fff6e3");

  for (const o of HOUSE_OBSTACLES) {
    if (o.z !== undefined && o.type !== "armchair") continue; // camadas de trás e enfeites não tocam o chão
    const half = o.rw ? o.rw / 2 + 5 : o.w / 2;
    oval(g, o.x + 1, o.y, half, 4, "#74879a");
  }
  return c;
}

/** Chão de areia, com trilhas, mar e conchas: desenhado uma vez só. */
export function makeGround() {
  const c = canvas(WORLD.w, WORLD.h);
  const g = c.getContext("2d");
  const rnd = seeded(2512);
  rect(g, 0, 0, WORLD.w, WORLD.h, "#f2d9a2");
  for (let i = 0; i < 70; i++) {
    const x = rnd() * WORLD.w, y = rnd() * WORLD.h, r = 14 + rnd() * 30;
    oval(g, x, y, r, r * 0.45, rnd() < 0.5 ? "#f7e2b2" : "#edd096");
  }

  // trilhas de areia pisada até o guarda-sol
  const trail = (x0, y0, x1, y1) => {
    const n = Math.hypot(x1 - x0, y1 - y0) / 5;
    for (let i = 0; i <= n; i++) {
      const t = i / n, wob = Math.sin(t * 9) * 4;
      oval(g, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t + wob, 15 + rnd() * 3, 9 + rnd() * 2, "#e4c384");
    }
    for (let i = 2; i < n; i += 3) { // pegadas
      const t = i / n, side = i % 2 ? 3 : -3;
      rect(g, Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t + Math.sin(t * 9) * 4) + side, 3, 2, "#d1ac68");
    }
  };
  trail(118, 126, 320, 212);
  trail(-10, 262, 320, 214);
  trail(320, 212, 650, 150);
  trail(320, 212, 330, 370);
  oval(g, 320, 212, 88, 44, "#e4c384");
  oval(g, 320, 212, 80, 38, "#ebcd92");

  // mar: areia molhada, raso, meio e fundo
  for (const [grow, color] of [[16, "#dcb87a"], [8, "#c9a267"], [0, "#a8ece0"], [-14, "#6fd8d8"], [-38, "#43c0d1"], [-74, "#2ba7c4"]]) {
    for (let y = 220; y < WORLD.h; y++) {
      const s = shore(y, grow);
      if (s) rect(g, s[0], y, s[1] - s[0], 1, color);
    }
  }

  // conchas, estrelas-do-mar, capim de praia e grãos na areia
  for (let i = 0; i < 90; i++) {
    const x = Math.round(rnd() * WORLD.w), y = Math.round(24 + rnd() * (WORLD.h - 28)), s = shore(y, 18);
    if ((s && x > s[0]) || Math.hypot((x - 320) / 95, (y - 212) / 50) < 1) continue;
    if (i % 9 === 0) { rect(g, x + 2, y, 1, 5, "#ff8f6b"); rect(g, x, y + 2, 5, 1, "#ff8f6b"); rect(g, x + 1, y + 1, 3, 3, "#ff8f6b"); rect(g, x + 2, y + 2, 1, 1, "#ffc2a6"); }
    else if (i % 9 === 4) { rect(g, x, y + 1, 4, 2, "#fff6e3"); rect(g, x + 1, y, 2, 1, "#fff6e3"); rect(g, x + 1, y + 1, 1, 2, "#f1b3a6"); }
    else if (i % 5 === 0) { rect(g, x, y, 1, 3, "#8fae4e"); rect(g, x + 2, y - 2, 1, 5, "#7a9a3f"); rect(g, x + 4, y, 1, 3, "#8fae4e"); }
    else rect(g, x, y, i % 3 ? 1 : 2, 1, i % 2 ? "#fff3cf" : "#d1ac68");
  }

  for (const o of OBSTACLES) {
    if (o.type === "flamingoFront") continue;
    if (inSea(o.x, o.y)) { oval(g, o.x, o.y, o.w / 2 + 2, 5, "#2b9fbb"); continue; }
    const w = o.rw ? o.rw / 2 + 8 : o.type === "parasol" ? 42 : o.w / 2 + 1;
    oval(g, o.x + 2, o.y, w, Math.max(4, w * 0.26), "#d3ae6a");
  }

  // cerca nas bordas de cima e de baixo
  for (let x = 4; x < WORLD.w; x += 20) {
    rect(g, x + 4, 13, 16, 3, "#7a4e33");
    rect(g, x, 6, 5, 16, "#8f5f3e");
    rect(g, x + 4, 7, 1, 15, "#5f3b27");
    rect(g, x, 5, 5, 1, "#b07c55");
  }
  return c;
}

/** Espuma que vai e volta na margem e brilhos na água. */
export function drawSea(g, time) {
  for (let y = 232; y < WORLD.h; y++) {
    const s = shore(y, Math.sin(time * 1.1) * 3 - 1);
    if (!s) continue;
    rect(g, s[0] - 1, y, 3, 1, "#ffffff");
    if (s[1] < WORLD.w) rect(g, s[1] - 2, y, 3, 1, "#ffffff");
    const t = shore(y, -18 + Math.sin(time * 0.9 + 1) * 4);
    if (t && Math.sin(y / 5 + time) > 0) rect(g, t[0], y, 2, 1, "#c9f5ee");
  }
  for (let i = 0; i < 16; i++) {
    const x = 470 + ((i * 47) % 165), y = 262 + ((i * 29) % 92);
    if (inSea(x, y) && Math.sin(time * 2 + i * 1.7) > 0.2) rect(g, Math.round(x + Math.sin(time + i) * 2), y, i % 3 ? 4 : 6, 1, "#b9f0f2");
  }
}

export const STALL = { w: 240, h: 126 };

/** Close da barraquinha: a Godvara atrás do balcão e, na frente, a capivara de quem compra. */
export function drawStall(g, time, art) {
  const { w, h } = STALL;
  g.imageSmoothingEnabled = false;
  rect(g, 0, 0, w, h, "#8fd3e8"); rect(g, 0, 58, w, 10, "#43c0d1"); rect(g, 0, 58, w, 1, "#b9f0f2");
  rect(g, 0, 68, w, h - 68, "#f2d9a2");
  for (let i = 0; i < 40; i++) rect(g, (i * 67) % w, 72 + ((i * 31) % 52), 2, 1, i % 2 ? "#e4c384" : "#fff3cf");
  for (const x of [30, 206]) rect(g, x, 18, 5, 90, "#a8693c"), rect(g, x + 4, 18, 1, 90, "#7a4a28");
  rect(g, 35, 26, 171, 62, "#7a4a28");
  for (let y = 26; y < 88; y += 8) rect(g, 35, y, 171, 1, "#8f5a33");
  // prateleiras com as mercadorias
  rect(g, 37, 45, 44, 3, "#d99c62"); rect(g, 159, 45, 44, 3, "#d99c62"); rect(g, 170, 72, 33, 3, "#d99c62");
  [["laranja", 27, 34], ["coroa", 46, 34], ["melancia", 150, 33], ["patinho", 171, 33], ["snorkel", 164, 49]].forEach(([id, x, y]) => g.drawImage(itemArt2(id), x, y));
  // a capivara deus cuida do caixa: brilha e flutua de leve
  g.globalAlpha = 0.7; g.drawImage(GLOW, 60, 6, 120, 120); g.globalAlpha = 1;
  g.drawImage(GODVARA, 0, 0, 56, 36, 64, 27 + Math.round(Math.sin(time * 1.6)), 112, 72);
  // balcão
  rect(g, 26, 84, 188, 6, "#e5ad72"); rect(g, 26, 89, 188, 2, "#a8693c"); rect(g, 30, 91, 180, 20, "#c98a52");
  for (let x = 30; x < 210; x += 15) rect(g, x, 91, 1, 20, "#a8693c");
  // toldo listrado
  for (let i = 0; i < 12; i++) {
    const x = 22 + i * 16.4, c = i % 2 ? "#fff6e3" : "#ff6f59";
    rect(g, Math.round(x), 8, 17, 15, c); oval(g, Math.round(x) + 8.2, 23, 8.2, 5, c);
  }
  rect(g, 22, 6, 197, 3, "#c4503d");
  g.drawImage(art, 0, 0, 40, 40, 0, 49, 80, 80);
}
const itemCache = new Map();
function itemArt2(id) {
  if (!itemCache.has(id)) itemCache.set(id, itemArt(id));
  return itemCache.get(id);
}

/** Luz quente suave usada nas tochas, nas janelas e no ouro. */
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

/** Pontos de luz fixos de uma sala: [x, y, raio]. */
const lightsOf = (obstacles) => obstacles.flatMap((o) => {
  if (o.type === "torch") return [[o.x, o.y - 36, 40]];
  if (o.type === "cabin") return [[o.x - 24, o.y - 20, 34], [o.x + 24, o.y - 20, 34]];
  if (o.type === "desk") return [[o.x + 8, o.y - 32, 30]];
  if (o.type === "nightstand") return [[o.x, o.y - 28, 60]];
  return [];
});
export const LIGHTS = lightsOf(OBSTACLES);
export const HOUSE_LIGHTS = lightsOf(HOUSE_OBSTACLES);
