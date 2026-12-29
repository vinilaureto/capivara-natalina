import { DurableObject } from "cloudflare:workers";
import {
  TICK, PICK_R, SPAWN_MS, HOUSE_SPAWN_MS, GOLD_CHANCE, POINTS, GOLD_POINTS, OUTSIDE, HOUSE,
  FRAMES, PHOTO_MAX_BYTES, CRAB_MS, STUCK_MS, CRAB_POINTS, inSea, onFloat,
  SHOP_ITEMS, SLOTS, COLOR_COUNT, atShop,
  BITE_R, BITE_WAIT_MS, STUN_MS, SAFE_MS, JOIN_SAFE_MS, SNOW_CHANCE, SNOW_WAIT_MS, SNOWMAN,
  step, freeSpot, cleanDir, cleanName, cleanChat, cleanGod, cleanNotice, nameKey,
} from "../public/shared.js";
import { handleAdmin } from "./admin.js";

const MAX_CONNECTIONS = 60;
// Limite por sala: sem ninguém coletando, os mais antigos somem.
const MAX_ITEMS = 40;
const SILENCE_MS = 90_000; // conexões mudas por mais tempo que isso caíram
const BOARD_SIZE = 50;
const CHAT_GAP_MS = 500; // intervalo mínimo entre falas da mesma capivara
const SAVE_MS = 2000; // junta as mudanças deste intervalo em uma só gravação no D1
const SAVE_RETRY_MS = 30_000; // espera para tentar de novo quando o D1 falha
const SAVE_BATCH = 500;
const DANCE_GAP_MS = 300; // intervalo mínimo entre começar e parar de dançar
const PHOTO_GAP_MS = 2000; // intervalo mínimo entre envios de foto da mesma capivara
const ORIGIN_HEADER = "x-capivara-origem";
const TICK_MS = TICK * 1000;

export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);
    // Uma única sala: todo mundo joga no mesmo Durable Object.
    const sala = env.SALA.get(env.SALA.idFromName("principal"));
    if (/^\/admin(\/|$)/.test(pathname)) return handleAdmin(request, env, sala);
    if (/^\/fotos\/\d{1,3}$/.test(pathname)) return sala.fetch(request);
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
      CREATE TABLE IF NOT EXISTS ajustes (chave TEXT PRIMARY KEY, valor TEXT NOT NULL);
    `);
    // Salas criadas antes do caranguejo ainda não têm esta coluna.
    if (!this.sql.exec("SELECT 1 FROM pragma_table_info('placar') WHERE name = 'mordidas'").toArray().length) {
      this.sql.exec("ALTER TABLE placar ADD COLUMN mordidas INTEGER NOT NULL DEFAULT 0");
    }
    // Escolhas do /admin. Ficam salvas para valer também depois que a sala reinicia.
    const saved = Object.fromEntries(this.sql.exec("SELECT chave, valor FROM ajustes").toArray().map((r) => [r.chave, r.valor]));
    this.boardHidden = saved.placar_oculto === "1";
    this.notice = saved.aviso ?? "";
    // Fotos das molduras. Qualquer pessoa no quarto pode trocar ou tirar qualquer
    // uma; `autor` é só o nome de quem pôs a foto atual.
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS quadros (
        quadro INTEGER PRIMARY KEY,
        imagem BLOB NOT NULL,
        autor TEXT NOT NULL,
        versao INTEGER NOT NULL
      );
    `);
    // Guarda-roupa da lojinha. O que se compra sai direto dos pontos do placar.
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS guarda_roupa (
        chave TEXT PRIMARY KEY,
        cor INTEGER,
        uso TEXT NOT NULL DEFAULT '{}',
        itens TEXT NOT NULL DEFAULT '[]'
      );
    `);
    this.setupSaving();
    this.goldChance = Number(env.GOLD_CHANCE ?? GOLD_CHANCE);
    this.crabMs = Number(env.CRAB_MS ?? CRAB_MS);
    this.stuckMs = Number(env.STUCK_MS ?? STUCK_MS);
    this.pinched = new Map(); // chave -> { until, x, y }: sair e voltar não solta do caranguejo
    this.snowChance = Number(env.SNOW_CHANCE ?? SNOW_CHANCE);
    // Salvo, para o descanso continuar valendo se a sala esvaziar e sair da memória.
    this.snowReady = ctx.storage.kv.get("boneco") ?? 0;

    // chave -> quando pode morder de novo. Por nome, para recarregar a página não zerar.
    this.bites = new Map();
    this.conns = new Map(); // WebSocket -> { seen, since, origin, player | null }
    this.items = new Map(); // id -> { id, x, y, room, gold }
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
      `SELECT p.chave, p.nome, p.pontos, p.dourados, p.visto_em, p.mordidas, f.versao
       FROM pendentes f JOIN placar p ON p.chave = f.chave LIMIT ?`, SAVE_BATCH,
    ).toArray();
    let wait = SAVE_MS;
    try {
      if (rows.length) {
        // Grava totais, não somas: repetir o envio não duplica pontos. O MAX
        // impede que um placar zerado por engano apague os pontos do D1; a pontuação
        // só diminui quando o número de beliscões (`mordidas`) aumentou.
        await this.env.DB.prepare(
          `INSERT INTO placar (chave, nome, pontos, dourados, visto_em, mordidas)
           SELECT value ->> 'chave', value ->> 'nome', value ->> 'pontos', value ->> 'dourados', value ->> 'visto_em', value ->> 'mordidas'
           FROM json_each(?) WHERE true
           ON CONFLICT (chave) DO UPDATE SET
             nome = excluded.nome,
             pontos = CASE WHEN excluded.mordidas > mordidas THEN excluded.pontos ELSE MAX(pontos, excluded.pontos) END,
             mordidas = MAX(mordidas, excluded.mordidas),
             dourados = CASE WHEN excluded.mordidas > mordidas THEN excluded.dourados ELSE MAX(dourados, excluded.dourados) END,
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
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/fotos/")) return this.photo(request, Number(pathname.slice(7)));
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
      if (p.dx || p.dy) this.dance(p, false); // andar encerra a dança
      this.dirty = true;
    } else if (msg?.t === "dance" && conn.player) {
      const p = conn.player;
      if (p.stuck || conn.seen < p.stun || conn.seen - p.danced < DANCE_GAP_MS) return;
      p.danced = conn.seen;
      this.dance(p, !p.dance);
    } else if (msg?.t === "shop" && conn.player) {
      this.shop(ws, conn.player, msg);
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
    this.dance(p, false);

    let victim = null, best = BITE_R;
    for (const o of this.players()) {
      if (o.room !== p.room) continue; // as salas usam as mesmas coordenadas
      const d = Math.hypot(o.x - p.x, o.y - p.y);
      if (o !== p && now >= o.safe && d < best) { best = d; victim = o; }
    }
    if (victim) {
      this.dance(victim, false);
      victim.stun = now + STUN_MS;
      victim.safe = victim.stun + SAFE_MS;
      this.dirty = true; // a vítima precisa saber onde parou
    }
    const snow = !victim && !!SNOWMAN && p.room === OUTSIDE &&
      Math.hypot(SNOWMAN.x - p.x, SNOWMAN.y - p.y) < BITE_R;
    this.broadcast({ t: "bite", by: p.id, id: victim?.id ?? null, room: p.room, snow });
    if (snow && now >= this.snowReady && Math.random() < this.snowChance) {
      this.snowReady = now + SNOW_WAIT_MS;
      this.ctx.storage.kv.put("boneco", this.snowReady);
      // Cai do outro lado do boneco: quem mordeu ainda precisa ir buscar.
      this.addItem({ x: SNOWMAN.x + (p.x > SNOWMAN.x ? -26 : 26), y: SNOWMAN.y + 6, room: OUTSIDE, gold: false });
    }
  }

  // ---------- lojinha ----------

  wardrobe(key) {
    const row = this.sql.exec("SELECT cor, uso, itens FROM guarda_roupa WHERE chave = ?", key).toArray()[0];
    return { color: row?.cor ?? null, wear: JSON.parse(row?.uso ?? "{}"), owned: JSON.parse(row?.itens ?? "[]") };
  }

  /** Quanto dá para gastar: pontos e drinks de ouro. */
  balance(key) {
    return this.sql.exec("SELECT pontos, dourados FROM placar WHERE chave = ?", key).one();
  }

  sendWardrobe(ws, key, w = this.wardrobe(key)) {
    const { pontos, dourados } = this.balance(key);
    this.send(ws, { t: "wardrobe", owned: w.owned, balance: pontos, gold: dourados });
  }

  shop(ws, p, msg) {
    if (!atShop(p, 24)) return;
    const w = this.wardrobe(p.key);
    if (msg.do === "open") return this.sendWardrobe(ws, p.key, w);
    const item = typeof msg.item === "string" && Object.hasOwn(SHOP_ITEMS, msg.item) ? SHOP_ITEMS[msg.item] : null;
    const has = item && (!item.price || w.owned.includes(msg.item));
    if (msg.do === "color") {
      if (!Number.isInteger(msg.color) || msg.color < 0 || msg.color >= COLOR_COUNT) return;
      w.color = msg.color;
    } else if (msg.do === "buy") {
      const coin = item?.gold ? "dourados" : "pontos";
      if (!item || has || this.balance(p.key)[coin] < item.price) return this.sendWardrobe(ws, p.key, w);
      w.owned.push(msg.item);
      // `mordidas` conta toda perda de pontos permitida, não só a do caranguejo: é
      // ela que autoriza a cópia no D1 a aceitar um total menor (ver `alarm`).
      this.sql.exec(`UPDATE placar SET ${coin} = ${coin} - ?, mordidas = mordidas + 1 WHERE chave = ?`, item.price, p.key);
      this.queueSave();
      this.broadcastBoard();
      w.wear[item.slot] = msg.item;
    } else if (msg.do === "wear") {
      if (has) w.wear[item.slot] = msg.item;
      else if (msg.item === null && SLOTS.includes(msg.slot)) delete w.wear[msg.slot];
      else return;
    } else return;
    this.sql.exec(
      "INSERT OR REPLACE INTO guarda_roupa (chave, cor, uso, itens) VALUES (?, ?, ?, ?)",
      p.key, w.color, JSON.stringify(w.wear), JSON.stringify(w.owned),
    );
    p.look = { color: w.color, ...w.wear };
    this.broadcast({ t: "look", id: p.id, look: p.look });
    this.sendWardrobe(ws, p.key, w);
  }

  dance(p, on) {
    if (p.dance === on) return;
    p.dance = on;
    this.broadcast({ t: "dance", id: p.id, on });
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
    const pinch = this.pinched.get(key), held = pinch?.until > Date.now();
    if (pinch && !held) this.pinched.delete(key);
    const { x, y } = held ? pinch : freeSpot();
    const w = this.wardrobe(key);
    conn.player = {
      id: this.nextId++, key, name, device, x, y, room: OUTSIDE,
      dx: 0, dy: 0, dir: 0, seq: 0, ticks: 0, spoke: 0, hung: 0, dance: false, danced: 0, look: { color: w.color, ...w.wear },
      wet: 0, stuck: held ? pinch.until : 0, // tempo no mar e até quando o caranguejo segura
      stun: 0, safe: Date.now() + JOIN_SAFE_MS, // até quando está paralisada e protegida
    };
    this.send(ws, {
      t: "welcome",
      you: conn.player.id,
      n: this.tick,
      bite: Math.max(0, (this.bites.get(key) ?? 0) - Date.now()),
      players: this.roster(),
      items: [...this.items.values()],
      notice: this.notice,
    });
    this.send(ws, this.photoList());
    this.sendWardrobe(ws, key, w);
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

  // ---------- fotos da parede do quarto ----------

  async photo(request, frame) {
    const no = (text, status) => new Response(text, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    if (!FRAMES[frame]) return no("Essa moldura não existe.", 404);
    if (request.method === "GET") {
      const row = this.sql.exec("SELECT imagem FROM quadros WHERE quadro = ?", frame).toArray()[0];
      if (!row) return no("Moldura vazia.", 404);
      return new Response(row.imagem, {
        headers: { "Content-Type": "image/jpeg", "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=3600" },
      });
    }
    if (request.method !== "PUT" && request.method !== "DELETE") return no("Método inválido.", 405);

    // Só mexe na parede quem está jogando e dentro do quarto. O mesmo navegador
    // pode ter duas abas com nomes diferentes: vale a que estiver lá dentro.
    const device = request.headers.get("x-capivara-id");
    const player = device && this.players().find((p) => p.device === device && p.room === HOUSE);
    if (!player) return no("Entre na casinha para mexer nas fotos.", 403);

    let image = null;
    if (request.method === "PUT") {
      const size = Number(request.headers.get("Content-Length"));
      if (!size) return no("Faltou a foto.", 411);
      if (size > PHOTO_MAX_BYTES) return no("Essa foto é grande demais.", 413);
      if (Date.now() - player.hung < PHOTO_GAP_MS) return no("Espere um instante antes de pôr outra foto.", 429);
      player.hung = Date.now();
      image = await request.arrayBuffer();
      const [a, b, c] = new Uint8Array(image);
      if (image.byteLength > PHOTO_MAX_BYTES || a !== 0xff || b !== 0xd8 || c !== 0xff) return no("Esse arquivo não é uma foto válida.", 415);
    }
    if (image) {
      this.sql.exec(
        "INSERT OR REPLACE INTO quadros (quadro, imagem, autor, versao) VALUES (?, ?, ?, ?)",
        frame, image, player.name, Date.now(),
      );
      this.broadcastPhotos();
    } else this.removePhoto(frame);
    return new Response(null, { status: 204 });
  }

  /** Esvazia uma moldura; também usado pelo /admin. */
  removePhoto(frame) {
    const { rowsWritten } = this.sql.exec("DELETE FROM quadros WHERE quadro = ?", frame);
    if (rowsWritten) this.broadcastPhotos();
    return rowsWritten > 0;
  }

  photoList() {
    const rows = this.sql.exec("SELECT quadro, autor, versao FROM quadros ORDER BY quadro").toArray();
    return { t: "photos", list: rows.map((r) => ({ frame: r.quadro, v: r.versao, by: r.autor })) };
  }

  broadcastPhotos() {
    this.broadcast(this.photoList());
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
    const photos = this.photoList().list;
    return { connections, pending: this.pending(), boardHidden: this.boardHidden, notice: this.notice, photos };
  }

  /** Mostra uma mensagem da Godvara para todos; devolve quantos estão jogando, ou null se não há texto. */
  godSays(raw) {
    const text = cleanGod(raw);
    if (!text) return null;
    this.broadcast({ t: "god", text });
    return this.players().length;
  }

  saveSetting(key, value) {
    this.sql.exec(
      "INSERT INTO ajustes (chave, valor) VALUES (?, ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor", key, value,
    );
  }

  /** Esconde ou mostra o placar para os jogadores; os pontos continuam sendo salvos. */
  setBoardHidden(hidden) {
    this.boardHidden = hidden;
    this.saveSetting("placar_oculto", hidden ? "1" : "0");
    this.broadcastBoard();
    return this.players().length;
  }

  /** Fixa um aviso embaixo da tela de todos; `null` tira o aviso. Devolve null se o texto for vazio. */
  setNotice(raw) {
    const text = raw === null ? "" : cleanNotice(raw);
    if (raw !== null && !text) return null;
    this.notice = text;
    this.saveSetting("aviso", text);
    this.broadcast({ t: "notice", text });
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
    this.nextHouseSpawn = this.last + HOUSE_SPAWN_MS;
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
      if (this.players().length) this.spawnIn(OUTSIDE);
    }
    // O relógio do quarto não para quando ele esvazia: sair e voltar não adianta nada.
    if (now >= this.nextHouseSpawn) {
      this.nextHouseSpawn = Math.max(this.nextHouseSpawn + HOUSE_SPAWN_MS, now);
      if (this.players().some((p) => p.room === HOUSE)) this.spawnIn(HOUSE);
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
      p.ticks++; // conta mesmo parada à força, para bater com o navegador
      if (p.stuck) {
        if (now < p.stuck) continue;
        p.stuck = 0;
        this.pinched.delete(p.key);
        this.broadcast({ t: "free", id: p.id });
      }
      if ((p.dx || p.dy) && now >= p.stun) {
        step(p, p.dx, p.dy);
        this.dirty = true;
      }
      this.swim(p);
    }
    this.collect(players);
    if (this.dirty && this.tick % 2 === 0) {
      this.dirty = false;
      this.broadcast({
        t: "s",
        n: this.tick,
        p: players.map((p) => [
          p.id, +p.x.toFixed(2), +p.y.toFixed(2), p.dir, !p.stuck && now >= p.stun && (p.dx || p.dy) ? 1 : 0, p.seq, p.ticks, p.room,
        ]),
      });
    }
  }

  // Dentro e fora caem os mesmos itens, só muda a frequência: o que mudar aqui
  // (um tema novo, um item novo) vale para as duas salas.
  spawnIn(room) {
    this.addItem({ ...freeSpot(Math.random, room), room, gold: Math.random() < this.goldChance });
  }

  addItem(spec) {
    const inRoom = [...this.items.values()].filter((i) => i.room === spec.room);
    if (inRoom.length >= MAX_ITEMS) {
      const oldest = inRoom[0].id;
      this.items.delete(oldest);
      this.broadcast({ t: "gone", id: oldest });
    }
    const item = { id: this.nextId++, ...spec };
    this.items.set(item.id, item);
    this.broadcast({ t: "item", item });
  }

  /** Conta o tempo no mar; quem demora demais é beliscado. */
  swim(p) {
    // Depois de solto, a contagem recomeça: quem continua na água é beliscado de novo.
    const safe = !p.dx && !p.dy && onFloat(p);
    if (safe || p.room !== OUTSIDE || !inSea(p.x, p.y)) { p.wet = 0; return; }
    if (++p.wet * TICK_MS < this.crabMs) return;
    p.wet = 0;
    p.stuck = Date.now() + this.stuckMs;
    this.dance(p, false);
    this.pinched.set(p.key, { until: p.stuck, x: p.x, y: p.y });
    const { pontos } = this.sql.exec("SELECT pontos FROM placar WHERE chave = ?", p.key).one();
    const lost = Math.min(pontos, CRAB_POINTS);
    this.sql.exec("UPDATE placar SET pontos = pontos - ?, mordidas = mordidas + 1 WHERE chave = ?", lost, p.key);
    this.dirty = true;
    this.broadcast({ t: "pinch", id: p.id, ms: this.stuckMs, lost });
    this.queueSave();
    this.broadcastBoard();
  }

  collect(players) {
    let changed = false;
    for (const item of this.items.values()) {
      // Se duas capivaras chegarem no mesmo passo, leva a que estiver mais perto.
      let winner = null, best = PICK_R;
      for (const p of players) {
        if (p.room !== item.room) continue;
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
    return this.players().map(({ id, name, x, y, dir, room, look, dance, stuck, stun, safe }) => ({
      id, name, x, y, dir, room, look, dance,
      stuck: Math.max(0, stuck - now), stun: Math.max(0, stun - now), safe: Math.max(0, safe - now),
    }));
  }

  broadcastBoard() {
    // Os pontos nem saem do servidor: esconder só na tela deixaria ver pelo navegador.
    if (this.boardHidden) return this.broadcast({ t: "board", hidden: true, rows: [] });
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
