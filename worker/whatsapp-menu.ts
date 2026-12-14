import { ApiError } from "./errors";
import { json, optionalBoolean, optionalString, readJson, requiredId, requiredString } from "./http";

// Options saved before `target` existed route to a department.
export type WhatsAppMenuOption =
  | { id: string; title: string; target?: "department"; departmentId: string }
  // The robot answers the requisition status; the department receives the conversation if the customer needs the team.
  | { id: string; title: string; target: "order_status"; departmentId: string }
  | { id: string; title: string; target: "whatsapp"; whatsappPhone: string; whatsappMessage: string };

export const defaultRedirectMessage = "Para continuar, fale com a nossa equipe por este WhatsApp:";

export function isDepartmentOption(
  option: WhatsAppMenuOption,
): option is Extract<WhatsAppMenuOption, { departmentId: string }> {
  return option.target !== "whatsapp";
}

/** Accepts digits with or without formatting; Brazilian numbers without 55 get the country code. */
function whatsappPhone(value: unknown): string {
  const digits = typeof value === "string" ? value.replace(/\D/g, "") : "";
  const normalized = digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
  if (normalized.length < 12 || normalized.length > 15) {
    throw new ApiError(422, "invalid_menu_phone", "Informe o WhatsApp com DDD, por exemplo 21 99999-9999.");
  }
  return normalized;
}

interface WhatsAppMenu {
  enabled: boolean;
  greeting: string;
  options: WhatsAppMenuOption[];
}

export function defaultIrtechMenu(departmentId: string): WhatsAppMenu {
  return {
    enabled: true,
    greeting: "Olá, bem-vindo à IRTECH! Como podemos ajudar?",
    options: [
      { id: "irtech_digitalprice", title: "1 - Digitalprice", departmentId },
      { id: "irtech_infraestrutura_ti", title: "2 - Infraestrutura e TI", departmentId },
      { id: "irtech_cftv", title: "3 - CFTV", departmentId },
      { id: "irtech_atendente", title: "4 - Falar com atendente", departmentId },
    ],
  };
}

export async function loadWhatsAppMenu(db: D1Database, tenantId: string): Promise<WhatsAppMenu | null> {
  const row = await db
    .prepare("SELECT enabled, greeting, options_json FROM whatsapp_menus WHERE tenant_id = ?")
    .bind(tenantId)
    .first<{ enabled: number; greeting: string; options_json: string }>();
  return row && { enabled: Boolean(row.enabled), greeting: row.greeting, options: JSON.parse(row.options_json) as WhatsAppMenuOption[] };
}

export async function handleWhatsAppMenu(
  request: Request,
  db: D1Database,
  tenantId: string,
  legacyPhoneId?: string,
): Promise<Response> {
  if (request.method === "GET") {
    let menu = await loadWhatsAppMenu(db, tenantId);
    if (!menu && legacyPhoneId) {
      const legacy = await db.prepare(
        `SELECT wa.default_department_id FROM whatsapp_accounts wa
         JOIN companies c ON c.id = wa.tenant_id
         WHERE wa.tenant_id = ? AND wa.phone_number_id = ? AND c.slug = 'irtech'`,
      ).bind(tenantId, legacyPhoneId).first<{ default_department_id: string }>();
      if (legacy) menu = defaultIrtechMenu(legacy.default_department_id);
    }
    return json({ menu });
  }
  if (request.method !== "PUT") throw new ApiError(405, "method_not_allowed", "Método não permitido.");

  const body = await readJson(request);
  const enabled = optionalBoolean(body, "enabled", true);
  const greeting = requiredString(body, "greeting", 1024);
  if (!Array.isArray(body.options) || !body.options.length || body.options.length > 10) {
    throw new ApiError(422, "invalid_menu_options", "Adicione entre 1 e 10 opções ao menu.");
  }
  const options = body.options.map((value): WhatsAppMenuOption => {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new ApiError(422, "invalid_menu_option", "Cada opção deve ter um título e um destino.");
    }
    const option = value as Record<string, unknown>;
    const id = crypto.randomUUID();
    const title = requiredString(option, "title", 24);
    if (option.target === "whatsapp") {
      return {
        id,
        title,
        target: "whatsapp",
        whatsappPhone: whatsappPhone(option.whatsappPhone),
        whatsappMessage: optionalString(option, "whatsappMessage", 512) || defaultRedirectMessage,
      };
    }
    const target = option.target === "order_status" ? "order_status" : "department";
    return { id, title, target, departmentId: requiredId(option.departmentId, "setor") };
  });
  if (new Set(options.map(({ title }) => title.toLocaleLowerCase("pt-BR"))).size !== options.length) {
    throw new ApiError(422, "duplicate_menu_title", "Use um título diferente para cada opção.");
  }
  const departmentIds = [...new Set(options.filter(isDepartmentOption).map(({ departmentId }) => departmentId))];
  if (departmentIds.length) {
    const placeholders = departmentIds.map(() => "?").join(", ");
    const valid = await db.prepare(
      `SELECT COUNT(*) AS count FROM departments
       WHERE tenant_id = ? AND status = 'active' AND deleted_at IS NULL AND id IN (${placeholders})`,
    ).bind(tenantId, ...departmentIds).first<{ count: number }>();
    if (valid?.count !== departmentIds.length) {
      throw new ApiError(422, "invalid_menu_department", "Selecione setores ativos da própria empresa.");
    }
  }

  await db.prepare(
    `INSERT INTO whatsapp_menus (tenant_id, enabled, greeting, options_json) VALUES (?, ?, ?, ?)
     ON CONFLICT(tenant_id) DO UPDATE SET
       enabled = excluded.enabled, greeting = excluded.greeting, options_json = excluded.options_json`,
  ).bind(tenantId, Number(enabled), greeting, JSON.stringify(options)).run();
  return json({ menu: { enabled, greeting, options } });
}
