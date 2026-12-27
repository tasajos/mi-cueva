-- Agenda de visitas: citas reservadas. starts_at es hora de Bolivia (el servidor está en otra zona horaria).
-- owner_id y property_title se guardan aparte para que el estudiante siga viendo la visita (cancelada) si se borra el anuncio.
CREATE TABLE IF NOT EXISTS visits (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  property_id INT UNSIGNED NULL,
  property_title VARCHAR(140) NOT NULL,
  owner_id INT UNSIGNED NOT NULL,
  student_id INT UNSIGNED NOT NULL,
  starts_at DATETIME NOT NULL,
  status ENUM('booked','cancelled') NOT NULL DEFAULT 'booked',
  cancelled_by ENUM('student','owner','team') NULL,
  cancel_reason VARCHAR(255) NULL,
  seen_by_owner TINYINT(1) NOT NULL DEFAULT 0,
  seen_by_student TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE SET NULL,
  FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_visits_owner (owner_id, starts_at),
  INDEX idx_visits_student (student_id, starts_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
