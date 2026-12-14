/** Order concurrent snapshot publications by start generation, not by
 * latest start alone. A companion poll must not starve an active read.
 * Once a newer snapshot publishes, older reads cannot publish or start
 * further signing batches. Aborted transports remain in caller accounting.
 */
export function beginOrderedSnapshot(
  started: { current: number },
  published: { current: number },
  signal?: AbortSignal,
) {
  const generation = ++started.current;
  const canPublish = () => !signal?.aborted && generation > published.current;
  return {
    canPublish,
    publish(commit: () => void): boolean {
      if (!canPublish()) return false;
      published.current = generation;
      commit();
      return true;
    },
  };
}
