import {
  isCompanyTrialExpired,
  requirePermission,
  requireTenantAccess,
  requireTrialWriteAccess,
  type WorkerEnv,
} from "../authorization";
import { ApiError } from "../errors";
import { json, optionalString, readJson, requiredId, requiredString } from "../http";
import { verifySecret, type AuthenticatedUser } from "../security";
import { decryptSecret, encryptSecret } from "../secret-encryption";
import {
  defaultIrtechMenu,
  handleWhatsAppMenu,
  isDepartmentOption,
  loadWhatsAppMenu,
  type WhatsAppMenuOption,
} from "../whatsapp-menu";
import {
  handleOrderButton,
  handleOrderText,
  isOrderButton,
  startOrderTracking,
  type OrderBotContext,
} from "../order-tracking";

type WhatsAppAccount = {
  phone_number_id: string;
  access_token_encrypted: string;
};

const returnMenuOption = { id: "return_to_root_menu", title: "0 - Voltar ao menu" };
const returnMenuHint = "Digite 0 para voltar ao menu inicial.";

export async function handleWhatsAppAccountRoutes(
  request: Request,
  env: WorkerEnv,
  user: AuthenticatedUser,
  tenantId: string,
  path: string[],
): Promise<Response> {
  await requireTenantAccess(env.DB, user, tenantId);
  if (user.role !== "platform_admin" && user.role !== "company_admin") {
    throw new ApiError(
      403,
      "whatsapp_admin_only",
      "Somente o administrador da empresa pode configurar o WhatsApp.",
    );
  }
  await requirePermission(env.DB, user, tenantId, "company.conversations.manage");
  if (path.length === 1 && path[0] === "menu") {
    return handleWhatsAppMenu(request, env.DB, tenantId, env.WHATSAPP_IRTECH_MENU_PHONE_NUMBER_ID);
  }
  if (path.length !== 0) throw new ApiError(404, "not_found", "Rota não encontrada.");

  if (request.method === "GET") {
    const account = await env.DB
      .prepare(
        `SELECT tenant_id, display_name, phone_number_id, default_department_id,
                enabled, created_at, updated_at
         FROM whatsapp_accounts WHERE tenant_id = ? LIMIT 1`,
      )
      .bind(tenantId)
      .first();
    return json({ account: account ?? null });
  }

  if (request.method === "PATCH") {
    const body = await readJson(request);
    const displayName = requiredString(body, "displayName", 80);
    const phoneNumberId = requiredString(body, "phoneNumberId", 100);
    const verifyToken = optionalString(body, "verifyToken", 200);
    const defaultDepartmentId = requiredId(body.defaultDepartmentId, "setor");
    const accessToken = optionalString(body, "accessToken", 1000);
    const department = await env.DB
      .prepare(
        `SELECT id FROM departments
         WHERE tenant_id = ? AND id = ? AND status = 'active' AND deleted_at IS NULL LIMIT 1`,
      )
      .bind(tenantId, defaultDepartmentId)
      .first<{ id: string }>();
    if (!department) {
      throw new ApiError(422, "invalid_department", "O setor padrão não existe ou está indisponível.");
    }

    const encryptedAccessToken = accessToken ? await encryptSecret(env, accessToken) : null;
    const result = await env.DB
      .prepare(
        `UPDATE whatsapp_accounts
         SET display_name = ?, phone_number_id = ?, verify_token = COALESCE(?, verify_token),
             access_token_encrypted = COALESCE(?, access_token_encrypted),
             default_department_id = ?, updated_at = ?
         WHERE tenant_id = ?`,
      )
      .bind(
        displayName,
        phoneNumberId,
        verifyToken || null,
        encryptedAccessToken,
        defaultDepartmentId,
        new Date().toISOString(),
        tenantId,
      )
      .run();
    if (!result.meta.changes) throw new ApiError(404, "not_found", "Conexão WhatsApp não encontrada.");
    return json({ ok: true });
  }

  if (request.method === "PUT") {
    const body = await readJson(request);
    const displayName = requiredString(body, "displayName", 80);
    const phoneNumberId = requiredString(body, "phoneNumberId", 100);
    const accessToken = requiredString(body, "accessToken", 1000);
    const verifyToken = requiredString(body, "verifyToken", 200);
    const defaultDepartmentId = requiredId(body.defaultDepartmentId, "setor");
    const department = await env.DB
      .prepare(
        `SELECT id FROM departments
         WHERE tenant_id = ? AND id = ? AND status = 'active' AND deleted_at IS NULL LIMIT 1`,
      )
      .bind(tenantId, defaultDepartmentId)
      .first<{ id: string }>();
    if (!department) {
      throw new ApiError(422, "invalid_department", "O setor padrão não existe ou está indisponível.");
    }

    const enabled = body.enabled === undefined ? true : body.enabled === true;
    const encryptedAccessToken = await encryptSecret(env, accessToken);
    const now = new Date().toISOString();
    const trialEndsAt = new Date(Date.parse(now) + 15 * 86_400_000).toISOString();
    await env.DB.batch([
      env.DB
        .prepare(
        `INSERT INTO whatsapp_accounts
         (tenant_id, display_name, phone_number_id, access_token_encrypted, verify_token, default_department_id, enabled, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(tenant_id) DO UPDATE SET
           display_name = excluded.display_name,
           phone_number_id = excluded.phone_number_id,
           access_token_encrypted = excluded.access_token_encrypted,
           verify_token = excluded.verify_token,
           default_department_id = excluded.default_department_id,
           enabled = excluded.enabled,
           updated_at = excluded.updated_at`,
        )
        .bind(tenantId, displayName, phoneNumberId, encryptedAccessToken, verifyToken, defaultDepartmentId, Number(enabled), now),
      env.DB
        .prepare(
          `UPDATE companies
           SET trial_started_at = COALESCE(trial_started_at, ?),
               trial_ends_at = COALESCE(trial_ends_at, ?),
               updated_at = ?
           WHERE id = ? AND ? = 1`,
        )
        .bind(now, trialEndsAt, now, tenantId, Number(enabled)),
    ]);
    return json({
      account: {
        tenantId,
        displayName,
        phoneNumberId,
        verifyToken,
        defaultDepartmentId,
        enabled,
        updatedAt: now,
      },
    });
  }

  if (request.method === "DELETE") {
    await env.DB.prepare("DELETE FROM whatsapp_accounts WHERE tenant_id = ?").bind(tenantId).run();
    return json({ ok: true });
  }

  throw new ApiError(405, "method_not_allowed", "Método não permitido para esta rota.");
}

export async function handleWhatsAppWebhook(request: Request, env: WorkerEnv): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== "/api/webhooks/whatsapp") return null;

  if (request.method === "GET") {
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");
    if (mode !== "subscribe" || !token || !challenge) {
      throw new ApiError(403, "invalid_webhook_verification", "Solicitação de verificação inválida.");
    }
    if (env.WHATSAPP_WEBHOOK_VERIFY_TOKEN && verifySecret(token, env.WHATSAPP_WEBHOOK_VERIFY_TOKEN)) {
      return new Response(challenge, { status: 200, headers: { "content-type": "text/plain" } });
    }
    const account = await env.DB
      .prepare("SELECT verify_token FROM whatsapp_accounts WHERE verify_token = ? AND enabled = 1 LIMIT 1")
      .bind(token)
      .first<{ verify_token: string }>();
    if (!account) throw new ApiError(403, "invalid_verify_token", "Token de verificação inválido.");
    return new Response(challenge, { status: 200, headers: { "content-type": "text/plain" } });
  }

  if (request.method !== "POST") {
    throw new ApiError(405, "method_not_allowed", "Método não permitido para este webhook.");
  }

  await verifyWebhookSignature(request, env);
  const body = await readJson(request);
  await processWhatsAppWebhook(env, body);
  return json({ received: true });
}

async function verifyWebhookSignature(request: Request, env: WorkerEnv): Promise<void> {
  if (!env.WHATSAPP_APP_SECRET) {
    throw new ApiError(
      503,
      "webhook_not_configured",
      "Configure WHATSAPP_APP_SECRET antes de receber webhooks da Meta.",
    );
  }
  const signature = request.headers.get("x-hub-signature-256");
  if (!signature?.startsWith("sha256=")) {
    throw new ApiError(401, "invalid_webhook_signature", "Assinatura do webhook ausente.");
  }
  const payload = await request.clone().arrayBuffer();
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env.WHATSAPP_APP_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signed = await crypto.subtle.sign("HMAC", key, payload);
  const supplied = signature.slice("sha256=".length);
  if (!/^[0-9a-f]+$/i.test(supplied) || supplied.length !== 64) {
    throw new ApiError(401, "invalid_webhook_signature", "Assinatura do webhook inválida.");
  }
  const suppliedBytes = Uint8Array.from(
    supplied.match(/.{2}/g)?.map((byte) => Number.parseInt(byte, 16)) ?? [],
  );
  const signedBytes = new Uint8Array(signed);
  let difference = suppliedBytes.length ^ signedBytes.length;
  const length = Math.max(suppliedBytes.length, signedBytes.length);
  for (let index = 0; index < length; index += 1) {
    difference |= (suppliedBytes[index] ?? 0) ^ (signedBytes[index] ?? 0);
  }
  if (difference !== 0) {
    throw new ApiError(401, "invalid_webhook_signature", "Assinatura do webhook inválida.");
  }
}

async function processWhatsAppWebhook(env: WorkerEnv, body: Record<string, unknown>): Promise<void> {
  const entries = Array.isArray(body.entry) ? body.entry as Array<Record<string, unknown>> : [];
  for (const entry of entries) {
    const changes = Array.isArray(entry.changes) ? entry.changes as Array<Record<string, unknown>> : [];
    for (const change of changes) {
      const value = change.value as Record<string, unknown> | undefined;
      if (!value) continue;
      const metadata = value.metadata as Record<string, unknown> | undefined;
      const phoneNumberId = typeof metadata?.phone_number_id === "string" ? metadata.phone_number_id : "";
      if (!phoneNumberId) continue;

      const account = await env.DB
        .prepare(
          `SELECT wa.tenant_id, wa.default_department_id, wa.phone_number_id,
                  wa.access_token_encrypted,
                  CASE WHEN c.status = 'active' AND c.deleted_at IS NULL THEN c.slug END AS active_company_slug
           FROM whatsapp_accounts wa
           JOIN companies c ON c.id = wa.tenant_id
           WHERE wa.phone_number_id = ? AND wa.enabled = 1 LIMIT 1`,
        )
        .bind(phoneNumberId)
        .first<WhatsAppAccount & { tenant_id: string; default_department_id: string; active_company_slug: string | null }>();
      if (!account) continue;
      if (await isCompanyTrialExpired(env.DB, account.tenant_id)) {
        console.warn("WhatsApp webhook ignored because the company trial has expired.");
        continue;
      }

      const statuses = Array.isArray(value.statuses) ? value.statuses as Array<Record<string, unknown>> : [];
      for (const status of statuses) {
        const externalId = typeof status.id === "string" ? status.id : "";
        const providerStatus = typeof status.status === "string" ? status.status : "";
        if (externalId && providerStatus) {
          await env.DB
            .prepare(
              `UPDATE messages SET provider_status = ?
               WHERE tenant_id = ? AND provider = 'whatsapp' AND provider_external_id = ?`,
            )
            .bind(providerStatus, account.tenant_id, externalId)
            .run();
        }
      }

      const messages = Array.isArray(value.messages) ? value.messages as Array<Record<string, unknown>> : [];
      if (!messages.length) continue;
      const legacyMenu = account.active_company_slug === "irtech" && phoneNumberId === env.WHATSAPP_IRTECH_MENU_PHONE_NUMBER_ID
        ? defaultIrtechMenu(account.default_department_id)
        : null;
      const menu = account.active_company_slug ? await loadWhatsAppMenu(env.DB, account.tenant_id) ?? legacyMenu : null;
      for (const message of messages) {
        await receiveWhatsAppMessage(
          env, account, account.tenant_id, account.default_department_id, message,
          menu?.enabled ? { account, greeting: menu.greeting, options: menu.options } : null,
          legacyMenu?.options,
        );
      }
    }
  }
}

async function receiveWhatsAppMessage(
  env: WorkerEnv,
  account: WhatsAppAccount,
  tenantId: string,
  departmentId: string,
  message: Record<string, unknown>,
  menu: { account: WhatsAppAccount; greeting: string; options: WhatsAppMenuOption[] } | null,
  legacyOptions?: WhatsAppMenuOption[],
): Promise<void> {
  const externalId = typeof message.id === "string" ? message.id : "";
  if (!externalId) return;
  const duplicate = await env.DB
    .prepare("SELECT id FROM messages WHERE provider = 'whatsapp' AND provider_external_id = ? LIMIT 1")
    .bind(externalId)
    .first<{ id: string }>();
  if (duplicate) return;

  const waId = typeof message.from === "string" ? message.from.replace(/\D/g, "") : "";
  if (!waId) return;
  const phone = `+${waId}`;
  const interactive = message.interactive as {
    type?: string;
    list_reply?: { id?: string; title?: string };
    button_reply?: { id?: string; title?: string };
  } | undefined;
  const listReply = interactive?.type === "list_reply" ? interactive.list_reply : undefined;
  const buttonReply = interactive?.type === "button_reply" ? interactive.button_reply : undefined;
  const contextId = (message.context as { id?: unknown } | undefined)?.id;
  const timestampSeconds = typeof message.timestamp === "string" ? Number(message.timestamp) : NaN;
  const timestampDate = Number.isFinite(timestampSeconds) ? new Date(timestampSeconds * 1000) : new Date();
  const timestamp = Number.isFinite(timestampDate.getTime()) ? timestampDate.toISOString() : new Date().toISOString();

  let contact = await env.DB
    .prepare(
      `SELECT id, name FROM contacts
       WHERE tenant_id = ? AND phone IN (?, ?) AND deleted_at IS NULL
       ORDER BY phone = ? DESC LIMIT 1`,
    )
    .bind(tenantId, phone, waId, phone)
    .first<{ id: string; name: string }>();
  if (!contact) {
    contact = await env.DB
      .prepare(
        `INSERT INTO contacts (id, tenant_id, name, phone, notes) VALUES (?, ?, ?, ?, '')
         ON CONFLICT (tenant_id, phone) WHERE deleted_at IS NULL DO UPDATE SET phone = excluded.phone
         RETURNING id, name`,
      )
      .bind(crypto.randomUUID(), tenantId, phone, phone)
      .first<{ id: string; name: string }>();
    if (!contact) throw new ApiError(500, "whatsapp_contact_missing", "Não foi possível registrar o contato.");
  }

  // Route only a reply to a list actually sent to this contact in this workspace.
  const sentMenu = listReply && typeof contextId === "string" ? await env.DB.prepare(
    `SELECT m.conversation_id, m.whatsapp_menu_options
     FROM messages m
     JOIN conversations cv ON cv.tenant_id = m.tenant_id AND cv.id = m.conversation_id
     WHERE m.tenant_id = ? AND cv.contact_id = ? AND m.provider = 'whatsapp'
       AND m.provider_external_id = ? AND m.whatsapp_menu_options IS NOT NULL`,
  ).bind(tenantId, contact.id, contextId)
    .first<{ conversation_id: string; whatsapp_menu_options: string }>() : null;
  const options = sentMenu ? JSON.parse(sentMenu.whatsapp_menu_options) as WhatsAppMenuOption[] : legacyOptions;
  const menuOption = listReply && options?.find(option => option.id === listReply.id);
  const textRecord = message.text as Record<string, unknown> | undefined;
  const withinReplyWindow = Date.now() - timestampDate.getTime() < 86_400_000;
  const returnToMenu = Boolean(menu && withinReplyWindow && (
    (typeof textRecord?.body === "string" && textRecord.body.trim() === "0") ||
    (sentMenu && listReply?.id === returnMenuOption.id)
  ));
  let text = "Mídia ou mensagem não suportada recebida pelo WhatsApp.";
  if (returnToMenu) {
    text = returnMenuOption.title;
  } else if (typeof textRecord?.body === "string") {
    text = textRecord.body;
  } else if (menuOption) {
    text = `Opção escolhida · ${menuOption.title}`;
  } else if (typeof listReply?.title === "string") {
    text = listReply.title;
  } else if (typeof buttonReply?.title === "string") {
    text = buttonReply.title;
  }

  const activeConversation = `SELECT id FROM conversations
    WHERE tenant_id = ? AND contact_id = ? AND status IN ('open', 'pending') AND deleted_at IS NULL
    ORDER BY (id = ?) DESC, updated_at DESC, id DESC LIMIT 1`;
  const conversationId = crypto.randomUUID();
  const inboundId = crypto.randomUUID();
  const previousConversation = returnToMenu
    ? await env.DB.prepare(activeConversation).bind(tenantId, contact.id, conversationId).first<{ id: string }>()
    : null;
  // Keep the new conversation and its first message in the same transaction so a redelivery cannot send another menu.
  const [opened, received, , redirectClaim] = await env.DB.batch([
    env.DB
      .prepare(
        `INSERT INTO conversations
         (id, tenant_id, contact_id, department_id, subject)
         SELECT ?, ?, ?, ?, ?
         WHERE (? = 1 OR NOT EXISTS (${activeConversation}))
           AND NOT EXISTS (
             SELECT 1 FROM messages WHERE provider = 'whatsapp' AND provider_external_id = ?
           )`,
      )
      .bind(
        conversationId, tenantId, contact.id, departmentId, `WhatsApp ${phone}`,
        Number(returnToMenu), tenantId, contact.id, conversationId, externalId,
      ),
    env.DB
      .prepare(
        `INSERT INTO messages
         (id, tenant_id, conversation_id, sender_user_id, direction, body, created_at,
          provider, provider_external_id, provider_status)
         SELECT ?, ?, active.id, NULL, 'inbound', ?, ?, 'whatsapp', ?, 'received'
         FROM (${activeConversation}) AS active WHERE 1
         ON CONFLICT (provider, provider_external_id) WHERE provider_external_id IS NOT NULL DO NOTHING`,
      )
      .bind(inboundId, tenantId, text, timestamp, externalId, tenantId, contact.id, conversationId),
    env.DB
      .prepare(
        `UPDATE conversations SET status = 'open', updated_at = MAX(updated_at, ?)
         WHERE tenant_id = ? AND id = (
           SELECT conversation_id FROM messages WHERE tenant_id = ? AND id = ?
         )`,
      )
      .bind(timestamp, tenantId, tenantId, inboundId),
    ...(menuOption && sentMenu && !isDepartmentOption(menuOption) ? [
      // Claim the redirect once; the link is sent only when this update wins.
      env.DB.prepare(
        `UPDATE conversations SET whatsapp_menu_selected = 1
         WHERE tenant_id = ? AND id = ? AND whatsapp_menu_selected = 0
           AND EXISTS (
             SELECT 1 FROM messages WHERE tenant_id = ? AND id = ? AND conversation_id = ?
           )`,
      ).bind(tenantId, sentMenu.conversation_id, tenantId, inboundId, sentMenu.conversation_id),
    ] : []),
    ...(menuOption && sentMenu && isDepartmentOption(menuOption) ? [
      env.DB.prepare(
        `UPDATE conversations
         SET assigned_user_id = CASE WHEN department_id = ? THEN assigned_user_id ELSE NULL END,
             department_id = ?, whatsapp_menu_selected = 1
         WHERE tenant_id = ? AND id = ? AND department_id = ? AND whatsapp_menu_selected = 0
           AND EXISTS (
             SELECT 1 FROM messages WHERE tenant_id = ? AND id = ? AND conversation_id = ?
           )
           AND EXISTS (
             SELECT 1 FROM departments WHERE tenant_id = ? AND id = ?
               AND status = 'active' AND deleted_at IS NULL
           )`,
      ).bind(
        menuOption.departmentId, menuOption.departmentId, tenantId, sentMenu.conversation_id, departmentId,
        tenantId, inboundId, sentMenu.conversation_id, tenantId, menuOption.departmentId,
      ),
    ] : []),
  ]);

  if (menuOption && sentMenu && menuOption.target === "whatsapp" && redirectClaim?.meta.changes) {
    await redirectToWhatsApp(env, account, tenantId, sentMenu.conversation_id, waId, menuOption, Boolean(menu));
    return;
  }
  if (received.meta.changes && withinReplyWindow && !returnToMenu) {
    const startTracking = menuOption?.target === "order_status" && sentMenu && redirectClaim?.meta.changes;
    const orderButton = isOrderButton(buttonReply?.id) ? buttonReply.id : undefined;
    const conversation = startTracking || orderButton || typeof textRecord?.body === "string"
      ? await env.DB.prepare(
        `SELECT cv.id, cv.bot_step FROM messages m
         JOIN conversations cv ON cv.tenant_id = m.tenant_id AND cv.id = m.conversation_id
         WHERE m.tenant_id = ? AND m.id = ?`,
      ).bind(tenantId, inboundId).first<{ id: string; bot_step: string | null }>()
      : null;
    if (conversation) {
      const bot: OrderBotContext = {
        db: env.DB,
        tenantId,
        conversationId: conversation.id,
        phone: waId,
        send: (payload, body) => sendBotMessage(env, account, tenantId, conversation.id, waId, payload, body),
      };
      if (startTracking) {
        await startOrderTracking(bot);
        return;
      }
      if (orderButton) {
        await handleOrderButton(bot, orderButton);
        return;
      }
      if (conversation.bot_step && typeof textRecord?.body === "string" && !opened.meta.changes &&
        await handleOrderText(bot, conversation.bot_step, textRecord.body)) {
        return;
      }
    }
  }
  if (!menu || !opened.meta.changes || !received.meta.changes || !withinReplyWindow || (interactive && !returnToMenu)) {
    return;
  }
  const departments = await env.DB.prepare(
    "SELECT id FROM departments WHERE tenant_id = ? AND status = 'active' AND deleted_at IS NULL",
  ).bind(tenantId).all<{ id: string }>();
  const activeDepartmentIds = new Set(departments.results.map(({ id }) => id));
  const availableOptions = menu.options.filter(option => !isDepartmentOption(option) || activeDepartmentIds.has(option.departmentId));
  if (!availableOptions.length) return;
  const rows = availableOptions.map(({ id, title }) => ({ id, title }));
  if (rows.length < 10) rows.push(returnMenuOption);
  const greeting = personalizeGreeting(menu.greeting, contact.name);
  let welcome: { id: string };
  try {
    welcome = await sendWhatsAppMessage(env, menu.account, waId, {
      type: "interactive",
      interactive: {
        type: "list",
        body: { text: greeting },
        footer: { text: returnMenuHint },
        action: {
          button: "Ver opções",
          sections: [{ title: "Atendimento", rows }],
        },
      },
    });
  } catch {
    console.warn("Não foi possível confirmar o envio do menu de boas-vindas do WhatsApp.");
    return;
  }

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO messages
       (id, tenant_id, conversation_id, direction, body, provider, provider_external_id, provider_status, whatsapp_menu_options)
       VALUES (?, ?, ?, 'outbound', ?, 'whatsapp', ?, 'accepted', ?)`,
    )
    .bind(
      crypto.randomUUID(), tenantId, conversationId,
      [greeting, ...rows.map(option => option.title), returnMenuHint].join("\n"),
      welcome.id, JSON.stringify(availableOptions),
    ),
    ...(previousConversation ? [
      // Keep the history in its original sector when the contact starts again.
      env.DB.prepare(
        `UPDATE conversations SET status = 'resolved'
         WHERE tenant_id = ? AND id = ? AND status IN ('open', 'pending') AND deleted_at IS NULL`,
      ).bind(tenantId, previousConversation.id),
    ] : []),
  ]);
}

/** Mensagem automática do robô: enviada pela Meta e registrada no histórico para a equipe ver. */
async function sendBotMessage(
  env: WorkerEnv,
  account: WhatsAppAccount,
  tenantId: string,
  conversationId: string,
  recipient: string,
  message: Record<string, unknown>,
  body: string,
): Promise<boolean> {
  let sent: { id: string };
  try {
    sent = await sendWhatsAppMessage(env, account, recipient, message);
  } catch {
    console.warn("Não foi possível enviar a resposta automática do WhatsApp.");
    return false;
  }
  await env.DB.prepare(
    `INSERT INTO messages
     (id, tenant_id, conversation_id, direction, body, provider, provider_external_id, provider_status)
     VALUES (?, ?, ?, 'outbound', ?, 'whatsapp', ?, 'accepted')`,
  ).bind(crypto.randomUUID(), tenantId, conversationId, body, sent.id).run();
  return true;
}

function personalizeGreeting(greeting: string, contactName: string): string {
  const firstName = contactName.trim().split(/\s+/u)[0];
  if (!/\p{L}/u.test(firstName)) return greeting;
  const remainder = greeting
    .replace(/^olá(?=[,!.\s]|$)[,!.\s]*/iu, "")
    .replace(/^\p{Ll}/u, (letter) => letter.toLocaleUpperCase("pt-BR"));
  const personalized = remainder ? `Olá, ${firstName}!\n${remainder}` : `Olá, ${firstName}!`;
  return personalized.length <= 1024 ? personalized : greeting;
}

/** Sends the click-to-chat link and closes the conversation; on failure it stays open for the team. */
async function redirectToWhatsApp(
  env: WorkerEnv,
  account: WhatsAppAccount,
  tenantId: string,
  conversationId: string,
  recipient: string,
  option: Extract<WhatsAppMenuOption, { target: "whatsapp" }>,
  menuEnabled: boolean,
): Promise<void> {
  const body = [option.whatsappMessage, `https://wa.me/${option.whatsappPhone}`, ...(menuEnabled ? [returnMenuHint] : [])].join("\n");
  let sent: { id: string };
  try {
    sent = await sendWhatsAppMessage(env, account, recipient, {
      type: "text",
      text: { preview_url: true, body },
    });
  } catch {
    console.warn("Não foi possível enviar o link de WhatsApp escolhido no menu.");
    return;
  }
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO messages
       (id, tenant_id, conversation_id, direction, body, provider, provider_external_id, provider_status)
       VALUES (?, ?, ?, 'outbound', ?, 'whatsapp', ?, 'accepted')`,
    ).bind(crypto.randomUUID(), tenantId, conversationId, body, sent.id),
    env.DB.prepare(
      "UPDATE conversations SET status = 'resolved', updated_at = ? WHERE tenant_id = ? AND id = ?",
    ).bind(new Date().toISOString(), tenantId, conversationId),
  ]);
}

export async function sendWhatsAppText(
  env: WorkerEnv,
  tenantId: string,
  conversationId: string,
  text: string,
): Promise<{ id: string } | null> {
  await requireTrialWriteAccess(env.DB, tenantId);
  const account = await env.DB
    .prepare(
      `SELECT wa.phone_number_id, wa.access_token_encrypted
       FROM whatsapp_accounts wa
       WHERE wa.tenant_id = ? AND wa.enabled = 1 LIMIT 1`,
    )
    .bind(tenantId)
    .first<WhatsAppAccount>();
  if (!account) return null;

  const conversation = await env.DB
    .prepare(
      `SELECT ct.phone FROM conversations cv
       JOIN contacts ct ON ct.id = cv.contact_id AND ct.tenant_id = cv.tenant_id
       WHERE cv.tenant_id = ? AND cv.id = ? AND cv.deleted_at IS NULL LIMIT 1`,
    )
    .bind(tenantId, conversationId)
    .first<{ phone: string }>();
  if (!conversation) throw new ApiError(404, "not_found", "Conversa não encontrada.");

  return sendWhatsAppMessage(env, account, conversation.phone.replace(/\D/g, ""), {
    type: "text",
    text: { preview_url: false, body: text },
  });
}

async function sendWhatsAppMessage(
  env: WorkerEnv,
  account: WhatsAppAccount,
  recipient: string,
  message: Record<string, unknown>,
): Promise<{ id: string }> {
  const accessToken = await decryptSecret(env, account.access_token_encrypted);
  const version = env.WHATSAPP_GRAPH_VERSION ?? "v22.0";
  let response: Response;
  try {
    response = await fetch(
      `https://graph.facebook.com/${version}/${account.phone_number_id}/messages`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${accessToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: recipient,
          ...message,
        }),
        signal: AbortSignal.timeout(15_000),
      },
    );
  } catch (error) {
    throw new ApiError(
      502,
      "whatsapp_send_failed",
      error instanceof Error ? `Falha de conexão com a Meta: ${error.name}.` : "Falha de conexão com a Meta.",
    );
  }
  const payload = await response.json() as {
    messages?: Array<{ id?: string }>;
    error?: { message?: string };
  };
  if (!response.ok) {
    throw new ApiError(
      502,
      "whatsapp_send_failed",
      payload.error?.message ?? "Não foi possível enviar pela WhatsApp Cloud API.",
    );
  }
  const id = payload.messages?.[0]?.id;
  if (!id) {
    throw new ApiError(502, "whatsapp_send_failed", "A Meta não retornou o identificador da mensagem.");
  }
  return { id };
}
