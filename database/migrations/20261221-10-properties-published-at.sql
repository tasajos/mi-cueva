-- N2: fecha de aprobación (para avisar a los estudiantes de inmuebles nuevos que coinciden con lo que buscan)
ALTER TABLE properties ADD COLUMN published_at DATETIME NULL;
