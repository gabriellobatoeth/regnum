/** Símbolo original: a coroa medieval é a cabeça do próprio rei de xadrez. */
export function Mark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 64 84" className={className} fill="currentColor" role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <path d="M30.7 3h2.6v4.6H38v2.6h-4.7v6.3h-2.6v-6.3H26V7.600h4.700z" />
      <path d="M12.500 21.500l9.900 8.400L32 17.500l9.600 12.400 9.900-8.400-5.800 18.300H18.300z" />
      <path d="M18.700 42.400h26.600v2.500H18.700z" />
      <path d="M21.300 47.600h21.400c-2.700 8.600-.5 15.400 5.300 21.200H16c5.800-5.800 8-12.600 5.300-21.200z" />
      <path d="M13 71.500h38v2.500H13zM10 76.700h44V81H10z" />
    </svg>
  );
}
