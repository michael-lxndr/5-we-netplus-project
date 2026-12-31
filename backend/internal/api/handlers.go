package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"netplus/backend/internal/auth"
	"netplus/backend/internal/domain"
	"netplus/backend/internal/excel"
	"netplus/backend/internal/ids"
	"netplus/backend/internal/store"
)

func (s *Server) handleBackup(w http.ResponseWriter, r *http.Request, user *domain.User) {
	b, err := s.st.Backup(r.Context())
	if err != nil {
		respondError(w, err)
		return
	}
	if err := s.st.AddAuditDirect(r.Context(), user.Name, "Respaldo de asistencia", "Exportación de datos, originales y versiones; sin contraseñas ni sesiones."); err != nil {
		respondError(w, err)
		return
	}
	w.Header().Set("Content-Disposition", `attachment; filename="nettplus-respaldo.json"`)
	writeJSON(w, http.StatusOK, b)
}

func validateBackup(b *store.Backup) error {
	bad := fail(http.StatusBadRequest, "El respaldo no es válido o contiene registros incompatibles.")
	if b == nil || b.Format != "nettplus-attendance-v1" || b.Data == nil || b.Data.Version != 1 {
		return bad
	}
	d := b.Data
	if d.Dataset != "empty" && d.Dataset != "demo" && d.Dataset != "mixed" && d.Dataset != "imported" {
		return bad
	}
	if len(d.Punches) > 100000 || len(d.Employees) > 100000 || len(d.Imports) > 100000 || len(d.Permits) > 100000 || len(d.SourceHours) > 100000 {
		return bad
	}
	raw, _ := json.Marshal(map[string]any{"rules": d.Rules})
	var rules rulesRequest
	if json.Unmarshal(raw, &rules) != nil {
		return bad
	}
	if _, err := parseRules(&rules); err != nil {
		return bad
	}
	imports := map[string]bool{}
	employees := map[string]bool{}
	for _, l := range d.Imports {
		if l.ID == "" || imports[l.ID] || l.At.IsZero() || l.Rows < 0 || l.Warnings < 0 || l.Valid < 0 || l.Updated < 0 || l.Updated > l.Valid || l.Invalid < 0 || l.Duplicates < 0 || utf8.RuneCountInString(l.File) > 255 || l.Kind != "" && l.Kind != "permits" && l.Kind != "hours" {
			return bad
		}
		imports[l.ID] = true
	}
	date := func(v string) bool { _, err := time.Parse("2006-01-02", v); return err == nil }
	for _, e := range d.Employees {
		if e.ID == "" || employees[e.ID] || e.Name == "" || e.Status != "Activo" && e.Status != "Inactivo" {
			return bad
		}
		employees[e.ID] = true
		if e.ActiveFrom != "" && !date(e.ActiveFrom) || e.ActiveTo != "" && !date(e.ActiveTo) || e.ActiveFrom != "" && e.ActiveTo != "" && e.ActiveTo < e.ActiveFrom {
			return bad
		}
	}
	clock := func(v string) bool { _, err := time.Parse("15:04:05", v); return err == nil }
	ids := map[string]bool{}
	keys := map[string]bool{}
	for _, p := range d.Punches {
		key := domain.PunchKey(p.EmployeeID, p.Date, p.Time, p.Kind)
		if p.ID == "" || ids[p.ID] || keys[key] || !employees[p.EmployeeID] || !imports[p.ImportID] || !date(p.Date) || !clock(p.Time) || p.SourceRow < 1 || p.Kind != domain.KindEntry && p.Kind != domain.KindExit && p.Kind != domain.KindUnassigned {
			return bad
		}
		ids[p.ID], keys[key] = true, true
	}
	ids, keys = map[string]bool{}, map[string]bool{}
	for _, p := range d.Permits {
		key := p.EmployeeID + "|" + p.From + "|" + p.To + "|" + excel.Normalize(p.Category)
		if p.ID == "" || ids[p.ID] || keys[key] || p.EmployeeID == "" || p.Name == "" || p.SourceRow < 1 || !imports[p.ImportID] || len(p.From) != 19 || len(p.To) != 19 || p.From[10] != 'T' || p.To[10] != 'T' || !date(p.From[:10]) || !date(p.To[:10]) || !clock(p.From[11:]) || !clock(p.To[11:]) || p.To <= p.From {
			return bad
		}
		ids[p.ID], keys[key] = true, true
	}
	ids, keys = map[string]bool{}, map[string]bool{}
	for _, h := range d.SourceHours {
		key := h.EmployeeID + "|" + h.Month
		if h.ID == "" || ids[h.ID] || keys[key] || h.EmployeeID == "" || h.Name == "" || h.SourceRow < 1 || !imports[h.ImportID] || len(h.Month) != 7 || !date(h.Month+"-01") {
			return bad
		}
		ids[h.ID], keys[key] = true, true
		for _, v := range []*int{h.Extra, h.Night, h.Supplemental} {
			if v != nil && (*v < 0 || *v > 527040) {
				return bad
			}
		}
	}
	sources := map[string]bool{}
	for _, v := range b.Sources {
		if !imports[v.ImportID] || sources[v.ImportID] || len(v.Content) < 2 || string(v.Content[:2]) != "PK" {
			return bad
		}
		sources[v.ImportID] = true
	}
	for _, l := range d.Imports {
		if l.HasOriginal && !sources[l.ID] {
			return bad
		}
	}
	for _, v := range b.Versions {
		if v.Kind != "permits" && v.Kind != "hours" || !json.Valid(v.Snapshot) {
			return bad
		}
	}
	return nil
}

func (s *Server) handleRestore(w http.ResponseWriter, r *http.Request, user *domain.User) {
	var in struct {
		Revision *int64        `json:"revision"`
		Backup   *store.Backup `json:"backup"`
	}
	if err := decodeBody(w, r, 64<<20, &in); err != nil {
		respondError(w, err)
		return
	}
	if err := validateBackup(in.Backup); err != nil {
		respondError(w, err)
		return
	}
	err := s.mutate(r, in.Revision, func(tx txn) error { return store.RestoreBackup(r.Context(), tx, user.Name, in.Backup) })
	if err != nil {
		respondError(w, err)
		return
	}
	s.sendData(w, r, user)
}

const maxJSONBody = 1 << 20

func (s *Server) handleExportEvent(w http.ResponseWriter, r *http.Request, user *domain.User) {
	var in struct {
		Report     string `json:"report"`
		Format     string `json:"format"`
		From       string `json:"from"`
		To         string `json:"to"`
		Department string `json:"department"`
	}
	if err := decodeBody(w, r, 4096, &in); err != nil {
		respondError(w, err)
		return
	}
	reports := map[string]bool{"diario": true, "mensual": true, "colaboradores": true, "permisos": true, "horas": true, "auditoria": true}
	if !reports[in.Report] || in.Format != "xlsx" && in.Format != "pdf" && in.Format != "csv" || len(in.Department) > 160 {
		writeError(w, 400, "Los criterios de exportación no son válidos.")
		return
	}
	if in.Report == "auditoria" && user.Role != domain.RoleAdmin {
		writeError(w, 403, "Solo el administrador puede exportar auditoría.")
		return
	}
	for _, v := range []string{in.From, in.To} {
		if v != "" {
			if _, err := time.Parse("2006-01-02", v); err != nil {
				writeError(w, 400, "Las fechas de exportación no son válidas.")
				return
			}
		}
	}
	if in.From != "" && in.To != "" && in.From > in.To {
		writeError(w, 400, "El rango de fechas no es válido.")
		return
	}
	if err := s.st.AddAuditDirect(r.Context(), user.Name, "Exportación de reporte", fmt.Sprintf("%s · %s · %s a %s · departamento %s. Descarga solicitada desde la interfaz.", in.Report, in.Format, in.From, in.To, in.Department)); err != nil {
		respondError(w, err)
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

var (
	reClock = regexp.MustCompile(`^([01]\d|2[0-3]):[0-5]\d$`)
	reEmail = regexp.MustCompile(`^[^\s@]+@[^\s@]+\.[^\s@]+$`)
)

type rulesRequest struct {
	Rules *struct {
		Enabled   *bool  `json:"enabled"`
		Start     string `json:"start"`
		Tolerance *int   `json:"tolerance"`
		Weekdays  []int  `json:"weekdays"`
		MaxFileMB *int   `json:"maxFileMB"`
	} `json:"rules"`
	Revision *int64 `json:"revision"`
}

func parseRules(in *rulesRequest) (domain.Rules, error) {
	bad := fail(http.StatusBadRequest, "Los parámetros de asistencia no son válidos.")
	r := in.Rules
	if r == nil || r.Enabled == nil || !reClock.MatchString(r.Start) || r.Tolerance == nil ||
		*r.Tolerance < 0 || *r.Tolerance > 120 || r.MaxFileMB == nil || *r.MaxFileMB < 1 || *r.MaxFileMB > 50 ||
		len(r.Weekdays) == 0 {
		return domain.Rules{}, bad
	}
	seen := map[int]bool{}
	for _, d := range r.Weekdays {
		if d < 0 || d > 6 || seen[d] {
			return domain.Rules{}, bad
		}
		seen[d] = true
	}
	return domain.Rules{Enabled: *r.Enabled, Start: r.Start, Tolerance: *r.Tolerance,
		Weekdays: r.Weekdays, MaxFileMB: *r.MaxFileMB}, nil
}

func (s *Server) handleRules(w http.ResponseWriter, r *http.Request, user *domain.User) {
	var in rulesRequest
	if err := decodeBody(w, r, maxJSONBody, &in); err != nil {
		respondError(w, err)
		return
	}
	rules, err := parseRules(&in)
	if err == nil {
		err = s.mutate(r, in.Revision, func(tx txn) error { return store.SetRules(r.Context(), tx, user.Name, rules) })
	}
	if err != nil {
		respondError(w, err)
		return
	}
	s.sendData(w, r, user)
}

func (s *Server) handleReset(w http.ResponseWriter, r *http.Request, user *domain.User) {
	var in struct {
		Mode     string `json:"mode"`
		Revision *int64 `json:"revision"`
	}
	if err := decodeBody(w, r, maxJSONBody, &in); err != nil {
		respondError(w, err)
		return
	}
	var err error
	if in.Mode != "seed" && in.Mode != "clear" {
		err = fail(http.StatusBadRequest, "Operación de datos no válida.")
	} else {
		err = s.mutate(r, in.Revision, func(tx txn) error { return store.ResetData(r.Context(), tx, user.Name, in.Mode) })
	}
	if err != nil {
		respondError(w, err)
		return
	}
	s.sendData(w, r, user)
}

type userRequest struct {
	User *struct {
		ID     string  `json:"id"`
		Name   *string `json:"name"`
		Email  *string `json:"email"`
		Role   *string `json:"role"`
		Active *bool   `json:"active"`
	} `json:"user"`
	Password string `json:"password"`
	Revision *int64 `json:"revision"`
}

func (s *Server) handleUsers(w http.ResponseWriter, r *http.Request, user *domain.User) {
	var in userRequest
	if err := decodeBody(w, r, maxJSONBody, &in); err != nil {
		respondError(w, err)
		return
	}
	if err := s.saveUser(r, in, user); err != nil {
		respondError(w, err)
		return
	}
	s.sendData(w, r, user)
}

func (s *Server) handleDeleteUser(w http.ResponseWriter, r *http.Request, user *domain.User) {
	var in struct {
		Revision *int64 `json:"revision"`
	}
	if err := decodeBody(w, r, maxJSONBody, &in); err != nil {
		respondError(w, err)
		return
	}
	err := s.mutate(r, in.Revision, func(tx txn) error {
		ctx := r.Context()
		// Releer el actor tras bloquear la revisión evita usar un permiso revocado
		// mientras esta solicitud esperaba una modificación de otra sesión.
		actor, err := store.UserByID(ctx, tx, user.ID)
		if err != nil {
			return err
		}
		if actor == nil || !actor.Active || actor.Role != domain.RoleAdmin {
			return fail(http.StatusForbidden, "Tu cuenta ya no tiene permiso para administrar usuarios.")
		}
		id := r.PathValue("id")
		if id == actor.ID {
			return fail(http.StatusBadRequest, "No puedes eliminar la cuenta de tu sesión actual.")
		}
		target, err := store.UserByID(ctx, tx, id)
		if err != nil {
			return err
		}
		if target == nil {
			return fail(http.StatusNotFound, "El usuario ya no está disponible.")
		}
		if err := store.DeleteUser(ctx, tx, id); err != nil {
			return err
		}
		return store.AddAudit(ctx, tx, actor.Name, "Eliminación de usuario", target.Name+" · "+target.Email+" · "+target.Role)
	})
	if err != nil {
		respondError(w, err)
		return
	}
	s.sendData(w, r, user)
}

func (s *Server) saveUser(r *http.Request, in userRequest, actor *domain.User) error {
	u := in.User
	if u == nil || u.Name == nil || strings.TrimSpace(*u.Name) == "" || utf8.RuneCountInString(*u.Name) > 80 ||
		u.Email == nil || !reEmail.MatchString(*u.Email) || len(*u.Email) > 120 ||
		u.Role == nil || (*u.Role != domain.RoleAdmin && *u.Role != domain.RoleViewer) || u.Active == nil {
		return fail(http.StatusBadRequest, "Revisa el nombre, correo y rol del usuario.")
	}
	passwordLen := utf8.RuneCountInString(in.Password)
	if in.Password != "" && (passwordLen < auth.MinPasswordLength || passwordLen > 128) {
		return fail(http.StatusBadRequest, "La contraseña debe tener entre 10 y 128 caracteres.")
	}
	var hash string
	if in.Password != "" {
		var err error
		if hash, err = auth.Hash(in.Password); err != nil {
			return err
		}
	}
	input := domain.User{
		ID: u.ID, Name: strings.TrimSpace(*u.Name), Email: strings.ToLower(strings.TrimSpace(*u.Email)),
		Role: *u.Role, Active: *u.Active,
	}

	return s.mutate(r, in.Revision, func(tx txn) error {
		ctx := r.Context()
		var existing *domain.User
		if input.ID != "" {
			var err error
			if existing, err = store.UserByID(ctx, tx, input.ID); err != nil {
				return err
			}
			if existing == nil {
				return fail(http.StatusNotFound, "El usuario ya no está disponible.")
			}
		}
		if existing == nil && in.Password == "" {
			return fail(http.StatusBadRequest, "La contraseña debe tener entre 10 y 128 caracteres.")
		}
		if existing != nil && existing.ID == actor.ID && (!input.Active || input.Role != domain.RoleAdmin) {
			return fail(http.StatusBadRequest, "No puedes desactivar ni quitar el rol de tu sesión actual.")
		}
		exceptID := ""
		if existing != nil {
			exceptID = existing.ID
		}
		if taken, err := store.EmailTaken(ctx, tx, input.Email, exceptID); err != nil {
			return err
		} else if taken {
			return store.ErrEmailTaken
		}
		if existing == nil {
			input.ID = ids.New()
		}
		if err := store.SaveUser(ctx, tx, input, hash, existing); err != nil {
			return err
		}
		action, state := "Alta de usuario", "activo"
		if existing != nil {
			action = "Edición de usuario"
		}
		if !input.Active {
			state = "inactivo"
		}
		return store.AddAudit(ctx, tx, actor.Name, action, input.Name+" · "+input.Role+" · "+state)
	})
}
