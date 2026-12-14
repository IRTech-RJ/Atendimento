import { List, Plus, Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { apiRequest } from "../services/auth";
import type { DepartmentOption } from "./ChannelConnectionWizard";

interface MenuOption {
  id: string;
  title: string;
  target?: "department" | "whatsapp" | "order_status";
  departmentId?: string;
  whatsappPhone?: string;
  whatsappMessage?: string;
}

const whatsappTarget = "__whatsapp__";
const orderStatusTarget = "__order_status__";
const defaultRedirectMessage = "Para continuar, fale com a nossa equipe por este WhatsApp:";

interface MenuSettings {
  enabled: boolean;
  greeting: string;
  options: MenuOption[];
}

interface WhatsAppMenuSettingsProps {
  tenantPath: string;
  companyName: string;
  departments: DepartmentOption[];
}

const inputClass = "mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600/20";

export function WhatsAppMenuSettings({ tenantPath, companyName, departments }: WhatsAppMenuSettingsProps) {
  const [menu, setMenu] = useState<MenuSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    apiRequest<{ menu: MenuSettings | null }>(`${tenantPath}/whatsapp/menu`)
      .then((result) => {
        if (active) setMenu(result.menu ?? {
          enabled: true,
          greeting: `Olá, bem-vindo a ${companyName}! Como podemos ajudar?`,
          options: [],
        });
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : "Não foi possível carregar o menu.");
      });
    return () => { active = false; };
  }, [tenantPath, companyName]);

  function changeMenu(next: MenuSettings) {
    setMenu(next);
    setSaved(false);
  }

  function changeOption(id: string, changes: Partial<MenuOption>) {
    if (!menu) return;
    changeMenu({ ...menu, options: menu.options.map((row) => row.id === id ? { ...row, ...changes } : row) });
  }

  function changeDestination(option: MenuOption, value: string) {
    if (value === whatsappTarget) {
      changeOption(option.id, { target: "whatsapp", whatsappMessage: option.whatsappMessage || defaultRedirectMessage });
    } else if (value === orderStatusTarget) {
      changeOption(option.id, { target: "order_status", departmentId: option.target === "whatsapp" ? "" : option.departmentId ?? "" });
    } else {
      changeOption(option.id, { target: "department", departmentId: value });
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!menu || !menu.options.length || saving) return;
    setSaving(true);
    setError("");
    try {
      const result = await apiRequest<{ menu: MenuSettings }>(`${tenantPath}/whatsapp/menu`, {
        method: "PUT",
        body: menu,
      });
      setMenu(result.menu);
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível salvar o menu.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={(event) => void save(event)} className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-teal-50 text-teal-800"><List className="size-5" /></span>
        <div>
          <h2 className="font-semibold text-slate-950">Menu de atendimento</h2>
          <p className="mt-1 text-sm text-slate-500">Associe cada opção do WhatsApp ao setor que vai receber a conversa, ao robô de acompanhamento de requisições ou a outro número de WhatsApp.</p>
          <p className="mt-1 text-sm text-slate-500">O cliente pode digitar 0 para voltar ao menu inicial.</p>
        </div>
      </div>
      {error && <p role="alert" className="mt-4 text-sm text-rose-700">{error}</p>}
      {menu ? (
        <fieldset disabled={saving} className="mt-5 space-y-4">
          <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
            <input type="checkbox" checked={menu.enabled} onChange={(event) => changeMenu({ ...menu, enabled: event.target.checked })} className="size-4 accent-teal-700" />
            Enviar menu nas novas conversas
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Mensagem de boas-vindas
            <textarea required maxLength={1024} rows={3} value={menu.greeting} className={inputClass}
              onChange={(event) => changeMenu({ ...menu, greeting: event.target.value })} />
          </label>
          {menu.options.map((option, index) => (
            <fieldset key={option.id} className="grid gap-3 rounded-xl border border-slate-200 px-3 pb-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
              <legend className="px-1 text-xs font-medium text-slate-500">Opção {index + 1}</legend>
              <label className="text-sm font-medium text-slate-700">
                Texto no WhatsApp
                <input required maxLength={24} value={option.title} className={inputClass}
                  onChange={(event) => changeOption(option.id, { title: event.target.value })} />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Encaminhar para
                <select required value={option.target === "whatsapp" ? whatsappTarget : option.target === "order_status" ? orderStatusTarget : option.departmentId ?? ""} className={inputClass}
                  onChange={(event) => changeDestination(option, event.target.value)}>
                  <option value="">Selecione um destino</option>
                  {option.target !== "whatsapp" && option.target !== "order_status" && option.departmentId && !departments.some(({ id }) => id === option.departmentId) && (
                    <option value={option.departmentId} disabled>Setor indisponível</option>
                  )}
                  <optgroup label="Setores">
                    {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
                  </optgroup>
                  <optgroup label="Robô">
                    <option value={orderStatusTarget}>Acompanhar requisição</option>
                  </optgroup>
                  <optgroup label="Fora do Atendimento">
                    <option value={whatsappTarget}>Outro número de WhatsApp</option>
                  </optgroup>
                </select>
              </label>
              <button type="button" aria-label={`Remover opção ${index + 1}`} className="self-end justify-self-start rounded-lg p-3 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                onClick={() => changeMenu({ ...menu, options: menu.options.filter((row) => row.id !== option.id) })}>
                <Trash2 className="size-4" />
              </button>
              {option.target === "order_status" && (
                <>
                  <label className="text-sm font-medium text-slate-700 sm:col-span-2">
                    Setor que atende quando o cliente pedir a equipe
                    <select required value={option.departmentId ?? ""} className={inputClass}
                      onChange={(event) => changeOption(option.id, { departmentId: event.target.value })}>
                      <option value="">Selecione um setor</option>
                      {option.departmentId && !departments.some(({ id }) => id === option.departmentId) && (
                        <option value={option.departmentId} disabled>Setor indisponível</option>
                      )}
                      {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
                    </select>
                  </label>
                  <p className="text-xs text-slate-500 sm:col-span-3">
                    O robô reconhece o WhatsApp do cliente, oferece a requisição mais recente ou pede o número e responde a situação enviada pelo conector da farmácia.
                  </p>
                </>
              )}
              {option.target === "whatsapp" && (
                <>
                  <label className="text-sm font-medium text-slate-700">
                    Número do WhatsApp
                    <input required type="tel" inputMode="tel" maxLength={24} value={option.whatsappPhone ?? ""}
                      placeholder="21 99999-9999" className={inputClass}
                      onChange={(event) => changeOption(option.id, { whatsappPhone: event.target.value })} />
                  </label>
                  <label className="text-sm font-medium text-slate-700">
                    Mensagem antes do link
                    <input maxLength={512} value={option.whatsappMessage ?? ""} placeholder={defaultRedirectMessage} className={inputClass}
                      onChange={(event) => changeOption(option.id, { whatsappMessage: event.target.value })} />
                  </label>
                  <p className="text-xs text-slate-500 sm:col-span-3">
                    O cliente recebe a mensagem com o link wa.me do número, e a conversa é marcada como resolvida.
                  </p>
                </>
              )}
            </fieldset>
          ))}
          {!departments.length && <p className="text-sm text-slate-500">Cadastre um setor ativo em <strong>Setores</strong> para montar o menu.</p>}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" disabled={menu.options.length >= 10 || !departments.length}
              onClick={() => changeMenu({
                ...menu,
                options: [...menu.options, { id: crypto.randomUUID(), title: "", target: "department", departmentId: "" }],
              })}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 disabled:opacity-50">
              <Plus className="size-4" />Adicionar opção
            </button>
            <button type="submit" disabled={!menu.options.length}
              className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {saving ? "Salvando…" : "Salvar menu"}
            </button>
            {saved && <p role="status" className="text-sm font-medium text-teal-800">Menu salvo.</p>}
          </div>
        </fieldset>
      ) : !error && <p className="mt-4 text-sm text-slate-500">Carregando menu…</p>}
    </form>
  );
}
