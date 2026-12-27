-- N3: fecha en que el estudiante quiere mudarse (NULL = cuando sea). Coincide con anuncios disponibles hasta ese día
ALTER TABLE rental_requests ADD COLUMN move_by DATE NULL;
