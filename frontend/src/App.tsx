import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Link,
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  BookOpenCheck,
  ChartNoAxesCombined,
  Check,
  ChevronRight,
  Database,
  FileBarChart2,
  FileUp,
  Menu,
  Settings2,
  Shield,
  Users,
  X,
  LogOut,
  ClipboardCheck,
  CircleHelp,
} from "lucide-react";
import { useApp } from "./context/AppContext";
import { initials } from "./domain/attendance";
import { Badge, Modal, NeusAvatar, tutorialSteps } from "./components/ui";
import { api } from "./services/api";

const Dashboard = lazy(() => import("./pages/Dashboard"));
const Employees = lazy(() => import("./pages/Employees"));
const Imports = lazy(() => import("./pages/Imports"));
const Reports = lazy(() => import("./pages/Reports"));
const SourceDocuments = lazy(() => import("./pages/SourceDocuments"));
const Settings = lazy(() =>
  import("./pages/Admin").then((m) => ({ default: m.Settings })),
);
const UsersPage = lazy(() =>
  import("./pages/Admin").then((m) => ({ default: m.Users })),
);
const Audit = lazy(() =>
  import("./pages/Admin").then((m) => ({ default: m.Audit })),
);
const nav = [
  { path: "/", name: "Resumen", icon: ChartNoAxesCombined },
  { path: "/colaboradores", name: "Colaboradores", icon: Users },
  { path: "/importaciones", name: "Importaciones", icon: FileUp, admin: true },
  { path: "/reportes", name: "Reportes", icon: FileBarChart2 },
  { path: "/novedades", name: "Novedades y horas", icon: ClipboardCheck },
];
const adminNav = [
  { path: "/usuarios", name: "Usuarios y permisos", icon: Shield },
  { path: "/auditoria", name: "Auditoría", icon: BookOpenCheck },
  { path: "/configuracion", name: "Configuración", icon: Settings2 },
];
function AdminOnly({ children }: { children: ReactNode }) {
  return useApp().user.role === "admin" ? (
    children
  ) : (
    <Navigate to="/" replace />
  );
}

export default function App() {
  const { user, saving, logout } = useApp();
  const [mobileMenu, setMobileMenu] = useState(false);
  const [tour, setTour] = useState(false);
  const claims = useRef(new Map<string, Promise<{ show: boolean }>>());
  useEffect(() => {
    let active = true;
    let claim = claims.current.get(user.id);
    if (!claim) {
      claim = api<{ show: boolean }>("/tutorial/claim", "POST");
      claims.current.set(user.id, claim);
    }
    // Compartir la promesa evita consumir dos veces la bienvenida en StrictMode.
    void claim
      .then((result) => {
        if (active && result.show) setTour(true);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user.id]);
  useEffect(() => {
    const open = () => {
      setMobileMenu(false);
      setTour(true);
    };
    window.addEventListener("nettplus:tutorial", open);
    return () => window.removeEventListener("nettplus:tutorial", open);
  }, []);
  const path = useLocation().pathname;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [path]);
  const title =
    [...nav, ...adminNav].find((n) => n.path === path)?.name ??
    "Página no encontrada";
  return (
    <div className="app-shell">
      {mobileMenu && (
        <button
          className="sidebar-backdrop"
          onClick={() => setMobileMenu(false)}
          aria-label="Cerrar menú"
        />
      )}
      <aside className={`sidebar ${mobileMenu ? "is-open" : ""}`}>
        <Link to="/" className="brand" onClick={() => setMobileMenu(false)}>
          <img
            className="brand-logo"
            src="/logo-nettplus-transparente.png"
            alt="Nettplus · The Power of Fiber"
          />
        </Link>
        <button
          className="mobile-close icon-btn"
          onClick={() => setMobileMenu(false)}
          aria-label="Cerrar menú"
        >
          <X size={20} />
        </button>
        <div className="sidebar-navigation">
          <div className="nav-label">MENÚ PRINCIPAL</div>
          <nav aria-label="Menú principal">
            {nav
              .filter((n) => !n.admin || user.role === "admin")
              .map((n) => (
                <NavLink
                  end={n.path === "/"}
                  to={n.path}
                  key={n.path}
                  data-tour={n.path}
                  onClick={() => setMobileMenu(false)}
                  className={({ isActive }) =>
                    `nav-item ${isActive ? "active" : ""}`
                  }
                >
                  <n.icon size={18} strokeWidth={1.7} />
                  <span>{n.name}</span>
                </NavLink>
              ))}
          </nav>
          {user.role === "admin" && (
            <>
              <div className="nav-label admin-label">ADMINISTRACIÓN</div>
              <nav aria-label="Administración">
                {adminNav.map((n) => (
                  <NavLink
                    to={n.path}
                    key={n.path}
                    data-tour={n.path}
                    className={({ isActive }) =>
                      `nav-item ${isActive ? "active" : ""}`
                    }
                    onClick={() => setMobileMenu(false)}
                  >
                    <n.icon size={17} strokeWidth={1.7} />
                    <span>{n.name}</span>
                  </NavLink>
                ))}
              </nav>
            </>
          )}
        </div>
        <div className="sidebar-bottom">
          <div className="demo-local">
            <Database size={14} />
            <span>Servidor conectado</span>
            <i />
          </div>
          <div className="sidebar-user">
            <span className="avatar sidebar-avatar">{initials(user.name)}</span>
            <div>
              <strong>{user.name}</strong>
              <small>
                {user.role === "admin"
                  ? "Administrador"
                  : "Viewer · Solo lectura"}
              </small>
            </div>
          </div>
          <button
            className="logout-button"
            disabled={saving}
            onClick={() => void logout()}
          >
            <LogOut size={15} />
            Cerrar sesión
          </button>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumbs">
            <button
              className="icon-btn mobile-menu"
              onClick={() => setMobileMenu(true)}
              aria-label="Abrir menú"
            >
              <Menu size={21} />
            </button>
            <Link to="/">Nettplus</Link>
            <ChevronRight size={14} />
            <span>{title}</span>
          </div>
          <div className="topbar-right">
            <button
              className="btn tutorial-launch"
              data-tour="help"
              onClick={() => setTour(true)}
            >
              <CircleHelp size={17} /> <span>Ayuda · Ver tutorial</span>
            </button>
            <span className="save-status">
              <Check size={13} />
              {saving ? "Guardando…" : "Guardado en el servidor"}
            </span>
            <Badge tone="green">SESIÓN ACTIVA</Badge>
            <span className="avatar header-avatar" title={user.name}>
              {initials(user.name)}
            </span>
          </div>
        </header>
        <main id="main-content">
          <Suspense
            fallback={
              <div className="loading-card" role="status">
                <span className="spinner" />
                Cargando módulo…
              </div>
            }
          >
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/colaboradores" element={<Employees />} />
              <Route path="/reportes" element={<Reports />} />
              <Route path="/novedades" element={<SourceDocuments />} />
              <Route
                path="/importaciones"
                element={
                  <AdminOnly>
                    <Imports />
                  </AdminOnly>
                }
              />
              <Route
                path="/usuarios"
                element={
                  <AdminOnly>
                    <UsersPage />
                  </AdminOnly>
                }
              />
              <Route
                path="/auditoria"
                element={
                  <AdminOnly>
                    <Audit />
                  </AdminOnly>
                }
              />
              <Route
                path="/configuracion"
                element={
                  <AdminOnly>
                    <Settings />
                  </AdminOnly>
                }
              />
              <Route
                path="*"
                element={
                  <div className="startup">
                    <h1>Página no encontrada</h1>
                    <p>Esta ruta no pertenece al espacio de Nettplus.</p>
                    <Link className="btn primary" to="/">
                      Volver al resumen
                    </Link>
                  </div>
                }
              />
            </Routes>
          </Suspense>
        </main>
        <footer className="app-footer">
          <span>Nettplus · Control de asistencia</span>
          <span>Apoyo a la preparación de nómina</span>
        </footer>
      </div>
      <nav className="mobile-bottom-nav" aria-label="Accesos rápidos">
        {[nav[0], nav[1], nav[3]].map((n) => (
          <NavLink key={n.path} to={n.path} end={n.path === "/"}>
            <n.icon size={20} />
            <span>{n.path === "/colaboradores" ? "Equipo" : n.name}</span>
          </NavLink>
        ))}
        <button
          onClick={() => setMobileMenu((open) => !open)}
          aria-expanded={mobileMenu}
        >
          <Settings2 size={20} />
          <span>Más</span>
        </button>
      </nav>
      {tour && <NeusTour role={user.role} onClose={() => setTour(false)} />}
    </div>
  );
}

function NeusTour({ role, onClose }: { role: string; onClose: () => void }) {
  const steps = tutorialSteps(role);
  const [index, setIndex] = useState(0);
  const navigate = useNavigate();
  const step = steps[index];
  useEffect(() => {
    const target = document.querySelector<HTMLElement>(
      `[data-tour="${step.path ?? "help"}"]`,
    );
    if (!target || !target.getClientRects().length) return;
    target.classList.add("tour-highlight");
    return () => target.classList.remove("tour-highlight");
  }, [step.path]);
  function move(next: number) {
    if (steps[next].path) navigate(steps[next].path!);
    setIndex(next);
  }
  return (
    <Modal title="Recorrido con Neus" onClose={onClose}>
      <div className="tour-content">
        <NeusAvatar />
        <p className="tour-counter">
          {index + 1} de {steps.length} ·{" "}
          {role === "admin" ? "Administración" : "Consulta"}
        </p>
        <div aria-live="polite" aria-atomic="true">
          <h3>{step.title}</h3>
          <p>{step.text}</p>
        </div>
        <div className="tour-progress" aria-hidden="true">
          {steps.map((_, i) => (
            <i key={i} className={i <= index ? "done" : ""} />
          ))}
        </div>
      </div>
      <div className="modal-actions tour-actions">
        <button className="btn" onClick={onClose}>
          Salir del recorrido
        </button>
        {index > 0 && (
          <button className="btn" onClick={() => move(index - 1)}>
            Atrás
          </button>
        )}
        <button
          className="btn primary"
          onClick={() =>
            index === steps.length - 1 ? onClose() : move(index + 1)
          }
        >
          {index === steps.length - 1
            ? "¡Vamos!"
            : index === 0
              ? "Conocer la app"
              : "Siguiente"}
          <ChevronRight size={16} />
        </button>
      </div>
    </Modal>
  );
}
