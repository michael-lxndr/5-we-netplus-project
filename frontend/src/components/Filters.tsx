import { RotateCcw, Search, SlidersHorizontal, X } from "lucide-react";
import { useId, useState } from "react";
import { useApp } from "../context/AppContext";
import { monthBounds, consultationPeople } from "../domain/attendance";

export function Filters({
  search = false,
  status = false,
  documents = false,
  onReset,
}: {
  search?: boolean;
  status?: boolean;
  documents?: boolean;
  onReset?: () => void;
}) {
  const { data, filters: f, setFilters } = useApp();
  const [expanded, setExpanded] = useState(false);
  const filterId = useId();
  const people = documents ? consultationPeople(data) : data.employees;
  const departments = [
    ...new Set([
      ...people.map((e) => e.department),
      ...(documents
        ? [...data.permits, ...data.sourceHours].map((r) => r.department)
        : []),
      ...(f.department ? [f.department] : []),
    ]),
  ].sort();
  const set = (key: keyof typeof f, value: string) =>
    setFilters((prev) => ({
      ...prev,
      [key]: value,
      ...(key === "department" ? { employeeId: "" } : {}),
    }));
  return (
    <>
      <div className={`filters-panel${expanded ? " filters-expanded" : ""}`}>
        <button
          className="btn filter-toggle"
          aria-expanded={expanded}
          aria-controls={filterId}
          onClick={() => setExpanded(!expanded)}
        >
          <SlidersHorizontal size={17} />
          Filtros de la consulta<span>{expanded ? "Ocultar" : "Mostrar"}</span>
        </button>
        <div className="filters card" id={filterId}>
          <div className="filter-symbol">
            <SlidersHorizontal size={18} />
          </div>
          {search && (
            <label className="search-field">
              Buscar colaborador
              <div className="input-icon">
                <Search size={16} />
                <input
                  value={f.search}
                  placeholder="Nombre o código…"
                  onChange={(e) => set("search", e.target.value)}
                />
              </div>
            </label>
          )}
          <label>
            Periodo
            <input
              type="month"
              min="1900-01"
              max="2100-12"
              value={f.month}
              onChange={(e) => {
                if (e.target.value)
                  setFilters((prev) => ({
                    ...prev,
                    month: e.target.value,
                    ...monthBounds(e.target.value),
                  }));
              }}
            />
          </label>
          <label>
            Departamento
            <select
              value={f.department}
              onChange={(e) => set("department", e.target.value)}
            >
              <option value="">Todos los departamentos</option>
              {departments.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
          {(!search || documents) && (
            <label>
              Colaborador
              <select
                value={f.employeeId}
                onChange={(e) => set("employeeId", e.target.value)}
              >
                <option value="">Todos los colaboradores</option>
                {f.employeeId && !people.some((e) => e.id === f.employeeId) && (
                  <option value={f.employeeId}>
                    {f.employeeId} · Sin correspondencia
                  </option>
                )}
                {people
                  .filter(
                    (e) =>
                      !f.department ||
                      e.department === f.department ||
                      (documents &&
                        !("status" in e) &&
                        [...data.permits, ...data.sourceHours].some(
                          (row) =>
                            row.employeeId === e.id &&
                            row.department === f.department,
                        )),
                  )
                  .map((e) => (
                    <option value={e.id} key={e.id}>
                      {e.name}
                      {!("status" in e) ? " · Sin directorio" : ""}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {status && (
            <label>
              Estado
              <select
                value={f.status}
                onChange={(e) => set("status", e.target.value)}
              >
                <option value="">Todos</option>
                <option>Activo</option>
                <option>Inactivo</option>
              </select>
            </label>
          )}
          <details className="date-details">
            <summary>Fechas</summary>
            <div>
              <label>
                Desde
                <input
                  type="date"
                  value={f.from}
                  max={f.to}
                  onChange={(e) => {
                    if (e.target.value && e.target.value <= f.to)
                      set("from", e.target.value);
                  }}
                />
              </label>
              <label>
                Hasta
                <input
                  type="date"
                  value={f.to}
                  min={f.from}
                  onChange={(e) => {
                    if (e.target.value && e.target.value >= f.from)
                      set("to", e.target.value);
                  }}
                />
              </label>
            </div>
          </details>
          <button
            className="icon-btn reset-filter"
            title="Restablecer filtros del mes"
            aria-label="Restablecer filtros del mes"
            onClick={() => {
              setFilters((prev) => ({
                ...prev,
                ...monthBounds(prev.month),
                department: "",
                employeeId: "",
                status: "",
                search: "",
              }));
              onReset?.();
            }}
          >
            <RotateCcw size={16} />
          </button>
        </div>
      </div>
      {((!search && f.search) ||
        (search && !documents && f.employeeId) ||
        (!status && f.status)) && (
        <div className="active-filters">
          {!search && f.search && (
            <button
              className="filter-chip"
              aria-label="Quitar filtro de búsqueda"
              onClick={() => set("search", "")}
            >
              Búsqueda: {f.search}
              <X size={12} />
            </button>
          )}
          {search && !documents && f.employeeId && (
            <button
              className="filter-chip"
              aria-label="Quitar filtro de colaborador"
              onClick={() => set("employeeId", "")}
            >
              Colaborador:{" "}
              {data.employees.find((e) => e.id === f.employeeId)?.name ??
                f.employeeId}
              <X size={12} />
            </button>
          )}
          {!status && f.status && (
            <button
              className="filter-chip"
              aria-label="Quitar filtro de estado"
              onClick={() => set("status", "")}
            >
              Estado: {f.status}
              <X size={12} />
            </button>
          )}
        </div>
      )}
    </>
  );
}
