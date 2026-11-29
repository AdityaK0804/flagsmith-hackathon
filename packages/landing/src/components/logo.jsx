// DevProxy mark: a feature toggle with a proxy line passing through it.
export function LogoMark({ size = 28, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <rect x="1" y="1" width="30" height="30" rx="8" fill="#141518" />
      <rect x="6.5" y="11" width="19" height="10" rx="5" fill="none" stroke="#F5F5F2" strokeWidth="1.8" />
      <circle cx="20.5" cy="16" r="3" fill="#F5F5F2" />
      <path d="M13 5.5v5M13 21.5v5" stroke="#F5F5F2" strokeWidth="1.8" strokeLinecap="round" opacity="0.55" />
      <circle cx="13" cy="16" r="1.4" fill="#F5F5F2" opacity="0.55" />
    </svg>
  );
}

export function Logo({ className }) {
  return (
    <span className={className} style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
      <LogoMark />
      <span style={{ fontWeight: 600, fontSize: 16, letterSpacing: "-0.015em" }}>DevProxy</span>
    </span>
  );
}
