-- Agenda de visitas: horario semanal en que el propietario puede mostrar el lugar (minutos desde las 00:00, hora de Bolivia)
CREATE TABLE IF NOT EXISTS visit_hours (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  property_id INT UNSIGNED NOT NULL,
  weekday TINYINT UNSIGNED NOT NULL,       -- 0 = domingo … 6 = sábado
  start_min SMALLINT UNSIGNED NOT NULL,
  end_min SMALLINT UNSIGNED NOT NULL,
  FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE,
  INDEX idx_visit_hours (property_id, weekday)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
