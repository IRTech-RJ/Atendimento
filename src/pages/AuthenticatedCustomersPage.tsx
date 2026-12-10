import { Pencil, Plus, Search } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { FormField } from "../components/FormField";
import { Modal } from "../components/Modal";
import { apiRequest } from "../services/auth";

interface Customer {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  notes: string;
}

interface AuthenticatedCustomersPageProps {
  tenantPath: string;
  canCreate: boolean;
  readOnly: boolean;
}

export function AuthenticatedCustomersPage({ tenantPath, canCreate, readOnly }: AuthenticatedCustomersPageProps) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Customer | "new" | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    const query = new URLSearchParams({ q: search.trim() });
    const delay = window.setTimeout(() => {
      apiRequest<{ contacts: Customer[] }>(`${tenantPath}/contacts?${query}`)
        .then(({ contacts }) => { if (active) setCustomers(contacts); })
        .catch((cause) => {
          if (active) setError(cause instanceof Error ? cause.message : "Não foi possível carregar os clientes.");
        })
        .finally(() => { if (active) setLoading(false); });
    }, 200);
    return () => {
      active = false;
      window.clearTimeout(delay);
    };
  }, [revision, search, tenantPath]);

  function startEditing(customer: Customer | "new") {
    setFormError("");
    setNotice("");
    setEditing(customer);
  }

  async function saveCustomer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (editing === null || saving || readOnly) return;
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const inputPhone = String(data.get("phone") ?? "").trim();
    const digits = inputPhone.replace(/\D/g, "");
    const phone = !inputPhone.startsWith("+") && (digits.length === 10 || digits.length === 11)
      ? `+55${digits}`
      : inputPhone;
    const isNew = editing === "new";
    const path = isNew ? `${tenantPath}/contacts` : `${tenantPath}/contacts/${editing.id}`;
    const body = {
      name,
      ...(isNew || inputPhone !== editing.phone ? { phone } : {}),
      email: data.get("email"),
      notes: data.get("notes"),
    };
    setSaving(true);
    setFormError("");
    try {
      await apiRequest(path, { method: isNew ? "POST" : "PATCH", body });
      setEditing(null);
      setNotice(isNew ? "Cliente cadastrado." : "Cliente atualizado.");
      if (isNew) setSearch(name);
      setRevision((current) => current + 1);
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "Não foi possível salvar o cliente.");
    } finally {
      setSaving(false);
    }
  }

  const customer = editing === "new" ? null : editing;

  return (
    <section className="mt-7 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative min-w-48 flex-1 sm:max-w-md">
          <Search className="pointer-events-none absolute left-3 top-3 size-4 text-slate-400" />
          <input aria-label="Buscar cliente" placeholder="Buscar por nome, WhatsApp ou e-mail" maxLength={120}
            value={search} onChange={(event) => setSearch(event.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-teal-600/20" />
        </label>
        {canCreate && !readOnly && (
          <button type="button" onClick={() => startEditing("new")}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-700">
            <Plus className="size-4" />Cadastrar cliente
          </button>
        )}
      </div>
      {notice && <p role="status" className="text-sm font-medium text-teal-800">{notice}</p>}
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      <div aria-busy={loading} className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
        {customers.map((record) => (
          <article key={record.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-5">
            <div className="min-w-0">
              <h2 className="break-words text-sm font-semibold text-slate-950">{record.name}</h2>
              <p className="break-words text-xs text-slate-500">{record.phone}{record.email && ` · ${record.email}`}</p>
            </div>
            {!readOnly && (
              <button type="button" aria-label={`Editar ${record.name}`} onClick={() => startEditing(record)}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50">
                <Pencil className="size-3.5" />Editar
              </button>
            )}
          </article>
        ))}
        {loading && <p className="px-4 py-4 text-sm text-slate-500">Buscando clientes…</p>}
        {!loading && !error && !customers.length && (
          <p className="px-5 py-10 text-center text-sm text-slate-500">Nenhum cliente encontrado.</p>
        )}
      </div>
      {editing !== null && (
        <Modal title={customer ? "Editar cliente" : "Cadastrar cliente"}
          description="O robô usa o primeiro nome na saudação quando reconhece o WhatsApp."
          onClose={() => { if (!saving) setEditing(null); }} onSubmit={(event) => void saveCustomer(event)}
          submitLabel={saving ? "Salvando…" : "Salvar cliente"} submitDisabled={saving || readOnly}>
          {formError && <p role="alert" className="text-sm text-rose-700">{formError}</p>}
          <FormField label="Nome do cliente" name="name" defaultValue={customer?.name} required maxLength={120} autoComplete="off" />
          <FormField label="WhatsApp" name="phone" type="tel" defaultValue={customer?.phone} required maxLength={32} placeholder="24 99999-9999" aria-describedby="customer-phone-help" />
          <p id="customer-phone-help" className="text-xs text-slate-500">Use o DDD no Brasil ou +DDI para outros países.</p>
          <FormField label="E-mail (opcional)" name="email" type="email" defaultValue={customer?.email ?? ""} maxLength={254} autoComplete="off" />
          <label className="block text-sm font-medium text-slate-700">
            Observações (opcional)
            <textarea name="notes" defaultValue={customer?.notes} rows={2} maxLength={2000}
              className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-teal-600/20" />
          </label>
        </Modal>
      )}
    </section>
  );
}
