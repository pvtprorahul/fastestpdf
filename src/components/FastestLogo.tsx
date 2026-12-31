interface FastestLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  className?: string;
}

/**
 * Bauhaus-inspired geometric inline SVG logo matching the FastestPDF mark:
 * Folded-corner document outline in electric neon green (#00FF66) slashed
 * diagonally by forward-moving white and green speed chevrons.
 */
export function FastestLogo({
  size = 'md',
  showWordmark = true,
  className = '',
}: FastestLogoProps) {
  const iconDimensions =
    size === 'sm' ? 'h-8 w-8' : size === 'lg' ? 'h-12 w-12' : 'h-9 w-9';
  const textClass =
    size === 'sm'
      ? 'text-lg'
      : size === 'lg'
        ? 'text-3xl'
        : 'text-xl';

  return (
    <span className={`inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0 ${className}`}>
      <svg
        viewBox="0 0 100 100"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${iconDimensions} shrink-0`}
        aria-hidden="true"
      >
        {/* Top-left and top folded-corner document outline (#00FF66) */}
        <path
          d="M32 30V13H63L77 27V39L70 46V30H59V19H39V30H32Z"
          fill="#00FF66"
        />
        {/* Inner triangle cutout of folded dog-ear corner */}
        <path d="M64 21V28H71L64 21Z" fill="#050505" />

        {/* Lower-right document outline resuming below the speed slash */}
        <path
          d="M70 57L77 50V85H37L46 77H70V57Z"
          fill="#00FF66"
        />

        {/* Upper-left neon green forward wing */}
        <polygon points="18,36 33,36 47,50 32,50" fill="#00FF66" />

        {/* Lower-left white angled wing */}
        <polygon points="29,51 43,51 31,66 17,66" fill="#FFFFFF" />

        {/* Primary diagonal white speed chevron slashing across the document */}
        <polygon points="39,36 52,36 66,50 23,89 51,50" fill="#FFFFFF" />

        {/* Exit white speed blade breaking through the right document wall */}
        <polygon points="62,64 70,64 85,43 65,59" fill="#FFFFFF" />
      </svg>

      {showWordmark && (
        <span
          className={`font-heading font-bold tracking-tight leading-none ${textClass}`}
          style={{ fontFamily: "'Space Grotesk', sans-serif" }}
        >
          <span className="text-white">Fastest</span>
          <span className="text-[#00FF66]">PDF</span>
        </span>
      )}
    </span>
  );
}
