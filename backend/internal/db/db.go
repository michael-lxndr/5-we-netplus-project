// Package db abre la conexión a PostgreSQL y aplica las migraciones SQL embebidas.
package db

import (
	"context"
	"embed"
	"fmt"
	"log"
	"os"
	"regexp"
	"sort"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed migrations/*.sql
var migrationFiles embed.FS

// Open espera a que PostgreSQL acepte conexiones y devuelve el pool.
func Open(ctx context.Context, url string) (*pgxpool.Pool, error) {
	config, err := pgxpool.ParseConfig(url)
	if err != nil {
		return nil, fmt.Errorf("DATABASE_URL no es válida")
	}
	config.MaxConns = 4
	config.MinConns = 0
	config.MaxConnIdleTime = 90 * time.Second
	config.MaxConnLifetime = 5 * time.Minute
	config.ConnConfig.ConnectTimeout = 10 * time.Second
	schema := os.Getenv("DB_SCHEMA")
	if schema != "" {
		if !regexp.MustCompile(`^[a-z_][a-z0-9_]{0,62}$`).MatchString(schema) {
			return nil, fmt.Errorf("DB_SCHEMA no es válido")
		}
		config.ConnConfig.RuntimeParams["search_path"] = schema
	}
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		return nil, err
	}
	var lastErr error
	for i := 0; i < 20; i++ {
		if lastErr = pool.Ping(ctx); lastErr == nil {
			if schema != "" {
				// Un rol limitado puede usar un esquema ya provisionado sin
				// necesitar permiso CREATE sobre toda la base de datos.
				var exists bool
				if err := pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname=$1)`, schema).Scan(&exists); err != nil {
					pool.Close()
					return nil, err
				}
				if !exists {
					if _, err := pool.Exec(ctx, "CREATE SCHEMA IF NOT EXISTS "+pgx.Identifier{schema}.Sanitize()); err != nil {
						pool.Close()
						return nil, fmt.Errorf("no se pudo preparar el esquema de la aplicación: %w", err)
					}
				}
			}
			return pool, nil
		}
		select {
		case <-ctx.Done():
			pool.Close()
			return nil, ctx.Err()
		case <-time.After(time.Second):
		}
	}
	pool.Close()
	return nil, fmt.Errorf("postgres no responde: %w", lastErr)
}

// Migrate aplica en orden las migraciones que aún no se han registrado.
func Migrate(ctx context.Context, pool *pgxpool.Pool) error {
	if _, err := pool.Exec(ctx, `CREATE TABLE IF NOT EXISTS schema_migrations (
		name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`); err != nil {
		return err
	}
	entries, err := migrationFiles.ReadDir("migrations")
	if err != nil {
		return err
	}
	names := make([]string, 0, len(entries))
	for _, e := range entries {
		names = append(names, e.Name())
	}
	sort.Strings(names)

	for _, name := range names {
		var done bool
		if err := pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE name = $1)`, name).Scan(&done); err != nil {
			return err
		}
		if done {
			continue
		}
		sql, err := migrationFiles.ReadFile("migrations/" + name)
		if err != nil {
			return err
		}
		tx, err := pool.Begin(ctx)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, string(sql)); err != nil {
			_ = tx.Rollback(ctx)
			return fmt.Errorf("migración %s: %w", name, err)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO schema_migrations (name) VALUES ($1)`, name); err != nil {
			_ = tx.Rollback(ctx)
			return err
		}
		if err := tx.Commit(ctx); err != nil {
			return err
		}
		log.Printf("migración aplicada: %s", name)
	}
	return nil
}
