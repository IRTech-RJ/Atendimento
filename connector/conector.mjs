#!/usr/bin/env node
// Conector de requisições: lê o banco do sistema da farmácia (FórmulaCerta) e envia a situação ao IRTECH Atendimento.
// Uso: node conector.mjs [descobrir [TABELA] | testar | sincronizar [tudo]]   (padrão: sincronizar)
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const folder = dirname(fileURLToPath(import.meta.url));
const configPath = join(folder, "config.json");
const statePath = join(folder, "estado.json");
const logPath = join(folder, "conector.log");
const batchSize = 200;
const statuses = [
  "recebida", "orcamento", "aguardando_pagamento", "em_producao", "pronta", "saiu_entrega", "entregue", "cancelada",
];

function log(message) {
  const line = `${new Date().toISOString()} ${message}`;
  console.log(line);
  try {
    if (existsSync(logPath) && statSync(logPath).size > 2 * 1024 * 1024) renameSync(logPath, `${logPath}.1`);
    appendFileSync(logPath, `${line}\n`);
  } catch {
    // O log em arquivo é auxiliar; a saída no console continua disponível.
  }
}

function loadConfig() {
  if (!existsSync(configPath)) {
    throw new Error(`Arquivo ${configPath} não encontrado. Copie config.exemplo.json para config.json e preencha.`);
  }
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  if (!config.banco?.tipo) throw new Error("Informe banco.tipo (firebird ou sqlserver) no config.json.");
  return config;
}

/** Abre a conexão e devolve uma função de consulta com parâmetros nomeados (:desde). */
async function connect(banco) {
  if (banco.tipo === "firebird") {
    const { default: Firebird } = await import("node-firebird");
    const db = await Firebird.attachAsync({
      host: banco.host ?? "127.0.0.1",
      port: banco.porta ?? 3050,
      database: banco.arquivo,
      user: banco.usuario ?? "SYSDBA",
      password: banco.senha,
      encoding: banco.charset ?? "WIN1252",
      lowercase_keys: false,
      blobAsText: true,
      // Firebird 2.5 (comum no FórmulaCerta) só aceita a autenticação antiga.
      authPlugins: banco.authPlugins ?? ["Srp256", "Srp", "Legacy_Auth"],
      ...(banco.wireCrypt === undefined ? {} : { wireCrypt: banco.wireCrypt }),
    });
    return {
      async query(sql, params = {}) {
        const values = [];
        const text = sql.replace(/:([a-z_]+)/gi, (_, name) => {
          values.push(params[name]);
          return "?";
        });
        return db.queryAsync(text, values);
      },
      close: () => db.detachAsync(),
    };
  }
  if (banco.tipo === "sqlserver") {
    const { default: mssql } = await import("mssql");
    const pool = await mssql.connect({
      server: banco.host ?? "localhost",
      port: banco.porta,
      database: banco.nomeBanco,
      user: banco.usuario,
      password: banco.senha,
      options: { encrypt: false, trustServerCertificate: true, instanceName: banco.instancia },
    });
    return {
      async query(sql, params = {}) {
        const request = pool.request();
        for (const [name, value] of Object.entries(params)) request.input(name, value);
        const result = await request.query(sql.replace(/:([a-z_]+)/gi, "@$1"));
        return result.recordset;
      },
      close: () => pool.close(),
    };
  }
  throw new Error(`Tipo de banco não suportado: ${banco.tipo}. Use firebird ou sqlserver.`);
}

const discoveryPattern = /(TEL|FONE|CEL|WHATS|REQ|STAT|SITU|PREV|ENTREG|NOME|CLIENTE|DATA|DT)/i;

async function discover(config) {
  const connection = await connect(config.banco);
  try {
    const rows = config.banco.tipo === "firebird"
      ? await connection.query(
        `SELECT TRIM(rf.RDB$RELATION_NAME) AS TABELA, TRIM(rf.RDB$FIELD_NAME) AS COLUNA
         FROM RDB$RELATION_FIELDS rf
         JOIN RDB$RELATIONS r ON r.RDB$RELATION_NAME = rf.RDB$RELATION_NAME
         WHERE COALESCE(r.RDB$SYSTEM_FLAG, 0) = 0 AND r.RDB$VIEW_BLR IS NULL
         ORDER BY rf.RDB$RELATION_NAME, rf.RDB$FIELD_POSITION`,
      )
      : await connection.query(
        `SELECT TABLE_NAME AS TABELA, COLUMN_NAME AS COLUNA FROM INFORMATION_SCHEMA.COLUMNS
         ORDER BY TABLE_NAME, ORDINAL_POSITION`,
      );
    const tables = new Map();
    for (const row of rows) {
      const table = String(row.TABELA).trim();
      if (!tables.has(table)) tables.set(table, []);
      tables.get(table).push(String(row.COLUNA).trim());
    }
    const filter = process.argv[3]?.toUpperCase();
    console.log(`${tables.size} tabelas no banco.\n`);
    for (const [table, columns] of tables) {
      if (filter) {
        if (!table.includes(filter)) continue;
        console.log(`${table}: ${columns.join(", ")}`);
        continue;
      }
      const hits = columns.filter((column) => discoveryPattern.test(column));
      if (hits.length >= 2) console.log(`${table} (${columns.length} colunas): ${hits.join(", ")}`);
    }
    if (!filter) {
      console.log("\nPara ver todas as colunas de uma tabela: node conector.mjs descobrir NOME_DA_TABELA");
    }
  } finally {
    await connection.close();
  }
}

function value(row, name) {
  const key = Object.keys(row).find((column) => column.toUpperCase() === name);
  const raw = key === undefined ? undefined : row[key];
  if (raw === null || raw === undefined) return undefined;
  if (Buffer.isBuffer(raw)) return raw.toString("latin1").trim();
  return raw;
}

function dateText(raw) {
  if (raw === undefined || raw === "") return undefined;
  const date = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(date.getTime())) return undefined;
  // Datas sem horário são enviadas como AAAA-MM-DD, no dia local do servidor.
  if (date.getHours() === 0 && date.getMinutes() === 0 && date.getSeconds() === 0) {
    const pad = (number) => String(number).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }
  return date.toISOString();
}

/** Converte uma linha da consulta no formato aceito pelo Atendimento. */
function mapRow(row, config) {
  const rawStatus = value(row, "SITUACAO");
  const statusKey = rawStatus === undefined ? "" : String(rawStatus).trim();
  const status = config.situacoes?.[statusKey] ?? (statuses.includes(statusKey) ? statusKey : config.situacaoPadrao);
  const detail = value(row, "DETALHE");
  return {
    number: String(value(row, "NUMERO") ?? "").trim(),
    customerName: String(value(row, "CLIENTE") ?? "").trim(),
    phone: String(value(row, "WHATSAPP") ?? value(row, "TELEFONE") ?? "").trim(),
    status,
    statusDetail: detail === undefined ? "" : String(detail).trim(),
    expectedAt: dateText(value(row, "PREVISAO")),
    requestedAt: dateText(value(row, "DATA")),
    updatedAt: dateText(value(row, "ATUALIZADO")),
    _statusSource: statusKey,
  };
}

async function readRequisitions(config) {
  const since = new Date(Date.now() - (config.diasHistorico ?? 90) * 86_400_000);
  since.setHours(0, 0, 0, 0);
  const connection = await connect(config.banco);
  try {
    const rows = await connection.query(config.consulta, { desde: since });
    return rows.map((row) => mapRow(row, config));
  } finally {
    await connection.close();
  }
}

function invalidReason(item) {
  if (!item.number) return "sem NUMERO";
  if (!item.requestedAt) return "sem DATA";
  if (!statuses.includes(item.status)) return `situação "${item._statusSource}" sem correspondência em "situacoes"`;
  return null;
}

async function test(config) {
  const items = await readRequisitions(config);
  console.log(`${items.length} requisições encontradas pela consulta.\n`);
  for (const item of items.slice(0, 10)) console.log(JSON.stringify(item));
  const problems = items.map((item) => [item, invalidReason(item)]).filter(([, reason]) => reason);
  const sources = new Map();
  for (const item of items) sources.set(item._statusSource, (sources.get(item._statusSource) ?? 0) + 1);
  console.log("\nSituações no sistema → Atendimento:");
  for (const [source, count] of sources) {
    const mapped = items.find((item) => item._statusSource === source)?.status;
    console.log(`  "${source}" (${count}) → ${statuses.includes(mapped) ? mapped : "SEM CORRESPONDÊNCIA"}`);
  }
  console.log(`\nSem telefone: ${items.filter((item) => !item.phone).length}. Com problema: ${problems.length}.`);
  for (const [item, reason] of problems.slice(0, 10)) console.log(`  ${item.number || "(sem número)"}: ${reason}`);
}

async function send(config, items) {
  const url = `${config.atendimento.url.replace(/\/$/, "")}/api/integrations/requisitions`;
  for (let start = 0; start < items.length; start += batchSize) {
    const batch = items.slice(start, start + batchSize);
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${config.atendimento.chave}` },
      body: JSON.stringify({ requisitions: batch }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      throw new Error(`Atendimento respondeu ${response.status}: ${payload?.error?.message ?? response.statusText}`);
    }
  }
}

function fingerprint(item) {
  return createHash("sha256").update(JSON.stringify(item)).digest("base64url").slice(0, 22);
}

/** Envia só o que mudou desde a última execução bem-sucedida. */
async function synchronize(config) {
  if (!config.atendimento?.url || !config.atendimento?.chave?.startsWith("atc_")) {
    throw new Error("Preencha atendimento.url e atendimento.chave no config.json.");
  }
  const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : { enviados: {} };
  const items = await readRequisitions(config);
  const valid = [];
  let skipped = 0;
  for (const item of items) {
    // Sem telefone o robô não consegue confirmar o dono da requisição; não há por que enviá-la.
    if (invalidReason(item) || !item.phone.replace(/\D/g, "")) {
      skipped += 1;
      continue;
    }
    const { _statusSource, ...payload } = item;
    valid.push(payload);
  }
  const fingerprints = Object.fromEntries(valid.map((item) => [item.number, fingerprint(item)]));
  const resendAll = process.argv[3] === "tudo";
  const changed = valid.filter((item) => resendAll || state.enviados[item.number] !== fingerprints[item.number]);
  if (changed.length) await send(config, changed);
  writeFileSync(statePath, JSON.stringify({ ultimaSincronizacao: new Date().toISOString(), enviados: fingerprints }));
  log(`Sincronização concluída: ${changed.length} enviadas, ${valid.length - changed.length} sem alteração, ${skipped} ignoradas.`);
}

const mode = process.argv[2] ?? "sincronizar";
try {
  const config = loadConfig();
  if (mode === "descobrir") await discover(config);
  else if (mode === "testar") await test(config);
  else if (mode === "sincronizar") await synchronize(config);
  else throw new Error(`Modo desconhecido: ${mode}. Use descobrir, testar ou sincronizar.`);
} catch (error) {
  log(`ERRO: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
