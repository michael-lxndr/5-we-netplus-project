package store

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"

	"github.com/jackc/pgx/v5"

	"netplus/backend/internal/domain"
	"netplus/backend/internal/excel"
	"netplus/backend/internal/ids"
)

func marshalIssues(issues []domain.ImportIssue) []byte {
	if issues == nil {
		issues = []domain.ImportIssue{}
	}
	b, _ := json.Marshal(issues)
	return b
}

func insertImport(ctx context.Context, tx pgx.Tx, l domain.ImportLog) error {
	_, err := tx.Exec(ctx, `INSERT INTO imports
		(id, kind, file, sheet, created_at, user_name, row_count, valid, duplicates, invalid, warnings, issues)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
		l.ID, nullable(l.Kind), l.File, l.Sheet, l.At, l.User, l.Rows, l.Valid, l.Duplicates, l.Invalid, l.Warnings,
		marshalIssues(l.Issues))
	return err
}

func copyPunches(ctx context.Context, tx pgx.Tx, punches []domain.Punch) error {
	if len(punches) == 0 {
		return nil
	}
	rows := make([][]any, len(punches))
	for i, p := range punches {
		rows[i] = []any{p.ID, p.EmployeeID, p.ImportID, p.Date, p.Time, p.Kind, p.SourceRow}
	}
	_, err := tx.CopyFrom(ctx, pgx.Identifier{"punches"},
		[]string{"id", "employee_id", "import_id", "punch_date", "punch_time", "kind", "source_row"}, pgx.CopyFromRows(rows))
	return err
}

func copyPermits(ctx context.Context, tx pgx.Tx, permits []domain.Permit) error {
	if len(permits) == 0 {
		return nil
	}
	rows := make([][]any, len(permits))
	for i, p := range permits {
		rows[i] = []any{p.ID, p.ImportID, p.EmployeeID, p.Name, p.Department, p.From, p.To, p.Category, p.Approval, p.SourceRow}
	}
	_, err := tx.CopyFrom(ctx, pgx.Identifier{"permits"},
		[]string{"id", "import_id", "employee_id", "name", "department", "starts_at", "ends_at", "category", "approval", "source_row"},
		pgx.CopyFromRows(rows))
	return err
}

func copyHours(ctx context.Context, tx pgx.Tx, hours []domain.SourceHours) error {
	if len(hours) == 0 {
		return nil
	}
	rows := make([][]any, len(hours))
	for i, h := range hours {
		rows[i] = []any{h.ID, h.ImportID, h.EmployeeID, h.Name, h.Department, h.Month, h.Supplemental, h.Extra, h.Night, h.SourceRow}
	}
	_, err := tx.CopyFrom(ctx, pgx.Identifier{"source_hours"},
		[]string{"id", "import_id", "employee_id", "name", "department", "month", "supplemental", "extra", "night", "source_row"},
		pgx.CopyFromRows(rows))
	return err
}

func upsertEmployees(ctx context.Context, tx pgx.Tx, employees []domain.Employee) error {
	for _, e := range employees {
		if _, err := tx.Exec(ctx, `INSERT INTO employees (id, name, department, status, active_from, active_to)
			VALUES ($1, $2, $3, $4, $5, $6)
			ON CONFLICT (id) DO UPDATE SET name = excluded.name, department = excluded.department,
				status = excluded.status, active_from = excluded.active_from, active_to = excluded.active_to`,
			e.ID, e.Name, e.Department, e.Status, nullable(e.ActiveFrom), nullable(e.ActiveTo)); err != nil {
			return err
		}
	}
	return nil
}

func insertSeed(ctx context.Context, tx pgx.Tx, s domain.Seed) error {
	if err := upsertEmployees(ctx, tx, s.Employees); err != nil {
		return err
	}
	// Se insertan del más antiguo al más reciente, como se guardarían al importarlos.
	for i := len(s.Imports) - 1; i >= 0; i-- {
		if err := insertImport(ctx, tx, s.Imports[i]); err != nil {
			return err
		}
	}
	if err := copyPunches(ctx, tx, s.Punches); err != nil {
		return err
	}
	if err := copyPermits(ctx, tx, s.Permits); err != nil {
		return err
	}
	return copyHours(ctx, tx, s.SourceHours)
}

// LoadExisting lee lo necesario para validar un archivo contra los datos guardados.
func LoadExisting(ctx context.Context, tx pgx.Tx) (*excel.Existing, error) {
	ex := &excel.Existing{
		Employees:      map[string]domain.Employee{},
		PunchKeys:      map[string]struct{}{},
		TimestampKinds: map[string]string{},
		PermitKeys:     map[string]struct{}{},
		HourKeys:       map[string]struct{}{},
		Permits:        map[string]domain.Permit{},
		Hours:          map[string]domain.SourceHours{},
	}
	rows, err := tx.Query(ctx, `SELECT id, name, department, status, active_from, active_to FROM employees`)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var e domain.Employee
		var from, to *string
		if err := rows.Scan(&e.ID, &e.Name, &e.Department, &e.Status, &from, &to); err != nil {
			return nil, err
		}
		e.ActiveFrom, e.ActiveTo = deref(from), deref(to)
		ex.Employees[e.ID] = e
	}
	rows.Close()
	if rows.Err() != nil {
		return nil, rows.Err()
	}

	rows, err = tx.Query(ctx, `SELECT employee_id, punch_date, punch_time, kind FROM punches`)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var id, date, clock, kind string
		if err := rows.Scan(&id, &date, &clock, &kind); err != nil {
			return nil, err
		}
		ex.PunchKeys[domain.PunchKey(id, date, clock, kind)] = struct{}{}
		ex.TimestampKinds[id+"|"+date+"|"+clock] = kind
	}
	rows.Close()
	if rows.Err() != nil {
		return nil, rows.Err()
	}

	rows, err = tx.Query(ctx, `SELECT id, employee_id, starts_at, ends_at, category, approval, name, department FROM permits ORDER BY seq`)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var p domain.Permit
		if err := rows.Scan(&p.ID, &p.EmployeeID, &p.From, &p.To, &p.Category, &p.Approval, &p.Name, &p.Department); err != nil {
			return nil, err
		}
		ex.PermitKeys[excel.PermitKey(p)] = struct{}{}
		ex.Permits[excel.PermitKey(p)] = p
	}
	rows.Close()
	if rows.Err() != nil {
		return nil, rows.Err()
	}

	rows, err = tx.Query(ctx, `SELECT id, employee_id, month, name, department, supplemental, extra, night FROM source_hours`)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var h domain.SourceHours
		if err := rows.Scan(&h.ID, &h.EmployeeID, &h.Month, &h.Name, &h.Department, &h.Supplemental, &h.Extra, &h.Night); err != nil {
			return nil, err
		}
		ex.HourKeys[excel.HoursKey(h.EmployeeID, h.Month)] = struct{}{}
		ex.Hours[excel.HoursKey(h.EmployeeID, h.Month)] = h
	}
	rows.Close()
	return ex, rows.Err()
}

const markImported = `UPDATE app_state SET dataset = CASE WHEN dataset IN ('demo', 'mixed') THEN 'mixed' ELSE 'imported' END WHERE id = 1`

// CommitAttendance guarda una importación de marcaciones ya validada.
func CommitAttendance(ctx context.Context, tx pgx.Tx, user, file, sheet string, v *excel.Validation) error {
	id := ids.New()
	log := domain.ImportLog{
		ID: id, File: file, Sheet: sheet, At: Now(), User: user, Rows: v.Total, Valid: v.Valid,
		Duplicates: v.Duplicates, Invalid: v.Invalid, Warnings: v.Incomplete, Issues: v.Issues,
	}
	if err := upsertEmployees(ctx, tx, v.Employees); err != nil {
		return err
	}
	if err := insertImport(ctx, tx, log); err != nil {
		return err
	}
	for i := range v.Punches {
		v.Punches[i].ImportID = id
	}
	if err := copyPunches(ctx, tx, v.Punches); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, markImported); err != nil {
		return err
	}
	return AddAudit(ctx, tx, user, "Importación de Excel", fmt.Sprintf(
		"%s · %s · %d filas válidas · %d marcaciones · %d rechazadas · %d duplicadas.",
		file, sheet, v.Valid, len(v.Punches), v.Invalid, v.Duplicates))
}

// CommitDocument guarda una importación de permisos u horas informadas ya validada.
func CommitDocument(ctx context.Context, tx pgx.Tx, user, file, sheet string, v *excel.DocValidation) error {
	id := ids.New()
	log := domain.ImportLog{
		Kind: v.Kind, ID: id, File: file, Sheet: sheet, At: Now(), User: user, Rows: v.Total, Valid: v.Valid,
		Duplicates: v.Duplicates, Invalid: v.Invalid, Updated: v.Updated, Issues: v.Issues,
	}
	if err := insertImport(ctx, tx, log); err != nil {
		return err
	}
	for i := range v.Permits {
		v.Permits[i].ImportID = id
	}
	for i := range v.SourceHours {
		v.SourceHours[i].ImportID = id
	}
	for _, p := range v.Permits {
		if _, err := tx.Exec(ctx, `INSERT INTO document_versions (kind,snapshot) SELECT 'permits', to_jsonb(p) FROM permits p WHERE id=$1`, p.ID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO permits (id,import_id,employee_id,name,department,starts_at,ends_at,category,approval,source_row)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (id) DO UPDATE SET
			import_id=excluded.import_id,name=excluded.name,department=excluded.department,category=excluded.category,approval=excluded.approval,source_row=excluded.source_row`, p.ID, p.ImportID, p.EmployeeID, p.Name, p.Department, p.From, p.To, p.Category, p.Approval, p.SourceRow); err != nil {
			return err
		}
	}
	for _, h := range v.SourceHours {
		if _, err := tx.Exec(ctx, `INSERT INTO document_versions (kind,snapshot) SELECT 'hours', to_jsonb(h) FROM source_hours h WHERE id=$1`, h.ID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO source_hours (id,import_id,employee_id,name,department,month,supplemental,extra,night,source_row)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (employee_id,month) DO UPDATE SET
			import_id=excluded.import_id,name=excluded.name,department=excluded.department,supplemental=excluded.supplemental,extra=excluded.extra,night=excluded.night,source_row=excluded.source_row`, h.ID, h.ImportID, h.EmployeeID, h.Name, h.Department, h.Month, h.Supplemental, h.Extra, h.Night, h.SourceRow); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(ctx, markImported); err != nil {
		return err
	}
	action := "Importación de permisos"
	if v.Kind == excel.DocHours {
		action = "Importación de horas informadas"
	}
	if _, err := tx.Exec(ctx, `UPDATE imports SET updated=$2 WHERE id=$1`, id, v.Updated); err != nil {
		return err
	}
	return AddAudit(ctx, tx, user, action, fmt.Sprintf(
		"%s · %d nuevos · %d actualizados · %d duplicados · %d rechazados.", file, v.Valid-v.Updated, v.Updated, v.Duplicates, v.Invalid))
}

// SaveWorkbook conserva una sola copia binaria por contenido y la vincula a la carga.
// Se llama dentro de la misma transacción que confirma los datos.
func SaveWorkbook(ctx context.Context, tx pgx.Tx, content []byte) error {
	hash := fmt.Sprintf("%x", sha256.Sum256(content))
	if _, err := tx.Exec(ctx, `INSERT INTO workbook_files (hash,content) VALUES ($1,$2) ON CONFLICT (hash) DO NOTHING`, hash, content); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `UPDATE imports SET workbook_hash=$1 WHERE seq=(SELECT max(seq) FROM imports)`, hash)
	return err
}

func (s *Store) Workbook(ctx context.Context, id string) (string, []byte, error) {
	var name string
	var content []byte
	err := s.pool.QueryRow(ctx, `SELECT i.file, w.content FROM imports i JOIN workbook_files w ON w.hash=i.workbook_hash WHERE i.id=$1`, id).Scan(&name, &content)
	return name, content, err
}

// Backup contiene asistencia y originales. Las cuentas, contraseñas y sesiones no se exportan.
type Backup struct {
	Format    string          `json:"format"`
	CreatedAt string          `json:"createdAt"`
	Data      *domain.AppData `json:"data"`
	Sources   []BackupSource  `json:"sources"`
	Versions  []BackupVersion `json:"versions"`
}
type BackupSource struct {
	ImportID string `json:"importId"`
	Content  []byte `json:"content"`
}
type BackupVersion struct {
	Kind     string          `json:"kind"`
	Snapshot json.RawMessage `json:"snapshot"`
}

func (s *Store) Backup(ctx context.Context) (*Backup, error) {
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	data, err := readData(ctx, tx)
	if err != nil {
		return nil, err
	}
	data.Users = []domain.User{}
	data.Audits = []domain.AuditLog{}
	b := &Backup{Format: "nettplus-attendance-v1", CreatedAt: Now().Format("2006-01-02T15:04:05Z"), Data: data, Sources: []BackupSource{}, Versions: []BackupVersion{}}
	rows, err := tx.Query(ctx, `SELECT i.id,w.content FROM imports i JOIN workbook_files w ON w.hash=i.workbook_hash ORDER BY i.seq`)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var source BackupSource
		if err := rows.Scan(&source.ImportID, &source.Content); err != nil {
			rows.Close()
			return nil, err
		}
		b.Sources = append(b.Sources, source)
	}
	rows.Close()
	if rows.Err() != nil {
		return nil, rows.Err()
	}
	rows, err = tx.Query(ctx, `SELECT kind,snapshot FROM document_versions ORDER BY id`)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var v BackupVersion
		if err := rows.Scan(&v.Kind, &v.Snapshot); err != nil {
			rows.Close()
			return nil, err
		}
		b.Versions = append(b.Versions, v)
	}
	rows.Close()
	return b, rows.Err()
}

func RestoreBackup(ctx context.Context, tx pgx.Tx, user string, b *Backup) error {
	d := b.Data
	if _, err := tx.Exec(ctx, `DELETE FROM punches; DELETE FROM permits; DELETE FROM source_hours; DELETE FROM employees;
		DELETE FROM imports; DELETE FROM workbook_files; DELETE FROM document_versions;`); err != nil {
		return err
	}
	if err := insertSeed(ctx, tx, domain.Seed{Dataset: d.Dataset, Employees: d.Employees, Punches: d.Punches, Imports: d.Imports, Permits: d.Permits, SourceHours: d.SourceHours}); err != nil {
		return err
	}
	for _, l := range d.Imports {
		if _, err := tx.Exec(ctx, `UPDATE imports SET updated=$2 WHERE id=$1`, l.ID, l.Updated); err != nil {
			return err
		}
	}
	for _, source := range b.Sources {
		hash := fmt.Sprintf("%x", sha256.Sum256(source.Content))
		if _, err := tx.Exec(ctx, `INSERT INTO workbook_files (hash,content) VALUES ($1,$2) ON CONFLICT (hash) DO NOTHING`, hash, source.Content); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE imports SET workbook_hash=$2 WHERE id=$1`, source.ImportID, hash); err != nil {
			return err
		}
	}
	for _, v := range b.Versions {
		if _, err := tx.Exec(ctx, `INSERT INTO document_versions (kind,snapshot) VALUES ($1,$2)`, v.Kind, []byte(v.Snapshot)); err != nil {
			return err
		}
	}
	rules, _ := json.Marshal(d.Rules)
	if _, err := tx.Exec(ctx, `UPDATE app_state SET dataset=$1,rules=$2 WHERE id=1`, d.Dataset, rules); err != nil {
		return err
	}
	return AddAudit(ctx, tx, user, "Restauración de asistencia", fmt.Sprintf("Respaldo %s · %d colaboradores · %d marcaciones. Cuentas y sesiones conservadas.", b.CreatedAt, len(d.Employees), len(d.Punches)))
}

// SetRules guarda los parámetros de asistencia.
func SetRules(ctx context.Context, tx pgx.Tx, user string, r domain.Rules) error {
	raw, _ := json.Marshal(r)
	if _, err := tx.Exec(ctx, `UPDATE app_state SET rules = $1 WHERE id = 1`, raw); err != nil {
		return err
	}
	return AddAudit(ctx, tx, user, "Configuración de reglas", "Parámetros de demostración actualizados en el servidor.")
}

// ResetData reemplaza los datos de asistencia por la demostración ("seed") o los vacía ("clear").
// Conserva cuentas, reglas y auditoría.
func ResetData(ctx context.Context, tx pgx.Tx, user, mode string) error {
	if _, err := tx.Exec(ctx, `DELETE FROM punches; DELETE FROM permits; DELETE FROM source_hours;
		DELETE FROM employees; DELETE FROM imports; DELETE FROM workbook_files; DELETE FROM document_versions;`); err != nil {
		return err
	}
	seed, action := domain.EmptySeed(), "Limpieza de asistencia"
	if mode == "seed" {
		seed, action = domain.DemoSeed(), "Reinicio de demostración"
	}
	if err := insertSeed(ctx, tx, seed); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE app_state SET dataset = $1 WHERE id = 1`, seed.Dataset); err != nil {
		return err
	}
	return AddAudit(ctx, tx, user, action, "Operación confirmada por el administrador en el servidor.")
}
