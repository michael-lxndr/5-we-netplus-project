import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import type { OperationFeedback } from "../domain/attendance";

export function NeusAvatar({
  small = false,
  sad = false,
}: {
  small?: boolean;
  sad?: boolean;
}) {
  return (
    <span className={`np-orb${small ? " np-orb--sm" : ""}`} aria-hidden="true">
      <img
        src={sad ? "/mascota_triste.png" : "/mascota_feliz.png"}
        alt=""
        width="140"
        height="175"
      />
    </span>
  );
}

export function Neus({
  mensaje,
  detalle,
  accion,
  tamano = "small",
}: {
  mensaje: string;
  detalle?: string;
  accion?: ReactNode;
  tamano?: "small" | "large";
}) {
  return (
    <div className={`np-neus neus-${tamano}`}>
      <NeusAvatar small={tamano === "small"} />
      <div>
        <small>NEUS · TU GUÍA</small>
        <strong>{mensaje}</strong>
        {detalle && <p>{detalle}</p>}
        {accion && <div className="neus-action">{accion}</div>}
      </div>
    </div>
  );
}

// El recorrido describe únicamente funciones existentes y autorizadas para el rol.
export function tutorialSteps(role: string) {
  return [
    {
      title: "Hola, soy Neus",
      text: "Te acompaño a conocer Nettplus. Vamos a convertir los archivos de asistencia en una visión clara de tu equipo. Puedes salir cuando quieras y repetir esta guía desde Ayuda.",
      path: null,
    },
    {
      title: "Tu resumen, de un vistazo",
      text: "Consulta las marcaciones, los días incompletos y la tendencia del equipo. Los filtros de periodo, departamento y colaborador se comparten entre las consultas. Los indicadores DEMO son estimaciones, no políticas oficiales.",
      path: "/",
    },
    {
      title: "Conoce a tu equipo",
      text: "Busca un colaborador y abre su historial para revisar entradas, salidas y días con novedades. Los filtros te ayudan a encontrar un periodo o departamento concreto.",
      path: "/colaboradores",
    },
    ...(role === "admin"
      ? [
          {
            title: "Importa con tranquilidad",
            text: "Selecciona un Excel .xlsx, elige el tipo de documento y revisa su validación. Nada se guarda hasta que confirmes. Las filas duplicadas y los errores se identifican antes de agregar información.",
            path: "/importaciones",
          },
        ]
      : []),
    {
      title: "Reportes listos para compartir",
      text: "Consulta el detalle diario o el consolidado mensual y descarga Excel, PDF o CSV con los filtros seleccionados. Esta información apoya la preparación externa de nómina; no calcula sueldos ni descuentos.",
      path: "/reportes",
    },
    {
      title: "Permisos y horas, con su origen",
      text: "Revisa los permisos, su aprobación y las horas informadas en los archivos. Estos documentos se conservan por separado de las marcaciones para mantener su trazabilidad.",
      path: "/novedades",
    },
    ...(role === "admin"
      ? [
          {
            title: "Cada persona, con su acceso",
            text: "Crea y administra cuentas. El administrador puede importar y configurar; el perfil de consulta solo puede leer y exportar. La eliminación de cuentas requiere confirmación y conserva el historial de asistencia.",
            path: "/usuarios",
          },
          {
            title: "Un historial de lo que ocurre",
            text: "La auditoría registra operaciones e intentos de inicio de sesión. Puedes buscar, filtrar por operación y fecha, y exportar la consulta.",
            path: "/auditoria",
          },
          {
            title: "Configura las estimaciones",
            text: "Ajusta las reglas DEMO de horario y tolerancia. Deben validarse con Nettplus antes de usarlas como políticas oficiales. Aquí también puedes volver a abrir este recorrido.",
            path: "/configuracion",
          },
        ]
      : []),
    {
      title: "Estoy aquí cuando me necesites",
      text: "Ya conoces el espacio. Usa Ver tutorial en Ayuda para repetir el recorrido. Tu cuenta de consulta conserva los permisos de solo lectura.",
      path: null,
    },
  ].map((step, i, steps) =>
    i === steps.length - 1 && role === "admin"
      ? {
          ...step,
          text: "Ya conoces el espacio. Puedes repetir el recorrido desde Configuración o desde el botón Ayuda de la cabecera. ¡Vamos con tu equipo!",
        }
      : step,
  );
}

export function MascotNotice({
  feedback,
  onClose,
  floating = false,
  announce = true,
  onPause,
  onResume,
}: {
  feedback: OperationFeedback;
  onClose?: () => void;
  floating?: boolean;
  announce?: boolean;
  onPause?: () => void;
  onResume?: () => void;
}) {
  return (
    <div
      className={`mascot-notice mascot-${feedback.tone}${floating ? " mascot-floating" : ""}`}
      role={
        announce ? (feedback.tone === "error" ? "alert" : "status") : undefined
      }
      aria-atomic={announce ? true : undefined}
      onMouseEnter={onPause}
      onMouseLeave={onResume}
      onFocus={onPause}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) onResume?.();
      }}
    >
      <NeusAvatar small sad={feedback.tone !== "success"} />
      <div className="mascot-notice-copy">
        <span className="mascot-notice-label">
          {feedback.tone === "success" ? "TODO EN ORDEN" : "REVISEMOS JUNTOS"}
        </span>
        <strong>{feedback.title}</strong>
        <p>{feedback.detail}</p>
      </div>
      {onClose && (
        <button
          className="mascot-notice-close"
          type="button"
          aria-label="Cerrar notificación"
          onClick={onClose}
        >
          <X size={18} />
        </button>
      )}
    </div>
  );
}

export function PageHeading({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      {children && <div className="heading-actions">{children}</div>}
    </div>
  );
}
export function Card({
  title,
  subtitle,
  children,
  action,
  className = "",
}: {
  title?: string;
  subtitle?: string;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const section = useRef<HTMLElement>(null);
  useTableLabels(section);
  return (
    <section ref={section} className={`card ${className}`}>
      {title && (
        <div className="card-heading">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

function useTableLabels(ref: { readonly current: HTMLElement | null }) {
  useEffect(() => {
    const root = ref.current!;
    // Una misma tabla conserva sus encabezados en escritorio y etiquetas en móvil.
    const labelCells = () =>
      root.querySelectorAll("table").forEach((table) => {
        const headers = [...table.querySelectorAll("thead th")].map(
          (cell) => cell.textContent ?? "",
        );
        table.querySelectorAll("tbody tr").forEach((row) => {
          const cells = [...row.querySelectorAll(":scope > td")];
          if (cells.length === headers.length)
            cells.forEach((cell, index) =>
              cell.setAttribute("data-label", headers[index]),
            );
        });
      });
    labelCells();
    const observer = new MutationObserver(labelCells);
    observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    return () => observer.disconnect();
  }, [ref]);
}
export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "green" | "amber" | "red" | "blue" | "neutral";
}) {
  return <span className={`badge ${tone}`}>{children}</span>;
}
export function Empty({
  title = "No hay resultados",
  detail = "Prueba con otros filtros o importa un archivo Excel.",
}: {
  title?: string;
  detail?: string;
}) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      <p>{detail}</p>
    </div>
  );
}
export function Modal({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useTableLabels(ref);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => {
      dialog.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={wide ? "modal wide" : "modal"}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) {
          const r = ref.current.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            onClose();
        }
      }}
    >
      <div className="modal-heading">
        <h2 id={titleId}>{title}</h2>
        <button
          className="icon-btn"
          onClick={onClose}
          aria-label="Cerrar diálogo"
        >
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Confirm({
  title,
  children,
  label = "Confirmar",
  onConfirm,
  onClose,
  danger = false,
}: {
  title: string;
  children: ReactNode;
  label?: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
  danger?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal
      title={title}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <div className="confirm-body">{children}</div>
      {error && (
        <MascotNotice
          feedback={{
            tone: "error",
            title: "No se pudo completar la operación",
            detail: error,
          }}
        />
      )}
      <div className="modal-actions">
        <button className="btn" disabled={busy} onClick={onClose}>
          Cancelar
        </button>
        <button
          className={`btn ${danger ? "danger" : "primary"}`}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await onConfirm();
              onClose();
            } catch (e) {
              setError(
                e instanceof Error
                  ? e.message
                  : "No se pudo completar la operación.",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Guardando…" : label}
        </button>
      </div>
    </Modal>
  );
}
export function Pagination({
  page,
  count,
  size,
  onChange,
}: {
  page: number;
  count: number;
  size: number;
  onChange: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(count / size));
  return (
    <div className="pagination">
      <span>
        {count
          ? `${(page - 1) * size + 1}–${Math.min(page * size, count)} de ${count}`
          : "0 resultados"}
      </span>
      <div>
        <button
          className="icon-btn"
          aria-label="Página anterior"
          disabled={page <= 1}
          onClick={() => onChange(page - 1)}
        >
          <ChevronLeft size={17} />
        </button>
        <span>
          Página {page} de {pages}
        </span>
        <button
          className="icon-btn"
          aria-label="Página siguiente"
          disabled={page >= pages}
          onClick={() => onChange(page + 1)}
        >
          <ChevronRight size={17} />
        </button>
      </div>
    </div>
  );
}
export function usePagination<T>(rows: T[], key: string, size = 8) {
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [key]);
  const safePage = Math.min(page, Math.max(1, Math.ceil(rows.length / size)));
  return {
    page: safePage,
    setPage,
    size,
    visible: rows.slice((safePage - 1) * size, safePage * size),
  };
}
