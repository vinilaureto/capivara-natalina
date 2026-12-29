-- Quantas vezes o caranguejo beliscou cada capivara. Só quando este número sobe a cópia
-- aceita uma pontuação menor (ver `alarm` em src/index.js).
ALTER TABLE placar ADD COLUMN mordidas INTEGER NOT NULL DEFAULT 0;
