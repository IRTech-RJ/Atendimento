import { requirePermission, type WorkerEnv } from "./authorization";
import { ApiError } from "./errors";
import { json, readJson } from "./http";
import type { AuthenticatedUser } from "./security";

/** Situações que o conector envia; o sistema da farmácia é traduzido para estes códigos na configuração do conector. */
export const requisitionStatuses = {
  recebida: "Recebida",
  orcamento: "Em análise / orçamento",
  aguardando_pagamento: "Aguardando pagamento",
  em_producao: "Em produção",
  pronta: "Pronta para retirada",
  saiu_entrega: "Saiu para entrega",
  entregue: "Entregue",
  cancelada: "Cancelada",
} as const;

export type RequisitionStatus = keyof typeof requisitionStatuses;

export interface Requisition {
  number: string;
  customer_name: string;
  status: RequisitionStatus;
  status_detail: string;
  expected_at: string | null;
  requested_at: string;
}

const maxSyncItems = 200;
const maxSyncBytes = 256 * 1024;

/**
 * Chave para comparar telefones. Números brasileiros viram 55 + DDD + últimos 8 dígitos, porque o WhatsApp
 * pode informar o celular sem o nono dígito e o cadastro da farmácia pode ter o número com ou sem o 55.
 */
export function phoneKey(value: string): string {
  let digits = value.replace(/\D/g, "").replace(/^0+/, "");
  if (digits.length === 10 || digits.length === 11) digits = `55${digits}`;
  if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) {
    return `55${digits.slice(2, 4)}${digits.slice(-8)}`;
  }
  return digits;
}

/** Mantém datas sem horário como AAAA-MM-DD para não mudar o dia ao converter de fuso. */
function dateValue(value: unknown, field: string, required: boolean): string | null {
  if (value === undefined || value === null || value === "") {
    if (required) throw new ApiError(422, "invalid_requisition", `Informe ${field} em todas as requisições.`);
    return null;
  }
  if (typeof value !== "string") throw new ApiError(422, "invalid_requisition", `O campo ${field} deve ser uma data.`);
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed) && Number.isFinite(Date.parse(trimmed))) return trimmed;
  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed)) throw new ApiError(422, "invalid_requisition", `O campo ${field} não contém uma data válida.`);
  return new Date(parsed).toISOString();
}

function text(value: unknown, field: string, maxLength: number, required = false): string {
  const result = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : "";
  if (value !== undefined && value !== null && typeof value !== "string" && typeof value !== "number") {
    throw new ApiError(422, "invalid_requisition", `O campo ${field} deve ser um texto.`);
  }
  if (required && !result) throw new ApiError(422, "invalid_requisition", `Informe ${field} em todas as requisições.`);
  return result.slice(0, maxLength);
}

export function formatDate(value: string): string {
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (dateOnly) return `${dateOnly[3]}/${dateOnly[2]}/${dateOnly[1]}`;
  return new Date(value).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

async function sha256Hex(value: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function connectorToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `atc_${btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "")}`;
}

/** Rota pública chamada pelo conector instalado na farmácia, autenticada pela chave do conector. */
export async function handleRequisitionSync(request: Request, env: WorkerEnv): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== "/api/integrations/requisitions") return null;
  if (request.method !== "POST") throw new ApiError(405, "method_not_allowed", "Método não permitido.");

  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice("Bearer ".length).trim() : "";
  if (!token.startsWith("atc_")) throw new ApiError(401, "invalid_connector_token", "Chave do conector ausente ou inválida.");
  const connector = await env.DB
    .prepare(
      `SELECT ic.tenant_id FROM integration_connectors ic
       JOIN companies c ON c.id = ic.tenant_id
       WHERE ic.token_hash = ? AND c.status = 'active' AND c.deleted_at IS NULL LIMIT 1`,
    )
    .bind(await sha256Hex(token))
    .first<{ tenant_id: string }>();
  if (!connector) throw new ApiError(401, "invalid_connector_token", "Chave do conector ausente ou inválida.");

  const body = await readJson(request, maxSyncBytes);
  const items = body.requisitions;
  if (!Array.isArray(items) || items.length > maxSyncItems) {
    throw new ApiError(422, "invalid_requisitions", `Envie até ${maxSyncItems} requisições em "requisitions".`);
  }
  const now = new Date().toISOString();
  const statements = items.map((value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new ApiError(422, "invalid_requisition", "Cada requisição deve ser um objeto.");
    }
    const item = value as Record<string, unknown>;
    const number = text(item.number, "number", 40, true);
    const status = item.status;
    if (typeof status !== "string" || !(status in requisitionStatuses)) {
      throw new ApiError(
        422,
        "invalid_requisition_status",
        `Situação inválida na requisição ${number}. Use: ${Object.keys(requisitionStatuses).join(", ")}.`,
      );
    }
    const phone = text(item.phone, "phone", 40);
    return env.DB
      .prepare(
        `INSERT INTO requisitions
         (tenant_id, number, customer_name, phone, phone_key, status, status_detail, expected_at,
          requested_at, source_updated_at, synced_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (tenant_id, number) DO UPDATE SET
           customer_name = excluded.customer_name, phone = excluded.phone, phone_key = excluded.phone_key,
           status = excluded.status, status_detail = excluded.status_detail, expected_at = excluded.expected_at,
           requested_at = excluded.requested_at, source_updated_at = excluded.source_updated_at,
           synced_at = excluded.synced_at`,
      )
      .bind(
        connector.tenant_id,
        number,
        text(item.customerName, "customerName", 120),
        phone,
        phoneKey(phone),
        status,
        text(item.statusDetail, "statusDetail", 200),
        dateValue(item.expectedAt, "expectedAt", false),
        dateValue(item.requestedAt, "requestedAt", true),
        dateValue(item.updatedAt, "updatedAt", false),
        now,
      );
  });
  statements.push(
    env.DB
      .prepare("UPDATE integration_connectors SET last_sync_at = ?, last_sync_count = ? WHERE tenant_id = ?")
      .bind(now, items.length, connector.tenant_id),
  );
  await env.DB.batch(statements);
  return json({ ok: true, received: items.length });
}

/** GET mostra a situação do conector; POST gera uma nova chave (a anterior deixa de funcionar). */
export async function handleConnectorRoutes(
  request: Request,
  env: WorkerEnv,
  user: AuthenticatedUser,
  tenantId: string,
): Promise<Response> {
  if (user.role !== "platform_admin" && user.role !== "company_admin") {
    throw new ApiError(403, "connector_admin_only", "Somente o administrador da empresa pode configurar o conector.");
  }
  await requirePermission(env.DB, user, tenantId, "company.conversations.manage");

  if (request.method === "GET") {
    const [connector, total] = await Promise.all([
      env.DB
        .prepare("SELECT token_hint, created_at, last_sync_at, last_sync_count FROM integration_connectors WHERE tenant_id = ?")
        .bind(tenantId)
        .first<{ token_hint: string; created_at: string; last_sync_at: string | null; last_sync_count: number | null }>(),
      env.DB.prepare("SELECT COUNT(*) AS count FROM requisitions WHERE tenant_id = ?").bind(tenantId).first<{ count: number }>(),
    ]);
    return json({
      connector: connector && {
        tokenHint: connector.token_hint,
        createdAt: connector.created_at,
        lastSyncAt: connector.last_sync_at,
        lastSyncCount: connector.last_sync_count,
      },
      requisitionCount: total?.count ?? 0,
    });
  }

  if (request.method === "POST") {
    const token = connectorToken();
    const now = new Date().toISOString();
    await env.DB
      .prepare(
        `INSERT INTO integration_connectors (tenant_id, token_hash, token_hint, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (tenant_id) DO UPDATE SET
           token_hash = excluded.token_hash, token_hint = excluded.token_hint, created_at = excluded.created_at`,
      )
      .bind(tenantId, await sha256Hex(token), token.slice(-4), now)
      .run();
    return json({ token, tokenHint: token.slice(-4), createdAt: now });
  }

  throw new ApiError(405, "method_not_allowed", "Método não permitido.");
}

export async function latestRequisitionForPhone(db: D1Database, tenantId: string, phone: string): Promise<Requisition | null> {
  return db
    .prepare(
      `SELECT number, customer_name, status, status_detail, expected_at, requested_at FROM requisitions
       WHERE tenant_id = ? AND phone_key = ? ORDER BY requested_at DESC, number DESC LIMIT 1`,
    )
    .bind(tenantId, phoneKey(phone))
    .first<Requisition>();
}

/** Só encontra a requisição quando ela pertence ao telefone que está perguntando. */
export async function requisitionForPhone(
  db: D1Database,
  tenantId: string,
  phone: string,
  number: string,
): Promise<Requisition | null> {
  const digits = number.replace(/\D/g, "").replace(/^0+/, "");
  if (!digits) return null;
  return db
    .prepare(
      `SELECT number, customer_name, status, status_detail, expected_at, requested_at FROM requisitions
       WHERE tenant_id = ? AND phone_key = ? AND (number = ? OR LTRIM(number, '0') = ?) LIMIT 1`,
    )
    .bind(tenantId, phoneKey(phone), number.trim(), digits)
    .first<Requisition>();
}
