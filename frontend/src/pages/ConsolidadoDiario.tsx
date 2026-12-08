import { useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowUpRight,
  CalendarDays,
  CheckCheck,
  CircleAlert,
  Clock3,
  Download,
  FileDown,
  FileSpreadsheet,
  UserRoundX,
  UsersRound,
} from "lucide-react";
import { useApp } from "../context/AppContext";
import {
  analyze,
  attendanceNotice,
  dateLabel,
  filterDocuments,
  initials,
  isValidIsoDate,
  number,
  percent,
  prevDay,
  todayLocal,
  workedHoursLabel,
} from "../domain/attendance";
import type { Filters as FiltersState, Permit, Punch } from "../domain/types";
import {
  Badge,
  Card,
  Empty,
  PageHeading,
  Pagination,
  usePagination,
} from "../components/ui";
import { Filters } from "../components/Filters";
import { csvTable, downloadBytes, tableExport } from "../services/reports";

const KIND_LABEL: Record<Punch["kind"], string> = {
  entrada: "Entrada",
  salida: "Salida",
  "sin clasificar": "Sin clasificar",
};

const CONSOLIDATED_HEADERS = [
  "Código",
  "Colaborador",
  "Departamento",
  "Estado",
  "Entrada",
  "Salida",
  "Horas trabajadas",
  "Atraso min (demo)",
  "Marcaciones",
  "Permisos del día",
  "Novedad",
];

const PERMIT_HEADERS = [
  "Código",
  "Colaborador",
  "Departamento de origen",
  "Desde",
  "Hasta",
  "Categoría",
  "Aprobación",
];

function permitSummary(permits: Permit[]): string {
  if (!permits.length) return "";
  const approved = permits.filter(
    (p) => p.approval.toLowerCase() === "aprobado",
  ).length;
  if (approved === permits.length) return "Permiso aprobado";
  if (approved > 0) return `Permiso aprobado (${approved}/${permits.length})`;
  const states = [...new Set(permits.map((p) => p.approval))];
  return `Permiso (${states.join(", ")})`;
}

function novedad(
  present: number,
  incomplete: boolean,
  lateMinutes: number | null,
  unclassified: number,
  absent: number | null,
  dayPermits: Permit[],
): string {
  const parts: string[] = [];
  if (present === 0) {
    parts.push(absent === 1 ? "Ausente estimado" : "Sin marcaciones");
  } else {
    if (incomplete) parts.push("Incompleto");
    if ((lateMinutes ?? 0) > 0) parts.push(`Atraso ${lateMinutes} min`);
    if (unclassified > 0) parts.push("Sin clasificar");
  }
  const perm = permitSummary(dayPermits);
  if (perm) parts.push(perm);
  if (parts.length === 0) return "—";
  if (parts.length === 1 && parts[0] === "Sin marcaciones")
    return "Sin marcaciones";
  return parts.join(" · ");
}

function kpi(
  icon: ReactNode,
  iconClass: string,
  title: string,
  value: string,
  detail: string,
  pending = false,
) {
  return (
    <div className="kpi">
      <span className={`kpi-icon ${iconClass}`}>{icon}</span>
      <p>{title}</p>
      <strong className={pending ? "pending-value" : ""}>{value}</strong>
      <small>{detail}</small>
    </div>
  );
}

export default function ConsolidadoDiario() {
  const { data, user, filters, notify } = useApp();
  const [params, setParams] = useSearchParams();
  // Día por defecto: el anterior al de hoy (hora local), o el parámetro ?fecha= de la URL.
  const queryDay = params.get("fecha") ?? "";
  const day = isValidIsoDate(queryDay) ? queryDay : prevDay(todayLocal());
  const [exporting, setExporting] = useState("");

  function selectDay(nextDay: string) {
    if (!isValidIsoDate(nextDay)) return;
    setParams({ fecha: nextDay }, { replace: true });
  }

  const f: FiltersState = useMemo(
    () => ({ ...filters, from: day, to: day }),
    [filters, day],
  );
  const a = useMemo(() => analyze(data, f), [data, f]);
  const permits = useMemo(() => filterDocuments(data, f).permits, [data, f]);

  const dayByEmployee = useMemo(
    () => new Map(a.days.map((d) => [d.employee.id, d])),
    [a.days],
  );
  const permitsByEmployee = useMemo(() => {
    const map = new Map<string, Permit[]>();
    for (const p of permits) {
      const list = map.get(p.employeeId) ?? [];
      list.push(p);
      map.set(p.employeeId, list);
    }
    return map;
  }, [permits]);
  const unclassifiedByEmployee = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of a.punches)
      if (p.kind === "sin clasificar")
        map.set(p.employeeId, (map.get(p.employeeId) ?? 0) + 1);
    return map;
  }, [a.punches]);

  const approved = permits.filter(
    (p) => p.approval.toLowerCase() === "aprobado",
  ).length;
  const unclassified = a.punches.filter(
    (p) => p.kind === "sin clasificar",
  ).length;
  const totalPunches = a.punches.length;
  const workedDays = a.days.filter((d) => d.workedMinutes !== null);
  const totalWorkedMinutes = workedDays.length
    ? workedDays.reduce((sum, d) => sum + d.workedMinutes!, 0)
    : null;

  const rows = useMemo(
    () =>
      a.summaries.map((s) => {
        const d = dayByEmployee.get(s.employee.id);
        const dayPermits = permitsByEmployee.get(s.employee.id) ?? [];
        return [
          s.employee.id,
          s.employee.name,
          s.employee.department,
          s.employee.status,
          d?.entry?.slice(0, 5) ?? "Sin entrada",
          d?.exit?.slice(0, 5) ?? "Sin salida",
          d ? workedHoursLabel(d.workedMinutes) : "—",
          d?.lateMinutes ?? "Pendiente",
          d ? d.punches.length : 0,
          dayPermits.length,
          novedad(
            s.present,
            d?.incomplete ?? false,
            d?.lateMinutes ?? null,
            unclassifiedByEmployee.get(s.employee.id) ?? 0,
            s.absent,
            dayPermits,
          ),
        ];
      }),
    [a.summaries, dayByEmployee, permitsByEmployee, unclassifiedByEmployee],
  );

  const permitRows = useMemo(
    () =>
      permits.map((p) => [
        p.employeeId,
        p.name,
        p.department,
        `${p.from.slice(0, 10)} ${p.from.slice(11, 16)}`,
        `${p.to.slice(0, 10)} ${p.to.slice(11, 16)}`,
        p.category,
        p.approval,
      ]),
    [permits],
  );

  const sortedPunches = useMemo(
    () =>
      [...a.punches].sort(
        (x, y) => x.date.localeCompare(y.date) || x.time.localeCompare(y.time),
      ),
    [a.punches],
  );
  const employeeName = useMemo(
    () => new Map(data.employees.map((e) => [e.id, e.name])),
    [data.employees],
  );

  const consolidatedPager = usePagination(
    rows,
    JSON.stringify([day, filters, rows.length]),
    10,
  );
  const permitsPager = usePagination(
    permitRows,
    JSON.stringify([day, filters, permitRows.length]),
    8,
  );
  const punchesPager = usePagination(
    sortedPunches,
    JSON.stringify([day, filters, sortedPunches.length]),
    8,
  );

  const criteria = `Día: ${day} · Departamento: ${filters.department || "Todos"} · Colaborador: ${filters.employeeId || "Todos"} · Estado: ${filters.status || "Todos"} · Búsqueda: ${filters.search || "Todas"} · Puntualidad DEMO: entrada ${data.rules.start}, tolerancia ${data.rules.tolerance} min${data.rules.enabled ? "" : " (desactivada)"}`;

  async function exportConsolidated(type: "csv" | "xlsx" | "pdf") {
    if (!rows.length) return;
    setExporting(type);
    try {
      const base = `Nettplus_ConsolidadoDiario_${day}`;
      if (type === "csv") {
        downloadBytes(
          csvTable(
            CONSOLIDATED_HEADERS,
            rows.map((r) => r.map(String)),
          ),
          `${base}.csv`,
          "text/csv;charset=utf-8",
        );
      } else {
        const bytes = await tableExport(
          type === "xlsx" ? "xlsx" : "pdf",
          CONSOLIDATED_HEADERS,
          rows,
          "Consolidado diario",
          criteria,
        );
        downloadBytes(
          bytes,
          `${base}.${type === "xlsx" ? "xlsx" : "pdf"}`,
          type === "xlsx"
            ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            : "application/pdf",
        );
      }
      notify("Consolidado diario exportado con los filtros seleccionados.");
    } catch (e) {
      notify(`No se pudo exportar: ${String(e)}`, true);
    } finally {
      setExporting("");
    }
  }

  const empty = a.punches.length === 0;

  return (
    <>
      <PageHeading
        title="Consolidado diario"
        subtitle="Métricas de un día de trabajo a partir de las marcaciones y permisos ya cargados. No calcula salarios ni aprueba."
      >
        {user.role === "admin" && (
          <Link className="btn primary" to="/importaciones">
            <ArrowUpRight size={16} />
            Cargar datos del día
          </Link>
        )}
      </PageHeading>

      <div className="filters card">
        <div className="filter-symbol">
          <CalendarDays size={18} />
        </div>
        <label>
          Día del consolidado
          <input
            type="date"
            value={day}
            onChange={(e) => {
              if (e.target.value) selectDay(e.target.value);
            }}
          />
        </label>
        <button
          className="btn small"
          type="button"
          onClick={() => selectDay(prevDay(todayLocal()))}
        >
          <CalendarDays size={15} />
          Día anterior
        </button>
      </div>
      <Filters search status dates={false} />

      <p className="consultation-note" role="status">
        {attendanceNotice(data, f)}
      </p>
      <p className="filter-summary">
        {dateLabel(day, true)} · {number(a.employees.length)} colaboradores
        considerados · {number(totalPunches)} marcaciones
        {data.rules.enabled
          ? ` · Puntualidad y ausencias estimadas DEMO (entrada ${data.rules.start}, tolerancia ${data.rules.tolerance} min)`
          : " · Puntualidad y ausencias pendientes de reglas"}
      </p>

      {empty ? (
        <Card title={`Sin marcaciones el ${dateLabel(day)}`}>
          <Empty
            title="Este día todavía no tiene marcaciones"
            detail="Carga el reporte de marcaciones (y permisos) de ese día o elige otro día. Sin datos no equivale a cero ausencias ni permite calcular puntualidad."
          />
        </Card>
      ) : null}

      <div className="kpi-grid">
        {kpi(
          <UsersRound size={19} />,
          "blue-icon",
          "Colaboradores considerados",
          number(a.employees.length),
          "Cumplen los filtros seleccionados",
        )}
        {kpi(
          <CheckCheck size={19} />,
          "green-icon",
          "Asistencias registradas",
          number(a.present),
          "Días con al menos una marcación",
        )}
        {kpi(
          <UserRoundX size={19} />,
          "amber-icon",
          "Ausencias estimadas DEMO",
          a.absent === null ? "No calculable" : number(a.absent),
          a.absent === null
            ? "Requiere vigencia laboral, reglas y cobertura"
            : "Sin marcación, en día laborable y cobertura",
          a.absent === null,
        )}
        {kpi(
          <Clock3 size={19} />,
          "teal-icon",
          "Puntualidad DEMO",
          percent(a.punctuality),
          a.punctuality === null
            ? "Sin entradas clasificadas"
            : `Atrasos estimados: ${a.late ?? "No calculable"}`,
          a.punctuality === null,
        )}
        {kpi(
          <CircleAlert size={19} />,
          "amber-icon",
          "Marcaciones incompletas",
          number(a.incomplete),
          "Sin entrada o salida clasificada",
        )}
        {kpi(
          <CircleAlert size={19} />,
          "blue-icon",
          "Eventos sin clasificar",
          number(unclassified),
          "Se conservan sin inferir entrada ni salida",
        )}
        {kpi(
          <Clock3 size={19} />,
          "green-icon",
          "Horas trabajadas",
          workedHoursLabel(totalWorkedMinutes),
          totalWorkedMinutes === null
            ? `${number(totalPunches)} marcaciones · sin pares entrada→salida`
            : `${number(totalPunches)} marcaciones · suma entrada→salida`,
          totalWorkedMinutes === null,
        )}
        {kpi(
          <CheckCheck size={19} />,
          "green-icon",
          "Permisos del día",
          number(permits.length),
          `${number(approved)} aprobados en el origen · no justifican ausencias`,
        )}
      </div>

      <Card
        title="Consolidado por colaborador"
        subtitle={`Una fila por colaborador · ${dateLabel(day)}`}
        action={
          <div className="heading-actions">
            <button
              className="btn small"
              disabled={!rows.length || !!exporting}
              onClick={() => void exportConsolidated("csv")}
            >
              <Download size={15} />
              CSV
            </button>
            <button
              className="btn small"
              disabled={!rows.length || !!exporting}
              onClick={() => void exportConsolidated("pdf")}
            >
              <FileDown size={15} />
              PDF
            </button>
            <button
              className="btn small"
              disabled={!rows.length || !!exporting}
              onClick={() => void exportConsolidated("xlsx")}
            >
              <FileSpreadsheet size={15} />
              Excel
            </button>
          </div>
        }
      >
        <div
          className="table-scroll"
          role="region"
          aria-label="Consolidado diario por colaborador"
          tabIndex={0}
        >
          <table>
            <thead>
              <tr>
                {CONSOLIDATED_HEADERS.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {consolidatedPager.visible.map((row) => (
                <tr key={String(row[0])}>
                  {row.map((cell, j) => (
                    <td key={j} className={j === 1 ? "font-medium" : ""}>
                      {j === 1 ? (
                        <span className="source-person">
                          <span className="avatar">
                            {initials(String(cell))}
                          </span>
                          <strong>{cell}</strong>
                        </span>
                      ) : j === 10 &&
                        cell !== "—" &&
                        cell !== "Sin marcaciones" ? (
                        <Badge
                          tone={
                            String(cell).includes("Incompleto") ||
                            String(cell).includes("Atraso") ||
                            String(cell).includes("Sin clasificar") ||
                            String(cell).includes("Ausente") ||
                            String(cell).includes("Sin marcaciones")
                              ? "amber"
                              : "blue"
                          }
                        >
                          {cell}
                        </Badge>
                      ) : (
                        cell
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && <Empty />}
        <Pagination
          count={rows.length}
          page={consolidatedPager.page}
          size={consolidatedPager.size}
          onChange={consolidatedPager.setPage}
        />
        <p className="fine-print">
          Las horas trabajadas suman cada par consecutivo entrada→salida del
          día; las marcaciones sin pareja no suman y marcan el día como
          incompleto. &quot;Sin marcaciones&quot; no equivale a ausencia;
          &quot;Ausente estimado&quot; es un cálculo DEMO. Los permisos en
          Novedad son informativos y no justifican ausencias ni generan
          marcaciones. La exportación incluye todos los resultados filtrados, no
          solo la página visible.
        </p>
      </Card>

      <div className="dashboard-charts">
        <Card
          title="Marcaciones del día"
          subtitle="Cronológico · incluye pausas (p. ej. salida/entrada para comer) y eventos sin clasificar"
        >
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Hora</th>
                  <th>Código</th>
                  <th>Colaborador</th>
                  <th>Tipo</th>
                </tr>
              </thead>
              <tbody>
                {punchesPager.visible.map((p) => (
                  <tr key={p.id}>
                    <td>{p.time.slice(0, 5)}</td>
                    <td>{p.employeeId}</td>
                    <td className="font-medium">
                      {employeeName.get(p.employeeId) ?? p.employeeId}
                    </td>
                    <td>
                      <Badge
                        tone={p.kind === "sin clasificar" ? "amber" : "green"}
                      >
                        {KIND_LABEL[p.kind]}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!sortedPunches.length && <Empty />}
          <Pagination
            count={sortedPunches.length}
            page={punchesPager.page}
            size={punchesPager.size}
            onChange={punchesPager.setPage}
          />
        </Card>

        <Card
          title="Permisos del día"
          subtitle="Permisos que solapan el día · no convierten marcaciones ni justifican ausencias"
        >
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  {PERMIT_HEADERS.map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {permitsPager.visible.map((row, i) => (
                  <tr key={i}>
                    {row.map((cell, j) => (
                      <td key={j} className={j === 1 ? "font-medium" : ""}>
                        {j === 6 ? (
                          <Badge
                            tone={
                              String(cell).toLowerCase() === "aprobado"
                                ? "green"
                                : "amber"
                            }
                          >
                            {cell}
                          </Badge>
                        ) : (
                          cell
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!permitRows.length && (
            <Empty
              title="Sin permisos en este día"
              detail="No hay permisos registrados que solapen el día seleccionado."
            />
          )}
          <Pagination
            count={permitRows.length}
            page={permitsPager.page}
            size={permitsPager.size}
            onChange={permitsPager.setPage}
          />
          <p className="fine-print">
            Categoría y aprobación conservadas del origen. Los motivos,
            comentarios y aprobadores no se almacenan. Los permisos no se
            convierten en marcaciones ni justifican ausencias automáticamente.
          </p>
        </Card>
      </div>

      <div className="scope-note">
        <UserRoundX size={14} />
        <span>
          Consolidado derivado de datos ya importados (marcaciones + permisos).
          Las horas trabajadas se derivan de pares entrada→salida; no aprueba
          permisos, no calcula salarios ni realiza pagos. Las marcas
          &quot;DEMO&quot; requieren validación de reglas con Nettplus.
        </span>
      </div>
    </>
  );
}
