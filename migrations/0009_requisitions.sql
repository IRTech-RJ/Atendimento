-- Requisições sincronizadas do sistema da farmácia (ex.: FórmulaCerta) por um conector local.
CREATE TABLE requisitions (
  tenant_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  number TEXT NOT NULL,
  customer_name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  -- Chave de comparação do telefone: no Brasil, 55 + DDD + últimos 8 dígitos (com ou sem o nono dígito).
  phone_key TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  status_detail TEXT NOT NULL DEFAULT '',
  expected_at TEXT,
  requested_at TEXT NOT NULL,
  source_updated_at TEXT,
  synced_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, number)
);

CREATE INDEX requisitions_by_phone ON requisitions (tenant_id, phone_key, requested_at DESC);

CREATE TABLE integration_connectors (
  tenant_id TEXT PRIMARY KEY NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  token_hint TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_sync_at TEXT,
  last_sync_count INTEGER
);

-- Etapa do robô na conversa (ex.: aguardando o número da requisição).
ALTER TABLE conversations ADD COLUMN bot_step TEXT;
