-- Originales persistentes: no dependen del disco temporal de Render.
CREATE TABLE workbook_files (
    hash text PRIMARY KEY,
    content bytea NOT NULL
);
ALTER TABLE imports ADD COLUMN workbook_hash text REFERENCES workbook_files(hash);
ALTER TABLE imports ADD COLUMN updated integer NOT NULL DEFAULT 0;

-- Conserva las versiones reemplazadas, en lugar de perder la procedencia anterior.
CREATE TABLE document_versions (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind text NOT NULL CHECK (kind IN ('permits', 'hours')),
    snapshot jsonb NOT NULL,
    replaced_at timestamptz NOT NULL DEFAULT now()
);

-- En versiones previas un cambio de aprobación podía duplicar el mismo permiso.
-- Archivar las versiones anteriores antes de conservar la última como vigente.
WITH ranked AS (
    SELECT id, row_number() OVER (
        PARTITION BY employee_id, starts_at, ends_at,
        regexp_replace(translate(lower(category), 'áéíóúüñ', 'aeiouun'), '[^a-z0-9]', '', 'g')
        ORDER BY seq DESC
    ) AS position FROM permits
)
INSERT INTO document_versions (kind, snapshot)
SELECT 'permits', to_jsonb(p) FROM permits p JOIN ranked r USING (id) WHERE r.position > 1;
WITH ranked AS (
    SELECT id, row_number() OVER (
        PARTITION BY employee_id, starts_at, ends_at,
        regexp_replace(translate(lower(category), 'áéíóúüñ', 'aeiouun'), '[^a-z0-9]', '', 'g')
        ORDER BY seq DESC
    ) AS position FROM permits
)
DELETE FROM permits WHERE id IN (SELECT id FROM ranked WHERE position > 1);
