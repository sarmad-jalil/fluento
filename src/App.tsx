import { useState, useRef, useEffect } from "react";
import {
  Send,
  User,
  Bot,
  PlusCircle,
  Menu,
  X,
  Globe,
  Trash2,
  Mic,
  Volume2,
  Loader2,
} from "lucide-react";
import "./App.css";

interface Message {
  role: "user" | "assistant";
  text: string;
  correction?: {
    hasMistake: boolean;
    corrected: string | null;
    explanation: string | null;
  } | null;
}

interface Conversation {
  id: string;
  title: string;
  targetLang?: string | null;
}

// Optimistic inserts use a "temp-" prefixed id until the server returns the real uuid
const isTempId = (id: string) => id.startsWith("temp-");

// On native (Capacitor) builds, localhost is the device itself — point VITE_API_URL
// at the dev machine's LAN IP so the app can reach the backend.
const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:3001";

const LANGUAGES = [
  "English",
  "Spanish",
  "French",
  "German",
  "Italian",
  "Japanese",
];

function App() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationsLoading, setConversationsLoading] = useState(true);
  const [conversationId, setConversationId] = useState<string | null>(null);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [showLangSelect, setShowLangSelect] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [speakingIndex, setSpeakingIndex] = useState<number | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isLoading]);

  // Fetch conversations on load
  useEffect(() => {
    fetchConversations();
  }, []);

  // Fetch messages when conversation changes
  useEffect(() => {
    if (conversationId && !isTempId(conversationId)) {
      fetchMessages(conversationId);
      if (window.innerWidth < 768) {
        setSidebarOpen(false);
      }
    }
  }, [conversationId]);

  async function fetchConversations() {
    try {
      const res = await fetch(`${API_BASE}/api/conversations`);
      if (res.ok) {
        const data = await res.json();
        setConversations(data);
        if (data.length > 0 && !conversationId) {
          setConversationId(data[0].id);
        }
      }
    } catch (e) {
      console.error("Failed to fetch conversations", e);
    } finally {
      setConversationsLoading(false);
    }
  }

  async function fetchMessages(id: string) {
    try {
      const res = await fetch(`${API_BASE}/api/conversations/${id}/messages`);
      if (res.ok) {
        const data = await res.json();
        const formattedMessages = data.map((msg: any) => ({
          role: msg.role,
          text: msg.content,
          correction: msg.correctionJson,
        }));
        setMessages(formattedMessages);
      } else {
        console.error("fetchMessages failed", res.status, await res.text());
      }
    } catch (e) {
      console.error("Failed to fetch messages", e);
    }
  }

  async function createNewChat(lang: string) {
    const tempId = `temp-${Date.now()}`;
    // Optimistic UI update
    setConversations((prev) => [
      { id: tempId, title: `Starting ${lang}...`, targetLang: lang },
      ...prev,
    ]);
    setConversationId(tempId);
    setShowLangSelect(false);
    if (window.innerWidth < 768) {
      setSidebarOpen(false);
    }

    try {
      const res = await fetch(`${API_BASE}/api/conversations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetLang: lang }),
      });
      if (res.ok) {
        const newConv = await res.json();
        // Replace temp conversation with the real one
        setConversations((prev) =>
          prev.map((c) => (c.id === tempId ? newConv : c)),
        );
        setConversationId(newConv.id);
      } else {
        // Revert on failure
        setConversations((prev) => prev.filter((c) => c.id !== tempId));
        setConversationId(null);
      }
    } catch (e) {
      console.error("Failed to create new chat", e);
      setConversations((prev) => prev.filter((c) => c.id !== tempId));
      setConversationId(null);
    }
  }

  async function deleteConversation(id: string, e: React.MouseEvent) {
    e.stopPropagation();

    // Optimistic UI update
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (conversationId === id) {
      setConversationId(null);
      setMessages([]);
    }

    // Temp conversations don't exist server-side yet
    if (isTempId(id)) return;

    try {
      await fetch(`${API_BASE}/api/conversations/${id}`, {
        method: "DELETE",
      });
    } catch (e) {
      console.error("Failed to delete conversation", e);
    }
  }

  // The conversation's language is stored on the conversation itself. It must not
  // be derived from the title, which the model rewrites into a topic summary.
  const currentLanguage = () =>
    conversations.find((c) => c.id === conversationId)?.targetLang || "English";

  const toggleRecording = async () => {
    if (isRecording) {
      // Stop recording
      mediaRecorderRef.current?.stop();
      return;
    }

    setVoiceError(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream, {
        mimeType: "audio/webm",
      });
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onstop = async () => {
        // Stop all mic tracks
        stream.getTracks().forEach((track) => track.stop());
        setIsRecording(false);

        const audioBlob = new Blob(audioChunksRef.current, {
          type: "audio/webm",
        });

        if (audioBlob.size === 0) {
          setVoiceError("No audio was captured. Please try again.");
          return;
        }

        // Send to backend for Groq Whisper transcription
        const formData = new FormData();
        formData.append("audio", audioBlob, "recording.webm");
        formData.append("language", currentLanguage());

        setIsTranscribing(true);
        try {
          const res = await fetch(`${API_BASE}/api/stt`, {
            method: "POST",
            body: formData,
          });
          const data = await res.json().catch(() => ({}));
          if (res.ok && data.text) {
            setInput(data.text);
          } else {
            setVoiceError(
              data.error || "Could not transcribe that. Please try again.",
            );
          }
        } catch (err) {
          console.error("STT request error:", err);
          setVoiceError("Network error. Is the server running?");
        } finally {
          setIsTranscribing(false);
        }
      };

      mediaRecorder.start();
      setIsRecording(true);
    } catch (err) {
      console.error("Mic access denied:", err);
      setVoiceError("Microphone unavailable. Check your browser permissions.");
    }
  };

  const speakMessage = async (text: string, index: number) => {
    setVoiceError(null);
    setSpeakingIndex(index);
    try {
      const res = await fetch(`${API_BASE}/api/tts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, language: currentLanguage() }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setVoiceError(data.error || "Could not play that audio.");
        setSpeakingIndex(null);
        return;
      }

      const audioBlob = await res.blob();
      const audioUrl = URL.createObjectURL(audioBlob);
      const audio = new Audio(audioUrl);
      audio.onended = () => {
        setSpeakingIndex(null);
        URL.revokeObjectURL(audioUrl);
      };
      audio.onerror = () => {
        setVoiceError("Could not play that audio.");
        setSpeakingIndex(null);
        URL.revokeObjectURL(audioUrl);
      };
      audio.play();
    } catch (err) {
      console.error("TTS error:", err);
      setVoiceError("Network error. Is the server running?");
      setSpeakingIndex(null);
    }
  };

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || !conversationId) return;

    const userMsg: Message = { role: "user", text: input };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setIsLoading(true);

    try {
      const res = await fetch(`${API_BASE}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId, message: input }),
      });

      const data = await res.json();
      if (res.ok) {
        setMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            text: data.reply,
            correction: {
              hasMistake: data.hasMistake,
              corrected: data.corrected,
              explanation: data.explanation,
            },
          },
        ]);

        if (data.newTitle) {
          setConversations((prev) =>
            prev.map((c) =>
              c.id === conversationId ? { ...c, title: data.newTitle } : c,
            ),
          );
        }
      } else {
        console.error("Error from server:", data);
        setMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            text: "Sorry, I encountered an error. Please try again.",
          },
        ]);
      }
    } catch (err) {
      console.error(err);
      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: "Network error. Is the server running?" },
      ]);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="app-container">
      {/* Mobile Header */}
      <div className="mobile-header">
        <button className="menu-btn" onClick={() => setSidebarOpen(true)}>
          <Menu size={24} />
        </button>
        <h2>LinguaLive</h2>
      </div>

      {/* Sidebar Overlay (Mobile) */}
      <div
        className={`sidebar-overlay ${sidebarOpen ? "active" : ""}`}
        onClick={() => setSidebarOpen(false)}
      ></div>

      {/* Sidebar */}
      <aside className={`sidebar ${sidebarOpen ? "open" : ""}`}>
        <div className="sidebar-header">
          <h2>LinguaLive MVP</h2>
          <button className="close-btn" onClick={() => setSidebarOpen(false)}>
            <X size={20} />
          </button>
        </div>

        {!showLangSelect ? (
          <button
            className="new-chat-btn"
            onClick={() => setShowLangSelect(true)}
          >
            <PlusCircle size={18} />
            <span>New Chat</span>
          </button>
        ) : (
          <div className="lang-select-container">
            <h4>Select Target Language</h4>
            <div className="lang-list">
              {LANGUAGES.map((lang) => (
                <button
                  key={lang}
                  className="lang-btn"
                  onClick={() => createNewChat(lang)}
                >
                  <Globe size={14} /> {lang}
                </button>
              ))}
            </div>
            <button
              className="cancel-btn"
              onClick={() => setShowLangSelect(false)}
            >
              Cancel
            </button>
          </div>
        )}

        <div className="chat-history">
          {conversationsLoading && (
            <div className="history-loading">
              <Loader2 size={16} className="spin" />
              <span>Loading chats...</span>
            </div>
          )}
          {conversations.map((conv) => (
            <div
              key={conv.id}
              className={`history-item ${conversationId === conv.id ? "active" : ""}`}
              onClick={() => setConversationId(conv.id)}
            >
              <span className="history-item-title">{conv.title}</span>
              <button
                className="delete-btn"
                onClick={(e) => deleteConversation(conv.id, e)}
                title="Delete Chat"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      </aside>

      <main className="chat-main">
        <div className="chat-header desktop-only">
          <h2>
            {conversations.find((c) => c.id === conversationId)?.title ||
              "Conversation"}
          </h2>
        </div>

        <div className="messages-container">
          {conversationsLoading ? (
            <div className="empty-state">
              <Loader2 size={32} className="spin" />
              <p>Loading your conversations...</p>
            </div>
          ) : !conversationId ? (
            <div className="empty-state">
              <h3>Welcome to LinguaLive</h3>
              <p>
                Select a chat from the sidebar or start a new one to begin
                practicing!
              </p>
            </div>
          ) : messages.length === 0 ? (
            <div className="empty-state">
              <h3>Start speaking!</h3>
              <p>Type a message below to kick off your conversation.</p>
            </div>
          ) : (
            messages.map((msg, index) => (
              <div key={index} className={`message-wrapper ${msg.role}`}>
                <div className="message-bubble">
                  <div className="message-icon">
                    {msg.role === "user" ? (
                      <User size={16} />
                    ) : (
                      <Bot size={16} />
                    )}
                  </div>
                  <div className="message-content">
                    <p>{msg.text}</p>
                    {msg.role === "assistant" && (
                      <button
                        className={`tts-btn ${speakingIndex === index ? "speaking" : ""}`}
                        onClick={() => speakMessage(msg.text, index)}
                        title="Read aloud"
                        disabled={speakingIndex !== null}
                      >
                        <Volume2 size={16} />
                      </button>
                    )}
                  </div>
                </div>

                {msg.role === "assistant" && msg.correction?.hasMistake && (
                  <div className="correction-box">
                    <div className="correction-header">
                      <strong>Correction</strong>
                    </div>
                    <div className="correction-body">
                      <p className="corrected-text">
                        Say instead: <em>{msg.correction.corrected}</em>
                      </p>
                      <p className="explanation">
                        {msg.correction.explanation}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            ))
          )}

          {isLoading && (
            <div className="message-wrapper assistant">
              <div className="message-bubble loading">
                <Bot size={16} />
                <span>AI is typing...</span>
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        <div className="input-container">
          {voiceError && (
            <div className="voice-error" role="alert">
              <span>{voiceError}</span>
              <button
                type="button"
                onClick={() => setVoiceError(null)}
                aria-label="Dismiss"
              >
                <X size={14} />
              </button>
            </div>
          )}
          <form onSubmit={sendMessage} className="input-form">
            <button
              type="button"
              className={`mic-btn ${isRecording ? "recording" : ""}`}
              onClick={toggleRecording}
              disabled={
                isLoading ||
                isTranscribing ||
                !conversationId ||
                isTempId(conversationId)
              }
              title={isRecording ? "Stop recording" : "Start recording"}
            >
              <Mic size={18} />
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                isTranscribing
                  ? "Transcribing..."
                  : "Type or speak your message here..."
              }
              disabled={
                isLoading ||
                isTranscribing ||
                !conversationId ||
                isTempId(conversationId)
              }
            />
            <button
              type="submit"
              disabled={
                isLoading ||
                !input.trim() ||
                !conversationId ||
                isTempId(conversationId)
              }
            >
              <Send size={18} />
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}

export default App;
