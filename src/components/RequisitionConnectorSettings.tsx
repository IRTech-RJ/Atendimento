import { Copy, DatabaseZap, KeyRound } from "lucide-react";
import { useEffect, useState } from "react";
import { apiRequest } from "../services/auth";

interface ConnectorStatus {
  connector: {
    tokenHint: string;
    createdAt: string;
    lastSyncAt: string | null;
    lastSyncCount: number | null;
  } | null;
  requisitionCount: number;
}

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

/** Chave usada pelo conector instalado no servidor da farmácia para enviar as requisições. */
export function RequisitionConnectorSettings({ tenantPath }: { tenantPath: string }) {
  const [status, setStatus] = useState<ConnectorStatus | null>(null);
  const [newToken, setNewToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    apiRequest<ConnectorStatus>(`${tenantPath}/integrations/connector`)
      .then((result) => { if (active) setStatus(result); })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Não foi possível carregar o conector."); });
    return () => { active = false; };
  }, [tenantPath]);

  async function generate() {
    if (status?.connector && !window.confirm("Gerar uma nova chave? O conector instalado com a chave atual deixará de funcionar até receber a nova.")) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await apiRequest<{ token: string; tokenHint: string; createdAt: string }>(
        `${tenantPath}/integrations/connector`,
        { method: "POST", body: {} },
      );
      setNewToken(result.token);
      setCopied(false);
      setStatus((current) => ({
        requisitionCount: current?.requisitionCount ?? 0,
        connector: { tokenHint: result.tokenHint, createdAt: result.createdAt, lastSyncAt: null, lastSyncCount: null },
      }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível gerar a chave.");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    await navigator.clipboard.writeText(newToken);
    setCopied(true);
  }

  const connector = status?.connector;
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-teal-50 text-teal-800"><DatabaseZap className="size-5" /></span>
        <div>
          <h2 className="font-semibold text-slate-950">Conector de requisições</h2>
          <p className="mt-1 text-sm text-slate-500">
            O conector instalado no servidor da empresa envia a situação das requisições do sistema de gestão, como o FórmulaCerta. O robô usa esses dados na opção Acompanhar requisição do menu.
          </p>
        </div>
      </div>
      {error && <p role="alert" className="mt-4 text-sm text-rose-700">{error}</p>}
      {status && (
        <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-3">
          <div className="rounded-xl bg-slate-50 p-3">
            <dt className="text-slate-500">Chave</dt>
            <dd className="mt-1 font-medium text-slate-900">{connector ? `•••• ${connector.tokenHint}` : "Não gerada"}</dd>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <dt className="text-slate-500">Última sincronização</dt>
            <dd className="mt-1 font-medium text-slate-900">
              {connector?.lastSyncAt ? `${formatDateTime(connector.lastSyncAt)} · ${connector.lastSyncCount ?? 0} enviadas` : "Ainda não sincronizou"}
            </dd>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <dt className="text-slate-500">Requisições recebidas</dt>
            <dd className="mt-1 font-medium text-slate-900">{status.requisitionCount}</dd>
          </div>
        </dl>
      )}
      {newToken && (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-medium">Copie a chave agora. Ela não será exibida novamente.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-lg bg-white px-3 py-2 text-xs text-slate-900">{newToken}</code>
            <button type="button" onClick={() => void copy()}
              className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm font-medium">
              <Copy className="size-4" />{copied ? "Copiada" : "Copiar"}
            </button>
          </div>
        </div>
      )}
      <button type="button" disabled={busy || !status} onClick={() => void generate()}
        className="mt-4 inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
        <KeyRound className="size-4" />{busy ? "Gerando…" : connector ? "Gerar nova chave" : "Gerar chave do conector"}
      </button>
    </section>
  );
}
