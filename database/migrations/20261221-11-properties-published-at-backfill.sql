-- N2: los anuncios ya aprobados toman su última modificación como fecha de publicación (sin tocar updated_at)
UPDATE properties SET published_at=updated_at, updated_at=updated_at WHERE published_at IS NULL AND status IN ('published','paused','rented');
