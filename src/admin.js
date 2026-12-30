import page from "./admin.html";

const HEADERS = {
  "Cache-Control": "no-store",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex",
};
const reply = (text, status, extra) => new Response(text, {
  status, headers: { "Content-Type": "text/plain; charset=utf-8", ...HEADERS, ...extra },
});

export async function handleAdmin(request, env, sala) {
  if (!env.ADMIN_SENHA) {
    return reply("Tela desativada: falta definir a senha com `npx wrangler secret put ADMIN_SENHA`.", 503);
  }
  const ip = request.headers.get("CF-Connecting-IP") ?? "?";
  if (!(await env.LIMITE_ADMIN.limit({ key: ip })).success) {
    return reply("Muitas tentativas. Espere um minuto.", 429);
  }
  if (!(await authorized(request, env.ADMIN_SENHA))) {
    return reply("Senha necessária.", 401, {
      "WWW-Authenticate": 'Basic realm="Capivara Natalina", charset="UTF-8"',
    });
  }
  const path = new URL(request.url).pathname.replace(/\/$/, "");
  if (path === "/admin") {
    return new Response(page, { headers: { "Content-Type": "text/html; charset=utf-8", ...HEADERS } });
  }
  const json = (data) => Response.json(data, { headers: HEADERS });
  if (path === "/admin/conectados") return json(await sala.status());
  if (["/admin/mensagem", "/admin/atualizar", "/admin/placar", "/admin/itens", "/admin/aviso", "/admin/tirar-foto"].includes(path)) {
    if (request.method !== "POST") return reply("Use POST.", 405, { Allow: "POST" });
    // O navegador manda a senha sozinho até em pedidos vindos de outros sites. Exigir
    // JSON barra esses pedidos: de outra origem, ele depende de uma permissão que não damos.
    if (!/^application\/json\b/i.test(request.headers.get("Content-Type") ?? "")) return reply("Esperava JSON.", 415);
    if (path === "/admin/atualizar") return json({ sent: await sala.reloadAll() });
    const body = await request.json().catch(() => null);
    if (path === "/admin/tirar-foto") {
      if (!Number.isInteger(body?.frame)) return reply("Diga qual moldura.", 400);
      return json({ removed: await sala.removePhoto(body.frame) });
    }
    if (path === "/admin/placar") {
      if (typeof body?.hidden !== "boolean") return reply("Diga se o placar fica oculto.", 400);
      return json({ sent: await sala.setBoardHidden(body.hidden) });
    }
    if (path === "/admin/itens") {
      if (typeof body?.paused !== "boolean") return reply("Diga se os itens ficam pausados.", 400);
      return json({ sent: await sala.setItemsPaused(body.paused) });
    }
    if (path === "/admin/aviso") {
      const text = body?.text === null ? null : typeof body?.text === "string" ? body.text : "";
      const sent = await sala.setNotice(text);
      return sent === null ? reply("Escreva um aviso.", 400) : json({ sent });
    }
    const sent = await sala.godSays(typeof body?.text === "string" ? body.text : "");
    return sent === null ? reply("Escreva uma mensagem.", 400) : json({ sent });
  }
  return reply("Não encontrado", 404);
}

/** Confere a senha do HTTP Basic; o usuário é ignorado. */
async function authorized(request, password) {
  const [scheme, value] = (request.headers.get("Authorization") ?? "").split(" ");
  if (scheme.toLowerCase() !== "basic" || !value) return false;
  let given;
  try {
    const text = new TextDecoder().decode(Uint8Array.from(atob(value), (c) => c.charCodeAt(0)));
    given = text.slice(text.indexOf(":") + 1);
  } catch { return false; }
  // Compara os hashes em tempo constante, sem revelar tamanho nem prefixo certo.
  const hash = (s) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  const [a, b] = await Promise.all([hash(given), hash(password)]);
  return crypto.subtle.timingSafeEqual(a, b);
}
