-- Catálogos iniciales (editables desde el panel del superadmin)
SET NAMES utf8mb4;
INSERT INTO amenities (name, icon) VALUES
 ('Amoblado','sofa'),('Baño privado','bath'),('Cocina','kitchen'),('Lavandería','laundry'),
 ('Escritorio','desk'),('Closet','closet'),('Agua caliente','hot'),('Patio o terraza','sun'),
 ('Seguridad / portero','shield'),('Luz incluida','bolt');
-- Piloto: Cochabamba (Bolivia). Ajustar desde el panel del superadmin.
INSERT INTO universities (name, city, lat, lng) VALUES
 ('Universidad Mayor de San Simón (UMSS) · campus central','Cochabamba',-17.393900,-66.146300),
 ('Universidad Católica Boliviana · Cochabamba','Cochabamba',-17.377600,-66.162500),
 ('Universidad Privada del Valle (Univalle) · Tiquipaya','Cochabamba',-17.360300,-66.178400),
 ('Universidad Privada Boliviana (UPB)','Cochabamba',-17.336900,-66.214800),
 ('Universidad del Valle · campus La Paz (ejemplo)','La Paz',-16.509500,-68.125600);
