import {
  WORLD, TICK, OBSTACLES, HOUSE_OBSTACLES, OUTSIDE, HOUSE, FRAMES, FRAME_EDGE, CABIN, CHAIR, SOFA, FLOAT, inSea, onFloat, atShop, SHOP_ITEMS, step, cleanName, cleanChat, NAME_MAX, CHAT_MAX,
  BITE_WAIT_MS, STUN_MS, SAFE_MS, SNOWMAN,
} from "./shared.js";
import {
  CAPY, capyFor, colorOf, FLOWERS, STALL, drawStall, COLA, drinkFor, CRAB, CRAB_LEFT, PAW, danceStep, drawNotes, drawCrochet, GODVARA, drawObstacle, floatHop, drawFrame, drawWindow, drawAircon, drawSea, makeGround, makeHouse, GLOW, LIGHTS, HOUSE_LIGHTS,
  JAW_TOP, JAW_BOTTOM, STAR,
} from "./art.js";

const $ = (id) => document.getElementById(id);
const game = $("game"), view = $("view"), joinForm = $("join"), nameInput = $("name");
const chat = $("chat"), sayInput = $("say"), talk = $("talk"), biteButton = $("bite");
const shopBox = $("shop"), stall = $("shopScene").getContext("2d");
const photoBox = $("photo"), photoFile = $("photoFile");
const calm = matchMedia("(prefers-reduced-motion: reduce)");

const TICK_MS = TICK * 1000;
const DELAY_MS = 110; // os outros jogadores aparecem com este atraso, para o movimento ficar liso
const INK = "#1a1420";

// ---------- estado ----------

let ws = null, wanted = null, retry = 0, retryTimer = 0;
let myId = null;
const players = new Map(); // id -> { name, art, x, y, room, dir, moving, snaps, stuck, stun, safe, lunge, aim }
const items = new Map(); // id -> { x, y, room, gold, born }
const photos = new Map(); // moldura -> { v, by, img }
let popups = [];
let chomps = []; // mordidas em cena: { room, x, y, hit, born }
let biteReady = 0; // quando a mordida recarrega

// Previsão local: posição já simulada e comandos que o servidor ainda não confirmou.
const me = { x: 0, y: 0, px: 0, py: 0, ex: 0, ey: 0, dir: 0, room: OUTSIDE };
let seq = 0, history = [], sentX = 0, sentY = 0;
let clock = null; // diferença estimada entre o relógio local e os passos do servidor

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};

const device = store.get("capivara:id") ??
  [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
store.set("capivara:id", device);

// ---------- rede ----------

const send = (msg) => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg)); };

function connect() {
  clearTimeout(retryTimer);
  const socket = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
  ws = socket;
  socket.onopen = () => send({ t: "join", name: wanted, id: device });
  socket.onmessage = (e) => { if (ws === socket) receive(JSON.parse(e.data)); };
  socket.onclose = () => {
    if (ws !== socket) return;
    ws = null;
    if (!wanted) return;
    resetWorld();
    if (!joinForm.hidden) {
      wanted = null;
      return showJoin("Não deu para conectar. Verifique a internet e tente de novo.");
    }
    toast("Conexão perdida. Reconectando...", 0);
    retryTimer = setTimeout(connect, Math.min(8000, 500 * 2 ** retry++));
  };
}

function resetWorld() {
  closeChat();
  talk.hidden = biteButton.hidden = true;
  hideGod();
  photoBox.close();
  shopBox.close();
  showNotice("");
  myId = null;
  players.clear();
  items.clear();
  popups = [];
  chomps = [];
}

function receive(m) {
  switch (m.t) {
    case "welcome": {
      resetWorld();
      retry = 0;
      clock = null;
      myId = m.you;
      setPlayers(m.players);
      for (const it of m.items) items.set(it.id, { ...it, born: -1e9 });
      const p = players.get(myId);
      Object.assign(me, { x: p.x, y: p.y, px: p.x, py: p.y, ex: 0, ey: 0, dir: 0, room: p.room ?? OUTSIDE });
      seq = 0; sentX = 0; sentY = 0;
      history = [{ seq: 0, dx: 0, dy: 0, ticks: 0 }];
      joinForm.hidden = true;
      talk.hidden = biteButton.hidden = false;
      biteReady = performance.now() + (m.bite ?? 0);
      nameInput.blur();
      hideToast();
      shopSeen = true; // quem nasce ali não é surpreendido pela lojinha
      showNotice(m.notice);
      break;
    }
    case "bye":
      wanted = null;
      resetWorld();
      showJoin(m.text);
      break;
    case "players": setPlayers(m.players); break;
    case "s": snapshot(m); break;
    case "item": items.set(m.item.id, { ...m.item, born: performance.now() }); break;
    case "gone": items.delete(m.id); break;
    case "got": {
      const it = items.get(m.id);
      items.delete(m.id);
      if (it) popups.push({ room: it.room ?? OUTSIDE, x: it.x, y: it.y - 18, text: `+${m.pts}`, gold: m.gold, mine: m.by === myId, born: performance.now() });
      if (m.gold) {
        const who = m.by === myId ? "Você pegou" : `${players.get(m.by)?.name ?? "Alguém"} pegou`;
        toast(`${who} o drink de ouro!`, 3500);
      }
      break;
    }
    case "dance": {
      const p = players.get(m.id);
      if (p) p.dance = m.on;
      break;
    }
    case "pinch": {
      const p = players.get(m.id);
      if (!p) break;
      p.stuck = performance.now() + m.ms;
      if (m.lost) popups.push({ room: OUTSIDE, x: p.x, y: p.y - 30, text: `-${m.lost}`, color: "#ff8a7a", born: performance.now() });
      if (m.id === myId) toast(`O caranguejo te beliscou! ${m.lost ? "Você perdeu 1 ponto e fica" : "Você fica"} ${Math.round(m.ms / 1000)} segundos sem andar.`, 5000);
      break;
    }
    case "free": {
      const p = players.get(m.id);
      if (p) p.stuck = 0;
      break;
    }
    case "say": {
      const p = players.get(m.id);
      // Falas longas ficam mais tempo na tela.
      if (p) p.say = { text: m.text, until: performance.now() + 3500 + m.text.length * 60 };
      break;
    }
    case "bite": bitten(m); break;
    case "board": drawBoard(m.rows, m.hidden); break;
    case "notice": showNotice(m.text); break;
    case "wardrobe":
      wardrobe = m;
      if (shopBox.open) fillShop();
      break;
    case "look": {
      const p = players.get(m.id);
      if (!p) break;
      p.look = m.look;
      p.art = capyFor(p.name, m.look);
      if (m.id === myId && shopBox.open) fillShop();
      break;
    }
    case "photos": setPhotos(m.list); break;
    case "god": showGod(m.text); break;
    case "reload":
      // Guarda o nome só para esta aba, para voltar direto ao jogo.
      try { sessionStorage.setItem("capivara:voltar", wanted); } catch {}
      location.reload();
      break;
  }
}

/** Mostra uma mordida que o servidor confirmou: em alguém, no boneco de neve ou no ar. */
function bitten({ by, id, room, snow }) {
  const now = performance.now(), biter = players.get(by), victim = players.get(id);
  const target = victim ?? (snow ? SNOWMAN : null);
  if (by === myId) biteReady = now + BITE_WAIT_MS;
  if (biter) {
    biter.lunge = now;
    const dx = target ? target.x - biter.x : 0, dy = target ? target.y - biter.y : 0, d = Math.hypot(dx, dy);
    biter.aim = d > 1 ? [dx / d, dy / d] : LUNGE[biter.dir];
  }
  if (victim) {
    victim.stun = now + STUN_MS;
    victim.safe = victim.stun + SAFE_MS;
  }
  const at = target ?? (biter && { x: biter.x + biter.aim[0] * 20, y: biter.y + biter.aim[1] * 14 });
  if (at) {
    chomps.push({ room, x: at.x, y: at.y - 16, hit: !!target, born: now });
    popups.push({
      room, x: at.x, y: at.y - 48, text: victim ? "Nhac!" : snow ? "Brrr!" : "Errou!",
      mine: target && by === myId, bite: true, born: now + CLOSE_MS,
    });
  }
  if (id === myId) toast(`${biter?.name ?? "Alguém"} mordeu você!`, 2000);
}

const stunned = (p, now = performance.now()) => now < (p?.stun ?? 0);

function setPhotos(list) {
  const old = new Map(photos);
  photos.clear();
  for (const p of list) {
    let { img, v } = old.get(p.frame) ?? {};
    if (v !== p.v) {
      img = new Image();
      img.src = `/fotos/${p.frame}?v=${p.v}`;
    }
    photos.set(p.frame, { ...p, img });
  }
  if (photoBox.open) fillPhotoBox();
}

function setPlayers(list) {
  const now = performance.now();
  const ids = new Set(list.map((p) => p.id));
  for (const id of players.keys()) if (!ids.has(id)) players.delete(id);
  for (const p of list) {
    if (!players.has(p.id)) {
      players.set(p.id, {
        ...p, art: capyFor(p.name, p.look), moving: false, snaps: [], phase: 0,
        stun: now + (p.stun ?? 0), safe: now + (p.safe ?? 0), lunge: -1e9,
        stuck: p.stuck ? now + p.stuck : 0,
      });
    }
  }
}

function snapshot(m) {
  const now = performance.now(), offset = now - m.n * TICK_MS;
  // Segue o pacote mais rápido; se a rede piorar, cede aos poucos.
  clock = clock === null ? offset : Math.min(clock + 0.3, offset);
  if (offset - clock > 500) clock = offset;

  for (const [id, x, y, dir, moving, ackSeq, ackTicks, room = OUTSIDE] of m.p) {
    if (id === myId) { reconcile(x, y, room, ackSeq, ackTicks); continue; }
    const p = players.get(id);
    if (!p) continue;
    p.snaps.push({ n: m.n, x, y, room, dir, moving });
    if (p.snaps.length > 20) p.snaps.shift();
  }
}

/** Parte da posição oficial e refaz os comandos que o servidor ainda não processou. */
function reconcile(x, y, room, ackSeq, ackTicks) {
  while (history.length > 1 && history[0].seq < ackSeq) history.shift();
  const fixed = { x, y, room }, stuck = stunned(players.get(myId));
  for (const h of history) {
    let n = h.ticks;
    if (h.seq === ackSeq) {
      n -= ackTicks;
      if (n < 0) { h.ticks = ackTicks; n = 0; }
    }
    if (!stuck && (h.dx || h.dy)) for (let i = 0; i < n; i++) step(fixed, h.dx, h.dy);
  }
  if (fixed.room !== me.room) {
    Object.assign(me, fixed);
    return arrive();
  }
  const dx = fixed.x - me.x, dy = fixed.y - me.y;
  me.x += dx; me.y += dy; me.px += dx; me.py += dy;
  // A diferença some suavemente na tela em vez de dar um tranco.
  if (Math.hypot(dx, dy) < 60) { me.ex -= dx; me.ey -= dy; }
}

/** Trocou de sala: aparece direto no destino, sem deslizar pela tela. */
function arrive() {
  me.px = me.x; me.py = me.y;
  me.ex = me.ey = 0;
}

setInterval(() => send({ t: "ping" }), 15000);

// ---------- controles ----------

const KEYS = {
  ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1],
  ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0],
};
const held = new Set();
let drag = null;

/** Só evita pedidos à toa: quem decide se a mordida vale é o servidor. */
function bite() {
  const now = performance.now();
  if (myId !== null && now >= biteReady && !stunned(players.get(myId), now)) send({ t: "bite" });
}
// pointerdown, e não click: com um dedo no direcional, o segundo toque não gera click.
biteButton.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  if (!e.button) bite();
});

addEventListener("keydown", (e) => {
  if (photoBox.open || shopBox.open) return;
  if (!chat.hidden) return; // digitando: as letras não movem a capivara
  if (e.key === "Enter" && !e.repeat && myId !== null) {
    e.preventDefault();
    return openChat();
  }
  // Em cima de um botão, o espaço continua apertando o botão.
  if (e.code === "Space" && !e.repeat && myId !== null && !e.target.closest?.("button, input")) {
    e.preventDefault();
    return toggleDance();
  }
  if (!joinForm.hidden || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key.toLowerCase() === "m") {
    e.preventDefault();
    if (!e.repeat) bite();
    return;
  }
  if (!KEYS[e.code]) return;
  e.preventDefault();
  held.add(e.code);
});
addEventListener("keyup", (e) => held.delete(e.code));
const letGo = () => { held.clear(); endDrag(); };
addEventListener("blur", letGo);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) return;
  letGo();
  sendDirection(); // com a aba escondida não há quadros para enviar a parada
});

const stick = $("stick"), knob = stick.firstElementChild;
game.addEventListener("pointerdown", (e) => {
  if (!joinForm.hidden || drag || e.button || e.target.closest(".board, .chat, .photo")) return;
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0, moved: false };
  game.setPointerCapture(e.pointerId);
  stick.style.left = `${e.clientX}px`;
  stick.style.top = `${e.clientY}px`;
  knob.style.transform = "";
  stick.hidden = false;
});
game.addEventListener("pointermove", (e) => {
  if (!drag) view.classList.toggle("can-click", !!petAt(e) || frameAt(e) >= 0);
  if (e.pointerId !== drag?.id) return;
  const x = e.clientX - drag.x, y = e.clientY - drag.y, d = Math.hypot(x, y);
  if (d < 8) { drag.dx = drag.dy = 0; } else {
    drag.moved = true;
    // 16 direções bastam e evitam mandar uma mensagem a cada pixel
    const a = Math.round(Math.atan2(y, x) / (Math.PI / 8)) * (Math.PI / 8);
    drag.dx = Math.cos(a); drag.dy = Math.sin(a);
  }
  const k = Math.min(1, 36 / (d || 1));
  knob.style.transform = `translate(${x * k}px, ${y * k}px)`;
});
function endDrag(e) {
  if (e && e.pointerId !== drag?.id) return;
  drag = null;
  stick.hidden = true;
}
game.addEventListener("pointerup", (e) => {
  // Toque sem arrastar: a capivara dança, o bichinho fala ou a moldura abre a foto.
  const tapped = e.pointerId === drag?.id && !drag.moved;
  endDrag(e);
  if (tapped && tappedMe(e)) return toggleDance();
  const pet = tapped && petAt(e);
  if (pet) { pet.until = performance.now() + 1400; return; }
  const frame = tapped ? frameAt(e) : -1;
  if (frame >= 0) openPhoto(frame);
});
game.addEventListener("pointercancel", endDrag);

/** Ponto do mapa embaixo do ponteiro. */
function mapPoint(e) {
  const r = view.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * WORLD.w, y: ((e.clientY - r.top) / r.height) * WORLD.h };
}
/** O mesmo, ou null fora do quarto. */
const pointInHouse = (e) => (myId === null || me.room !== HOUSE ? null : mapPoint(e));
const over = (p, b) => p && p.x >= b.x && p.x < b.x + b.w && p.y >= b.y && p.y < b.y + b.h;

// Dois toques na própria capivara também fazem dançar: no celular não há tecla.
let lastTap = 0;
function tappedMe(e) {
  const p = players.get(myId);
  if (!p || !over(mapPoint(e), { x: p.x - 18, y: p.y - 40, w: 36, h: 46 })) return false;
  const twice = e.timeStamp - lastTap < 400;
  lastTap = twice ? 0 : e.timeStamp;
  return twice;
}

/** Número da moldura embaixo do ponteiro, ou -1. */
const frameAt = (e) => { const p = pointInHouse(e); return FRAMES.findIndex((f) => over(p, f)); };

// Bichinhos do quarto: clicar em um faz ele falar, só na tela de quem clicou.
const bed = HOUSE_OBSTACLES.find((o) => o.type === "petBed"), bird = HOUSE_OBSTACLES.find((o) => o.type === "bird");
const tank = HOUSE_OBSTACLES.find((o) => o.type === "aquarium");
const yarn = HOUSE_OBSTACLES.find((o) => o.type === "yarn"), basket = { x: yarn.x + 1, y: yarn.y - 12 };
const pets = [
  { text: "Miau!", x: bed.x - 20, y: bed.y - 20, w: 19, h: 22, mouth: bed.x - 13 },
  { text: "Au au!", x: bed.x - 1, y: bed.y - 22, w: 21, h: 24, mouth: bed.x + 6 },
  { text: "Glub glub!", x: tank.x - 14, y: tank.y - 34, w: 28, h: 22, mouth: tank.x },
  { text: "Piu piu!", x: bird.x - 10, y: bird.y - 15, w: 20, h: 18, mouth: bird.x - 2 },
];
const petAt = (e) => { const p = pointInHouse(e); return pets.find((b) => over(p, b)); };

/** Presa na garra do caranguejo: só o servidor solta. */
const stuck = (p) => !!p?.stuck;

function direction() {
  if (stuck(players.get(myId))) return [0, 0];
  if (drag) return [drag.dx, drag.dy];
  let dx = 0, dy = 0;
  for (const code of held) { dx += KEYS[code][0]; dy += KEYS[code][1]; }
  dx = Math.sign(dx); dy = Math.sign(dy);
  return dx && dy ? [dx * Math.SQRT1_2, dy * Math.SQRT1_2] : [dx, dy];
}

/** Dança até andar ou apertar de novo; todos veem. É um segredo: a tela não conta que existe. */
const toggleDance = () => send({ t: "dance" });

/** Só avisa o servidor quando a direção muda. */
function sendDirection() {
  if (myId === null) return;
  const [dx, dy] = direction();
  if (dx === sentX && dy === sentY) return;
  sentX = dx; sentY = dy;
  history.push({ seq: ++seq, dx, dy, ticks: 0 });
  send({ t: "in", s: seq, dx, dy });
  if (dx || dy) players.get(myId).dance = false; // para na hora, sem esperar o servidor
  if (dx || dy) me.dir = Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? 1 : 2) : (dy < 0 ? 3 : 0);
}

function localTick() {
  sendDirection();
  me.px = me.x; me.py = me.y;
  const h = history[history.length - 1];
  h.ticks++;
  const { room } = me;
  if (!stunned(players.get(myId))) step(me, h.dx, h.dy);
  if (me.room !== room) arrive();
}

// ---------- desenho ----------

const low = document.createElement("canvas");
low.width = WORLD.w;
low.height = WORLD.h;
const lg = low.getContext("2d");
const vg = view.getContext("2d");
const ground = makeGround(), house = makeHouse();
let scale = 1, cssScale = 1;

// A tela interna é sempre um múltiplo inteiro do mapa: pixels do mesmo tamanho.
new ResizeObserver(() => {
  const r = view.getBoundingClientRect();
  cssScale = Math.max(r.width / WORLD.w, r.height / WORLD.h) || 1;
  scale = Math.max(1, Math.min(6, Math.ceil(cssScale * devicePixelRatio)));
  view.width = WORLD.w * scale;
  view.height = WORLD.h * scale;
}).observe(view);

/** Posição dos outros jogadores entre os dois pacotes mais próximos. */
function interpolate(p, now) {
  const s = p.snaps;
  if (!s.length) return;
  const n = (now - clock - DELAY_MS) / TICK_MS;
  let i = s.length - 1;
  while (i > 0 && s[i].n > n) i--;
  const a = s[i], b = s[i + 1];
  p.dir = a.dir;
  p.room = a.room;
  p.moving = !!a.moving;
  if (!b || b.room !== a.room) { p.x = a.x; p.y = a.y; return; }
  // Parado não gera pacotes: o trecho só dura os últimos passos antes de `b`.
  const from = Math.max(a.n, b.n - 2);
  const t = Math.max(0, Math.min(1, (n - from) / (b.n - from)));
  p.x = a.x + (b.x - a.x) * t;
  p.y = a.y + (b.y - a.y) * t;
}

function shadow(x, y, rx, ry) {
  lg.fillStyle = me.room === HOUSE ? "rgba(60,90,130,.35)" : "rgba(120,80,40,.3)";
  for (let i = -ry; i < ry; i++) {
    const half = Math.round(rx * Math.sqrt(1 - ((i + 0.5) / ry) ** 2));
    lg.fillRect(Math.round(x) - half, Math.round(y) + i, half * 2, 1);
  }
}

const CLOSE_MS = 110; // tempo até os dentes se encontrarem
const CHOMP_MS = 420; // duração da animação dos dentes
const LUNGE = [[0, 1], [-1, 0], [1, 0], [0, -1]]; // na ordem de `dir`

/** Parada na cadeira do home office: senta de frente para o computador. */
const working = (p) => !p.dance && p.room === HOUSE && !p.moving && Math.abs(p.x - CHAIR.x) < 11 && Math.abs(p.y - CHAIR.y) < 9 && !stunned(p);
/** Parada na poltrona ao lado do cesto: senta e faz crochê. */
const crocheting = (p) => !p.dance && p.room === HOUSE && !p.moving && Math.abs(p.x - SOFA.x) < 14 && Math.abs(p.y - SOFA.y + 2) < 12 && !stunned(p);
/** Parada na boia de flamingo: sobe nela e balança com o mar. */
const riding = (p) => !p.moving && !stuck(p) && !stunned(p) && onFloat(p);
/** Sentada ou na boia, a capivara fica mais alta: o nome sobe junto. */
const nameY = (p) => (working(p) ? CHAIR.y - 45 : crocheting(p) ? SOFA.y - 46 : riding(p) ? FLOAT.y - 44 : p.y - 37);

/** Batida da música, contada pelos passos do servidor: todo mundo dança no mesmo ritmo. */
const beat = () => Math.floor((performance.now() - (clock ?? 0)) / TICK_MS / (calm.matches ? 20 : 5));

/** Dançando em qualquer lugar: no chão, na água, na boia ou na cadeira. */
function drawDancer(p, time) {
  const [dir, step, ox, oy, paws] = danceStep(beat());
  const float = riding(p), water = !float && p.room !== HOUSE && inSea(p.x, p.y);
  const hop = calm.matches ? 0 : oy, sink = float ? 5 : water ? 8 : 0;
  const x = (float ? FLOAT.x - 1 : Math.round(p.x)) + (float ? Math.round(ox / 3) : ox) - CAPY.footX;
  const y = (float ? FLOAT.y - 5 - floatHop(calm.matches ? 0 : time) : Math.round(p.y) + 2) + (float ? Math.round(hop / 2) : hop) - CAPY.footY;
  if (!float && !water) shadow(p.x + ox, p.y, 12 + hop / 2, 4);
  if (paws & 1) lg.drawImage(PAW, x + 4, y + 13 + (water ? sink : 0));
  if (paws & 2) lg.drawImage(PAW, x + 29, y + 13 + (water ? sink : 0));
  const h = water ? CAPY.footY - sink + 2 : CAPY.h;
  lg.drawImage(p.art[dir][step], 0, 0, CAPY.w, h, x, y + (water ? sink : 0), CAPY.w, h);
  if (water) {
    lg.fillStyle = "#e6fbfb";
    lg.fillRect(Math.round(p.x) - 14, Math.round(p.y) + 1, 28, 1);
    lg.fillRect(Math.round(p.x) - 9, Math.round(p.y) + 3, 18, 1);
  }
  if (!calm.matches) drawNotes(lg, x + CAPY.footX - ox, y - hop, time + p.id * 0.3);
}

function drawPlayer(p, time, now) {
  const dizzy = stunned(p, now);
  if (p.dance && !dizzy && !stuck(p)) return drawDancer(p, time);
  // Protegida: fica um pouco transparente, para ninguém achar que a mordida falhou.
  if (!dizzy && now < p.safe) lg.globalAlpha = 0.85;
  if (crocheting(p)) {
    p.sat ??= time;
    lg.drawImage(p.art[0][0], SOFA.x - CAPY.footX, SOFA.y - 8 - CAPY.footY);
    lg.globalAlpha = 1;
    return;
  }
  p.sat = undefined; // levantou: a próxima peça começa do zero
  if (working(p)) {
    const typing = !calm.matches && Math.floor(time * 5) % 4 === 0 ? 1 : 0;
    lg.drawImage(p.art[1][0], CHAIR.x - CAPY.footX, CHAIR.y - 7 - CAPY.footY + typing);
    lg.globalAlpha = 1;
    return;
  }
  const frame = p.moving ? [1, 0, 2, 0][Math.floor((time + p.id * 0.37) * 9) % 4] : 0;
  if (riding(p)) {
    lg.drawImage(p.art[0][0], FLOAT.x - 1 - CAPY.footX, FLOAT.y - 5 - CAPY.footY - floatHop(calm.matches ? 0 : time));
    lg.globalAlpha = 1;
    return;
  }
  let x = Math.round(p.x), y = Math.round(p.y);
  const jump = (now - p.lunge) / 220;
  if (jump < 1) {
    const reach = Math.round(Math.sin(jump * Math.PI) * 7);
    x += Math.round(p.aim[0] * reach); y += Math.round(p.aim[1] * reach);
  }
  if (dizzy && !calm.matches) x += Math.floor(now / 40) % 2 ? 1 : -1;
  if (p.room !== HOUSE && inSea(p.x, p.y)) {
    // nadando: o corpo afunda um pouco e a água cobre as patas
    const sink = 8, h = CAPY.footY - sink;
    if (dizzy) drawStars(p, now, false, sink);
    lg.drawImage(p.art[p.dir][frame], 0, 0, CAPY.w, h, x - CAPY.footX, y - h + 2, CAPY.w, h);
    lg.globalAlpha = 1;
    if (dizzy) drawStars(p, now, true, sink);
    const w = 13 + (calm.matches ? 0 : Math.round(Math.sin(time * 3 + p.id) * 1.5));
    lg.fillStyle = "#e6fbfb";
    lg.fillRect(Math.round(p.x) - w, Math.round(p.y) + 1, w * 2, 1);
    lg.fillRect(Math.round(p.x) - w + 4, Math.round(p.y) + 3, w * 2 - 8, 1);
    if (stuck(p)) {
      const shake = calm.matches ? 0 : Math.round(Math.sin(time * 9));
      const edge = p.x > WORLD.w - CRAB.width; // à direita não caberia na tela
      lg.drawImage(edge ? CRAB_LEFT : CRAB, Math.round(p.x) + shake + (edge ? -6 - CRAB.width : 6), Math.round(p.y) - 17);
    }
    return;
  }
  shadow(p.x, p.y, 12, 4);
  if (dizzy) drawStars(p, now, false);
  // Amassa quando os dentes fecham e volta ao normal, com os pés no lugar.
  const hit = dizzy ? (now - (p.stun - STUN_MS) - CLOSE_MS) / 160 : 1;
  const squash = hit > 0 && hit < 1 && !calm.matches ? Math.round(Math.sin(hit * Math.PI) * 6) : 0;
  lg.drawImage(p.art[p.dir][frame],
    x - CAPY.footX - squash / 2, y - CAPY.footY + 2 + squash, CAPY.w + squash, CAPY.h - squash);
  lg.globalAlpha = 1;
  if (dizzy) drawStars(p, now, true);
}

/** Estrelas de tontura girando em volta do chapéu: metade passa por trás dele. */
function drawStars(p, now, front, sink = 0) {
  for (let i = 0; i < 3; i++) {
    const t = (calm.matches ? 0.5 : now / 170) + i * 2.09;
    if (Math.sin(t) >= 0 !== front) continue;
    lg.drawImage(STAR, Math.round(p.x + Math.cos(t) * 15) - 4, Math.round(p.y + sink - 27 + Math.sin(t) * 5) - 4);
  }
}

/** Dentes que se fecham sobre a vítima, com respingos na batida. */
function drawChomp(c, now) {
  const age = now - c.born, after = age - CLOSE_MS;
  const gap = after < 0 ? Math.round(13 * (1 - (age / CLOSE_MS) ** 2)) : after < 130 ? 0 : Math.round((after - 130) / 22);
  const x = Math.round(c.x) - 15, y = Math.round(c.y);
  if (c.hit && after >= 0 && !calm.matches) {
    lg.fillStyle = "#ffffff";
    for (let i = 0; i < 10; i++) {
      const a = i * 0.628 + 0.3, d = 14 + Math.sqrt(after) * (i % 2 ? 1 : 0.7), s = after < 180 ? 3 : 2;
      lg.fillRect(Math.round(c.x + Math.cos(a) * d * 1.2), Math.round(c.y + Math.sin(a) * d * 0.8 + after * after / 9000), s, s);
    }
  }
  lg.globalAlpha = Math.min(1, (CHOMP_MS - age) / 120);
  lg.drawImage(JAW_TOP, x, y - 12 - gap);
  lg.drawImage(JAW_BOTTOM, x, y - 1 + gap);
  lg.globalAlpha = 1;
}

function drawItem(it, now) {
  const age = (now - it.born) / 1000;
  // cai do céu, quica uma vez e assenta
  let up = age < 0.4 ? 130 * (1 - (age / 0.4) ** 2) : age < 0.65 ? 40 * (age - 0.4) * (0.65 - age) * 16 : 0;
  if (it.gold && age >= 0.65) up = 1.5 + Math.sin(now / 220) * 1.5;
  shadow(it.x, it.y, 9, 3);
  lg.drawImage(it.gold ? drinkFor(it.id) : COLA, it.x - 11, Math.round(it.y - 19 - up));
  if (!it.gold) return;
  for (let i = 0; i < 4; i++) {
    const t = now / 500 + i * 1.57, k = Math.floor(now / 140 + i) % 3;
    const x = Math.round(it.x + Math.cos(t) * 14), y = Math.round(it.y - 9 - up + Math.sin(t) * 9);
    lg.fillStyle = "#fffbe0";
    lg.fillRect(x - k, y, k * 2 + 1, 1);
    lg.fillRect(x, y - k, 1, k * 2 + 1);
  }
}

function label(text, x, y, color, sizeCss, font = '"Trebuchet MS"') {
  const px = Math.round((sizeCss * scale) / cssScale);
  vg.font = `700 ${px}px ${font}, system-ui, sans-serif`;
  vg.textAlign = "center";
  vg.textBaseline = "alphabetic";
  vg.lineJoin = "round";
  vg.lineWidth = px * 0.3;
  vg.strokeStyle = INK;
  const half = vg.measureText(text).width / 2 + px * 0.2;
  const cx = Math.max(half, Math.min(view.width - half, x * scale));
  const cy = Math.max(px, y * scale);
  vg.strokeText(text, cx, cy);
  vg.fillStyle = color;
  vg.fillText(text, cx, cy);
}

/**
 * Nomes de quem está dentro da casinha, empilhados no telhado. O verde e a
 * casinha ao lado diferenciam de quem só está escondido atrás dela. Todo tema
 * precisa manter este aviso: é como se sabe que tem gente lá dentro.
 */
function insideNames(list, sizeCss) {
  const line = (sizeCss * 1.25) / cssScale; // altura de uma linha, em pixels do mapa
  const gap = Math.min(line, (CABIN.h * 0.75) / list.length); // muita gente: amontoa
  list.forEach((p, i) => {
    const y = CABIN.y - CABIN.h + 9 + i * gap;
    label(p.name, CABIN.x + 5, y, "#8dff9a", sizeCss);
    const u = Math.max(1, Math.round((sizeCss * scale) / cssScale / 9)); // 1 pixel do ícone
    const x = Math.round((CABIN.x + 5) * scale - vg.measureText(p.name).width / 2 - u * 11);
    const top = Math.round(y * scale) - u * 8;
    for (const [grow, color] of [[u, INK], [0, "#8dff9a"]]) {
      vg.fillStyle = color;
      for (let r = 0; r < 4; r++) vg.fillRect(x + (3 - r) * u - grow, top + r * u - grow, (r * 2 + 2) * u + grow * 2, u + grow * 2);
      vg.fillRect(x + u - grow, top + 4 * u - grow, 6 * u + grow * 2, 4 * u + grow * 2);
    }
    vg.fillStyle = INK;
    vg.fillRect(x + 3 * u, top + 5 * u, 2 * u, 3 * u);
  });
}

/** Quebra o texto em linhas; palavras maiores que a linha são cortadas. */
function wrap(text, max) {
  const lines = [];
  let line = "";
  for (let word of text.split(" ")) {
    const joined = line ? `${line} ${word}` : word;
    if (vg.measureText(joined).width <= max) { line = joined; continue; }
    if (line) lines.push(line);
    while (vg.measureText(word).width > max) {
      const chars = [...word];
      let n = chars.length - 1;
      while (n > 1 && vg.measureText(chars.slice(0, n).join("")).width > max) n--;
      lines.push(chars.slice(0, n).join(""));
      word = chars.slice(n).join("");
    }
    line = word;
  }
  if (line) lines.push(line);
  return lines;
}

/** Balão de fala; `steps` é o tamanho do rabicho, em pixels do mapa. */
function bubble(p, sizeCss, steps = 4) {
  const px = Math.round((sizeCss * scale) / cssScale), u = scale; // u: 1 pixel do mapa
  vg.font = `600 ${px}px "Trebuchet MS", system-ui, sans-serif`;
  vg.textAlign = "center";
  vg.textBaseline = "middle";
  const lines = wrap(p.say.text, px * 12);
  const pad = Math.round(px * 0.55), lh = Math.round(px * 1.25);
  const w = Math.ceil(Math.max(...lines.map((l) => vg.measureText(l).width))) + pad * 2;
  const h = lines.length * lh + pad * 1.4;
  const cx = p.x * scale;
  const x = Math.round(Math.max(u, Math.min(view.width - w - u, cx - w / 2)));
  // Acima do nome; sem espaço no topo do mapa, vai para baixo da capivara.
  const tail = (steps + 1) * u, above = (nameY(p) - 1) * scale - px - tail - h;
  const below = above < u;
  const y = Math.round(below ? p.y * scale + 4 * u + tail : above);

  const box = (grow, color) => {
    vg.fillStyle = color;
    vg.fillRect(x - grow + u, y - grow, w + grow * 2 - u * 2, h + grow * 2);
    vg.fillRect(x - grow, y - grow + u, w + grow * 2, h + grow * 2 - u * 2);
  };
  box(u, INK);
  box(0, "#fffaf0");
  // rabicho em degraus de pixel, apontando para quem fala
  const tx = Math.max(x + 6 * u, Math.min(x + w - 6 * u, cx));
  for (let i = 0; i < steps; i++) {
    const ty = below ? y - (i + 1) * u : y + h + i * u, half = (steps - i) * u;
    vg.fillStyle = INK;
    vg.fillRect(tx - half - u, ty, (half + u) * 2, u);
    vg.fillStyle = "#fffaf0";
    vg.fillRect(tx - half, ty, half * 2, u);
  }
  vg.fillStyle = INK;
  lines.forEach((l, i) => vg.fillText(l, x + w / 2, y + pad * 0.7 + lh * (i + 0.5)));
}

/** As fotos vão direto na tela final, para não virarem um borrão de pixels. */
function drawPhotos() {
  vg.imageSmoothingEnabled = true;
  vg.imageSmoothingQuality = "high";
  for (const [i, { img }] of photos) {
    const f = FRAMES[i];
    if (!f || !img.complete || !img.naturalWidth) continue;
    const e = FRAME_EDGE;
    vg.drawImage(img, (f.x + e) * scale, (f.y + e) * scale, (f.w - e * 2) * scale, (f.h - e * 2) * scale);
  }
}

let last = performance.now(), acc = 0;

function frame(now) {
  const dt = Math.min(250, now - last);
  last = now;
  const time = now / 1000;

  if (myId !== null) {
    acc += dt;
    while (acc >= TICK_MS) { acc -= TICK_MS; localTick(); }
    visitShop(time);
    const fade = Math.exp(-dt / 90), k = acc / TICK_MS;
    me.ex *= fade; me.ey *= fade;
    for (const [id, p] of players) {
      if (id !== myId) { interpolate(p, now); continue; }
      p.x = me.px + (me.x - me.px) * k + me.ex;
      p.y = me.py + (me.y - me.py) * k + me.ey;
      p.dir = me.dir;
      p.room = me.room;
      p.moving = !!(sentX || sentY) && !stunned(p, now);
    }
    drawBite(now);
  }

  const calmTime = calm.matches ? 0 : time; // para quem pediu menos movimento
  // Cada um vê só a sala em que está.
  const room = myId === null ? OUTSIDE : me.room, inside = room === HOUSE;
  const here = [...players.values()].filter((p) => (p.room ?? OUTSIDE) === room);
  const visible = [...items.values()].filter((it) => (it.room ?? OUTSIDE) === room);

  lg.drawImage(inside ? house : ground, 0, 0);
  if (inside) {
    const d = new Date(); // hora do computador de quem joga
    drawWindow(lg, d.getHours() + d.getMinutes() / 60, calmTime);
    drawAircon(lg, calmTime);
  } else {
    drawSea(lg, calmTime);
  }
  // Quem está mais embaixo no mapa aparece na frente.
  const scene = [
    ...(inside ? HOUSE_OBSTACLES : OBSTACLES).map((o) => ({ y: o.z ?? o.y, draw: () => drawObstacle(lg, o, calmTime) })),
    ...(inside ? FRAMES.map((f, i) => ({ y: 0, draw: () => drawFrame(lg, f, i, photos.has(i)) })) : []),
    ...visible.map((it) => ({ y: it.y, draw: () => drawItem(it, now) })),
    // A peça de crochê cai por cima da barra da poltrona.
    ...here.filter(crocheting).map((p) => ({ y: SOFA.y + 0.3, draw: () => drawCrochet(lg, SOFA.x, SOFA.y - 5, time - (p.sat ?? time), calmTime, basket) })),
    ...here.map((p) => ({ y: working(p) ? CHAIR.y : crocheting(p) ? SOFA.y + 0.1 : riding(p) ? FLOAT.y + 0.1 : p.y, draw: () => drawPlayer(p, time, now) })),
  ].sort((a, b) => a.y - b.y);
  for (const s of scene) s.draw();

  lg.globalCompositeOperation = "multiply"; // fim de tarde na praia; dentro, luz de abajur
  lg.fillStyle = inside ? "#f6e4d6" : "#ecd9dc";
  lg.fillRect(0, 0, WORLD.w, WORLD.h);
  lg.globalCompositeOperation = "overlay";
  const glow = (x, y, r) => lg.drawImage(GLOW, x - r, y - r, r * 2, r * 2);
  (inside ? HOUSE_LIGHTS : LIGHTS).forEach(([x, y, r], i) => glow(x, y, r + (calm.matches ? 0 : Math.sin(time * 3 + i * 2) * 1.5)));
  for (const it of visible) if (it.gold) glow(it.x, it.y - 9, 34);
  lg.globalCompositeOperation = "source-over";
  chomps = chomps.filter((c) => now - c.born < CHOMP_MS);
  for (const c of chomps) if (c.room === room) drawChomp(c, now);

  vg.imageSmoothingEnabled = false;
  vg.drawImage(low, 0, 0, view.width, view.height);

  if (inside) {
    drawPhotos();
    // A calopsita fica na frente da moldura, e as fotos acabaram de cobri-la.
    vg.imageSmoothingEnabled = false;
    vg.save();
    vg.scale(scale, scale);
    drawObstacle(vg, bird, calmTime);
    vg.restore();
  }

  const size = Math.max(11, Math.min(17, 11 * cssScale));
  for (const p of here) if (p.id !== myId) label(p.name, p.x, nameY(p), "#ffffff", size);
  for (const p of here) {
    if (stuck(p)) label(`${Math.max(1, Math.ceil((p.stuck - now) / 1000))}s`, p.x, Math.min(p.y + 17, WORLD.h - 3), "#ff8a7a", size * 1.2);
  }
  if (!inside) insideNames([...players.values()].filter((p) => p.room === HOUSE), size);
  const mine = players.get(myId);
  if (mine) label(mine.name, mine.x, nameY(mine), "#ffd84d", size);

  for (const p of players.values()) {
    if (!p.say) continue;
    if (now > p.say.until) p.say = null;
    else if (here.includes(p)) bubble(p, size);
  }

  for (const pet of inside ? pets : []) {
    // Balão pequeno, para não atrapalhar o jogo. `bubble` deixa espaço para o
    // nome; os bichinhos não têm, então desconta.
    const small = Math.max(8, size * 0.65);
    if (now < pet.until) bubble({ x: pet.mouth, y: pet.y + 39 + small / cssScale, say: pet }, small, 2);
  }

  popups = popups.filter((p) => now - p.born < 1000);
  for (const p of popups) {
    if (p.room !== room || now < p.born) continue;
    const t = (now - p.born) / 1000;
    vg.globalAlpha = Math.min(1, 2.5 * (1 - t));
    if (p.bite) {
      const pop = calm.matches ? 1 : 1 + Math.max(0, 1 - t * 7) * 0.5; // chega grande e assenta
      label(p.text, p.x, p.y - t * 8, p.mine ? "#ffd84d" : "#ffffff", size * 1.6 * pop, '"Pixelify Sans"');
    } else label(p.text, p.x, p.y - t * 22, p.color ?? (p.gold || p.mine ? "#ffd84d" : "#ffffff"), size * (p.gold ? 2 : 1.4));
    vg.globalAlpha = 1;
  }
  requestAnimationFrame(frame);
}

// ---------- interface ----------

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function drawBoard(rows, hidden = false) {
  $("boardHidden").hidden = !hidden;
  $("empty").hidden = hidden || rows.length > 0;
  $("rows").replaceChildren(...rows.map((r, i) => {
    const li = el("li", r.id === null ? "off" : r.id === myId ? "me" : "");
    const who = el("span", "who", r.name);
    if (r.gold) who.append(el("small", "golds", `${r.gold} de ouro`));
    if (r.id === null) who.append(el("small", "", "saiu do jogo"));
    li.append(el("span", "pos", i + 1), who, el("span", "pts", r.score));
    return li;
  }));
}

/** Atualiza a contagem e a barra de recarga do botão de morder. */
function drawBite(now) {
  const left = Math.max(0, biteReady - now), text = String(Math.ceil(left / 1000));
  if ($("biteWait").textContent !== text) $("biteWait").textContent = text;
  biteButton.classList.toggle("waiting", left > 0);
  biteButton.style.setProperty("--full", `${Math.round(100 - (left / BITE_WAIT_MS) * 100)}%`);
}

let toastTimer = 0;
function toast(text, ms) {
  clearTimeout(toastTimer);
  $("toast").textContent = text;
  $("toast").classList.add("on");
  if (ms) toastTimer = setTimeout(hideToast, ms);
}
function hideToast() { $("toast").classList.remove("on"); }

let godTimer = 0;
function showGod(text) {
  clearTimeout(godTimer);
  $("godText").textContent = text;
  $("god").classList.add("on");
  godTimer = setTimeout(hideGod, 5000 + text.length * 70); // tempo de ler
}
function hideGod() { clearTimeout(godTimer); $("god").classList.remove("on"); }

function showNotice(text) {
  $("noticeText").textContent = text ?? "";
  $("noticeText").hidden = !text;
}
// O mapa encolhe o tanto que o aviso ocupa, para nada ficar escondido atrás dele.
new ResizeObserver(() => {
  game.style.setProperty("--notice", `${$("notice").offsetHeight}px`);
}).observe($("notice"));

function openChat() {
  letGo();
  chat.hidden = false;
  sayInput.focus();
}
function closeChat() {
  sayInput.value = "";
  chat.hidden = true;
}
chat.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = cleanChat(sayInput.value);
  if (text) send({ t: "say", text });
  closeChat();
});
sayInput.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeChat();
  e.stopPropagation(); // o mesmo Enter que envia não pode reabrir a caixa
});
// Clicou fora: volta a andar, e o rascunho espera o próximo Enter.
sayInput.addEventListener("blur", () => { chat.hidden = true; });
talk.addEventListener("click", openChat);

// ---------- lojinha ----------

let wardrobe = { owned: [], balance: 0, gold: 0 };
let trying = null; // acessório no provador, ainda não comprado
let shopSeen = true; // já abriu nesta visita: só abre de novo depois de sair de perto

/** Abre ao chegar no fim da trilha e anima a barraquinha enquanto estiver aberta. */
function visitShop(time) {
  const near = atShop(me);
  if (near && !shopSeen && !stuck(players.get(myId))) openShop();
  shopSeen = near;
  if (!shopBox.open) return;
  const p = players.get(myId), step = calm.matches ? 0 : [0, 1, 0, 2][Math.floor(time * 3) % 4];
  drawStall(stall, calm.matches ? 0.5 : time, capyFor(p.name, tryLook())[0][step]);
}

const myLook = () => players.get(myId)?.look ?? {};
const tryLook = () => (trying ? { ...myLook(), [SHOP_ITEMS[trying].slot]: trying } : myLook());
const shopSend = (msg) => send({ t: "shop", ...msg });

const cost = ({ price, gold }) => `${price} ${gold ? "de ouro" : price === 1 ? "ponto" : "pontos"}`;

function openShop() {
  letGo();
  trying = null;
  $("shopNote").textContent = "";
  shopSend({ do: "open" });
  fillShop();
  shopBox.showModal();
}

function fillShop() {
  const { name } = players.get(myId), look = myLook(), { owned, balance, gold } = wardrobe;
  if (trying && owned.includes(trying)) {
    $("shopNote").textContent = `${SHOP_ITEMS[trying].name} é seu! Já está usando.`;
    trying = null;
  }
  $("shopBalance").textContent = `Você tem ${balance} ${balance === 1 ? "ponto" : "pontos"} e ${gold} de ouro. O que você comprar sai do placar.`;
  const color = look.color ?? colorOf(name);
  [...$("shopColors").children].forEach((b, i) => b.setAttribute("aria-pressed", i === color));
  for (const b of $("shopItems").children) {
    const { id } = b.dataset, item = SHOP_ITEMS[id], has = !item.price || owned.includes(id), on = look[item.slot] === id;
    b.setAttribute("aria-pressed", trying ? trying === id : on);
    b.lastElementChild.textContent = on ? "Usando" : has ? "Usar" : cost(item);
    b.querySelector("canvas").getContext("2d").clearRect(0, 0, CAPY.w, CAPY.h);
    b.querySelector("canvas").getContext("2d").drawImage(capyFor(name, { color, [item.slot]: id })[0][0], 0, 0);
  }
  const act = $("shopBuy"), item = SHOP_ITEMS[trying], missing = item ? item.price - (item.gold ? gold : balance) : 0;
  act.hidden = !trying;
  act.disabled = missing > 0;
  if (item) act.textContent = missing > 0 ? `${missing === 1 ? "Falta" : "Faltam"} ${cost({ ...item, price: missing })}` : `Comprar por ${cost(item)}`;
}

function pickItem(id) {
  const item = SHOP_ITEMS[id];
  $("shopNote").textContent = "";
  if (item.price && !wardrobe.owned.includes(id)) {
    trying = trying === id ? null : id;
    return fillShop();
  }
  trying = null;
  // Clicar no que já está usando tira.
  shopSend(myLook()[item.slot] === id ? { do: "wear", slot: item.slot, item: null } : { do: "wear", item: id });
  fillShop();
}

FLOWERS.forEach(([color, dark], i) => {
  const b = el("button");
  b.type = "button";
  b.style.setProperty("--flower", color);
  b.style.setProperty("--dark", dark);
  b.setAttribute("aria-label", `Colar ${["verde", "azul", "amarelo", "roxo", "turquesa", "rosa", "branco", "laranja"][i]}`);
  b.addEventListener("click", () => shopSend({ do: "color", color: i }));
  $("shopColors").append(b);
});
for (const [id, item] of Object.entries(SHOP_ITEMS)) {
  const b = el("button"), c = el("canvas");
  b.type = "button";
  b.dataset.id = id;
  c.width = CAPY.w; c.height = CAPY.h;
  b.append(c, el("span", "", item.name), el("small"));
  b.addEventListener("click", () => pickItem(id));
  $("shopItems").append(b);
}
$("shopBuy").addEventListener("click", () => shopSend({ do: "buy", item: trying }));
$("shopClose").addEventListener("click", () => shopBox.close());
// Clicar fora também sai. As bordas da janela contam como dentro, por isso a conta.
for (const box of [shopBox, photoBox]) {
  box.addEventListener("pointerdown", (e) => {
    const r = box.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) box.close();
  });
}

let openFrame = -1;
function openPhoto(frame) {
  letGo();
  openFrame = frame;
  $("photoError").textContent = "";
  fillPhotoBox();
  photoBox.showModal();
}
function fillPhotoBox() {
  const p = photos.get(openFrame);
  $("photoTitle").textContent = p ? `Foto de ${p.by}` : "Moldura vazia";
  $("photoText").textContent = p
    ? "Qualquer pessoa na casinha pode trocar ou remover esta foto."
    : "Todo mundo que entrar na casinha vê a foto que você puser aqui, e pode trocar.";
  $("photoImg").hidden = !p;
  if (p) { $("photoImg").src = p.img.src; $("photoImg").alt = `Foto de ${p.by}`; }
  $("photoPick").textContent = p ? "Trocar foto" : "Escolher foto";
  $("photoRemove").hidden = !p;
}

/** Corta no formato da moldura e reduz. Redesenhar também apaga o GPS e outros dados do arquivo. */
async function shrink(file, frame) {
  const f = FRAMES[frame], ratio = (f.w - FRAME_EDGE * 2) / (f.h - FRAME_EDGE * 2);
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const w = Math.min(bmp.width, bmp.height * ratio), h = w / ratio;
  const c = document.createElement("canvas");
  c.width = Math.round(ratio >= 1 ? 480 : 480 * ratio);
  c.height = Math.round(ratio >= 1 ? 480 / ratio : 480);
  const g = c.getContext("2d");
  g.imageSmoothingQuality = "high";
  g.fillStyle = "#fff6e3"; // fundo para imagens transparentes
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, (bmp.width - w) / 2, (bmp.height - h) / 2, w, h, 0, 0, c.width, c.height);
  return new Promise((done, fail) => c.toBlob((b) => (b ? done(b) : fail()), "image/jpeg", 0.82));
}

async function changePhoto(method, file) {
  const frame = openFrame, buttons = [$("photoPick"), $("photoRemove")];
  $("photoError").textContent = "";
  for (const b of buttons) b.disabled = true;
  try {
    const body = file && await shrink(file, frame)
      .catch(() => { throw new Error("Não deu para abrir essa imagem. Tente uma foto JPG ou PNG."); });
    const res = await fetch(`/fotos/${frame}`, { method, body, headers: { "x-capivara-id": device } })
      .catch(() => { throw new Error("Sem conexão com o servidor. Tente de novo."); });
    if (!res.ok) throw new Error(await res.text());
    photoBox.close();
  } catch (e) {
    $("photoError").textContent = e.message;
  } finally {
    for (const b of buttons) b.disabled = false;
  }
}
$("photoPick").addEventListener("click", () => photoFile.click());
photoFile.addEventListener("change", () => {
  const [file] = photoFile.files;
  photoFile.value = ""; // permite escolher o mesmo arquivo de novo
  if (file) changePhoto("PUT", file);
});
$("photoRemove").addEventListener("click", () => changePhoto("DELETE"));
$("photoClose").addEventListener("click", () => photoBox.close());

function showJoin(error = "") {
  letGo();
  hideToast();
  $("error").textContent = error;
  $("enter").disabled = false;
  joinForm.hidden = false;
  nameInput.focus();
}

joinForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const name = cleanName(nameInput.value);
  if (!name) return showJoin("Escolha um nome para a sua capivara.");
  store.set("capivara:nome", name);
  $("error").textContent = "";
  $("enter").disabled = true;
  wanted = name;
  connect();
});

nameInput.maxLength = NAME_MAX;
sayInput.maxLength = CHAT_MAX;
nameInput.value = store.get("capivara:nome") ?? "";
$("prize").getContext("2d").drawImage(COLA, 0, 0);
$("prizeGold").getContext("2d").drawImage(drinkFor(0), 0, 0);
for (const [art, y] of [[JAW_TOP, 0], [JAW_BOTTOM, 15]]) $("biteArt").getContext("2d").drawImage(art, 0, y);
$("godArt").getContext("2d").drawImage(GODVARA, 0, 0);
if (matchMedia("(pointer: fine)").matches) nameInput.focus();

// O admin mandou atualizar a tela: entra de novo com o mesmo nome.
let back = null;
try {
  back = sessionStorage.getItem("capivara:voltar");
  sessionStorage.removeItem("capivara:voltar");
} catch {}
if (back) {
  nameInput.value = back;
  joinForm.requestSubmit();
}
requestAnimationFrame(frame);
