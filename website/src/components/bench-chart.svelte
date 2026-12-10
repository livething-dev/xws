<script lang="ts">
  import type { Scenario, Series } from '../data/benchmarks';

  interface Props {
    scenarios: Scenario[];
    series: Series[];
  }

  let { scenarios, series }: Props = $props();
  let selected = $state(0);
  let tabs: HTMLButtonElement[] = $state([]);

  const scenario = $derived(scenarios[selected]!);
  const max = $derived(Math.max(...Object.values(scenario.values)));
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
    selected = (next + scenarios.length) % scenarios.length;
    tabs[selected]?.focus();
  }
</script>

<div>
  <!-- svelte-ignore a11y_interactive_supports_focus -->
  <div
    class="-mx-1 flex [scrollbar-width:none] gap-x-5 overflow-x-auto border-b border-rule px-1"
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
        class="-mb-px flex-none cursor-pointer border-b-2 border-transparent py-3 text-[0.9375rem] text-muted transition-colors hover:text-ink aria-selected:border-cobalt aria-selected:text-ink"
        onclick={() => (selected = index)}
      >
        {item.tab}
      </button>
    {/each}
  </div>

  <div id="bench-panel" role="tabpanel" aria-labelledby="tab-{scenario.id}" class="pt-6">
    <p class="mb-8 text-muted">{scenario.title}</p>
    <ul class="grid gap-6">
      {#each series as line (line.key)}
        {@const value = scenario.values[line.key]}
        <li class="grid grid-cols-[1fr_auto] items-baseline gap-x-4 gap-y-2">
          <span>
            <span class="font-mono text-[0.9375rem] font-medium">{line.name}</span>
            <span class="ml-2 text-sm text-muted">{line.note}</span>
          </span>
          <span class="font-mono text-[0.9375rem] tabular-nums">
            {compact.format(value)}<span class="text-muted">/s</span>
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
              {line.key === 'ws' ? 'baseline' : times(value, scenario.values.ws)}
            </span>
          </span>
        </li>
      {/each}
    </ul>
  </div>
</div>
