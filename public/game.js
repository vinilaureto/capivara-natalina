import {
  WORLD, TICK, OBSTACLES, step, cleanName, cleanChat, NAME_MAX, CHAT_MAX,
  BITE_WAIT_MS, STUN_MS, SAFE_MS, SNOWMAN,
} from "./shared.js";
import {
  CAPY, capyFor, PANETONE, PANETONE_GOLD, GODVARA, drawObstacle, makeGround, GLOW, LIGHTS,
  JAW_TOP, JAW_BOTTOM, STAR,
} from "./art.js";

const $ = (id) => document.getElementById(id);
const game = $("game"), view = $("view"), joinForm = $("join"), nameInput = $("name");
const chat = $("chat"), sayInput = $("say"), talk = $("talk"), biteButton = $("bite");
const calm = matchMedia("(prefers-reduced-motion: reduce)");

const TICK_MS = TICK * 1000;
const DELAY_MS = 110; // os outros jogadores aparecem com este atraso, para o movimento ficar liso
const INK = "#1a1420";

// ---------- estado ----------

let ws = null, wanted = null, retry = 0, retryTimer = 0;
let myId = null;
const players = new Map(); // id -> { name, art, x, y, dir, moving, snaps, stun, safe, lunge, aim }
const items = new Map(); // id -> { x, y, gold, born }
let popups = [];
let chomps = []; // mordidas em cena: { x, y, hit, born }
let biteReady = 0; // quando a mordida recarrega

// Previsão local: posição já simulada e comandos que o servidor ainda não confirmou.
const me = { x: 0, y: 0, px: 0, py: 0, ex: 0, ey: 0, dir: 0 };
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
  talk.hidden = true;
  biteButton.hidden = true;
  hideGod();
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
      Object.assign(me, { x: p.x, y: p.y, px: p.x, py: p.y, ex: 0, ey: 0, dir: 0 });
      seq = 0; sentX = 0; sentY = 0;
      history = [{ seq: 0, dx: 0, dy: 0, ticks: 0 }];
      joinForm.hidden = true;
      talk.hidden = false;
      biteReady = performance.now() + (m.bite ?? 0);
      biteButton.hidden = false;
      nameInput.blur();
      hideToast();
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
      if (it) popups.push({ x: it.x, y: it.y - 18, text: `+${m.pts}`, gold: m.gold, mine: m.by === myId, born: performance.now() });
      if (m.gold) {
        const who = m.by === myId ? "Você pegou" : `${players.get(m.by)?.name ?? "Alguém"} pegou`;
        toast(`${who} o panetone de ouro!`, 3500);
      }
      break;
    }
    case "say": {
      const p = players.get(m.id);
      // Falas longas ficam mais tempo na tela.
      if (p) p.say = { text: m.text, until: performance.now() + 3500 + m.text.length * 60 };
      break;
    }
    case "bite": bitten(m); break;
    case "board": drawBoard(m.rows); break;
    case "god": showGod(m.text); break;
    case "reload":
      // Guarda o nome só para esta aba, para voltar direto ao jogo.
      try { sessionStorage.setItem("capivara:voltar", wanted); } catch {}
      location.reload();
      break;
  }
}

/** Mostra uma mordida que o servidor confirmou: em alguém, no boneco de neve ou no ar. */
function bitten({ by, id, snow }) {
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
    chomps.push({ x: at.x, y: at.y - 16, hit: !!target, born: now });
    popups.push({
      x: at.x, y: at.y - 48, text: victim ? "Nhac!" : snow ? "Brrr!" : "Errou!",
      mine: target && by === myId, bite: true, born: now + CLOSE_MS,
    });
  }
  if (id === myId) toast(`${biter?.name ?? "Alguém"} mordeu você!`, 2000);
}

const stunned = (p, now = performance.now()) => now < (p?.stun ?? 0);

function setPlayers(list) {
  const now = performance.now();
  const ids = new Set(list.map((p) => p.id));
  for (const id of players.keys()) if (!ids.has(id)) players.delete(id);
  for (const p of list) {
    if (!players.has(p.id)) {
      players.set(p.id, {
        ...p, art: capyFor(p.name), moving: false, snaps: [], phase: 0,
        stun: now + (p.stun ?? 0), safe: now + (p.safe ?? 0), lunge: -1e9,
      });
    }
  }
}

function snapshot(m) {
  const now = performance.now(), offset = now - m.n * TICK_MS;
  // Segue o pacote mais rápido; se a rede piorar, cede aos poucos.
  clock = clock === null ? offset : Math.min(clock + 0.3, offset);
  if (offset - clock > 500) clock = offset;

  for (const [id, x, y, dir, moving, ackSeq, ackTicks] of m.p) {
    if (id === myId) { reconcile(x, y, ackSeq, ackTicks); continue; }
    const p = players.get(id);
    if (!p) continue;
    p.snaps.push({ n: m.n, x, y, dir, moving });
    if (p.snaps.length > 20) p.snaps.shift();
  }
}

/** Parte da posição oficial e refaz os comandos que o servidor ainda não processou. */
function reconcile(x, y, ackSeq, ackTicks) {
  while (history.length > 1 && history[0].seq < ackSeq) history.shift();
  const fixed = { x, y }, stuck = stunned(players.get(myId));
  for (const h of history) {
    let n = h.ticks;
    if (h.seq === ackSeq) {
      n -= ackTicks;
      if (n < 0) { h.ticks = ackTicks; n = 0; }
    }
    if (!stuck && (h.dx || h.dy)) for (let i = 0; i < n; i++) step(fixed, h.dx, h.dy);
  }
  const dx = fixed.x - me.x, dy = fixed.y - me.y;
  me.x += dx; me.y += dy; me.px += dx; me.py += dy;
  // A diferença some suavemente na tela em vez de dar um tranco.
  if (Math.hypot(dx, dy) < 60) { me.ex -= dx; me.ey -= dy; }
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
  if (!chat.hidden) return; // digitando: as letras não movem a capivara
  if (e.key === "Enter" && !e.repeat && myId !== null) {
    e.preventDefault();
    return openChat();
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
  if (!joinForm.hidden || drag || e.button || e.target.closest(".board, .chat")) return;
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
  game.setPointerCapture(e.pointerId);
  stick.style.left = `${e.clientX}px`;
  stick.style.top = `${e.clientY}px`;
  knob.style.transform = "";
  stick.hidden = false;
});
game.addEventListener("pointermove", (e) => {
  if (e.pointerId !== drag?.id) return;
  const x = e.clientX - drag.x, y = e.clientY - drag.y, d = Math.hypot(x, y);
  if (d < 8) { drag.dx = drag.dy = 0; } else {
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
game.addEventListener("pointerup", endDrag);
game.addEventListener("pointercancel", endDrag);

function direction() {
  if (drag) return [drag.dx, drag.dy];
  let dx = 0, dy = 0;
  for (const code of held) { dx += KEYS[code][0]; dy += KEYS[code][1]; }
  dx = Math.sign(dx); dy = Math.sign(dy);
  return dx && dy ? [dx * Math.SQRT1_2, dy * Math.SQRT1_2] : [dx, dy];
}

/** Só avisa o servidor quando a direção muda. */
function sendDirection() {
  if (myId === null) return;
  const [dx, dy] = direction();
  if (dx === sentX && dy === sentY) return;
  sentX = dx; sentY = dy;
  history.push({ seq: ++seq, dx, dy, ticks: 0 });
  send({ t: "in", s: seq, dx, dy });
  if (dx || dy) me.dir = Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? 1 : 2) : (dy < 0 ? 3 : 0);
}

function localTick() {
  sendDirection();
  me.px = me.x; me.py = me.y;
  const h = history[history.length - 1];
  h.ticks++;
  if (!stunned(players.get(myId))) step(me, h.dx, h.dy);
}

// ---------- desenho ----------

const low = document.createElement("canvas");
low.width = WORLD.w;
low.height = WORLD.h;
const lg = low.getContext("2d");
const vg = view.getContext("2d");
const ground = makeGround();
let scale = 1, cssScale = 1;

// A tela interna é sempre um múltiplo inteiro do mapa: pixels do mesmo tamanho.
new ResizeObserver(() => {
  const r = view.getBoundingClientRect();
  cssScale = Math.max(r.width / WORLD.w, r.height / WORLD.h) || 1;
  scale = Math.max(1, Math.min(6, Math.ceil(cssScale * devicePixelRatio)));
  view.width = WORLD.w * scale;
  view.height = WORLD.h * scale;
}).observe(view);

const flakes = Array.from({ length: 90 }, () => ({
  x: Math.random() * WORLD.w, y: Math.random() * WORLD.h,
  v: 14 + Math.random() * 22, s: Math.random() < 0.25 ? 2 : 1, p: Math.random() * 7,
}));

/** Posição dos outros jogadores entre os dois pacotes mais próximos. */
function interpolate(p, now) {
  const s = p.snaps;
  if (!s.length) return;
  const n = (now - clock - DELAY_MS) / TICK_MS;
  let i = s.length - 1;
  while (i > 0 && s[i].n > n) i--;
  const a = s[i], b = s[i + 1];
  p.dir = a.dir;
  p.moving = !!a.moving;
  if (!b) { p.x = a.x; p.y = a.y; return; }
  // Parado não gera pacotes: o trecho só dura os últimos passos antes de `b`.
  const from = Math.max(a.n, b.n - 2);
  const t = Math.max(0, Math.min(1, (n - from) / (b.n - from)));
  p.x = a.x + (b.x - a.x) * t;
  p.y = a.y + (b.y - a.y) * t;
}

function shadow(x, y, rx, ry) {
  lg.fillStyle = "rgba(60,90,130,.35)";
  for (let i = -ry; i < ry; i++) {
    const half = Math.round(rx * Math.sqrt(1 - ((i + 0.5) / ry) ** 2));
    lg.fillRect(Math.round(x) - half, Math.round(y) + i, half * 2, 1);
  }
}

const CLOSE_MS = 110; // tempo até os dentes se encontrarem
const CHOMP_MS = 420; // duração da animação dos dentes
const LUNGE = [[0, 1], [-1, 0], [1, 0], [0, -1]]; // na ordem de `dir`

function drawPlayer(p, time, now) {
  const frame = p.moving ? [1, 0, 2, 0][Math.floor((time + p.id * 0.37) * 9) % 4] : 0;
  shadow(p.x, p.y, 12, 4);
  let x = Math.round(p.x), y = Math.round(p.y);
  const stuck = stunned(p, now), jump = (now - p.lunge) / 220;
  if (jump < 1) {
    const reach = Math.round(Math.sin(jump * Math.PI) * 7);
    x += Math.round(p.aim[0] * reach); y += Math.round(p.aim[1] * reach);
  }
  if (stuck && !calm.matches) x += Math.floor(now / 40) % 2 ? 1 : -1;
  if (stuck) drawStars(p, now, false);
  // Protegida: fica um pouco transparente, para ninguém achar que a mordida falhou.
  if (!stuck && now < p.safe) lg.globalAlpha = 0.85;
  // Amassa quando os dentes fecham e volta ao normal, com os pés no lugar.
  const hit = stuck ? (now - (p.stun - STUN_MS) - CLOSE_MS) / 160 : 1;
  const squash = hit > 0 && hit < 1 && !calm.matches ? Math.round(Math.sin(hit * Math.PI) * 6) : 0;
  lg.drawImage(p.art[p.dir][frame],
    x - CAPY.footX - squash / 2, y - CAPY.footY + 2 + squash, CAPY.w + squash, CAPY.h - squash);
  lg.globalAlpha = 1;
  if (stuck) drawStars(p, now, true);
}

/** Estrelas de tontura girando em volta do gorro: metade passa por trás dele. */
function drawStars(p, now, front) {
  for (let i = 0; i < 3; i++) {
    const t = (calm.matches ? 0.5 : now / 170) + i * 2.09;
    if (Math.sin(t) >= 0 !== front) continue;
    lg.drawImage(STAR, Math.round(p.x + Math.cos(t) * 15) - 4, Math.round(p.y - 27 + Math.sin(t) * 5) - 4);
  }
}

/** Dentes que se fecham sobre a vítima, com neve espirrando na batida. */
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
  lg.drawImage(it.gold ? PANETONE_GOLD : PANETONE, it.x - 11, Math.round(it.y - 19 - up));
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

function bubble(p, sizeCss) {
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
  const tail = 5 * u, above = (p.y - 38) * scale - px - tail - h;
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
  for (let i = 0; i < 4; i++) {
    const ty = below ? y - (i + 1) * u : y + h + i * u, half = (4 - i) * u;
    vg.fillStyle = INK;
    vg.fillRect(tx - half - u, ty, (half + u) * 2, u);
    vg.fillStyle = "#fffaf0";
    vg.fillRect(tx - half, ty, half * 2, u);
  }
  vg.fillStyle = INK;
  lines.forEach((l, i) => vg.fillText(l, x + w / 2, y + pad * 0.7 + lh * (i + 0.5)));
}

let last = performance.now(), acc = 0;

function frame(now) {
  const dt = Math.min(250, now - last);
  last = now;
  const time = now / 1000;

  if (myId !== null) {
    acc += dt;
    while (acc >= TICK_MS) { acc -= TICK_MS; localTick(); }
    const fade = Math.exp(-dt / 90), k = acc / TICK_MS;
    me.ex *= fade; me.ey *= fade;
    for (const [id, p] of players) {
      if (id !== myId) { interpolate(p, now); continue; }
      p.x = me.px + (me.x - me.px) * k + me.ex;
      p.y = me.py + (me.y - me.py) * k + me.ey;
      p.dir = me.dir;
      p.moving = !!(sentX || sentY) && !stunned(p, now);
    }
    drawBite(now);
  }

  lg.drawImage(ground, 0, 0);
  // Quem está mais embaixo no mapa aparece na frente.
  const scene = [
    ...OBSTACLES.map((o) => ({ y: o.y, draw: () => drawObstacle(lg, o, time) })),
    ...[...items.values()].map((it) => ({ y: it.y, draw: () => drawItem(it, now) })),
    ...[...players.values()].map((p) => ({ y: p.y, draw: () => drawPlayer(p, time, now) })),
  ].sort((a, b) => a.y - b.y);
  for (const s of scene) s.draw();

  lg.globalCompositeOperation = "multiply"; // fim de tarde
  lg.fillStyle = "#ccd0ec";
  lg.fillRect(0, 0, WORLD.w, WORLD.h);
  lg.globalCompositeOperation = "overlay";
  const glow = (x, y, r) => lg.drawImage(GLOW, x - r, y - r, r * 2, r * 2);
  LIGHTS.forEach(([x, y, r], i) => glow(x, y, r + (calm.matches ? 0 : Math.sin(time * 3 + i * 2) * 1.5)));
  for (const it of items.values()) if (it.gold) glow(it.x, it.y - 9, 34);
  lg.globalCompositeOperation = "source-over";
  chomps = chomps.filter((c) => now - c.born < CHOMP_MS);
  for (const c of chomps) drawChomp(c, now);

  if (!calm.matches) {
    lg.fillStyle = "#ffffff";
    for (const f of flakes) {
      f.y += (f.v * dt) / 1000;
      if (f.y > WORLD.h) { f.y = -2; f.x = Math.random() * WORLD.w; }
      lg.fillRect(Math.round(f.x + Math.sin(time + f.p) * 6), Math.round(f.y), f.s, f.s);
    }
  }

  vg.imageSmoothingEnabled = false;
  vg.drawImage(low, 0, 0, view.width, view.height);

  const size = Math.max(11, Math.min(17, 11 * cssScale));
  for (const [id, p] of players) if (id !== myId) label(p.name, p.x, p.y - 37, "#ffffff", size);
  const mine = players.get(myId);
  if (mine) label(mine.name, mine.x, mine.y - 37, "#ffd84d", size);

  for (const p of players.values()) {
    if (!p.say) continue;
    if (now > p.say.until) p.say = null;
    else bubble(p, size);
  }

  popups = popups.filter((p) => now - p.born < 1000);
  for (const p of popups) {
    if (now < p.born) continue;
    const t = (now - p.born) / 1000;
    vg.globalAlpha = Math.min(1, 2.5 * (1 - t));
    if (p.bite) {
      const pop = calm.matches ? 1 : 1 + Math.max(0, 1 - t * 7) * 0.5; // chega grande e assenta
      label(p.text, p.x, p.y - t * 8, p.mine ? "#ffd84d" : "#ffffff", size * 1.6 * pop, '"Pixelify Sans"');
    } else label(p.text, p.x, p.y - t * 22, p.gold || p.mine ? "#ffd84d" : "#ffffff", size * (p.gold ? 2 : 1.4));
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

function drawBoard(rows) {
  $("empty").hidden = rows.length > 0;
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
$("prize").getContext("2d").drawImage(PANETONE, 0, 0);
$("prizeGold").getContext("2d").drawImage(PANETONE_GOLD, 0, 0);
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
