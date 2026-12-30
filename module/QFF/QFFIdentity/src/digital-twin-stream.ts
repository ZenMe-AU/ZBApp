import type { TwinProgress } from "../../IDT/func/src/contracts.ts";

export async function readTwinStream(response: Response, onProgress: (event: TwinProgress) => void): Promise<unknown> {
  if (!response.body) throw Error("The digital twin response was interrupted. Please retry.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "", result: unknown, complete = false;
  function consume(line: string) {
    if (!line.trim()) return;
    if (complete) throw Error("Unexpected data after the digital twin response.");
    const event = JSON.parse(line);
    if (event.type === "error") throw Error(typeof event.error === "string" ? event.error : "The digital twin request failed.");
    if (event.type === "result") { result = event.data; complete = true; return; }
    const data = event.data;
    if (event.type !== "progress" || !data ||
      !( ["loading", "generating", "reviewing"].includes(data.stage) ||
        (data.stage === "tool" && ["read_profile", "read_preferences", "read_observations", "unavailable_tool"].includes(data.tool) && ["running", "ok", "denied", "error"].includes(data.status)))) {
      throw Error("Invalid digital twin progress update.");
    }
    onProgress(data);
  }
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      if (buffer.length > 1024 * 1024) throw Error("The digital twin response is too large.");
      let end: number;
      while ((end = buffer.indexOf("\n")) >= 0) { consume(buffer.slice(0, end)); buffer = buffer.slice(end + 1); }
      if (done) break;
    }
    consume(buffer);
    if (!complete) throw Error("The digital twin response was interrupted. Please retry.");
    return result;
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}

export function progressLabel(event: TwinProgress): string {
  if (event.stage === "tool") return ({ running: "Checking relevant information…", ok: "Information checked", denied: "Information request unavailable", error: "Could not retrieve information" })[event.status];
  return ({ loading: "Loading relevant information…", generating: "Preparing a response…", reviewing: "Checking the response…" })[event.stage];
}
