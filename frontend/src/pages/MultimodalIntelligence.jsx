import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  AudioLines,
  BookOpen,
  BrainCircuit,
  Camera,
  CheckCircle2,
  CloudRain,
  Compass,
  Cpu,
  Download,
  FileText,
  Globe,
  Leaf,
  MapPin,
  Mic,
  MicOff,
  Printer,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Trees,
  Upload,
  Video,
  X
} from "lucide-react";
import {
  Disclosure,
  ErrorState,
  InfoTip,
  NoticeBanner,
  PageHelp
} from "../components/common/StateViews";
import { extractApiError, resolveMediaUrl } from "../services/api";
import { multimodalService } from "../services/multimodalService";

const AGENT_ICONS = {
  agent_01_species_id: BrainCircuit,
  agent_02_habitat: Trees,
  agent_03_geography: Globe,
  agent_04_behavior: Activity,
  agent_05_climate: CloudRain,
  agent_06_conservation: Leaf,
  agent_07_threats: AlertTriangle,
  agent_08_validation: ShieldCheck,
  agent_09_research: BookOpen,
  agent_10_biodiversity: Sparkles,
  agent_11_risk: ShieldAlert,
  agent_12_fact_check: CheckCircle2
};

const STATUS_BADGES = {
  waiting: { label: "Waiting", cls: "border-lineStrong bg-surfaceAlt text-inkMuted" },
  processing: { label: "Processing", cls: "border-sky-400/40 bg-sky-400/15 text-sky-300 animate-pulse" },
  completed: { label: "Completed", cls: "border-accent/40 bg-accent/15 text-accent" },
  failed: { label: "Failed", cls: "border-rose-400/40 bg-rose-400/15 text-rose-300" },
  needs_verification: { label: "Needs Verification", cls: "border-amber-400/40 bg-amber-400/15 text-amber-300" }
};

async function sampleRepresentativeVideoFrames(videoFile, maxFrames = 4) {
  return new Promise((resolve) => {
    const videoEl = document.createElement("video");
    const objectUrl = URL.createObjectURL(videoFile);
    videoEl.preload = "metadata";
    videoEl.muted = true;
    videoEl.playsInline = true;
    videoEl.src = objectUrl;

    const cleanup = () => URL.revokeObjectURL(objectUrl);

    videoEl.onerror = () => {
      cleanup();
      resolve([]);
    };

    videoEl.onloadedmetadata = async () => {
      const dur = Number.isFinite(videoEl.duration) && videoEl.duration > 0 ? videoEl.duration : 1.0;
      const w = videoEl.videoWidth || 640;
      const h = videoEl.videoHeight || 360;
      const targetW = Math.min(w, 640);
      const targetH = Math.max(1, Math.round((targetW / w) * h));
      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        cleanup();
        resolve([]);
        return;
      }

      const fractions = [0.15, 0.4, 0.65, 0.85].slice(0, maxFrames);
      const frames = [];
      for (let i = 0; i < fractions.length; i++) {
        const t = Math.min(Math.max(0.05, dur * fractions[i]), Math.max(0.05, dur - 0.05));
        await new Promise((seekDone) => {
          videoEl.onseeked = () => {
            ctx.drawImage(videoEl, 0, 0, targetW, targetH);
            canvas.toBlob(
              (blob) => {
                if (blob) {
                  frames.push({
                    file: new File([blob], `frame_${i + 1}.jpg`, { type: "image/jpeg" }),
                    timestampSec: Number(t.toFixed(2)),
                    previewUrl: URL.createObjectURL(blob)
                  });
                }
                seekDone();
              },
              "image/jpeg",
              0.82
            );
          };
          videoEl.currentTime = t;
        });
      }
      cleanup();
      resolve(frames);
    };
  });
}

export default function MultimodalIntelligence() {
  // Channel A: Live Camera
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const resultsSectionRef = useRef(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraCapture, setCameraCapture] = useState(null);
  const [cameraError, setCameraError] = useState("");

  // Channel B: Photo Upload (multiple)
  const [uploadedImages, setUploadedImages] = useState([]);

  // Channel C: Animal Audio + Voice Description
  const [animalAudioFile, setAnimalAudioFile] = useState(null);
  const [voiceAudioFile, setVoiceAudioFile] = useState(null);
  const [voiceTranscript, setVoiceTranscript] = useState("");
  const [recordingMode, setRecordingMode] = useState(null); // "animal" | "voice" | null
  const mediaRecRef = useRef(null);
  const speechRecRef = useRef(null);
  const audioChunksRef = useRef([]);

  // Channel D: Video + client-sampled representative frames
  const [videoFile, setVideoFile] = useState(null);
  const [sampledFrames, setSampledFrames] = useState([]);
  const [samplingVideo, setSamplingVideo] = useState(false);

  // Channel E: Text Observation
  const [textDescription, setTextDescription] = useState("");

  // Channel F: Location
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [manualLocation, setManualLocation] = useState("");
  const [privacyMaskGps, setPrivacyMaskGps] = useState(true);
  const [gpsStatus, setGpsStatus] = useState("");

  // Run execution + polling state
  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [submitError, setSubmitError] = useState("");
  const [runData, setRunData] = useState(null);
  const pollTimerRef = useRef(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      if (mediaRecRef.current && mediaRecRef.current.state !== "inactive") {
        try {
          mediaRecRef.current.stop();
        } catch {
          // ignore cleanup
        }
      }
      if (speechRecRef.current) {
        try {
          speechRecRef.current.stop();
        } catch {
          // ignore cleanup
        }
      }
    };
  }, [stopCamera]);

  const handleStartCamera = async () => {
    setCameraError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("Camera access is not supported in this browser context.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });
    } catch (err) {
      setCameraError(err?.message || "Permission denied or camera unavailable.");
    }
  };

  const handleCaptureCameraFrame = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(v, 0, 0);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `camera_capture_${Date.now()}.jpg`, { type: "image/jpeg" });
        setCameraCapture({
          file,
          previewUrl: URL.createObjectURL(blob),
          capturedAt: new Date().toISOString()
        });
        stopCamera();
      },
      "image/jpeg",
      0.88
    );
  };

  const handlePhotoFiles = (fileList) => {
    const incoming = Array.from(fileList || []).filter((f) => /\.(jpe?g|png|webp|bmp)$/i.test(f.name));
    setUploadedImages((prev) => [
      ...prev,
      ...incoming.map((f) => ({ file: f, previewUrl: URL.createObjectURL(f), id: `${f.name}-${Date.now()}-${Math.random()}` }))
    ]);
  };

  const startAudioRecording = async (targetMode) => {
    setSubmitError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setSubmitError("Microphone recording is unavailable in this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        const file = new File(
          [blob],
          targetMode === "voice" ? `voice_note_${Date.now()}.webm` : `wildlife_sound_${Date.now()}.webm`,
          { type: "audio/webm" }
        );
        if (targetMode === "voice") {
          setVoiceAudioFile(file);
        } else {
          setAnimalAudioFile(file);
        }
        setRecordingMode(null);
      };

      // Optional live browser Speech-to-Text when recording human voice description
      if (targetMode === "voice") {
        const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (SpeechRec) {
          const sr = new SpeechRec();
          sr.continuous = true;
          sr.interimResults = true;
          sr.lang = "en-US";
          sr.onresult = (event) => {
            const text = Array.from(event.results)
              .map((r) => r[0].transcript)
              .join(" ")
              .trim();
            setVoiceTranscript(text);
          };
          sr.onerror = () => {};
          try {
            sr.start();
            speechRecRef.current = sr;
          } catch {
            // ignore optional speech API failure
          }
        }
      }

      mediaRecRef.current = recorder;
      recorder.start();
      setRecordingMode(targetMode);
    } catch (err) {
      setSubmitError(err?.message || "Microphone permission denied.");
    }
  };

  const stopAudioRecording = () => {
    if (mediaRecRef.current && mediaRecRef.current.state !== "inactive") {
      mediaRecRef.current.stop();
    }
    if (speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {
        // ignore
      }
      speechRecRef.current = null;
    }
  };

  const handleVideoSelect = async (file) => {
    if (!file) return;
    setVideoFile(file);
    setSamplingVideo(true);
    try {
      const frames = await sampleRepresentativeVideoFrames(file, 4);
      setSampledFrames(frames);
    } finally {
      setSamplingVideo(false);
    }
  };

  const handleLocateGps = () => {
    if (!navigator.geolocation) {
      setGpsStatus("Browser geolocation unsupported; enter location manually.");
      return;
    }
    setGpsStatus("Requesting GPS coordinates...");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(pos.coords.latitude.toFixed(5));
        setLongitude(pos.coords.longitude.toFixed(5));
        setGpsStatus(`GPS captured (±${Math.round(pos.coords.accuracy)}m accuracy).`);
      },
      (err) => {
        setGpsStatus(err?.message || "GPS denied; use manual location fields.");
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const evidenceSummaryCount = useMemo(() => {
    let n = uploadedImages.length;
    if (cameraCapture) n += 1;
    if (animalAudioFile) n += 1;
    if (voiceAudioFile) n += 1;
    if (videoFile) n += 1;
    if (textDescription.trim() || voiceTranscript.trim()) n += 1;
    return n;
  }, [uploadedImages, cameraCapture, animalAudioFile, voiceAudioFile, videoFile, textDescription, voiceTranscript]);

  const handleStartAnalysis = async () => {
    if (evidenceSummaryCount === 0) {
      setSubmitError("Attach at least one evidence channel (camera capture, photo, audio, video, voice note, or text) before starting.");
      return;
    }
    if (pollTimerRef.current) clearInterval(pollTimerRef.current);

    setSubmitting(true);
    setUploadProgress(0);
    setSubmitError("");
    setRunData(null);

    try {
      const fd = new FormData();
      if (cameraCapture?.file) fd.append("camera_capture", cameraCapture.file);
      uploadedImages.forEach((item) => fd.append("images", item.file));
      if (animalAudioFile) fd.append("animal_audio", animalAudioFile);
      if (voiceAudioFile) fd.append("voice_audio", voiceAudioFile);
      if (videoFile) fd.append("video", videoFile);
      sampledFrames.forEach((f) => fd.append("video_frames", f.file));
      if (textDescription.trim()) fd.append("text_description", textDescription.trim());
      if (voiceTranscript.trim()) fd.append("voice_transcript", voiceTranscript.trim());
      if (latitude.trim() !== "") fd.append("latitude", latitude.trim());
      if (longitude.trim() !== "") fd.append("longitude", longitude.trim());
      if (manualLocation.trim()) fd.append("manual_location", manualLocation.trim());
      fd.append("privacy_mask_gps", privacyMaskGps ? "true" : "false");
      fd.append("allow_network", "true");
      fd.append("run_sync", "false");

      const initialRun = await multimodalService.submitObservation(fd, {
        onUploadProgress: (ev) => {
          if (ev.total) setUploadProgress(Math.round((ev.loaded / ev.total) * 100));
        }
      });
      setRunData(initialRun);
      requestAnimationFrame(() => {
        resultsSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });

      // Poll live 12-agent execution status cleanly until terminal state (tolerant to transient blips)
      const runId = initialRun.run_id;
      let errStreak = 0;
      pollTimerRef.current = setInterval(async () => {
        try {
          const latest = await multimodalService.getRunStatus(runId);
          errStreak = 0;
          setRunData(latest);
          if (["completed", "partial", "failed"].includes(latest.overall_status)) {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
          }
        } catch (pollErr) {
          errStreak += 1;
          if (errStreak >= 4) {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
            setSubmitError(extractApiError(pollErr, "Lost connection while polling 12-agent analysis status."));
          }
        }
      }, 450);
    } catch (err) {
      setSubmitError(extractApiError(err, "Failed to start 12-agent multimodal intelligence analysis."));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadJsonReport = () => {
    if (!runData?.master_report) return;
    const blob = new Blob([JSON.stringify(runData.master_report, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${runData.observation?.observation_id || runData.run_id}_wildlife_report.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const obs = runData?.observation;
  const master = runData?.master_report;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-accent/40 bg-accent/15 text-accent">
              <Cpu className="h-4 w-4" aria-hidden="true" />
            </span>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-ink">
              Multimodal 12-Agent Wildlife Intelligence
            </h1>
            <span className="rounded-full border border-accent/35 bg-accent/10 px-2.5 py-0.5 text-[11px] font-medium text-accent">
              Evidence Fusion + Master Coordinator
            </span>
          </div>
          <p className="mt-1.5 text-sm text-inkMuted max-w-3xl">
            Combine any mix of live camera, photos, animal bioacoustics, spoken voice notes, videos, text, and GPS.
            All 12 specialist agents analyze the unified observation and preserve cross-modal disagreements transparently.
          </p>
        </div>
        <PageHelp featureKey="multimodalIntelligence" />
      </div>

      {submitError && <ErrorState message={submitError} />}

      {/* 1. MULTIMODAL EVIDENCE SUBMISSION CHANNELS (A - F) */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {/* A. LIVE CAMERA */}
        <section className="rounded-xl border border-line bg-surface p-4 space-y-3 flex flex-col justify-between">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-ink flex items-center gap-2">
                <Camera className="h-4 w-4 text-accent" aria-hidden="true" />
                A. Live Camera
              </h2>
              <InfoTip text="Capture real-time camera frames directly from your webcam or mobile camera." />
            </div>

            {cameraError && <p className="text-xs text-rose-300">{cameraError}</p>}

            {cameraActive ? (
              <div className="space-y-2">
                <video ref={videoRef} autoPlay muted playsInline className="w-full h-40 rounded-lg bg-black object-cover" />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleCaptureCameraFrame}
                    className="flex-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-canvas"
                  >
                    Capture Snapshot
                  </button>
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="rounded-lg border border-lineStrong px-3 py-1.5 text-xs text-inkMuted"
                  >
                    Stop
                  </button>
                </div>
              </div>
            ) : cameraCapture ? (
              <div className="relative rounded-lg overflow-hidden border border-accent/40">
                <img src={cameraCapture.previewUrl} alt="Live camera snapshot" className="w-full h-40 object-cover" />
                <button
                  type="button"
                  aria-label="Remove camera capture"
                  onClick={() => setCameraCapture(null)}
                  className="absolute top-2 right-2 rounded-full bg-black/70 p-1 text-white hover:bg-black"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleStartCamera}
                className="w-full h-36 rounded-lg border border-dashed border-lineStrong bg-surfaceAlt flex flex-col items-center justify-center gap-2 text-xs text-inkMuted hover:border-accent/60 hover:text-ink transition-colors"
              >
                <Camera className="h-6 w-6 text-accent" />
                <span>Activate Live Camera Stream</span>
              </button>
            )}
          </div>
        </section>

        {/* B. UPLOAD PHOTO */}
        <section className="rounded-xl border border-line bg-surface p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink flex items-center gap-2">
              <Upload className="h-4 w-4 text-accent" aria-hidden="true" />
              B. Upload Photos
            </h2>
            <InfoTip text="Upload one or multiple wildlife/camera-trap images (JPG, PNG, WEBP). Quality blur & exposure checks run automatically." />
          </div>

          <label className="block cursor-pointer rounded-lg border border-dashed border-lineStrong bg-surfaceAlt p-4 text-center hover:border-accent/60 transition-colors">
            <span className="text-xs text-inkMuted">Click or drop JPG, PNG, WEBP photos (multi-select supported)</span>
            <input
              type="file"
              accept=".jpg,.jpeg,.png,.webp,.bmp"
              multiple
              onChange={(e) => handlePhotoFiles(e.target.files)}
              className="hidden"
            />
          </label>

          {uploadedImages.length > 0 && (
            <div className="grid grid-cols-3 gap-2">
              {uploadedImages.map((img) => (
                <div key={img.id} className="relative rounded-md overflow-hidden border border-line">
                  <img src={img.previewUrl} alt={img.file.name} className="h-16 w-full object-cover" />
                  <button
                    type="button"
                    aria-label={`Remove ${img.file.name}`}
                    onClick={() => setUploadedImages((p) => p.filter((x) => x.id !== img.id))}
                    className="absolute top-1 right-1 rounded-full bg-black/75 p-0.5 text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* C. VOICE & ANIMAL AUDIO */}
        <section className="rounded-xl border border-line bg-surface p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink flex items-center gap-2">
              <AudioLines className="h-4 w-4 text-accent" aria-hidden="true" />
              C. Audio (Wildlife vs Voice)
            </h2>
            <InfoTip text="Record or upload wildlife calls and spoken observer descriptions separately so the bioacoustic classifier and STT handle each appropriately." />
          </div>

          <div className="space-y-2 text-xs">
            <div className="rounded-lg border border-line bg-surfaceAlt p-2.5 space-y-1.5">
              <div className="flex items-center justify-between font-medium text-ink">
                <span>1. Animal / Bioacoustic Sound</span>
                {recordingMode === "animal" ? (
                  <button type="button" onClick={stopAudioRecording} className="inline-flex items-center gap-1 text-rose-300">
                    <Square className="h-3 w-3" /> Stop
                  </button>
                ) : (
                  <button type="button" onClick={() => startAudioRecording("animal")} className="inline-flex items-center gap-1 text-accent">
                    <Mic className="h-3 w-3" /> Record Call
                  </button>
                )}
              </div>
              <input
                aria-label="Upload animal audio recording"
                type="file"
                accept=".wav,.mp3,.ogg,.flac,.m4a,.webm"
                onChange={(e) => setAnimalAudioFile(e.target.files?.[0] || null)}
                className="block w-full text-[11px] text-inkMuted"
              />
              {animalAudioFile && <div className="text-[11px] text-accent truncate">Attached: {animalAudioFile.name}</div>}
            </div>

            <div className="rounded-lg border border-line bg-surfaceAlt p-2.5 space-y-1.5">
              <div className="flex items-center justify-between font-medium text-ink">
                <span>2. Spoken Observer Description</span>
                {recordingMode === "voice" ? (
                  <button type="button" onClick={stopAudioRecording} className="inline-flex items-center gap-1 text-rose-300">
                    <MicOff className="h-3 w-3" /> Stop Dictation
                  </button>
                ) : (
                  <button type="button" onClick={() => startAudioRecording("voice")} className="inline-flex items-center gap-1 text-accent">
                    <Mic className="h-3 w-3" /> Dictate Voice
                  </button>
                )}
              </div>
              <input
                aria-label="Upload spoken voice recording"
                type="file"
                accept=".wav,.mp3,.ogg,.flac,.m4a,.webm"
                onChange={(e) => setVoiceAudioFile(e.target.files?.[0] || null)}
                className="block w-full text-[11px] text-inkMuted"
              />
              <textarea
                aria-label="Voice speech transcript"
                rows={2}
                placeholder="Live voice speech transcript appears here (editable)..."
                value={voiceTranscript}
                onChange={(e) => setVoiceTranscript(e.target.value)}
                className="w-full rounded border border-line bg-canvas px-2 py-1 text-[11px] text-ink"
              />
            </div>
          </div>
        </section>

        {/* D. VIDEO UPLOAD */}
        <section className="rounded-xl border border-line bg-surface p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink flex items-center gap-2">
              <Video className="h-4 w-4 text-accent" aria-hidden="true" />
              D. Video Upload
            </h2>
            <InfoTip text="Automatically samples up to 4 representative keyframes client-side alongside container & audio inspection (never processes redundant frames)." />
          </div>

          <input
            aria-label="Upload wildlife video file"
            type="file"
            accept=".mp4,.webm,.mov,.m4v"
            onChange={(e) => handleVideoSelect(e.target.files?.[0] || null)}
            className="block w-full text-xs text-inkMuted file:mr-2 file:rounded-lg file:border-0 file:bg-surfaceAlt file:px-3 file:py-1.5 file:text-xs file:text-ink"
          />
          {samplingVideo && <p className="text-xs text-sky-300">Sampling representative keyframes...</p>}
          {videoFile && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-inkMuted">
                <span className="truncate">{videoFile.name}</span>
                <button
                  type="button"
                  onClick={() => {
                    setVideoFile(null);
                    setSampledFrames([]);
                  }}
                  className="text-rose-300 hover:underline"
                >
                  Clear
                </button>
              </div>
              {sampledFrames.length > 0 && (
                <div className="grid grid-cols-4 gap-1.5">
                  {sampledFrames.map((f, idx) => (
                    <div key={idx} className="rounded overflow-hidden border border-line">
                      <img src={f.previewUrl} alt={`Frame ${idx + 1}`} className="h-12 w-full object-cover" />
                      <div className="bg-canvas px-1 py-0.5 text-[10px] text-center text-inkDim">{f.timestampSec}s</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* E. TEXT OBSERVATION */}
        <section className="rounded-xl border border-line bg-surface p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink flex items-center gap-2">
              <FileText className="h-4 w-4 text-accent" aria-hidden="true" />
              E. Field Observation Notes
            </h2>
            <InfoTip text="User-written descriptions are extracted for clues and explicitly labeled as unverified_user_claim until corroborated." />
          </div>
          <textarea
            aria-label="Text description of wildlife observation"
            rows={5}
            placeholder="Describe appearance, vocalization, behavior, habitat (e.g., 'Saw a dark blue whistling thrush foraging along a rocky forest stream at dawn')..."
            value={textDescription}
            onChange={(e) => setTextDescription(e.target.value)}
            className="w-full rounded-lg border border-line bg-canvas p-2.5 text-xs text-ink focus:border-accent focus:outline-none"
          />
        </section>

        {/* F. GPS & LOCATION CONTEXT */}
        <section className="rounded-xl border border-line bg-surface p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink flex items-center gap-2">
              <MapPin className="h-4 w-4 text-accent" aria-hidden="true" />
              F. Location &amp; GPS
            </h2>
            <button
              type="button"
              onClick={handleLocateGps}
              className="inline-flex items-center gap-1 rounded-md border border-accent/40 bg-accent/10 px-2 py-1 text-[11px] font-medium text-accent hover:bg-accent/20"
            >
              <Compass className="h-3 w-3" /> Use Current GPS
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              aria-label="Latitude"
              type="text"
              placeholder="Latitude (e.g. 11.410)"
              value={latitude}
              onChange={(e) => setLatitude(e.target.value)}
              className="rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs text-ink"
            />
            <input
              aria-label="Longitude"
              type="text"
              placeholder="Longitude (e.g. 76.700)"
              value={longitude}
              onChange={(e) => setLongitude(e.target.value)}
              className="rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs text-ink"
            />
          </div>
          <input
            aria-label="Manual location name"
            type="text"
            placeholder="Manual location / sanctuary (e.g. Mudumalai Forest)"
            value={manualLocation}
            onChange={(e) => setManualLocation(e.target.value)}
            className="w-full rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs text-ink"
          />
          <label className="flex items-center gap-2 text-[11px] text-inkMuted cursor-pointer">
            <input
              type="checkbox"
              checked={privacyMaskGps}
              onChange={(e) => setPrivacyMaskGps(e.target.checked)}
              className="accent-accent"
            />
            Mask sensitive GPS coordinates (~100m grid precision) in stored report
          </label>
          {gpsStatus && <p className="text-[11px] text-inkDim">{gpsStatus}</p>}
        </section>
      </div>

      {/* PREVIEW & START ANALYSIS BAR */}
      <div className="rounded-xl border border-accent/35 bg-surface p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="text-xs font-semibold uppercase tracking-wider text-accent">
            Observation Evidence Preview ({evidenceSummaryCount} channel item{evidenceSummaryCount === 1 ? "" : "s"} staged)
          </div>
          <div className="text-xs text-inkMuted flex flex-wrap gap-2">
            <span>Camera: {cameraCapture ? "1 snapshot" : "None"}</span>
            <span>· Photos: {uploadedImages.length}</span>
            <span>· Animal Audio: {animalAudioFile ? animalAudioFile.name : "None"}</span>
            <span>· Voice: {voiceAudioFile || voiceTranscript.trim() ? "Attached" : "None"}</span>
            <span>· Video: {videoFile ? `${videoFile.name} (${sampledFrames.length} frames)` : "None"}</span>
            <span>· Text: {textDescription.trim() ? "Yes" : "None"}</span>
            <span>· GPS: {latitude && longitude ? `${latitude}, ${longitude}` : manualLocation || "Unset"}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleStartAnalysis}
          disabled={submitting || samplingVideo}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-xs font-bold tracking-wide text-canvas hover:bg-accent/90 disabled:opacity-50 shrink-0 transition-colors"
        >
          <Cpu className={`h-4 w-4 ${submitting ? "animate-spin" : ""}`} />
          {submitting ? `UPLOADING (${uploadProgress}%)...` : "START INTELLIGENCE ANALYSIS"}
        </button>
      </div>

      {/* 2. 12-AGENT LIVE DASHBOARD */}
      {runData && (
        <section ref={resultsSectionRef} className="space-y-4">
          <div className="rounded-xl border border-line bg-surface p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-ink">
                  12-Agent Live Orchestration ({runData.run_id})
                </h2>
                <p className="text-xs text-inkMuted">
                  Observation {obs?.observation_id} · Modalities: {(obs?.input_modalities || []).join(", ") || "none"} ·
                  API Telemetry: Gemini {runData.api_usage?.gemini_success || 0}/{runData.api_usage?.gemini_attempts || 0}, GBIF{" "}
                  {runData.api_usage?.gbif_calls || 0}, Open-Meteo {runData.api_usage?.open_meteo_calls || 0}
                </p>
              </div>
              <span
                className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                  (STATUS_BADGES[runData.overall_status] || STATUS_BADGES.processing).cls
                }`}
              >
                {runData.overall_status.toUpperCase()} ({runData.progress_percent}%)
              </span>
            </div>

            <div className="h-2 w-full rounded-full bg-surfaceAlt overflow-hidden">
              <div
                className="h-full bg-accent transition-all duration-300"
                style={{ width: `${runData.progress_percent}%` }}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
              {(runData.agents || []).map((ag) => {
                const Icon = AGENT_ICONS[ag.agent_id] || BrainCircuit;
                const badge = STATUS_BADGES[ag.status] || STATUS_BADGES.waiting;
                return (
                  <div key={ag.agent_id} className="rounded-xl border border-line bg-surfaceAlt p-3.5 space-y-2.5 flex flex-col justify-between">
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-lineStrong bg-surface text-accent">
                            <Icon className="h-3.5 w-3.5" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-ink truncate">{ag.agent_name}</div>
                            <div className="text-[10.5px] text-inkDim truncate">Wave {ag.wave} · {ag.role}</div>
                          </div>
                        </div>
                        <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </div>

                      <div className="h-1 w-full rounded-full bg-canvas overflow-hidden">
                        <div className="h-full bg-accent/80 transition-all duration-300" style={{ width: `${ag.progress}%` }} />
                      </div>

                      <p className="text-xs text-inkMuted leading-relaxed">{ag.summary}</p>
                    </div>

                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between text-[10.5px] text-inkDim">
                        <span>
                          Confidence:{" "}
                          <strong className="text-ink">
                            {ag.confidence !== null && ag.confidence !== undefined ? `${Math.round(ag.confidence * 100)}%` : "N/A"}
                          </strong>
                        </span>
                        <span>Evidence: {ag.supporting_evidence_ids?.length || 0}</span>
                      </div>

                      <Disclosure label="Detailed Agent Findings" summary={`${ag.execution_ms}ms`}>
                        <div className="space-y-2 text-[11px] text-inkMuted">
                          {ag.warnings?.length > 0 && (
                            <div className="text-amber-300">Warnings: {ag.warnings.join("; ")}</div>
                          )}
                          <pre className="overflow-x-auto rounded bg-canvas p-2 text-[10.5px] text-ink">
                            {JSON.stringify(ag.findings, null, 2)}
                          </pre>
                        </div>
                      </Disclosure>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* 3. FINAL MASTER COORDINATOR INTELLIGENCE REPORT */}
      {master && (
        <section className="rounded-xl border border-accent/35 bg-surface p-5 space-y-5 print:border-none">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-line pb-4">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-accent">
                Master Coordinator Wildlife Intelligence Dossier
              </div>
              <h2 className="mt-1 text-xl font-bold text-ink">
                {master.final_species_assessment?.primary_common_name || "Inconclusive"}
                {master.scientific_identification?.scientific_name && (
                  <span className="ml-2 text-base font-normal italic text-inkMuted">
                    ({master.scientific_identification.scientific_name})
                  </span>
                )}
              </h2>
              <p className="mt-1 text-xs text-inkMuted">
                {master.final_species_assessment?.status} · Calibrated Confidence:{" "}
                <strong className="text-ink">
                  {Math.round((master.final_species_assessment?.calibrated_confidence || 0) * 100)}%
                </strong>{" "}
                · Agreement: <strong className="text-ink">{master.modality_agreement?.agreement_status}</strong>
              </p>
            </div>

            <div className="flex items-center gap-2 print:hidden">
              <button
                type="button"
                onClick={handleDownloadJsonReport}
                className="inline-flex items-center gap-1.5 rounded-lg border border-lineStrong bg-surfaceAlt px-3 py-1.5 text-xs font-medium text-ink hover:border-accent/60"
              >
                <Download className="h-3.5 w-3.5 text-accent" /> Export JSON Report
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-lineStrong bg-surfaceAlt px-3 py-1.5 text-xs font-medium text-ink hover:border-accent/60"
              >
                <Printer className="h-3.5 w-3.5 text-accent" /> Print / PDF
              </button>
            </div>
          </div>

          {master.inconclusive && (
            <NoticeBanner tone="warn" title="Inconclusive / Verification Required">
              {master.uncertainties?.join(" | ") ||
                "Evidence is insufficient, unverified, or conflicting; automated taxonomic certainty has been withheld."}
            </NoticeBanner>
          )}

          {master.contradictions?.length > 0 && (
            <NoticeBanner tone="error" title="Cross-Modality Disagreement Detected">
              {master.contradictions.map((c) => c.description).join(" ")}
            </NoticeBanner>
          )}

          {/* Claim Distinctions: Verified vs AI vs User Claims */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="rounded-lg border border-accent/30 bg-surfaceAlt p-3 space-y-1">
              <div className="font-semibold text-accent">Verified Evidence Facts</div>
              <ul className="list-disc pl-4 text-inkMuted space-y-1">
                {(master.claim_distinctions?.verified_ecological_facts || []).map((f, idx) => (
                  <li key={idx}>{f}</li>
                ))}
              </ul>
            </div>
            <div className="rounded-lg border border-sky-400/30 bg-surfaceAlt p-3 space-y-1">
              <div className="font-semibold text-sky-300">AI Model Predictions</div>
              <ul className="list-disc pl-4 text-inkMuted space-y-1">
                {(master.claim_distinctions?.ai_model_predictions || []).map((p, idx) => (
                  <li key={idx}>{p}</li>
                ))}
              </ul>
            </div>
            <div className="rounded-lg border border-amber-400/30 bg-surfaceAlt p-3 space-y-1">
              <div className="font-semibold text-amber-300">Unverified User Claims</div>
              <ul className="list-disc pl-4 text-inkMuted space-y-1">
                {(master.claim_distinctions?.unverified_user_claims || ["None submitted"]).map((u, idx) => (
                  <li key={idx}>{u}</li>
                ))}
              </ul>
            </div>
          </div>

          {/* Traceable Modality Evidence Previews (Images, Spectrograms, Transcripts, Videos) */}
          {(obs?.evidence?.images?.length > 0 || obs?.evidence?.audio?.length > 0) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
              {obs.evidence.images.map((im) => (
                <div key={im.evidence_id} className="rounded-lg border border-line bg-surfaceAlt p-3 flex gap-3">
                  {im.media_url && (
                    <img
                      src={resolveMediaUrl(im.media_url)}
                      alt={im.filename}
                      className="h-20 w-24 shrink-0 rounded object-cover border border-line"
                    />
                  )}
                  <div className="space-y-1 min-w-0">
                    <div className="font-semibold text-ink">
                      {im.evidence_id} ({im.source_channel})
                    </div>
                    <div className="text-inkMuted">
                      Resolution: {im.visual_characteristics?.resolution} · Quality Score: {im.quality_score}
                    </div>
                    {im.quality_flags?.length > 0 && (
                      <div className="text-amber-300">Quality Flags: {im.quality_flags.join(", ")}</div>
                    )}
                  </div>
                </div>
              ))}

              {obs.evidence.audio.map((aud) => (
                <div key={aud.evidence_id} className="rounded-lg border border-line bg-surfaceAlt p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-ink">
                      {aud.evidence_id} ({aud.source_channel}) → {aud.classified_as}
                    </span>
                  </div>
                  {aud.speech_transcript && (
                    <div className="rounded bg-canvas px-2.5 py-1.5 text-amber-200">
                      Transcript ({aud.transcript_source || "observer"}): &ldquo;{aud.speech_transcript}&rdquo;
                    </div>
                  )}
                  {aud.spectrogram_url && (
                    <img
                      src={resolveMediaUrl(aud.spectrogram_url)}
                      alt={`Spectrogram for ${aud.evidence_id}`}
                      className="h-20 w-full rounded object-cover border border-line"
                    />
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Ecological, Conservation & Action Matrix */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            <div className="rounded-lg border border-line bg-surfaceAlt p-3 space-y-1">
              <div className="font-semibold text-ink">Conservation &amp; Risk</div>
              <p className="text-inkMuted">IUCN Status: {master.conservation_status?.iucn_status}</p>
              <p className="text-accent">
                Risk Tier: {master.risk_assessment?.risk_tier} ({master.risk_assessment?.risk_score}/100)
              </p>
            </div>
            <div className="rounded-lg border border-line bg-surfaceAlt p-3 space-y-1">
              <div className="font-semibold text-ink">Habitat, Range &amp; Behavior</div>
              <p className="text-inkMuted">
                Habitat Match: {master.habitat_analysis?.matched_habitat?.name || "Unmatched"}
              </p>
              <p className="text-inkMuted">
                Diurnal Pattern: {master.behavior_analysis?.reference_diurnal_pattern || "Unknown"}
              </p>
            </div>
            <div className="rounded-lg border border-line bg-surfaceAlt p-3 space-y-1">
              <div className="font-semibold text-ink">Recommended Actions</div>
              <ul className="list-disc pl-4 text-inkMuted space-y-0.5">
                {(master.recommended_actions || []).map((act, idx) => (
                  <li key={idx}>{act}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
