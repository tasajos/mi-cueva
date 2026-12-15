import { createApp } from './app';
import { config } from './config';

const app = createApp();
app.listen(config.port, () => console.log(`Micueva API escuchando en el puerto ${config.port}`));
