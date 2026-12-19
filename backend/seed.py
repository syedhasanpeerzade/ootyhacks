"""Idempotent seed script populating demo biodiversity data for the hackathon dashboard.

All seeded records are explicitly flagged with is_demo_data=True so they are never
confused with real field uploads or confirmed expert identifications.
"""

from datetime import datetime, timedelta, timezone

from database import SessionLocal, init_db
from models import Alert, Detection, Habitat, Observation, Species
from services.discovery_service import run_unknown_clustering
from services.priority_service import apply_priority_to_observation


def seed_database() -> None:
    """Populate SQLite with realistic sample habitats, species, observations, and clusters."""
    init_db()
    db = SessionLocal()
    try:
        if db.query(Observation).filter(Observation.is_demo_data.is_(True)).count() > 0:
            print("Demo data already seeded. Skipping duplicate insert.")
            return

        now = datetime.now(timezone.utc)

        # 1. Habitats (forest, grassland, wetland, other)
        habitats = [
            Habitat(
                name="Western Ghats Evergreen Core",
                category="forest",
                description="Dense tropical evergreen canopy monitoring corridor (demo site).",
                latitude=11.6854,
                longitude=76.1320,
                radius_km=8.0,
                significance_score=0.90,
                data_source="demo_seed",
                environmental_metadata={"canopy_cover": "high", "elevation_m": 1150},
                is_demo_data=True,
            ),
            Habitat(
                name="Deccan Savanna Plot B",
                category="grassland",
                description="Open dry grassland transect (demo site).",
                latitude=15.3173,
                longitude=75.7139,
                radius_km=6.0,
                significance_score=0.65,
                data_source="demo_seed",
                environmental_metadata={"vegetation": "open_grassland"},
                is_demo_data=True,
            ),
            Habitat(
                name="Vembanad Marsh Zone 4",
                category="wetland",
                description="Seasonal freshwater wetland acoustic station (demo site).",
                latitude=9.6175,
                longitude=76.4301,
                radius_km=5.0,
                significance_score=0.85,
                data_source="demo_seed",
                environmental_metadata={"water_regime": "seasonal_marsh"},
                is_demo_data=True,
            ),
            Habitat(
                name="Border Buffer Corridor",
                category="other",
                description="Mixed agricultural edge and secondary scrub (demo site).",
                latitude=11.7200,
                longitude=76.1800,
                radius_km=4.0,
                significance_score=None,  # Intentionally unknown to demonstrate explicit missing evidence
                data_source="demo_seed",
                is_demo_data=True,
            ),
        ]
        db.add_all(habitats)
        db.flush()
        forest, grassland, wetland, buffer_zone = habitats

        # 2. Known bird and mammal species
        species_list = [
            Species(
                common_name="Malabar Whistling Thrush",
                scientific_name="Myophonus horsfieldii",
                taxon_group="bird",
                conservation_status="Least Concern",
                typical_habitat="forest",
                is_demo_data=True,
            ),
            Species(
                common_name="Indian Pitta",
                scientific_name="Pitta brachyura",
                taxon_group="bird",
                conservation_status="Least Concern",
                typical_habitat="forest",
                is_demo_data=True,
            ),
            Species(
                common_name="Indian Peafowl",
                scientific_name="Pavo cristatus",
                taxon_group="bird",
                conservation_status="Least Concern",
                typical_habitat="grassland",
                is_demo_data=True,
            ),
            Species(
                common_name="Spotted Deer",
                scientific_name="Axis axis",
                taxon_group="mammal",
                conservation_status="Least Concern",
                typical_habitat="grassland",
                is_demo_data=True,
            ),
            Species(
                common_name="Indian Elephant",
                scientific_name="Elephas maximus indicus",
                taxon_group="mammal",
                conservation_status="Endangered",
                typical_habitat="forest",
                is_demo_data=True,
            ),
            Species(
                common_name="Indian Scops Owl",
                scientific_name="Otus bakkamoena",
                taxon_group="bird",
                conservation_status="Least Concern",
                typical_habitat="forest",
                is_demo_data=True,
            ),
        ]
        db.add_all(species_list)
        db.flush()
        sp_map = {s.common_name: s for s in species_list}

        def add_demo_obs(
            code: str,
            obs_type: str,
            obs_status: str,
            habitat: Habitat,
            lat: float,
            lon: float,
            hours_ago: float,
            label: str,
            signal_class: str,
            conf: float,
            is_unknown: bool,
            embedding: list[float] | None = None,
            bbox: dict | None = None,
            event_group_id: str | None = None,
            sensor_id: str = "DEMO-SENSOR-01",
            species_name: str | None = None,
        ) -> Observation:
            sp = sp_map.get(species_name) if species_name else None
            obs = Observation(
                observation_code=code,
                observation_type=obs_type,
                status=obs_status,
                source_sensor_id=sensor_id,
                event_group_id=event_group_id,
                primary_species_id=sp.id if sp else None,
                habitat_id=habitat.id,
                latitude=lat,
                longitude=lon,
                observed_at=now - timedelta(hours=hours_ago),
                overall_confidence=conf,
                notes="Seeded demo record for platform visualization.",
                is_demo_data=True,
                is_simulated_prediction=True,
            )
            db.add(obs)
            db.flush()

            det = Detection(
                observation_id=obs.id,
                species_id=sp.id if sp else None,
                modality=obs_type if obs_type in {"audio", "image"} else "audio",
                predicted_label=label,
                signal_class=signal_class,
                confidence=conf,
                is_unknown_candidate=is_unknown,
                requires_expert_review=is_unknown,
                alternative_predictions=[],
                bounding_box=bbox,
                embedding=embedding,
                model_name="DemoSeedGenerator",
                model_version="demo-seed-1.0",
                is_simulated=True,
            )
            db.add(det)
            db.flush()
            apply_priority_to_observation(db, obs)
            return obs

        # Known bird & mammal observations
        add_demo_obs(
            "DEMO-AUD-001", "audio", "known_species", forest, 11.6860, 76.1330, 12,
            "Malabar Whistling Thrush", "biological", 0.91, False, species_name="Malabar Whistling Thrush",
            event_group_id="EVT-PAIRED-01", sensor_id="NODE-WG-01",
        )
        add_demo_obs(
            "DEMO-IMG-001", "image", "known_species", forest, 11.6862, 76.1332, 11.9,
            "Malabar Whistling Thrush", "biological", 0.86, False, species_name="Malabar Whistling Thrush",
            bbox={"x_min": 140, "y_min": 90, "x_max": 420, "y_max": 360},
            event_group_id="EVT-PAIRED-01", sensor_id="CAM-WG-01",
        )
        add_demo_obs(
            "DEMO-AUD-002", "audio", "known_species", wetland, 9.6190, 76.4320, 9,
            "Indian Pitta", "biological", 0.84, False, species_name="Indian Pitta", sensor_id="NODE-VM-02",
        )
        add_demo_obs(
            "DEMO-IMG-002", "image", "known_species", grassland, 15.3185, 75.7152, 8,
            "Spotted Deer", "biological", 0.89, False, species_name="Spotted Deer",
            bbox={"x_min": 180, "y_min": 160, "x_max": 520, "y_max": 430}, sensor_id="CAM-DC-04",
        )
        add_demo_obs(
            "DEMO-IMG-003", "image", "known_species", forest, 11.6812, 76.1290, 6,
            "Indian Elephant", "biological", 0.93, False, species_name="Indian Elephant",
            bbox={"x_min": 95, "y_min": 110, "x_max": 590, "y_max": 465}, sensor_id="CAM-WG-02",
        )

        # Recurring unidentified biological audio detections (close embeddings -> DBSCAN cluster!)
        for idx, (hours_ago, lat, lon, emb) in enumerate(
            [
                (5.0, 11.6910, 76.1380, [0.42, 0.31, 0.65, -0.22, 0.14, 0.50, -0.10, 0.08]),
                (4.2, 11.6915, 76.1384, [0.44, 0.30, 0.63, -0.20, 0.16, 0.49, -0.11, 0.09]),
                (3.1, 11.6908, 76.1376, [0.41, 0.33, 0.66, -0.24, 0.13, 0.51, -0.09, 0.07]),
            ],
            start=1,
        ):
            add_demo_obs(
                f"DEMO-UNK-A{idx}", "audio", "unknown_candidate", forest, lat, lon, hours_ago,
                "Unidentified Biological Call", "uncertain", 0.39, True, embedding=emb, sensor_id="NODE-WG-03",
            )

        # Recurring unidentified camera-trap candidates in wetland
        for idx, (hours_ago, lat, lon, emb) in enumerate(
            [
                (7.0, 9.6150, 76.4280, [-0.51, 0.18, 0.22, 0.48, -0.32, 0.11, 0.44, -0.36]),
                (2.5, 9.6155, 76.4285, [-0.49, 0.20, 0.21, 0.46, -0.30, 0.13, 0.43, -0.34]),
            ],
            start=1,
        ):
            add_demo_obs(
                f"DEMO-UNK-I{idx}", "image", "unknown_candidate", wetland, lat, lon, hours_ago,
                "Unidentified Mammal", "uncertain", 0.43, True, embedding=emb,
                bbox={"x_min": 210, "y_min": 190, "x_max": 450, "y_max": 410}, sensor_id="CAM-VM-01",
            )

        # Isolated unknown observation (not in a cluster yet) in buffer zone with missing habitat significance
        add_demo_obs(
            "DEMO-UNK-SOLO", "audio", "unknown_candidate", buffer_zone, 11.7210, 76.1810, 1.5,
            "Unidentified Biological Call", "uncertain", 0.46, True,
            embedding=[0.95, -0.90, 0.10, 0.85, -0.75, 0.05, 0.80, -0.60], sensor_id="NODE-BF-01",
        )

        # Environmental noise observations (strictly excluded from discovery clustering)
        add_demo_obs(
            "DEMO-NOISE-001", "audio", "environmental_noise", grassland, 15.3201, 75.7180, 10,
            "Environmental Noise", "environmental_noise", 0.92, False, sensor_id="NODE-DC-01",
        )
        add_demo_obs(
            "DEMO-NOISE-002", "audio", "environmental_noise", wetland, 9.6210, 76.4350, 4,
            "Environmental Noise", "environmental_noise", 0.88, False, sensor_id="NODE-VM-03",
        )

        # Initial researcher alert for the unknown candidate
        db.add(
            Alert(
                observation_id=None,
                severity="medium",
                title="Demo Dataset Loaded",
                message=(
                    "Sample biodiversity observations (known species, unidentified candidates, "
                    "and environmental noise) are active. All seeded items are marked is_demo_data=true."
                ),
                alert_type="system_demo",
                is_demo_data=True,
            )
        )
        db.commit()

        # Run DBSCAN clustering so the dashboard immediately shows recurring unfamiliar clusters
        cluster_res = run_unknown_clustering(db, eps=0.45, min_samples=2)
        print(
            f"Seeded demo data successfully. "
            f"Created {cluster_res['clusters_created_or_updated']} discovery cluster(s)."
        )
    finally:
        db.close()


if __name__ == "__main__":
    seed_database()
