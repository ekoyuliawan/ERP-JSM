/** The honeycomb of the JSM logo, in its own red, as tall as the text it stands beside asks. */
export function JsmMark({ className }: { className?: string | undefined }) {
  return (
    <svg aria-hidden viewBox="100 565 614 814" className={className} fill="none">
      <path
        d="M318 783 358 630 507 589 620 703 581 856 427 894Z
           M318 783 165 822 123 975 236 1088 386 1049 427 894
           M581 856 690 969 650 1120 497 1163 386 1049
           M236 1088 193 1242 306 1355 456 1313 497 1163"
        stroke="currentColor"
        strokeWidth="40"
        strokeLinejoin="miter"
      />
    </svg>
  );
}
