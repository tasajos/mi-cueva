-- N2: última vez que el estudiante revisó sus novedades
ALTER TABLE users ADD COLUMN alerts_seen_at DATETIME NULL;
