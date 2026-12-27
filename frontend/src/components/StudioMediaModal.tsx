import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AudioLines,
  Database,
  Film,
  Image as ImageIcon,
  Mic,
  RefreshCw,
  Scale,
  Sparkles,
  Trash2,
  Type,
  Upload,
} from "lucide-react";
import { opencodeClient } from "../api/opencodeClient";
import type { ModelInfo } from "../types/opencode";
import { FullScreenView } from "./ui/FullScreenView";
import { Modal } from "./ui/Modal";

export type StudioMediaTab = "studio" | "blobs" | "voice";
type GenerateMode = "text" | "image" | "speech" | "transcription" | "video" | "decisions";

interface StudioMediaModalProps {
  open: boolean;
  initialTab?: StudioMediaTab;
  activeSessionId?: string | null;
  activeModel?: { id: string; providerID: string; variant?: string } | null;
  models: ModelInfo[];
  onClose: () => void;
  onToast: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export const StudioMediaModal: React.FC<StudioMediaModalProps> = ({
  open,
  initialTab = "studio",
  activeSessionId,
  activeModel,
  models,
  onClose,
  onToast,
}) => {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 900 : true,
  );
  const [tab, setTab] = useState<StudioMediaTab>(initialTab);
  const [mode, setMode] = useState<GenerateMode>("text");
  const [busy, setBusy] = useState(false);

  // Studio shared
  const [prompt, setPrompt] = useState("");
  const [voiceName, setVoiceName] = useState("alloy");
  const [aspect, setAspect] = useState("1:1");
  const [durationSec, setDurationSec] = useState("5");
  const [decisionsJson, setDecisionsJson] = useState(
    JSON.stringify(
      [{ type: "predicate", name: "is_actionable", instructions: "Is the input an actionable request?" }],
      null,
      2,
    ),
  );
  const [textOutput, setTextOutput] = useState("");
  const [imageOutputs, setImageOutputs] = useState<Array<{ data: string; mime: string }>>([]);
  const [speechUrl, setSpeechUrl] = useState<string | null>(null);
  const [transcriptionOutput, setTranscriptionOutput] = useState("");
  const [videoJob, setVideoJob] = useState<Record<string, unknown> | null>(null);
  const [decisionOutput, setDecisionOutput] = useState<Record<string, unknown> | null>(null);
  const [selectedModelId, setSelectedModelId] = useState<string>("");
  const [selectedProviderId, setSelectedProviderId] = useState<string>("");

  // Audio upload for transcription
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const [audioFile, setAudioFile] = useState<{ name: string; mime: string; data: string } | null>(null);

  // Blobs & Media
  const [blobs, setBlobs] = useState<Array<Record<string, unknown>>>([]);
  const [blobMimeFilter, setBlobMimeFilter] = useState<string>("");
  const [blobNextCursor, setBlobNextCursor] = useState<string | undefined>(undefined);
  const [mediaHash, setMediaHash] = useState("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewMime, setPreviewMime] = useState<string>("");
  const [previewName, setPreviewName] = useState<string>("");
  const [editingBlobId, setEditingBlobId] = useState<string | null>(null);
  const [editingBlobName, setEditingBlobName] = useState("");
  const blobUploadRef = useRef<HTMLInputElement | null>(null);

  // Voice
  const [voiceModels, setVoiceModels] = useState<
    Array<{
      model: string;
      name: string;
      engine: string;
      provider: string;
      transports: Array<"webrtc" | "websocket">;
      available: boolean;
    }>
  >([]);
  const [defaultVoiceModel, setDefaultVoiceModel] = useState<string | undefined>(undefined);
  const [voiceSessionResult, setVoiceSessionResult] = useState<string>("");

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 900);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  useEffect(() => {
    if (activeModel && !selectedModelId) {
      setSelectedModelId(activeModel.id);
      setSelectedProviderId(activeModel.providerID);
    } else if (!selectedModelId && models.length > 0) {
      setSelectedModelId(models[0].id);
      setSelectedProviderId(models[0].providerID);
    }
  }, [activeModel, models, selectedModelId]);

  useEffect(() => {
    return () => {
      if (speechUrl) URL.revokeObjectURL(speechUrl);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [speechUrl, previewUrl]);

  const refreshBlobs = useCallback(
    async (cursor?: string, append = false) => {
      const res = await opencodeClient.listBlobs({
        mime: blobMimeFilter || undefined,
        limit: 25,
        cursor,
      });
      setBlobs((prev) => (append ? [...prev, ...(res.data ?? [])] : res.data ?? []));
      setBlobNextCursor(res.cursor?.next);
    },
    [blobMimeFilter],
  );

  const refreshVoice = useCallback(async () => {
    const res = await opencodeClient.listVoiceModels();
    setVoiceModels(res.models ?? []);
    setDefaultVoiceModel(res.default);
  }, []);

  useEffect(() => {
    if (!open) return;
    if (tab === "blobs") void refreshBlobs();
    if (tab === "voice") void refreshVoice();
  }, [open, tab, refreshBlobs, refreshVoice]);

  const resolveModelRef = () => {
    if (selectedModelId && selectedProviderId) {
      return { id: selectedModelId, providerID: selectedProviderId };
    }
    if (activeModel) return activeModel;
    if (models.length > 0) return { id: models[0].id, providerID: models[0].providerID };
    return null;
  };

  const handleRunStudio = async () => {
    const modelRef = resolveModelRef();
    if (!modelRef && mode !== "text") {
      onToast("Select a provider model first", "caution");
      return;
    }
    setBusy(true);
    try {
      if (mode === "text") {
        if (!prompt.trim()) return onToast("Enter a prompt first", "caution");
        const res = await opencodeClient.generateText(prompt.trim(), modelRef ?? undefined);
        setTextOutput(res.text);
        onToast("Text generated", "success");
      } else if (mode === "image" && modelRef) {
        if (!prompt.trim()) return onToast("Enter an image prompt", "caution");
        const res = await opencodeClient.generateImage({
          model: modelRef,
          prompt: prompt.trim(),
          aspect,
          n: 1,
        });
        setImageOutputs(res.images.map((img) => ({ data: img.data, mime: img.mime })));
        onToast(`Generated ${res.images.length} image(s)`, "success");
      } else if (mode === "speech" && modelRef) {
        if (!prompt.trim()) return onToast("Enter text to speak", "caution");
        const blob = await opencodeClient.generateSpeech({
          model: modelRef,
          text: prompt.trim(),
          voice: voiceName.trim() || undefined,
          format: "mp3",
        });
        if (speechUrl) URL.revokeObjectURL(speechUrl);
        setSpeechUrl(URL.createObjectURL(blob));
        onToast("Speech audio ready", "success");
      } else if (mode === "transcription" && modelRef) {
        if (!audioFile) return onToast("Attach an audio file first", "caution");
        const res = await opencodeClient.generateTranscription({
          model: modelRef,
          audio: audioFile,
          prompt: prompt.trim() || undefined,
        });
        setTranscriptionOutput(res.text);
        onToast("Audio transcribed", "success");
      } else if (mode === "video" && modelRef) {
        if (!prompt.trim()) return onToast("Enter a video prompt", "caution");
        const parsedDuration = Math.max(1, Number.parseInt(durationSec, 10) || 5);
        const job = await opencodeClient.createVideoGeneration({
          model: modelRef,
          prompt: prompt.trim(),
          duration: parsedDuration,
          aspect,
        });
        setVideoJob(job);
        onToast(`Video job queued: ${job.id}`, "info");
      } else if (mode === "decisions" && modelRef) {
        const questions = JSON.parse(decisionsJson) as Array<Record<string, unknown>>;
        const res = await opencodeClient.generateDecisions({
          model: modelRef,
          input: [{ type: "text", text: prompt.trim() || "Sample input" }],
          questions,
        });
        setDecisionOutput(res);
        onToast("Decisions evaluated", "success");
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Generation failed", "danger");
    } finally {
      setBusy(false);
    }
  };

  const handlePollVideo = async () => {
    const id = typeof videoJob?.id === "string" ? videoJob.id : "";
    if (!id) return;
    setBusy(true);
    try {
      const updated = await opencodeClient.getVideoGeneration(id);
      setVideoJob(updated);
      onToast(`Video status: ${updated.status}`, updated.status === "completed" ? "success" : "info");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to check video job", "danger");
    } finally {
      setBusy(false);
    }
  };

  const handleUploadBlob = async (file: File) => {
    setBusy(true);
    try {
      await opencodeClient.createBlob(file, {
        name: file.name,
        sessionID: activeSessionId ?? undefined,
        contentType: file.type || "application/octet-stream",
      });
      onToast(`Uploaded ${file.name}`, "success");
      await refreshBlobs();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Blob upload failed", "danger");
    } finally {
      setBusy(false);
    }
  };

  const handlePreviewBlob = async (blob: Record<string, unknown>) => {
    const id = String(blob.id || "");
    if (!id) return;
    try {
      const data = await opencodeClient.fetchBlobContent(id);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(URL.createObjectURL(data));
      setPreviewMime(String(blob.mime || data.type || "application/octet-stream"));
      setPreviewName(String(blob.name || id));
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to load blob", "danger");
    }
  };

  const handlePreviewMediaHash = async () => {
    const hash = mediaHash.trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(hash)) {
      onToast("Enter a valid 64-char SHA-256 hex hash", "caution");
      return;
    }
    try {
      const data = await opencodeClient.fetchMedia(hash);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(URL.createObjectURL(data));
      setPreviewMime(data.type || "application/octet-stream");
      setPreviewName(`media:${hash.slice(0, 12)}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Media not found", "danger");
    }
  };

  const content = (
    <div className="flex flex-col h-full min-h-0">
      <div className="shrink-0 flex items-center gap-1.5 px-3 py-2 border-b border-[var(--fc-border)] overflow-x-auto">
        {(
          [
            { id: "studio", label: "Studio", icon: Sparkles },
            { id: "blobs", label: "Blobs & Media", icon: Database },
            { id: "voice", label: "Voice", icon: Mic },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`fc-tap-target fc-focus-ring shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--fc-radius-pill)] text-[12.5px] font-medium border ${
              tab === id
                ? "bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] border-transparent"
                : "bg-[var(--fc-bg-elevated)] text-[var(--fc-text-secondary)] border-[var(--fc-border)]"
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto fc-scroll p-3.5 space-y-3">
        {tab === "studio" && (
          <>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: "text", label: "Text", icon: Type },
                  { id: "image", label: "Image", icon: ImageIcon },
                  { id: "speech", label: "Speech", icon: AudioLines },
                  { id: "transcription", label: "Transcribe", icon: Mic },
                  { id: "video", label: "Video", icon: Film },
                  { id: "decisions", label: "Decisions", icon: Scale },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMode(id)}
                  className={`fc-tap-target fc-focus-ring inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[var(--fc-radius-md)] text-[12px] font-medium border ${
                    mode === id
                      ? "bg-[var(--fc-bg-tool)] border-[var(--fc-accent)] text-[var(--fc-accent)]"
                      : "bg-[var(--fc-bg-surface)] border-[var(--fc-border)] text-[var(--fc-text-secondary)]"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <div className="rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 space-y-2">
              <div className="text-[11.5px] font-medium text-[var(--fc-text-muted)]">Target model</div>
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {models.slice(0, 12).map((m) => {
                  const active = m.id === selectedModelId && m.providerID === selectedProviderId;
                  return (
                    <button
                      key={`${m.providerID}:${m.id}`}
                      type="button"
                      onClick={() => {
                        setSelectedModelId(m.id);
                        setSelectedProviderId(m.providerID);
                      }}
                      className={`fc-focus-ring shrink-0 px-2.5 py-1 rounded-[var(--fc-radius-pill)] text-[11.5px] border ${
                        active
                          ? "bg-[var(--fc-accent)]/15 border-[var(--fc-accent)] text-[var(--fc-accent)]"
                          : "bg-[var(--fc-bg-elevated)] border-[var(--fc-border)] text-[var(--fc-text-secondary)]"
                      }`}
                    >
                      {m.name || m.id}
                    </button>
                  );
                })}
                {models.length === 0 && (
                  <span className="text-[12px] text-[var(--fc-text-muted)]">
                    Using server default model
                  </span>
                )}
              </div>
              <input
                type="text"
                value={selectedProviderId && selectedModelId ? `${selectedProviderId}/${selectedModelId}` : ""}
                onChange={(e) => {
                  const v = e.target.value;
                  const slash = v.indexOf("/");
                  if (slash > 0) {
                    setSelectedProviderId(v.slice(0, slash));
                    setSelectedModelId(v.slice(slash + 1));
                  } else {
                    setSelectedModelId(v);
                  }
                }}
                placeholder="provider/model-id (optional override)"
                className="w-full px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[16px] sm:text-[13px] text-[var(--fc-text-primary)] fc-mono"
              />
            </div>

            {mode === "transcription" && (
              <div className="rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 flex items-center justify-between gap-2">
                <input
                  ref={audioInputRef}
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const data = await fileToBase64(f);
                    setAudioFile({ name: f.name, mime: f.type || "audio/webm", data });
                    e.target.value = "";
                  }}
                />
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-[var(--fc-text-primary)] truncate">
                    {audioFile ? audioFile.name : "No audio file attached"}
                  </div>
                  <div className="text-[11px] text-[var(--fc-text-muted)]">
                    Supports wav, mp3, webm, ogg
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => audioInputRef.current?.click()}
                  className="fc-tap-target fc-focus-ring shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[12.5px] font-medium text-[var(--fc-text-primary)]"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Choose</span>
                </button>
              </div>
            )}

            {(mode === "image" || mode === "video") && (
              <div className="flex flex-wrap gap-2 items-center">
                {["1:1", "16:9", "9:16", "4:3"].map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => setAspect(ratio)}
                    className={`fc-tap-target fc-focus-ring px-3 py-1 rounded-[var(--fc-radius-pill)] text-[12px] border ${
                      aspect === ratio
                        ? "border-[var(--fc-accent)] text-[var(--fc-accent)] bg-[var(--fc-accent)]/10"
                        : "border-[var(--fc-border)] text-[var(--fc-text-secondary)] bg-[var(--fc-bg-surface)]"
                    }`}
                  >
                    {ratio}
                  </button>
                ))}
                {mode === "video" && (
                  <input
                    type="text"
                    inputMode="numeric"
                    value={durationSec}
                    onChange={(e) => setDurationSec(e.target.value.replace(/[^0-9]/g, ""))}
                    placeholder="sec"
                    aria-label="Video duration in seconds"
                    className="w-20 px-2.5 py-1.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[16px] sm:text-[13px] text-[var(--fc-text-primary)]"
                  />
                )}
              </div>
            )}

            {mode === "speech" && (
              <input
                type="text"
                value={voiceName}
                onChange={(e) => setVoiceName(e.target.value)}
                placeholder="Voice ID or name (e.g. alloy)"
                className="w-full px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[16px] sm:text-[13px] text-[var(--fc-text-primary)]"
              />
            )}

            <textarea
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={
                mode === "transcription"
                  ? "Optional context/terms hint..."
                  : mode === "decisions"
                    ? "Evidence text to evaluate..."
                    : `Enter ${mode} prompt...`
              }
              className="w-full px-3 py-2.5 rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[16px] sm:text-[13.5px] text-[var(--fc-text-primary)]"
            />

            {mode === "decisions" && (
              <textarea
                rows={5}
                value={decisionsJson}
                onChange={(e) => setDecisionsJson(e.target.value)}
                aria-label="Decision questions JSON"
                className="w-full px-3 py-2 rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[12px] fc-mono text-[var(--fc-text-primary)]"
              />
            )}

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRunStudio()}
              className="fc-tap-target fc-focus-ring w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[13.5px] font-semibold disabled:opacity-60"
            >
              <Sparkles className="w-4 h-4" />
              <span>{busy ? "Running..." : `Run ${mode}`}</span>
            </button>

            {mode === "text" && textOutput && (
              <pre className="p-3 rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] text-[12.5px] whitespace-pre-wrap fc-selectable text-[var(--fc-text-primary)]">
                {textOutput}
              </pre>
            )}
            {mode === "image" && imageOutputs.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {imageOutputs.map((img, i) => (
                  <img
                    key={i}
                    src={`data:${img.mime};base64,${img.data}`}
                    alt={`Generated ${i + 1}`}
                    className="w-full rounded-[var(--fc-radius-lg)] border border-[var(--fc-border)]"
                  />
                ))}
              </div>
            )}
            {mode === "speech" && speechUrl && (
              <div className="p-3 rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)]">
                <audio controls src={speechUrl} className="w-full" />
              </div>
            )}
            {mode === "transcription" && transcriptionOutput && (
              <pre className="p-3 rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] text-[12.5px] whitespace-pre-wrap fc-selectable text-[var(--fc-text-primary)]">
                {transcriptionOutput}
              </pre>
            )}
            {mode === "video" && videoJob && (
              <div className="p-3 rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] fc-mono text-[var(--fc-text-primary)] truncate">
                    {String(videoJob.id || "")} ({String(videoJob.status || "")})
                  </span>
                  <button
                    type="button"
                    onClick={() => void handlePollVideo()}
                    className="fc-tap-target fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[12px] text-[var(--fc-text-primary)]"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Refresh</span>
                  </button>
                </div>
                <pre className="text-[11.5px] fc-mono whitespace-pre-wrap fc-selectable text-[var(--fc-text-secondary)]">
                  {JSON.stringify(videoJob, null, 2)}
                </pre>
              </div>
            )}
            {mode === "decisions" && decisionOutput && (
              <pre className="p-3 rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] text-[12px] fc-mono whitespace-pre-wrap fc-selectable text-[var(--fc-text-primary)]">
                {JSON.stringify(decisionOutput, null, 2)}
              </pre>
            )}
          </>
        )}

        {tab === "blobs" && (
          <>
            <div className="flex flex-wrap items-center gap-1.5 justify-between">
              <div className="flex flex-wrap gap-1.5">
                {[
                  { value: "", label: "All" },
                  { value: "image/", label: "Images" },
                  { value: "video/", label: "Videos" },
                  { value: "audio/", label: "Audio" },
                ].map((f) => (
                  <button
                    key={f.label}
                    type="button"
                    onClick={() => setBlobMimeFilter(f.value)}
                    className={`fc-tap-target fc-focus-ring px-2.5 py-1 rounded-[var(--fc-radius-pill)] text-[12px] border ${
                      blobMimeFilter === f.value
                        ? "border-[var(--fc-accent)] text-[var(--fc-accent)] bg-[var(--fc-accent)]/10"
                        : "border-[var(--fc-border)] text-[var(--fc-text-secondary)] bg-[var(--fc-bg-surface)]"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div className="flex gap-1.5">
                <input
                  ref={blobUploadRef}
                  type="file"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleUploadBlob(f);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  onClick={() => blobUploadRef.current?.click()}
                  className="fc-tap-target fc-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12.5px] font-medium"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload</span>
                </button>
                <button
                  type="button"
                  aria-label="Refresh blobs"
                  onClick={() => void refreshBlobs()}
                  className="fc-tap-target fc-focus-ring p-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-primary)]"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={mediaHash}
                onChange={(e) => setMediaHash(e.target.value)}
                placeholder="Open media by SHA-256 hash..."
                className="flex-1 min-w-0 px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[16px] sm:text-[13px] text-[var(--fc-text-primary)] fc-mono"
              />
              <button
                type="button"
                onClick={() => void handlePreviewMediaHash()}
                className="fc-tap-target fc-focus-ring px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[12.5px] font-medium text-[var(--fc-text-primary)]"
              >
                Load
              </button>
            </div>

            {previewUrl && (
              <div className="p-3 rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-medium text-[var(--fc-text-primary)] truncate">
                    {previewName} ({previewMime})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      URL.revokeObjectURL(previewUrl);
                      setPreviewUrl(null);
                    }}
                    className="fc-focus-ring text-[12px] text-[var(--fc-text-muted)]"
                  >
                    Close
                  </button>
                </div>
                {previewMime.startsWith("image/") ? (
                  <img src={previewUrl} alt={previewName} className="max-h-72 rounded-[var(--fc-radius-md)]" />
                ) : previewMime.startsWith("video/") ? (
                  <video controls src={previewUrl} className="w-full max-h-72 rounded-[var(--fc-radius-md)]" />
                ) : previewMime.startsWith("audio/") ? (
                  <audio controls src={previewUrl} className="w-full" />
                ) : (
                  <a
                    href={previewUrl}
                    download={previewName}
                    className="text-[12.5px] text-[var(--fc-accent)] underline"
                  >
                    Download binary blob
                  </a>
                )}
              </div>
            )}

            <div className="space-y-2">
              {blobs.length === 0 ? (
                <div className="p-4 text-center text-[13px] text-[var(--fc-text-muted)] rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)]">
                  No stored blobs found.
                </div>
              ) : (
                blobs.map((b) => {
                  const id = String(b.id || "");
                  const isEditing = editingBlobId === id;
                  return (
                    <div
                      key={id}
                      className="p-3 rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium text-[var(--fc-text-primary)] truncate">
                            {String(b.name || id)}
                          </div>
                          <div className="text-[11px] fc-mono text-[var(--fc-text-muted)] truncate">
                            {String(b.mime || "unknown")} · {formatBytes(Number(b.bytes || 0))} · {id}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handlePreviewBlob(b)}
                            className="fc-tap-target fc-focus-ring px-2.5 py-1 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[12px] text-[var(--fc-text-primary)]"
                          >
                            View
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete blob ${id}`}
                            onClick={async () => {
                              try {
                                await opencodeClient.deleteBlob(id);
                                onToast("Blob deleted", "success");
                                await refreshBlobs();
                              } catch (err) {
                                onToast(err instanceof Error ? err.message : "Delete failed", "danger");
                              }
                            }}
                            className="fc-tap-target fc-focus-ring p-1.5 rounded-[var(--fc-radius-md)] text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)]"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                      {isEditing ? (
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={editingBlobName}
                            onChange={(e) => setEditingBlobName(e.target.value)}
                            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[16px] sm:text-[13px] text-[var(--fc-text-primary)]"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await opencodeClient.updateBlob(id, { name: editingBlobName.trim() });
                                setEditingBlobId(null);
                                onToast("Blob updated", "success");
                                await refreshBlobs();
                              } catch (err) {
                                onToast(err instanceof Error ? err.message : "Update failed", "danger");
                              }
                            }}
                            className="fc-tap-target fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-medium"
                          >
                            Save
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingBlobId(id);
                            setEditingBlobName(String(b.name || ""));
                          }}
                          className="fc-focus-ring text-[11.5px] text-[var(--fc-accent)]"
                        >
                          Rename
                        </button>
                      )}
                    </div>
                  );
                })
              )}
              {blobNextCursor && (
                <button
                  type="button"
                  onClick={() => void refreshBlobs(blobNextCursor, true)}
                  className="fc-tap-target fc-focus-ring w-full py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[12.5px] text-[var(--fc-text-primary)]"
                >
                  Load more blobs
                </button>
              )}
            </div>
          </>
        )}

        {tab === "voice" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-[12.5px] text-[var(--fc-text-secondary)]">
                Default: <span className="fc-mono">{defaultVoiceModel || "none"}</span>
              </div>
              <button
                type="button"
                aria-label="Refresh voice models"
                onClick={() => void refreshVoice()}
                className="fc-tap-target fc-focus-ring p-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-primary)]"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
            {voiceModels.length === 0 ? (
              <div className="p-4 text-center text-[13px] text-[var(--fc-text-muted)] rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)]">
                No voice models reported by server.
              </div>
            ) : (
              voiceModels.map((vm) => (
                <div
                  key={vm.model}
                  className="p-3 rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-medium text-[var(--fc-text-primary)] truncate">
                        {vm.name}
                      </div>
                      <div className="text-[11px] fc-mono text-[var(--fc-text-muted)] truncate">
                        {vm.provider} · {vm.engine} · {vm.model}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded-[var(--fc-radius-pill)] text-[10.5px] font-medium border ${
                        vm.available
                          ? "bg-[var(--fc-accent)]/15 border-[var(--fc-accent)] text-[var(--fc-accent)]"
                          : "bg-[var(--fc-bg-elevated)] border-[var(--fc-border)] text-[var(--fc-text-muted)]"
                      }`}
                    >
                      {vm.available ? "Ready" : "Key missing"}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {vm.transports.map((t) => (
                      <button
                        key={t}
                        type="button"
                        disabled={!vm.available || busy || t === "webrtc"}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            const res = await opencodeClient.createVoiceSession({
                              model: vm.model,
                              transport: { type: "websocket" },
                            });
                            setVoiceSessionResult(JSON.stringify(res, null, 2));
                            onToast(`Voice ${t} token issued`, "success");
                          } catch (err) {
                            onToast(
                              err instanceof Error ? err.message : "Voice session failed",
                              "danger",
                            );
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="fc-tap-target fc-focus-ring px-2.5 py-1 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[11.5px] text-[var(--fc-text-primary)] disabled:opacity-50"
                      >
                        {t === "websocket" ? "Start WS session" : "WebRTC (SDP required)"}
                      </button>
                    ))}
                  </div>
                </div>
              ))
            )}
            {voiceSessionResult && (
              <pre className="p-3 rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] text-[11.5px] fc-mono whitespace-pre-wrap fc-selectable text-[var(--fc-text-primary)]">
                {voiceSessionResult}
              </pre>
            )}
          </div>
        )}
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <FullScreenView
        open={open}
        title="Studio, Blobs & Voice"
        subtitle="Generate media, inspect blobs, and manage voice sessions"
        onClose={onClose}
      >
        {content}
      </FullScreenView>
    );
  }

  return (
    <Modal open={open} title="Studio, Blobs & Voice" onClose={onClose} maxWidthClass="max-w-3xl">
      <div className="h-[72vh] min-h-0">{content}</div>
    </Modal>
  );
};
