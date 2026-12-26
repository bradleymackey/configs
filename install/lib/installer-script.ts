/**
 * Shell command that downloads an installer script, then runs it only if the
 * whole download worked. The usual `curl … | sh` and `sh -c "$(curl …)"` both
 * exit 0 when curl fails, so a machine that is offline would look set up.
 * The script keeps the caller's stdin, so it can still ask for a password.
 */
export function downloadAndRun(url: string, shell: string, args: string[] = []): string {
  const download = `script="$(curl --proto '=https' --tlsv1.2 -fsSL ${url})"`;
  return [download, '[ -n "$script" ]', [`exec ${shell} -c "$script" installer`, ...args].join(" ")].join(" && ");
}
