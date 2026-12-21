-- F16: cantidad de líneas de trufi/micro a menos de 350 m de la ubicación pública.
-- La API la calcula al guardar y el comando migrate la recalcula para todos los inmuebles.
ALTER TABLE properties ADD COLUMN transit_lines SMALLINT UNSIGNED NULL;
