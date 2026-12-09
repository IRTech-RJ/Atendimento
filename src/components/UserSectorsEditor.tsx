import { useEffect, useState, type FormEvent } from "react";
import { apiRequest } from "../services/auth";
import type { DepartmentOption } from "./ChannelConnectionWizard";
import { Modal } from "./Modal";

interface Assignment {
  id: string;
  canViewConversations: boolean | number;
  canReply: boolean | number;
  canManageUsers: boolean | number;
}

interface UserSectorsEditorProps {
  userPath: string;
  userName: string;
  departments: DepartmentOption[];
  onClose: () => void;
  onSaved: () => void;
}

export function UserSectorsEditor({ userPath, userName, departments, onClose, onSaved }: UserSectorsEditorProps) {
  const [assignments, setAssignments] = useState<Assignment[] | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    apiRequest<{ departments: Assignment[] }>(userPath)
      .then((result) => { if (active) setAssignments(result.departments); })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : "Não foi possível carregar os setores.");
      });
    return () => { active = false; };
  }, [userPath]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!assignments || saving) return;
    setSaving(true);
    setError("");
    try {
      await apiRequest(userPath, {
        method: "PATCH",
        body: {
          departments: assignments
            .filter(({ id }) => departments.some((department) => department.id === id))
            .map(({ id, canViewConversations, canReply, canManageUsers }) => ({
              departmentId: id,
              canViewConversations: Boolean(canViewConversations),
              canReply: Boolean(canReply),
              canManageUsers: Boolean(canManageUsers),
            })),
        },
      });
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível salvar os setores.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={`Setores de ${userName}`} description="O usuário terá acesso às conversas dos setores selecionados."
      onClose={() => { if (!saving) onClose(); }} onSubmit={(event) => void save(event)}
      submitLabel={saving ? "Salvando…" : "Salvar setores"} submitDisabled={!assignments || saving}>
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      {!assignments && !error && <p className="text-sm text-slate-500">Carregando setores…</p>}
      {assignments && (
        <fieldset disabled={saving} className="max-h-64 space-y-2 overflow-y-auto">
          <legend className="sr-only">Setores permitidos</legend>
          {departments.map(({ id, name }) => (
            <label key={id} className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2.5 text-sm text-slate-700">
              <input type="checkbox" checked={assignments.some((assignment) => assignment.id === id)}
                className="size-4 accent-teal-700"
                onChange={(event) => setAssignments(event.target.checked
                  ? [...assignments, { id, canViewConversations: true, canReply: true, canManageUsers: false }]
                  : assignments.filter((assignment) => assignment.id !== id))} />
              {name}
            </label>
          ))}
          {!departments.length && <p className="text-sm text-slate-500">Cadastre um setor ativo primeiro.</p>}
        </fieldset>
      )}
    </Modal>
  );
}
