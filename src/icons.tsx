import type { ReactNode } from "react";

/** Thin line icons for the menu, all drawn on the same 24 by 24 grid. */
function icon(shapes: ReactNode) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true">
      {shapes}
    </svg>
  );
}

export const HomeIcon = icon(<path d="M4 11l8-7 8 7v9h-5.5v-6h-5v6H4z" />);

export const CalendarIcon = icon(
  <>
    <rect x={4} y={5.5} width={16} height={14.5} rx={2} />
    <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
  </>,
);

export const TasksIcon = icon(
  <>
    <circle cx={12} cy={12} r={8.25} />
    <path d="M8.5 12.2l2.5 2.5 4.6-5" />
  </>,
);

export const StarsIcon = icon(
  <path d="M12 3.8l2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z" />,
);

export const MealsIcon = icon(
  <path d="M7.5 3.5v17M5 3.5v4.2a2.5 2.5 0 0 0 5 0V3.5M16.5 20.5v-17c-2 1-3 3.4-3 6.3 0 2 1 3.2 3 3.2" />,
);

export const CountdownsIcon = icon(
  <path d="M6.5 3.5h11M6.5 20.5h11M8 3.5v3c0 2.6 4 3.4 4 5.5s-4 2.9-4 5.5v3M16 3.5v3c0 2.6-4 3.4-4 5.5s4 2.9 4 5.5v3" />,
);

export const PhotosIcon = icon(
  <>
    <rect x={3.5} y={5} width={17} height={14} rx={2} />
    <circle cx={8.7} cy={9.8} r={1.4} />
    <path d="M4 16.5l4.5-4 3.5 3 3.5-3.5 4.7 4.5" />
  </>,
);

export const SettingsIcon = icon(
  <>
    <path d="M4 7.5h8.5M17.5 7.5H20M4 16.5h2.5M11.5 16.5H20" />
    <circle cx={15} cy={7.5} r={2.3} />
    <circle cx={9} cy={16.5} r={2.3} />
  </>,
);
