import { createApp } from './app';
import { config } from './config';
import { runCli } from './cli';

const args = process.argv.slice(2);
if (args.length && ['migrate', 'create-admin', 'set-admin-hash', 'drive-test', 'admin-info'].includes(args[0])) {
  runCli(args).then(() => process.exit(0)).catch(e => { console.error(e.message || e); process.exit(1); });
} else {
  const app = createApp();
  app.listen(config.port, () => console.log(`Micueva API escuchando en el puerto ${config.port}`));
}
