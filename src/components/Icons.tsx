import type { SVGProps } from 'react';
import type { Metric } from '../lib/standards';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function base({ size = 22, ...rest }: IconProps) {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    focusable: false,
    ...rest,
  };
}

export function PlusIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M12 5.5v13M5.5 12h13" />
    </svg>
  );
}

export function GrowthIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M12 19q1-7-1-9M4 20q8-2 16 0" />
      <path d="M12 14Q3 15 3 6q9 0 9 8m0-2q0-9 10-9-1 9-10 9Z" fill="var(--leaf-fill, none)" />
    </svg>
  );
}

export function LedgerIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M3 4q5-1 9 2 4-3 9-2v15q-4-1-9 1-4-2-9-1Z" fill="var(--leaf-fill, none)" />
      <path d="M12 6v14M6 9l3 .6M6 13l3 .6m6-4 3-.6m-3 4.6 3-.6" />
    </svg>
  );
}

export function SettingsIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="m10 2-.7 2.4-2 1.2L5 5l-2 3.5L4.7 10v4L3 15.5 5 19l2.3-.6 2 1.2L10 22h4l.7-2.4 2-1.2 2.3.6 2-3.5-1.7-1.5v-4L21 8.5 19 5l-2.3.6-2-1.2L14 2Z" />
      <circle cx="12" cy="12" r="3.4" />
    </svg>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
    </svg>
  );
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M9.5 6l6 6-6 6" />
    </svg>
  );
}


export function DownloadIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M12 4v10.5M7.8 10.6L12 14.8l4.2-4.2M4.5 19.5h15" />
    </svg>
  );
}

export function UploadIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M12 15.2V4.8M7.8 9 12 4.8 16.2 9M4.5 19.5h15" />
    </svg>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M5 12.6l4.4 4.3L19 7.3" />
    </svg>
  );
}


export function ChevronDownIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M6.5 9.5 12 15l5.5-5.5" />
    </svg>
  );
}

/** GitHub mark (the official octocat silhouette). */
export function GithubIcon(props: IconProps) {
  return (
    <svg {...base(props)} viewBox="0 0 16 16" fill="currentColor" stroke="none">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

/** Five-point star for the GitHub star call to action. */
export function StarIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M12 3.6l2.55 5.17 5.7.83-4.13 4.02.98 5.68L12 16.62 6.9 19.3l.98-5.68L3.75 9.6l5.7-.83L12 3.6z" />
    </svg>
  );
}

/** Cloud with an upward arrow: backup to object storage. */
export function CloudIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M7.2 18.5h9.6a4 4 0 0 0 .7-7.94A5.8 5.8 0 0 0 6.4 9.3a4.65 4.65 0 0 0 .8 9.2Z" />
      <path d="M12 15.6V9.9m0 0-2.3 2.3M12 9.9l2.3 2.3" />
    </svg>
  );
}

/** The same three small ink drawings identify each measurement throughout the journal. */
export function MeasureIcon({ metric }: { metric: Metric }) {
  return (
    <svg {...base({ size: 24, className: 'measure-icon', strokeWidth: 1.55, stroke: '#174532' })}>
      {metric === 'height' ? (
        <g transform="rotate(29 12 12)">
          <rect x="7" y="2" width="10" height="20" rx="1.6" fill="#ffcf70" />
          <path d="M7 6h5M7 9h3M7 12h5M7 15h3M7 18h5" />
        </g>
      ) : metric === 'weight' ? (
        <>
          <path d="M3 7Q3 4 6 4h12q3 0 3 3l-1 12q0 2-3 2H7q-3 0-3-2Z" fill="#b3d87b" />
          <path d="M7 8q5-3 10 0l-2 5H9Z" fill="#fff9e4" />
          <path d="m12 12 2-3" />
        </>
      ) : metric === 'foot' ? (
        <>
          <path d="M3 5q4 2 7-1l3 6q2 2 6 3 3 1 2 5H3q-2-5 0-13Z" fill="#82cddd" />
          <path d="M3 16q10 1 18 0v3q-8 2-18 0Z" fill="#ffe7ad" />
          <path d="m11 8-3 2m5 1-3 2M3 7l4 1" />
        </>
      ) : (
        <>
          <path d="M3 10c0-8 18-8 18 0v6c0 7-18 7-18 0Z" fill="#ffa887" />
          <ellipse cx="12" cy="10" rx="9" ry="5" fill="#ffdebc" />
          <ellipse cx="12" cy="10" rx="4" ry="2" fill="#fff8e7" />
          <path d="M7 15v2m4-2v3m4-3v2m3-3v2" />
        </>
      )}
    </svg>
  );
}
