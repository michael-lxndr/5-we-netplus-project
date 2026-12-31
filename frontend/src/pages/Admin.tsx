import { useMemo, useState, useRef, useEffect } from "react";
import {
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  RotateCcw,
  Save,
  Settings2,
  FileSpreadsheet,
} from "lucide-react";
import { useApp } from "../context/AppContext";
import { assertAdmin, timestampLabel } from "../domain/attendance";
import { createDemo, emptyData } from "../domain/demo";
import { withAudit } from "../services/storage";
import { tableExport, downloadBytes } from "../services/reports";
import type { DemoUser, Role, Rules } from "../domain/types";
import { api, recordExport, type AttendanceBackup } from "../services/api";
import {
  Badge,
  Card,
  Confirm,
  Empty,
  Modal,
  PageHeading,
  Pagination,
  usePagination,
  Neus,
} from "../components/ui";

export function Settings() {
  const { data, update, setFilters, saving, mode } = useApp();
  const [rules, setRules] = useState<Rules>({
    ...data.rules,
    weekdays: [...data.rules.weekdays],
  });
  const [confirm, setConfirm] = useState<"save" | "seed" | "clear" | null>(
    null,
  );
  const dirty = JSON.stringify(rules) !== JSON.stringify(data.rules);
  useEffect(() => {
    setRules({ ...data.rules, weekdays: [...data.rules.weekdays] });
  }, [JSON.stringify(data.rules)]);
  const labels = [
    "Domingo",
    "Lunes",
    "Martes",
    "Miércoles",
    "Jueves",
    "Viernes",
    "Sábado",
  ];
  async function apply() {
    if (confirm === "save")
      await update(
        (d, u) => {
          assertAdmin(u.role);
          return withAudit(
            { ...d, rules },
            u,
            "Configuración de reglas demo",
            `Entrada ${rules.start} · tolerancia ${rules.tolerance} min · días ${rules.weekdays.join(", ")} · estimaciones ${rules.enabled ? "activadas" : "desactivadas"}`,
          );
        },
        "Parámetros guardados. Los indicadores se han recalculado.",
        { type: "rules", rules },
      );
    else {
      await update(
        (d, u) => {
          assertAdmin(u.role);
          const next = confirm === "seed" ? createDemo() : emptyData();
          return withAudit(
            { ...next, users: d.users, rules: d.rules, audits: d.audits },
            u,
            confirm === "seed"
              ? "Reinicio de demostración"
              : "Limpieza de datos",
            confirm === "seed"
              ? `${next.employees.length} colaboradores ficticios cargados.`
              : "Se eliminaron colaboradores, marcaciones e importaciones del servidor.",
          );
        },
        confirm === "seed"
          ? "Datos de demostración restaurados."
          : "Datos de asistencia eliminados.",
        { type: "reset", mode: confirm === "seed" ? "seed" : "clear" },
      );
      const { defaultFilters } = await import("../domain/attendance");
      setFilters(
        defaultFilters(confirm === "seed" ? createDemo() : emptyData()),
      );
    }
  }
  return (
    <>
      <PageHeading
        title="Configuración"
        subtitle="Parámetros de demostración y administración de los datos de asistencia."
      />
      <Card className="tutorial-settings">
        <Neus
          mensaje="¿Volvemos a recorrer Nettplus?"
          detalle="Conoce cada sección a tu ritmo. Puedes repetir la guía cuando quieras."
          accion={
            <button
              className="btn primary"
              onClick={() =>
                window.dispatchEvent(new Event("nettplus:tutorial"))
              }
            >
              Ver tutorial
            </button>
          }
        />
      </Card>
      <Card
        title="Reglas de asistencia"
        subtitle="Requieren validación del cliente antes de considerarse políticas oficiales."
        action={<Settings2 size={20} className="muted" />}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setConfirm("save");
          }}
        >
          <label className="switch-line">
            <input
              type="checkbox"
              checked={rules.enabled}
              onChange={(e) =>
                setRules((r) => ({ ...r, enabled: e.target.checked }))
              }
            />
            <span>
              <strong>Usar parámetros DEMO para estimaciones</strong>
              <small>
                Al desactivarlos, puntualidad, atrasos y ausencias mostrarán un
                estado pendiente.
              </small>
            </span>
          </label>
          <div className="settings-grid">
            <label>
              Hora de entrada
              <input
                required
                type="time"
                value={rules.start}
                onChange={(e) =>
                  setRules((r) => ({ ...r, start: e.target.value }))
                }
              />
            </label>
            <label>
              Tolerancia (minutos)
              <input
                required
                type="number"
                min={0}
                max={120}
                value={rules.tolerance}
                onChange={(e) =>
                  setRules((r) => ({ ...r, tolerance: Number(e.target.value) }))
                }
              />
            </label>
            <label>
              Tamaño máximo de Excel (MB)
              <input
                required
                type="number"
                min={1}
                max={50}
                value={rules.maxFileMB}
                onChange={(e) =>
                  setRules((r) => ({ ...r, maxFileMB: Number(e.target.value) }))
                }
              />
            </label>
          </div>
          <fieldset className="weekday-picker">
            <legend>Días laborables de demostración</legend>
            {labels.map((day, i) => (
              <label key={day}>
                <input
                  type="checkbox"
                  checked={rules.weekdays.includes(i)}
                  onChange={(e) =>
                    setRules((r) => ({
                      ...r,
                      weekdays: e.target.checked
                        ? [...r.weekdays, i].sort()
                        : r.weekdays.filter((d) => d !== i),
                    }))
                  }
                />
                {day}
              </label>
            ))}
          </fieldset>
          <p className="fine-print">
            Una asistencia representa un día con al menos una marcación. La
            puntualidad usa únicamente días con entrada clasificada. Las
            ausencias requieren fecha de inicio laboral y cobertura importada;
            no incluyen feriados ni justificaciones. Las horas extra están
            pendientes de validación.
          </p>
          <div className="card-actions">
            <button
              type="button"
              className="btn"
              disabled={!dirty}
              onClick={() =>
                setRules({ ...data.rules, weekdays: [...data.rules.weekdays] })
              }
            >
              Descartar cambios
            </button>
            <button
              className="btn primary"
              disabled={!dirty || saving || !rules.weekdays.length}
            >
              <Save size={16} />
              Guardar parámetros
            </button>
          </div>
        </form>
      </Card>
      <Card
        title="Datos de demostración"
        subtitle={
          mode === "local"
            ? "Los cambios se guardan en el servidor y afectan al espacio compartido."
            : "Los cambios afectan únicamente a este navegador."
        }
      >
        <div className="data-action">
          <div>
            <strong>Restaurar la demostración</strong>
            <p>
              Reemplaza la asistencia con 24 colaboradores ficticios y
              marcaciones de septiembre y octubre de 2026. Conserva usuarios,
              reglas y auditoría.
            </p>
          </div>
          <button className="btn" onClick={() => setConfirm("seed")}>
            <RotateCcw size={16} />
            Restaurar demo
          </button>
        </div>
        <div className="data-action">
          <div>
            <strong>Limpiar datos de asistencia</strong>
            <p>
              Elimina colaboradores, marcaciones e importaciones para probar una
              carga desde cero. Conserva usuarios, reglas y auditoría.
            </p>
          </div>
          <button
            className="btn danger-outline"
            onClick={() => setConfirm("clear")}
          >
            <Trash2 size={16} />
            Limpiar datos
          </button>
        </div>
      </Card>
      <BackupTools />
      {confirm && (
        <Confirm
          title={
            confirm === "save"
              ? "Guardar parámetros de demostración"
              : confirm === "seed"
                ? "Restaurar la demostración"
                : "Limpiar datos de asistencia"
          }
          label={
            confirm === "save"
              ? "Guardar y recalcular"
              : confirm === "seed"
                ? "Restaurar demostración"
                : "Eliminar datos de asistencia"
          }
          danger={confirm === "clear"}
          onClose={() => setConfirm(null)}
          onConfirm={apply}
        >
          <p>
            {confirm === "save"
              ? "Los nuevos parámetros se aplicarán a todos los indicadores y reportes. Permanecerán identificados como estimaciones de demostración."
              : confirm === "seed"
                ? "Se reemplazarán las importaciones y las marcaciones actuales por el conjunto ficticio original."
                : "Se eliminarán los datos de asistencia del servidor. Descarga un respaldo antes de continuar. Esta operación no se puede deshacer."}
          </p>
        </Confirm>
      )}
    </>
  );
}

function BackupTools() {
  const { update, notify, saving, setFilters } = useApp();
  const fileInput = useRef<HTMLInputElement>(null);
  const [backup, setBackup] = useState<AttendanceBackup | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Card
      title="Respaldos de asistencia"
      subtitle="Incluye marcaciones, permisos, horas, originales y versiones anteriores. Conserva las cuentas actuales al restaurar."
    >
      <div className="data-action">
        <div>
          <strong>Guardar un respaldo</strong>
          <p>
            Descarga un archivo JSON. Consérvalo en un lugar privado; contiene
            los datos de asistencia. Las contraseñas y las sesiones no se
            exportan.
          </p>
        </div>
        <button
          className="btn"
          disabled={busy || saving}
          onClick={async () => {
            setBusy(true);
            try {
              const result = await api<AttendanceBackup>("/backup");
              downloadBytes(
                new TextEncoder().encode(JSON.stringify(result)),
                `nettplus-respaldo-${new Date().toISOString().slice(0, 10)}.json`,
                "application/json",
              );
              notify("Respaldo de asistencia descargado.");
            } catch (error) {
              notify(
                error instanceof Error
                  ? error.message
                  : "No se pudo generar el respaldo.",
                true,
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Preparando…" : "Descargar respaldo"}
        </button>
      </div>
      <div className="data-action">
        <div>
          <strong>Restaurar un respaldo</strong>
          <p>
            Reemplaza la asistencia actual, tras pedir confirmación. Conserva
            usuarios, contraseñas, sesiones y auditoría.
          </p>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          hidden
          aria-label="Seleccionar respaldo de asistencia"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            try {
              if (file.size > 64 * 1024 * 1024)
                throw new Error("El respaldo supera los 64 MB admitidos.");
              const parsed = JSON.parse(await file.text()) as AttendanceBackup;
              if (
                parsed.format !== "nettplus-attendance-v1" ||
                !parsed.data ||
                !Array.isArray(parsed.data.punches) ||
                !Array.isArray(parsed.data.employees)
              )
                throw new Error(
                  "Selecciona un respaldo de asistencia generado por Nettplus.",
                );
              setBackup(parsed);
            } catch (error) {
              notify(
                error instanceof Error
                  ? error.message
                  : "No se pudo leer el respaldo.",
                true,
              );
            }
          }}
        />
        <button
          className="btn danger-outline"
          disabled={saving || busy}
          onClick={() => fileInput.current?.click()}
        >
          Seleccionar respaldo
        </button>
      </div>
      {backup && (
        <Confirm
          title="Restaurar respaldo de asistencia"
          label="Reemplazar asistencia"
          danger
          onClose={() => setBackup(null)}
          onConfirm={async () => {
            await update((d) => d, "Asistencia restaurada.", {
              type: "restore",
              backup,
            });
            const { defaultFilters } = await import("../domain/attendance");
            setFilters(defaultFilters(backup.data));
            setBackup(null);
          }}
        >
          <p>
            Se reemplazará la asistencia con el respaldo del {backup.createdAt}:{" "}
            <strong>
              {backup.data.employees.length} colaboradores y{" "}
              {backup.data.punches.length} marcaciones
            </strong>
            . Descarga primero un respaldo del estado actual si deseas
            conservarlo.
          </p>
        </Confirm>
      )}
    </Card>
  );
}

export function Users() {
  const { data, user, update, notify, mode, saving } = useApp();
  const [password, setPassword] = useState("");
  const [editing, setEditing] = useState<DemoUser | null>(null);
  const [deleting, setDeleting] = useState<DemoUser | null>(null);
  const [draft, setDraft] = useState({
    name: "",
    email: "",
    role: "viewer" as Role,
    active: true,
  });
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [activeFilter, setActiveFilter] = useState("");
  const [busy, setBusy] = useState(false);
  function edit(value?: DemoUser) {
    setPassword("");
    setEditing(value ?? null);
    setDraft(
      value
        ? {
            name: value.name,
            email: value.email,
            role: value.role,
            active: value.active,
          }
        : { name: "", email: "", role: "viewer", active: true },
    );
    setOpen(true);
  }
  const accounts = data.users.filter(
    (account) =>
      `${account.name} ${account.email}`
        .toLocaleLowerCase("es")
        .includes(search.trim().toLocaleLowerCase("es")) &&
      (!roleFilter || account.role === roleFilter) &&
      (!activeFilter || account.active === (activeFilter === "active")),
  );
  const { visible, page, setPage, size } = usePagination(
    accounts,
    `${search}|${roleFilter}|${activeFilter}|${data.users.length}`,
  );
  async function save() {
    setBusy(true);
    try {
      await update(
        (d, u) => {
          assertAdmin(u.role);
          if (!draft.name.trim() || !draft.email.trim())
            throw new Error("Completa nombre y correo.");
          if (
            d.users.some(
              (x) =>
                x.email.toLowerCase() === draft.email.trim().toLowerCase() &&
                x.id !== editing?.id,
            )
          )
            throw new Error("Este correo ya pertenece a un usuario demo.");
          if (editing?.id === u.id && (!draft.active || draft.role !== "admin"))
            throw new Error(
              "No puedes desactivar ni quitar el rol de tu propia sesión.",
            );
          if (
            editing?.id === "viewer-demo" &&
            (!draft.active || draft.role !== "viewer")
          )
            throw new Error(
              "La cuenta de consulta base se conserva para probar el modo viewer.",
            );
          const account = {
            ...draft,
            name: draft.name.trim(),
            email: draft.email.trim(),
            id: editing?.id ?? crypto.randomUUID(),
          };
          const users = editing
            ? d.users.map((x) => (x.id === editing.id ? account : x))
            : [...d.users, account];
          if (!users.some((x) => x.active && x.role === "admin"))
            throw new Error("Debe existir al menos un administrador activo.");
          return withAudit(
            { ...d, users },
            u,
            editing ? "Edición de usuario demo" : "Alta de usuario demo",
            `${account.name} · ${account.role} · ${account.active ? "activo" : "inactivo"}`,
          );
        },
        "Usuario guardado.",
        {
          type: "user",
          user: { ...draft, id: editing?.id },
          password: password || undefined,
        },
      );
      setOpen(false);
    } catch (e) {
      notify(e instanceof Error ? e.message : "No se pudo guardar.", true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeading
        title="Usuarios y permisos"
        subtitle="Administra las cuentas y los permisos de acceso a Nettplus."
      >
        <button className="btn primary" onClick={() => edit()}>
          <Plus size={17} />
          {mode === "local" ? "Nuevo usuario" : "Nuevo usuario demo"}
        </button>
      </PageHeading>
      <div className="info-banner">
        <ShieldCheck size={20} />
        <span>
          {mode === "local"
            ? "Sesiones autenticadas en el servidor. Los permisos se verifican en cada operación. Al cambiar la contraseña o el rol se cierran las sesiones de esa cuenta."
            : "Modo demostración: el selector permite probar permisos del navegador, sin autenticación de servidor."}
        </span>
      </div>
      <Card
        title={
          mode === "local"
            ? "Usuarios del servidor"
            : "Usuarios de demostración"
        }
        subtitle={`${data.users.length} cuentas · Sesión actual: ${user.name}`}
      >
        <div className="account-filters">
          <label>
            Buscar cuenta
            <input
              type="search"
              value={search}
              placeholder="Nombre o correo…"
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <label>
            Rol
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
            >
              <option value="">Todos los roles</option>
              <option value="admin">Administrador</option>
              <option value="viewer">Consulta</option>
            </select>
          </label>
          <label>
            Estado
            <select
              value={activeFilter}
              onChange={(e) => setActiveFilter(e.target.value)}
            >
              <option value="">Todos los estados</option>
              <option value="active">Activo</option>
              <option value="inactive">Inactivo</option>
            </select>
          </label>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Correo</th>
                <th>Rol</th>
                <th>Estado</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((u) => (
                <tr
                  key={u.id}
                  className={u.id === user.id ? "current-account" : ""}
                >
                  <td>
                    <strong>{u.name}</strong>
                    {u.id === user.id && (
                      <small className="muted block">Sesión actual</small>
                    )}
                  </td>
                  <td>{u.email}</td>
                  <td>
                    <Badge tone={u.role === "admin" ? "blue" : "neutral"}>
                      {u.role === "admin" ? "Administrador" : "Viewer"}
                    </Badge>
                  </td>
                  <td>
                    <Badge tone={u.active ? "green" : "neutral"}>
                      {u.active ? "Activo" : "Inactivo"}
                    </Badge>
                  </td>
                  <td>
                    <button
                      className="btn small"
                      aria-label={`Editar usuario ${u.name}`}
                      disabled={saving}
                      onClick={() => edit(u)}
                    >
                      Editar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination
          page={page}
          count={accounts.length}
          size={size}
          onChange={setPage}
        />
      </Card>
      <div className="permissions-grid">
        <Card title="Administrador">
          <ul className="permission-list">
            <li>Importar y validar archivos Excel</li>
            <li>Consultar dashboards y descargar reportes</li>
            <li>Configurar parámetros de demostración</li>
            <li>Administrar usuarios y consultar auditoría</li>
          </ul>
        </Card>
        <Card title="Viewer">
          <ul className="permission-list">
            <li>Consultar dashboards e historial de colaboradores</li>
            <li>Aplicar filtros y explorar gráficos</li>
            <li>Descargar reportes Excel y PDF</li>
            <li>Acceso de consulta, sin modificar datos</li>
          </ul>
        </Card>
      </div>
      {open && (
        <Modal
          title={editing ? "Editar usuario" : "Nuevo usuario"}
          onClose={() => {
            if (!busy && !saving && !deleting) setOpen(false);
          }}
        >
          <form
            className="user-form"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <label>
              Nombre
              <input
                autoFocus
                required
                maxLength={80}
                value={draft.name}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, name: e.target.value }))
                }
              />
            </label>
            <label>
              Correo
              <input
                required
                type="email"
                maxLength={120}
                placeholder="persona@nettplus.example"
                value={draft.email}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, email: e.target.value }))
                }
              />
            </label>
            {mode === "local" && (
              <label>
                {editing ? "Nueva contraseña (opcional)" : "Contraseña inicial"}
                <input
                  type="password"
                  autoComplete="new-password"
                  minLength={10}
                  maxLength={128}
                  required={!editing}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    editing
                      ? "Deja vacío para conservarla"
                      : "Mínimo 10 caracteres"
                  }
                />
              </label>
            )}
            <label>
              Rol
              <select
                value={draft.role}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, role: e.target.value as Role }))
                }
              >
                <option value="viewer">Viewer</option>
                <option value="admin">Administrador</option>
              </select>
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={draft.active}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, active: e.target.checked }))
                }
              />
              Usuario activo
            </label>
            <p className="fine-print">
              {mode === "local"
                ? "La contraseña se almacena protegida mediante hash. La cuenta podrá acceder desde la pantalla de inicio de sesión."
                : "Cuenta de demostración sin contraseña, disponible en el selector del menú lateral."}
            </p>
            <div className="modal-actions">
              {editing && user.role === "admin" && (
                <button
                  type="button"
                  className="btn danger user-delete"
                  disabled={busy || saving || editing.id === user.id}
                  aria-describedby={
                    editing.id === user.id ? "user-delete-help" : undefined
                  }
                  onClick={() => setDeleting(editing)}
                >
                  <Trash2 size={16} />
                  Eliminar usuario
                </button>
              )}
              <button
                type="button"
                className="btn"
                disabled={busy || saving}
                onClick={() => setOpen(false)}
              >
                Cancelar
              </button>
              <button className="btn primary" disabled={busy || saving}>
                {busy ? "Guardando…" : "Guardar usuario"}
              </button>
            </div>
            {editing?.id === user.id && (
              <p id="user-delete-help" className="fine-print">
                No puedes eliminar la cuenta de tu sesión actual.
              </p>
            )}
          </form>
        </Modal>
      )}
      {deleting && (
        <Confirm
          title="Eliminar usuario"
          label="Eliminar usuario"
          danger
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            await update(
              (d) => d,
              "Usuario eliminado. Sus sesiones se han cerrado.",
              { type: "deleteUser", id: deleting.id },
            );
            setOpen(false);
            setEditing(null);
          }}
        >
          <p>
            ¿Eliminar la cuenta de <strong>{deleting.name}</strong> (
            {deleting.email})?
          </p>
          <p>
            Esta acción no se puede deshacer y cerrará sus sesiones. Se
            conservan los datos de asistencia, las importaciones y la auditoría.
          </p>
        </Confirm>
      )}
    </>
  );
}

// Función auxiliar para convertir timestamp a AAAA-MM-DD en zona Ecuador
// Construye el formato manualmente con partes para asegurar consistencia
export function toEcuadorDate(timestamp: string): string {
  const date = new Date(timestamp);
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Guayaquil",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = formatter.formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "";
  const month = parts.find((p) => p.type === "month")?.value ?? "";
  const day = parts.find((p) => p.type === "day")?.value ?? "";
  return `${year}-${month}-${day}`;
}

export function Audit() {
  const { data, mode, notify } = useApp();
  const [search, setSearch] = useState("");
  const [action, setAction] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [exporting, setExporting] = useState("");
  const actions = [...new Set(data.audits.map((a) => a.action))];

  const rows = useMemo(
    () =>
      data.audits.filter((a) => {
        if (action && a.action !== action) return false;
        if (
          search &&
          !`${a.user} ${a.action} ${a.detail}`
            .toLocaleLowerCase("es")
            .includes(search.toLocaleLowerCase("es"))
        )
          return false;

        const eventDate = toEcuadorDate(a.at);
        if (dateFrom && eventDate < dateFrom) return false;
        if (dateTo && eventDate > dateTo) return false;
        return true;
      }),
    [data, search, action, dateFrom, dateTo],
  );
  const { visible, page, setPage, size } = usePagination(
    rows,
    search + action + dateFrom + dateTo,
    10,
  );

  async function exportAudit() {
    setExporting("excel");
    try {
      const headers = ["Fecha", "Usuario", "Operación", "Resultado"];
      const tableRows = rows.map((a) => [
        timestampLabel(a.at),
        a.user,
        a.action,
        a.detail,
      ]);
      const criteria = [
        `Búsqueda: ${search || "Todas"}`,
        `Tipo: ${action || "Todas"}`,
        `Desde: ${dateFrom || "Todas"}`,
        `Hasta: ${dateTo || "Todas"}`,
      ].join(" · ");
      const bytes = await tableExport(
        "xlsx",
        headers,
        tableRows,
        "Auditoría de seguridad",
        criteria,
      );
      downloadBytes(
        bytes,
        `Nettplus_Auditoria_${dateFrom || "inicio"}_${dateTo || "fin"}.xlsx`,
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      if (
        !(await recordExport("auditoria", "xlsx", {
          from: dateFrom,
          to: dateTo,
          department: "",
        }))
      ) {
        notify(
          "Archivo descargado. No se pudo registrar la exportación en auditoría.",
          true,
        );
        return;
      }
      notify("Auditoría exportada a Excel con los filtros seleccionados.");
    } catch (e) {
      notify(`No se pudo exportar: ${String(e)}`, true);
    } finally {
      setExporting("");
    }
  }
  return (
    <>
      <PageHeading
        title="Auditoría e historial"
        subtitle={
          mode === "local"
            ? "Sesiones, importaciones y cambios registrados por el servidor."
            : "Trazabilidad de las operaciones realizadas en este navegador."
        }
      >
        <button
          className="btn primary"
          disabled={!!exporting || !rows.length}
          onClick={() => exportAudit()}
        >
          <FileSpreadsheet size={16} />
          {exporting === "excel" ? "Exportando…" : "Exportar Excel"}
        </button>
      </PageHeading>
      <div className="filters card">
        <label className="search-field">
          Buscar operación
          <div className="input-icon">
            <Search size={16} />
            <input
              placeholder="Usuario, archivo u operación…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </label>
        <label>
          Tipo de operación
          <select value={action} onChange={(e) => setAction(e.target.value)}>
            <option value="">Todas las operaciones</option>
            {actions.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
        <label>
          Desde
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
          />
        </label>
        <label>
          Hasta
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
          />
        </label>
      </div>
      <Card
        title="Registro de actividad"
        subtitle={`${rows.length} operaciones encontradas`}
      >
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Fecha y hora (Ecuador)</th>
                <th>Usuario</th>
                <th>Operación</th>
                <th>Resultado</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((a) => (
                <tr key={a.id}>
                  <td className="muted">{timestampLabel(a.at)}</td>
                  <td>{a.user}</td>
                  <td>
                    <Badge tone="blue">{a.action}</Badge>
                  </td>
                  <td className="audit-detail">{a.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && <Empty title="No se encontraron operaciones" />}
        <Pagination
          page={page}
          count={rows.length}
          size={size}
          onChange={setPage}
        />
      </Card>
      <p className="fine-print">
        {mode === "local"
          ? "Las operaciones se registran con el usuario de la sesión autenticada. El archivo de la base de datos permanece en el equipo que ejecuta el servidor."
          : "El historial de demostración se guarda en el navegador y no sustituye una auditoría de servidor."}
      </p>
    </>
  );
}
