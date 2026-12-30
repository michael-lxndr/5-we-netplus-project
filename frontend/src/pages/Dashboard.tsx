import { useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, FileUp, UserRound } from "lucide-react";
import { useApp } from "../context/AppContext";
import {
  analyze,
  dateLabel,
  initials,
  number,
  percent,
  attendanceNotice,
} from "../domain/attendance";
import { Card, Badge, Empty, PageHeading, Neus } from "../components/ui";
import { Chart } from "../components/Chart";
import { Filters } from "../components/Filters";
import { ImportHistory } from "../components/ImportHistory";

export default function Dashboard() {
  const { data, user, filters, setFilters } = useApp();
  const navigate = useNavigate();
  const a = useMemo(() => analyze(data, filters), [data, filters]);
  const issues = a.days
    .filter((day) => day.incomplete || (day.lateMinutes ?? 0) > 0)
    .slice(0, 4);
  const departments = useMemo(
    () =>
      [...new Set(data.employees.map((person) => person.department))].sort(),
    [data.employees],
  );
  const departmentCounts = useMemo(() => {
    const result = analyze(data, {
      ...filters,
      department: "",
      employeeId: "",
    });
    const totals = new Map(
      departments.map((department) => [
        department,
        { department, present: 0, people: 0 },
      ]),
    );
    for (const person of result.employees)
      totals.get(person.department)!.people++;
    for (const day of result.days)
      totals.get(day.employee.department)!.present++;
    return [...totals.values()];
  }, [data, filters, departments]);
  const weeks = useMemo(() => {
    const groups = new Map<
      string,
      { from: string; to: string; present: number; dates: number }
    >();
    for (const day of a.timeline) {
      const monday = new Date(`${day.date}T12:00:00Z`);
      monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
      const key = monday.toISOString().slice(0, 10);
      const group = groups.get(key) ?? {
        from: day.date,
        to: day.date,
        present: 0,
        dates: 0,
      };
      group.to = day.date;
      group.present += day.present;
      group.dates++;
      groups.set(key, group);
    }
    return [...groups.values()];
  }, [a.timeline]);
  const peak = Math.max(1, ...weeks.map((week) => week.present));
  const option = useMemo(
    () => ({
      color: ["#c2f19b", "#83def2"],
      legend: {
        data: ["Asistencias", "Atrasos (demo)"],
        right: 0,
        top: 0,
        itemWidth: 9,
        itemHeight: 9,
        textStyle: { color: "#e0e8ff", fontSize: 12 },
      },
      grid: { left: 34, right: 16, top: 42, bottom: 36 },
      xAxis: {
        type: "category",
        data: a.timeline.map((day) => day.date),
        boundaryGap: false,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: "#e0e8ff",
          formatter: (date: string) => date.slice(8),
        },
      },
      yAxis: {
        type: "value",
        minInterval: 1,
        splitLine: { lineStyle: { color: "#ffffff26" } },
        axisLabel: { color: "#e0e8ff" },
      },
      series: [
        {
          name: "Asistencias",
          type: "line",
          smooth: false,
          symbol: "circle",
          symbolSize: 5,
          lineStyle: { width: 3 },
          areaStyle: {
            color: {
              type: "linear",
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: "#a5db7466" },
                { offset: 1, color: "#a5db7400" },
              ],
            },
          },
          data: a.timeline.map((day) => day.present),
        },
        {
          name: "Atrasos (demo)",
          type: "line",
          symbolSize: 4,
          lineStyle: { width: 2 },
          data: a.timeline.map((day) => day.late),
        },
      ],
    }),
    [a.timeline],
  );
  return (
    <>
      <PageHeading
        title={`Hola, ${user.name.split(" ")[0]}`}
        subtitle="Tu equipo conectado. Cada jornada, más clara."
      >
        {user.role === "admin" && (
          <Link className="btn primary" to="/importaciones">
            <FileUp size={17} />
            Nueva importación
          </Link>
        )}
      </PageHeading>
      <Filters />
      <p className="consultation-note" role="status">
        {attendanceNotice(data, filters)}
      </p>
      <div className="section-caption">
        <span>
          {dateLabel(filters.from)} – {dateLabel(filters.to)}
        </span>
        <Badge tone="blue">
          {data.dataset === "mixed"
            ? "Base demo + archivos cargados"
            : data.dataset === "imported"
              ? "Datos importados"
              : data.dataset === "empty"
                ? "Sin datos"
                : "Datos de demostración"}
        </Badge>
      </div>
      <div className="dashboard-hero">
        <Card
          title="Asistencia del equipo"
          subtitle="Días con al menos una marcación en la consulta."
        >
          <div className="hero-number">
            <strong>{number(a.present)}</strong>
            <span>
              asistencias registradas
              <br />
              {number(a.employees.length)} colaboradores en los filtros
            </span>
          </div>
          <div className="hero-metrics">
            <div>
              <small>Puntualidad DEMO</small>
              <strong>{percent(a.punctuality)}</strong>
            </div>
            <div>
              <small>Atrasos DEMO</small>
              <strong>{a.late === null ? "—" : number(a.late)}</strong>
            </div>
            <div>
              <small>Días incompletos</small>
              <strong>{number(a.incomplete)}</strong>
            </div>
          </div>
          {a.days.length ? (
            <Chart
              label="Asistencias diarias y atrasos estimados"
              option={option}
              height={230}
              onSelect={(date) => {
                setFilters((f) => ({ ...f, from: date, to: date }));
                navigate("/reportes?tipo=diario");
              }}
            />
          ) : (
            <Empty
              title="Este periodo todavía no tiene marcaciones"
              detail="Cambia los filtros o importa un archivo de asistencia."
            />
          )}
        </Card>
        <Card className="neus-summary">
          <Neus
            tamano="large"
            mensaje={
              !a.days.length
                ? "Empecemos con tu equipo"
                : a.incomplete
                  ? `Hay ${number(a.incomplete)} días incompletos`
                  : "No hay días incompletos"
            }
            detalle={
              !a.days.length
                ? "Selecciona un periodo con datos o carga tu primer Excel. Te acompaño paso a paso."
                : "Revisa las marcaciones y sus novedades antes de preparar los reportes."
            }
            accion={
              <Link
                className="btn primary"
                to={
                  !a.days.length && user.role === "admin"
                    ? "/importaciones"
                    : "/reportes?tipo=diario"
                }
              >
                {!a.days.length && user.role === "admin"
                  ? "Nueva importación"
                  : "Revisar ahora"}
                <ArrowRight size={16} />
              </Link>
            }
          />
        </Card>
      </div>
      <div className="section-caption">
        <span>Tu equipo por departamento</span>
        <span className="muted">Selecciona para filtrar</span>
      </div>
      <div className="department-grid">
        {departmentCounts.map((item) => (
          <button
            className="department-card"
            key={item.department}
            aria-pressed={filters.department === item.department}
            onClick={() =>
              setFilters((f) => ({
                ...f,
                department:
                  f.department === item.department ? "" : item.department,
                employeeId: "",
              }))
            }
          >
            <strong>{item.department || "Sin departamento"}</strong>
            <span>{number(item.present)}</span>
            <small>asistencias · {number(item.people)} personas</small>
          </button>
        ))}
      </div>
      <div className="dashboard-charts">
        <Card
          title="Por revisar"
          subtitle={`${a.incomplete} días incompletos · ${a.late ?? "—"} atrasos estimados`}
        >
          <div className="issue-list">
            {issues.map((day) => (
              <button
                key={`${day.employee.id}-${day.date}`}
                className="issue-item"
                onClick={() =>
                  navigate(
                    `/colaboradores?id=${encodeURIComponent(day.employee.id)}`,
                  )
                }
              >
                <span className="avatar amber-avatar">
                  {initials(day.employee.name)}
                </span>
                <span>
                  <strong>{day.employee.name}</strong>
                  <small>
                    {day.incomplete
                      ? "Marcación incompleta"
                      : `Sobre tolerancia DEMO · ${day.lateMinutes} min`}
                    <span>{dateLabel(day.date)}</span>
                  </small>
                </span>
                <ArrowRight size={15} />
              </button>
            ))}
            {!issues.length && (
              <Empty
                title="Sin novedades en este periodo"
                detail="No hay marcaciones incompletas ni atrasos calculables."
              />
            )}
          </div>
          <Link className="card-footer-link" to="/reportes">
            Consultar el reporte
            <ArrowRight size={15} />
          </Link>
        </Card>
        <Card
          title="Asistencia por semana"
          subtitle="Días registrados, agrupados de lunes a domingo."
        >
          <div className="weekly-list">
            {weeks.map((week) => (
              <div
                className={`weekly-row ${week.dates < 7 ? "partial" : ""}`}
                key={week.from}
              >
                <div>
                  <span>
                    {dateLabel(week.from)} – {dateLabel(week.to)}
                  </span>
                  <strong>{number(week.present)}</strong>
                </div>
                <span className="weekly-track">
                  <i style={{ width: `${(100 * week.present) / peak}%` }} />
                </span>
                {week.dates < 7 && (
                  <small>
                    Semana parcial dentro de las fechas seleccionadas
                  </small>
                )}
              </div>
            ))}
          </div>
          <p className="fine-print">
            Ausencias estimadas DEMO:{" "}
            {a.absent === null ? "no calculables" : number(a.absent)}. Requieren
            vigencia laboral, cobertura y reglas validadas.
          </p>
        </Card>
      </div>
      <Card
        title="Importaciones recientes"
        subtitle="Archivos procesados desde Excel"
        action={
          <Link
            className="text-link"
            to={user.role === "admin" ? "/importaciones" : "/reportes"}
          >
            Ver {user.role === "admin" ? "todas" : "reportes"}
            <ArrowRight size={14} />
          </Link>
        }
      >
        <ImportHistory compact />
      </Card>
      <div className="scope-note">
        <UserRound size={14} />
        <span>
          La asistencia cuenta días con marcaciones. Los indicadores DEMO
          requieren validación de Nettplus; no representan el cálculo de nómina.
        </span>
      </div>
    </>
  );
}
