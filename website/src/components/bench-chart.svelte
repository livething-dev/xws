<script lang="ts">
  import { cubicOut } from 'svelte/easing';
  import { Tween } from 'svelte/motion';
  import { reducedMotion } from './motion.svelte.js';
  import type { Scenario, Series } from '../data/benchmarks';

  interface Props {
    scenarios: Scenario[];
    series: Series[];
  }

  let { scenarios, series }: Props = $props();
  let selected = $state(0);
  let tabs: HTMLButtonElement[] = $state([]);
  let underline = $state<{ left: number; width: number }>();

  const motion = reducedMotion();
  const scenario = $derived(scenarios[selected]!);
  const max = $derived(Math.max(...Object.values(scenario.values)));
  // The numbers count to the new tab's values in step with the bars.
  const shown = Tween.of(() => scenario.values, {
    duration: () => motion.ms(700),
    easing: cubicOut,
  });

  $effect(() => {
    const tab = tabs[selected];
    if (!tab) return;

    function measure(): void {
      underline = { left: tab.offsetLeft, width: tab.offsetWidth };
    }

    measure();
    // Again after the fonts load or the window resizes, since both move the tab.
    const observer = new ResizeObserver(measure);
    observer.observe(tab);

    return () => observer.disconnect();
  });

  // A link such as /#tab-compressed opens that tab.
  $effect(() => {
    function openFromHash(): void {
      const index = scenarios.findIndex((item) => `#tab-${item.id}` === location.hash);
      if (index !== -1) selected = index;
    }

    openFromHash();
    addEventListener('hashchange', openFromHash);

    return () => removeEventListener('hashchange', openFromHash);
  });

  function select(index: number): void {
    selected = index;
    history.replaceState(null, '', `#tab-${scenarios[index]!.id}`);
  }

  const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 });

  function times(value: number, base: number): string {
    const ratio = value / base;

    return Math.abs(ratio - 1) < 0.03 ? 'same as ws' : `${ratio.toFixed(1)}× ws`;
  }

  function onKeydown(event: KeyboardEvent): void {
    const moves: Record<string, number> = {
      ArrowRight: selected + 1,
      ArrowLeft: selected - 1,
      Home: 0,
      End: scenarios.length - 1,
    };

    const next = moves[event.key];
    if (next === undefined) return;

    event.preventDefault();
    select((next + scenarios.length) % scenarios.length);
    tabs[selected]?.focus();
  }
</script>

<div>
  <!-- svelte-ignore a11y_interactive_supports_focus -->
  <div
    class="relative -mx-1 flex [scrollbar-width:none] gap-x-5 overflow-x-auto border-b border-rule px-1"
    role="tablist"
    aria-label="App shape"
    onkeydown={onKeydown}
  >
    {#each scenarios as item, index (item.id)}
      <button
        bind:this={tabs[index]}
        id="tab-{item.id}"
        type="button"
        role="tab"
        aria-selected={index === selected}
        aria-controls="bench-panel"
        tabindex={index === selected ? 0 : -1}
        class={[
          '-mb-px flex-none cursor-pointer border-b-2 border-transparent py-3 text-[0.9375rem] text-muted transition-colors hover:text-ink aria-selected:text-ink',
          !underline && 'aria-selected:border-cobalt',
        ]}
        onclick={() => select(index)}
      >
        {item.tab}
      </button>
    {/each}
    {#if underline}
      <span
        class="absolute bottom-0 left-0 h-0.5 bg-cobalt transition-[translate,width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
        style:translate="{underline.left}px 0"
        style:width="{underline.width}px"
        aria-hidden="true"
      ></span>
    {/if}
  </div>

  <div id="bench-panel" role="tabpanel" aria-labelledby="tab-{scenario.id}" class="pt-6">
    <p class="mb-8 text-muted">{scenario.title}</p>
    <ul class="grid gap-6">
      {#each series as line (line.key)}
        {@const value = scenario.values[line.key]}
        {@const current = shown.current[line.key]}
        <li class="grid grid-cols-[1fr_auto] items-baseline gap-x-4 gap-y-2">
          <span>
            <span class="font-mono text-[0.9375rem] font-medium">{line.name}</span>
            <span class="ml-2 text-sm text-muted">{line.note}</span>
          </span>
          <span class="font-mono text-[0.9375rem] tabular-nums">
            {compact.format(current)}<span class="text-muted">/s</span>
          </span>
          <span class="col-span-full flex items-center gap-3">
            <span class="h-2.5 flex-1 overflow-hidden rounded-full bg-chip" aria-hidden="true">
              <span
                class="block h-full origin-left rounded-full transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none {line.key ===
                'ws'
                  ? 'bg-ws'
                  : 'bg-cobalt'}"
                style:transform="scaleX({value / max})"
              ></span>
            </span>
            <span class="w-24 text-right text-sm text-muted tabular-nums">
              {line.key === 'ws' ? 'baseline' : times(current, shown.current.ws)}
            </span>
          </span>
        </li>
      {/each}
    </ul>
  </div>
</div>
