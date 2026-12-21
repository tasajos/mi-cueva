-- F3: al cambiar o restablecer la contraseña se incrementa y los JWT anteriores dejan de valer
ALTER TABLE users ADD COLUMN session_version INT UNSIGNED NOT NULL DEFAULT 0;
