-- Datos de DEMOSTRACIÓN (opcional). El superadmin puede borrarlos desde el panel.
SET NAMES utf8mb4;
INSERT INTO users (role, full_name, email, password_hash, whatsapp) VALUES
 ('owner','Propietario de prueba','demo-propietario@micueva.local','!sin-acceso','59170000000');
SET @o = LAST_INSERT_ID();
INSERT INTO properties (owner_id,title,description,type,price_month,deposit,address,city,lat,lng,public_lat,public_lng,whatsapp,garage,pets_allowed,internet,water,furnished,private_bathroom,gender_policy,min_months,rules,status) VALUES
 (@o,'[Demo] Cuarto amoblado con baño privado','Cuarto iluminado a 4 cuadras de la UMSS. Cama de 1½ plaza, escritorio y closet.','room',800,800,'Calle Jordán, zona central','Cochabamba',-17.394800,-66.150900,-17.395600,-66.152000,'59170000000','motorcycle',1,'shared','included',1,1,'any',6,'Visitas hasta las 22:00. Se puede cocinar.','published'),
 (@o,'[Demo] Cuarto compartido cerca del mercado','Para 2 estudiantes, ambiente amplio.','shared_room',550,300,'Av. Aroma','Cochabamba',-17.397400,-66.155300,-17.398200,-66.154100,'59170000000','none',1,'none','shared',1,0,'women',3,'Solo mujeres.','published'),
 (@o,'[Demo] Minidepartamento con cocina','Monoambiente con cocina equipada e internet propio.','studio',1200,1200,'Av. Oquendo','Cochabamba',-17.388900,-66.144400,-17.389900,-66.143700,'59170000000','car',1,'own','own',1,1,'any',12,'Contrato mínimo 1 año.','published'),
 (@o,'[Demo] Cuarto con balcón y buena luz','Segundo piso, vista a la calle.','room',700,700,'Calle Sucre','Cochabamba',-17.392300,-66.158000,-17.391400,-66.159000,'59170000000','none',0,'shared','shared',0,0,'any',6,'No se permiten mascotas.','published'),
 (@o,'[Demo] Departamento de 2 cuartos','Ideal para compartir con un amigo.','apartment',1800,1800,'Calle Ayacucho','Cochabamba',-17.385600,-66.153100,-17.386400,-66.154400,'59170000000','car',0,'own','own',1,1,'any',12,NULL,'published');
INSERT INTO property_transport (property_id, kind, name, distance_m)
 SELECT id,'minibus','Línea 102',150 FROM properties WHERE owner_id=@o AND type IN ('room','studio','apartment');
INSERT INTO property_amenities (property_id, amenity_id)
 SELECT p.id, a.id FROM properties p JOIN amenities a ON a.name IN ('Cocina','Escritorio','Agua caliente') WHERE p.owner_id=@o;
