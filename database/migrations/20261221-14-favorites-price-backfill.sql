UPDATE favorites f JOIN properties p ON p.id=f.property_id SET f.price_at_save=p.price_month WHERE f.price_at_save IS NULL;
