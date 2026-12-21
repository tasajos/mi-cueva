import { createApp } from './app';
import { config } from './config';
import { runCli, migrateDb } from './cli';
import { refreshTransitLines } from './routes/common';

const args = process.argv.slice(2);
if (args.length && ['migrate', 'create-admin', 'set-admin-hash', 'drive-test', 'admin-info', 'expire-listings'].includes(args[0])) {
  runCli(args).then(() => process.exit(0)).catch(e => { console.error(e.message || e); process.exit(1); });
} else if (config.jwtProblem) {
  // Sin un secreto fuerte cualquiera podría firmar sesiones de administrador: no arrancar
  console.error(`${config.jwtProblem}. Define en .env un JWT_SECRET aleatorio de 32 caracteres o más (openssl rand -base64 48) y reinicia.`);
  process.exit(1);
} else {
  // En desarrollo se aplican solas las migraciones pendientes (en producción las aplica el despliegue con `migrate`)
  const ready = config.isProd ? Promise.resolve()
    : migrateDb().catch(e => console.error(`No se pudieron aplicar las migraciones: ${e?.message || e}\nRevisa la conexión a MySQL o corre: npx tsx src/server.ts migrate`));
  ready.then(() => {
    const app = createApp();
    app.listen(config.port, () => {
      console.log(`Micueva API escuchando en el puerto ${config.port}`);
      // Inmuebles sin el conteo de líneas de transporte (p. ej. si se cargaron datos a mano)
      if (config.isProd) refreshTransitLines(true).catch(e => console.error('No se pudo calcular el transporte cercano:', e?.message || e));
    });
  });
}
