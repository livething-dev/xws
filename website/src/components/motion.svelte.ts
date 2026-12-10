/** Whether the reader asked for less motion, kept current. `ms(n)` is 0 when they did. */
export function reducedMotion(): { readonly reduce: boolean; ms(duration: number): number } {
  let reduce = $state(false);

  $effect(() => {
    const query = matchMedia('(prefers-reduced-motion: reduce)');

    function update(): void {
      reduce = query.matches;
    }

    update();
    query.addEventListener('change', update);

    return () => query.removeEventListener('change', update);
  });

  return {
    get reduce() {
      return reduce;
    },
    ms: (duration) => (reduce ? 0 : duration),
  };
}
