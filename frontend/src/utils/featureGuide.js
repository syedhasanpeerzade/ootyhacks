export const FEATURE_GUIDE = {
  home: {
    title: "Home",
    to: "/",
    shortRole: "Overview, map & live stats",
    whatItDoes:
      "Displays live totals of all stored observations, tracked species, monitored zones, geolocated detections on a satellite map, and the newest unidentified candidate.",
    whenToUse:
      "Start here to get a quick pulse on field activity or spot new unidentified wildlife detections.",
    actions: "Filter the map by timeframe, inspect marker popups, or jump directly to tasks via Quick Actions.",
    outcome:
      "Immediate visibility into what has been recorded and where attention is needed next.",
    nextSteps: [
      { label: "Upload in Validation Lab", to: "/validation-lab" },
      { label: "Triage Discovery Queue", to: "/discovery-queue" }
    ]
  },
  research: {
    title: "Research",
    to: "/research",
    shortRole: "All records & species catalog",
    whatItDoes:
      "Provides a searchable archive of every observation (known species, unidentified candidates, uncertain records, and background noise) alongside the catalog of tracked species.",
    whenToUse:
      "Use Research when you want to search across all historical records, filter by audio/photo, or check which species are already in the catalog.",
    actions: "Search by species name, habitat, or record code; filter by type or outcome; switch to Species Catalog.",
    outcome:
      "Find any specific observation and click Inspect to examine its media and priority score.",
    distinction:
      "Unlike Discovery Queue (which shows only unfamiliar candidates needing review), Research includes everything—including confirmed matches and background noise.",
    examples: [
      "Outcome = Known Species: confidence met the species match threshold (e.g., Indian Peafowl at 88%).",
      "Outcome = Background Noise: wind, rain, or empty camera frames excluded from wildlife discovery."
    ],
    nextSteps: [
      { label: "Inspect an Observation", to: "/evidence-inspector" },
      { label: "Filter Only Unknowns", to: "/discovery-queue" }
    ]
  },
  discoveryQueue: {
    title: "Discovery Queue",
    to: "/discovery-queue",
    shortRole: "Unfamiliar wildlife triage",
    whatItDoes:
      "Lists only low-confidence biological detections that could not be matched confidently to a known species (environmental noise is automatically excluded).",
    whenToUse:
      "Use Discovery Queue when triaging unfamiliar wildlife calls or camera-trap sightings that need human expert verification.",
    actions: "Sort priorities, click Inspect on any candidate to verify its audio/photo, or expand clustering below.",
    outcome:
      "Helps experts focus on the highest-priority unfamiliar detections first without wading through noise.",
    distinction:
      "Unlike Evidence Inspector (which inspects one observation in depth) or Cluster Explorer (which groups repeating patterns), Discovery Queue is your triage inbox of individual unfamiliar detections.",
    examples: [
      "Unknown Candidate: a bird call with 38% confidence is flagged here for expert review—not labeled as a confirmed new species.",
      "Priority Score (0-100): higher scores mean lower model certainty, repeat sightings, or sensitive habitats."
    ],
    nextSteps: [
      { label: "Group Repeating Patterns", to: "/cluster-explorer" },
      { label: "Upload New Sample", to: "/validation-lab" }
    ]
  },
  evidenceInspector: {
    title: "Evidence Inspector",
    to: "/evidence-inspector",
    shortRole: "Single-record proof & pairing",
    whatItDoes:
      "Opens a single observation to show its attached audio player, spectrogram, or camera-trap photo, explains why it received its priority score, and lets you pair matching audio + photo evidence.",
    whenToUse:
      "Use Evidence Inspector after clicking Inspect on a record in Research, Discovery Queue, Alerts, or right after uploading in Validation Lab.",
    actions: "Play recorded audio, view spectrograms/photos, expand the 4-factor priority math, or pair an audio clip with a matching photo from the same event.",
    outcome:
      "Verify AI predictions with raw media proof or create a combined multi-modal observation when metadata aligns.",
    distinction:
      "Unlike Research or Discovery Queue (which list many records), Evidence Inspector focuses deeply on one observation at a time and performs cross-modal audio+image pairing.",
    examples: [
      "Cross-Modal Fusion: pairing an audio clip and photo captured within 30 min and 250 m (or sharing an Event Group ID) preserves both predictions and computes combined confidence.",
      "Missing Factors = 0: if habitat importance was never provided, it contributes 0 instead of inflating priority."
    ],
    nextSteps: [
      { label: "Back to Discovery Queue", to: "/discovery-queue" },
      { label: "Check Open Alerts", to: "/alerts" }
    ]
  },
  clusterExplorer: {
    title: "Cluster Explorer",
    to: "/cluster-explorer",
    shortRole: "Group repeating unknowns",
    whatItDoes:
      "Uses DBSCAN similarity clustering on feature embeddings to group multiple unfamiliar biological detections that sound or look alike across recordings and photos.",
    whenToUse:
      "Use Cluster Explorer when you want to see if an unidentified detection is a one-off anomaly or part of a repeating pattern across sites.",
    actions: "Click Find Similar Groups, optionally tune DBSCAN similarity radius (eps) and minimum group size, and inspect cluster similarity/recurrence.",
    outcome:
      "Creates or updates discovery clusters, raises cluster alerts for repeating unknowns, and boosts priority scores for recurring detections.",
    distinction:
      "Unlike Discovery Queue (individual candidate rows), Cluster Explorer groups multiple similar candidates together so repeating patterns stand out.",
    examples: [
      "Similarity %: how closely the acoustic/visual feature vectors match inside one group (e.g., 89% similarity across 3 calls).",
      "Epsilon (eps): maximum distance allowed between two detections to join a group; smaller eps makes stricter groups."
    ],
    nextSteps: [
      { label: "Review Candidate Queue", to: "/discovery-queue" },
      { label: "Inspect Alerts", to: "/alerts" }
    ]
  },
  corridorTrends: {
    title: "Corridor & Trends",
    to: "/corridor-trends",
    shortRole: "Habitat & activity trends",
    whatItDoes:
      "Visualizes cumulative observation volume over time, compares detections across habitat types (forest, wetland, grassland, other), and lists registered research zones.",
    whenToUse:
      "Use Corridor & Trends to understand which habitats are most active and where monitoring coverage is strong or missing.",
    actions: "Inspect cumulative trend charts, habitat breakdowns, and each zone's stored habitat importance rating.",
    outcome:
      "Clear view of temporal activity and habitat coverage without inventing missing ecological ratings.",
    examples: [
      "Habitat Importance 'Not yet rated': no external ecological score was supplied for that site, so it stays blank rather than guessed."
    ],
    nextSteps: [
      { label: "Add a Survey Zone", to: "/field-research" },
      { label: "Browse Observations", to: "/research" }
    ]
  },
  validationLab: {
    title: "Validation Lab",
    to: "/validation-lab",
    shortRole: "Upload audio & photos for AI",
    whatItDoes:
      "Uploads wildlife audio recordings or camera-trap photos to extract features, generate spectrograms or bounding boxes, classify species vs. noise, and save the observation.",
    whenToUse:
      "Use Validation Lab whenever you have new field audio (.wav, .mp3, .ogg, .flac, .m4a) or camera-trap images (.jpg, .png, .webp, .bmp) to analyze.",
    actions: "Drag and drop a file, optionally attach GPS coordinates and an Event Group ID, run analysis, and follow Next Step links.",
    outcome:
      "Saves the new observation to the database. High-confidence matches go to Known Species; uncertain wildlife signals route automatically to Discovery Queue and Alerts.",
    examples: [
      "Simulated AI badge: prototype demo adapters produce labeled demo predictions so you can test the full pipeline end-to-end.",
      "Event Group ID (e.g., EVT-2026-01): enter the same ID on an audio clip and photo from one event so Evidence Inspector can pair them."
    ],
    nextSteps: [
      { label: "Inspect Saved Evidence", to: "/evidence-inspector" },
      { label: "Open 12-Agent Multimodal Studio", to: "/multimodal-intelligence" },
      { label: "Check Discovery Queue", to: "/discovery-queue" }
    ]
  },
  multimodalIntelligence: {
    title: "12-Agent Multimodal Studio",
    to: "/multimodal-intelligence",
    shortRole: "Unified camera, audio, voice, video & GPS AI",
    whatItDoes:
      "Ingests any combination of live camera captures, wildlife photos, animal recordings, spoken observer descriptions, videos, text notes, and GPS coordinates into one unified observation analyzed by 12 specialist AI agents.",
    whenToUse:
      "Use whenever you have multi-source field evidence, spoken observations, or video clips and want cross-modal agreement checks plus a complete scientific report.",
    actions: "Attach evidence in Channels A-F, review the staged summary, click START INTELLIGENCE ANALYSIS, watch live agent progress, and export JSON or PDF.",
    outcome:
      "Produces a traceable wildlife dossier separating verified sensor facts, AI predictions, and unverified user claims without inventing certainty on conflicting inputs.",
    nextSteps: [
      { label: "Single-File Lab", to: "/validation-lab" },
      { label: "Ghost Population Analysis", to: "/ghost-population" }
    ]
  },
  fieldResearch: {
    title: "Field Research",
    to: "/field-research",
    shortRole: "Register survey sites",
    whatItDoes:
      "Registers monitoring locations with coordinates and habitat categories (forest, grassland, wetland, other) and maps active field detections.",
    whenToUse:
      "Use Field Research before or during a survey to define a monitoring zone so nearby uploads automatically attach to that habitat.",
    actions: "Enter a site name, habitat type, and GPS latitude/longitude; inspect existing pins on the map.",
    outcome:
      "Stores the site in the ecology database; incoming uploads within the site's radius link to it automatically.",
    examples: [
      "Habitat linking: uploading an audio clip at (11.685, 76.132) links it to Western Ghats Evergreen Core if registered nearby."
    ],
    nextSteps: [
      { label: "Upload Samples for Site", to: "/validation-lab" },
      { label: "View Habitat Trends", to: "/corridor-trends" }
    ]
  },
  ghostPopulation: {
    title: "Ghost Population",
    to: "/ghost-population",
    shortRole: "Sampling-bias occupancy & audit planning",
    whatItDoes:
      "Distinguishes genuine local species disappearance from apparent declines caused by reduced survey effort, sensor noise, or firmware shifts across waves W0-W3.",
    whenToUse:
      "Use Ghost Population when evaluating multi-wave wildlife surveys across CAL and BLIND monitoring sites or planning optimal field audits.",
    actions:
      "Filter by region, CAL/BLIND split, species, wave, or classification; adjust MILP budget & regional quotas and click Optimize.",
    outcome:
      "Generates calibrated occupancy probabilities with 95% credible intervals, flagged alerts, and an exact budget-feasible list of field sites.",
    distinction:
      "Operates as an additive offline scientific module separated cleanly from live upload triage and raw BLIND labels.",
    examples: [
      "Possible Ghost Population: active monitoring minutes dropped while dynamic occupancy psi remains high, indicating the species is likely still present.",
      "MILP Optimizer: selects maximum-priority unique BLIND sites within budget <= 30 while guaranteeing >= 2 sites per region."
    ],
    nextSteps: [
      { label: "Field Research Sites", to: "/field-research" },
      { label: "Corridor & Trends", to: "/corridor-trends" }
    ]
  },
  alerts: {
    title: "Notifications",
    to: "/alerts",
    shortRole: "Flagged discoveries & reviews",
    whatItDoes:
      "Collects alerts created automatically when uploads flag an unidentified candidate, cross-modal conflict, or recurring similarity cluster.",
    whenToUse:
      "Check Notifications when you want to see what recently triggered researcher attention.",
    actions: "Filter by severity (Critical, High, Medium, Low), include acknowledged items, and click Inspect Observation or View Cluster.",
    outcome:
      "Direct jump from any alert straight into the underlying observation or cluster.",
    nextSteps: [
      { label: "Inspect Evidence", to: "/evidence-inspector" },
      { label: "Open Cluster Explorer", to: "/cluster-explorer" }
    ]
  }
};
