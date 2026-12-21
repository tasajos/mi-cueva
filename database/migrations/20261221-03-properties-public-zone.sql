-- F8: zona o barrio que se muestra en público (la dirección exacta queda privada)
ALTER TABLE properties ADD COLUMN public_zone VARCHAR(120) NULL AFTER address;
