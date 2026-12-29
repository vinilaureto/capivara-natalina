// Regras usadas tanto pelo servidor quanto pelo navegador. O navegador simula
// a própria capivara com a mesma função `step`, então o movimento é imediato e
// ainda assim bate com o resultado oficial do servidor.

export const WORLD = { w: 640, h: 360 };
export const TICK = 1 / 30; // segundos por passo de simulação
export const SPEED = 115; // unidades por segundo
export const PLAYER_R = 7;
export const PICK_R = 15;

export const SPAWN_MS = 5000;
export const HOUSE_SPAWN_MS = 10000; // no quarto cai menos do que lá fora
export const GOLD_CHANCE = 0.05;
export const POINTS = 1;
export const GOLD_POINTS = 10;

// Quem fica CRAB_MS seguidos no mar leva um beliscão do caranguejo: perde pontos e fica preso.
// É surpresa: o jogo não avisa antes.
export const CRAB_MS = 5_000;
export const STUCK_MS = 10_000;
export const CRAB_POINTS = 1;

// Mordida entre capivaras.
export const BITE_R = 30; // folga para o atraso com que cada um vê os outros
export const BITE_WAIT_MS = 15_000; // recarga de quem morde, acertando ou não
export const STUN_MS = 1200; // tempo que a capivara mordida fica parada
export const SAFE_MS = 6000; // proteção depois de se soltar
export const JOIN_SAFE_MS = 5000; // proteção de quem acabou de entrar

// Surpresa: morder o boneco de neve às vezes solta um panetone.
export const SNOW_CHANCE = 0.1;
export const SNOW_WAIT_MS = 30 * 60_000; // depois de soltar um, descansa para a sala toda

// Lojinha. A cor do colar é grátis; o resto custa pontos. `slot` é o lugar do
// corpo: cada um leva um acessório por vez. O id fica salvo: não renomeie.
export const COLOR_COUNT = 8;
export const SLOTS = ["head", "face", "back"];
export const SHOP_ITEMS = {
  semchapeu: { slot: "head", name: "Sem chapéu", price: 0 },
  flor: { slot: "head", name: "Florzinha", price: 5 },
  laranja: { slot: "head", name: "Laranja", price: 10 },
  melancia: { slot: "head", name: "Chapéu de melancia", price: 20 },
  patinho: { slot: "head", name: "Boia de patinho", price: 25 },
  passarinho: { slot: "head", name: "Passarinho", price: 30 },
  coroa: { slot: "head", name: "Coroa", price: 10, gold: true }, // paga com drinks de ouro
  bigode: { slot: "face", name: "Bigode", price: 10 },
  oculos: { slot: "face", name: "Óculos escuros", price: 15 },
  snorkel: { slot: "face", name: "Snorkel", price: 20 },
  capa: { slot: "back", name: "Capa de herói", price: 40 },
  asas: { slot: "back", name: "Asas da Godvara", price: 60 },
};

export const NAME_MAX = 14;
export const CHAT_MAX = 80;
export const GOD_MAX = 200;
export const NOTICE_MAX = 200;

const BOUNDS = { x0: 16, x1: WORLD.w - 16, y0: 40, y1: WORLD.h - 6 };

// x,y é o ponto onde o objeto toca o chão. `r` (círculo) ou `rw`/`rh`
// (retângulo) é a área sólida; `w`/`h` é o tamanho do desenho, que pode
// esconder o que está atrás.
const palm = (x, y) => ({ type: "palm", x, y, r: 6, w: 38, h: 54 });
const torch = (x, y) => ({ type: "torch", x, y, r: 3, w: 12, h: 42 });
const seat = (x, y, v) => ({ type: "seat", v, x, y, r: 6, w: 18, h: 18 });

// A casinha fica em todos os temas (Natal, verão...): é por ela que se entra no
// quarto. Pode mudar o desenho e o canto do mapa, mas não a remova: a porta e os
// nomes de quem está dentro (`insideNames`, em game.js) acompanham a posição dela.
export const CABIN = { type: "cabin", x: 118, y: 112, rw: 78, rh: 26, w: 92, h: 78 };

// Boia de flamingo: quem para nela sobe e fica a salvo do caranguejo.
export const FLOAT = { x: 540, y: 322 };

export const OBSTACLES = [
  { type: "parasol", x: 320, y: 206, r: 15, w: 84, h: 104 },
  CABIN,
  { type: "castle", x: 214, y: 292, r: 11, w: 36, h: 36 },
  palm(34, 74), palm(212, 66), palm(420, 62), palm(600, 78), palm(556, 62),
  palm(36, 214), palm(66, 318), palm(34, 336), palm(376, 330), palm(608, 212),
  { type: "sign", x: 28, y: 238, r: 3, w: 26, h: 28 },
  // Boia no mar, em duas camadas: a capivara fica entre elas. Não é sólida.
  { type: "flamingo", ...FLOAT, z: FLOAT.y, w: 34, h: 36, soft: true },
  { type: "flamingoFront", ...FLOAT, z: FLOAT.y + 0.2, w: 34, h: 36, soft: true },
  torch(238, 158), torch(404, 158), torch(238, 250), torch(404, 250),
  // banquinhos em volta da mesa do guarda-sol
  seat(276, 207, 0), seat(364, 207, 1), seat(295, 236, 2), seat(345, 236, 3),
];

// Pode não existir em outro tema; sem ele, só não há surpresa.
export const SNOWMAN = OBSTACLES.find((o) => o.type === "snowman");

// Quarto dentro da casinha. É o mesmo em todos os temas: nada de enfeite de época.
// Apertado de propósito, para ser mais difícil pegar os itens. Usa as mesmas
// coordenadas da tela, em outra sala. `soft` marca o que não é sólido: a capivara
// passa por trás e se esconde. `z` muda só a ordem do desenho (a cabeceira fica
// sempre atrás dela, e o lençol na frente).
const HOUSE_BOUNDS = { x0: 98, x1: 542, y0: 128, y1: 304 };
const plant = (x, y, soft) => ({ type: "plant", x, y, r: 6, w: 24, h: 36, soft });
const stool = (x, y) => ({ type: "stool", x, y, r: 5, w: 16, h: 18 });
// Poltrona ao lado do cesto: quem para nela senta e faz crochê.
export const SOFA = { x: 196, y: 208 };
export const CHAIR = { x: 146, y: 297 };
export const HOUSE_OBSTACLES = [
  { type: "bedBack", x: 122, y: 198, z: 0, w: 46, h: 72, soft: true },
  { type: "bedFront", x: 122, y: 198, rw: 42, rh: 7, w: 46, h: 72 },
  { type: "nightstand", x: 160, y: 138, rw: 14, rh: 18, w: 18, h: 34 },
  { type: "fishing", x: 190, y: 137, r: 6, w: 30, h: 50 },
  { type: "dresser", x: 240, y: 134, rw: 56, rh: 16, w: 62, h: 50 },
  { type: "bookshelf", x: 302, y: 134, rw: 34, rh: 14, w: 38, h: 62 },
  { type: "sink", x: 362, y: 136, rw: 50, rh: 18, w: 54, h: 36 },
  { type: "stove", x: 407, y: 136, rw: 34, rh: 18, w: 38, h: 40 },
  { type: "counter", x: 452, y: 136, rw: 50, rh: 18, w: 54, h: 36 },
  { type: "fridge", x: 497, y: 136, rw: 32, rh: 18, w: 34, h: 60 },
  { type: "surfboard", x: 530, y: 134, rw: 18, rh: 14, w: 22, h: 88 },
  stool(508, 170),
  // em cima da bancada e da geladeira: só enfeite, desenhado depois delas
  { type: "bottle", x: 470, y: 111, z: 137, w: 14, h: 30, soft: true },
  { type: "bird", x: 507, y: 76, z: 137, w: 14, h: 14, soft: true },
  { type: "kitchenTable", x: 434, y: 224, rw: 72, rh: 24, w: 78, h: 46 },
  stool(384, 206), stool(484, 222), stool(434, 240),
  // caminha do gato e do shih tzu, entre a sala e a cozinha
  { type: "petBed", x: 334, y: 208, rw: 32, rh: 10, w: 38, h: 22 },
  { type: "coffeeTable", x: 262, y: 224, rw: 36, rh: 14, w: 42, h: 32 },
  { type: "armchair", ...SOFA, z: 188, w: 40, h: 42, soft: true },
  { type: "armchairFront", ...SOFA, z: SOFA.y + 0.2, w: 40, h: 42, soft: true },
  { type: "yarn", x: 230, y: 181, r: 6, w: 26, h: 26, soft: true },
  { type: "puff", x: 206, y: 268, r: 8, w: 24, h: 20 },
  { type: "baby", x: 262, y: 281, r: 6, w: 20, h: 22 },
  { type: "fiat", x: 516, y: 297, rw: 36, rh: 9, w: 44, h: 31 },
  plant(150, 256), plant(468, 300, true),
  { type: "aquarium", x: 112, y: 236, rw: 22, rh: 10, w: 26, h: 34 },
  // Home office, visto de lado. A cadeira não é sólida: quem para nela senta
  // entre o assento e o encosto, de frente para o computador.
  { type: "desk", x: 116, y: 292, rw: 34, rh: 12, w: 38, h: 44 },
  { type: "chairSeat", ...CHAIR, z: 285, w: 34, h: 34, soft: true },
  { type: "chairBack", ...CHAIR, z: 299, w: 34, h: 34, soft: true },
];

// Molduras na parede do quarto: canto de cima e tamanho por fora. O número da
// moldura é a posição nesta lista e identifica a foto salva: só acrescente no fim.
export const FRAME_EDGE = 3;
export const FRAMES = [
  [94, 30, 50, 62], [150, 36, 58, 44], [215, 29, 50, 48],
  [273, 29, 62, 39], [387, 30, 44, 62], [438, 29, 72, 43],
].map(([x, y, w, h]) => ({ x, y, w, h }));
export const PHOTO_MAX_BYTES = 200_000;

export const OUTSIDE = 0, HOUSE = 1;
// `passes` repete a lista: num canto, sair de um objeto pode empurrar para dentro de outro.
const ROOMS = [
  { bounds: BOUNDS, obstacles: OBSTACLES },
  { bounds: HOUSE_BOUNDS, obstacles: HOUSE_OBSTACLES },
].map((room) => {
  const solid = room.obstacles.filter((o) => !o.soft);
  return { ...room, passes: [...solid, ...solid] };
});

// Quem anda de encontro à porta (`dy`: -1 subindo, 1 descendo) troca de sala. O
// destino fica um pouco afastado da outra porta, para não voltar sem querer.
const DOORS = [
  { room: OUTSIDE, x: CABIN.x, y: CABIN.y + PLAYER_R, half: 9, dy: -1, to: { room: HOUSE, x: 320, y: 290 } },
  { room: HOUSE, x: 320, y: HOUSE_BOUNDS.y1, half: 15, dy: 1, to: { room: OUTSIDE, x: CABIN.x, y: CABIN.y + 16 } },
];

// Mar no canto de baixo, à direita: um pedaço de elipse com a margem ondulada.
const SEA = { x: 612, y: 358, rx: 204, ry: 120 };

/** Onde o mar começa e termina na linha `y`; `grow` alarga a margem. */
export function shore(y, grow = 0) {
  const k = 1 - ((y - SEA.y) / (SEA.ry + grow * 0.6)) ** 2;
  if (k <= 0) return null;
  const half = (SEA.rx + grow) * Math.sqrt(k);
  return [Math.round(SEA.x - half + Math.sin(y / 9) * 4 + Math.sin(y / 23) * 3), Math.min(WORLD.w, Math.round(SEA.x + half))];
}

/** Fim da trilha da esquerda, onde a lojinha abre. `slack` dá folga ao atraso da rede. */
export const SHOP = { x: 20, y: 259 };
export const atShop = (p, slack = 0) => (p.room ?? OUTSIDE) === OUTSIDE && p.x < SHOP.x + 8 + slack && Math.abs(p.y - SHOP.y) < 26 + slack;

/** Em cima da boia? Vale para quem está parado; quem passa nadando não sobe. */
export const onFloat = (p) => (p.room ?? OUTSIDE) === OUTSIDE && Math.abs(p.x - FLOAT.x) < 15 && Math.abs(p.y - FLOAT.y) < 11;

/** Este ponto do chão fica dentro do mar? */
export function inSea(x, y) {
  const s = shore(y, -8);
  return !!s && x > s[0] && x < s[1];
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Limita a direção recebida a um vetor de comprimento máximo 1. */
export function cleanDir(dx, dy) {
  dx = Number.isFinite(dx) ? dx : 0;
  dy = Number.isFinite(dy) ? dy : 0;
  const len = Math.hypot(dx, dy);
  return len > 1 ? [dx / len, dy / len] : [dx, dy];
}

/** Avança `p` ({x, y, room}) um TICK na direção dada, resolvendo colisões e portas. */
export function step(p, dx, dy) {
  if (!dx && !dy) return;
  p.x += dx * SPEED * TICK;
  p.y += dy * SPEED * TICK;
  const room = p.room ?? OUTSIDE, { bounds, passes } = ROOMS[room];
  for (const o of passes) {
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
  p.x = clamp(p.x, bounds.x0, bounds.x1);
  p.y = clamp(p.y, bounds.y0, bounds.y1);
  // Só entra quem vai mais na vertical: passar na diagonal rente à parede não conta.
  const door = DOORS.find((d) => d.room === room && dy * d.dy > Math.abs(dx) * 1.1 &&
    Math.abs(p.x - d.x) <= d.half && Math.abs(p.y - d.y) < 1);
  if (door) Object.assign(p, door.to);
}

/** Sorteia um ponto da sala, alcançável e que não fique escondido atrás de um objeto. */
export function freeSpot(random = Math.random, room = OUTSIDE) {
  const { bounds: b, obstacles } = ROOMS[room];
  for (;;) {
    const x = b.x0 + 6 + random() * (b.x1 - b.x0 - 12);
    const y = b.y0 + random() * (b.y1 - b.y0 - 6);
    const blocked = obstacles.some((o) =>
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
export const cleanNotice = (raw) => cleanText(raw, NOTICE_MAX);

export const nameKey = (name) => name.toLocaleLowerCase("pt-BR");
