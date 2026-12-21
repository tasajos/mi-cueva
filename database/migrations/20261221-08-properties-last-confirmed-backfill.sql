-- N7: los anuncios existentes cuentan como confirmados en su última modificación (sin tocar updated_at)
UPDATE properties SET last_confirmed_at=updated_at, updated_at=updated_at WHERE last_confirmed_at IS NULL;
