import { describe, expect, it, vi } from "vitest";
import {
  analyze,
  computeWorkedDay,
  filterDocuments,
  isValidIsoDate,
  prevDay,
  todayLocal,
  workedHoursLabel,
} from "../src/domain/attendance";
import type { Filters } from "../src/domain/types";
import { emptyData } from "../src/domain/demo";

// Consolidado diario: reutiliza analyze + filterDocuments sobre un único día.
// Estos tests fijan el contrato que la pantalla /consolidado-diario asume.

const DAY = "2026-10-14"; // miércoles

function baseFilters(overrides: Partial<Filters> = {}): Filters {
  return {
    month: DAY.slice(0, 7),
    from: DAY,
    to: DAY,
    department: "",
    employeeId: "",
    status: "",
    search: "",
    ...overrides,
  };
}

function punch(
  employeeId: string,
  time: string,
  kind: "entrada" | "salida" | "sin clasificar",
  date = DAY,
) {
  return {
    id: `${employeeId}-${date}-${time}-${kind}`,
    employeeId,
    date,
    time,
    kind,
    importId: "t",
    sourceRow: 1,
  };
}

describe("prevDay", () => {
  it("calcula el día anterior sin zona horaria", () => {
    expect(prevDay("2026-10-14")).toBe("2026-10-13");
    expect(prevDay("2026-03-01")).toBe("2026-02-28");
    expect(prevDay("2026-01-01")).toBe("2025-12-31");
    expect(prevDay("2024-03-01")).toBe("2024-02-29"); // bisiesto
    expect(prevDay("2026-12-31T00:00:00")).toBe("2026-12-30");
  });

  it("todayLocal devuelve AAAA-MM-DD en hora local", () => {
    expect(todayLocal()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

function fixture() {
  const data = emptyData();
  data.employees = [
    {
      id: "0001",
      name: "Ana Prueba",
      department: "Operaciones",
      status: "Activo",
      activeFrom: "2026-01-01",
    },
    {
      id: "0002",
      name: "Luis Ejemplo",
      department: "Operaciones",
      status: "Activo",
      activeFrom: "2026-01-01",
    },
  ];
  data.punches = [
    // Ana: jornada completa con pausa (comida) = 4 marcaciones
    punch("0001", "08:00:00", "entrada"),
    punch("0001", "12:00:00", "salida"),
    punch("0001", "13:00:00", "entrada"),
    punch("0001", "17:00:00", "salida"),
    // Luis: entrada sin salida => incompleto; y un evento sin clasificar
    punch("0002", "08:45:00", "entrada"),
    punch("0002", "12:30:00", "sin clasificar"),
    // Ruido de otro día, no debe contar
    punch("0001", "08:00:00", "entrada", "2026-10-13"),
  ];
  data.permits = [
    {
      id: "p1",
      employeeId: "0001",
      name: "Ana Prueba",
      department: "Operaciones",
      from: `${DAY}T08:00:00`,
      to: `${DAY}T11:00:00`,
      category: "Permiso Médico",
      approval: "Aprobado",
      importId: "t",
      sourceRow: 1,
    },
    {
      id: "p2",
      employeeId: "0009", // sin directorio
      name: "Sin Directorio",
      department: "Otros",
      from: "2026-10-13T08:00:00",
      to: `${DAY}T18:00:00`, // solapa el día
      category: "Permisos Personales | día",
      approval: "Revocar",
      importId: "t",
      sourceRow: 2,
    },
    {
      id: "p3",
      employeeId: "0001",
      name: "Ana Prueba",
      department: "Operaciones",
      from: "2026-10-20T08:00:00",
      to: "2026-10-21T17:00:00",
      category: "Vacaciones",
      approval: "Aprobado",
      importId: "t",
      sourceRow: 3,
    },
  ];
  return data;
}

describe("consolidado de un solo día", () => {
  it("un día sin datos no equivale a cero ausencias", () => {
    const data = fixture();
    const a = analyze(
      data,
      baseFilters({ from: "2026-10-11", to: "2026-10-11" }),
    );
    expect(a.punches).toHaveLength(0);
    expect(a.present).toBe(0);
    expect(a.punctuality).toBeNull(); // sin entradas clasificadas
    expect(a.absent ?? null).not.toBe(0); // no se inventa 0
    expect(a.days).toHaveLength(0);
  });

  it("cuenta presentes, atrasos e incompletos del único día", () => {
    const data = fixture();
    const a = analyze(data, baseFilters());
    expect(a.employees).toHaveLength(2); // todos los considerados
    expect(a.present).toBe(2); // Ana + Luis (una marcación basta)
    expect(a.punches).toHaveLength(6); // 4 (Ana) + entrada y sin clasificar (Luis), sin otro día
    expect(a.punches.filter((p) => p.kind === "sin clasificar")).toHaveLength(
      1,
    );
    expect(a.incomplete).toBe(1); // Luis sin salida
    // Ana entra 08:00 (a tiempo); Luis 08:45 con tolerancia 10 desde 08:30 => atraso
    expect(a.late).toBe(1);
    const ana = a.days.find((d) => d.employee.id === "0001")!;
    expect(ana.entry).toBe("08:00:00");
    expect(ana.exit).toBe("17:00:00");
    expect(ana.punches).toHaveLength(4); // comida conservada, no restada
    expect(ana.workedMinutes).toBe(480); // 4 h mañana + 4 h tarde = 8 h 00 min
    expect(ana.unpaired).toBe(0);
    expect(ana.incomplete).toBe(false);
    const luis = a.days.find((d) => d.employee.id === "0002")!;
    expect(luis.workedMinutes).toBeNull();
    expect(luis.unpaired).toBe(1);
    expect(luis.incomplete).toBe(true);
  });

  it("calcula horas trabajadas por pares entrada→salida (RN-14) y detecta marcaciones sin pareja", () => {
    // 4 h 03 min mañana + 4 h 03 min tarde = 486 min (8 h 06 min), como CA-41
    const full = computeWorkedDay([
      punch("0001", "08:00:00", "entrada"),
      punch("0001", "12:03:00", "salida"),
      punch("0001", "13:00:00", "entrada"),
      punch("0001", "17:03:00", "salida"),
    ]);
    expect(full).toEqual({ workedMinutes: 486, unpaired: 0 });
    expect(workedHoursLabel(full.workedMinutes)).toBe("8 h 06 min");

    // Sábado de 4 h 36 min = 276 min
    const half = computeWorkedDay([
      punch("0001", "08:00:00", "entrada"),
      punch("0001", "12:36:00", "salida"),
    ]);
    expect(half).toEqual({ workedMinutes: 276, unpaired: 0 });
    expect(workedHoursLabel(half.workedMinutes)).toBe("4 h 36 min");

    // Par completo en la mañana + entrada sin salida en la tarde: suma el par y marca 1 sin pareja
    const partial = computeWorkedDay([
      punch("0001", "08:00:00", "entrada"),
      punch("0001", "12:00:00", "salida"),
      punch("0001", "13:00:00", "entrada"),
    ]);
    expect(partial).toEqual({ workedMinutes: 240, unpaired: 1 });
    expect(workedHoursLabel(null)).toBe("No calculable");

    expect(isValidIsoDate("2026-10-14")).toBe(true);
    expect(isValidIsoDate("2026-02-30")).toBe(false);
    expect(isValidIsoDate("invalido")).toBe(false);
  });

  it("ausente estimado solo con vigencia, día laborable y cobertura", () => {
    const data = fixture();
    // ambos tienen marcación ese día => nadie ausente
    const a = analyze(data, baseFilters());
    expect(a.summaries.every((s) => s.absent !== null)).toBe(true);
    expect(a.absent ?? 0).toBe(0);
    // filtro que excluye a quien tiene marcación no inventa datos
    const onlyAna = analyze(data, baseFilters({ employeeId: "0001" }));
    expect(onlyAna.employees.map((e) => e.id)).toEqual(["0001"]);
  });

  it("permisos que solapan el día se listan sin alterar métricas", () => {
    const data = fixture();
    const { permits } = filterDocuments(data, baseFilters());
    // p1 (Ana, ese día) + p2 (sin directorio, solapa) ; p3 (otros días) fuera
    expect(permits.map((p) => p.id).sort()).toEqual(["p1", "p2"]);
    const approved = permits.filter(
      (p) => p.approval.toLowerCase() === "aprobado",
    ).length;
    expect(approved).toBe(1); // 'Revocar' no cuenta como aprobado
    // filtros por colaborador también aplican a permisos
    expect(
      filterDocuments(data, baseFilters({ employeeId: "0001" })).permits.map(
        (p) => p.id,
      ),
    ).toEqual(["p1"]);
    // permisos no convierten marcaciones ni justifican ausencia (código actual)
    const a = analyze(data, baseFilters());
    expect(a.present).toBe(2);
  });
});

describe("renderizado de la pantalla /consolidado-diario", () => {
  it("renderiza encabezado, día anterior, tablas y carga para admin", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { MemoryRouter } = await import("react-router-dom");
    const context = await import("../src/context/AppContext");
    const { default: ConsolidadoDiario } =
      await import("../src/pages/ConsolidadoDiario");
    const data = emptyData();
    const mock = vi.spyOn(context, "useApp").mockReturnValue({
      data,
      filters: baseFilters({ month: DAY.slice(0, 7), from: DAY, to: DAY }),
      user: { ...data.users[0] },
      mode: "local",
      saving: false,
      setFilters: () => {},
      notify: () => {},
      logout: async () => {},
      update: async () => {},
      importWorkbook: async () => {},
    });
    try {
      const html = renderToStaticMarkup(
        createElement(MemoryRouter, {}, createElement(ConsolidadoDiario)),
      );
      expect(html).toContain("Consolidado diario");
      expect(html).toContain("Día anterior");
      expect(html).toContain("Permisos del día");
      expect(html).toContain("Marcaciones del día");
      expect(html).toContain("Cargar datos del día"); // admin
      expect(html).toContain("Sin marcaciones"); // día sin datos, no inventa ceros
      // viewer no ve acción de importación
      mock.mockReturnValue({
        data,
        filters: baseFilters(),
        user: { ...data.users[1], role: "viewer" },
        mode: "local",
        saving: false,
        setFilters: () => {},
        notify: () => {},
        logout: async () => {},
        update: async () => {},
        importWorkbook: async () => {},
      });
      const viewer = renderToStaticMarkup(
        createElement(MemoryRouter, {}, createElement(ConsolidadoDiario)),
      );
      expect(viewer).not.toContain("Cargar datos del día");
      expect(viewer).toContain("Consolidado diario");

      // Lee ?fecha= de la URL y cruza permisos del día en Novedad
      const withData = fixture();
      mock.mockReturnValue({
        data: withData,
        filters: baseFilters(),
        user: { ...withData.users[0] },
        mode: "local",
        saving: false,
        setFilters: () => {},
        notify: () => {},
        logout: async () => {},
        update: async () => {},
        importWorkbook: async () => {},
      });
      const dated = renderToStaticMarkup(
        createElement(
          MemoryRouter,
          { initialEntries: [`/consolidado-diario?fecha=${DAY}`] },
          createElement(ConsolidadoDiario),
        ),
      );
      expect(dated).toContain("Horas trabajadas");
      expect(dated).toContain("8 h 00 min");
      expect(dated).toContain("Permiso aprobado");
      expect(dated).toContain(`value="${DAY}"`);
    } finally {
      mock.mockRestore();
    }
  });
});
