/**
 * The lock on a premium character this player doesn't have: a gold padlock
 * on two crossed chains, drawn over their card and over their portrait, so
 * nobody has to try them to find out.
 */
export function PremiumLock({ className }: { className?: string }) {
  return (
    <span className={`premium-lock ${className ?? ""}`} aria-hidden>
      <i className="premium-chain" />
      <i className="premium-chain" />
      <svg viewBox="0 0 120 136" className="premium-padlock">
        <path d="M34 66V42a26 26 0 0 1 52 0v24" fill="none" stroke="#120305" strokeWidth="25" strokeLinecap="round" />
        <path d="M34 66V42a26 26 0 0 1 52 0v24" fill="none" stroke="#c9c3b2" strokeWidth="13" strokeLinecap="round" />
        <path d="M30 62V42a30 30 0 0 1 22-29" fill="none" stroke="#fffdf2" strokeWidth="3.5" strokeLinecap="round" />
        <path d="M12 62h96v44c0 14-20 24-48 26-28-2-48-12-48-26Z" fill="#f0a92b" stroke="#120305" strokeWidth="7" strokeLinejoin="round" />
        <path d="M80 65.5h24.5V106c0 11-15 19-37 22 9-14 13-38 12.5-62.5Z" fill="#b8671a" />
        <path d="M20 70h44" stroke="#fff3c4" strokeWidth="5" strokeLinecap="round" />
        <g fill="#7a3a0d"><circle cx="22" cy="80" r="3" /><circle cx="98" cy="80" r="3" /></g>
        <path d="M60 78a11 11 0 0 1 6.5 20l4 17h-21l4-17A11 11 0 0 1 60 78Z" fill="#2c0508" stroke="#120305" strokeWidth="3" strokeLinejoin="round" />
      </svg>
    </span>
  );
}
