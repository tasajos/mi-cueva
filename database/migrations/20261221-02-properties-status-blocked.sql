-- F4: 'blocked' = bloqueado por el equipo (moderación). El propietario no puede sacarlo de ese estado.
ALTER TABLE properties MODIFY status ENUM('draft','pending','published','paused','rented','rejected','blocked') NOT NULL DEFAULT 'pending';
