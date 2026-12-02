/** Collects lookups made in the same tick into as few requests as possible. */
export function createBatcher(load: (ids: string[]) => Promise<Record<string, boolean>>, size: number) {
  let waiting = new Map<string, { resolve: (value: boolean) => void; reject: (error: unknown) => void }[]>();

  async function flush() {
    const batch = waiting;
    waiting = new Map();
    const ids = [...batch.keys()];
    for (let start = 0; start < ids.length; start += size) {
      const chunk = ids.slice(start, start + size);
      load(chunk).then(
        (result) => chunk.forEach((id) => batch.get(id)!.forEach((w) => w.resolve(!!result[id]))),
        (error) => chunk.forEach((id) => batch.get(id)!.forEach((w) => w.reject(error))),
      );
    }
  }

  return (id: string) =>
    new Promise<boolean>((resolve, reject) => {
      if (waiting.size === 0) setTimeout(flush, 10);
      waiting.set(id, [...(waiting.get(id) ?? []), { resolve, reject }]);
    });
}
