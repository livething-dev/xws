<script lang="ts">
  import amp from '../icons/agents/amp.svg?raw';
  import claudeCode from '../icons/agents/claude-code.svg?raw';
  import codex from '../icons/agents/codex.svg?raw';
  import cursor from '../icons/agents/cursor.svg?raw';
  import geminiCli from '../icons/agents/gemini-cli.svg?raw';
  import githubCopilot from '../icons/agents/github-copilot.svg?raw';
  import opencode from '../icons/agents/opencode.svg?raw';
  import windsurf from '../icons/agents/windsurf.svg?raw';

  interface Props {
    differencesUrl: string;
  }

  let { differencesUrl }: Props = $props();

  const agents = [
    { name: 'Claude Code', icon: claudeCode },
    { name: 'Codex', icon: codex },
    { name: 'Cursor', icon: cursor },
    { name: 'GitHub Copilot', icon: githubCopilot },
    { name: 'Gemini CLI', icon: geminiCli },
    { name: 'Windsurf', icon: windsurf },
    { name: 'Amp', icon: amp },
    { name: 'OpenCode', icon: opencode },
  ];

  let copied = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  const prompt = $derived(
    `Switch this project from the ws package to xws, a drop-in replacement. ` +
      `Install xws and keep ws, which xws needs as a peer dependency. ` +
      `Change every import and require of 'ws' to 'xws', type imports too. ` +
      `Then read ${differencesUrl} and find code that exits the process right after send() ` +
      `or writes to the raw socket between sends; call socket.flush() before it. ` +
      `If the project has tests, run them to check that nothing broke.`,
  );

  async function copy(): Promise<void> {
    await navigator.clipboard.writeText(prompt);
    copied = true;
    clearTimeout(timer);
    timer = setTimeout(() => (copied = false), 1500);
  }
</script>

<div class="rounded-xl bg-chip p-5">
  <ul class="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted" aria-label="Works with">
    {#each agents as agent (agent.name)}
      <li class="flex items-center gap-1.5">
        <span class="size-4 flex-none [&>svg]:size-full" aria-hidden="true">
          {@html agent.icon}
        </span>
        {agent.name}
      </li>
    {/each}
  </ul>

  <p class="mt-5 rounded-lg bg-paper p-5 font-mono text-sm leading-relaxed break-words">
    {prompt}
  </p>
  <button
    type="button"
    class="mt-4 cursor-pointer rounded-lg bg-ink px-4 py-2 text-sm font-medium text-paper transition-opacity hover:opacity-90"
    onclick={copy}
  >
    {copied ? 'Copied' : 'Copy the prompt'}
  </button>
</div>
