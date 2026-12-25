import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";

interface BackButtonProps {
  /** Where to go. Use this or `onClick`, not both. */
  to?: string;
  /** Custom back action, e.g. leaving a call cleanly before navigating. */
  onClick?: () => void;
  /** Extra classes for placement (margins), never for restyling. */
  className?: string;
  /** Accessible name when "Back" alone would be unclear. */
  ariaLabel?: string;
  /** Arrow only, in a square button (the label stays available to screen readers). */
  iconOnly?: boolean;
}

const BASE = "btn-secondary inline-flex h-10 w-fit shrink-0 items-center gap-2 px-4 text-sm";
const ICON_ONLY = "btn-secondary inline-flex h-10 w-10 shrink-0 items-center justify-center p-0";

/** The app's one back button: arrow plus "Back" (or arrow only), in the secondary button style. */
export default function BackButton({ to, onClick, className = "", ariaLabel, iconOnly = false }: BackButtonProps) {
  const classes = `${iconOnly ? ICON_ONLY : BASE} ${className}`;
  const content = (
    <>
      <ArrowLeft size={15} />
      <span className={iconOnly ? "sr-only" : undefined}>Back</span>
    </>
  );

  if (onClick) {
    return (
      <button type="button" onClick={onClick} aria-label={ariaLabel} className={classes}>
        {content}
      </button>
    );
  }

  return (
    <Link to={to ?? "/"} aria-label={ariaLabel} className={classes}>
      {content}
    </Link>
  );
}
