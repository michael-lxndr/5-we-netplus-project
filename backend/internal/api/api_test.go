package api_test

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/xuri/excelize/v2"

	"netplus/backend/internal/api"
	"netplus/backend/internal/auth"
	"netplus/backend/internal/db"
	"netplus/backend/internal/domain"
	"netplus/backend/internal/store"
)

// Estas pruebas necesitan una base PostgreSQL vacía y desechable (se borra su esquema):
//
//	TEST_DATABASE_URL=postgres://netplus:netplus_dev@localhost:5432/netplus_test?sslmode=disable go test ./...
type env struct {
	t    *testing.T
	srv  *httptest.Server
	pool interface{ Close() }
}

const (
	adminEmail     = "admin@nettplus.local"
	adminPassword  = "NettplusDemo2026!"
	viewerEmail    = "viewer@nettplus.local"
	viewerPassword = "ConsultaDemo2026!"
)

func start(t *testing.T, reset bool) *env {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL no está definida")
	}
	ctx := context.Background()
	pool, err := db.Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	if reset {
		if _, err := pool.Exec(ctx, `DROP SCHEMA public CASCADE; CREATE SCHEMA public;`); err != nil {
			t.Fatal(err)
		}
	}
	if err := db.Migrate(ctx, pool); err != nil {
		t.Fatal(err)
	}
	st := store.New(pool)
	if err := st.Init(ctx, false); err != nil {
		t.Fatal(err)
	}
	hash := func(p string) string {
		h, err := auth.Hash(p)
		if err != nil {
			t.Fatal(err)
		}
		return h
	}
	if err := st.SeedUsers(ctx, []store.NewAccount{
		{ID: "admin-local", Name: "Administración Nettplus", Email: adminEmail, Role: domain.RoleAdmin, Active: true, PasswordHash: hash(adminPassword)},
		{ID: "viewer-local", Name: "Consulta de asistencia", Email: viewerEmail, Role: domain.RoleViewer, Active: true, PasswordHash: hash(viewerPassword)},
	}); err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(api.New(st, api.Config{
		Mode: "test", SessionTTL: time.Hour, LoginMaxFails: 5, LoginFailWindow: time.Minute,
	}).Handler())
	t.Cleanup(func() { srv.Close(); pool.Close() })
	return &env{t: t, srv: srv}
}

type reply struct {
	status int
	header http.Header
	body   map[string]any
}

func (e *env) call(method, path string, body any, cookie string, origin ...string) reply {
	e.t.Helper()
	var reader io.Reader
	if body != nil {
		raw, _ := json.Marshal(body)
		reader = bytes.NewReader(raw)
	}
	req, _ := http.NewRequest(method, e.srv.URL+"/api"+path, reader)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if cookie != "" {
		req.Header.Set("Cookie", cookie)
	}
	req.Header.Set("Origin", "http://localhost:5173")
	if len(origin) > 0 {
		req.Header.Set("Origin", origin[0])
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		e.t.Fatal(err)
	}
	defer res.Body.Close()
	out := reply{status: res.StatusCode, header: res.Header}
	_ = json.NewDecoder(res.Body).Decode(&out.body)
	return out
}

func (e *env) login(email, password string) string {
	e.t.Helper()
	r := e.call("POST", "/auth/login", map[string]string{"email": email, "password": password}, "")
	if r.status != 200 {
		e.t.Fatalf("login %s: %d %v", email, r.status, r.body)
	}
	set := r.header.Get("Set-Cookie")
	if !strings.Contains(set, "HttpOnly") {
		e.t.Fatalf("la cookie debe ser HttpOnly: %s", set)
	}
	return strings.SplitN(set, ";", 2)[0]
}

func (e *env) data(cookie string) map[string]any {
	e.t.Helper()
	r := e.call("GET", "/data", nil, cookie)
	if r.status != 200 {
		e.t.Fatalf("/data: %d %v", r.status, r.body)
	}
	return r.body
}

func list(m map[string]any, key string) []any { return m[key].([]any) }

func revision(m map[string]any) float64 { return m["revision"].(float64) }

func attendanceWorkbook(t *testing.T) string {
	t.Helper()
	f := excelize.NewFile()
	s := f.GetSheetName(0)
	_ = f.SetSheetName(s, "20261019")
	rows := [][]any{
		{"Reporte de Marcaciones"},
		{"Id del Empleado", "Nombres", "Departamento", "Fecha", "Hora", "Tipo de Marcación", "Tipo"},
		{"T-01", "Persona de Prueba", "Área de prueba", "12-10-2026", "07:58", "Entrada", "Dato que no se almacena"},
		{"T-01", "Persona de Prueba", "Área de prueba", "12-10-2026", "12:02", "Salida", "Dato que no se almacena"},
	}
	for i, r := range rows {
		cell, _ := excelize.CoordinatesToCellName(1, i+1)
		_ = f.SetSheetRow("20261019", cell, &r)
	}
	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		t.Fatal(err)
	}
	return base64.StdEncoding.EncodeToString(buf.Bytes())
}

var attendanceMap = map[string]int{
	"code": 0, "name": 1, "department": 2, "date": 3, "entry": -1, "exit": -1,
	"datetime": -1, "time": 4, "kind": 5, "status": -1, "activeFrom": -1, "activeTo": -1,
}

func TestAPI(t *testing.T) {
	e := start(t, true)
	admin := e.login(adminEmail, adminPassword)
	viewer := e.login(viewerEmail, viewerPassword)

	t.Run("autenticación", func(t *testing.T) {
		if r := e.call("POST", "/auth/login", map[string]string{"email": adminEmail, "password": "incorrecta"}, ""); r.status != 401 {
			t.Errorf("contraseña incorrecta: %d", r.status)
		}
		if r := e.call("GET", "/data", nil, ""); r.status != 401 {
			t.Errorf("sin sesión: %d", r.status)
		}
		if r := e.call("GET", "/health", nil, ""); r.status != 200 || r.body["service"] != "nettplus-api" || r.body["database"] != "ok" {
			t.Errorf("health: %d %v", r.status, r.body)
		}
		r := e.call("GET", "/session", nil, admin)
		if r.status != 200 || r.body["user"].(map[string]any)["role"] != "admin" {
			t.Errorf("session: %d %v", r.status, r.body)
		}
	})

	t.Run("el viewer no puede modificar y solo ve sus datos", func(t *testing.T) {
		data := e.data(viewer)
		if len(list(data, "audits")) != 0 || len(list(data, "users")) != 1 || list(data, "users")[0].(map[string]any)["role"] != "viewer" {
			t.Errorf("el viewer ve datos administrativos: %v", data)
		}
		for _, route := range []struct{ method, path string }{{"POST", "/imports"}, {"PUT", "/rules"}, {"POST", "/users"}, {"POST", "/reset"}} {
			if r := e.call(route.method, route.path, map[string]any{"revision": data["revision"]}, viewer); r.status != 403 {
				t.Errorf("%s %s: %d", route.method, route.path, r.status)
			}
		}
		if r := e.call("POST", "/reset", map[string]any{"revision": data["revision"], "mode": "clear"}, admin, "https://otro.example"); r.status != 403 {
			t.Errorf("origen ajeno: %d", r.status)
		}
	})

	t.Run("importa marcaciones, valida en el servidor y evita duplicados", func(t *testing.T) {
		payload := func(rev any) map[string]any {
			return map[string]any{"filename": "prueba.xlsx", "base64": attendanceWorkbook(t), "sheetIndex": 0, "header": 1,
				"kind": "attendance", "map": attendanceMap, "revision": rev}
		}
		r := e.call("POST", "/imports", payload(e.data(admin)["revision"]), admin)
		if r.status != 200 {
			t.Fatalf("importación: %d %v", r.status, r.body)
		}
		punches := list(r.body, "punches")
		if len(punches) != 2 || punches[0].(map[string]any)["kind"] != "entrada" || punches[1].(map[string]any)["kind"] != "salida" {
			t.Fatalf("marcaciones inesperadas: %v", punches)
		}
		log := list(r.body, "imports")[0].(map[string]any)
		if log["user"] != "Administración Nettplus" {
			t.Errorf("usuario del historial: %v", log["user"])
		}
		r = e.call("POST", "/imports", payload(r.body["revision"]), admin)
		log = list(r.body, "imports")[0].(map[string]any)
		if r.status != 200 || len(list(r.body, "punches")) != 2 || log["duplicates"] != 2.0 || log["valid"] != 0.0 {
			t.Errorf("la recarga debe marcar duplicados: %d %v", r.status, log)
		}
		// archivos inválidos
		bad := payload(r.body["revision"])
		bad["base64"] = base64.StdEncoding.EncodeToString([]byte("no es un excel"))
		if r := e.call("POST", "/imports", bad, admin); r.status != 400 {
			t.Errorf("archivo inválido: %d", r.status)
		}
		bad = payload(r.body["revision"])
		bad["header"] = 50
		if r := e.call("POST", "/imports", bad, admin); r.status != 400 {
			t.Errorf("fila de encabezados inválida: %d", r.status)
		}
	})

	t.Run("revisión obsoleta devuelve 409 y conserva la auditoría", func(t *testing.T) {
		data := e.data(admin)
		rules := map[string]any{"enabled": false, "start": "09:00", "tolerance": 5, "weekdays": []int{1, 2, 3}, "maxFileMB": 20}
		if r := e.call("PUT", "/rules", map[string]any{"rules": rules, "revision": data["revision"]}, admin); r.status != 200 {
			t.Fatalf("reglas: %d %v", r.status, r.body)
		}
		if r := e.call("POST", "/reset", map[string]any{"mode": "clear", "revision": data["revision"]}, admin); r.status != 409 {
			t.Errorf("revisión obsoleta: %d", r.status)
		}
		if r := e.call("POST", "/reset", map[string]any{"mode": "clear"}, admin); r.status != 409 {
			t.Errorf("sin revisión: %d", r.status)
		}
		updated := e.data(admin)
		found := false
		for _, a := range list(updated, "audits") {
			if a.(map[string]any)["action"] == "Configuración de reglas" {
				found = true
			}
		}
		if !found || len(list(updated, "punches")) != 2 || updated["rules"].(map[string]any)["start"] != "09:00" {
			t.Errorf("estado inesperado: found=%v", found)
		}
		bad := map[string]any{"enabled": true, "start": "25:00", "tolerance": 5, "weekdays": []int{1}, "maxFileMB": 20}
		if r := e.call("PUT", "/rules", map[string]any{"rules": bad, "revision": updated["revision"]}, admin); r.status != 400 {
			t.Errorf("reglas inválidas: %d", r.status)
		}
	})

	t.Run("cuentas: alta, contraseña, desactivación y sesiones", func(t *testing.T) {
		data := e.data(admin)
		newUser := map[string]any{"name": "Consulta Prueba", "email": "consulta@prueba.example", "role": "viewer", "active": true}
		r := e.call("POST", "/users", map[string]any{"revision": data["revision"], "user": newUser, "password": "PruebaAcceso2026!"}, admin)
		if r.status != 200 {
			t.Fatalf("alta: %d %v", r.status, r.body)
		}
		raw, _ := json.Marshal(r.body["users"])
		if strings.Contains(string(raw), "PruebaAcceso2026") || strings.Contains(string(raw), "argon2") {
			t.Fatal("la respuesta no debe incluir contraseñas ni hashes")
		}
		var account map[string]any
		for _, u := range list(r.body, "users") {
			if u.(map[string]any)["email"] == "consulta@prueba.example" {
				account = u.(map[string]any)
			}
		}
		cookie := e.login("CONSULTA@prueba.example", "PruebaAcceso2026!")
		// correo repetido, contraseña corta, usuario inexistente
		dup := map[string]any{"name": "Otro", "email": "Consulta@Prueba.example", "role": "viewer", "active": true}
		if r := e.call("POST", "/users", map[string]any{"revision": e.data(admin)["revision"], "user": dup, "password": "OtraClave2026!!"}, admin); r.status != 409 {
			t.Errorf("correo repetido: %d", r.status)
		}
		if r := e.call("POST", "/users", map[string]any{"revision": e.data(admin)["revision"], "user": newUser, "password": "corta"}, admin); r.status != 400 {
			t.Errorf("contraseña corta: %d", r.status)
		}
		ghost := map[string]any{"id": "no-existe", "name": "X", "email": "x@x.example", "role": "viewer", "active": true}
		if r := e.call("POST", "/users", map[string]any{"revision": e.data(admin)["revision"], "user": ghost}, admin); r.status != 404 {
			t.Errorf("usuario inexistente: %d", r.status)
		}
		// el administrador no puede quitarse el rol
		self := map[string]any{"id": "admin-local", "name": "Administración Nettplus", "email": adminEmail, "role": "viewer", "active": true}
		if r := e.call("POST", "/users", map[string]any{"revision": e.data(admin)["revision"], "user": self}, admin); r.status != 400 {
			t.Errorf("autodegradación: %d", r.status)
		}
		// desactivar revoca la sesión
		account["active"] = false
		if r := e.call("POST", "/users", map[string]any{"revision": e.data(admin)["revision"], "user": account}, admin); r.status != 200 {
			t.Fatalf("desactivar: %d %v", r.status, r.body)
		}
		if r := e.call("GET", "/data", nil, cookie); r.status != 401 {
			t.Errorf("la sesión de la cuenta desactivada sigue activa: %d", r.status)
		}
		if r := e.call("POST", "/auth/login", map[string]string{"email": "consulta@prueba.example", "password": "PruebaAcceso2026!"}, ""); r.status != 401 {
			t.Errorf("login de cuenta desactivada: %d", r.status)
		}
	})

	t.Run("permisos y horas informadas", func(t *testing.T) {
		f := excelize.NewFile()
		s := f.GetSheetName(0)
		_ = f.SetSheetRow(s, "A1", &[]any{"ID del Empleado", "Nombres", "Apellidos", "Departamento", "Hora Entrada", "Hora Salida", "Código de pago", "Estado de aprobación"})
		_ = f.SetSheetRow(s, "A2", &[]any{"P-01", "Persona", "Ejemplo", "Pruebas", "2026-07-06 08:00:00", "2026-07-09 18:00:00", "Permiso registrado", "Aprobado"})
		_ = f.SetSheetRow(s, "A3", &[]any{"P-02", "Otra", "Persona", "Pruebas", "2026-07-10 18:00:00", "2026-07-10 08:00:00", "Personal", "Aprobado"})
		var buf bytes.Buffer
		_ = f.Write(&buf)
		payload := func(rev any) map[string]any {
			return map[string]any{"filename": "permisos.xlsx", "base64": base64.StdEncoding.EncodeToString(buf.Bytes()),
				"sheetIndex": 0, "header": 0, "kind": "permits", "map": attendanceMap, "revision": rev}
		}
		before := len(list(e.data(admin), "employees"))
		r := e.call("POST", "/imports", payload(e.data(admin)["revision"]), admin)
		if r.status != 200 || len(list(r.body, "permits")) != 1 || len(list(r.body, "employees")) != before {
			t.Fatalf("permisos: %d %v", r.status, r.body)
		}
		log := list(r.body, "imports")[0].(map[string]any)
		if log["kind"] != "permits" || log["invalid"] != 1.0 {
			t.Errorf("historial de permisos: %v", log)
		}
		r = e.call("POST", "/imports", payload(r.body["revision"]), admin)
		if r.status != 200 || len(list(r.body, "permits")) != 1 {
			t.Errorf("el permiso repetido no debe duplicarse: %d", r.status)
		}
	})

	t.Run("reinicio con datos de demostración y limpieza", func(t *testing.T) {
		r := e.call("POST", "/reset", map[string]any{"mode": "seed", "revision": e.data(admin)["revision"]}, admin)
		if r.status != 200 || r.body["dataset"] != "demo" || len(list(r.body, "employees")) != 24 || len(list(r.body, "permits")) != 3 ||
			len(list(r.body, "sourceHours")) != 8 || len(list(r.body, "punches")) < 1000 {
			t.Fatalf("demo: %d dataset=%v empleados=%d marcaciones=%d", r.status, r.body["dataset"], len(list(r.body, "employees")), len(list(r.body, "punches")))
		}
		if len(list(r.body, "audits")) < 3 || len(list(r.body, "users")) < 2 {
			t.Error("el reinicio debe conservar auditoría y cuentas")
		}
		r = e.call("POST", "/reset", map[string]any{"mode": "clear", "revision": r.body["revision"]}, admin)
		if r.status != 200 || r.body["dataset"] != "empty" || len(list(r.body, "punches")) != 0 || len(list(r.body, "imports")) != 0 {
			t.Errorf("limpieza: %d", r.status)
		}
		if r := e.call("POST", "/reset", map[string]any{"mode": "otra", "revision": r.body["revision"]}, admin); r.status != 400 {
			t.Errorf("modo inválido: %d", r.status)
		}
	})

	t.Run("los datos y las cuentas sobreviven a un reinicio y logout revoca la sesión", func(t *testing.T) {
		again := start(t, false)
		if len(list(again.data(admin), "users")) < 2 {
			// la sesión se creó en otro servidor httptest pero comparte base
			t.Error("las cuentas deben persistir")
		}
		if r := again.call("POST", "/auth/logout", nil, viewer); r.status != 200 {
			t.Errorf("logout: %d", r.status)
		}
		if r := again.call("GET", "/data", nil, viewer); r.status != 401 {
			t.Errorf("tras logout: %d", r.status)
		}
	})

	t.Run("bloqueo tras demasiados intentos fallidos", func(t *testing.T) {
		var last int
		for i := 0; i < 7; i++ {
			last = e.call("POST", "/auth/login", map[string]string{"email": "nadie@nettplus.local", "password": "x"}, "").status
		}
		if last != 429 {
			t.Errorf("esperaba 429, hubo %d", last)
		}
	})

	t.Run("los intentos fallidos se registran en auditoría sin cambiar la revisión", func(t *testing.T) {
		// Obtener revisión inicial
		initialData := e.data(admin)
		initialRevision := revision(initialData)

		// Hacer un intento fallido con una contraseña única que no aparezca en "Credenciales incorrectas"
		uniquePassword := "ClaveSecreta12345!"
		e.call("POST", "/auth/login", map[string]string{"email": "inexistente@nettplus.local", "password": uniquePassword}, "")

		// Verificar que la revisión no cambió
		dataAfterFail := e.data(admin)
		if revision(dataAfterFail) != initialRevision {
			t.Errorf("la revisión no debe cambiar tras un intento fallido: antes %.0f, después %.0f", initialRevision, revision(dataAfterFail))
		}

		// Verificar que el intento fallido se registró en auditoría
		audits := list(dataAfterFail, "audits")
		found := false
		for _, a := range audits {
			audit := a.(map[string]any)
			if audit["action"].(string) == "Intento fallido de inicio de sesión" {
				found = true
				// Verificar que la contraseña única no aparece en ningún lugar
				detail := audit["detail"].(string)
				user := audit["user"].(string)
				if strings.Contains(detail, uniquePassword) || strings.Contains(user, uniquePassword) {
					t.Errorf("la contraseña no debe aparecer en el evento de auditoría: %s", uniquePassword)
				}
				// Verificar que el usuario se identifica correctamente
				if !strings.Contains(user, "inexistente@nettplus.local") {
					t.Errorf("el usuario debe identificar el correo intentado: %s", user)
				}
				break
			}
		}
		if !found {
			t.Error("el intento fallido debe registrarse en auditoría")
		}
	})

	t.Run("el bloqueo se registra una sola vez, no por cada solicitud bloqueada", func(t *testing.T) {
		// Usar un correo diferente para esta prueba
		testEmail := "bloqueo@nettplus.local"

		// Hacer 5 intentos fallidos (el límite es 5)
		for i := 0; i < 5; i++ {
			e.call("POST", "/auth/login", map[string]string{"email": testEmail, "password": "incorrecta"}, "")
		}

		// Hacer 2 intentos más (ya están bloqueados)
		e.call("POST", "/auth/login", map[string]string{"email": testEmail, "password": "incorrecta"}, "")
		e.call("POST", "/auth/login", map[string]string{"email": testEmail, "password": "incorrecta"}, "")

		// Verificar que solo hay un evento de bloqueo asociado a este correo
		data := e.data(admin)
		audits := list(data, "audits")
		blockCount := 0
		for _, a := range audits {
			audit := a.(map[string]any)
			if audit["action"].(string) == "Bloqueo por intentos fallidos" {
				user := audit["user"].(string)
				// Contar solo eventos asociados al correo de esta prueba
				if strings.Contains(user, testEmail) {
					blockCount++
				}
			}
		}
		if blockCount != 1 {
			t.Errorf("debe haber exactamente un evento de bloqueo para %s, hubo %d", testEmail, blockCount)
		}
	})
}

// La entrada inválida debe rechazarse antes de consultar cuentas o crear sesiones.
func TestDocumentUpdatesOriginalsAndBackup(t *testing.T) {
	e := start(t, true)
	admin := e.login(adminEmail, adminPassword)
	viewer := e.login(viewerEmail, viewerPassword)
	book := func(rows [][]any) []byte {
		f := excelize.NewFile()
		defer f.Close()
		for i, row := range rows {
			cell, _ := excelize.CoordinatesToCellName(1, i+1)
			if err := f.SetSheetRow("Sheet1", cell, &row); err != nil {
				t.Fatal(err)
			}
		}
		out, err := f.WriteToBuffer()
		if err != nil {
			t.Fatal(err)
		}
		return out.Bytes()
	}
	upload := func(kind string, body []byte) reply {
		return e.call("POST", "/imports", map[string]any{"revision": revision(e.data(admin)), "filename": kind + ".xlsx", "base64": base64.StdEncoding.EncodeToString(body), "sheetIndex": 0, "header": 0, "kind": kind, "month": "2026-10"}, admin)
	}
	hours := func(extra string) []byte {
		return book([][]any{{"ID", "Nombres", "Departamento", "Horas Suplementarias", "Horas Extras", "Horas Nocturnas"}, {"0001", "Persona Prueba", "Pruebas", "01:00", extra, "00:00"}})
	}
	first := upload("hours", hours("10:00"))
	if first.status != 200 {
		t.Fatalf("alta horas: %+v", first)
	}
	id := list(first.body, "sourceHours")[0].(map[string]any)["id"]
	original := hours("12:00")
	updated := upload("hours", original)
	if updated.status != 200 || len(list(updated.body, "sourceHours")) != 1 {
		t.Fatalf("actualización: %+v", updated)
	}
	row := list(updated.body, "sourceHours")[0].(map[string]any)
	if row["id"] != id || row["extra"] != 720.0 {
		t.Fatalf("horas vigentes: %v", row)
	}
	log := list(updated.body, "imports")[0].(map[string]any)
	if log["updated"] != 1.0 || log["hasOriginal"] != true {
		t.Fatalf("historial: %v", log)
	}
	importID := log["id"].(string)
	duplicate := upload("hours", original)
	if duplicate.status != 200 || list(duplicate.body, "imports")[0].(map[string]any)["duplicates"] != 1.0 {
		t.Fatalf("duplicado: %+v", duplicate)
	}
	permits := func(approval string) []byte {
		return book([][]any{{"ID", "Nombres", "Departamento", "Hora Entrada", "Hora Salida", "Código de pago", "Estado de aprobación"}, {"0001", "Persona Prueba", "Pruebas", "2026-10-01 08:00:00", "2026-10-01 10:00:00", "Personal", approval}})
	}
	if r := upload("permits", permits("Rechazado")); r.status != 200 {
		t.Fatalf("permiso: %+v", r)
	}
	if r := upload("permits", permits("Aprobado")); r.status != 200 || len(list(r.body, "permits")) != 1 || list(r.body, "permits")[0].(map[string]any)["approval"] != "Aprobado" {
		t.Fatalf("actualización permiso: %+v", r)
	}
	for _, cookie := range []string{"", viewer} {
		if r := e.call("GET", "/imports/"+importID+"/file", nil, cookie); r.status != 401 && r.status != 403 {
			t.Fatalf("descarga restringida: %d", r.status)
		}
	}
	download := func() {
		req, _ := http.NewRequest("GET", e.srv.URL+"/api/imports/"+importID+"/file", nil)
		req.Header.Set("Cookie", admin)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		body, _ := io.ReadAll(res.Body)
		if res.StatusCode != 200 || !bytes.Equal(body, original) || !strings.Contains(res.Header.Get("Content-Disposition"), "hours.xlsx") {
			t.Fatalf("original alterado: %d", res.StatusCode)
		}
	}
	download()
	backup := e.call("GET", "/backup", nil, admin)
	if backup.status != 200 || backup.body["format"] != "nettplus-attendance-v1" {
		t.Fatalf("respaldo: %+v", backup)
	}
	data := backup.body["data"].(map[string]any)
	if len(list(data, "users")) != 0 || len(list(data, "audits")) != 0 || len(list(backup.body, "versions")) != 2 {
		t.Fatal("el respaldo debe conservar versiones y excluir cuentas")
	}
	for _, cookie := range []string{"", viewer} {
		if r := e.call("GET", "/backup", nil, cookie); r.status != 401 && r.status != 403 {
			t.Fatalf("respaldo restringido: %d", r.status)
		}
	}
	before := e.data(admin)
	if r := e.call("POST", "/backup/restore", map[string]any{"revision": revision(before), "backup": backup.body}, viewer); r.status != 403 {
		t.Fatalf("viewer restaura: %d", r.status)
	}
	if r := e.call("POST", "/backup/restore", map[string]any{"revision": revision(before) - 1, "backup": backup.body}, admin); r.status != 409 {
		t.Fatalf("revisión obsoleta: %d", r.status)
	}
	raw, _ := json.Marshal(backup.body)
	var bad map[string]any
	_ = json.Unmarshal(raw, &bad)
	bad["data"].(map[string]any)["dataset"] = "invalido"
	if r := e.call("POST", "/backup/restore", map[string]any{"revision": revision(before), "backup": bad}, admin); r.status != 400 {
		t.Fatalf("respaldo inválido: %d", r.status)
	}
	if revision(e.data(admin)) != revision(before) {
		t.Fatal("un rechazo no debe cambiar los datos")
	}
	if r := e.call("POST", "/reset", map[string]any{"revision": revision(before), "mode": "clear"}, admin); r.status != 200 {
		t.Fatalf("limpiar QA: %+v", r)
	}
	restored := e.call("POST", "/backup/restore", map[string]any{"revision": revision(e.data(admin)), "backup": backup.body}, admin)
	if restored.status != 200 || len(list(restored.body, "sourceHours")) != 1 || len(list(restored.body, "permits")) != 1 || len(list(restored.body, "users")) != 2 {
		t.Fatalf("restauración: %+v", restored)
	}
	download()
	if r := e.call("GET", "/session", nil, viewer); r.status != 200 {
		t.Fatal("la restauración debe conservar las sesiones")
	}
}

func TestDatabaseSchemaIsolation(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL no está definida")
	}
	ctx := context.Background()
	base, err := db.Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer base.Close()
	const schema = "nettplus_schema_qa_f51d"
	t.Setenv("DB_SCHEMA", schema)
	scoped, err := db.Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		scoped.Close()
		if _, err := base.Exec(ctx, `DROP SCHEMA nettplus_schema_qa_f51d CASCADE`); err != nil {
			t.Error(err)
		}
	}()
	if err := db.Migrate(ctx, scoped); err != nil {
		t.Fatal(err)
	}
	if err := store.New(scoped).Init(ctx, false); err != nil {
		t.Fatal(err)
	}
	var actual string
	if err := scoped.QueryRow(ctx, `SELECT current_schema()`).Scan(&actual); err != nil || actual != schema {
		t.Fatalf("esquema: %s %v", actual, err)
	}
	var count int
	if err := scoped.QueryRow(ctx, `SELECT count(*) FROM users`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("cuentas de otro esquema: %d %v", count, err)
	}
	// Reabrir un esquema ya existente utiliza la misma configuración persistida.
	reopened, err := db.Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	if err := db.Migrate(ctx, reopened); err != nil {
		t.Fatal(err)
	}
}

func TestExportAuditPermissionsAndRevision(t *testing.T) {
	e := start(t, true)
	admin := e.login(adminEmail, adminPassword)
	viewer := e.login(viewerEmail, viewerPassword)
	before := e.data(admin)
	request := map[string]string{"report": "diario", "format": "xlsx", "from": "2026-10-01", "to": "2026-10-31", "department": "QA"}
	if r := e.call("POST", "/exports", request, ""); r.status != 401 {
		t.Fatalf("anónimo: %d", r.status)
	}
	if r := e.call("POST", "/exports", request, viewer); r.status != 200 {
		t.Fatalf("consulta: %+v", r)
	}
	request["report"] = "auditoria"
	if r := e.call("POST", "/exports", request, viewer); r.status != 403 {
		t.Fatalf("auditoría viewer: %d", r.status)
	}
	if r := e.call("POST", "/exports", request, admin); r.status != 200 {
		t.Fatalf("auditoría admin: %+v", r)
	}
	request["from"] = "2026-11-01"
	if r := e.call("POST", "/exports", request, admin); r.status != 400 {
		t.Fatalf("rango: %d", r.status)
	}
	after := e.data(admin)
	if revision(after) != revision(before) {
		t.Fatal("exportar no debe cambiar la revisión de asistencia")
	}
	count := 0
	for _, row := range list(after, "audits") {
		if row.(map[string]any)["action"] == "Exportación de reporte" {
			count++
		}
	}
	if count != 2 {
		t.Fatalf("eventos de exportación: %d", count)
	}
}

func TestTutorialForNewAccountsOnly(t *testing.T) {
	e := start(t, true)
	ctx := context.Background()
	pool, err := db.Open(ctx, os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	// Simular una instalación real con cuentas previas a la migración 003.
	if _, err := pool.Exec(ctx, `ALTER TABLE users DROP COLUMN tutorial_pending;
		DELETE FROM schema_migrations WHERE name = '003_neus_tutorial.sql'`); err != nil {
		t.Fatal(err)
	}
	if err := db.Migrate(ctx, pool); err != nil {
		t.Fatal(err)
	}
	admin := e.login(adminEmail, adminPassword)
	viewer := e.login(viewerEmail, viewerPassword)
	for _, cookie := range []string{admin, viewer} {
		r := e.call("POST", "/tutorial/claim", nil, cookie)
		if r.status != 200 || r.body["show"] != false {
			t.Fatalf("cuenta previa: %+v", r)
		}
	}
	if r := e.call("POST", "/tutorial/claim", nil, ""); r.status != 401 {
		t.Fatalf("anónimo: %d", r.status)
	}
	if r := e.call("POST", "/tutorial/claim", nil, admin, "https://otro.example"); r.status != 403 {
		t.Fatalf("origen ajeno: %d", r.status)
	}
	for _, role := range []string{domain.RoleViewer, domain.RoleAdmin} {
		email := "nueva-" + role + "@nettplus.local"
		created := e.call("POST", "/users", map[string]any{
			"revision": revision(e.data(admin)), "password": "TutorialNuevo2026!",
			"user": map[string]any{"name": "Cuenta nueva " + role, "email": email, "role": role, "active": true},
		}, admin)
		if created.status != 200 {
			t.Fatalf("alta: %+v", created)
		}
		cookie := e.login(email, "TutorialNuevo2026!")
		before := revision(e.data(admin))
		var id string
		for _, row := range list(created.body, "users") {
			u := row.(map[string]any)
			if u["email"] == email {
				id = u["id"].(string)
			}
		}
		// El cuerpo no puede seleccionar ni consumir la bienvenida de otra cuenta.
		if r := e.call("POST", "/tutorial/claim", map[string]string{"userId": id}, admin); r.body["show"] != false {
			t.Fatalf("identidad ajena: %+v", r)
		}
		r := e.call("POST", "/tutorial/claim", nil, cookie)
		if r.status != 200 || r.body["show"] != true {
			t.Fatalf("bienvenida nueva %s: %+v", role, r)
		}
		if r := e.call("POST", "/tutorial/claim", nil, cookie); r.body["show"] != false {
			t.Fatalf("segunda visita: %+v", r)
		}
		if revision(e.data(admin)) != before {
			t.Fatal("el tutorial no debe cambiar la revisión de asistencia")
		}
		// Una segunda instancia del servidor debe conservar la marca de lectura.
		restarted := start(t, false)
		anotherSession := restarted.login(email, "TutorialNuevo2026!")
		if r := restarted.call("POST", "/tutorial/claim", nil, anotherSession); r.body["show"] != false {
			t.Fatalf("reinicio: %+v", r)
		}
		// Dos sesiones concurrentes solo pueden reclamar una bienvenida.
		if _, err := pool.Exec(ctx, `UPDATE users SET tutorial_pending = true WHERE id = $1`, id); err != nil {
			t.Fatal(err)
		}
		type outcome struct {
			show bool
			err  error
		}
		outcomes := make(chan outcome, 2)
		for i := 0; i < 2; i++ {
			go func() { show, err := store.New(pool).ClaimTutorial(ctx, id); outcomes <- outcome{show, err} }()
		}
		shown := 0
		for i := 0; i < 2; i++ {
			result := <-outcomes
			if result.err != nil {
				t.Fatal(result.err)
			}
			if result.show {
				shown++
			}
		}
		if shown != 1 {
			t.Fatalf("bienvenidas concurrentes: %d", shown)
		}
	}
}

func TestDeleteUsers(t *testing.T) {
	e := start(t, true)
	admin := e.login(adminEmail, adminPassword)
	viewer := e.login(viewerEmail, viewerPassword)
	hasUser := func(data map[string]any, id string) bool {
		for _, raw := range list(data, "users") {
			if raw.(map[string]any)["id"] == id {
				return true
			}
		}
		return false
	}
	// La eliminación de una cuenta no debe afectar asistencia ni importaciones.
	imported := e.call("POST", "/imports", map[string]any{
		"revision": revision(e.data(admin)), "filename": "conservar.xlsx", "base64": attendanceWorkbook(t),
		"sheetIndex": 0, "header": 1, "kind": "attendance", "map": attendanceMap,
	}, admin)
	if imported.status != 200 {
		t.Fatalf("preparar asistencia: %d %v", imported.status, imported.body)
	}
	for _, role := range []string{"admin", "viewer"} {
		t.Run(role, func(t *testing.T) {
			email, name := role+"-eliminar@prueba.example", "Cuenta a eliminar "+role
			created := e.call("POST", "/users", map[string]any{
				"revision": revision(e.data(admin)), "password": "EliminarPrueba2026!",
				"user": map[string]any{"name": name, "email": email, "role": role, "active": true},
			}, admin)
			if created.status != 200 {
				t.Fatalf("crear cuenta: %d %v", created.status, created.body)
			}
			id := ""
			for _, raw := range list(created.body, "users") {
				u := raw.(map[string]any)
				if u["email"] == email {
					id = u["id"].(string)
				}
			}
			if id == "" {
				t.Fatal("la cuenta no está en la respuesta")
			}
			victimSession := e.login(email, "EliminarPrueba2026!")
			before := e.data(admin)
			for _, check := range []struct {
				name, cookie, path, origin string
				rev                        any
				want                       int
			}{
				{"sin sesión", "", id, "http://localhost:5173", before["revision"], 401},
				{"viewer", viewer, id, "http://localhost:5173", before["revision"], 403},
				{"origen ajeno", admin, id, "https://otro.example", before["revision"], 403},
				{"sin revisión", admin, id, "http://localhost:5173", nil, 409},
				{"revisión obsoleta", admin, id, "http://localhost:5173", revision(before) - 1, 409},
				{"sesión propia", admin, "admin-local", "http://localhost:5173", before["revision"], 400},
				{"inexistente", admin, "no-existe", "http://localhost:5173", before["revision"], 404},
			} {
				r := e.call("DELETE", "/users/"+check.path, map[string]any{"revision": check.rev}, check.cookie, check.origin)
				if r.status != check.want {
					t.Fatalf("%s: %d %v", check.name, r.status, r.body)
				}
			}
			unchanged := e.data(admin)
			if !hasUser(unchanged, id) || revision(unchanged) != revision(before) {
				t.Fatal("un rechazo modificó los datos")
			}
			deleted := e.call("DELETE", "/users/"+id, map[string]any{"revision": before["revision"]}, admin)
			if deleted.status != 200 {
				t.Fatalf("eliminar: %d %v", deleted.status, deleted.body)
			}
			if hasUser(deleted.body, id) || !hasUser(deleted.body, "admin-local") {
				t.Fatal("cuentas incorrectas después de eliminar")
			}
			if revision(deleted.body) != revision(before)+1 {
				t.Fatal("revisión no actualizada")
			}
			if len(list(deleted.body, "punches")) != len(list(before, "punches")) || len(list(deleted.body, "imports")) != len(list(before, "imports")) {
				t.Fatal("se perdió asistencia o historial")
			}
			foundDelete, foundHistory := false, false
			for _, raw := range list(deleted.body, "audits") {
				a := raw.(map[string]any)
				if a["action"] == "Eliminación de usuario" && strings.Contains(a["detail"].(string), email) {
					foundDelete = true
				}
				if a["action"] == "Inicio de sesión" && a["user"] == name {
					foundHistory = true
				}
			}
			if !foundDelete || !foundHistory {
				t.Fatal("no se conservó la auditoría")
			}
			if r := e.call("GET", "/session", nil, victimSession); r.status != 401 {
				t.Fatalf("sesión eliminada todavía válida: %d", r.status)
			}
			if r := e.call("POST", "/auth/login", map[string]string{"email": email, "password": "EliminarPrueba2026!"}, ""); r.status != 401 {
				t.Fatalf("cuenta eliminada puede entrar: %d", r.status)
			}
			if r := e.call("DELETE", "/users/"+id, map[string]any{"revision": revision(e.data(admin))}, admin); r.status != 404 {
				t.Fatalf("segunda eliminación: %d", r.status)
			}
		})
	}
	if r := e.call("DELETE", "/users/admin-local", map[string]any{"revision": revision(e.data(admin))}, admin); r.status != 400 {
		t.Fatal("se pudo eliminar el único administrador activo")
	}
}

func TestLoginInvalidInput(t *testing.T) {
	for _, in := range []struct{ name, email, password string }{
		{"sin correo", "", "UnaClaveValida2026!"},
		{"correo inválido", "administrador", "UnaClaveValida2026!"},
		{"correo demasiado largo", strings.Repeat("x", 121) + "@ejemplo.com", "UnaClaveValida2026!"},
		{"sin contraseña", "persona@ejemplo.com", ""},
		{"contraseña demasiado larga", "persona@ejemplo.com", strings.Repeat("x", 129)},
	} {
		t.Run(in.name, func(t *testing.T) {
			payload, _ := json.Marshal(map[string]string{"email": in.email, "password": in.password})
			r := httptest.NewRequest(http.MethodPost, "/api/auth/login", bytes.NewReader(payload))
			r.Header.Set("Content-Type", "application/json")
			w := httptest.NewRecorder()
			api.New(nil, api.Config{}).Handler().ServeHTTP(w, r)
			if w.Code != http.StatusBadRequest {
				t.Fatalf("esperaba 400, recibió %d", w.Code)
			}
			if len(w.Result().Cookies()) != 0 {
				t.Fatal("una solicitud inválida no debe generar una cookie de sesión")
			}
		})
	}
}
