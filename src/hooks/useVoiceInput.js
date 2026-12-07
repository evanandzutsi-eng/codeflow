// src/hooks/useVoiceInput.js
// Zero-cost, browser-native voice input.
//
// Primary engine: Web Speech API (SpeechRecognition) for live speech-to-text.
// Fallback: MediaRecorder for browsers without native speech-to-text; the blob
// stays in memory and is only exposed as a local object URL for replay/download.
//
// No audio is uploaded, stored on a server, or sent to a paid transcription API.

import { useCallback, useEffect, useRef, useState } from "react";

const SpeechRecognitionApi =
  typeof window !== "undefined"
    ? window.SpeechRecognition || window.webkitSpeechRecognition
    : null;

const SILENCE_TIMEOUT_MS = 2800;

const SPEECH_ERRORS = {
  "not-allowed": "Microphone permission was denied.",
  "service-not-allowed": "Speech recognition is blocked by this browser.",
  "audio-capture": "No microphone was found.",
  "no-speech": "No speech detected. Try again.",
  network: "Speech recognition needs a network connection.",
};

function isSecureContext() {
  if (typeof window === "undefined") return false;
  if (window.isSecureContext) return true;
  const host = window.location.hostname;
  return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
}

function getSupportedMimeType() {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return "";
  }
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/mp4",
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || "";
}

// Exposed so the chat UI can hide the microphone entirely when the browser
// cannot record or the page is not running in a secure context.
export function getVoiceCapabilities() {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return { supported: false, speechRecognition: false, recording: false, secure: false };
  }

  const secure = isSecureContext();
  const hasMediaDevices = Boolean(navigator.mediaDevices?.getUserMedia);
  const recording = Boolean(secure && hasMediaDevices && typeof MediaRecorder !== "undefined");
  const speechRecognition = Boolean(secure && SpeechRecognitionApi);

  return {
    // Per the guardrail, hide the control entirely without a secure origin or
    // navigator.mediaDevices support, even if SpeechRecognition exists.
    supported: secure && hasMediaDevices && (recording || speechRecognition),
    speechRecognition,
    recording,
    secure,
  };
}

export default function useVoiceInput({
  onText,
  onStart,
  onAutoSubmit,
  autoSubmit = false,
} = {}) {
  const capabilitiesRef = useRef(getVoiceCapabilities());
  const mountedRef = useRef(true);
  const callbacksRef = useRef({ onText, onStart, onAutoSubmit });
  const autoSubmitRef = useRef(autoSubmit);
  const errorRef = useRef(null);

  const [status, setStatus] = useState("idle"); // idle | listening | processing
  const [mode, setMode] = useState(null); // speech | recording
  const [error, setError] = useState(null);
  const [audioUrl, setAudioUrl] = useState(null);
  const [audioType, setAudioType] = useState("");
  const [interimText, setInterimText] = useState("");

  const recognitionRef = useRef(null);
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const audioUrlRef = useRef(null);
  const finalTranscriptRef = useRef("");
  const interimTranscriptRef = useRef("");
  const abortedRef = useRef(false);
  const processingTimerRef = useRef(null);
  const silenceTimerRef = useRef(null);
  // Invalidates a pending getUserMedia promise if the user cancels, switches
  // threads, or sends a message before the permission prompt resolves.
  const startRequestRef = useRef(0);

  useEffect(() => {
    callbacksRef.current = { onText, onStart, onAutoSubmit };
  }, [onText, onStart, onAutoSubmit]);

  useEffect(() => {
    autoSubmitRef.current = autoSubmit;
  }, [autoSubmit]);

  const setVoiceError = useCallback((message) => {
    errorRef.current = message;
    if (mountedRef.current) setError(message);
  }, []);

  const clearProcessingTimer = useCallback(() => {
    if (processingTimerRef.current) {
      clearTimeout(processingTimerRef.current);
      processingTimerRef.current = null;
    }
  }, []);

  const clearSilenceTimer = useCallback(() => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  }, []);

  const revokeAudioUrl = useCallback(() => {
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if (mountedRef.current) {
      setAudioUrl(null);
      setAudioType("");
    }
  }, []);

  const stopTracks = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const clearAudio = useCallback(() => {
    revokeAudioUrl();
    chunksRef.current = [];
  }, [revokeAudioUrl]);

  const resetTranscript = useCallback(() => {
    finalTranscriptRef.current = "";
    interimTranscriptRef.current = "";
    if (mountedRef.current) setInterimText("");
  }, []);

  const finishSpeech = useCallback(
    (transcript) => {
      clearSilenceTimer();
      clearProcessingTimer();
      if (!mountedRef.current) return;

      setStatus("processing");
      processingTimerRef.current = setTimeout(() => {
        if (!mountedRef.current) return;
        setStatus("idle");
        setMode(null);
        if (transcript && autoSubmitRef.current) {
          callbacksRef.current.onAutoSubmit?.(transcript);
        }
      }, 350);
    },
    [clearProcessingTimer, clearSilenceTimer]
  );

  const startSpeech = useCallback(() => {
    let recognition;
    try {
      recognition = new SpeechRecognitionApi();
    } catch {
      setStatus("idle");
      setMode(null);
      setVoiceError("Could not start speech recognition.");
      return;
    }

    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = navigator.language || "en-US";

    const scheduleSilenceStop = () => {
      clearSilenceTimer();
      silenceTimerRef.current = setTimeout(() => {
        if (!mountedRef.current || recognitionRef.current !== recognition) return;
        setStatus("processing");
        try {
          recognition.stop();
        } catch {
          setStatus("idle");
          setMode(null);
        }
      }, SILENCE_TIMEOUT_MS);
    };

    recognition.onstart = () => {
      if (!mountedRef.current) return;
      setMode("speech");
      setStatus("listening");
      setVoiceError(null);
    };

    recognition.onresult = (event) => {
      if (!mountedRef.current || abortedRef.current) return;

      // Rebuild the full transcript from the cumulative results list on every
      // event. Appending only results after `resultIndex` duplicates final
      // phrases on browsers that re-report earlier results.
      let final = "";
      let interim = "";
      for (let i = 0; i < event.results.length; i += 1) {
        const result = event.results[i];
        const transcript = result[0]?.transcript || "";
        if (result.isFinal) final += transcript;
        else interim += transcript;
      }

      finalTranscriptRef.current = final;
      interimTranscriptRef.current = interim;
      const combined = `${final}${interim}`.trim();
      setInterimText(interim);
      callbacksRef.current.onText?.(combined);
      scheduleSilenceStop();
    };

    recognition.onerror = (event) => {
      if (event.error === "aborted") {
        abortedRef.current = true;
        return;
      }
      if (!mountedRef.current) return;
      setVoiceError(SPEECH_ERRORS[event.error] || `Voice input error: ${event.error}`);
    };

    recognition.onend = () => {
      clearSilenceTimer();
      if (recognitionRef.current === recognition) recognitionRef.current = null;
      if (!mountedRef.current) return;

      setInterimText("");

      if (abortedRef.current) {
        abortedRef.current = false;
        setStatus("idle");
        setMode(null);
        return;
      }

      // If the browser never finalised a result, keep the latest interim text
      // rather than silently dropping what the user just said.
      const transcript = (finalTranscriptRef.current || interimTranscriptRef.current).trim();
      resetTranscript();

      if (!transcript) {
        setStatus("idle");
        setMode(null);
        if (!errorRef.current) setVoiceError("No speech detected. Try again.");
        return;
      }

      finishSpeech(transcript);
    };

    recognitionRef.current = recognition;
    abortedRef.current = false;
    errorRef.current = null;
    resetTranscript();
    setMode("speech");
    setStatus("listening");
    setError(null);

    try {
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setStatus("idle");
      setMode(null);
      setVoiceError("Could not start speech recognition.");
    }
  }, [clearSilenceTimer, finishSpeech, resetTranscript, setVoiceError]);

  const startRecording = useCallback(async () => {
    if (!capabilitiesRef.current.recording) {
      setVoiceError("Audio recording is not supported in this browser.");
      return;
    }

    const requestId = startRequestRef.current + 1;
    startRequestRef.current = requestId;
    setStatus("processing");
    setMode("recording");
    setVoiceError(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current || requestId !== startRequestRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      const mimeType = getSupportedMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data?.size > 0) chunksRef.current.push(event.data);
      };

      recorder.onstop = () => {
        const chunks = chunksRef.current;
        chunksRef.current = [];
        stopTracks();
        if (recorderRef.current === recorder) recorderRef.current = null;

        if (chunks.length && mountedRef.current) {
          const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
          if (blob.size > 0) {
            revokeAudioUrl();
            const url = URL.createObjectURL(blob);
            audioUrlRef.current = url;
            setAudioUrl(url);
            setAudioType(blob.type || recorder.mimeType || "audio/webm");
          }
        }

        if (mountedRef.current) {
          setStatus("idle");
          setMode(null);
        }
      };

      recorder.onerror = () => {
        stopTracks();
        if (recorderRef.current === recorder) recorderRef.current = null;
        if (mountedRef.current) {
          setStatus("idle");
          setMode(null);
        }
        setVoiceError("Audio recording failed.");
      };

      recorder.start(250);
      setMode("recording");
      setStatus("listening");
      setVoiceError(null);
    } catch (err) {
      stopTracks();
      if (!mountedRef.current || requestId !== startRequestRef.current) return;
      setStatus("idle");
      setMode(null);
      if (err?.name === "NotAllowedError") {
        setVoiceError("Microphone permission was denied.");
      } else if (err?.name === "NotFoundError") {
        setVoiceError("No microphone was found.");
      } else {
        setVoiceError("Could not access the microphone.");
      }
    }
  }, [revokeAudioUrl, setVoiceError, stopTracks]);

  const start = useCallback(() => {
    if (status !== "idle") return;

    const caps = capabilitiesRef.current;
    if (!caps.supported) {
      setVoiceError("Voice input requires HTTPS and microphone support.");
      return;
    }

    clearProcessingTimer();
    clearSilenceTimer();
    revokeAudioUrl();
    resetTranscript();
    setVoiceError(null);
    callbacksRef.current.onStart?.();

    if (caps.speechRecognition) startSpeech();
    else startRecording();
  }, [
    clearProcessingTimer,
    clearSilenceTimer,
    resetTranscript,
    revokeAudioUrl,
    setVoiceError,
    startRecording,
    startSpeech,
    status,
  ]);

  // Manual fallback from a failed speech session to a raw voice note.
  const record = useCallback(() => {
    if (status !== "idle") return;
    clearProcessingTimer();
    clearSilenceTimer();
    revokeAudioUrl();
    resetTranscript();
    setVoiceError(null);
    callbacksRef.current.onStart?.();
    startRecording();
  }, [
    clearProcessingTimer,
    clearSilenceTimer,
    resetTranscript,
    revokeAudioUrl,
    setVoiceError,
    startRecording,
    status,
  ]);

  const stop = useCallback(() => {
    if (status !== "listening") return;

    if (mode === "speech" && recognitionRef.current) {
      clearSilenceTimer();
      setStatus("processing");
      try {
        recognitionRef.current.stop();
      } catch {
        setStatus("idle");
        setMode(null);
      }
      return;
    }

    if (mode === "recording" && recorderRef.current && recorderRef.current.state !== "inactive") {
      setStatus("processing");
      try {
        recorderRef.current.stop();
      } catch {
        setStatus("idle");
        setMode(null);
      }
    }
  }, [clearSilenceTimer, mode, status]);

  const cancel = useCallback(() => {
    clearProcessingTimer();
    clearSilenceTimer();
    abortedRef.current = true;
    startRequestRef.current += 1; // discard a pending getUserMedia request

    try {
      recognitionRef.current?.abort();
    } catch {
      // ignore
    }
    recognitionRef.current = null;

    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      chunksRef.current = [];
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    recorderRef.current = null;

    stopTracks();
    resetTranscript();
    errorRef.current = null;
    if (mountedRef.current) {
      setStatus("idle");
      setMode(null);
      setError(null);
    }
  }, [clearProcessingTimer, clearSilenceTimer, resetTranscript, stopTracks]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearProcessingTimer();
      clearSilenceTimer();
      try {
        recognitionRef.current?.abort();
      } catch {
        // ignore
      }
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      stopTracks();
      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
        audioUrlRef.current = null;
      }
    };
  }, [clearProcessingTimer, clearSilenceTimer, stopTracks]);

  return {
    ...capabilitiesRef.current,
    status,
    mode,
    error,
    audioUrl,
    audioType,
    interimText,
    start,
    stop,
    cancel,
    record,
    clearAudio,
  };
}
