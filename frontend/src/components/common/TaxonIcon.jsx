import { Bird, Bug, Droplets, PawPrint, Sprout } from "lucide-react";

/**
 * Monochrome currentColor reptile icon (sinuous gecko/serpent silhouette, distinct from PawPrint).
 */
function ReptileIcon({ className = "h-3.5 w-3.5" }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M4 17c2.5 0 3.5-3 6-3s3.5 3 6 3 4-2 4-5.5C20 8.5 18 7 16 7c-1.5 0-2.5 1-2.5 2.2S14.5 11 16 11" />
      <path d="M7.5 14.5 5 11.5M12.5 15.2 14.5 18.5" />
      <circle cx="17.2" cy="8.8" r="0.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

const TAXON_ICONS = {
  mammal: PawPrint,
  bird: Bird,
  reptile: ReptileIcon,
  amphibian: Droplets,
  insect: Bug,
  plant: Sprout
};

export function TaxonIcon({ taxonKey, className = "h-3.5 w-3.5" }) {
  const Icon = TAXON_ICONS[taxonKey] || PawPrint;
  return <Icon aria-hidden="true" className={className} />;
}
