// Teste de ponta a ponta: sobe o jogo com `wrangler dev`, conecta capivaras de
// mentira e confere nascimento, coleta, disputa de nomes e placar salvo.
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import {
  cleanName, freeSpot, step, BITE_WAIT_MS, OBSTACLES, SNOWMAN, HOUSE_OBSTACLES, HOUSE, OUTSIDE, HOUSE_SPAWN_MS, PLAYER_R, inSea, onFloat, FLOAT, SHOP, SHOP_ITEMS, atShop,
} from "../public/shared.js";

const PORT = 8799;
const ADMIN = "senha-só-do-teste";
const state = mkdtempSync(join(tmpdir(), "capivara-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server;

// Nas partidas comuns o caranguejo fica fora: as capivaras de mentira param no mar sem querer.
async function boot(gold, crab = 3_600_000, stuck = 10_000) {
  server = spawn("node_modules/.bin/wrangler",
    ["dev", "--port", PORT, "--persist-to", state, "--var", `GOLD_CHANCE:${gold}`, "--var", "SNOW_CHANCE:1", "--var", `ADMIN_SENHA:${ADMIN}`, "--var", `CRAB_MS:${crab}`, "--var", `STUCK_MS:${stuck}`, "--show-interactive-dev-session=false", "--inspector-port", "0"],
    { stdio: ["ignore", "pipe", "pipe"], detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: "false" } });
  let output = "";
  server.stdout.on("data", (d) => { output += d; });
  server.stderr.on("data", (d) => { output += d; });
  for (let i = 0; i < 50 && server.exitCode === null; i++) {
    try { if ((await fetch(`http://localhost:${PORT}/`)).ok) return; } catch {}
    await sleep(500);
  }
  throw new Error("wrangler dev não subiu:\n" + output.slice(-2000));
}
async function halt() {
  if (!server) return;
  if (server.exitCode === null) {
    const done = new Promise((r) => server.once("exit", r));
    try { process.kill(-server.pid, "SIGTERM"); } catch {}
    await done;
  }
  server = null;
  await sleep(500);
}

const wrangler = (...args) => execFileSync("node_modules/.bin/wrangler",
  [...args, "--local", "--persist-to", state], { encoding: "utf8", env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" } });
/** Placar gravado no D1 local: chave -> linha. */
function d1() {
  const out = wrangler("d1", "execute", "DB", "--json", "--command", "SELECT * FROM placar");
  return new Map(JSON.parse(out.slice(out.indexOf("[")))[0].results.map((r) => [r.chave, r]));
}
/** Abre o banco do Durable Object com o servidor parado. */
function room(use) {
  const dir = join(state, "v3/do/capivara-natalina-Sala");
  const db = new DatabaseSync(join(dir, readdirSync(dir).find((f) => /^[0-9a-f]{64}\.sqlite$/.test(f))));
  try { return use(db); } finally { db.close(); }
}

class Bot {
  constructor(name, id = name) {
    this.log = []; this.items = new Map(); this.s = 0;
    this.ws = new WebSocket(`ws://localhost:${PORT}/ws`);
    this.ws.onopen = () => this.send({ t: "join", name, id });
    this.ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      m.at = Date.now();
      this.log.push(m);
      if (m.t === "welcome") {
        this.id = m.you;
        for (const i of m.items) this.items.set(i.id, i);
        Object.assign(this, m.players.find((p) => p.id === m.you) && { x: m.players.find((p) => p.id === m.you).x, y: m.players.find((p) => p.id === m.you).y });
      }
      if (m.t === "item") this.items.set(m.item.id, m.item);
      if (m.t === "got" || m.t === "gone") this.items.delete(m.id);
      if (m.t === "s") for (const p of m.p) if (p[0] === this.id) [, this.x, this.y, , , , , this.room] = p;
      if (m.t === "board") this.board = m.rows;
    };
  }
  send(m) { this.ws.send(JSON.stringify(m)); }
  go(dx, dy) { this.send({ t: "in", s: ++this.s, dx, dy }); }
  async wait(t, ms = 8000) {
    for (let i = 0; i < ms / 20; i++) {
      const m = this.log.find((x) => x.t === t);
      if (m) return m;
      await sleep(20);
    }
    throw new Error(`não recebeu "${t}"`);
  }
  // Anda até o alvo; se empacar num obstáculo, desvia para um lado aleatório.
  async walkTo(it, arrived = () => !this.items.has(it.id)) {
    const end = Date.now() + 25000;
    while (!arrived()) {
      assert(Date.now() < end, "não alcançou o alvo");
      const { x, y } = this;
      // Entrou na casinha sem querer: sai pelo capacho antes de continuar.
      if (this.room === HOUSE && it.room !== HOUSE) this.go(Math.abs(320 - x) > 10 ? 320 - x : 0, 304 - y + 1);
      else this.go(it.x - x, it.y - y);
      await sleep(120);
      if (!arrived() && Math.hypot(this.x - x, this.y - y) < 4) {
        const a = Math.random() * 6.28;
        this.go(Math.cos(a), Math.sin(a));
        await sleep(400);
      }
    }
    this.go(0, 0);
  }
  /** Segue o caminho calculado: dentro da casinha há móveis demais para ir reto. */
  async follow(to, done = () => false) {
    const end = Date.now() + 25000;
    let path = null, at = 0, best = 0, moved = 0;
    while (!done() && Math.hypot(this.x - to.x, this.y - to.y) > 8) {
      assert(Date.now() < end, "ficou presa entre os móveis");
      // Calcular o caminho é pesado no mapa grande: só de novo se parar de avançar.
      if (!path || Date.now() - moved > 700) {
        path = route(this, to);
        assert(path, "não há caminho até o alvo");
        at = best = 0;
        moved = Date.now();
      }
      while (at < path.length - 1 && Math.hypot(this.x - path[at].x, this.y - path[at].y) < 9) at++;
      if (at > best) { best = at; moved = Date.now(); }
      this.go((path[at].x - this.x) / 8, (path[at].y - this.y) / 8);
      await sleep(50);
    }
    this.go(0, 0);
  }
  row(name) { return this.board.find((r) => r.name === name); }
}
/** Menor caminho até chegar a `reach` do alvo, na mesma sala; null se for impossível. */
function route(from, to, reach = 6) {
  const start = { x: from.x, y: from.y, room: from.room };
  const id = (p) => `${Math.round(p.x / 4)},${Math.round(p.y / 4)}`;
  const seen = new Set([id(start)]), queue = [start];
  for (let p; (p = queue.shift());) {
    if (Math.hypot(p.x - to.x, p.y - to.y) < reach) {
      const path = [];
      for (; p; p = p.prev) path.unshift(p);
      return path;
    }
    for (let a = 0; a < 8; a++) {
      const n = { x: p.x, y: p.y, room: p.room, prev: p };
      for (let i = 0; i < 2; i++) step(n, Math.cos((a * Math.PI) / 4), Math.sin((a * Math.PI) / 4));
      if (n.room !== start.room || seen.has(id(n))) continue;
      seen.add(id(n));
      queue.push(n);
    }
  }
  return null;
}
const ok = (t) => console.log("ok  ", t);

try {
  assert.equal(cleanName("  Vó   Capi\u200b \n"), "Vó Capi");
  assert.equal(cleanName("\u200b  "), "");
  for (let i = 0; i < 3000; i++) {
    const p = freeSpot(), a = Math.random() * 6.28;
    for (let k = 0; k < 60; k++) step(p, Math.cos(a), Math.sin(a));
    for (const o of p.room === HOUSE ? HOUSE_OBSTACLES : OBSTACLES) if (o.r) assert(Math.hypot(p.x - o.x, p.y - o.y) > o.r + PLAYER_R - 3, "atravessou " + o.type);
  }
  ok("nomes limpos e obstáculos sólidos");

  const walk = (p, dx, dy, n) => { for (let i = 0; i < n; i++) step(p, dx, dy); return p; };
  // A casinha tem que existir em qualquer tema: sem ela não há como entrar no quarto.
  const cabin = OBSTACLES.find((o) => o.type === "cabin");
  assert(cabin, "o mapa ficou sem a casinha");
  const front = { x: cabin.x, y: cabin.y + 38 };
  const guest = walk({ ...front }, 0, -1, 9);
  assert.equal(guest.room, HOUSE, "não entrou pela porta");
  assert.equal(walk(guest, 0, 1, 6).room, OUTSIDE, "não saiu pelo capacho");
  assert.equal(walk(guest, 0, 1, 10).room, OUTSIDE, "voltou para dentro sozinha");
  assert.notEqual(walk({ x: cabin.x - 28, y: front.y }, 0, -1, 30).room, HOUSE, "entrou pela parede");
  assert.notEqual(walk({ x: cabin.x, y: cabin.y - 52 }, 0, -1, 30).room, HOUSE, "entrou por trás da casa");
  assert.notEqual(walk({ x: cabin.x + 32, y: cabin.y + PLAYER_R }, -Math.SQRT1_2, -Math.SQRT1_2, 40).room, HOUSE, "entrou só de raspar na parede");
  // De qualquer lugar do mapa dá para chegar à porta, e quem sai não fica preso.
  const door = { ...front, room: OUTSIDE };
  for (let i = 0; i < 40; i++) {
    const spot = { ...freeSpot(), room: OUTSIDE };
    assert(route(spot, door), `a casinha ficou inacessível a partir de ${spot.x},${spot.y}`);
    assert(route(door, spot, 14), `quem sai da casinha não chega a ${spot.x},${spot.y}`);
  }

  // Todo item do quarto precisa ser alcançável e não cair em cima dos móveis.
  const inside = { x: 320, y: 290, room: HOUSE };
  for (let i = 0; i < 60; i++) {
    const spot = freeSpot(Math.random, HOUSE);
    assert(route(inside, spot, 14), `item preso no quarto em ${spot.x},${spot.y}`);
    for (const o of HOUSE_OBSTACLES) if (o.rw) assert(Math.abs(spot.x - o.x) > o.rw / 2 || spot.y > o.y || spot.y < o.y - o.rh, "item em cima de " + o.type);
  }
  const bed = HOUSE_OBSTACLES.find((o) => o.type === "bedFront");
  assert(route(inside, { x: bed.x, y: bed.y - 22 }), "não dá para se esconder na cama");
  ok("a porta da casinha leva ao quarto e o capacho leva de volta");

  // De propósito, a primeira partida roda sem a tabela no D1: o jogo tem que seguir.
  await boot(0);
  const ana = new Bot("Ana"), bia = new Bot("Bia");
  await ana.wait("welcome"); await bia.wait("welcome");
  await sleep(200);
  assert.deepEqual(ana.board.map((r) => r.name).sort(), ["Ana", "Bia"]);
  ok("duas capivaras se enxergam");

  const clone = new Bot("ANA", "outro-aparelho");
  assert.equal((await clone.wait("bye")).code, "nome");
  ok("nome em uso é recusado");

  ana.send({ t: "say", text: "  Feliz\n Natal! " + "x".repeat(200) });
  ana.send({ t: "say", text: "rápido demais" });
  bia.send({ t: "say", text: "   " });
  await sleep(300);
  const heard = bia.log.filter((m) => m.t === "say");
  assert.equal(heard.length, 1);
  assert.equal(heard[0].id, ana.id);
  assert(heard[0].text.startsWith("Feliz Natal! x") && heard[0].text.length === 80);
  ok("chat chega aos outros, com limite de tamanho e de repetição");

  ana.send({ t: "dance" });
  assert.deepEqual([(await bia.wait("dance")).id, bia.log.find((m) => m.t === "dance").on], [ana.id, true]);
  const late = new Bot("Tarde");
  assert.equal((await late.wait("welcome")).players.find((p) => p.name === "Ana").dance, true, "quem chega depois não vê a dança");
  late.ws.close();
  ana.go(1, 0); ana.go(0, 0);
  await sleep(200);
  assert.equal(bia.log.filter((m) => m.t === "dance").at(-1).on, false, "continuou dançando depois de andar");
  ok("dança aparece para todos, até para quem chega depois, e andar encerra");

  const admin = (pass, path = "/admin/conectados", body, type = "application/json") => fetch(`http://localhost:${PORT}${path}`, {
    method: body ? "POST" : "GET",
    body: body && JSON.stringify(body),
    headers: {
      ...(pass && { Authorization: "Basic " + Buffer.from(`admin:${pass}`).toString("base64") }),
      ...(body && { "Content-Type": type }),
    },
  });
  for (const path of ["/admin", "/admin/", "/admin/conectados"]) {
    assert.equal((await admin(null, path)).status, 401);
    assert.equal((await admin("errada", path)).status, 401);
  }
  assert.equal((await admin(ADMIN, "/admin")).status, 200);
  const { connections: list } = await (await admin(ADMIN)).json();
  assert.deepEqual(list.map((c) => c.name).sort(), ["Ana", "Bia"]);
  assert(list.every((c) => c.ip && c.since));
  assert(!JSON.stringify([ana.log, bia.log]).includes('"ip"'), "IP vazou para os jogadores");
  ok("/admin exige senha, lista IPs e não os revela aos jogadores");

  for (const path of ["/admin/mensagem", "/admin/atualizar", "/admin/placar", "/admin/aviso"]) {
    assert.equal((await admin(null, path, { text: "oi" })).status, 401);
    assert.equal((await admin(ADMIN, path, { text: "oi" }, "text/plain")).status, 415);
    assert.equal((await admin(ADMIN, path)).status, 405);
  }
  assert.equal((await admin(ADMIN, "/admin/mensagem", { text: "  " })).status, 400);
  ana.send({ t: "god", text: "falsa" }); ana.send({ t: "reload" });
  await sleep(200);
  assert(!bia.log.some((m) => m.t === "god" || m.t === "reload"), "jogador conseguiu usar comando do admin");
  assert.deepEqual(await (await admin(ADMIN, "/admin/mensagem", { text: " Paz\n na neve " + "x".repeat(300) })).json(), { sent: 2 });
  assert.deepEqual(await (await admin(ADMIN, "/admin/atualizar", {})).json(), { sent: 2 });
  for (const b of [ana, bia]) {
    const { text } = await b.wait("god");
    assert(text.startsWith("Paz na neve x") && text.length === 200);
    await b.wait("reload");
  }
  ok("Godvara e atualização chegam a todos, e só o admin manda");

  await sleep(15500);
  const times = ana.log.filter((m) => m.t === "item").map((m) => m.at);
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  assert(times.length >= 3 && gaps.every((g) => Math.abs(g - 5000) < 250), `intervalos: ${gaps}`);
  ok(`item a cada 5s (intervalos: ${gaps.join(", ")} ms)`);

  const target = [...ana.items.values()][0];
  await Promise.all([ana.walkTo(target), bia.walkTo(target)]);
  await sleep(200);
  const wins = ana.log.filter((m) => m.t === "got" && m.id === target.id);
  assert.equal(wins.length, 1);
  assert.deepEqual(wins.map((w) => w.by), bia.log.filter((m) => m.t === "got" && m.id === target.id).map((w) => w.by));
  ok("disputa: só uma leva, e as duas veem a mesma vencedora");

  const near = (a, b) => a.walkTo(b, () => Math.hypot(a.x - b.x, a.y - b.y) < 12);
  const leo = new Bot("Leo");
  await leo.wait("welcome");
  await Promise.all([near(bia, ana), near(leo, ana), sleep(5300)]); // espera a proteção de quem entrou
  const bites = () => ana.log.filter((m) => m.t === "bite");
  const scores = () => ana.board.map((r) => r.score).reduce((a, b) => a + b);
  const collected = () => ana.log.filter((m) => m.t === "got").reduce((a, m) => a + m.pts, 0);
  const others = scores() - collected();
  bia.send({ t: "dance" }); leo.send({ t: "dance" });
  await sleep(100);
  ana.send({ t: "bite" }); ana.send({ t: "bite" });
  await sleep(200);
  assert.equal(bites().length, 1, "mordeu sem recarregar");
  const [victim, third] = bites()[0].id === bia.id ? [bia, leo] : [leo, bia];
  assert.equal(bites()[0].id, victim.id);
  victim.send({ t: "dance" });
  await sleep(100);
  const dancing = (b) => ana.log.findLast((m) => m.t === "dance" && m.id === b.id).on;
  assert.deepEqual([dancing(victim), dancing(third)], [false, true], "a mordida deveria encerrar só a dança da vítima");
  const { x: stuckX, y: stuckY } = victim;
  const away = stuckX < 320 ? 1 : -1;
  victim.go(away, 0); victim.send({ t: "bite" });
  await sleep(600);
  assert.deepEqual([victim.x, victim.y], [stuckX, stuckY], "andou paralisada");
  assert.equal(bites().length, 1, "mordeu paralisada");
  await sleep(700);
  assert.notDeepEqual([victim.x, victim.y], [stuckX, stuckY], "não se soltou");
  ok("mordida paralisa, solta sozinha e precisa recarregar");

  await near(victim, ana);
  third.send({ t: "bite" });
  await sleep(100);
  assert.equal(bites()[1].id, ana.id, "deveria poupar quem está protegida");
  third.go(away, 0); // só a protegida fica ao alcance
  await sleep(700);
  third.go(0, 0);
  victim.send({ t: "bite" });
  await sleep(100);
  assert.equal(bites()[2].id, null, "mordeu quem estava protegida");
  victim.send({ t: "bite" });
  await sleep(100);
  assert.equal(bites().length, 3, "errar também deveria gastar a recarga");
  assert.equal(scores() - collected(), others, "mordida mexeu nos pontos");
  const leoBack = new Bot("Leo");
  const { bite: left } = await leoBack.wait("welcome");
  assert(left > 0 && left < BITE_WAIT_MS, "voltar ao jogo zerou a recarga");
  leoBack.ws.close();
  ok("proteção, recarga ao errar e pontos intactos");
  await sleep(1300);

  // Pela rede: a sala chega aos outros jogadores no pacote de posição.
  await ana.walkTo({ id: "porta", ...front }, () => ana.room === HOUSE || Math.hypot(ana.x - front.x, ana.y - front.y) < 5);
  for (let i = 0; i < 40 && ana.room !== HOUSE; i++) { ana.go((front.x - ana.x) / 40, -1); await sleep(100); }
  ana.go(0, 0);
  await sleep(200);
  assert.equal(ana.room, HOUSE);
  const seen = bia.log.filter((m) => m.t === "s").at(-1).p.find((p) => p[0] === ana.id);
  assert.equal(seen[7], HOUSE);
  assert(!ana.log.some((m) => m.t === "item" && m.item.room === HOUSE && m.at < ana.log.find((s) => s.t === "s" && s.p.some((p) => p[7] === HOUSE)).at), "caiu item no quarto vazio");
  for (let i = 0; i < HOUSE_SPAWN_MS / 100 + 20 && ![...ana.items.values()].some((it) => it.room === HOUSE); i++) await sleep(100);
  const treat = [...ana.items.values()].find((it) => it.room === HOUSE);
  assert(treat, "não caiu item no quarto");
  const kind = (it) => Object.keys(it).sort().join();
  assert.equal(kind(treat), kind([...ana.items.values()].find((it) => it.room === OUTSIDE)), "o item do quarto é diferente do de fora");
  await ana.follow(treat, () => !ana.items.has(treat.id));
  await sleep(200);
  assert.equal(ana.log.find((m) => m.t === "got" && m.id === treat.id).by, ana.id);

  const photo = (method, frame, id, body) => fetch(`http://localhost:${PORT}/fotos/${frame}`, { method, body, headers: { "x-capivara-id": id } });
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  assert.equal((await photo("PUT", 0, "Bia", jpeg)).status, 403, "quem está fora do quarto pôs foto");
  assert.equal((await photo("PUT", 0, "ninguém".normalize("NFD").replace(/[^a-z]/g, ""), jpeg)).status, 403);
  assert.equal((await photo("PUT", 999, "Ana", jpeg)).status, 404);
  assert.equal((await photo("PUT", 0, "Ana", new Uint8Array(200_001))).status, 413);
  assert.equal((await photo("PUT", 0, "Ana", "<svg onload=alert(1)>")).status, 415);
  await sleep(2100);
  assert.equal((await photo("PUT", 0, "Ana", jpeg)).status, 204);
  assert.equal((await photo("PUT", 1, "Ana", jpeg)).status, 429);
  await sleep(200);
  const wall = (b) => b.log.filter((m) => m.t === "photos").at(-1).list;
  assert.deepEqual(wall(ana), wall(bia));
  assert.deepEqual([wall(bia)[0].frame, wall(bia)[0].by], [0, "Ana"]);
  // Qualquer pessoa no quarto troca ou tira a foto de outra; de fora, não.
  assert.equal((await photo("DELETE", 0, "Bia")).status, 403, "quem está fora do quarto tirou foto");
  // Caio joga no mesmo navegador da Bia, em outra aba: ela fora, ele dentro.
  const caio = new Bot("Caio", "Bia");
  await caio.wait("welcome");
  await caio.walkTo({ id: "porta", ...front }, () => caio.room === HOUSE || Math.hypot(caio.x - front.x, caio.y - front.y) < 5);
  for (let i = 0; i < 40 && caio.room !== HOUSE; i++) { caio.go((front.x - caio.x) / 40, -1); await sleep(100); }
  assert.equal((await photo("PUT", 0, "Bia", jpeg)).status, 204, "não deu para trocar a foto de outra pessoa");
  await sleep(200);
  assert.equal(wall(bia)[0].by, "Caio");
  assert.equal((await photo("DELETE", 0, "Ana")).status, 204, "não deu para tirar a foto de outra pessoa");
  await sleep(200);
  assert.equal(wall(bia).length, 0);
  await sleep(2000);
  assert.equal((await photo("PUT", 0, "Bia", jpeg)).status, 204);
  caio.ws.close();
  const got = await fetch(`http://localhost:${PORT}/fotos/0`);
  assert.equal(got.headers.get("Content-Type"), "image/jpeg");
  assert.deepEqual(new Uint8Array(await got.arrayBuffer()), jpeg);
  assert.equal((await admin(null, "/admin/tirar-foto", { frame: 0 })).status, 401);
  assert.deepEqual(await (await admin(ADMIN, "/admin/tirar-foto", { frame: 0 })).json(), { removed: true });
  await sleep(2100);
  assert.equal(wall(bia).length, 0);
  assert.equal((await photo("PUT", 2, "Ana", jpeg)).status, 204);
  ok("fotos: quem está no quarto troca ou tira qualquer uma, e o /admin também tira");

  // Espera o segundo item do quarto para medir o intervalo.
  const drops = () => ana.log.filter((m) => m.t === "item" && m.item.room === HOUSE).map((m) => m.at);
  for (let i = 0; i < HOUSE_SPAWN_MS / 100 + 20 && drops().length < 2; i++) await sleep(100);
  const [first, second] = drops();
  assert(Math.abs(second - first - HOUSE_SPAWN_MS) < 250, `intervalo no quarto: ${second - first}`);

  await ana.follow({ x: 320, y: 292 });
  // Nina fica nas mesmas coordenadas, só que do lado de fora.
  const nina = new Bot("Nina");
  await nina.wait("welcome");
  await nina.walkTo({ x: ana.x, y: ana.y, room: OUTSIDE }, () => nina.room !== HOUSE && Math.hypot(nina.x - ana.x, nina.y - ana.y) < 12);
  nina.send({ t: "bite" });
  await sleep(150);
  const wallBite = ana.log.findLast((m) => m.t === "bite");
  assert.equal(wallBite.by, nina.id);
  assert.notEqual(wallBite.id, ana.id, "mordeu através da parede da casinha");
  nina.ws.close();
  ok("mordida não atravessa a parede da casinha");
  for (let i = 0; i < 100 && ana.room === HOUSE; i++) {
    const off = 320 - ana.x;
    ana.go(Math.abs(off) > 10 ? off : 0, Math.abs(off) > 10 ? 0 : 1);
    await sleep(60);
  }
  ana.go(0, 0);
  assert.equal(ana.room, OUTSIDE);
  ok("casinha: entrar e sair funciona pela rede, e com alguém dentro cai item a cada 10s");

  if (!ana.row("Ana").score) await ana.walkTo([...ana.items.values()].find((it) => it.room === OUTSIDE));
  await sleep(200);
  const saved = ana.row("Ana").score;
  assert(saved >= 1);
  ana.ws.close();
  await sleep(500);
  assert.equal(bia.row("Ana").id, null);
  assert.equal(bia.row("Ana").score, saved);
  ok("quem sai continua no placar com os pontos");

  assert.equal((await admin(ADMIN, "/admin/placar", { hidden: "sim" })).status, 400);
  assert.equal((await admin(ADMIN, "/admin/aviso", { text: "  " })).status, 400);
  assert.equal((await admin(ADMIN, "/admin/aviso", {})).status, 400);
  assert.deepEqual(await (await admin(ADMIN, "/admin/placar", { hidden: true })).json(), { sent: 1 });
  assert.deepEqual(await (await admin(ADMIN, "/admin/aviso", { text: " Manutenção\n às 18h " })).json(), { sent: 1 });
  assert.equal((await bia.wait("notice")).text, "Manutenção às 18h");
  await sleep(200);
  assert.deepEqual(bia.board, []);
  ok("admin oculta o placar e fixa um aviso");
  bia.ws.close();

  const { pending } = await (await admin(ADMIN)).json();
  assert(pending >= 2, "sem D1, as mudanças deveriam esperar na fila");
  ok("com o D1 fora do ar o jogo segue e guarda as mudanças na fila");

  await halt();
  // Volta o banco ao formato de antes do D1, com um jogador antigo que nunca mais entrou.
  room((db) => db.exec(`
    DROP TRIGGER placar_novo; DROP TRIGGER placar_mudou; DROP TABLE pendentes;
    ALTER TABLE placar DROP COLUMN mordidas;
    INSERT INTO placar VALUES ('vó zilá', 'Vó Zilá', 321, 7, 1000);
  `));
  wrangler("d1", "migrations", "apply", "DB");
  await boot(1);
  await admin(ADMIN); // basta abrir o /admin para a sala acordar
  await sleep(4000);
  const oldRows = d1();
  assert.equal(oldRows.get("ana").pontos, saved);
  assert.deepEqual({ ...oldRows.get("vó zilá") }, { chave: "vó zilá", nome: "Vó Zilá", pontos: 321, dourados: 7, visto_em: 1000, mordidas: 0 });
  assert.equal((await (await admin(ADMIN)).json()).pending, 0);
  ok("placar antigo vai inteiro para o D1");

  const back = new Bot("ana", "celular");
  const hiddenBoard = await back.wait("board");
  assert.equal(hiddenBoard.hidden, true);
  assert.deepEqual(hiddenBoard.rows, []);
  assert.equal((await back.wait("welcome")).notice, "Manutenção às 18h");
  await admin(ADMIN, "/admin/aviso", { text: null });
  assert.equal((await back.wait("notice")).text, "");
  ok("placar oculto e aviso sobrevivem a reiniciar, e o aviso pode ser removido");
  await admin(ADMIN, "/admin/placar", { hidden: false });
  await sleep(200);
  assert.equal(back.row("ana").score, saved);
  assert(back.row("Bia"), "Bia sumiu do placar");
  assert.equal((await back.wait("photos")).list[0].frame, 2);
  assert.equal((await fetch(`http://localhost:${PORT}/fotos/2`)).status, 200);
  ok("placar e fotos sobrevivem a reiniciar o servidor");

  const gold = (await back.wait("item")).item;
  assert.equal(gold.gold, true);
  await admin(ADMIN, "/admin/placar", { hidden: true });
  await back.walkTo(gold);
  await sleep(200);
  assert.deepEqual(back.board, [], "pontos vazaram com o placar oculto");
  await admin(ADMIN, "/admin/placar", { hidden: false });
  await sleep(200);
  const g = back.log.find((m) => m.t === "got" && m.id === gold.id);
  assert.equal(g.pts, 10);
  assert(back.row("ana").score >= saved + 10 && back.row("ana").gold >= 1);
  ok("item de ouro vale 10, mesmo com o placar oculto");

  // A surpresa só existe nos temas com boneco de neve.
  if (SNOWMAN) {
    const dudu = new Bot("Dudu");
    await dudu.wait("welcome");
    const toSnow = (b) => b.walkTo(SNOWMAN, () => Math.hypot(b.x - SNOWMAN.x, b.y - SNOWMAN.y) < 24);
    await toSnow(back);
    const dropped = () => back.log.filter((m) => m.t === "item" && m.item.y === SNOWMAN.y + 6 && Math.abs(m.item.x - SNOWMAN.x) === 26);
    back.send({ t: "bite" });
    await sleep(150);
    assert.equal(back.log.findLast((m) => m.t === "bite").snow, true);
    assert.equal(dropped().length, 1, "o boneco não soltou o panetone");
    assert.equal(dropped()[0].item.gold, false);
    back.go(0, -1); // sai de perto, para Dudu morder o boneco e não a capivara
    await sleep(800);
    back.go(0, 0);
    await toSnow(dudu);
    dudu.send({ t: "bite" });
    await sleep(150);
    const lastBite = back.log.findLast((m) => m.t === "bite");
    assert.deepEqual([lastBite.by, lastBite.snow], [dudu.id, true]);
    assert.equal(dropped().length, 1, "o boneco deveria descansar para a sala toda");
    dudu.ws.close();
    ok("boneco de neve solta um panetone comum e descansa");
  }

  const wardrobe = () => back.log.findLast((m) => m.t === "wardrobe");
  const shop = async (msg) => { back.send({ t: "shop", ...msg }); await sleep(200); };
  await shop({ do: "color", color: 3 });
  assert(!back.log.some((m) => m.t === "look"), "comprou longe da lojinha");
  await back.follow(SHOP, () => atShop(back));
  await shop({ do: "open" });
  const points = back.row("ana").score;
  assert.equal(wardrobe().balance, points);
  await shop({ do: "color", color: 3 });
  await shop({ do: "color", color: 99 });
  await shop({ do: "wear", item: "coroa" });
  await shop({ do: "buy", item: "constructor" });
  assert(back.row("ana").gold < SHOP_ITEMS.coroa.price);
  await shop({ do: "buy", item: "coroa" });
  await shop({ do: "buy", item: "flor" });
  await shop({ do: "buy", item: "flor" });
  assert.deepEqual([wardrobe().owned, wardrobe().balance], [["flor"], points - SHOP_ITEMS.flor.price], "cobrou errado");
  assert.deepEqual(back.log.findLast((m) => m.t === "look").look, { color: 3, head: "flor" });
  assert.equal(back.row("ana").score, points - SHOP_ITEMS.flor.price, "a compra não saiu do placar");
  ok("lojinha: cor grátis, a compra sai do placar, não cobra duas vezes e só funciona no balcão");

  back.ws.send("{lixo"); back.ws.send("null"); back.go("x", 1e999);
  await sleep(300);
  assert.equal(back.ws.readyState, WebSocket.OPEN);
  ok("mensagens inválidas são ignoradas");

  const again = new Bot("ana", "celular");
  assert.deepEqual((await again.wait("welcome")).players.find((p) => p.name === "ana").look, { color: 3, head: "flor" }, "esqueceu a roupa");
  assert.equal((await back.wait("bye")).code, "trocado");
  ok("mesma pessoa em outra aba assume o lugar");
  again.ws.close();

  await sleep(4000);
  assert.equal((await (await admin(ADMIN)).json()).pending, 0);
  const copy = d1();
  await halt();
  const official = room((db) => db.prepare("SELECT * FROM placar").all());
  assert.equal(official.length, copy.size);
  for (const r of official) assert.deepEqual({ ...copy.get(r.chave) }, { ...r });
  assert(copy.get("ana").pontos >= saved + 10 - SHOP_ITEMS.flor.price);
  ok("pontos feitos durante o jogo chegam ao D1, iguais aos da sala");

  room((db) => db.exec("UPDATE placar SET dourados = 25 WHERE chave = 'ana'"));
  await boot(0, 2500, 4000);
  const swimmer = new Bot("ana", "celular");
  await swimmer.wait("board");
  const rich = swimmer.row("ana").score;
  await swimmer.follow(SHOP, () => atShop(swimmer));
  const richer = swimmer.row("ana").score; // pode ter pego um item no caminho
  assert(richer >= rich);
  swimmer.send({ t: "shop", do: "buy", item: "coroa" });
  await sleep(200);
  assert.deepEqual([swimmer.row("ana").gold, swimmer.row("ana").score], [25 - SHOP_ITEMS.coroa.price, richer], "a coroa deve custar só ouro");
  // Parada na boia de flamingo, está a salvo.
  await swimmer.walkTo(FLOAT, () => Math.hypot(swimmer.x - FLOAT.x, swimmer.y - FLOAT.y) < 8);
  await sleep(4000);
  assert(!swimmer.log.some((m) => m.t === "pinch"), "o caranguejo beliscou em cima da boia");
  await swimmer.walkTo({ x: 490, y: 335 }, () => inSea(swimmer.x, swimmer.y) && !onFloat(swimmer));
  const before = swimmer.row("ana").score; // só agora: no caminho pode ter pego um item
  const pinch = await swimmer.wait("pinch");
  assert.deepEqual([pinch.id, pinch.ms, pinch.lost], [swimmer.id, 4000, 1]);
  await sleep(200);
  assert.equal(swimmer.row("ana").score, before - 1);
  const { x: sx, y: sy } = swimmer;
  swimmer.go(-1, 0);
  await sleep(500);
  assert.deepEqual([swimmer.x, swimmer.y], [sx, sy], "andou presa no caranguejo");
  // Recarregar a página não solta: volta no mesmo lugar, ainda presa.
  const escaped = new Bot("ana", "celular");
  const mine = (await escaped.wait("welcome")).players.find((p) => p.name === "ana");
  assert(mine.stuck > 0 && Math.hypot(mine.x - sx, mine.y - sy) < 1, "escapou do caranguejo recarregando a página");
  // Solta e parada na água: é beliscada de novo.
  await escaped.wait("free");
  await escaped.wait("pinch");
  await sleep(200);
  assert.equal(escaped.row("ana").score, before - 2);
  escaped.go(-1, 0);
  for (let i = 0; i < 60 && escaped.log.filter((m) => m.t === "free").length < 2; i++) await sleep(100);
  await sleep(500);
  assert(escaped.x < mine.x - 10, "continuou presa depois do tempo");
  const kept = escaped.row("ana").score; // pode ter pego um item na saída
  escaped.ws.close();
  await sleep(4000);
  assert.equal(d1().get("ana").pontos, kept, "o D1 não aceitou o ponto perdido");
  assert.equal(d1().get("ana").dourados, 25 - SHOP_ITEMS.coroa.price, "o D1 não aceitou o ouro gasto");
  ok("coroa custa drinks de ouro, e o D1 acompanha");
  ok("caranguejo belisca quem demora no mar, menos na boia: tira 1 ponto, prende e não solta quem recarrega");
  console.log("\nTudo certo.");
} catch (e) {
  console.error("\nFALHOU:", e);
  process.exitCode = 1;
} finally {
  await halt();
  rmSync(state, { recursive: true, force: true });
}
process.exit();
