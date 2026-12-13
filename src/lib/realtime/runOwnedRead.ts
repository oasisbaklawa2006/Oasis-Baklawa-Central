/** The latest-started request owns publication and loading cleanup.
 * Keep the promise pending until the real transport settles.
 */
export async function runOwnedRead(
  generationRef: { current: number },
  signal: AbortSignal | undefined,
  read: (canPublish: () => boolean) => Promise<void>,
  onSettled: () => void,
): Promise<void> {
  if (signal?.aborted) return;
  const generation = ++generationRef.current;
  const ownsGeneration = () => generationRef.current === generation;
  try {
    await read(() => ownsGeneration() && !signal?.aborted);
  } finally {
    if (ownsGeneration()) onSettled();
  }
}
