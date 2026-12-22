import { SmoothScrollSection } from "../components/common/SmoothScrollSection";

export default function TermsAndConditions() {
  return (
    <div className="max-w-3xl border border-line bg-surface p-6 space-y-5 text-xs leading-relaxed text-inkMuted">
      <div className="snap-section border-b border-line pb-3">
        <h2 className="text-base font-semibold text-ink">Terms and Conditions</h2>
        <p className="mt-1 text-[11px] font-mono text-inkDim">
          Effective template date: [INSERT EFFECTIVE DATE]
        </p>
      </div>

      <SmoothScrollSection className="space-y-1.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">1. Acceptable Use</h3>
        <p>
          This platform supports ecological monitoring, acoustic review, and camera-trap data triage.
          Users must only upload recordings, images, and location metadata they are authorized to
          collect and share. Misuse, unauthorized access attempts, or deliberate submission of
          malicious files are prohibited.
        </p>
      </SmoothScrollSection>

      <SmoothScrollSection className="space-y-1.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">2. Observation Data Handling</h3>
        <p>
          Uploaded wildlife audio, images, and optional coordinates are stored by the connected
          backend service for processing, spectrogram generation, clustering, and researcher review.
          Sensitive location data for threatened species should be restricted by the deploying
          organization before public exposure.
        </p>
      </SmoothScrollSection>

      <SmoothScrollSection className="space-y-1.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">3. Limitations of Automated Predictions</h3>
        <p>
          Species labels, confidence scores, bounding boxes, and similarity clusters are automated
          triage outputs. Prototype deployments may use simulated demo adapters clearly flagged as
          non-production predictions. No automated output constitutes confirmed species discovery
          or official conservation status without independent expert verification.
        </p>
      </SmoothScrollSection>

      <SmoothScrollSection className="space-y-1.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">4. Service Limitations</h3>
        <p>
          This software is provided as-is for research and hackathon evaluation without warranties
          of uninterrupted availability or ecological accuracy. Organizations deploying in
          production are responsible for authentication, access controls, backups, and legal
          compliance.
        </p>
      </SmoothScrollSection>

      <SmoothScrollSection snap className="space-y-1.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">5. Contact</h3>
        <p>
          Operator contact: [INSERT ORGANIZATION NAME] | [INSERT CONTACT EMAIL]
        </p>
      </SmoothScrollSection>
    </div>
  );
}
