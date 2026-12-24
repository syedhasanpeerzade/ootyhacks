"""Asynchronous 12-agent execution orchestrator with real-time state, timeouts, and logging."""

from __future__ import annotations

import asyncio
import json
import os
import tempfile
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from services.habitat_service import find_matching_habitat

from . import REPORTS_DIR
from .agents import AGENT_DEFINITIONS, execute_single_agent
from .coordinator import synthesize_master_report
from .fusion import fuse_multimodal_species_evidence
from .processors import (
    process_audio_evidence,
    process_image_evidence,
    process_location_context,
    process_text_evidence,
    process_video_evidence,
)
from .schemas import (
    AgentReport,
    EvidenceBundle,
    LocationContext,
    MultimodalRunRecord,
    UnifiedObservation,
)


class MultimodalOrchestrator:
    """Thread/async-safe orchestrator tracking live runs & atomic JSON persistence."""

    def __init__(self, reports_dir: Path | None = None) -> None:
        self._lock = threading.RLock()
        self._reports_dir = Path(reports_dir or REPORTS_DIR)
        self._runs: dict[str, MultimodalRunRecord] = {}
        self._tasks: set[asyncio.Task[Any]] = set()

    def _log(self, run: MultimodalRunRecord, stage: str, message: str) -> None:
        run.execution_logs.append({
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "stage": stage,
            "message": message,
        })
        run.updated_at = datetime.now(timezone.utc)

    def _persist_run(self, run: MultimodalRunRecord) -> None:
        self._reports_dir.mkdir(parents=True, exist_ok=True)
        out = self._reports_dir / f"{run.run_id}.json"
        payload = run.model_dump_json(indent=2)
        fd, tmp = tempfile.mkstemp(prefix="mm_", suffix=".tmp", dir=str(self._reports_dir))
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                fh.write(payload)
            os.replace(tmp, out)
        except Exception:
            try:
                os.unlink(tmp)
            except OSError:
                pass
            raise

    def create_initial_run(
        self,
        *,
        input_modalities: list[str],
        text_description: str,
        latitude: float | None,
        longitude: float | None,
        manual_location: str | None,
        privacy_mask_gps: bool,
        metadata: dict[str, Any] | None = None,
    ) -> MultimodalRunRecord:
        now = datetime.now(timezone.utc)
        run_id = f"RUN-{uuid.uuid4().hex[:10].upper()}"
        obs_id = f"OBS-{uuid.uuid4().hex[:8].upper()}"

        initial_agents = [
            AgentReport(
                agent_id=d["agent_id"],
                agent_name=d["agent_name"],
                role=d["role"],
                wave=d["wave"],
                status="waiting",
                progress=0,
                summary="Queued for observation evidence context.",
            )
            for d in AGENT_DEFINITIONS
        ]

        obs = UnifiedObservation(
            observation_id=obs_id,
            input_modalities=input_modalities,
            evidence=EvidenceBundle(text_description=text_description.strip()),
            location=LocationContext(
                latitude=round(latitude, 3) if (latitude is not None and privacy_mask_gps) else latitude,
                longitude=round(longitude, 3) if (longitude is not None and privacy_mask_gps) else longitude,
                manual_location=manual_location,
                privacy_masked=bool(privacy_mask_gps and latitude is not None),
            ),
            timestamp=now,
            metadata=metadata or {},
            processing_status="queued",
        )

        run = MultimodalRunRecord(
            run_id=run_id,
            created_at=now,
            updated_at=now,
            overall_status="queued",
            progress_percent=5,
            observation=obs,
            agents=initial_agents,
            api_usage={"gemini_attempts": 0, "gemini_success": 0, "gbif_calls": 0, "open_meteo_calls": 0},
        )
        self._log(run, "intake", f"Registered multimodal observation {obs_id} with modalities: {input_modalities}.")
        with self._lock:
            self._runs[run_id] = run
        return run

    async def execute_run(
        self,
        run_id: str,
        *,
        image_payloads: list[tuple[bytes, str, str]],
        audio_payloads: list[tuple[bytes, str, str, str | None]],
        video_payload: tuple[bytes, str] | None,
        video_frame_payloads: list[tuple[bytes, str]],
        video_audio_payload: tuple[bytes, str] | None,
        text_description: str,
        latitude: float | None,
        longitude: float | None,
        manual_location: str | None,
        privacy_mask_gps: bool,
        matched_habitat_dict: dict[str, Any] | None,
        allow_network: bool = True,
        agent_config: dict[str, Any] | None = None,
    ) -> MultimodalRunRecord:
        """Execute modality processors, evidence fusion, 3-wave 12-agent pipeline, and master coordinator."""
        run = self.get_run(run_id)
        if run is None:
            raise ValueError(f"Unknown run_id '{run_id}'.")

        cfg = agent_config or {}
        agent_timeout_s = float(cfg.get("agent_timeout_s", 12.0))

        run.overall_status = "processing"
        run.observation.processing_status = "processing"
        run.progress_percent = 12
        self._log(run, "modalities", "Starting isolated modality processing pipelines.")

        # 1. Process Images + Live Camera + Video Sampled Frames in parallel safely
        processed_images = []
        img_tasks = [
            process_image_evidence(
                raw_bytes=b,
                filename=fn,
                source_channel=ch,
                evidence_id=f"IMG-{idx + 1:02d}",
                allow_network=allow_network,
                api_usage=run.api_usage,
            )
            for idx, (b, fn, ch) in enumerate(image_payloads)
        ]
        frame_start = len(img_tasks)
        for f_idx, (fb, ffn) in enumerate(video_frame_payloads):
            img_tasks.append(
                process_image_evidence(
                    raw_bytes=fb,
                    filename=ffn,
                    source_channel="video_frame",
                    evidence_id=f"VFRM-{f_idx + 1:02d}",
                    allow_network=allow_network,
                    api_usage=run.api_usage,
                )
            )

        img_results = await asyncio.gather(*img_tasks, return_exceptions=True)
        video_sampled_frames = []
        for idx, res in enumerate(img_results):
            if isinstance(res, Exception):
                run.errors.append(f"Image evidence error: {res}")
                self._log(run, "image_error", str(res))
            else:
                if idx >= frame_start:
                    video_sampled_frames.append(res)
                else:
                    processed_images.append(res)

        run.observation.evidence.images = [*processed_images, *video_sampled_frames]

        # 2. Process Audio (Animal Sounds + Spoken Human Descriptions + Extracted Video Audio)
        aud_tasks = [
            process_audio_evidence(
                raw_bytes=b,
                filename=fn,
                source_channel=ch,
                evidence_id=f"AUD-{idx + 1:02d}",
                provided_transcript=tr,
                allow_network=allow_network,
                api_usage=run.api_usage,
            )
            for idx, (b, fn, ch, tr) in enumerate(audio_payloads)
        ]
        has_vid_audio = video_audio_payload is not None
        if video_audio_payload is not None:
            vb, vfn = video_audio_payload
            aud_tasks.append(
                process_audio_evidence(
                    raw_bytes=vb,
                    filename=vfn,
                    source_channel="video_audio",
                    evidence_id="VAUD-01",
                    provided_transcript=None,
                    allow_network=allow_network,
                    api_usage=run.api_usage,
                )
            )

        aud_results = await asyncio.gather(*aud_tasks, return_exceptions=True)
        processed_audio = []
        extracted_vid_audio = None
        for idx, res in enumerate(aud_results):
            if isinstance(res, Exception):
                run.errors.append(f"Audio evidence error: {res}")
                self._log(run, "audio_error", str(res))
            else:
                processed_audio.append(res)
                if has_vid_audio and idx == len(aud_results) - 1:
                    extracted_vid_audio = res

        run.observation.evidence.audio = processed_audio

        # 3. Process Video Container if attached
        if video_payload is not None:
            vb, vfn = video_payload
            try:
                vid_item = await process_video_evidence(
                    raw_bytes=vb,
                    filename=vfn,
                    evidence_id="VID-01",
                    sampled_frames=video_sampled_frames,
                    extracted_audio=extracted_vid_audio,
                    allow_network=allow_network,
                    api_usage=run.api_usage,
                )
                run.observation.evidence.videos = [vid_item]
            except Exception as exc:
                run.errors.append(f"Video processing error: {exc}")
                self._log(run, "video_error", str(exc))

        # 4. Process Text & Voice Transcript Claims
        voice_transcripts = [a.speech_transcript for a in processed_audio if a.speech_transcript]
        run.observation.evidence.text_evidence = process_text_evidence(
            text_description=text_description,
            voice_transcripts=voice_transcripts,
            evidence_id="TXT-01",
        )
        run.progress_percent = 30
        self._log(run, "fusion", "Modalities extracted; fusing species candidates and querying geographical context.")

        # 5. Preliminary fusion -> location context -> calibrated final fusion
        prelim_candidates, _ = fuse_multimodal_species_evidence(run.observation.evidence, run.observation.location)
        top_hint = prelim_candidates[0].common_name if prelim_candidates else None

        run.observation.location = await process_location_context(
            latitude=latitude,
            longitude=longitude,
            manual_location=manual_location,
            privacy_mask_gps=privacy_mask_gps,
            matched_habitat=matched_habitat_dict,
            top_species_hint=top_hint,
            allow_network=allow_network,
            api_usage=run.api_usage,
        )

        final_candidates, fusion_summary = fuse_multimodal_species_evidence(run.observation.evidence, run.observation.location)
        run.observation.species_candidates = final_candidates
        run.observation.fusion_summary = fusion_summary
        run.progress_percent = 40
        self._log(
            run,
            "agents_start",
            f"Calibrated {len(final_candidates)} species candidate(s) (agreement={fusion_summary.agreement_status}). Dispatching 12 specialist agents.",
        )

        # 6. Execute 12 Specialist Agents across Waves A -> B -> C with live status transitions
        report_map: dict[str, AgentReport] = {}
        agent_idx_by_id = {a.agent_id: idx for idx, a in enumerate(run.agents)}

        async def _run_wave(wave_name: str, defs: list[dict[str, Any]], end_progress: int) -> None:
            for d in defs:
                idx = agent_idx_by_id[d["agent_id"]]
                run.agents[idx].status = "processing"
                run.agents[idx].progress = 45
                run.agents[idx].summary = f"Analyzing observation across {d['role'].lower()}..."

            results = await asyncio.gather(
                *(
                    execute_single_agent(d, run.observation, report_map, cfg, timeout_s=agent_timeout_s)
                    for d in defs
                )
            )
            for rep in results:
                idx = agent_idx_by_id[rep.agent_id]
                run.agents[idx] = rep
                report_map[rep.agent_id] = rep
                if rep.status == "failed":
                    run.errors.append(f"{rep.agent_id}: {rep.error}")
            run.progress_percent = end_progress
            self._log(run, f"wave_{wave_name}", f"Completed Wave {wave_name} ({len(results)} agents).")

        wave_a = [d for d in AGENT_DEFINITIONS if d["wave"] == "A"]
        wave_b = [d for d in AGENT_DEFINITIONS if d["wave"] == "B"]
        wave_c = [d for d in AGENT_DEFINITIONS if d["wave"] == "C"]

        await _run_wave("A", wave_a, 70)
        await _run_wave("B", wave_b, 88)
        await _run_wave("C", wave_c, 96)

        # 7. Master Coordinator Synthesis
        run.master_report = synthesize_master_report(run.observation, report_map)
        any_failed = any(a.status == "failed" for a in run.agents) or bool(run.errors)
        run.overall_status = "partial" if any_failed else "completed"
        run.observation.processing_status = run.overall_status
        run.progress_percent = 100
        self._log(run, "completed", f"Master Coordinator finished ({run.overall_status}).")
        self._persist_run(run)
        return run

    def schedule_background_run(self, coro: Any) -> None:
        task = asyncio.create_task(coro)
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    def get_run(self, run_id: str) -> MultimodalRunRecord | None:
        with self._lock:
            found = self._runs.get(run_id)
        if found is not None:
            return found
        disk_path = self._reports_dir / f"{run_id}.json"
        if disk_path.is_file():
            try:
                loaded = MultimodalRunRecord.model_validate_json(disk_path.read_text(encoding="utf-8"))
                with self._lock:
                    self._runs[run_id] = loaded
                return loaded
            except Exception:
                return None
        return None

    def list_runs(self, limit: int = 20) -> list[dict[str, Any]]:
        with self._lock:
            mem_runs = list(self._runs.values())
        mem_runs.sort(key=lambda r: r.created_at, reverse=True)
        return [
            {
                "run_id": r.run_id,
                "observation_id": r.observation.observation_id,
                "created_at": r.created_at.isoformat(),
                "overall_status": r.overall_status,
                "progress_percent": r.progress_percent,
                "input_modalities": r.observation.input_modalities,
                "primary_species": (
                    r.master_report.final_species_assessment.get("primary_common_name")
                    if r.master_report
                    else None
                ),
                "inconclusive": r.master_report.inconclusive if r.master_report else None,
            }
            for r in mem_runs[:limit]
        ]


multimodal_orchestrator = MultimodalOrchestrator()
