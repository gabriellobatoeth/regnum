import type { Color, ErrorCode, RoomSummary, SeatCredentials, TimeControl } from '@regnum/shared';
import { t } from '@/i18n';

export class ApiError extends Error { constructor(readonly code: ErrorCode | 'network') { super(code); } }
export const errorText = (e: unknown): string => {
  const code = e instanceof ApiError ? e.code : 'generic';
  return (t.errors as Record<string, string>)[code] ?? t.errors.generic;
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try { res = await fetch(path, { ...init, signal: AbortSignal.timeout(15_000) }); } catch { throw new ApiError('network'); }
  const body = await res.json().catch(() => null) as { error?: ErrorCode } | T | null;
  if (!res.ok) throw new ApiError((body as { error?: ErrorCode })?.error ?? 'server-busy');
  return body as T;
}
const post = <T>(path: string, body: unknown) => request<T>(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

export const createRoom = (nickname: string, color: Color | 'random', timeControl: TimeControl) => post<SeatCredentials>('/api/rooms', { nickname, color, timeControl });
export const joinRoom = (id: string, nickname: string) => post<SeatCredentials>(`/api/rooms/${id}/join`, { nickname });
export const getRoom = (id: string) => request<RoomSummary>(`/api/rooms/${id}`);

// ── Credenciais por sala, guardadas só neste navegador ───────────────────────
const KEY = 'regnum.seats';
type Seats = Record<string, { token: string; at: number }>;
/** Sem armazenamento (navegação restrita), a credencial vale enquanto a aba estiver aberta. */
let memory: Seats | null = null;
const read = (): Seats => { if (memory) return memory; try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Seats; } catch { return {}; } };
const write = (s: Seats) => { try { localStorage.setItem(KEY, JSON.stringify(s)); memory = null; } catch { memory = s; } };
export function saveSeat(s: SeatCredentials) {
  const all = Object.entries({ ...read(), [s.roomId]: { token: s.token, at: Date.now() } }).sort((a, b) => b[1].at - a[1].at).slice(0, 12);
  write(Object.fromEntries(all));
}
export const seatToken = (roomId: string): string | null => read()[roomId]?.token ?? null;
export function dropSeat(roomId: string) { const s = read(); delete s[roomId]; write(s); }

export const inviteUrl = (roomId: string) => `${location.origin}/sala/${roomId}`;
/** Aceita o link completo ou apenas o código da sala. */
export const parseInvite = (text: string): string | null => /(?:^|\/sala\/)([A-Za-z0-9_-]{22})(?:[/?#].*)?$/.exec(text.trim())?.[1] ?? null;
