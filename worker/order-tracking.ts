import {
  formatDate,
  latestRequisitionForPhone,
  requisitionForPhone,
  requisitionStatuses,
  type Requisition,
} from "./requisitions";

/** Envia a mensagem pelo WhatsApp e a registra na conversa; devolve false se a Meta recusar. */
export type BotSender = (message: Record<string, unknown>, body: string) => Promise<boolean>;

export interface OrderBotContext {
  db: D1Database;
  tenantId: string;
  conversationId: string;
  phone: string;
  send: BotSender;
}

const buttonPrefix = "order_";
const showButton = "order_show:";
const otherButton = { id: "order_other", title: "Outra requisição" };
const teamButton = { id: "order_team", title: "Falar com a equipe" };
const maxNumberAttempts = 2;

export function isOrderButton(id: string | undefined): id is string {
  return typeof id === "string" && id.startsWith(buttonPrefix);
}

async function setStep(context: OrderBotContext, step: string | null): Promise<void> {
  await context.db
    .prepare("UPDATE conversations SET bot_step = ? WHERE tenant_id = ? AND id = ?")
    .bind(step, context.tenantId, context.conversationId)
    .run();
}

function buttons(body: string, rows: Array<{ id: string; title: string }>): Record<string, unknown> {
  return {
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: body },
      action: { buttons: rows.map((row) => ({ type: "reply", reply: row })) },
    },
  };
}

async function sendButtons(context: OrderBotContext, body: string, rows: Array<{ id: string; title: string }>) {
  return context.send(buttons(body, rows), [body, ...rows.map(({ title }) => `[${title}]`)].join("\n"));
}

async function sendText(context: OrderBotContext, body: string) {
  return context.send({ type: "text", text: { preview_url: false, body } }, body);
}

async function askNumber(context: OrderBotContext, attempt = 0): Promise<void> {
  if (await sendText(context, "Por favor, digite o número da sua requisição.")) {
    await setStep(context, `order_number:${attempt}`);
  }
}

async function handOff(context: OrderBotContext, intro = "Certo!"): Promise<void> {
  await setStep(context, null);
  await sendText(context, `${intro} Um atendente da nossa equipe vai continuar o atendimento por aqui.`);
}

async function showRequisition(context: OrderBotContext, requisition: Requisition): Promise<void> {
  const lines = [
    `Requisição nº ${requisition.number} (${formatDate(requisition.requested_at)})`,
    `Situação: *${requisitionStatuses[requisition.status] ?? requisition.status}*`,
  ];
  if (requisition.status_detail) lines.push(requisition.status_detail);
  if (requisition.expected_at && !["entregue", "cancelada"].includes(requisition.status)) {
    lines.push(`Previsão: ${formatDate(requisition.expected_at)}`);
  }
  lines.push("", "Posso ajudar em algo mais?");
  await setStep(context, null);
  await sendButtons(context, lines.join("\n"), [otherButton, teamButton]);
}

/** Primeira etapa, quando o cliente escolhe a opção de acompanhar requisição no menu. */
export async function startOrderTracking(context: OrderBotContext): Promise<void> {
  const latest = await latestRequisitionForPhone(context.db, context.tenantId, context.phone);
  if (!latest) {
    await askNumber(context);
    return;
  }
  const body = [
    `Encontrei sua requisição mais recente: nº ${latest.number}, de ${formatDate(latest.requested_at)}.`,
    "Quer acompanhar essa requisição?",
  ].join("\n");
  if (await sendButtons(context, body, [
    { id: `${showButton}${latest.number}`.slice(0, 256), title: "Sim, essa" },
    otherButton,
    teamButton,
  ])) {
    await setStep(context, "order_choice");
  }
}

export async function handleOrderButton(context: OrderBotContext, id: string): Promise<void> {
  if (id.startsWith(showButton)) {
    const requisition = await requisitionForPhone(context.db, context.tenantId, context.phone, id.slice(showButton.length));
    if (requisition) await showRequisition(context, requisition);
    else await askNumber(context);
    return;
  }
  if (id === otherButton.id) {
    await askNumber(context);
    return;
  }
  await handOff(context);
}

/** Trata o texto digitado durante uma etapa do robô; devolve false quando a mensagem é para a equipe. */
export async function handleOrderText(context: OrderBotContext, step: string, message: string): Promise<boolean> {
  const typed = message.trim();
  if (step === "order_choice") {
    if (/^(sim|s|essa|1)$/iu.test(typed)) {
      const latest = await latestRequisitionForPhone(context.db, context.tenantId, context.phone);
      if (latest) await showRequisition(context, latest);
      else await askNumber(context);
      return true;
    }
    if (/\d{3,}/.test(typed)) return handleOrderText(context, "order_number:0", typed);
    await setStep(context, null);
    return false;
  }

  const attempt = /^order_number:(\d+)$/.exec(step);
  if (!attempt) return false;
  const digits = typed.replace(/\D/g, "");
  if (!digits) {
    await setStep(context, null);
    return false;
  }
  const requisition = await requisitionForPhone(context.db, context.tenantId, context.phone, typed);
  if (requisition) {
    await showRequisition(context, requisition);
    return true;
  }
  const nextAttempt = Number(attempt[1]) + 1;
  if (nextAttempt >= maxNumberAttempts) {
    await handOff(context, `Não encontrei a requisição nº ${digits} vinculada a este WhatsApp.`);
    return true;
  }
  if (await sendText(
    context,
    `Não encontrei a requisição nº ${digits} vinculada a este WhatsApp. Confira o número e digite novamente.`,
  )) {
    await setStep(context, `order_number:${nextAttempt}`);
  }
  return true;
}
