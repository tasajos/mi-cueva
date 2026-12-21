-- N4: denuncias de anuncios
CREATE TABLE IF NOT EXISTS reports (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  property_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NULL,
  reporter_key CHAR(64) NOT NULL,       -- HMAC del usuario o de la IP: evita denuncias repetidas sin guardar la IP
  reason ENUM('fake','price','rented','abuse','other') NOT NULL,
  comment VARCHAR(500) NULL,
  status ENUM('open','dismissed','actioned') NOT NULL DEFAULT 'open',
  resolution ENUM('dismiss','block','suspend') NULL,
  resolved_by INT UNSIGNED NULL,
  resolved_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (resolved_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_reports_status (status, created_at),
  INDEX idx_reports_prop (property_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
