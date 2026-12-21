-- N2: precio de referencia del favorito (al guardarlo o en la última revisión de novedades), para avisar si baja
ALTER TABLE favorites ADD COLUMN price_at_save DECIMAL(10,2) NULL;
