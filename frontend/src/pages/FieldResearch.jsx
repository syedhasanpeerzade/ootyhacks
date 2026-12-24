import { useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { apiClient, extractApiError, invalidateApiCache } from "../services/api";
import {
  fetchHabitats,
  fetchObservationLocations,
  peekFieldResearchCache
} from "../services/dashboardService";
import { ObservationMap } from "../components/dashboard/ObservationMap";
import {
  Disclosure,
  EmptyState,
  ErrorState,
  InfoTip,
  LoadingState,
  NoticeBanner,
  PageHelp
} from "../components/common/StateViews";
import { SmoothScrollSection } from "../components/common/SmoothScrollSection";

export default function FieldResearch() {
  const location = useLocation();
  const [initialCache] = useState(() => peekFieldResearchCache());
  const [habitats, setHabitats] = useState(() =>
    Array.isArray(initialCache?.habitats) ? initialCache.habitats : []
  );
  const [locations, setLocations] = useState(() =>
    Array.isArray(initialCache?.locations) ? initialCache.locations : []
  );
  const [loading, setLoading] = useState(() => !initialCache);
  const [error, setError] = useState(null);

  const [habitatName, setHabitatName] = useState("");
  const [category, setCategory] = useState("forest");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitMsg, setSubmitMsg] = useState(null);
  const [submitErr, setSubmitErr] = useState(null);

  const loadData = useCallback(async (forceRefresh = false) => {
    if (!peekFieldResearchCache() || forceRefresh) {
      setLoading(true);
    }
    setError(null);
    try {
      const opts = forceRefresh ? { forceRefresh: true } : undefined;
      const [habRes, locRes] = await Promise.all([
        fetchHabitats(opts),
        fetchObservationLocations(200, opts)
      ]);
      setHabitats(Array.isArray(habRes) ? habRes : []);
      setLocations(Array.isArray(locRes) ? locRes : []);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!initialCache) {
      loadData();
    }
  }, [initialCache, loadData]);

  useEffect(() => {
    if (loading || !location.hash) return;
    const el = document.getElementById(location.hash.slice(1));
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [loading, location.hash]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitErr(null);
    setSubmitMsg(null);

    const lat = Number(latitude);
    const lon = Number(longitude);
    if (Number.isNaN(lat) || lat < -90 || lat > 90) {
      setSubmitErr("Latitude must be between -90 and 90.");
      return;
    }
    if (Number.isNaN(lon) || lon < -180 || lon > 180) {
      setSubmitErr("Longitude must be between -180 and 180.");
      return;
    }

    setSubmitting(true);
    try {
      const { data } = await apiClient.post("/ecology/context", {
        habitat_name: habitatName.trim() || undefined,
        habitat_category: category,
        latitude: lat,
        longitude: lon
      });
      setSubmitMsg(
        `Saved survey zone "${data.habitat.name}". Nearby uploads will now link to this habitat automatically.`
      );
      invalidateApiCache();
      setHabitatName("");
      setLatitude("");
      setLongitude("");
      await loadData();
    } catch (err) {
      setSubmitErr(extractApiError(err, "Unable to save ecological site."));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <LoadingState label="Loading field research zones..." />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <div className="space-y-5">
      <div className="snap-section space-y-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Field Research</h1>
          <p className="mt-1 text-xs text-inkMuted">
            Add monitoring sites so nearby audio recordings and camera-trap photos are automatically tagged with the right habitat.
          </p>
        </div>
        <PageHelp featureKey="fieldResearch" />
      </div>

      <div className="snap-section grid grid-cols-1 xl:grid-cols-12 gap-5">
        <SmoothScrollSection
          as="form"
          snap={false}
          id="register-zone"
          onSubmit={handleSubmit}
          className="scroll-mt-20 xl:col-span-5 rounded-xl border border-line bg-surface p-5 shadow-card space-y-4 self-start"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink">Register a Survey Zone</h2>
            <InfoTip
              label="About survey zone registration"
              text="Only stores the fields you provide; missing habitat metrics are left blank rather than guessed."
            />
          </div>
          <div>
            <label htmlFor="hab-name" className="block text-[11px] text-inkMuted mb-1">
              Site Name
            </label>
            <input
              id="hab-name"
              type="text"
              required
              value={habitatName}
              onChange={(e) => setHabitatName(e.target.value)}
              placeholder="Attappadi Valley Transect 3"
              className="w-full rounded-lg border border-lineStrong bg-canvas px-3 py-2 text-xs text-ink placeholder:text-inkDim focus:border-accent focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="hab-cat" className="block text-[11px] text-inkMuted mb-1">
              Habitat Type
            </label>
            <select
              id="hab-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-lg border border-lineStrong bg-canvas px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
            >
              <option value="forest">Forest</option>
              <option value="grassland">Grassland</option>
              <option value="wetland">Wetland</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="hab-lat" className="block text-[11px] text-inkMuted mb-1">
                Latitude
              </label>
              <input
                id="hab-lat"
                type="number"
                step="any"
                min="-90"
                max="90"
                required
                value={latitude}
                onChange={(e) => setLatitude(e.target.value)}
                placeholder="11.0500"
                className="w-full rounded-lg border border-lineStrong bg-canvas px-3 py-2 text-xs text-ink placeholder:text-inkDim focus:border-accent focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="hab-lon" className="block text-[11px] text-inkMuted mb-1">
                Longitude
              </label>
              <input
                id="hab-lon"
                type="number"
                step="any"
                min="-180"
                max="180"
                required
                value={longitude}
                onChange={(e) => setLongitude(e.target.value)}
                placeholder="76.6200"
                className="w-full rounded-lg border border-lineStrong bg-canvas px-3 py-2 text-xs text-ink placeholder:text-inkDim focus:border-accent focus:outline-none"
              />
            </div>
          </div>
          {submitErr && <NoticeBanner tone="error" title="Save Failed">{submitErr}</NoticeBanner>}
          {submitMsg && (
            <NoticeBanner tone="info" title="Zone Saved" onDismiss={() => setSubmitMsg(null)}>
              {submitMsg}{" "}
              <Link to="/validation-lab" className="text-accent font-medium hover:underline">
                Upload samples now
              </Link>
              .
            </NoticeBanner>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-accent px-4 py-2.5 text-xs font-semibold text-canvas hover:bg-accentHover disabled:opacity-50 transition-transform active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {submitting ? "Saving Site..." : "Save Survey Zone"}
          </button>
        </SmoothScrollSection>

        <div id="field-locations" className="snap-section scroll-mt-20 xl:col-span-7 space-y-4">
          <div className="rounded-xl border border-line bg-surface p-4 shadow-card">
            <h2 className="text-sm font-semibold text-ink mb-3">Active Field Locations</h2>
            <ObservationMap locations={locations} heightClass="h-[290px]" />
          </div>

          <Disclosure
            label={`Registered survey zones (${habitats.length})`}
            summary="Coordinates and habitat categories"
            defaultOpen={habitats.length <= 4}
          >
            {habitats.length === 0 ? (
              <EmptyState title="No registered zones" description="Use the form on the left to add your first monitoring zone." />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {habitats.map((h) => (
                  <div
                    key={h.id}
                    className="rounded-lg border border-line bg-surface p-3 text-xs transition-colors hover:border-lineStrong"
                  >
                    <div className="font-semibold text-ink">{h.name}</div>
                    <div className="mt-0.5 text-[11px] uppercase text-accent">{h.category}</div>
                    <div className="mt-1 font-mono text-[10.5px] text-inkDim">
                      {h.latitude !== null && h.longitude !== null
                        ? `${h.latitude.toFixed(4)}, ${h.longitude.toFixed(4)}`
                        : "Coordinates not set"}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Disclosure>
        </div>
      </div>
    </div>
  );
}
