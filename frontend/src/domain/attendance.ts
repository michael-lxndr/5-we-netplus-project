import type {
  AppData,
  AttendanceDay,
  Employee,
  EmployeeSummary,
  Filters,
  Punch,
  Rules,
  Permit,
  SourceHours,
  ImportLog,
} from "./types";

export const number = (value: number) =>
  new Intl.NumberFormat("es-EC").format(value);
export const percent = (value: number | null) =>
  value === null
    ? "No calculable"
    : `${value.toLocaleString("es-EC", { maximumFractionDigits: 1 })}%`;
export const initials = (name: string) =>
  name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0])
    .join("")
    .toUpperCase();
export const dateLabel = (value: string, long = false) =>
  new Intl.DateTimeFormat("es-EC", {
    timeZone: "UTC",
    day: "2-digit",
    month: long ? "long" : "short",
    year: "numeric",
  }).format(new Date(`${value.slice(0, 10)}T12:00:00Z`));
export const timestampLabel = (value: string) =>
  new Intl.DateTimeFormat("es-EC", {
    timeZone: "America/Guayaquil",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
export const monthLabel = (value: string) =>
  new Intl.DateTimeFormat("es-EC", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}-01T12:00:00Z`));
export const minutes = (time: string) =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
export const seconds = (time: string) =>
  Number(time.slice(0, 2)) * 3600 +
  Number(time.slice(3, 5)) * 60 +
  Number(time.slice(6, 8) || 0);
export const workedHoursLabel = (totalMinutes: number | null) =>
  totalMinutes === null
    ? "No calculable"
    : `${Math.floor(totalMinutes / 60)} h ${String(totalMinutes % 60).padStart(2, "0")} min`;
export const isValidIsoDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
};
export const punchKey = (
  p: Pick<Punch, "employeeId" | "date" | "time" | "kind">,
) => [p.employeeId, p.date, p.time, p.kind].join("|");

export interface OperationFeedback {
  tone: "success" | "warning" | "error";
  title: string;
  detail: string;
}

// Clasifica el resultado, no el nombre del archivo: una versión corregida debe
// poder revisarse. En la confirmación se usa exclusivamente el resumen de la API.
export function importFeedback(
  summary: Pick<ImportLog, "valid" | "duplicates" | "invalid"> & {
    warnings?: number;
    incomplete?: number;
    issues?: ImportLog["issues"];
  },
  phase: "preview" | "saved" = "saved",
): OperationFeedback {
  const { valid, duplicates, invalid } = summary;
  const warnings = Math.max(
    summary.warnings ?? 0,
    summary.incomplete ?? 0,
    summary.issues?.filter((issue) => issue.type === "warning").length ?? 0,
  );
  const counts = [
    duplicates
      ? `${duplicates} ${duplicates === 1 ? "fila duplicada omitida" : "filas duplicadas omitidas"}`
      : "",
    invalid
      ? `${invalid} ${invalid === 1 ? "fila rechazada" : "filas rechazadas"}`
      : "",
    warnings
      ? `${warnings} ${warnings === 1 ? "advertencia" : "advertencias"} por revisar`
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
  if (valid > 0) {
    return {
      tone: counts ? "warning" : "success",
      title:
        phase === "preview"
          ? counts
            ? "Revisa las novedades antes de importar"
            : "Archivo listo para importar"
          : counts
            ? "Importación completada con novedades"
            : "¡Archivo cargado exitosamente!",
      detail: `${phase === "preview" ? (valid === 1 ? "Se puede importar" : "Se pueden importar") : valid === 1 ? "Se guardó" : "Se guardaron"} ${valid} ${valid === 1 ? "fila válida" : "filas válidas"}.${counts ? ` ${counts}.` : ""}${phase === "preview" ? " Aún debes confirmar la carga." : ""}`,
    };
  }
  return {
    tone: duplicates > 0 && invalid === 0 ? "warning" : "error",
    title:
      duplicates > 0 && invalid === 0
        ? "No hay registros nuevos"
        : "No hay filas válidas para importar",
    detail: `${phase === "preview" ? "No se agregarán" : "No se agregaron"} datos.${counts ? ` ${counts}.` : " La hoja no contiene registros importables."} ${
      duplicates > 0 && invalid === 0
        ? "Estos registros ya están cargados o se repiten en la hoja. Puedes elegir otro archivo o revisar las incidencias."
        : "Revisa las incidencias, corrige el archivo y vuelve a intentarlo."
    }`,
  };
}

export function confirmedImport(
  before: ImportLog[],
  next: ImportLog[],
  file: string,
  sheet: string,
  user: string,
): ImportLog | undefined {
  const previous = new Set(before.map((log) => log.id));
  const candidates = next.filter(
    (log) =>
      !previous.has(log.id) &&
      log.file === file &&
      log.sheet === sheet &&
      log.user === user,
  );
  return candidates.length === 1 ? candidates[0] : undefined;
}

// Día calendario anterior a una fecha civil AAAA-MM-DD, sin zona horaria.
export function prevDay(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

// Hoy en hora local (fechas civiles del negocio, no UTC).
export function todayLocal(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function monthBounds(month: string) {
  const [year, m] = month.split("-").map(Number);
  return {
    from: `${month}-01`,
    to: new Date(Date.UTC(year, m, 0)).toISOString().slice(0, 10),
  };
}
export function defaultFilters(data: AppData): Filters {
  const month =
    [
      ...data.punches.map((p) => p.date.slice(0, 7)),
      ...data.permits.map((p) => p.from.slice(0, 7)),
      ...data.sourceHours.map((h) => h.month),
    ]
      .sort()
      .at(-1) ?? new Date().toISOString().slice(0, 7);
  return {
    month,
    ...monthBounds(month),
    department: "",
    employeeId: "",
    status: "",
    search: "",
  };
}
export function datesBetween(from: string, to: string): string[] {
  if (!from || !to || from > to) return [];
  const dates: string[] = [];
  const end = new Date(`${to}T12:00:00Z`).getTime();
  for (
    let d = new Date(`${from}T12:00:00Z`);
    d.getTime() <= end && dates.length < 3660;
    d.setUTCDate(d.getUTCDate() + 1)
  )
    dates.push(d.toISOString().slice(0, 10));
  return dates;
}
export function filterEmployees(employees: Employee[], f: Filters) {
  const q = f.search.trim().toLocaleLowerCase("es");
  return employees.filter(
    (e) =>
      (!f.department || e.department === f.department) &&
      (!f.employeeId || e.id === f.employeeId) &&
      (!f.status || e.status === f.status) &&
      (!q || `${e.name} ${e.id}`.toLocaleLowerCase("es").includes(q)),
  );
}

// El directorio determina la identidad actual; los documentos sin correspondencia
// conservan su nombre y departamento de origen, sin inventar un estado laboral.
export function consultationPeople(data: AppData) {
  const people = new Map<
    string,
    Pick<Employee, "id" | "name" | "department"> & { status?: string }
  >(data.employees.map((e) => [e.id, e]));
  for (const row of [...data.permits, ...data.sourceHours]) {
    if (!people.has(row.employeeId))
      people.set(row.employeeId, {
        id: row.employeeId,
        name: row.name,
        department: row.department,
      });
  }
  return [...people.values()].sort((a, b) =>
    a.name.localeCompare(b.name, "es"),
  );
}

export function matchesDocument(
  data: AppData,
  f: Filters,
  row: Permit | SourceHours,
) {
  const person = data.employees.find((e) => e.id === row.employeeId);
  const q = f.search.trim().toLocaleLowerCase("es");
  return (
    (!f.employeeId || row.employeeId === f.employeeId) &&
    (!f.department ||
      (person?.department ?? row.department) === f.department) &&
    (!f.status || person?.status === f.status) &&
    (!q ||
      `${person?.name ?? row.name} ${row.employeeId}`
        .toLocaleLowerCase("es")
        .includes(q))
  );
}

export function filterDocuments(
  data: AppData,
  f: Filters,
  approval = "",
  category = "",
) {
  return {
    permits: data.permits.filter(
      (p) =>
        matchesDocument(data, f, p) &&
        p.from.slice(0, 10) <= f.to &&
        p.to.slice(0, 10) >= f.from &&
        (!approval || p.approval === approval) &&
        (!category || p.category === category),
    ),
    hours: data.sourceHours.filter(
      (h) =>
        matchesDocument(data, f, h) &&
        h.month >= f.from.slice(0, 7) &&
        h.month <= f.to.slice(0, 7),
    ),
  };
}

export function attendanceNotice(data: AppData, f: Filters) {
  const a = analyze(data, f);
  if (!a.employees.length)
    return "Sin colaboradores del directorio para estos filtros. Los documentos sin correspondencia se consultan en Novedades y horas o en el consolidado mensual.";
  if (!a.punches.length)
    return "Sin marcaciones para estos filtros. No equivale a cero ausencias ni permite calcular puntualidad.";
  return data.rules.enabled
    ? "Puntualidad y ausencias son estimaciones DEMO, con cobertura limitada a las marcaciones importadas. Requieren validación de Nettplus."
    : "Puntualidad y ausencias no calculables: las reglas están desactivadas o pendientes de validación.";
}
// RN-14: suma (salida - entrada) de cada par consecutivo entrada→salida en el día;
// las marcaciones sin pareja no suman y cuentan como incompletas.
export function computeWorkedDay(punches: Punch[]): {
  workedMinutes: number | null;
  unpaired: number;
} {
  const ordered = punches
    .filter((p) => p.kind === "entrada" || p.kind === "salida")
    .sort((a, b) => {
      const byTime = a.time.localeCompare(b.time);
      if (byTime !== 0) return byTime;
      if (a.kind === b.kind) return 0;
      return a.kind === "entrada" ? -1 : 1;
    });
  let openEntry: number | null = null;
  let totalSeconds = 0;
  let pairs = 0;
  let unpaired = 0;
  for (const p of ordered) {
    const sec = seconds(p.time);
    if (p.kind === "entrada") {
      if (openEntry !== null) unpaired++;
      openEntry = sec;
    } else if (openEntry !== null) {
      totalSeconds += Math.max(0, sec - openEntry);
      pairs++;
      openEntry = null;
    } else {
      unpaired++;
    }
  }
  if (openEntry !== null) unpaired++;
  return {
    workedMinutes: pairs > 0 ? Math.round(totalSeconds / 60) : null,
    unpaired,
  };
}

export function attendanceDays(
  punches: Punch[],
  employees: Employee[],
  rules: Rules,
): AttendanceDay[] {
  const employeeMap = new Map(employees.map((e) => [e.id, e]));
  const groups = new Map<string, Punch[]>();
  for (const p of punches) {
    if (!employeeMap.has(p.employeeId)) continue;
    const key = `${p.employeeId}|${p.date}`;
    const group = groups.get(key) ?? [];
    group.push(p);
    groups.set(key, group);
  }
  return [...groups.values()]
    .map((group) => {
      const entries = group
        .filter((p) => p.kind === "entrada")
        .map((p) => p.time)
        .sort();
      const exits = group
        .filter((p) => p.kind === "salida")
        .map((p) => p.time)
        .sort();
      const entry = entries[0];
      const exit = exits.at(-1);
      const { workedMinutes, unpaired } = computeWorkedDay(group);
      return {
        employee: employeeMap.get(group[0].employeeId)!,
        date: group[0].date,
        entry,
        exit,
        punches: group,
        lateMinutes:
          rules.enabled && entry
            ? Math.max(
                0,
                minutes(entry) - minutes(rules.start) - rules.tolerance,
              )
            : null,
        workedMinutes,
        unpaired,
        incomplete: !entry || !exit || unpaired > 0,
      };
    })
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        a.employee.name.localeCompare(b.employee.name),
    );
}

export function analyze(data: AppData, f: Filters) {
  const employees = filterEmployees(data.employees, f);
  const ids = new Set(employees.map((e) => e.id));
  const punches = data.punches.filter(
    (p) => ids.has(p.employeeId) && p.date >= f.from && p.date <= f.to,
  );
  const days = attendanceDays(punches, employees, data.rules);
  const relevant = data.punches.filter((p) => ids.has(p.employeeId));
  const coverage = new Map<string, { from: string; to: string }>();
  for (const p of relevant) {
    const previous = coverage.get(p.employeeId);
    coverage.set(p.employeeId, {
      from: previous && previous.from < p.date ? previous.from : p.date,
      to: previous && previous.to > p.date ? previous.to : p.date,
    });
  }
  const coverageFrom = relevant.reduce(
    (min, p) => (p.date < min ? p.date : min),
    "9999-12-31",
  );
  const coverageTo = relevant.reduce(
    (max, p) => (p.date > max ? p.date : max),
    "",
  );
  const calendar = datesBetween(
    f.from > coverageFrom ? f.from : coverageFrom,
    f.to < coverageTo ? f.to : coverageTo,
  );
  const workdays = calendar.filter((d) =>
    data.rules.weekdays.includes(new Date(`${d}T12:00:00Z`).getUTCDay()),
  );
  const summaries: EmployeeSummary[] = employees.map((employee) => {
    const personal = days.filter((d) => d.employee.id === employee.id);
    const imported = coverage.get(employee.id);
    const eligible = personal.filter((d) => d.lateMinutes !== null);
    const late =
      data.rules.enabled && eligible.length
        ? eligible.filter((d) => d.lateMinutes! > 0).length
        : null;
    const expectedDates =
      employee.activeFrom &&
      data.rules.enabled &&
      personal.length &&
      workdays.length
        ? workdays.filter(
            (d) =>
              d >= employee.activeFrom! &&
              (!employee.activeTo || d <= employee.activeTo) &&
              !!imported &&
              d >= imported.from &&
              d <= imported.to,
          )
        : null;
    const presentDates = new Set(personal.map((d) => d.date));
    return {
      employee,
      present: personal.length,
      late,
      punctuality: eligible.length
        ? (100 * (eligible.length - (late ?? 0))) / eligible.length
        : null,
      absent: expectedDates?.length
        ? expectedDates.filter((d) => !presentDates.has(d)).length
        : null,
      incomplete: personal.filter((d) => d.incomplete).length,
      expected: expectedDates?.length || null,
    };
  });
  const eligibleDays = days.filter((d) => d.lateMinutes !== null);
  const absent =
    summaries.length && summaries.every((s) => s.absent !== null)
      ? summaries.reduce((n, s) => n + s.absent!, 0)
      : null;
  return {
    employees,
    punches,
    days,
    summaries,
    workdays,
    present: days.length,
    late:
      data.rules.enabled && eligibleDays.length > 0
        ? eligibleDays.filter((d) => d.lateMinutes! > 0).length
        : null,
    punctuality: eligibleDays.length
      ? (100 * eligibleDays.filter((d) => d.lateMinutes === 0).length) /
        eligibleDays.length
      : null,
    absent,
    incomplete: days.filter((d) => d.incomplete).length,
    timeline: datesBetween(f.from, f.to).map((date) => ({
      date,
      present: days.filter((d) => d.date === date).length,
      late:
        data.rules.enabled && eligibleDays.length
          ? days.filter((d) => d.date === date && (d.lateMinutes ?? 0) > 0)
              .length
          : null,
    })),
  };
}

export function assertAdmin(role: string) {
  if (role !== "admin")
    throw new Error("Solo el administrador puede modificar los datos.");
}
