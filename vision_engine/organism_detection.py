"""Organism recognition interface across animals, plants, and fungi.

Design rationale:
- We deliberately do NOT call internal/undocumented iNaturalist computer vision
  endpoints (respecting platform terms and rate limits).
- Recommended open-source pretrained biodiversity model: **BioCLIP**
  (`hf-hub:imageomics/bioclip` via `open_clip_torch`), trained on TreeOfLife-10M
  covering animals, plants, and fungi with zero-shot taxonomic classification.
- If `open_clip` / `torch` are not installed (e.g., before installing large GPU/CPU
  weights), this detector returns an HONEST unavailable status with `null` species
  and confidence — it NEVER fabricates predictions.
"""

from __future__ import annotations

import os
from typing import Any

from PIL import Image

# Default broad organism-group prompts for zero-shot BioCLIP screening.
# Users can pass species-level candidate labels when curating regional checklists.
DEFAULT_BIODIVERSITY_PROMPTS: list[tuple[str, str]] = [
    ("mammal", "a photo of a wild mammal"),
    ("bird", "a photo of a bird"),
    ("reptile", "a photo of a reptile such as a lizard or snake"),
    ("amphibian", "a photo of an amphibian such as a frog or toad"),
    ("insect", "a photo of an insect such as a butterfly, beetle, or bee"),
    ("plant", "a photo of a plant, tree, shrub, or flower"),
    ("fungi", "a photo of a mushroom or fungus"),
    ("background_no_organism", "a photo of empty landscape, sky, soil, or water with no organism"),
]

PROMPT_TO_BROAD_GROUP = {
    "mammal": "animal",
    "bird": "animal",
    "reptile": "animal",
    "amphibian": "animal",
    "insect": "animal",
    "plant": "plant",
    "fungi": "fungi",
    "background_no_organism": "non_biological",
}


class VisionInferenceError(RuntimeError):
    """Raised when the vision model cannot be loaded or fails during inference."""


class BioCLIPOrganismDetector:
    """Optional BioCLIP zero-shot classifier supporting animals, plants, and fungi."""

    def __init__(self, model_id: str | None = None) -> None:
        self.model_id = model_id or os.getenv("BTC_BIOCLIP_MODEL", "hf-hub:imageomics/bioclip")
        self._model: Any | None = None
        self._preprocess: Any | None = None
        self._tokenizer: Any | None = None
        self._device: str = "cpu"

    @property
    def is_loaded(self) -> bool:
        return self._model is not None

    @staticmethod
    def dependencies_installed() -> bool:
        import importlib.util

        return (
            importlib.util.find_spec("torch") is not None
            and importlib.util.find_spec("open_clip") is not None
        )

    def load_model(self) -> None:
        if self._model is not None:
            return
        if not self.dependencies_installed():
            raise VisionInferenceError(
                "BioCLIP dependencies (`torch` and `open_clip_torch`) are not installed. "
                "Install them explicitly if you want local zero-shot image classification across "
                "animals, plants, and fungi."
            )
        try:
            import open_clip
            import torch

            self._device = "cuda" if torch.cuda.is_available() else "cpu"
            model, _, preprocess_val = open_clip.create_model_and_transforms(self.model_id)
            model.to(self._device).eval()
            self._model = model
            self._preprocess = preprocess_val
            self._tokenizer = open_clip.get_tokenizer(self.model_id)
        except Exception as exc:
            raise VisionInferenceError(f"Failed to load BioCLIP '{self.model_id}': {exc}") from exc

    def predict(
        self,
        image: Image.Image,
        candidate_labels: list[tuple[str, str]] | None = None,
        top_k: int = 5,
    ) -> dict[str, Any]:
        """Run zero-shot classification over organism groups or curated species prompts.

        Returns an honest dict with `model_available=False` if BioCLIP isn't installed/loaded.
        Never fabricates predictions or bounding boxes.
        """
        if not self.dependencies_installed():
            return {
                "model_available": False,
                "model_name": self.model_id,
                "organism_group": None,
                "predicted_species": None,
                "scientific_name": None,
                "confidence": None,
                "predictions": [],
                "bounding_boxes": [],
                "note": (
                    "Local BioCLIP model is not installed (missing `torch`/`open_clip_torch`). "
                    "Image preprocessing and quality checks ran normally; species identification skipped."
                ),
            }

        try:
            self.load_model()
            import torch

            prompts = candidate_labels or DEFAULT_BIODIVERSITY_PROMPTS
            labels = [label for label, _ in prompts]
            texts = [text for _, text in prompts]

            img_tensor = self._preprocess(image).unsqueeze(0).to(self._device)
            tok_tensor = self._tokenizer(texts).to(self._device)

            with torch.no_grad():
                img_feat = self._model.encode_image(img_tensor)
                txt_feat = self._model.encode_text(tok_tensor)
                img_feat = img_feat / img_feat.norm(dim=-1, keepdim=True)
                txt_feat = txt_feat / txt_feat.norm(dim=-1, keepdim=True)
                probs = (100.0 * img_feat @ txt_feat.T).softmax(dim=-1)[0].cpu().numpy()

            ranked = sorted(
                [
                    {
                        "label": lbl,
                        "prompt": txt,
                        "confidence": round(float(prob), 4),
                    }
                    for lbl, txt, prob in zip(labels, texts, probs)
                ],
                key=lambda x: x["confidence"],
                reverse=True,
            )[:top_k]

            top = ranked[0] if ranked else None
            top_label = top["label"] if top else None
            broad_group = PROMPT_TO_BROAD_GROUP.get(top_label, None) if top_label else None

            # Only report species name when user supplied species prompts (not broad group prompts).
            is_group_only = candidate_labels is None
            return {
                "model_available": True,
                "model_name": self.model_id,
                "organism_group": broad_group,
                "predicted_species": None if is_group_only else top_label,
                "scientific_name": None,
                "confidence": top["confidence"] if top else None,
                "predictions": ranked,
                "bounding_boxes": [],  # BioCLIP is a classifier, not an object detector.
                "note": (
                    "Broad organism-group screening via BioCLIP zero-shot prompts."
                    if is_group_only
                    else "Species candidate ranking via BioCLIP zero-shot prompts."
                ),
            }
        except VisionInferenceError as exc:
            return {
                "model_available": False,
                "model_name": self.model_id,
                "organism_group": None,
                "predicted_species": None,
                "scientific_name": None,
                "confidence": None,
                "predictions": [],
                "bounding_boxes": [],
                "note": str(exc),
            }


_DEFAULT_VISION_DETECTOR: BioCLIPOrganismDetector | None = None


def get_vision_detector() -> BioCLIPOrganismDetector:
    global _DEFAULT_VISION_DETECTOR
    if _DEFAULT_VISION_DETECTOR is None:
        _DEFAULT_VISION_DETECTOR = BioCLIPOrganismDetector()
    return _DEFAULT_VISION_DETECTOR
