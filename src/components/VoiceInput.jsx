// src/components/VoiceInput.jsx
// Rendered directly inside the chat input bar (no iframe) so browser
// microphone permissions attach to the app itself.
//
// States: idle → listening → processing → idle.
// Primary path streams speech-to-text into the input; the MediaRecorder
// fallback keeps a temporary in-memory voice note for replay/download.

import { useEffect } from "react";
import { Download, Loader2, Mic, Square, Trash2 } from "lucide-react";
import useVoiceInput, { getVoiceCapabilities } from "../hooks/useVoiceInput";

const PANEL_TITLES = {
  speech: "Listening…",
  recording: "Recording voice note…",
};

export default function VoiceInput({
  onTranscript,
  onStart,
  onAutoSubmit,
  autoSubmit = false,
  disabled = false,
  resetKey = 0,
}) {
  const capabilities = getVoiceCapabilities();
  const voice = useVoiceInput({
    onText: onTranscript,
    onStart,
    onAutoSubmit,
    autoSubmit,
  });

  // ChatPage increments resetKey after every send and thread switch so any
  // temporary audio blob is revoked immediately instead of lingering.
  useEffect(() => {
    if (resetKey > 0) {
      voice.cancel();
      voice.clearAudio();
    }
  }, [resetKey, voice.cancel, voice.clearAudio]);

  // Graceful degradation: hide the control entirely on insecure origins or
  // browsers without microphone/recording support.
  if (!capabilities.supported) return null;

  const listening = voice.status === "listening";
  const processing = voice.status === "processing";
  const showPanel =
    voice.status !== "idle" || Boolean(voice.audioUrl) || Boolean(voice.error);

  const buttonDisabled = processing || (disabled && !listening);
  const audioExtension = voice.audioType.includes("mp4")
    ? "m4a"
    : voice.audioType.includes("ogg")
      ? "ogg"
      : "webm";

  const handleToggle = () => {
    if (listening) voice.stop();
    else if (voice.status === "idle") voice.start();
  };

  const title = listening
    ? "Stop voice input"
    : processing
      ? "Processing voice input…"
      : "Start voice input";

  return (
    <div className="relative flex-shrink-0">
      {showPanel && (
        <div
          role="status"
          aria-live="polite"
          className="absolute bottom-full right-0 z-20 mb-3 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-gray-700 bg-gray-900 p-3 shadow-2xl"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-white">
              {processing
                ? "Processing…"
                : listening
                  ? PANEL_TITLES[voice.mode] || "Listening…"
                  : voice.audioUrl
                    ? "Voice note ready"
                    : "Voice input"}
            </p>
            <button
              type="button"
              onClick={() => {
                voice.cancel();
                voice.clearAudio();
              }}
              className="text-xs text-gray-500 transition-colors hover:text-white"
              title="Clear voice input"
            >
              ✕
            </button>
          </div>

          {listening && voice.mode === "speech" && (
            <p className="mt-2 min-h-[1.25rem] text-xs leading-relaxed text-violet-200">
              {voice.interimText || "Speak naturally — your words appear in the input box."}
            </p>
          )}

          {listening && voice.mode === "recording" && (
            <p className="mt-2 text-xs text-amber-300/90">
              Recording in your browser. Tap the stop button when you are done.
            </p>
          )}

          {!listening && !processing && !voice.audioUrl && !voice.error && (
            <p className="mt-2 text-xs text-gray-400">
              {capabilities.speechRecognition
                ? "Speech is converted to text in the input box."
                : "Speech-to-text is unavailable in this browser."}
            </p>
          )}

          {!capabilities.speechRecognition && (
            <p className="mt-2 text-[11px] text-amber-400/80">
              Recording only: your voice note stays in this browser and can be
              replayed or downloaded before you send a message.
            </p>
          )}

          {voice.audioUrl && (
            <div className="mt-2 space-y-2">
              <audio controls src={voice.audioUrl} className="h-9 w-full" />
              <div className="flex flex-wrap gap-2">
                <a
                  href={voice.audioUrl}
                  download={`codeflow-voice-note.${audioExtension}`}
                  className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-violet-500"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </a>
                <button
                  type="button"
                  onClick={voice.clearAudio}
                  className="inline-flex items-center gap-1 rounded-lg bg-gray-800 px-2.5 py-1.5 text-xs font-medium text-gray-300 transition-colors hover:bg-gray-700"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Discard
                </button>
              </div>
            </div>
          )}

          {voice.error && (
            <div className="mt-2 space-y-2">
              <p className="text-xs text-red-400">{voice.error}</p>
              {voice.status === "idle" && capabilities.recording && capabilities.speechRecognition && (
                <button
                  type="button"
                  onClick={voice.record}
                  className="rounded-lg bg-gray-800 px-2.5 py-1.5 text-xs font-medium text-gray-200 transition-colors hover:bg-gray-700"
                >
                  Record a voice note instead
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={handleToggle}
        disabled={buttonDisabled}
        aria-label={title}
        aria-pressed={listening}
        title={title}
        className={`relative rounded-xl p-2 transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
          listening
            ? "bg-red-600 text-white hover:bg-red-500"
            : processing
              ? "bg-violet-600/20 text-violet-300"
              : "border border-gray-700 bg-gray-800 text-gray-300 hover:bg-gray-700 hover:text-white"
        }`}
      >
        {listening && (
          <span className="absolute inset-0 animate-pulse rounded-xl border-2 border-red-400/70" />
        )}
        {processing ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : listening ? (
          <Square className="h-4 w-4 fill-current" />
        ) : (
          <Mic className="h-4 w-4" />
        )}
      </button>
    </div>
  );
}
