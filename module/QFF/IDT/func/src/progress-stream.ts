import type { TwinProgress } from "./contracts.ts";
import { TwinError } from "./http.ts";

// One request owns one stream. Disconnecting stops delivery, not history persistence.
export function progressStream<T>(run: (emit: (event: TwinProgress) => void) => Promise<T>) {
  let closed = false;
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: unknown) => { if (!closed) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n")); };
      void (async () => {
        try { send({ type: "result", data: await run(data => send({ type: "progress", data })) }); }
        catch (error) { send({ type: "error", error: error instanceof TwinError ? error.message : "The digital twin request failed. Please retry." }); }
        finally { if (!closed) { closed = true; controller.close(); } }
      })();
    },
    cancel() { closed = true; },
  });
}
