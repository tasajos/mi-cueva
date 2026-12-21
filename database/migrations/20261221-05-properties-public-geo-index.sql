-- F2: la búsqueda filtra por la ubicación pública
ALTER TABLE properties ADD INDEX idx_geo_pub (status, public_lat, public_lng);
