import { List, Plus, Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { apiRequest } from "../services/auth";
import type { DepartmentOption } from "./ChannelConnectionWizard";

interface MenuOption {
  id: string;
  title: string;
  departmentId: string;
}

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
          <p className="mt-1 text-sm text-slate-500">Associe cada opção do WhatsApp ao setor que vai receber a conversa.</p>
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
                  onChange={(event) => changeMenu({
                    ...menu,
                    options: menu.options.map((row) => row.id === option.id ? { ...row, title: event.target.value } : row),
                  })} />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Setor responsável
                <select required value={option.departmentId} className={inputClass}
                  onChange={(event) => changeMenu({
                    ...menu,
                    options: menu.options.map((row) => row.id === option.id ? { ...row, departmentId: event.target.value } : row),
                  })}>
                  <option value="">Selecione um setor</option>
                  {option.departmentId && !departments.some(({ id }) => id === option.departmentId) && (
                    <option value={option.departmentId} disabled>Setor indisponível</option>
                  )}
                  {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
                </select>
              </label>
              <button type="button" aria-label={`Remover opção ${index + 1}`} className="self-end justify-self-start rounded-lg p-3 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                onClick={() => changeMenu({ ...menu, options: menu.options.filter((row) => row.id !== option.id) })}>
                <Trash2 className="size-4" />
              </button>
            </fieldset>
          ))}
          {!departments.length && <p className="text-sm text-slate-500">Cadastre um setor ativo em <strong>Setores</strong> para montar o menu.</p>}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" disabled={menu.options.length >= 10 || !departments.length}
              onClick={() => changeMenu({
                ...menu,
                options: [...menu.options, { id: crypto.randomUUID(), title: "", departmentId: "" }],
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
