// Regras usadas tanto pelo servidor quanto pelo navegador. O navegador simula
// a própria capivara com a mesma função `step`, então o movimento é imediato e
// ainda assim bate com o resultado oficial do servidor.

export const WORLD = { w: 640, h: 360 };
export const TICK = 1 / 30; // segundos por passo de simulação
export const SPEED = 115; // unidades por segundo
export const PLAYER_R = 7;
export const PICK_R = 15;

export const SPAWN_MS = 5000;
export const GOLD_CHANCE = 0.05;
export const POINTS = 1;
export const GOLD_POINTS = 10;

export const BITE_R = 30; // folga para o atraso com que cada um vê os outros
export const BITE_WAIT_MS = 15_000; // recarga de quem morde, acertando ou não
export const STUN_MS = 1200; // tempo que a capivara mordida fica parada
export const SAFE_MS = 6000; // proteção depois de se soltar
export const JOIN_SAFE_MS = 5000; // proteção de quem acabou de entrar

// Surpresa: morder o boneco de neve às vezes solta um panetone.
export const SNOW_CHANCE = 0.1;
export const SNOW_WAIT_MS = 30 * 60_000; // depois de soltar um, descansa para a sala toda

export const NAME_MAX = 14;
export const CHAT_MAX = 80;
export const GOD_MAX = 200;

const BOUNDS = { x0: 16, x1: WORLD.w - 16, y0: 40, y1: WORLD.h - 6 };

// x,y é o ponto onde o objeto toca o chão. `r` (círculo) ou `rw`/`rh`
// (retângulo) é a área sólida; `w`/`h` é o tamanho do desenho, que pode
// esconder o que está atrás.
const pine = (x, y) => ({ type: "pine", x, y, r: 7, w: 34, h: 48 });
const lamp = (x, y) => ({ type: "lamp", x, y, r: 3, w: 12, h: 42 });
const gift = (x, y, v) => ({ type: "gift", v, x, y, r: 7, w: 18, h: 18 });

export const OBSTACLES = [
  { type: "tree", x: 320, y: 206, r: 15, w: 76, h: 108 },
  { type: "cabin", x: 118, y: 112, rw: 78, rh: 26, w: 92, h: 78 },
  { type: "snowman", x: 214, y: 292, r: 8, w: 24, h: 34 },
  pine(34, 74), pine(212, 66), pine(420, 62), pine(600, 78), pine(560, 58),
  pine(36, 214), pine(66, 318), pine(34, 336), pine(396, 330),
  pine(604, 226), pine(570, 337), pine(606, 328),
  lamp(238, 158), lamp(404, 158), lamp(238, 250), lamp(404, 250),
  gift(288, 214, 0), gift(352, 216, 1), gift(338, 226, 2),
];

export const SNOWMAN = OBSTACLES.find((o) => o.type === "snowman");

const SOLID_PASSES = [...OBSTACLES, ...OBSTACLES];

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Limita a direção recebida a um vetor de comprimento máximo 1. */
export function cleanDir(dx, dy) {
  dx = Number.isFinite(dx) ? dx : 0;
  dy = Number.isFinite(dy) ? dy : 0;
  const len = Math.hypot(dx, dy);
  return len > 1 ? [dx / len, dy / len] : [dx, dy];
}

/** Avança `p` ({x, y}) um TICK na direção dada, resolvendo colisões. */
export function step(p, dx, dy) {
  if (!dx && !dy) return;
  p.x += dx * SPEED * TICK;
  p.y += dy * SPEED * TICK;
  // Duas passadas: num canto, sair de um objeto pode empurrar para dentro de outro.
  for (const o of SOLID_PASSES) {
    // Ponto sólido mais próximo: o centro do círculo ou a borda do retângulo.
    const nx = o.rw ? clamp(p.x, o.x - o.rw / 2, o.x + o.rw / 2) : o.x;
    const ny = o.rw ? clamp(p.y, o.y - o.rh, o.y) : o.y;
    const min = PLAYER_R + (o.r || 0);
    const ex = p.x - nx, ey = p.y - ny;
    const d = Math.hypot(ex, ey);
    if (d >= min) continue;
    if (d < 0.001) { p.y = ny + min; continue; }
    p.x = nx + (ex / d) * min;
    p.y = ny + (ey / d) * min;
  }
  p.x = clamp(p.x, BOUNDS.x0, BOUNDS.x1);
  p.y = clamp(p.y, BOUNDS.y0, BOUNDS.y1);
}

/** Sorteia um ponto alcançável e que não fique escondido atrás de um objeto. */
export function freeSpot(random = Math.random) {
  for (;;) {
    const x = BOUNDS.x0 + 6 + random() * (BOUNDS.x1 - BOUNDS.x0 - 12);
    const y = BOUNDS.y0 + random() * (BOUNDS.y1 - BOUNDS.y0 - 6);
    const blocked = OBSTACLES.some((o) =>
      Math.abs(x - o.x) < o.w / 2 + 12 && y > o.y - o.h - 4 && y < o.y + 20);
    if (!blocked) return { x: Math.round(x), y: Math.round(y) };
  }
}

/** Normaliza um texto digitado; devolve "" se não sobrar nada utilizável. */
function cleanText(raw, max) {
  const s = String(raw ?? "").normalize("NFC").replace(/[\p{C}\p{Z}\s]+/gu, " ").trim();
  return [...s].slice(0, max).join("").trim();
}

export const cleanName = (raw) => cleanText(raw, NAME_MAX);
export const cleanChat = (raw) => cleanText(raw, CHAT_MAX);
export const cleanGod = (raw) => cleanText(raw, GOD_MAX);

export const nameKey = (name) => name.toLocaleLowerCase("pt-BR");
