export const NICKNAME_MAX = 20;

/**
 * Normaliza um apelido: remove caracteres de controle, invisíveis e de inversão
 * bidirecional (usados para falsificar identidade) e os que têm significado em HTML/PGN.
 */
export function sanitizeNickname(raw: string): string {
  const clean = raw
    .normalize('NFKC')
    .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Zl}\p{Zp}]/gu, '')
    .replace(/[<>"'`&\\[\]{}]/g, '')
    .replace(/\p{M}{3,}/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
  return Array.from(clean).slice(0, NICKNAME_MAX).join('').trim();
}
