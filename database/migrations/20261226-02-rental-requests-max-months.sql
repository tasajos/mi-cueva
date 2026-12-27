-- N3: contrato más largo que acepta el estudiante (NULL = cualquiera). Coincide con anuncios cuyo min_months no lo supera
ALTER TABLE rental_requests ADD COLUMN max_months TINYINT UNSIGNED NULL;
