import { SmoothScrollSection } from "../components/common/SmoothScrollSection";

export default function PrivacyPolicy() {
  return (
    <div className="max-w-3xl border border-line bg-surface p-6 space-y-5 text-xs leading-relaxed text-inkMuted">
      <div className="snap-section border-b border-line pb-3">
        <h2 className="text-base font-semibold text-ink">Privacy Policy</h2>
        <p className="mt-1 text-[11px] font-mono text-inkDim">
          Effective template date: [INSERT EFFECTIVE DATE]
        </p>
      </div>

      <SmoothScrollSection className="space-y-1.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">1. Information Processed</h3>
        <p>
          The application processes uploaded wildlife audio files, camera-trap images, generated
          spectrograms, optional geographic coordinates, sensor identifiers, observation timestamps,
          and user-entered field notes sent to the configured FastAPI backend.
        </p>
      </SmoothScrollSection>

      <SmoothScrollSection className="space-y-1.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">2. Storage and Retention</h3>
        <p>
          In the current prototype configuration, metadata is stored in the backend SQLite database
          and uploaded media files are stored on the backend server disk. Retention schedules must
          be configured by the deploying administrator in accordance with institutional policy.
        </p>
      </SmoothScrollSection>

      <SmoothScrollSection className="space-y-1.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">3. Access and Security Notice</h3>
        <p>
          This frontend communicates with the API configured via <code className="font-mono text-ink">VITE_API_BASE_URL</code>.
          Before deploying with sensitive field data or personal information, the backend must be
          configured with HTTPS, authentication, role-based access control, upload size limits,
          and restricted CORS origins.
        </p>
      </SmoothScrollSection>

      <SmoothScrollSection className="space-y-1.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">4. Third-Party Services</h3>
        <p>
          Interactive map tiles are loaded from OpenStreetMap / CARTO tile servers, and web fonts
          are loaded from Google Fonts when network access is available. No analytics trackers or
          advertising scripts are included in this frontend.
        </p>
      </SmoothScrollSection>

      <SmoothScrollSection snap className="space-y-1.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">5. Contact</h3>
        <p>
          Privacy contact: [INSERT ORGANIZATION NAME] | [INSERT PRIVACY EMAIL]
        </p>
      </SmoothScrollSection>
    </div>
  );
}
