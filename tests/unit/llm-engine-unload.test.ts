import { describe, expect, it, vi } from "vitest";
import { LLMEngine } from "@/ai/llm-engine";

/** A stand-in for the native LLMModule whose generate() finishes only when told to. */
function fakeModule() {
  let finish: (text: string) => void = () => {};
  const module = {
    generate: vi.fn(
      () =>
        new Promise<string>((resolve) => {
          finish = resolve;
        }),
    ),
    interrupt: vi.fn(),
    delete: vi.fn(),
  };
  return { module, finish: (text = "") => finish(text) };
}

function loadedEngine(module: unknown) {
  const engine = new LLMEngine();
  Object.assign(engine as unknown as Record<string, unknown>, { llm: module, isLoaded: true });
  return engine;
}

// Play crash (Kyocera URBANO V04, 0.12.0): unload() freed the model while a reply was still being
// generated, and the native destructor crashed (Module::~Module from LLM::unload).
describe("LLMEngine.unload", () => {
  it("frees the model right away when nothing is generating", () => {
    const { module } = fakeModule();
    loadedEngine(module).unload();
    expect(module.delete).toHaveBeenCalledOnce();
  });

  it("stops a reply in progress and frees the model only after it returns", async () => {
    const { module, finish } = fakeModule();
    const engine = loadedEngine(module);
    const reply = engine.generate([{ id: "1", role: "user", content: "Hi", createdAt: 0 }]);
    await vi.waitFor(() => expect(module.generate).toHaveBeenCalled());

    engine.unload();
    expect(module.interrupt).toHaveBeenCalled();
    expect(module.delete).not.toHaveBeenCalled();

    finish("partial");
    await expect(reply).resolves.toBe("partial");
    expect(module.delete).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(module.delete).toHaveBeenCalledOnce(), { timeout: 3000 });
  });

  // Play crash (Samsung Galaxy A50, Android 11, 0.12.0): the same Module::~Module crash from a tap that
  // unloaded the model. The native runner can still be finishing just after generate() returns.
  it("waits a moment after a reply that has just finished before freeing the model", async () => {
    const { module, finish } = fakeModule();
    const engine = loadedEngine(module);
    const reply = engine.generate([{ id: "1", role: "user", content: "Hi", createdAt: 0 }]);
    await vi.waitFor(() => expect(module.generate).toHaveBeenCalled());
    finish("done");
    await reply;

    const started = Date.now();
    engine.unload();
    expect(module.delete).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(module.delete).toHaveBeenCalledOnce(), { timeout: 3000 });
    expect(Date.now() - started).toBeGreaterThanOrEqual(LLMEngine.DISPOSE_SETTLE_MS - 50);
  });

  // React Native stops setTimeout while the app is in the background, so leaving the app during a download
  // right after a reply must wait with the native delay, or the model stays loaded until the app comes back.
  it("uses the background-safe delay for the wait after a reply, when one is set", async () => {
    const { module, finish } = fakeModule();
    const engine = loadedEngine(module);
    let release: () => void = () => {};
    const delay = vi.fn(() => new Promise<void>((r) => (release = r)));
    engine.setBackgroundSafeDelay(delay);
    const reply = engine.generate([{ id: "1", role: "user", content: "Hi", createdAt: 0 }]);
    await vi.waitFor(() => expect(module.generate).toHaveBeenCalled());
    finish("done");
    await reply;

    engine.unload();
    await vi.waitFor(() => expect(delay).toHaveBeenCalledOnce());
    const [ms] = delay.mock.calls[0] as unknown as [number];
    expect(ms).toBeGreaterThan(0);
    expect(ms).toBeLessThanOrEqual(LLMEngine.DISPOSE_SETTLE_MS);
    expect(module.delete).not.toHaveBeenCalled();
    release();
    await vi.waitFor(() => expect(module.delete).toHaveBeenCalledOnce());
  });

  it("falls back to setTimeout when the background-safe delay isn't available", async () => {
    const { module, finish } = fakeModule();
    const engine = loadedEngine(module);
    engine.setBackgroundSafeDelay(() => null);
    const reply = engine.generate([{ id: "1", role: "user", content: "Hi", createdAt: 0 }]);
    await vi.waitFor(() => expect(module.generate).toHaveBeenCalled());
    finish("done");
    await reply;
    engine.unload();
    expect(module.delete).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(module.delete).toHaveBeenCalledOnce(), { timeout: 3000 });
  });

  it("frees the model once even if unload is called again while waiting", async () => {
    const { module, finish } = fakeModule();
    const engine = loadedEngine(module);
    const reply = engine.generate([{ id: "1", role: "user", content: "Hi", createdAt: 0 }]);
    await vi.waitFor(() => expect(module.generate).toHaveBeenCalled());
    engine.unload();
    engine.unload();
    finish();
    await reply;
    await vi.waitFor(() => expect(module.delete).toHaveBeenCalledOnce(), { timeout: 3000 });
  });
});

// Seen testing 0.14.0: a run whose caller timed out kept going, and the next request failed with
// "The model is currently generating" (code 104).
describe("LLMEngine.generate while a previous run is still going", () => {
  it("stops the previous run and waits for it before starting the next", async () => {
    const { module, finish } = fakeModule();
    const engine = loadedEngine(module);
    const message = [{ id: "1", role: "user" as const, content: "Hi", createdAt: 0 }];
    const first = engine.generate(message);
    await vi.waitFor(() => expect(module.generate).toHaveBeenCalledTimes(1));

    const second = engine.generate(message);
    await new Promise((r) => setTimeout(r, 0));
    expect(module.interrupt).toHaveBeenCalled();
    expect(module.generate).toHaveBeenCalledTimes(1);

    finish("first");
    await first;
    await vi.waitFor(() => expect(module.generate).toHaveBeenCalledTimes(2));
    finish("second");
    await expect(second).resolves.toBe("second");
  });

  const message = [{ id: "1", role: "user" as const, content: "Hi", createdAt: 0 }];
  /** Sends text to whichever reply is listening, as the model's token callback does. */
  const write = (engine: LLMEngine, text: string) =>
    (engine as unknown as { streamCallback: ((t: string) => void) | null }).streamCallback?.(text);

  // Chat counts new text to tell whether a reply is stuck, so a reply that shows none would be stopped.
  it("sends each reply's text only to that reply", async () => {
    const { module, finish } = fakeModule();
    const engine = loadedEngine(module);
    const firstText = vi.fn();
    const secondText = vi.fn();
    const first = engine.generate(message, firstText);
    await vi.waitFor(() => expect(module.generate).toHaveBeenCalledTimes(1));
    const second = engine.generate(message, secondText);
    await new Promise((r) => setTimeout(r, 0));

    write(engine, "end of the first");
    finish("first");
    await first;
    await vi.waitFor(() => expect(module.generate).toHaveBeenCalledTimes(2));
    write(engine, "start of the second");
    finish("second");
    await second;

    expect(firstText.mock.calls).toEqual([["end of the first"]]);
    expect(secondText.mock.calls).toEqual([["start of the second"]]);
  });

  it("doesn't start a reply its caller gave up on, and starts the next one once", async () => {
    const { module, finish } = fakeModule();
    const engine = loadedEngine(module);
    const first = engine.generate(message);
    await vi.waitFor(() => expect(module.generate).toHaveBeenCalledTimes(1));

    const abort = new AbortController();
    const abandoned = engine.generate(message, undefined, abort.signal);
    const abandonedError = expect(abandoned).rejects.toThrow("cancelled before it started");
    abort.abort();
    const next = engine.generate(message);

    finish("first");
    await first;
    await abandonedError;
    await vi.waitFor(() => expect(module.generate).toHaveBeenCalledTimes(2));
    finish("next");
    await expect(next).resolves.toBe("next");
    expect(module.generate).toHaveBeenCalledTimes(2);
  });

  it("never runs two waiting replies at the same time", async () => {
    let running = 0;
    let most = 0;
    const finishers: (() => void)[] = [];
    const module = {
      generate: vi.fn(() => {
        running += 1;
        most = Math.max(most, running);
        return new Promise<string>((resolve) => {
          finishers.push(() => {
            running -= 1;
            resolve("ok");
          });
        });
      }),
      interrupt: vi.fn(),
      delete: vi.fn(),
    };
    const engine = loadedEngine(module);
    const first = engine.generate(message);
    await vi.waitFor(() => expect(finishers).toHaveLength(1));
    const second = engine.generate(message);
    const third = engine.generate(message);
    for (let i = 0; i < 3; i++) {
      await vi.waitFor(() => expect(finishers.length).toBeGreaterThan(i), { timeout: 3000 });
      finishers[i]!();
    }
    await Promise.all([first, second, third]);
    expect(most).toBe(1);
  });
});

describe("LLMEngine requests whose caller gave up", () => {
  const message = [{ id: "1", role: "user" as const, content: "Hi", createdAt: 0 }];

  it.each(["generate", "generateWithMaxTokens"] as const)(
    "%s doesn't stop the next reply after a busy retry",
    async (method) => {
      const { module, finish } = fakeModule();
      const normal = module.generate.getMockImplementation()!;
      module.generate.mockImplementationOnce(() =>
        Promise.reject(Object.assign(new Error("The model is currently generating"), { code: 104 })),
      );
      module.generate.mockImplementation(normal);
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const engine = loadedEngine(module);
      const abort = new AbortController();
      const abandoned =
        method === "generate"
          ? engine.generate(message, undefined, abort.signal)
          : engine.generateWithMaxTokens(message, 150, undefined, abort.signal);
      const abandonedError = expect(abandoned).rejects.toThrow("cancelled before it started");
      // It got the busy error and is waiting to try again.
      await vi.waitFor(() => expect(warn).toHaveBeenCalled());
      abort.abort();
      // The next reply is already running when it wakes up (its first retry is after 150 ms).
      Object.assign(engine as unknown as Record<string, unknown>, { lastInterruptAtMs: 0 });
      const next = engine.generate(message);
      await vi.waitFor(() => expect(module.generate).toHaveBeenCalledTimes(2));
      module.interrupt.mockClear();

      await abandonedError;
      expect(module.interrupt).not.toHaveBeenCalled();
      finish("whole reply");
      await expect(next).resolves.toBe("whole reply");
      expect(engine.lastRunEndedEarly).toBeNull();
      warn.mockRestore();
    },
  );
});

describe("LLMEngine.lastRunEndedEarly", () => {
  const message = [{ id: "1", role: "user" as const, content: "Hi", createdAt: 0 }];

  it.each(["interrupt", "unload"] as const)("is \"stopped\" for a reply cut short by %s()", async (how) => {
    const { module, finish } = fakeModule();
    const engine = loadedEngine(module);
    const reply = engine.generate(message);
    await vi.waitFor(() => expect(module.generate).toHaveBeenCalled());
    expect(engine.lastRunEndedEarly).toBeNull();
    engine[how]();
    finish("part");
    await reply;
    expect(engine.lastRunEndedEarly).toBe("stopped");
  });

  it("is \"repeating\" when the reply kept repeating itself, unless it was also stopped", async () => {
    const { module, finish } = fakeModule();
    const engine = loadedEngine(module);
    const reply = engine.generate(message);
    await vi.waitFor(() => expect(module.generate).toHaveBeenCalled());
    const write = (text: string) =>
      (engine as unknown as { streamCallback: ((t: string) => void) | null }).streamCallback?.(text);
    write("He kept the maps in a box. ");
    expect(engine.lastRunEndedEarly).toBeNull();
    write("maps showing where certain types of animals could be found near the coastline - ".repeat(6));
    expect(module.interrupt).toHaveBeenCalledOnce();
    expect(engine.lastRunEndedEarly).toBe("repeating");
    engine.interrupt();
    expect(engine.lastRunEndedEarly).toBe("stopped");
    finish("part");
    await reply;
  });

  it("is null again for the next reply", async () => {
    const { module, finish } = fakeModule();
    const engine = loadedEngine(module);
    const first = engine.generate(message);
    await vi.waitFor(() => expect(module.generate).toHaveBeenCalledTimes(1));
    engine.interrupt();
    finish("part");
    await first;
    // No reply is running, so this doesn't count.
    const second = engine.generate(message);
    await vi.waitFor(() => expect(module.generate).toHaveBeenCalledTimes(2), { timeout: 3000 });
    finish("whole");
    await second;
    engine.interrupt();
    expect(engine.lastRunEndedEarly).toBeNull();
  });
});
