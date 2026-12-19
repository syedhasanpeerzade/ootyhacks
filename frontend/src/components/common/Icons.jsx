/**
 * Custom restrained geometric SVG icons for Canopy Monitor.
 * No third-party icon packs or emoji characters are used.
 */

function SvgIcon({ children, className = "w-4 h-4", ...props }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      className={className}
      {...props}
    >
      {children}
    </svg>
  );
}

export function BrandMark({ className = "w-6 h-6" }) {
  return (
    <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
      <rect x="1.5" y="1.5" width="25" height="25" rx="3" stroke="#2D8A68" strokeWidth="1.5" fill="#0B1210" />
      <path d="M14 6C9.8 6 7 9.8 7 14.3C7 18.2 9.9 21 14 21C18.1 21 21 18.2 21 14.3C21 9.8 18.2 6 14 6Z" stroke="#2D8A68" strokeWidth="1.5" />
      <path d="M14 8.5V19.5" stroke="#2A7C7B" strokeWidth="1.3" />
      <path d="M14 12.2L17.6 10M14 15.2L10.4 13M14 17.8L17.1 15.9" stroke="#E7EEEA" strokeWidth="1.2" />
    </svg>
  );
}

export function GridIcon(props) {
  return (
    <SvgIcon {...props}>
      <rect x="2.5" y="2.5" width="6" height="6" />
      <rect x="11.5" y="2.5" width="6" height="6" />
      <rect x="2.5" y="11.5" width="6" height="6" />
      <rect x="11.5" y="11.5" width="6" height="6" />
    </SvgIcon>
  );
}

export function WaveIcon(props) {
  return (
    <SvgIcon {...props}>
      <path d="M2 10H4.5L6.5 4.5L9.5 15.5L12 6.5L14 12.5L15.8 10H18" />
    </SvgIcon>
  );
}

export function FrameIcon(props) {
  return (
    <SvgIcon {...props}>
      <path d="M2.5 7V3H6.5M13.5 3H17.5V7M17.5 13V17H13.5M6.5 17H2.5V13" />
      <circle cx="10" cy="10" r="2.75" />
    </SvgIcon>
  );
}

export function ClusterIcon(props) {
  return (
    <SvgIcon {...props}>
      <circle cx="6" cy="6" r="2" />
      <circle cx="14.5" cy="5.5" r="2" />
      <circle cx="10" cy="14" r="2.2" />
      <path d="M7.8 6.3L12.6 5.8M7.1 7.7L9 12M13.5 7.3L11.2 12" />
    </SvgIcon>
  );
}

export function TableIcon(props) {
  return (
    <SvgIcon {...props}>
      <rect x="2.5" y="3" width="15" height="14" />
      <path d="M2.5 7.5H17.5M2.5 12H17.5M7.5 7.5V17" />
    </SvgIcon>
  );
}

export function AlertIcon(props) {
  return (
    <SvgIcon {...props}>
      <path d="M10 2.5L18 16.5H2L10 2.5Z" />
      <path d="M10 7.5V11.8M10 14.2V14.5" />
    </SvgIcon>
  );
}

export function MenuIcon(props) {
  return (
    <SvgIcon {...props}>
      <path d="M3 5.5H17M3 10H17M3 14.5H17" />
    </SvgIcon>
  );
}

export function CollapseIcon(props) {
  return (
    <SvgIcon {...props}>
      <path d="M12.5 4.5L7 10L12.5 15.5" />
    </SvgIcon>
  );
}

export function ExpandIcon(props) {
  return (
    <SvgIcon {...props}>
      <path d="M7.5 4.5L13 10L7.5 15.5" />
    </SvgIcon>
  );
}

export function UploadIcon(props) {
  return (
    <SvgIcon {...props}>
      <path d="M10 13.5V3.5M10 3.5L6.5 7M10 3.5L13.5 7" />
      <path d="M3 12.5V16.5H17V12.5" />
    </SvgIcon>
  );
}

export function RefreshIcon(props) {
  return (
    <SvgIcon {...props}>
      <path d="M16.5 10A6.5 6.5 0 1 1 14.2 5" />
      <path d="M16.5 3.5V6.5H13.5" />
    </SvgIcon>
  );
}

export function DocIcon(props) {
  return (
    <SvgIcon {...props}>
      <path d="M4.5 2.5H12.5L15.5 5.5V17.5H4.5V2.5Z" />
      <path d="M7 9H13M7 12.5H13M7 6H10.5" />
    </SvgIcon>
  );
}
