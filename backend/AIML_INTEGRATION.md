# AIML Integration

Canopy audio and image upload routes call the shared Beyond the Canopy pipeline at the repository root.

## Audio

- BirdNET CPU inference is used for bird species candidates.
- Open set routing marks low confidence and unfamiliar observations for expert review.
- BirdNET embeddings are stored with detections for clustering.
- Spectrograms are generated and served through the existing media route.
- Environmental noise and low quality recordings are routed through the pipeline's DSP checks.

The BirdNET package is installed with `backend/requirements.txt`. Model weights are intentionally not committed; BirdNET downloads/caches them on first inference, so the first run needs network access.

## Images

The BioCLIP adapter provides organism-group screening and can use curated species prompts. Install optional dependencies with `python -m pip install torch open_clip_torch` and allow the first inference to download model weights. BioCLIP does not provide object boxes. If it is unavailable, the API reports that species recognition did not run and leaves the observation uncertain while retaining image-quality and ecological context.

## Running

From the repository root, start the Canopy backend and frontend as described in the main README. The frontend defaults to `http://127.0.0.1:8001`. The standalone Beyond the Canopy endpoints are available by starting `uvicorn api.main:app --host 127.0.0.1 --port 8000` from the repository root.
