import { memo, useMemo } from "react";
import { CircleMarker, MapContainer, Popup, TileLayer } from "react-leaflet";
import { formatConfidence, formatDateTime, humanizeLabel } from "../../utils/formatters";

const TAXON_COLORS = {
  mammals: "#52D160",
  birds: "#F5B841",
  reptiles: "#84CC16",
  amphibians: "#38BDF8",
  insects: "#818CF8",
  plants: "#22C55E",
  unknown: "#E5A93C",
  noise: "#617068"
};

const LEGEND_ITEMS = [
  ["Mammals", TAXON_COLORS.mammals],
  ["Birds", TAXON_COLORS.birds],
  ["Reptiles", TAXON_COLORS.reptiles],
  ["Amphibians", TAXON_COLORS.amphibians],
  ["Insects", TAXON_COLORS.insects],
  ["Unknown / Review", TAXON_COLORS.unknown]
];

function getPointColor(pt) {
  if (pt.status === "environmental_noise") return TAXON_COLORS.noise;
  if (pt.status === "unknown_candidate" || pt.status === "uncertain") return TAXON_COLORS.unknown;
  const lbl = (pt.predicted_label || "").toLowerCase();
  if (/(deer|elephant|tiger|leopard|mammal|tahr|bear|fox)/.test(lbl)) return TAXON_COLORS.mammals;
  if (/(bird|owl|pitta|thrush|peafowl|eagle|hawk)/.test(lbl)) return TAXON_COLORS.birds;
  if (/(frog|toad|amphibian)/.test(lbl)) return TAXON_COLORS.amphibians;
  if (/(lizard|snake|reptile|gecko)/.test(lbl)) return TAXON_COLORS.reptiles;
  if (/(butterfly|bee|insect|beetle)/.test(lbl)) return TAXON_COLORS.insects;
  return TAXON_COLORS.mammals;
}

function ObservationMapComponent({ locations = [], heightClass = "h-[300px]", showLegend = true }) {
  const center = useMemo(() => {
    if (!locations.length) return [11.6854, 76.132];
    const latSum = locations.reduce((acc, p) => acc + Number(p.latitude), 0);
    const lonSum = locations.reduce((acc, p) => acc + Number(p.longitude), 0);
    return [latSum / locations.length, lonSum / locations.length];
  }, [locations]);

  if (!locations.length) {
    return (
      <div className={`flex items-center justify-center rounded-xl border border-line bg-surfaceAlt text-xs text-inkMuted ${heightClass}`}>
        No geolocated observations available from backend.
      </div>
    );
  }

  return (
    <div
      style={{ contain: "layout style paint" }}
      className={`relative rounded-xl border border-line overflow-hidden ${heightClass}`}
    >
      <MapContainer center={center} zoom={6} scrollWheelZoom={false} preferCanvas className="h-full w-full z-0">
        <TileLayer
          attribution="Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics"
          url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
        />
        {locations.map((pt) => {
          const color = getPointColor(pt);
          return (
            <CircleMarker
              key={pt.observation_id}
              center={[Number(pt.latitude), Number(pt.longitude)]}
              radius={pt.status === "unknown_candidate" ? 8 : 7}
              pathOptions={{
                color: "#090D0B",
                fillColor: color,
                fillOpacity: 0.9,
                weight: 2
              }}
            >
              <Popup>
                <div className="min-w-[200px] text-xs leading-relaxed">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-ink">{pt.predicted_label}</span>
                    <span className="font-mono text-[10px] text-accent">{pt.observation_code}</span>
                  </div>
                  <div className="mt-1.5 space-y-0.5 text-[11px] text-inkMuted">
                    <div>Status: {humanizeLabel(pt.status)}</div>
                    <div>Modality: {humanizeLabel(pt.observation_type)}</div>
                    <div>Confidence: {formatConfidence(pt.confidence)}</div>
                    <div>Priority: {Number(pt.priority_score || 0).toFixed(1)} ({pt.priority_category})</div>
                    {pt.habitat_name && <div>Habitat: {pt.habitat_name}</div>}
                    <div>Observed: {formatDateTime(pt.observed_at)}</div>
                  </div>
                </div>
              </Popup>
            </CircleMarker>
          );
        })}
      </MapContainer>

      {showLegend && (
        <div className="pointer-events-none absolute bottom-3 left-3 z-[400] rounded-lg border border-line bg-[#0B100D]/90 px-3 py-2">
          <div className="space-y-1 text-[10.5px] text-inkMuted">
            {LEGEND_ITEMS.map(([label, color]) => (
              <div key={label} className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
                <span>{label}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export const ObservationMap = memo(ObservationMapComponent);
