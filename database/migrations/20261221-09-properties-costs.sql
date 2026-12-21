-- N5: gastos mensuales estimados. NULL = no informado, 0 = incluido en el precio, >0 = monto aproximado en Bs
ALTER TABLE properties ADD COLUMN cost_electricity DECIMAL(8,2) NULL, ADD COLUMN cost_water DECIMAL(8,2) NULL,
  ADD COLUMN cost_internet DECIMAL(8,2) NULL, ADD COLUMN cost_fees DECIMAL(8,2) NULL;
