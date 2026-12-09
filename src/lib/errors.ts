/** The text of an error to show the user, without the prefix Electron adds to errors thrown by an IPC handler. */
export function errorMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '');
}
