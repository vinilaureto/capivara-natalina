-- Cópia do placar que vive no Durable Object `Sala`, mantida por ele (ver `alarm` em src/index.js).
CREATE TABLE IF NOT EXISTS placar (
  chave TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  pontos INTEGER NOT NULL DEFAULT 0,
  dourados INTEGER NOT NULL DEFAULT 0,
  visto_em INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS placar_pontos ON placar (pontos DESC);
