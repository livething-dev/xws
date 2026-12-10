<script lang="ts">
  import { cubicOut } from 'svelte/easing';
  import { fade, fly } from 'svelte/transition';
  import { reducedMotion } from './motion.svelte.js';

  const commands = {
    npm: 'npm i xws ws',
    pnpm: 'pnpm add xws ws',
    yarn: 'yarn add xws ws',
    bun: 'bun add xws ws',
  };

  type Manager = keyof typeof commands;

  const managers = Object.keys(commands) as Manager[];
  const id = $props.id();
  const motion = reducedMotion();

  let manager: Manager = $state('npm');
  let open = $state(false);
  let active = $state(0);
  let copied = $state(false);
  let button: HTMLButtonElement | undefined = $state();
  let list: HTMLUListElement | undefined = $state();
  let timer: ReturnType<typeof setTimeout> | undefined;

  $effect(() => {
    if (open) list?.focus();
  });

  function show(): void {
    active = managers.indexOf(manager);
    open = true;
  }

  function choose(index: number): void {
    manager = managers[index]!;
    open = false;
    button?.focus();
  }

  function onButtonKey(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      show();
    }
  }

  function onListKey(event: KeyboardEvent): void {
    const last = managers.length - 1;

    if (event.key === 'ArrowDown') active = active === last ? 0 : active + 1;
    else if (event.key === 'ArrowUp') active = active === 0 ? last : active - 1;
    else if (event.key === 'Home') active = 0;
    else if (event.key === 'End') active = last;
    else if (event.key === 'Enter' || event.key === ' ') choose(active);
    else if (event.key === 'Escape') choose(managers.indexOf(manager));
    else if (event.key === 'Tab') open = false;

    if (event.key !== 'Tab') event.preventDefault();
  }

  function onWindowPointer(event: PointerEvent): void {
    const target = event.target as Node;

    if (open && !list?.contains(target) && !button?.contains(target)) open = false;
  }

  async function copy(): Promise<void> {
    await navigator.clipboard.writeText(commands[manager]);
    copied = true;
    clearTimeout(timer);
    timer = setTimeout(() => (copied = false), 1500);
  }
</script>

<svelte:window onpointerdown={onWindowPointer} />

<div class="inline-flex max-w-full items-stretch rounded-lg bg-chip font-mono text-[0.9375rem]">
  <div class="relative flex">
    <button
      bind:this={button}
      type="button"
      class="flex cursor-pointer items-center gap-2 rounded-l-lg py-3 pr-3 pl-4 text-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-cobalt"
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls="{id}-list"
      aria-label="Package manager: {manager}"
      onclick={() => (open ? (open = false) : show())}
      onkeydown={onButtonKey}
    >
      {manager}
      <svg
        class={[
          'size-3 transition-transform duration-200 motion-reduce:transition-none',
          open && 'rotate-180',
        ]}
        viewBox="0 0 12 12"
        fill="none"
        aria-hidden="true"
      >
        <path d="m3 4.5 3 3 3-3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
      </svg>
    </button>

    {#if open}
      <ul
        bind:this={list}
        id="{id}-list"
        role="listbox"
        tabindex="-1"
        aria-label="Package manager"
        aria-activedescendant="{id}-{managers[active]}"
        class="absolute top-full left-0 z-30 mt-2 min-w-full rounded-lg border border-rule bg-paper p-1 shadow-lg shadow-black/10 outline-none"
        onkeydown={onListKey}
        in:fly={{ y: -6, duration: motion.ms(160), easing: cubicOut }}
        out:fade={{ duration: motion.ms(100) }}
      >
        {#each managers as name, index (name)}
          <li
            id="{id}-{name}"
            role="option"
            aria-selected={name === manager}
            class={[
              'flex cursor-pointer items-center justify-between gap-6 rounded-md px-3 py-1.5 transition-colors',
              index === active ? 'bg-chip text-ink' : 'text-muted',
            ]}
            onpointermove={() => (active = index)}
            onclick={() => choose(index)}
          >
            {name}
            {#if name === manager}
              <svg class="size-3.5 text-cobalt" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="m3.5 8.5 3 3 6-7"
                  stroke="currentColor"
                  stroke-width="1.5"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  </div>

  <code class="grid min-w-0 border-l border-rule py-3 pr-2 pl-4">
    {#key manager}
      <span class="col-start-1 row-start-1 truncate" in:fade={{ duration: motion.ms(180) }}>
        {commands[manager]}
      </span>
    {/key}
  </code>
  <button
    type="button"
    class="grid w-11 flex-none cursor-pointer place-items-center rounded-r-lg text-muted hover:text-ink"
    onclick={copy}
  >
    <span class="sr-only" aria-live="polite">{copied ? 'Copied' : 'Copy the command'}</span>
    {#if copied}
      <svg class="size-4 text-cobalt" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="m3.5 8.5 3 3 6-7"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    {:else}
      <svg class="size-4" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <rect
          x="5.5"
          y="5.5"
          width="8"
          height="8"
          rx="1.5"
          stroke="currentColor"
          stroke-width="1.5"
        />
        <path
          d="M10.5 3.5v-.5A1.5 1.5 0 0 0 9 1.5H4A1.5 1.5 0 0 0 2.5 3v5A1.5 1.5 0 0 0 4 9.5h.5"
          stroke="currentColor"
          stroke-width="1.5"
        />
      </svg>
    {/if}
  </button>
</div>
