const int = (name: string, fallback: number): number => {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) throw new Error(`Variável ${name} inválida: "${raw}"`);
  return n;
};

export interface Config {
  port: number;
  host: string;
  production: boolean;
  databaseUrl: string | null;
  sqlitePath: string;
  allowedOrigins: string[];
  /** Quantidade de proxies confiáveis à frente do servidor (0 = nenhum). */
  trustProxy: number;
  /** Cabeçalho em que a borda da hospedagem grava o IP do visitante. Só use um que ela sobrescreva; senão, o cliente poderia forjá-lo. */
  clientIpHeader: string;
  staticDir: string | null;
  maxRooms: number;
  startDelayMs: number;
  lagCreditMs: number;
  graceScale: number;
  createPerMinute: number;
  joinPerMinute: number;
  logLevel: string;
}

export function loadConfig(): Config {
  return {
    port: int('PORT', 8080),
    host: process.env.HOST || '0.0.0.0',
    production: process.env.NODE_ENV === 'production',
    databaseUrl: process.env.DATABASE_URL || null,
    sqlitePath: process.env.SQLITE_PATH || './data/regnum.db',
    allowedOrigins: (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean),
    trustProxy: int('TRUST_PROXY', 0),
    clientIpHeader: (process.env.CLIENT_IP_HEADER || '').toLowerCase(),
    staticDir: process.env.STATIC_DIR ?? null,
    maxRooms: int('MAX_ROOMS', 5000),
    startDelayMs: int('START_DELAY_MS', 4000),
    lagCreditMs: int('LAG_CREDIT_MS', 200),
    graceScale: int('ABANDON_GRACE_PERCENT', 100) / 100,
    createPerMinute: int('CREATE_PER_MINUTE', 12),
    joinPerMinute: int('JOIN_PER_MINUTE', 30),
    logLevel: process.env.LOG_LEVEL || 'info',
  };
}
