-- N7: disponibilidad y vencimiento de publicaciones
ALTER TABLE properties ADD COLUMN available_from DATE NULL, ADD COLUMN last_confirmed_at DATETIME NULL;
