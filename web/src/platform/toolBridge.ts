// Exposes the command registry to the Go/native side so AI tools can call it.

import { executeCommand, COMMAND_NAMES } from "../editor/commands";

interface NativeWireBridge {
  send(event: string, json: string): void;
  on(event: string, handler: (data: unknown) => void): void;
}

const CALL_EVENT = "pdfForms.toolCall";
const RESULT_EVENT = "pdfForms.toolResult";

let wired = false;

function getBridge(): NativeWireBridge | null {
  if (typeof window === "undefined") return null;
  const bridge = (window as unknown as { __nv?: NativeWireBridge }).__nv;
  if (!bridge || typeof bridge.send !== "function" || typeof bridge.on !== "function") return null;
  return bridge;
}

export function wireToolBridge(): void {
  if (wired) return;
  const bridge = getBridge();
  if (!bridge) return;
  wired = true;
  bridge.on(CALL_EVENT, (data: unknown) => {
    void (async () => {
      const msg = typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {};
      const id = typeof msg.id === "string" ? msg.id : "";
      const name = typeof msg.name === "string" ? msg.name : "";
      const args = msg.args;
      let payload: unknown;
      if (!id || !name) {
        payload = { id, ok: false, error: "Invalid tool call" };
      } else if (name === "tool.list") {
        payload = { id, ok: true, data: { commands: [...COMMAND_NAMES] } };
      } else {
        const result = await executeCommand(name, args);
        payload = { id, ...result };
      }
      bridge.send(RESULT_EVENT, JSON.stringify(payload));
    })();
  });
}
