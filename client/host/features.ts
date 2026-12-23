type Cleanup = () => void | Promise<void>;

// Install and unload each feature independently so a changed host API only affects its callers.
export function features() {
  const cleanups: Cleanup[] = [];
  function add(name: string, install: () => Cleanup) {
    try {
      const stop = install();
      cleanups.push(async () => {
        try {
          await stop();
        } catch (error) {
          console.warn("[better-builtin-diff] Could not unload " + name, error);
        }
      });
      return true;
    } catch (error) {
      console.warn("[better-builtin-diff] Could not start " + name, error);
      return false;
    }
  }
  return {
    add,
    async dispose() {
      await Promise.all(
        cleanups
          .splice(0)
          .reverse()
          .map((stop) => stop())
      );
    },
  };
}
