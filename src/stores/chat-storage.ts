import { createJSONStorage, type PersistStorage, type StateStorage, type StorageValue } from "zustand/middleware";

function sameState<S extends object>(a: StorageValue<S>, b: StorageValue<S>): boolean {
  const keys = Object.keys(b.state) as (keyof S)[];
  return (
    a.version === b.version &&
    keys.length === Object.keys(a.state).length &&
    keys.every((key) => Object.is(a.state[key], b.state[key]))
  );
}

/**
 * Saves only when something to be saved has changed. Zustand saves after every change to the store,
 * including each new piece of a reply. That used to turn every saved chat into JSON and encrypt it each
 * time, so it got slower as chats were added. Store updates never edit arrays in place, so comparing
 * references is enough. Nothing is delayed, so no change can be lost if the app closes.
 */
export function createChangeOnlyStorage<S extends object>(storage: StateStorage): PersistStorage<S> {
  const json = createJSONStorage<S>(() => storage)!;
  let saved: StorageValue<S> | null = null;
  return {
    getItem: json.getItem,
    setItem: async (name, value) => {
      if (saved && sameState(saved, value)) return;
      saved = value;
      try {
        await json.setItem(name, value);
      } catch (error) {
        // Not saved, so the next change tries again.
        if (saved === value) saved = null;
        throw error;
      }
    },
    removeItem: (name) => {
      saved = null;
      return json.removeItem(name);
    },
  };
}
