import { ptBR } from './pt-BR';

type Widen<T> = { readonly [K in keyof T]: T[K] extends string ? string : Widen<T[K]> };
/** Formato que todo idioma precisa cumprir. Para acrescentar um, crie o arquivo e registre em `LOCALES`. */
export type Dictionary = Widen<typeof ptBR>;

const LOCALES: Record<string, Dictionary> = { 'pt-BR': ptBR };
export const locale = 'pt-BR';
export const t: Dictionary = LOCALES[locale]!;
