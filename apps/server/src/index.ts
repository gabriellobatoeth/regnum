import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';

const cfg = loadConfig();
const { app, shutdown } = await buildApp(cfg);
await app.listen({ port: cfg.port, host: cfg.host });

let closing = false;
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    if (closing) return;
    closing = true;
    app.log.info({ signal }, 'encerrando: relógios congelados e partidas gravadas');
    setTimeout(() => process.exit(1), 10_000).unref();
    shutdown().then(() => process.exit(0), () => process.exit(1));
  });
}
