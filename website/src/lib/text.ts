/** Sets `names` in our own copy as code. Only for text we write, never for user input. */
export function inline(text: string): string {
  return text.replace(/`([^`]+)`/g, '<code>$1</code>');
}

/** The Shiki themes of every code block, switched by the CSS of the system theme. */
export const codeThemes = { light: 'github-light-default', dark: 'github-dark-default' } as const;
