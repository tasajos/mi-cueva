-- Micueva: esquema MySQL 8 / MariaDB 10.x (sin tipos espaciales, compatible con ambos)
SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS universities (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  city VARCHAR(80) NOT NULL,
  lat DECIMAL(9,6) NOT NULL,
  lng DECIMAL(9,6) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS users (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  role ENUM('student','owner','specialist','admin') NOT NULL DEFAULT 'student',
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(160) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  whatsapp VARCHAR(20) NULL,
  university_id INT UNSIGNED NULL,
  status ENUM('active','suspended') NOT NULL DEFAULT 'active',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (university_id) REFERENCES universities(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS properties (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id INT UNSIGNED NOT NULL,
  title VARCHAR(140) NOT NULL,
  description TEXT NULL,
  type ENUM('room','shared_room','studio','apartment') NOT NULL,
  price_month DECIMAL(10,2) NOT NULL,
  deposit DECIMAL(10,2) NULL,
  address VARCHAR(200) NOT NULL,
  city VARCHAR(80) NOT NULL,
  lat DECIMAL(9,6) NOT NULL,            -- ubicación exacta (privada)
  lng DECIMAL(9,6) NOT NULL,
  public_lat DECIMAL(9,6) NOT NULL,     -- ubicación aproximada que se muestra
  public_lng DECIMAL(9,6) NOT NULL,
  whatsapp VARCHAR(20) NOT NULL,
  garage ENUM('none','car','motorcycle','both') NOT NULL DEFAULT 'none',
  pets_allowed TINYINT(1) NOT NULL DEFAULT 0,
  internet ENUM('none','own','shared') NOT NULL DEFAULT 'none',
  water ENUM('own','shared','included') NOT NULL DEFAULT 'shared',
  furnished TINYINT(1) NOT NULL DEFAULT 0,
  private_bathroom TINYINT(1) NOT NULL DEFAULT 0,
  gender_policy ENUM('any','women','men') NOT NULL DEFAULT 'any',
  min_months TINYINT UNSIGNED NOT NULL DEFAULT 6,
  rules TEXT NULL,
  status ENUM('draft','pending','published','paused','rented','rejected') NOT NULL DEFAULT 'pending',
  reject_reason VARCHAR(255) NULL,
  views INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_geo (status, lat, lng),
  INDEX idx_filters (status, type, price_month)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS property_photos (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  property_id INT UNSIGNED NOT NULL,
  url VARCHAR(255) NOT NULL,
  sort_order TINYINT UNSIGNED NOT NULL DEFAULT 0,
  FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS amenities (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  icon VARCHAR(40) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS property_amenities (
  property_id INT UNSIGNED NOT NULL,
  amenity_id INT UNSIGNED NOT NULL,
  PRIMARY KEY (property_id, amenity_id),
  FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE,
  FOREIGN KEY (amenity_id) REFERENCES amenities(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS property_transport (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  property_id INT UNSIGNED NOT NULL,
  kind ENUM('bus','minibus','train','bike','other') NOT NULL,
  name VARCHAR(100) NOT NULL,
  distance_m SMALLINT UNSIGNED NULL,
  FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS favorites (
  user_id INT UNSIGNED NOT NULL,
  property_id INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, property_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS rental_requests (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  student_id INT UNSIGNED NOT NULL,
  max_price DECIMAL(10,2) NULL,
  type ENUM('room','shared_room','studio','apartment') NULL,
  needs_garage TINYINT(1) NOT NULL DEFAULT 0,
  has_pets TINYINT(1) NOT NULL DEFAULT 0,
  needs_internet TINYINT(1) NOT NULL DEFAULT 0,
  water_pref ENUM('any','own','shared','included') NOT NULL DEFAULT 'any',
  needs_transport TINYINT(1) NOT NULL DEFAULT 0,
  near_university_id INT UNSIGNED NULL,
  radius_m INT UNSIGNED NOT NULL DEFAULT 2000,
  notes VARCHAR(500) NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (near_university_id) REFERENCES universities(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS contact_clicks (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  property_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Consultas de estudiantes: un mensaje a varios inmuebles (1 a 5); cada propietario responde lo suyo
CREATE TABLE IF NOT EXISTS inquiries (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  student_id INT UNSIGNED NOT NULL,
  message TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS inquiry_items (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  inquiry_id INT UNSIGNED NOT NULL,
  property_id INT UNSIGNED NOT NULL,
  reply TEXT NULL,
  replied_at DATETIME NULL,
  seen_by_student TINYINT(1) NOT NULL DEFAULT 0,
  UNIQUE KEY uq_inq_prop (inquiry_id, property_id),
  FOREIGN KEY (inquiry_id) REFERENCES inquiries(id) ON DELETE CASCADE,
  FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
