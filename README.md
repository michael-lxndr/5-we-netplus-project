# Netplus

Control de asistencia: recibe reportes Excel (marcaciones, permisos y horas),
muestra dashboards e indicadores y genera reportes para preparar la nómina. API
en Go, frontend React + TypeScript (Vite), PostgreSQL y Redis. Cada carpeta tiene
su propio detalle: [frontend/README.md](frontend/README.md) (pantallas, formatos
de Excel, indicadores) y [docs/](docs/) (análisis y diseño).

## Cómo se desarrolla

### Diseño y recorrido de Neus

La interfaz usa el fondo de fibra y el logo transparente de la guía de Nettplus,
con tarjetas de vidrio y navegación adaptada a celular. Los ejemplos visuales no
se convierten en datos: el resumen muestra marcaciones reales del conjunto
cargado; puntualidad y ausencias siguen identificadas como estimaciones DEMO.

Al iniciar la API se aplica `003_neus_tutorial.sql`. Las cuentas existentes quedan
con la bienvenida desactivada; las cuentas creadas después la reciben una sola
vez. El estado se guarda en PostgreSQL, incluso si se cambia de navegador.
Cerrar u omitir el recorrido consume esa bienvenida. Se puede repetir con
**Ayuda · Ver tutorial** (ambos roles) o desde **Configuración** (administrador).
El recorrido solo visita módulos permitidos para cada rol y no modifica datos.
No borres el volumen de PostgreSQL para activar esta función.

- **Go y Node corren directamente en tu computadora**, con las versiones fijadas
  en [mise.toml](mise.toml) (Go 1.24, Node 22) para que todo el equipo use las
  mismas.
- **PostgreSQL y Redis** corren en Docker solo mientras trabajas (opción A), o
  se instala PostgreSQL de forma nativa si no puedes usar Docker (opción B).
  Nada queda corriendo ni ocupando puertos cuando terminas.

| Qué | Dónde | Puerto |
|---|---|---|
| Frontend (Vite) | host | 5173 |
| API (Go + Air) | host | 8080 (el frontend la proxifica en `/api`; lee y valida los Excel) |
| PostgreSQL | Docker (A) o nativo (B) | 5432 |
| Redis | Docker (A) | 6379 (el código aún no lo usa) |

## 1. Preparación (ambas opciones, una sola vez)

1. Instalar [Git](https://git-scm.com/) y [mise](https://mise.jdx.dev):

   ```powershell
   winget install Git.Git
   winget install jdx.mise
   ```

2. Activar mise en PowerShell, para que `go` y `node` queden en el PATH, y
   **reabrir la terminal**:

   ```powershell
   Add-Content $PROFILE 'mise activate pwsh | Out-String | Invoke-Expression'
   ```

3. Clonar e instalar las herramientas y dependencias:

   ```powershell
   git clone https://github.com/michael-lxndr/<repositorio>.git
   cd <repositorio>
   Copy-Item .env.example .env
   # Completa ADMIN_PASSWORD y VIEWER_PASSWORD en .env antes del primer arranque.
   mise trust
   mise install      # Go 1.24 y Node 22
   mise run setup    # go mod download + npm install
   ```

Comprueba las versiones: `mise exec -- go version` debe decir `go1.24.x` y
`mise exec -- node --version`, `v22.x`.

## 2A. Levantar CON Docker

Requisito extra: Docker Desktop abierto y en verde.

```powershell
mise run dev
```

Esto ejecuta `docker compose up -d --wait postgres redis` (espera a que estén
sanos), arranca la API con recarga automática y el frontend. Abre
<http://localhost:5173>.

Al terminar, `Ctrl+C` y libera los puertos:

```powershell
mise run db:stop     # detiene los contenedores; los datos se conservan
```

## 2B. Levantar SIN Docker

1. Instalar PostgreSQL 17 nativo:

   ```powershell
   winget install PostgreSQL.PostgreSQL.17
   ```

   Anota la contraseña del usuario `postgres` que elijas en el instalador.

2. Crear el usuario y la base de datos que indica `.env` (te pedirá esa
   contraseña; `psql` está en `C:\Program Files\PostgreSQL\17\bin`):

   ```powershell
   & "C:\Program Files\PostgreSQL\17\bin\psql.exe" -U postgres -c "CREATE USER netplus WITH PASSWORD 'netplus_dev';"
   & "C:\Program Files\PostgreSQL\17\bin\psql.exe" -U postgres -c "CREATE DATABASE netplus OWNER netplus;"
   ```

3. Arrancar API y frontend (sin tocar Docker):

   ```powershell
   mise run dev:nodocker
   ```

Redis no hace falta todavía: el código no lo usa. Si ya tienes Postgres en el
puerto 5432 con otras credenciales, cambia `DATABASE_URL` en `.env`.

## 3. Verificar que todo funciona

Con `mise run dev` (o `dev:nodocker`) corriendo, en **otra terminal**:

```powershell
mise run check
```

Debe terminar en `Todo en orden.` con cuatro líneas `OK`:

```
OK    API responde (http://localhost:8080/api/health)
OK    Frontend responde (http://localhost:5173)
OK    Proxy del frontend llega a la API (/api/health en :5173)
OK    API conecta con PostgreSQL (database en /api/health)
```

Comprobación visual: abre <http://localhost:5173>; debe verse el acceso de
Nettplus y "Conexión disponible". Inicia sesión con la cuenta configurada en
`.env` al crear la base (ver "Cuentas iniciales"). No hay acceso sin contraseña,
selector de usuarios demo ni recuperación de sesiones desde IndexedDB. Si la
API o PostgreSQL no están disponibles, el acceso permanece bloqueado y se puede
comprobar la conexión de nuevo.

Comprobaciones adicionales opcionales:

```powershell
mise run test                                   # pruebas de Go y del frontend
cd backend;  mise exec -- go vet ./...          # análisis estático de Go
cd frontend; mise exec -- npx tsc --noEmit      # tipos de TypeScript
docker compose ps                               # (A) postgres y redis "healthy"
```

Para comprobar que la recarga automática funciona, guarda cualquier cambio en un
`.go` y mira en la terminal cómo Air vuelve a compilar y reinicia la API.

### Si algo falla

| Síntoma | Causa y solución |
|---|---|
| `mise: command not found` / `go` o `node` no se encuentran | No se activó mise. Repite el paso 1.2 y **reabre la terminal**. |
| `mise ERROR ... is not trusted` | Ejecuta `mise trust` en la carpeta del proyecto. |
| `check`: las 4 líneas dan `ECONNREFUSED` | `dev` no está corriendo. Lánzalo en otra terminal y espera a ver `Netplus API escuchando en :8080`. |
| `check`: solo falla "conecta con PostgreSQL" | La base no está accesible o `DATABASE_URL` en `.env` no coincide con tus credenciales. (A) `docker compose ps`; (B) comprueba que el servicio PostgreSQL de Windows esté iniciado. |
| `DATABASE_URL es obligatoria` | Falta `.env`: `Copy-Item .env.example .env`. |
| `password authentication failed` con Docker | El volumen se creó con otra contraseña. Iguala `POSTGRES_PASSWORD` y `DATABASE_URL` en `.env` a la original, o reinicia los datos con `docker compose down -v` (**borra la base**). |
| `port is already allocated` o `address already in use` en 5432 / 6379 / 5173 / 8080 | Otro programa usa el puerto. Cambia `DB_PORT` o `REDIS_PORT` en `.env` (y `DATABASE_URL`), o cierra el otro programa. |
| `docker: error during connect` | Docker Desktop no está abierto. Ábrelo y espera a que esté en verde. |
| El frontend carga pero el login da error de red | La API no está arriba; mira la terminal de `dev` o ejecuta `mise run check`. |
| `Netplus Project is not recognized` al arrancar la API | Air necesita el binario `.exe`; ya está configurado en `backend/.air.toml`. Si lo cambias, mantén `main.exe`. |

## Variables de entorno

`.env` (no se sube a Git) lo leen `docker compose` y mise. El ejemplo está en
[.env.example](.env.example). Si cambias el usuario, la contraseña o el puerto de
Postgres, actualiza también `DATABASE_URL`. Las migraciones SQL se aplican solas
al arrancar la API.

### Cuentas iniciales

Al arrancar con la tabla de usuarios vacía, la API exige `ADMIN_EMAIL`,
`ADMIN_PASSWORD`, `VIEWER_EMAIL` y `VIEWER_PASSWORD` en `.env`. Los correos deben
ser válidos y diferentes; las contraseñas requieren al menos 10 caracteres y
hasta 128 bytes. No se crean cuentas con contraseñas de respaldo. Las claves
no se envían al frontend y se guardan como hashes Argon2id en PostgreSQL.

Si ya existen usuarios, se conservan sus credenciales. Cambiar `.env` no cambia
esas cuentas: utiliza **Usuarios y permisos** para administrarlas. Una instalación
anterior conserva sus cuentas iniciales hasta que las actualices allí.

La base nueva arranca sin personas ni marcaciones ficticias. `SEED_DEMO=true`
las carga explícitamente para pruebas; esta opción no omite la autenticación.
Los datos existentes no se borran al cambiar esta configuración.

> Actualizando desde la versión anterior (login por usuario, sin datos de
> asistencia): la migración `002_attendance.sql` reemplaza las tablas de acceso,
> así que la cuenta creada en la pantalla de configuración inicial deja de
> existir y se recrean las cuentas iniciales.

### Pruebas de integración de la API

Necesitan una base PostgreSQL **vacía y desechable** (la prueba borra su
esquema). Con Docker levantado:

```powershell
docker compose exec -T postgres psql -U netplus -d postgres -c "CREATE DATABASE netplus_test;"
$env:TEST_DATABASE_URL = "postgres://netplus:<contraseña>@localhost:5432/netplus_test?sslmode=disable"
mise run test:api
```

Sin `TEST_DATABASE_URL` esas pruebas se omiten y solo corren las del lector de
Excel.

## Tareas disponibles

`mise tasks` las lista todas:

| Tarea | Qué hace |
|---|---|
| `mise run setup` | Instala dependencias de Go y de Node. |
| `mise run dev` | Docker (Postgres + Redis) + API + frontend. |
| `mise run dev:nodocker` | API + frontend, sin Docker. |
| `mise run check` | Verifica API, frontend, proxy y base de datos. |
| `mise run test` | Pruebas de Go (`test:api`) y del frontend (`test:web`). |
| `mise run db` / `db:stop` | Levanta / detiene Postgres y Redis en Docker. |
| `mise run api` / `web` | Solo la API (con `db`) o solo el frontend. |

VS Code detecta Go y TypeScript directamente; instala las extensiones **Go** y
**ESLint/TypeScript**. No hace falta ningún dev container.

## Respaldo de la base de datos (con Docker)

Para el respaldo completo, incluidos usuarios y auditoría, usa el formato binario
de PostgreSQL. Estos comandos funcionan en PowerShell y evitan redirecciones
que pueden alterar archivos binarios:

```powershell
docker compose exec -T postgres pg_dump -U netplus -d netplus -Fc -f /tmp/nettplus.backup
docker compose cp postgres:/tmp/nettplus.backup ./nettplus.backup
```

Para restaurar, crea primero una base nueva y vacía para revisar el resultado:

```powershell
docker compose exec -T postgres createdb -U netplus netplus_restaurada
docker compose cp ./nettplus.backup postgres:/tmp/nettplus.backup
docker compose exec -T postgres pg_restore -U netplus -d netplus_restaurada --no-owner --no-privileges /tmp/nettplus.backup
```

Usa el usuario y nombre de base de tu instalación si son diferentes. El archivo
contiene información protegida; guárdalo fuera del repositorio.

En **Configuración → Respaldos de asistencia**, el administrador también puede
descargar/restaurar un JSON con marcaciones, directorio, importaciones, Excel
originales y versiones sustituidas. Esta opción **no incluye usuarios,
contraseñas, sesiones ni la auditoría existente**. Restaurar reemplaza la
asistencia y conserva las cuentas y sesiones actuales. Se valida el contenido y
la revisión del conjunto antes de confirmar la transacción. Límite de
restauración: 64 MiB; para respaldos mayores utiliza PostgreSQL.

## Despliegue académico: Render + Supabase + Vercel

El entorno remoto utiliza exclusivamente datos ficticios. Docker continúa
disponible para desarrollo local; los visitantes del sitio no necesitan
instalarlo ni mantener encendida una computadora.

| Componente | Configuración |
|---|---|
| API | Render, servicio `nettplus-api-demo`, Go, plan Free, Virginia |
| Repositorio | `michael-lxndr/5-we-netplus-project` |
| Rama inicial de la demo | `feature/rediseno-glass-neus` (cambiar a `main` tras revisar y fusionar) |
| Root Directory en Render | `backend` |
| Build Command | `go build -o nettplus-api ./cmd/api` |
| Start Command | `./nettplus-api` |
| Health Check | `/api/health` |
| PostgreSQL | Supabase, proyecto `nettplus-demo`, región `us-east-1` |
| Frontend | Vercel Hobby; Vite, `npm ci`, `npm run build`, salida `dist`; publicación por CLI desde `frontend` con Root Directory vacío |

La API está en <https://nettplus-api-demo.onrender.com>. Las migraciones SQL
embebidas se aplican al iniciar cada versión de la API. No vuelvas a ejecutar
las migraciones históricas manualmente en una instalación existente.

Variables de Render (los valores secretos se cargan en el panel, nunca en Git):

| Variable | Valor/uso |
|---|---|
| `DATABASE_URL` | URI del **Session pooler** de Supabase, puerto 5432, `sslmode=require` |
| `DB_SCHEMA` | `nettplus`, esquema privado; no exponerlo mediante la Data API |
| `APP_MODE` | `demo` |
| `COOKIE_SECURE` | `true` |
| `SEED_DEMO` | `true`, solo para inicializar una base nueva con datos ficticios |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Cuenta administradora inicial; contraseña aleatoria privada |
| `VIEWER_EMAIL` / `VIEWER_PASSWORD` | Cuenta de consulta inicial; contraseña diferente |
| `ALLOWED_ORIGINS` | URL HTTPS exacta del frontend publicado, sin ruta; varios orígenes separados por comas |
| `LOGIN_MAX_ATTEMPTS` | `5` |

Render define `PORT`; el servidor escucha en todas las interfaces. `APP_PORT`
queda como compatibilidad local. En Supabase, copia el host del pooler desde
**Connect → Direct → Session pooler**: no lo deduzcas a partir de la región.
El pool de la API limita sus conexiones a cuatro. Se utiliza un rol propio de
la aplicación, sin permisos de superusuario, creación de bases ni creación de
roles, propietario únicamente del esquema `nettplus`.

`frontend/vercel.json` dirige `/api/*` hacia Render antes de resolver las rutas
React. El navegador mantiene un único origen y cookies `HttpOnly`, `Secure` y
`SameSite=Strict`; no necesita claves de Supabase ni contraseñas de base de
datos. Añade el dominio definitivo y cada preview que vayas a probar a
`ALLOWED_ORIGINS`; no habilites todos los orígenes con un comodín.

Antes de dar por publicado el cambio: subir el commit revisado, desplegar ese
commit en ambos servicios, comprobar `/api/health` a través del dominio de
Vercel, iniciar sesión, importar un Excel de prueba y volver a entrar para
comprobar la persistencia. Verificar los roles admin/consulta y la descarga de
reportes. Render tiene auto-deploy desactivado inicialmente para no publicar
cambios sin revisar; utilizar **Manual Deploy → Deploy latest commit** después
del push. El frontend debe conectarse al repositorio del equipo, sin crear una
copia alternativa del código.

El proyecto de Vercel es **nettplus-demo** en el equipo **Axel**, scope
`axel-c6c1`. Está configurado con Vite y Node 22.x. El repositorio pertenece a
la cuenta personal de Michael: Vercel exige ser propietario para conectarlo
directamente por Git. La cuenta colaboradora publica mediante la CLI oficial
desde su checkout, sin duplicar el repositorio:

```powershell
cd frontend
npx vercel@69.12.0 login
npx vercel@69.12.0 link --yes --scope axel-c6c1 --project nettplus-demo
npm run build
npx vercel@69.12.0 deploy --prod --scope axel-c6c1 --project nettplus-demo
```

Para este flujo, **Root Directory queda vacío** porque la CLI se ejecuta dentro
de `frontend`. Si en el futuro el propietario conecta el repositorio completo
por Git, debe cambiar Root Directory a `frontend`. `vercel.json` conserva los
comandos y el proxy. Añadir el dominio realmente publicado a `ALLOWED_ORIGINS`
en Render y comprobar el login antes de dar por terminada la publicación.
La compilación definitiva se ejecuta en Vercel. Este flujo evita depender de
permisos para crear enlaces simbólicos de los builders de Vercel en Windows.

### Límites del entorno gratuito y alcance

Render Free puede suspender la API tras inactividad y tardar alrededor de un
minuto en reactivarla. El login espera hasta 90 segundos al comprobar conexión.
Los originales se conservan en PostgreSQL para sobrevivir a reinicios; consumen
cuota de Supabase. Respaldar periódicamente y vigilar almacenamiento y tráfico.
No se promete disponibilidad permanente ni capacidad de producción con estos planes.

El MVP incluye Excel de marcaciones, permisos y horas consolidadas; validación y
duplicados; actualización del permiso o consolidado vigente con archivo de sus
versiones previas; consultas y filtros; horas de pares completos de entrada y
salida; reportes Excel/PDF/CSV; roles, usuarios, auditoría y recorrido de Neus.
El Excel original se descarga desde el detalle de la importación por un admin.
La auditoría de exportación registra la solicitud enviada desde la interfaz;
no acredita que el navegador haya guardado físicamente el archivo.

Las estimaciones de puntualidad/ausencias siguen siendo DEMO y requieren
validación de jornadas, vigencia laboral, feriados y cobertura de Nettplus. El
plan técnico completo contempla workers/Redis para cargas grandes,
configuración/publicación de dashboards y pruebas de carga adicionales: estas
funciones no están terminadas y no se presentan como cubiertas. Tampoco se
implementan nómina, pagos, descuentos ni aprobación interna de permisos.

## Contribuir

Una rama por cambio (`feature/...`), push y Pull Request a `main`. No subir
`.env`, `data/`, `node_modules/` ni `dist/`.
