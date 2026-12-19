import { useCallback, useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { apiClient, extractApiError } from "../services/api";
import { fetchHabitats, fetchObservationLocations } from "../services/dashboardService";
import { ObservationMap } from "../components/dashboard/ObservationMap";
import { ErrorState, LoadingState, NoticeBanner } from "../components/common/StateViews";

export default function FieldResearch() {
  const shouldReduceMotion = useReducedMotion();
  const [habitats, setHabitats] = useState([]);
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [habitatName, setHabitatName] = useState("");
  const [category, setCategory] = useState("forest");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitMsg, setSubmitMsg] = useState(null);
  const [submitErr, setSubmitErr] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [habRes, locRes] = await Promise.all([
        fetchHabitats(),
        fetchObservationLocations(200)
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
    loadData();
  }, [loadData]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setSubmitMsg(null);
    setSubmitErr(null);
    try {
      const { data } = await apiClient.post("/ecology/context", {
        habitat_name: habitatName.trim() || undefined,
        habitat_category: category,
        latitude: Number(latitude),
        longitude: Number(longitude)
      });
      setSubmitMsg(`Saved habitat site "${data.habitat.name}". ${data.data_completeness_note}`);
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
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="space-y-5"
    >
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">Field Research</h1>
        <p className="mt-1 text-xs text-inkMuted">
          Register field monitoring zones via <code className="font-mono text-accent">POST /ecology/context</code> and inspect active observation coordinates.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <motion.form
          initial={{ opacity: 0, y: 14, scale: 0.988 }}
          whileInView={{ opacity: 1, y: 0, scale: 1 }}
          viewport={{ once: true, amount: 0.12 }}
          transition={{ type: "spring", stiffness: 230, damping: 26, mass: 0.7 }}
          onSubmit={handleSubmit}
          className="xl:col-span-5 rounded-xl border border-line bg-surface p-5 shadow-card space-y-4"
        >
          <h2 className="text-sm font-semibold text-ink">Log Ecological Survey Zone</h2>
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
              Habitat Category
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
                className="w-full rounded-lg border border-lineStrong bg-canvas px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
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
                className="w-full rounded-lg border border-lineStrong bg-canvas px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
              />
            </div>
          </div>
          {submitErr && <NoticeBanner tone="error" title="Save Failed">{submitErr}</NoticeBanner>}
          {submitMsg && <NoticeBanner tone="info" title="Saved">{submitMsg}</NoticeBanner>}
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-accent px-4 py-2.5 text-xs font-semibold text-canvas hover:bg-accentHover disabled:opacity-50 transition-transform active:scale-[0.985]"
          >
            {submitting ? "Saving Site..." : "Save Survey Zone"}
          </button>
        </motion.form>

        <div className="xl:col-span-7 space-y-4">
          <motion.div
            initial={{ opacity: 0, y: 14, scale: 0.988 }}
            whileInView={{ opacity: 1, y: 0, scale: 1 }}
            viewport={{ once: true, amount: 0.12 }}
            transition={{ type: "spring", stiffness: 230, damping: 26, mass: 0.7, delay: 0.05 }}
            className="rounded-xl border border-line bg-surface p-4 shadow-card"
          >
            <h2 className="text-sm font-semibold text-ink mb-3">Active Field Locations</h2>
            <ObservationMap locations={locations} heightClass="h-[290px]" />
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 14, scale: 0.988 }}
            whileInView={{ opacity: 1, y: 0, scale: 1 }}
            viewport={{ once: true, amount: 0.12 }}
            transition={{ type: "spring", stiffness: 230, damping: 26, mass: 0.7, delay: 0.1 }}
            className="rounded-xl border border-line bg-surface p-4 shadow-card"
          >
            <h2 className="text-sm font-semibold text-ink mb-2.5">Registered Zones ({habitats.length})</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {habitats.map((h, idx) => (
                <motion.div
                  key={h.id}
                  initial={{ opacity: 0, y: 10, scale: 0.985 }}
                  whileInView={{ opacity: 1, y: 0, scale: 1 }}
                  viewport={{ once: true, amount: 0.15 }}
                  transition={{ type: "spring", stiffness: 240, damping: 25, mass: 0.65, delay: Math.min(idx * 0.04, 0.2) }}
                  whileHover={shouldReduceMotion ? undefined : { y: -2, scale: 1.008 }}
                  className="rounded-lg border border-line bg-surfaceAlt p-3 text-xs transition-colors hover:border-lineStrong"
                >
                  <div className="font-semibold text-ink">{h.name}</div>
                  <div className="mt-0.5 text-[11px] uppercase text-accent">{h.category}</div>
                  <div className="mt-1 font-mono text-[10.5px] text-inkDim">
                    {h.latitude?.toFixed(4)}, {h.longitude?.toFixed(4)}
                  </div>
                </motion.div>
              ))}
            </div>
          </motion.div>
        </div>
      </div>
    </motion.div>
  );
}
