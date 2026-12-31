import { useMemo, useState } from "react";
import {
  FileDown,
  FileSpreadsheet,
  CalendarCheck2,
  Clock4,
  CircleCheck,
  ArrowUpRight,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { recordExport } from "../services/api";
import { dateLabel, initials, filterDocuments } from "../domain/attendance";
import { durationLabel } from "../services/sourceDocuments";
import { downloadBytes, tableExport } from "../services/reports";
import {
  Badge,
  Card,
  Empty,
  PageHeading,
  Pagination,
  usePagination,
} from "../components/ui";
import { Chart } from "../components/Chart";
import { Filters } from "../components/Filters";

export default function SourceDocuments() {
  const { data, filters, user, notify } = useApp();
  const [tab, setTab] = useState<"permits" | "hours">("permits");
  const [approval, setApproval] = useState("");
  const [category, setCategory] = useState("");
  const [exporting, setExporting] = useState(false);
  const { permits, hours } = useMemo(
    () => filterDocuments(data, filters, approval, category),
    [data, filters, approval, category],
  );
  const criteria = `${dateLabel(filters.from)} a ${dateLabel(filters.to)} · Departamento: ${filters.department || "Todos"} · Colaborador: ${filters.employeeId || "Todos"} · Estado laboral: ${filters.status || "Todos (incluye sin directorio)"} · Búsqueda: ${filters.search || "Todas"}${tab === "permits" ? ` · Aprobación: ${approval || "Todas"} · Categoría: ${category || "Todas"}` : " · Horas completas de los meses incluidos, sin prorrateo"}`;
  const table =
    tab === "permits"
      ? {
          headers: [
            "Código",
            "Colaborador",
            "Departamento de origen",
            "Desde",
            "Hasta",
            "Categoría",
            "Aprobación",
          ],
          rows: permits.map((p) => [
            p.employeeId,
            p.name,
            p.department,
            `${p.from.slice(0, 10)} ${p.from.slice(11, 16)}`,
            `${p.to.slice(0, 10)} ${p.to.slice(11, 16)}`,
            p.category,
            p.approval,
          ]),
        }
      : {
          headers: [
            "Código",
            "Colaborador",
            "Departamento de origen",
            "Periodo",
            "Suplementarias",
            "Extras informadas",
            "Nocturnas",
          ],
          rows: hours.map((h) => [
            h.employeeId,
            h.name,
            h.department,
            h.month,
            durationLabel(h.supplemental),
            durationLabel(h.extra),
            durationLabel(h.night),
          ]),
        };
  const pager = usePagination(
    table.rows,
    JSON.stringify([tab, filters, approval, category]),
    8,
  );
  const hasMinutes = hours.some((h) =>
    [h.supplemental, h.extra, h.night].some((value) => value !== null),
  );
  const totalMinutes = hours.reduce(
    (sum, h) => sum + (h.supplemental ?? 0) + (h.extra ?? 0) + (h.night ?? 0),
    0,
  );
  const categories = [...new Set(permits.map((p) => p.category))];
  const chart = useMemo(
    () => ({
      color: ["#8bafff", "#a3d96a", "#f5d970", "#b8a2f0", "#79d2c6"],
      tooltip: { trigger: "item", renderMode: "richText" },
      legend: {
        orient: "vertical",
        right: 0,
        top: "center",
        textStyle: { color: "#c5d7f5", fontSize: 10 },
        itemWidth: 8,
        itemHeight: 8,
      },
      series: [
        {
          type: "pie",
          radius: ["47%", "71%"],
          center: ["26%", "50%"],
          label: { show: false },
          data: categories.map((name) => ({
            name,
            value: permits.filter((p) => p.category === name).length,
          })),
        },
      ],
    }),
    [permits, categories.join("|")],
  );
  async function exportData(type: "xlsx" | "pdf") {
    setExporting(true);
    try {
      const title =
        tab === "permits"
          ? "Permisos registrados"
          : "Horas informadas en archivo";
      const bytes = await tableExport(
        type,
        table.headers,
        table.rows,
        title,
        criteria,
      );
      downloadBytes(
        bytes,
        `Nettplus_${tab}_${filters.month}.${type}`,
        type === "pdf"
          ? "application/pdf"
          : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      if (
        !(await recordExport(
          tab === "permits" ? "permisos" : "horas",
          type,
          filters,
        ))
      ) {
        notify(
          "Reporte descargado. No se pudo registrar la exportación en auditoría.",
          true,
        );
        return;
      }
      notify("Reporte exportado con los filtros seleccionados.");
    } catch (e) {
      notify(String(e), true);
    } finally {
      setExporting(false);
    }
  }
  return (
    <>
      <PageHeading
        title="Novedades y horas"
        subtitle="El contexto de la asistencia, organizado desde tus reportes de origen."
      >
        {user.role === "admin" && (
          <Link to="/importaciones" className="btn primary">
            Importar reporte
            <ArrowUpRight size={16} />
          </Link>
        )}
      </PageHeading>
      <div className="tabs">
        <button
          className={tab === "permits" ? "active" : ""}
          onClick={() => {
            setTab("permits");
          }}
        >
          Permisos registrados
        </button>
        <button
          className={tab === "hours" ? "active" : ""}
          onClick={() => {
            setTab("hours");
          }}
        >
          Horas informadas
        </button>
      </div>
      <Filters
        search
        status
        documents
        onReset={() => {
          setApproval("");
          setCategory("");
        }}
      />
      <p className="filter-summary">{criteria}</p>
      <p className="fine-print">
        Los filtros compartidos usan el directorio actual cuando hay
        correspondencia. La tabla conserva el departamento de origen del
        archivo. Sin directorio, el estado laboral es desconocido y no se
        incluye al filtrar Activo/Inactivo.
      </p>
      <div className="source-specific-filters">
        {tab === "permits" && (
          <label>
            Aprobación
            <select
              value={approval}
              onChange={(e) => setApproval(e.target.value)}
            >
              <option value="">Todos los estados</option>
              {[...new Set(data.permits.map((p) => p.approval))].map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
        )}
        {tab === "permits" && (
          <label>
            Categoría
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">Todas las categorías</option>
              {[...new Set(data.permits.map((p) => p.category))]
                .sort()
                .map((value) => (
                  <option key={value}>{value}</option>
                ))}
            </select>
          </label>
        )}
      </div>
      <div className="source-overview">
        <Card
          title={
            tab === "permits"
              ? "Permisos del periodo"
              : "Consolidado del archivo"
          }
          subtitle={`${dateLabel(filters.from)} - ${dateLabel(filters.to)}`}
        >
          <div className="source-metrics">
            <div>
              <span className="source-metric-icon">
                <CalendarCheck2 size={21} />
              </span>
              <strong>
                {tab === "permits" ? permits.length : hours.length}
              </strong>
              <small>
                {tab === "permits"
                  ? "Permisos registrados"
                  : "Colaboradores informados"}
              </small>
            </div>
            <div>
              <span className="source-metric-icon green-icon">
                {tab === "permits" ? (
                  <CircleCheck size={21} />
                ) : (
                  <Clock4 size={21} />
                )}
              </span>
              <strong>
                {tab === "permits"
                  ? permits.filter(
                      (p) => p.approval.toLowerCase() === "aprobado",
                    ).length
                  : durationLabel(hasMinutes ? totalMinutes : null)}
              </strong>
              <small>
                {tab === "permits"
                  ? "Aprobados en el origen"
                  : "Suma de valores informados (vacíos excluidos)"}
              </small>
            </div>
          </div>
        </Card>
        <Card
          title={
            tab === "permits"
              ? "Permisos por categoría"
              : "Información de origen"
          }
          subtitle={
            tab === "permits"
              ? "Distribución de los registros seleccionados"
              : "Un insumo para la revisión del equipo"
          }
        >
          {tab === "permits" && permits.length ? (
            <Chart
              option={chart}
              label="Permisos por categoría del archivo"
              height={145}
            />
          ) : (
            <div className="source-explanation">
              <FileSpreadsheet size={30} />
              <p>
                {tab === "permits"
                  ? "Carga el reporte de permisos para consultar su distribución."
                  : "Estas duraciones se leen del consolidado. No se calculan desde las marcaciones ni representan horas aprobadas por el sistema."}
              </p>
            </div>
          )}
        </Card>
      </div>
      <Card
        title={
          tab === "permits" ? "Detalle de permisos" : "Horas por colaborador"
        }
        subtitle={
          tab === "permits"
            ? "Categoría y aprobación conservadas del reporte. Los motivos personales no se almacenan."
            : "Duraciones acumuladas en HHH:MM, incluso superiores a 24 horas."
        }
        action={
          <div className="heading-actions">
            <button
              className="btn small"
              disabled={!table.rows.length || exporting}
              onClick={() => exportData("pdf")}
            >
              <FileDown size={15} />
              PDF
            </button>
            <button
              className="btn small"
              disabled={!table.rows.length || exporting}
              onClick={() => exportData("xlsx")}
            >
              <FileSpreadsheet size={15} />
              Excel
            </button>
          </div>
        }
      >
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {table.headers.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pager.visible.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) => (
                    <td key={j}>
                      {j === 1 ? (
                        <span className="source-person">
                          <span className="avatar">
                            {initials(String(cell))}
                          </span>
                          <strong>
                            {cell}
                            {!data.employees.some(
                              (e) =>
                                e.id ===
                                (tab === "permits" ? permits : hours)[
                                  (pager.page - 1) * pager.size + i
                                ]?.employeeId,
                            ) && (
                              <small>Sin correspondencia en directorio</small>
                            )}
                          </strong>
                        </span>
                      ) : j === 6 && tab === "permits" ? (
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
        {!table.rows.length && (
          <Empty
            title={
              tab === "permits"
                ? "Sin permisos en este periodo"
                : "Sin horas informadas en este periodo"
            }
            detail="Revisa los filtros compartidos y los específicos de permisos; no hay registros que cumplan esta consulta."
          />
        )}
        <Pagination
          page={pager.page}
          size={pager.size}
          count={table.rows.length}
          onChange={pager.setPage}
        />
      </Card>
      <p className="fine-print">
        {tab === "permits"
          ? `Se muestran permisos que coinciden con ${dateLabel(filters.from)} – ${dateLabel(filters.to)}. No se convierten en marcaciones ni justifican ausencias automáticamente.`
          : "Las horas suplementarias, extras y nocturnas son valores informados en el documento de origen. Su aprobación y tratamiento requieren las reglas de Nettplus. No se calculan salarios ni pagos."}
      </p>
    </>
  );
}
