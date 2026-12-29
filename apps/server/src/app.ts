import { existsSync } from 'node:fs';
import type { Server as HttpServer } from 'node:http';
import { join, resolve } from 'node:path';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { LogController } from 'fastify';
import { ROOM_ID, createRoomSchema, joinRoomSchema, sanitizeNickname, type ErrorCode } from '@regnum/shared';
import type { Config } from './config.ts';
import { PostgresStore } from './persistence/postgres.ts';
import { SqliteStore } from './persistence/sqlite.ts';
import type { Store } from './persistence/Store.ts';
import { createRealtime } from './realtime.ts';
import { RoomManager } from './rooms/RoomManager.ts';
import { clientIp, originAllowed } from './security.ts';

export async function buildApp(cfg: Config, injected?: Store) {
  const app = Fastify({
    logger: cfg.logLevel === 'silent' ? false : { level: cfg.logLevel, redact: ['req.headers.authorization', 'req.headers.cookie'] },
    // Função de saltos: confia só nos N proxies mais próximos, para que X-Forwarded-For não seja forjável.
    trustProxy: cfg.trustProxy ? (_addr: string, hop: number) => hop < cfg.trustProxy : false,
    bodyLimit: 2048,
    logController: new LogController({ disableRequestLogging: true }),
  });

  const store: Store = injected ?? (cfg.databaseUrl ? new PostgresStore(cfg.databaseUrl) : new SqliteStore(cfg.sqlitePath));
  await store.init();

  let manager!: RoomManager;
  const realtime = createRealtime(app.server as HttpServer, () => manager, cfg, (msg, extra) => app.log.warn(extra ?? {}, msg));
  manager = new RoomManager(store, cfg, {
    onTimeout: (room) => realtime.broadcast(room, 'update'),
    onReload: (room) => realtime.broadcast(room, 'state'),
    onExpire: (room) => realtime.closeRoom(room),
    onPersistError: (err) => app.log.error({ err }, 'falha de persistência'),
  });
  const recovered = await manager.start();
  app.log.info({ store: store.kind, recovered }, 'persistência pronta');

  const socketSource = (req: { headers: { host?: string } }) => {
    const host = req.headers.host ?? '';
    return /^[\w.:[\]-]+$/.test(host) ? `ws://${host} wss://${host}` : "'self'";
  };
  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
        workerSrc: ["'self'", 'blob:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'", 'blob:', 'data:', socketSource as never],
        mediaSrc: ["'self'", 'blob:'],
        objectSrc: ["'none'"], baseUri: ["'none'"], formAction: ["'self'"], frameAncestors: ["'none'"],
      },
    },
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'no-referrer' }, // o link da sala é um convite: não pode vazar por Referer
  });
  // Arquivos estáticos têm cota própria e larga: vários jogadores podem dividir um IP (NAT, escola, escritório).
  const isApi = (url: string) => url.startsWith('/api/');
  await app.register(rateLimit, {
    global: true, max: (req) => (isApi(req.url) ? 600 : 6000), timeWindow: '1 minute',
    keyGenerator: (req) => `${isApi(req.url) ? 'api' : 'web'}:${clientIp(req.headers, cfg.clientIpHeader, req.ip)}`,
    errorResponseBuilder: () => ({ statusCode: 429, error: 'rate-limited' satisfies ErrorCode }),
  });

  app.addHook('onRequest', async (req, reply) => {
    if (req.method !== 'GET' && !originAllowed(req.headers.origin, req.headers.host, cfg.allowedOrigins)) {
      return reply.code(403).send({ error: 'origin' satisfies ErrorCode });
    }
  });

  app.get('/api/health', async (_req, reply) => {
    const db = await store.healthy();
    return reply.code(db ? 200 : 503).send({ ok: db, store: store.kind, rooms: manager.size, uptime: Math.round(process.uptime()) });
  });

  app.post('/api/rooms', { config: { rateLimit: { max: cfg.createPerMinute, timeWindow: '1 minute' } } }, async (req, reply) => {
    const body = createRoomSchema.safeParse(req.body);
    const nickname = body.success ? sanitizeNickname(body.data.nickname) : '';
    if (!body.success || !nickname) return reply.code(400).send({ error: 'invalid' satisfies ErrorCode });
    const seat = manager.create(nickname, body.data.color, body.data.timeControl);
    return seat ? reply.code(201).send(seat) : reply.code(503).send({ error: 'server-busy' satisfies ErrorCode });
  });

  app.get<{ Params: { id: string } }>('/api/rooms/:id', async (req, reply) => {
    const room = ROOM_ID.test(req.params.id) ? await manager.get(req.params.id) : null;
    reply.header('cache-control', 'no-store');
    return room ? manager.summary(room) : reply.code(404).send({ error: 'not-found' satisfies ErrorCode });
  });

  app.post<{ Params: { id: string } }>('/api/rooms/:id/join', { config: { rateLimit: { max: cfg.joinPerMinute, timeWindow: '1 minute' } } }, async (req, reply) => {
    const body = joinRoomSchema.safeParse(req.body);
    const nickname = body.success ? sanitizeNickname(body.data.nickname) : '';
    if (!body.success || !nickname) return reply.code(400).send({ error: 'invalid' satisfies ErrorCode });
    const room = ROOM_ID.test(req.params.id) ? await manager.get(req.params.id) : null;
    if (!room) return reply.code(404).send({ error: 'not-found' satisfies ErrorCode });
    const seat = manager.join(room, nickname);
    if (!seat) return reply.code(409).send({ error: 'full' satisfies ErrorCode });
    realtime.broadcast(room, 'update');
    return reply.code(201).send(seat);
  });

  const root = resolve(cfg.staticDir ?? join(import.meta.dirname, '../../web/dist'));
  if (existsSync(join(root, 'index.html'))) {
    await app.register(fastifyStatic, {
      root, preCompressed: true, cacheControl: false, index: 'index.html',
      setHeaders: (res, path) => {
        res.header('cache-control', path.includes(`${root}/assets/`) ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    });
    // Rotas da aplicação (ex.: /sala/<id>) devolvem o HTML; arquivos inexistentes devolvem 404.
    app.setNotFoundHandler((req, reply) => {
      if ((req.method === 'GET' || req.method === 'HEAD') && !req.url.startsWith('/api/') && !/\.\w{2,5}(\?|$)/.test(req.url)) return reply.sendFile('index.html');
      return reply.code(404).send({ error: 'not-found' satisfies ErrorCode });
    });
  }

  app.setErrorHandler((err, _req, reply) => {
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) app.log.error({ err }, 'erro não tratado');
    return reply.code(status).send({ error: (status === 429 ? 'rate-limited' : status >= 500 ? 'server-busy' : 'invalid') satisfies ErrorCode });
  });

  const shutdown = async () => {
    await manager.stop();
    await realtime.io.close();
    await app.close();
    await store.close();
  };
  return { app, manager, store, shutdown };
}
