-- Las cuentas anteriores conservan su experiencia sin bienvenida automática.
ALTER TABLE users ADD COLUMN tutorial_pending boolean NOT NULL DEFAULT false;
-- Las cuentas creadas después de esta migración reciben una única bienvenida.
ALTER TABLE users ALTER COLUMN tutorial_pending SET DEFAULT true;
