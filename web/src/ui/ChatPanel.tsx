import { useEffect, useRef, useState } from "react";
import { abortChat, isNativeView, listChatModels, onChatEvent, sendChat } from "../platform/bridge";
import { renderMarkdown } from "./markdown";

interface ChatMessage {
  role: "user" | "assistant";
  text: string;
}

interface ChatPanelProps {
  open: boolean;
  onClose: () => void;
}

export function ChatPanel({ open, onClose }: ChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [runId, setRunId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [models, setModels] = useState<Array<{ providerID: string; id: string; name: string }>>([]);
  const [model, setModel] = useState("");
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return onChatEvent((ev) => {
      if (ev.type === "text") {
        setMessages((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          if (last && last.role === "assistant") {
            next[next.length - 1] = { ...last, text: ev.text ?? "" };
          } else {
            next.push({ role: "assistant", text: ev.text ?? "" });
          }
          return next;
        });
      } else if (ev.type === "done" || ev.type === "aborted") {
        setBusy(false);
        setRunId(null);
      } else if (ev.type === "error") {
        setBusy(false);
        setRunId(null);
        setError(ev.message ?? "Chat failed");
      }
    });
  }, []);

  useEffect(() => {
    if (!open || models.length > 0 || !isNativeView()) return;
    void listChatModels()
      .then((items) => {
        setModels(items);
        const first = items[0];
      if (first && !model) {
        setModel(`${first.providerID}/${first.id}`);
      }
      })
      .catch(() => {
        /* model list optional */
      });
  }, [open, models.length, model]);

  useEffect(() => {
    const node = listRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, busy]);

  async function onSend() {
    const prompt = input.trim();
    if (!prompt || busy) return;
    setError(null);
    setInput("");
    setMessages((prev) => [...prev, { role: "user", text: prompt }, { role: "assistant", text: "" }]);
    setBusy(true);
    try {
      const id = await sendChat(prompt, model);
      setRunId(id);
    } catch (cause) {
      setBusy(false);
      setMessages((prev) => {
        const next = [...prev];
        const last = next[next.length - 1];
        if (last?.role === "assistant" && last.text === "") {
          next.pop();
        }
        return next;
      });
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  async function onAbort() {
    if (!runId) return;
    try {
      await abortChat(runId);
    } catch {
      /* ignore */
    }
  }

  if (!open) return null;

  return (
    <aside className="chat-panel" data-testid="chat-panel">
      <div className="chat-head">
        <div>
          <div className="chat-title">AI Chat</div>
          <div className="chat-sub">opencode</div>
        </div>
        <div className="chat-head-actions">
          {models.length > 0 ? (
            <select
              className="chat-model"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              aria-label="Model"
              data-testid="chat-model"
            >
              {models.map((m) => {
                const value = `${m.providerID}/${m.id}`;
                return (
                  <option key={value} value={value}>
                    {value}
                  </option>
                );
              })}
            </select>
          ) : null}
          <button type="button" className="button icon" onClick={onClose} aria-label="Close chat" data-testid="chat-close">
            ×
          </button>
        </div>
      </div>

      <div className="chat-messages" ref={listRef} data-testid="chat-messages">
        {messages.length === 0 ? (
          <div className="chat-empty">Ask about this PDF form, fields, or anything else.</div>
        ) : null}
        {messages.map((msg, i) => (
          <div key={i} className={`chat-msg chat-msg-${msg.role}`}>
            <div className="chat-msg-role">{msg.role === "user" ? "You" : "Assistant"}</div>
            {msg.role === "assistant" ? (
              <div
                className="chat-msg-body md"
                dangerouslySetInnerHTML={{ __html: renderMarkdown(msg.text || (busy && i === messages.length - 1 ? "Thinking…" : "")) }}
              />
            ) : (
              <div className="chat-msg-body">{msg.text}</div>
            )}
          </div>
        ))}
      </div>

      {error ? <div className="chat-error" data-testid="chat-error">{error}</div> : null}

      <div className="chat-compose">
        <textarea
          className="chat-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={isNativeView() ? "Ask opencode..." : "AI chat available in desktop app"}
          rows={3}
          disabled={!isNativeView()}
          data-testid="chat-input"
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void onSend();
            }
          }}
        />
        <div className="chat-actions">
          <span className="chat-hint">⌘↵ send</span>
          {busy ? (
            <button type="button" className="button" onClick={() => void onAbort()} data-testid="chat-stop">
              Stop
            </button>
          ) : (
            <button
              type="button"
              className="button primary"
              onClick={() => void onSend()}
              disabled={!isNativeView() || !input.trim()}
              data-testid="chat-send"
            >
              Send
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
