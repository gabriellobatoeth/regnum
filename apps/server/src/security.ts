import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';

/** 128 bits: identificador de sala não enumerável. */
export const newRoomId = () => randomBytes(16).toString('base64url');
/** 256 bits: credencial individual de cada jogador. Só o hash é persistido. */
export const newToken = () => randomBytes(32).toString('base64url');
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a, 'hex'), y = Buffer.from(b, 'hex');
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

/**
 * Sem lista explícita, aceita apenas a própria origem. Requisições sem cabeçalho Origin
 * (GET de mesma origem, clientes não navegadores) passam: a autorização real é o token.
 */
export function originAllowed(origin: string | undefined, host: string | undefined, allowed: string[]): boolean {
  if (!origin) return true;
  if (allowed.length) return allowed.includes(origin.replace(/\/$/, ''));
  try { return new URL(origin).host === host; } catch { return false; }
}

/** IP que identifica o visitante nos limites de requisição: o do cabeçalho da borda, se válido; senão, o da conexão. */
export function clientIp(headers: Record<string, string | string[] | undefined>, header: string, fallback: string): string {
  const value = header ? headers[header] : undefined;
  return typeof value === 'string' && isIP(value.trim()) ? value.trim() : fallback;
}

/** Balde de fichas para limitar eventos por conexão. */
export class TokenBucket {
  private tokens: number;
  private last: number;
  constructor(private capacity: number, private perSecond: number, now = Date.now()) {
    this.tokens = capacity;
    this.last = now;
  }
  take(now = Date.now()): boolean {
    this.tokens = Math.min(this.capacity, this.tokens + ((now - this.last) / 1000) * this.perSecond);
    this.last = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}
