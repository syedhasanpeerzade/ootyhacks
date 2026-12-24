import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Circle, CircleMarker, MapContainer, Popup, TileLayer, useMap, useMapEvents } from "react-leaflet";
import { useStackedCardCovered } from "../StackedDeck";
import { Loader2, LocateFixed, Maximize2, Minimize2, RefreshCw } from "lucide-react";
import {
  fetchLiveObservationsInBounds,
  MAP_CATEGORIES
} from "../../services/biodiversityMapService";
import { formatConfidence, formatDateTime, humanizeLabel } from "../../utils/formatters";

const DEFAULT_CENTER = [11.6854, 76.132];
const MAPBOX_TOKEN = (import.meta.env.VITE_MAPBOX_TOKEN || "").trim();

const LEGEND_ORDER = ["mammals", "birds", "reptiles", "amphibians", "insects", "unknown"];

function classifyBackendPoint(pt) {
  if (pt.status === "unknown_candidate" || pt.status === "uncertain") return "unknown";
  const lbl = (pt.predicted_label || "").toLowerCase();
  if (/(deer|elephant|tiger|leopard|mammal|tahr|bear|fox)/.test(lbl)) return "mammals";
  if (/(bird|owl|pitta|thrush|peafowl|eagle|hawk|kingfisher)/.test(lbl)) return "birds";
  if (/(lizard|snake|reptile|gecko)/.test(lbl)) return "reptiles";
  if (/(frog|toad|amphibian)/.test(lbl)) return "amphibians";
  if (/(butterfly|bee|insect|beetle)/.test(lbl)) return "insects";
  if (pt.status === "environmental_noise") return "unknown";
  return "mammals";
}

function getBoundsObject(map) {
  const b = map.getBounds();
  return {
    north: b.getNorth(),
    south: b.getSouth(),
    east: b.getEast(),
    west: b.getWest()
  };
}

function zoomForAccuracy(accuracyMeters) {
  if (accuracyMeters <= 120) return 15;
  if (accuracyMeters <= 600) return 13;
  if (accuracyMeters <= 3000) return 11;
  return 9;
}

function formatAccuracy(meters) {
  if (meters >= 1000) return `±${(meters / 1000).toFixed(1)} km`;
  return `±${Math.round(meters)} m`;
}

const MapEventBridge = memo(function MapEventBridge({
  mapRef,
  onBoundsSettled,
  isFullscreen,
  isCovered,
  flyTarget,
  onFlyStarted
}) {
  const map = useMap();
  const initialFetchedRef = useRef(false);

  useEffect(() => {
    mapRef.current = map;
    if (!initialFetchedRef.current) {
      initialFetchedRef.current = true;
      onBoundsSettled(getBoundsObject(map));
    }
    return () => {
      mapRef.current = null;
    };
  }, [map, mapRef, onBoundsSettled]);

  useEffect(() => {
    if (isCovered) {
      map.stop();
      return undefined;
    }
    const t = window.setTimeout(() => {
      map.invalidateSize({ animate: false });
    }, 90);
    return () => window.clearTimeout(t);
  }, [map, isFullscreen, isCovered]);

  useEffect(() => {
    if (!flyTarget) return;
    map.stop();
    const targetZoom = Math.max(map.getZoom(), flyTarget.zoom || 13);
    map.flyTo([flyTarget.lat, flyTarget.lon], targetZoom, {
      duration: 0.75,
      easeLinearity: 0.25
    });
    onFlyStarted();
  }, [map, flyTarget, onFlyStarted]);

  useMapEvents({
    moveend() {
      onBoundsSettled(getBoundsObject(map));
    },
    zoomend() {
      onBoundsSettled(getBoundsObject(map));
    }
  });

  return null;
});

function ObservationMapComponent({ locations = [], heightClass = "h-[320px]", showLegend = true }) {
  const isCardCovered = useStackedCardCovered();
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const debounceTimerRef = useRef(null);
  const abortControllerRef = useRef(null);
  const watchIdRef = useRef(null);
  const userPosRef = useRef(null);
  const flyWindowUntilRef = useRef(0);

  const [mapStyle, setMapStyle] = useState("hybrid"); // "satellite" | "hybrid"
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [cssFullscreenFallback, setCssFullscreenFallback] = useState(false);
  const [activeCategory, setActiveCategory] = useState("all");

  // Live iNaturalist observations for current viewport bounds
  const [liveObservations, setLiveObservations] = useState([]);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState(null);
  const [lastBounds, setLastBounds] = useState(null);

  // Real-time browser Geolocation state (never mocked)
  const [userPos, setUserPos] = useState(null);
  const [geoStatus, setGeoStatus] = useState("idle"); // "idle" | "locating" | "active" | "denied" | "unavailable"
  const [geoMessage, setGeoMessage] = useState(null);
  const [flyTarget, setFlyTarget] = useState(null);

  // Capture initial center once so location array refreshes never yank the camera mid-pan
  const initialCenterRef = useRef(null);
  if (!initialCenterRef.current) {
    const valid = locations.filter(
      (p) => Number.isFinite(Number(p.latitude)) && Number.isFinite(Number(p.longitude))
    );
    initialCenterRef.current = valid.length
      ? [
          valid.reduce((acc, p) => acc + Number(p.latitude), 0) / valid.length,
          valid.reduce((acc, p) => acc + Number(p.longitude), 0) / valid.length
        ]
      : DEFAULT_CENTER;
  }
  const initialZoom = locations.length ? 9 : 4;

  const clearFlyTarget = useCallback(() => setFlyTarget(null), []);

  const fetchForBounds = useCallback((bounds, immediate = false) => {
    setLastBounds(bounds);
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    const execute = async () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;
      setLiveLoading(true);
      setLiveError(null);

      try {
        const res = await fetchLiveObservationsInBounds(bounds, { signal: controller.signal });
        if (!controller.signal.aborted) {
          setLiveObservations(res.observations);
        }
      } catch (err) {
        if (err?.name === "AbortError") return;
        setLiveError(err?.message || "Unable to load live biodiversity observations.");
      } finally {
        if (!controller.signal.aborted) {
          setLiveLoading(false);
        }
      }
    };

    if (immediate) {
      execute();
    } else {
      debounceTimerRef.current = window.setTimeout(execute, 450);
    }
  }, []);

  useEffect(() => {
    if (!isCardCovered) return;
    if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
    if (abortControllerRef.current) abortControllerRef.current.abort();
    if (watchIdRef.current !== null && typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, [isCardCovered]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
      if (abortControllerRef.current) abortControllerRef.current.abort();
      if (watchIdRef.current !== null && typeof navigator !== "undefined" && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const startGeolocationWatch = useCallback((shouldFly = false) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGeoStatus("unavailable");
      setGeoMessage("Browser geolocation is not supported on this device.");
      return;
    }

    if (shouldFly) {
      flyWindowUntilRef.current = Date.now() + 10000;
    }
    setGeoStatus("locating");
    setGeoMessage(null);

    const handlePosition = (pos) => {
      const next = {
        lat: pos.coords.latitude,
        lon: pos.coords.longitude,
        accuracy: Math.max(5, Math.round(pos.coords.accuracy || 50)),
        timestamp: Date.now()
      };

      const prev = userPosRef.current;
      if (prev && Date.now() - prev.timestamp < 20000 && next.accuracy > prev.accuracy * 2.5 && prev.accuracy <= 250) {
        return;
      }

      const improvedSignificantly = !prev || next.accuracy < prev.accuracy * 0.65;
      userPosRef.current = next;
      setUserPos(next);
      setGeoStatus("active");

      if (next.accuracy > 1500) {
        setGeoMessage(`Approximate network location (${formatAccuracy(next.accuracy)}) — device GPS unavailable`);
      } else {
        setGeoMessage(null);
      }

      if (Date.now() <= flyWindowUntilRef.current && (shouldFly || improvedSignificantly)) {
        setFlyTarget({
          lat: next.lat,
          lon: next.lon,
          zoom: zoomForAccuracy(next.accuracy)
        });
        if (next.accuracy <= 150) {
          flyWindowUntilRef.current = 0;
        }
      }

      if (watchIdRef.current === null) {
        watchIdRef.current = navigator.geolocation.watchPosition(
          handlePosition,
          () => {},
          { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
        );
      }
    };

    const handleError = (err) => {
      if (err.code === 1) {
        setGeoStatus("denied");
        setGeoMessage("Location permission denied. Enable location access to center on your position.");
      } else {
        setGeoStatus("unavailable");
        setGeoMessage("Current GPS position unavailable.");
      }
    };

    navigator.geolocation.getCurrentPosition(
      handlePosition,
      (err) => {
        if (err.code === 1) {
          handleError(err);
          return;
        }
        // Fallback to standard Wi-Fi/network triangulation if high-accuracy GPS times out on desktop
        navigator.geolocation.getCurrentPosition(handlePosition, handleError, {
          enableHighAccuracy: false,
          timeout: 10000,
          maximumAge: 15000
        });
      },
      {
        enableHighAccuracy: true,
        timeout: 8000,
        maximumAge: 5000
      }
    );
  }, []);

  // Auto-attach location watch cleanly on mount only if permission is already granted
  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return undefined;
    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: "geolocation" })
        .then((perm) => {
          if (perm.state === "granted") {
            startGeolocationWatch(false);
          } else if (perm.state === "denied") {
            setGeoStatus("denied");
          }
        })
        .catch(() => {});
    }
    return undefined;
  }, [startGeolocationWatch]);

  const handleLocateClick = () => {
    if (userPosRef.current) {
      setFlyTarget({
        lat: userPosRef.current.lat,
        lon: userPosRef.current.lon,
        zoom: zoomForAccuracy(userPosRef.current.accuracy)
      });
    }
    startGeolocationWatch(true);
  };

  useEffect(() => {
    const onFsChange = () => {
      const fsActive = Boolean(document.fullscreenElement);
      setIsFullscreen(fsActive);
      if (!fsActive) setCssFullscreenFallback(false);
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    const el = containerRef.current;
    if (!el) return;

    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        setCssFullscreenFallback(false);
        setIsFullscreen(false);
      }
      return;
    }

    if (cssFullscreenFallback) {
      setCssFullscreenFallback(false);
      setIsFullscreen(false);
      return;
    }

    if (el.requestFullscreen) {
      try {
        await el.requestFullscreen();
        return;
      } catch {
        // Fallback below when Fullscreen API is blocked
      }
    }
    setCssFullscreenFallback(true);
    setIsFullscreen(true);
  };

  const backendMarkers = useMemo(
    () =>
      locations
        .filter((pt) => Number.isFinite(Number(pt.latitude)) && Number.isFinite(Number(pt.longitude)))
        .map((pt) => {
          const category = classifyBackendPoint(pt);
          return {
            id: `local-${pt.observation_id}`,
            source: "canopy",
            category,
            speciesName: pt.predicted_label || "Unidentified Detection",
            scientificName: null,
            photoUrl: null,
            observedAt: pt.observed_at,
            latitude: Number(pt.latitude),
            longitude: Number(pt.longitude),
            observationCode: pt.observation_code,
            status: pt.status,
            observationType: pt.observation_type,
            confidence: pt.confidence,
            priorityScore: pt.priority_score,
            priorityCategory: pt.priority_category,
            habitatName: pt.habitat_name
          };
        }),
    [locations]
  );

  const visibleMarkers = useMemo(() => {
    const combined = [...liveObservations, ...backendMarkers];
    if (activeCategory === "all") return combined;
    return combined.filter((m) => m.category === activeCategory);
  }, [liveObservations, backendMarkers, activeCategory]);

  const inBoundsCount = useMemo(() => {
    if (!lastBounds) return visibleMarkers.length;
    return visibleMarkers.filter(
      (m) =>
        m.latitude <= lastBounds.north &&
        m.latitude >= lastBounds.south &&
        m.longitude <= lastBounds.east &&
        m.longitude >= lastBounds.west
    ).length;
  }, [visibleMarkers, lastBounds]);

  const wrapperClass = cssFullscreenFallback
    ? "fixed inset-0 z-[999] h-screen w-screen bg-[#070B08]"
    : `relative rounded-xl border border-line overflow-hidden bg-[#070B08] ${
        isFullscreen ? "h-screen w-screen rounded-none border-0" : heightClass
      }`;

  const mapContent = (
    <div
      ref={containerRef}
      onWheel={(e) => e.stopPropagation()}
      className={wrapperClass}
    >
      <MapContainer
        center={initialCenterRef.current}
        zoom={initialZoom}
        minZoom={2}
        maxZoom={19}
        zoomControl={false}
        scrollWheelZoom={true}
        zoomSnap={0.5}
        zoomDelta={0.5}
        wheelDebounceTime={45}
        wheelPxPerZoomLevel={75}
        touchZoom={true}
        doubleClickZoom={true}
        dragging={true}
        inertia={true}
        inertiaDeceleration={2800}
        zoomAnimation={true}
        fadeAnimation={true}
        worldCopyJump={true}
        className="h-full w-full z-0"
      >
        <MapEventBridge
          mapRef={mapRef}
          onBoundsSettled={fetchForBounds}
          isFullscreen={isFullscreen || cssFullscreenFallback}
          isCovered={isCardCovered}
          flyTarget={flyTarget}
          onFlyStarted={clearFlyTarget}
        />

        {/* High-resolution Satellite base (Mapbox if VITE_MAPBOX_TOKEN set, else Esri World Imagery) */}
        {MAPBOX_TOKEN ? (
          <TileLayer
            key={`mapbox-${mapStyle}`}
            url={
              mapStyle === "hybrid"
                ? `https://api.mapbox.com/styles/v1/mapbox/satellite-streets-v12/tiles/512/{z}/{x}/{y}@2x?access_token=${MAPBOX_TOKEN}`
                : `https://api.mapbox.com/styles/v1/mapbox/satellite-v9/tiles/512/{z}/{x}/{y}@2x?access_token=${MAPBOX_TOKEN}`
            }
            tileSize={512}
            zoomOffset={-1}
            maxZoom={20}
            keepBuffer={6}
            updateWhenZooming={false}
            updateWhenIdle={true}
            attribution="&copy; Mapbox &copy; Maxar"
          />
        ) : (
          <>
            <TileLayer
              url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
              maxNativeZoom={17}
              maxZoom={19}
              keepBuffer={6}
              updateWhenZooming={false}
              updateWhenIdle={true}
              attribution="Tiles &copy; Esri, Maxar, Earthstar Geographics"
            />
            {mapStyle === "hybrid" && (
              <>
                <TileLayer
                  url="https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}"
                  maxNativeZoom={17}
                  maxZoom={19}
                  opacity={0.78}
                  keepBuffer={4}
                  updateWhenZooming={false}
                  updateWhenIdle={true}
                />
                <TileLayer
                  url="https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"
                  maxNativeZoom={17}
                  maxZoom={19}
                  keepBuffer={4}
                  updateWhenZooming={false}
                  updateWhenIdle={true}
                />
              </>
            )}
          </>
        )}

        {/* Real biodiversity observation markers (iNaturalist + Canopy AI backend) */}
        {visibleMarkers.map((obs) => {
          const catMeta = MAP_CATEGORIES[obs.category] || MAP_CATEGORIES.unknown;
          return (
            <CircleMarker
              key={obs.id}
              center={[obs.latitude, obs.longitude]}
              radius={obs.category === "unknown" ? 7.5 : 6.5}
              pathOptions={{
                color: "#090D0B",
                fillColor: catMeta.color,
                fillOpacity: 0.92,
                weight: 2
              }}
            >
              <Popup maxWidth={270}>
                <div className="w-[220px] sm:w-[240px] text-xs leading-relaxed">
                  {obs.photoUrl && (
                    <img
                      src={obs.photoUrl}
                      alt={obs.speciesName}
                      className="mb-2 h-28 w-full rounded-md object-cover bg-canvas"
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                      }}
                    />
                  )}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-ink leading-snug">{obs.speciesName}</div>
                      {obs.scientificName && (
                        <div className="text-[10.5px] italic text-inkMuted truncate">
                          {obs.scientificName}
                        </div>
                      )}
                    </div>
                    <span
                      className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: catMeta.color }}
                      title={catMeta.label}
                    />
                  </div>

                  <div className="mt-1.5 space-y-0.5 text-[11px] text-inkMuted">
                    <div>Category: {catMeta.label}</div>
                    <div>
                      Coords:{" "}
                      <span className="font-mono text-[10.5px]">
                        {obs.latitude.toFixed(4)}, {obs.longitude.toFixed(4)}
                      </span>
                    </div>
                    {obs.observedAt && <div>Observed: {formatDateTime(obs.observedAt)}</div>}
                    {obs.source === "canopy" ? (
                      <>
                        <div>Status: {humanizeLabel(obs.status)}</div>
                        <div>Confidence: {formatConfidence(obs.confidence)}</div>
                        {obs.habitatName && <div>Habitat: {obs.habitatName}</div>}
                      </>
                    ) : (
                      obs.placeGuess && <div className="truncate">Site: {obs.placeGuess}</div>
                    )}
                  </div>

                  <div className="mt-2 flex items-center justify-between border-t border-line pt-1.5 text-[10px]">
                    <span className="text-inkDim">
                      {obs.source === "canopy" ? `Canopy AI · ${obs.observationCode}` : "iNaturalist Live"}
                    </span>
                    {obs.url && (
                      <a
                        href={obs.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium text-accent hover:underline"
                      >
                        View Record
                      </a>
                    )}
                  </div>
                </div>
              </Popup>
            </CircleMarker>
          );
        })}

        {/* Real-time User Location marker & accuracy circle rendered on top */}
        {userPos && (
          <>
            <Circle
              center={[userPos.lat, userPos.lon]}
              radius={Math.min(userPos.accuracy, 5000)}
              pathOptions={{
                color: "#38BDF8",
                fillColor: "#38BDF8",
                fillOpacity: 0.16,
                weight: 1.5
              }}
            />
            <CircleMarker
              center={[userPos.lat, userPos.lon]}
              radius={7.5}
              pathOptions={{
                color: "#FFFFFF",
                fillColor: "#2563EB",
                fillOpacity: 1,
                weight: 2.5
              }}
            >
              <Popup>
                <div className="min-w-[180px] text-xs leading-relaxed">
                  <div className="font-semibold text-ink">Your Current Location</div>
                  <div className="mt-1 space-y-0.5 text-[11px] text-inkMuted font-mono">
                    <div>
                      {userPos.lat.toFixed(5)}, {userPos.lon.toFixed(5)}
                    </div>
                    <div>Accuracy: {formatAccuracy(userPos.accuracy)}</div>
                  </div>
                </div>
              </Popup>
            </CircleMarker>
          </>
        )}
      </MapContainer>

      {/* Top-left live status, rate-limit, geo accuracy notice & empty state pills */}
      <div className="pointer-events-none absolute left-3 top-3 z-[400] flex flex-col gap-1.5 max-w-[70%]">
        {liveLoading && (
          <div className="inline-flex items-center gap-1.5 rounded-full border border-lineStrong bg-[#0B100D]/90 px-2.5 py-1 text-[10.5px] font-medium text-ink shadow-card">
            <Loader2 className="h-3 w-3 animate-spin text-accent" aria-hidden="true" />
            <span>Loading live observations...</span>
          </div>
        )}

        {!liveLoading && liveError && (
          <div className="pointer-events-auto inline-flex items-center gap-2 rounded-lg border border-warn/50 bg-[#0B100D]/95 px-2.5 py-1 text-[10.5px] text-warn shadow-card">
            <span>{liveError}</span>
            {lastBounds && (
              <button
                type="button"
                onClick={() => fetchForBounds(lastBounds, true)}
                className="inline-flex items-center gap-1 rounded border border-warn/40 px-1.5 py-0.5 text-[10px] font-semibold hover:bg-warn/15"
              >
                <RefreshCw className="h-2.5 w-2.5" aria-hidden="true" />
                Retry
              </button>
            )}
          </div>
        )}

        {!liveLoading && !liveError && inBoundsCount === 0 && (
          <div className="inline-flex items-center rounded-lg border border-lineStrong bg-[#0B100D]/90 px-2.5 py-1 text-[10.5px] text-inkMuted shadow-card">
            No wildlife observations recorded in this area. Pan or zoom out to explore.
          </div>
        )}

        {geoMessage && (
          <div className="pointer-events-auto inline-flex items-center justify-between gap-2 rounded-lg border border-lineStrong bg-[#0B100D]/95 px-2.5 py-1 text-[10.5px] text-inkMuted shadow-card">
            <span>{geoMessage}</span>
            <button
              type="button"
              onClick={() => setGeoMessage(null)}
              className="text-inkDim hover:text-ink text-[10px]"
            >
              ×
            </button>
          </div>
        )}
      </div>

      {/* Top-right Satellite/Hybrid switcher, My Location & Fullscreen controls */}
      <div className="absolute right-3 top-3 z-[400] flex items-center gap-1.5">
        <div
          role="group"
          aria-label="Map layer view"
          className="inline-flex rounded-lg border border-lineStrong bg-[#0B100D]/90 p-0.5 shadow-card backdrop-blur-sm"
        >
          <button
            type="button"
            onClick={() => setMapStyle("satellite")}
            className={`rounded-md px-2 py-1 text-[10.5px] font-medium transition-colors ${
              mapStyle === "satellite" ? "bg-accent text-canvas font-semibold" : "text-inkMuted hover:text-ink"
            }`}
          >
            Satellite
          </button>
          <button
            type="button"
            onClick={() => setMapStyle("hybrid")}
            className={`rounded-md px-2 py-1 text-[10.5px] font-medium transition-colors ${
              mapStyle === "hybrid" ? "bg-accent text-canvas font-semibold" : "text-inkMuted hover:text-ink"
            }`}
          >
            Hybrid
          </button>
        </div>

        <button
          type="button"
          onClick={handleLocateClick}
          title={
            userPos
              ? `Center on location (${formatAccuracy(userPos.accuracy)})`
              : "Locate my current position"
          }
          aria-label="Locate my current position"
          className={`inline-flex h-7 items-center gap-1 rounded-lg border bg-[#0B100D]/90 px-2 shadow-card backdrop-blur-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
            geoStatus === "active"
              ? "border-accent/60 text-accent"
              : "border-lineStrong text-inkMuted hover:border-accent/50 hover:text-ink"
          }`}
        >
          {geoStatus === "locating" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {userPos && (
            <span className="hidden sm:inline font-mono text-[10px]">
              {formatAccuracy(userPos.accuracy)}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={toggleFullscreen}
          title={isFullscreen ? "Exit fullscreen map" : "View fullscreen map"}
          aria-label={isFullscreen ? "Exit fullscreen map" : "View fullscreen map"}
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-lineStrong bg-[#0B100D]/90 text-inkMuted shadow-card backdrop-blur-sm transition-colors hover:border-accent/50 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {isFullscreen ? (
            <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Bottom-left interactive category legend */}
      {showLegend && (
        <div className="absolute bottom-3 left-3 z-[400] rounded-lg border border-lineStrong bg-[#0B100D]/90 px-2.5 py-2 shadow-card backdrop-blur-sm">
          <div className="space-y-0.5 text-[10.5px]">
            {LEGEND_ORDER.map((catKey) => {
              const meta = MAP_CATEGORIES[catKey];
              const isSelected = activeCategory === catKey;
              const dimmed = activeCategory !== "all" && !isSelected;
              return (
                <button
                  key={catKey}
                  type="button"
                  onClick={() => setActiveCategory((prev) => (prev === catKey ? "all" : catKey))}
                  className={`flex w-full items-center gap-2 rounded px-1 py-0.5 text-left transition-opacity ${
                    dimmed ? "opacity-45 hover:opacity-80" : "opacity-100"
                  } ${isSelected ? "bg-white/10 text-ink font-medium" : "text-inkMuted hover:text-ink"}`}
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: meta.color }}
                  />
                  <span>{meta.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );

  if (cssFullscreenFallback && typeof document !== "undefined") {
    return createPortal(mapContent, document.body);
  }
  return mapContent;
}

export const ObservationMap = memo(ObservationMapComponent);
