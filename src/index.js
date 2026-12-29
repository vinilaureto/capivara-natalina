import { DurableObject } from "cloudflare:workers";
import {
  TICK, PICK_R, SPAWN_MS, GOLD_CHANCE, POINTS, GOLD_POINTS,
  BITE_R, BITE_WAIT_MS, STUN_MS, SAFE_MS, JOIN_SAFE_MS, SNOW_CHANCE, SNOW_WAIT_MS, SNOWMAN,
  step, freeSpot, cleanDir, cleanName, cleanChat, cleanGod, nameKey,
} from "../public/shared.js";
import { handleAdmin } from "./admin.js";

const MAX_CONNECTIONS = 60;
const MAX_ITEMS = 40; // sem ninguém coletando, os mais antigos somem
const SILENCE_MS = 90_000; // conexões mudas por mais tempo que isso caíram
const BOARD_SIZE = 50;
const CHAT_GAP_MS = 500; // intervalo mínimo entre falas da mesma capivara
const SAVE_MS = 2000; // junta as mudanças deste intervalo em uma só gravação no D1
const SAVE_RETRY_MS = 30_000; // espera para tentar de novo quando o D1 falha
const SAVE_BATCH = 500;
const ORIGIN_HEADER = "x-capivara-origem";
const TICK_MS = TICK * 1000;

export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);
    // Uma única sala: todo mundo joga no mesmo Durable Object.
    const sala = env.SALA.get(env.SALA.idFromName("principal"));
    if (/^\/admin(\/|$)/.test(pathname)) return handleAdmin(request, env, sala);
    if (pathname !== "/ws") {
      return new Response("Não encontrado", { status: 404 });
    }
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Esperava um WebSocket", { status: 426 });
    }
    // Sempre sobrescreve o cabeçalho, para ninguém forjar a própria origem.
    const { city, region, country, asOrganization } = request.cf ?? {};
    const headers = new Headers(request.headers);
    headers.set(ORIGIN_HEADER, encodeURIComponent(JSON.stringify({
      ip: request.headers.get("CF-Connecting-IP"), city, region, country, network: asOrganization,
    })));
    return sala.fetch(new Request(request, { headers }));
  },
};

export class Sala extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS placar (
        chave TEXT PRIMARY KEY,
        nome TEXT NOT NULL,
        pontos INTEGER NOT NULL DEFAULT 0,
        dourados INTEGER NOT NULL DEFAULT 0,
        visto_em INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS placar_pontos ON placar (pontos DESC);
    `);
    this.setupSaving();
    this.goldChance = Number(env.GOLD_CHANCE ?? GOLD_CHANCE);
    this.snowChance = Number(env.SNOW_CHANCE ?? SNOW_CHANCE);
    // Salvo, para o descanso continuar valendo se a sala esvaziar e sair da memória.
    this.snowReady = ctx.storage.kv.get("boneco") ?? 0;

    // chave -> quando pode morder de novo. Por nome, para recarregar a página não zerar.
    this.bites = new Map();
    this.conns = new Map(); // WebSocket -> { seen, since, origin, player | null }
    this.items = new Map(); // id -> { id, x, y, gold }
    this.nextId = 1;
    this.tick = 0;
    this.timer = null;
  }

  // ---------- cópia no D1 ----------

  // O placar oficial continua sendo o do Durable Object. Gatilhos anotam em
  // `pendentes` toda linha que mudar, na mesma transação; o alarme leva essas
  // linhas ao D1 e só as tira da fila depois que o D1 confirma. Se o D1 cair, o
  // jogo segue e nada se perde.
  setupSaving() {
    const ready = this.sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'pendentes'").toArray().length;
    if (!ready) {
      this.ctx.storage.transactionSync(() => {
        const mark = `
          INSERT INTO pendentes (chave) VALUES (new.chave)
          ON CONFLICT (chave) DO UPDATE SET versao = versao + 1;`;
        this.sql.exec(`
          CREATE TABLE pendentes (chave TEXT PRIMARY KEY, versao INTEGER NOT NULL DEFAULT 1);
          CREATE TRIGGER placar_novo AFTER INSERT ON placar BEGIN ${mark} END;
          CREATE TRIGGER placar_mudou AFTER UPDATE ON placar BEGIN ${mark} END;
        `);
        // Primeira vez: quem já tinha pontos antes do D1 existir também vai para a fila.
        this.sql.exec("INSERT INTO pendentes (chave) SELECT chave FROM placar");
      });
    }
    this.saveQueued = false;
    if (this.pending()) this.queueSave();
  }

  pending() {
    return this.sql.exec("SELECT COUNT(*) AS n FROM pendentes").one().n;
  }

  /** Chame depois de mudar o `placar`. */
  queueSave(ms = SAVE_MS) {
    if (this.saveQueued) return;
    this.saveQueued = true;
    this.ctx.storage.setAlarm(Date.now() + ms);
  }

  async alarm() {
    const rows = this.sql.exec(
      `SELECT p.chave, p.nome, p.pontos, p.dourados, p.visto_em, f.versao
       FROM pendentes f JOIN placar p ON p.chave = f.chave LIMIT ?`, SAVE_BATCH,
    ).toArray();
    let wait = SAVE_MS;
    try {
      if (rows.length) {
        // Grava totais, não somas: repetir o envio não duplica pontos. O MAX
        // impede que um placar zerado por engano apague os pontos do D1.
        await this.env.DB.prepare(
          `INSERT INTO placar (chave, nome, pontos, dourados, visto_em)
           SELECT value ->> 'chave', value ->> 'nome', value ->> 'pontos', value ->> 'dourados', value ->> 'visto_em'
           FROM json_each(?) WHERE true
           ON CONFLICT (chave) DO UPDATE SET
             nome = excluded.nome,
             pontos = MAX(pontos, excluded.pontos),
             dourados = MAX(dourados, excluded.dourados),
             visto_em = MAX(visto_em, excluded.visto_em)`,
        ).bind(JSON.stringify(rows)).run();
      }
      // Quem pontuou durante o envio tem versão mais nova e fica para a próxima.
      for (const r of rows) {
        this.sql.exec("DELETE FROM pendentes WHERE chave = ? AND versao = ?", r.chave, r.versao);
      }
    } catch (e) {
      console.error("Falha ao salvar o placar no D1; vou tentar de novo:", e);
      wait = SAVE_RETRY_MS;
    }
    this.saveQueued = false;
    if (this.pending()) this.queueSave(wait);
  }

  // ---------- conexões ----------

  fetch(request) {
    const { 0: client, 1: server } = new WebSocketPair();
    server.accept();
    if (this.conns.size >= MAX_CONNECTIONS) {
      this.reject(server, "cheio", "A sala está cheia. Tente de novo daqui a pouco.");
      return new Response(null, { status: 101, webSocket: client });
    }
    this.conns.set(server, {
      seen: Date.now(),
      since: Date.now(),
      // Fica só na memória, enquanto a conexão durar: IP é dado pessoal.
      origin: JSON.parse(decodeURIComponent(request.headers.get(ORIGIN_HEADER) ?? "%7B%7D")),
      player: null,
    });
    server.addEventListener("message", (e) => this.onMessage(server, e.data));
    server.addEventListener("close", () => this.drop(server));
    server.addEventListener("error", () => this.drop(server));
    this.start();
    return new Response(null, { status: 101, webSocket: client });
  }

  onMessage(ws, data) {
    const conn = this.conns.get(ws);
    if (!conn || typeof data !== "string" || data.length > 512) return;
    conn.seen = Date.now();
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    if (msg?.t === "join" && !conn.player) this.join(ws, conn, msg);
    else if (msg?.t === "in" && conn.player) {
      const p = conn.player;
      [p.dx, p.dy] = cleanDir(msg.dx, msg.dy);
      p.seq = Number(msg.s) || 0;
      p.ticks = 0; // quantos passos este comando já rodou
      if (p.dx || p.dy) {
        p.dir = Math.abs(p.dx) >= Math.abs(p.dy) ? (p.dx < 0 ? 1 : 2) : (p.dy < 0 ? 3 : 0);
      }
      this.dirty = true;
    } else if (msg?.t === "say" && conn.player) {
      const text = cleanChat(msg.text);
      if (!text || conn.seen - conn.player.spoke < CHAT_GAP_MS) return;
      conn.player.spoke = conn.seen;
      this.broadcast({ t: "say", id: conn.player.id, text });
    } else if (msg?.t === "bite" && conn.player) this.bite(conn.player);
  }

  /** Morde a capivara desprotegida mais próxima ou, sem nenhuma por perto, o boneco de neve. */
  bite(p) {
    const now = Date.now();
    if (now < p.stun || now < (this.bites.get(p.key) ?? 0)) return;
    for (const [key, ready] of this.bites) if (ready <= now) this.bites.delete(key);
    this.bites.set(p.key, now + BITE_WAIT_MS);

    let victim = null, best = BITE_R;
    for (const o of this.players()) {
      const d = Math.hypot(o.x - p.x, o.y - p.y);
      if (o !== p && now >= o.safe && d < best) { best = d; victim = o; }
    }
    if (victim) {
      victim.stun = now + STUN_MS;
      victim.safe = victim.stun + SAFE_MS;
      this.dirty = true; // a vítima precisa saber onde parou
    }
    const snow = !victim && Math.hypot(SNOWMAN.x - p.x, SNOWMAN.y - p.y) < BITE_R;
    this.broadcast({ t: "bite", by: p.id, id: victim?.id ?? null, snow });
    if (snow && now >= this.snowReady && Math.random() < this.snowChance) {
      this.snowReady = now + SNOW_WAIT_MS;
      this.ctx.storage.kv.put("boneco", this.snowReady);
      // Cai do outro lado do boneco: quem mordeu ainda precisa ir buscar.
      this.addItem({ x: SNOWMAN.x + (p.x > SNOWMAN.x ? -26 : 26), y: SNOWMAN.y + 6, gold: false });
    }
  }

  join(ws, conn, msg) {
    const name = cleanName(msg.name);
    if (!name) return this.reject(ws, "nome", "Escolha um nome para a sua capivara.");
    const key = nameKey(name);
    const device = String(msg.id ?? "").slice(0, 64);

    for (const [other, c] of this.conns) {
      if (c.player?.key !== key) continue;
      if (!device || c.player.device !== device) {
        return this.reject(ws, "nome", `Já tem uma capivara chamada ${c.player.name} jogando. Escolha outro nome.`);
      }
      // Mesmo navegador voltando (queda de rede ou outra aba): a nova assume.
      this.reject(other, "trocado", "Você entrou no jogo em outra aba.");
    }

    // Quem volta com o mesmo nome continua com os pontos que tinha.
    this.sql.exec(
      `INSERT INTO placar (chave, nome, visto_em) VALUES (?, ?, ?)
       ON CONFLICT (chave) DO UPDATE SET nome = excluded.nome, visto_em = excluded.visto_em`,
      key, name, Date.now(),
    );
    this.queueSave();
    const { x, y } = freeSpot();
    conn.player = {
      id: this.nextId++, key, name, device, x, y,
      dx: 0, dy: 0, dir: 0, seq: 0, ticks: 0, spoke: 0,
      stun: 0, safe: Date.now() + JOIN_SAFE_MS, // até quando está paralisada e protegida
    };
    this.send(ws, {
      t: "welcome",
      you: conn.player.id,
      n: this.tick,
      bite: Math.max(0, (this.bites.get(key) ?? 0) - Date.now()),
      players: this.roster(),
      items: [...this.items.values()],
    });
    this.broadcast({ t: "players", players: this.roster() });
    this.broadcastBoard();
  }

  reject(ws, code, text) {
    this.send(ws, { t: "bye", code, text });
    this.drop(ws);
    try { ws.close(1000, code); } catch {}
  }

  drop(ws) {
    const conn = this.conns.get(ws);
    if (!conn) return;
    this.conns.delete(ws);
    if (conn.player) {
      this.sql.exec("UPDATE placar SET visto_em = ? WHERE chave = ?", Date.now(), conn.player.key);
      this.queueSave();
      this.broadcast({ t: "players", players: this.roster() });
      this.broadcastBoard();
    }
    if (!this.conns.size) this.stop();
  }

  // ---------- /admin (chamado por RPC pelo Worker) ----------

  /** Quem está conectado agora e quantas linhas do placar ainda não chegaram ao D1. */
  status() {
    const connections = [...this.conns.values()].map((c) => ({
      id: c.player?.id ?? null,
      name: c.player?.name ?? null,
      score: c.player
        ? this.sql.exec("SELECT pontos FROM placar WHERE chave = ?", c.player.key).one().pontos
        : 0,
      since: c.since,
      ...c.origin,
    }));
    return { connections, pending: this.pending() };
  }

  /** Mostra uma mensagem da Godvara para todos; devolve quantos estão jogando, ou null se não há texto. */
  godSays(raw) {
    const text = cleanGod(raw);
    if (!text) return null;
    this.broadcast({ t: "god", text });
    return this.players().length;
  }

  /** Recarrega a página de todos; cada um volta sozinho ao jogo com o mesmo nome. */
  reloadAll() {
    this.broadcast({ t: "reload" });
    return this.players().length;
  }

  // ---------- simulação ----------

  start() {
    if (this.timer !== null) return;
    this.items.clear();
    this.last = Date.now();
    this.lag = 0;
    this.nextSpawn = this.last + SPAWN_MS;
    this.timer = setInterval(() => this.loop(), TICK_MS);
  }

  // Sem jogadores o relógio para, e o Durable Object pode sair da memória.
  stop() {
    clearInterval(this.timer);
    this.timer = null;
  }

  loop() {
    const now = Date.now();
    this.lag = Math.min(this.lag + now - this.last, TICK_MS * 6);
    this.last = now;
    while (this.lag >= TICK_MS) {
      this.lag -= TICK_MS;
      this.advance();
    }
    if (now >= this.nextSpawn) {
      this.nextSpawn = Math.max(this.nextSpawn + SPAWN_MS, now);
      this.spawn();
    }
    for (const [ws, c] of this.conns) {
      if (now - c.seen > SILENCE_MS) {
        this.drop(ws);
        try { ws.close(1001, "inativo"); } catch {}
      }
    }
  }

  advance() {
    this.tick++;
    const now = Date.now();
    const players = this.players();
    for (const p of players) {
      p.ticks++; // conta mesmo paralisada, para bater com o navegador
      if ((p.dx || p.dy) && now >= p.stun) {
        step(p, p.dx, p.dy);
        this.dirty = true;
      }
    }
    this.collect(players);
    if (this.dirty && this.tick % 2 === 0) {
      this.dirty = false;
      this.broadcast({
        t: "s",
        n: this.tick,
        p: players.map((p) => [
          p.id, +p.x.toFixed(2), +p.y.toFixed(2), p.dir, (p.dx || p.dy) && now >= p.stun ? 1 : 0, p.seq, p.ticks,
        ]),
      });
    }
  }

  spawn() {
    if (!this.players().length) return;
    this.addItem({ ...freeSpot(), gold: Math.random() < this.goldChance });
  }

  addItem(spec) {
    if (this.items.size >= MAX_ITEMS) {
      const oldest = this.items.keys().next().value;
      this.items.delete(oldest);
      this.broadcast({ t: "gone", id: oldest });
    }
    const item = { id: this.nextId++, ...spec };
    this.items.set(item.id, item);
    this.broadcast({ t: "item", item });
  }

  collect(players) {
    let changed = false;
    for (const item of this.items.values()) {
      // Se duas capivaras chegarem no mesmo passo, leva a que estiver mais perto.
      let winner = null, best = PICK_R;
      for (const p of players) {
        const d = Math.hypot(p.x - item.x, p.y - item.y);
        if (d < best) { best = d; winner = p; }
      }
      if (!winner) continue;
      this.items.delete(item.id);
      const pts = item.gold ? GOLD_POINTS : POINTS;
      this.sql.exec(
        "UPDATE placar SET pontos = pontos + ?, dourados = dourados + ? WHERE chave = ?",
        pts, item.gold ? 1 : 0, winner.key,
      );
      this.broadcast({ t: "got", id: item.id, by: winner.id, pts, gold: item.gold });
      changed = true;
    }
    if (!changed) return;
    this.queueSave();
    this.broadcastBoard();
  }

  // ---------- mensagens ----------

  players() {
    return [...this.conns.values()].flatMap((c) => c.player ?? []);
  }

  roster() {
    const now = Date.now();
    return this.players().map(({ id, name, x, y, dir, stun, safe }) => ({
      id, name, x, y, dir, stun: Math.max(0, stun - now), safe: Math.max(0, safe - now),
    }));
  }

  broadcastBoard() {
    const online = new Map(this.players().map((p) => [p.key, p.id]));
    const rows = this.sql.exec(
      "SELECT chave, nome, pontos, dourados FROM placar ORDER BY pontos DESC, visto_em DESC LIMIT ?", BOARD_SIZE,
    ).toArray();
    // Quem está jogando sempre aparece, mesmo fora do topo.
    const listed = new Set(rows.map((r) => r.chave));
    for (const key of online.keys()) {
      if (!listed.has(key)) {
        rows.push(...this.sql.exec("SELECT chave, nome, pontos, dourados FROM placar WHERE chave = ?", key));
      }
    }
    this.broadcast({
      t: "board",
      rows: rows.map((r) => ({
        name: r.nome, score: r.pontos, gold: r.dourados, id: online.get(r.chave) ?? null,
      })),
    });
  }

  broadcast(msg) {
    const text = JSON.stringify(msg);
    for (const [ws, c] of [...this.conns]) if (c.player) this.send(ws, text);
  }

  send(ws, msg) {
    try {
      ws.send(typeof msg === "string" ? msg : JSON.stringify(msg));
    } catch {
      // O evento "close" ou o limite de silêncio cuida de remover a conexão.
    }
  }
}
