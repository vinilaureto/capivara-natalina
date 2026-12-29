// Teste de ponta a ponta: sobe o jogo com `wrangler dev`, conecta capivaras de
// mentira e confere nascimento, coleta, disputa de nomes e placar salvo.
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { cleanName, freeSpot, step, BITE_WAIT_MS, OBSTACLES, SNOWMAN, PLAYER_R } from "../public/shared.js";

const PORT = 8799;
const ADMIN = "senha-só-do-teste";
const state = mkdtempSync(join(tmpdir(), "capivara-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server;

async function boot(gold) {
  server = spawn("node_modules/.bin/wrangler",
    ["dev", "--port", PORT, "--persist-to", state, "--var", `GOLD_CHANCE:${gold}`, "--var", "SNOW_CHANCE:1", "--var", `ADMIN_SENHA:${ADMIN}`, "--show-interactive-dev-session=false", "--inspector-port", "0"],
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
      if (m.t === "s") for (const p of m.p) if (p[0] === this.id) [, this.x, this.y] = p;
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
      this.go(it.x - x, it.y - y);
      await sleep(120);
      if (!arrived() && Math.hypot(this.x - x, this.y - y) < 4) {
        const a = Math.random() * 6.28;
        this.go(Math.cos(a), Math.sin(a));
        await sleep(400);
      }
    }
    this.go(0, 0);
  }
  row(name) { return this.board.find((r) => r.name === name); }
}
const ok = (t) => console.log("ok  ", t);

try {
  assert.equal(cleanName("  Vó   Capi\u200b \n"), "Vó Capi");
  assert.equal(cleanName("\u200b  "), "");
  for (let i = 0; i < 3000; i++) {
    const p = freeSpot(), a = Math.random() * 6.28;
    for (let k = 0; k < 60; k++) step(p, Math.cos(a), Math.sin(a));
    for (const o of OBSTACLES) if (o.r) assert(Math.hypot(p.x - o.x, p.y - o.y) > o.r + PLAYER_R - 3, "atravessou " + o.type);
  }
  ok("nomes limpos e obstáculos sólidos");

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

  for (const path of ["/admin/mensagem", "/admin/atualizar"]) {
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
  ok(`panetone a cada 5s (intervalos: ${gaps.join(", ")} ms)`);

  const target = [...ana.items.values()][0];
  await Promise.all([ana.walkTo(target), bia.walkTo(target)]);
  await sleep(200);
  const wins = ana.log.filter((m) => m.t === "got" && m.id === target.id);
  assert.equal(wins.length, 1);
  assert.deepEqual(wins.map((w) => w.by), bia.log.filter((m) => m.t === "got" && m.id === target.id).map((w) => w.by));
  ok("disputa: só uma leva, e as duas veem a mesma vencedora");

  const near = (a, b) => a.walkTo(b, () => Math.hypot(a.x - b.x, a.y - b.y) < 12);
  const caio = new Bot("Caio");
  await caio.wait("welcome");
  await Promise.all([near(bia, ana), near(caio, ana), sleep(5300)]); // espera a proteção de quem entrou
  const bites = () => ana.log.filter((m) => m.t === "bite");
  const scores = () => ana.board.map((r) => r.score).reduce((a, b) => a + b);
  const collected = () => ana.log.filter((m) => m.t === "got").reduce((a, m) => a + m.pts, 0);
  const others = scores() - collected();
  ana.send({ t: "bite" }); ana.send({ t: "bite" });
  await sleep(200);
  assert.equal(bites().length, 1, "mordeu sem recarregar");
  const [victim, third] = bites()[0].id === bia.id ? [bia, caio] : [caio, bia];
  assert.equal(bites()[0].id, victim.id);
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
  const caioBack = new Bot("Caio");
  const { bite: left } = await caioBack.wait("welcome");
  assert(left > 0 && left < BITE_WAIT_MS, "voltar ao jogo zerou a recarga");
  caioBack.ws.close();
  ok("proteção, recarga ao errar e pontos intactos");
  await sleep(1300);

  if (!ana.row("Ana").score) await ana.walkTo([...ana.items.values()][0]);
  await sleep(200);
  const saved = ana.row("Ana").score;
  assert(saved >= 1);
  ana.ws.close();
  await sleep(500);
  assert.equal(bia.row("Ana").id, null);
  assert.equal(bia.row("Ana").score, saved);
  ok("quem sai continua no placar com os pontos");
  bia.ws.close();

  const { pending } = await (await admin(ADMIN)).json();
  assert(pending >= 2, "sem D1, as mudanças deveriam esperar na fila");
  ok("com o D1 fora do ar o jogo segue e guarda as mudanças na fila");

  await halt();
  // Volta o banco ao formato de antes do D1, com um jogador antigo que nunca mais entrou.
  room((db) => db.exec(`
    DROP TRIGGER placar_novo; DROP TRIGGER placar_mudou; DROP TABLE pendentes;
    INSERT INTO placar VALUES ('vó zilá', 'Vó Zilá', 321, 7, 1000);
  `));
  wrangler("d1", "migrations", "apply", "DB");
  await boot(1);
  await admin(ADMIN); // basta abrir o /admin para a sala acordar
  await sleep(4000);
  const oldRows = d1();
  assert.equal(oldRows.get("ana").pontos, saved);
  assert.deepEqual({ ...oldRows.get("vó zilá") }, { chave: "vó zilá", nome: "Vó Zilá", pontos: 321, dourados: 7, visto_em: 1000 });
  assert.equal((await (await admin(ADMIN)).json()).pending, 0);
  ok("placar antigo vai inteiro para o D1");

  const back = new Bot("ana", "celular");
  await back.wait("board");
  assert.equal(back.row("ana").score, saved);
  assert(back.row("Bia"), "Bia sumiu do placar");
  ok("placar sobrevive a reiniciar o servidor");

  const gold = (await back.wait("item")).item;
  assert.equal(gold.gold, true);
  await back.walkTo(gold);
  await sleep(200);
  const g = back.log.find((m) => m.t === "got" && m.id === gold.id);
  assert.equal(g.pts, 10);
  assert(back.row("ana").score >= saved + 10 && back.row("ana").gold >= 1);
  ok("panetone de ouro vale 10");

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
  const second = back.log.findLast((m) => m.t === "bite");
  assert.deepEqual([second.by, second.snow], [dudu.id, true]);
  assert.equal(dropped().length, 1, "o boneco deveria descansar para a sala toda");
  dudu.ws.close();
  ok("boneco de neve solta um panetone comum e descansa");

  back.ws.send("{lixo"); back.ws.send("null"); back.go("x", 1e999);
  await sleep(300);
  assert.equal(back.ws.readyState, WebSocket.OPEN);
  ok("mensagens inválidas são ignoradas");

  const again = new Bot("ana", "celular");
  await again.wait("welcome");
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
  assert(copy.get("ana").pontos >= saved + 10);
  ok("pontos feitos durante o jogo chegam ao D1, iguais aos da sala");
  console.log("\nTudo certo.");
} catch (e) {
  console.error("\nFALHOU:", e);
  process.exitCode = 1;
} finally {
  await halt();
  rmSync(state, { recursive: true, force: true });
}
process.exit();
