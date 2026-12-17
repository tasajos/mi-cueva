# Cambios de la base de datos

Cada cambio sobre tablas que ya existen va en un archivo nuevo: `AAAAMMDD-descripcion.sql`.
Ejemplo, `20261220-telefono-propiedades.sql`:

```sql
ALTER TABLE properties ADD COLUMN phone VARCHAR(30) NULL;
```

- `migrate` aplica los pendientes en orden alfabético, una sola vez cada uno (los anota en `schema_migrations`).
- No edites un archivo ya publicado ni repitas el cambio en `schema.sql`: crea otro archivo.
- En la PC se prueban con `cd backend && npx tsx src/server.ts migrate`.
- MySQL no deshace un `ALTER` a medias. Mejor un cambio por archivo.
- Para que se pueda volver a la versión anterior del código, agrega columnas en una publicación y borra las viejas en otra posterior.
