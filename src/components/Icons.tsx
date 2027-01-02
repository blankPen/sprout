import type { SVGProps } from 'react';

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

/** A rising growth curve with a small measured point. */
export function GrowthIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M4.5 18.5c2.6-.2 4.1-1.4 5.1-3.6 1.1-2.5 1.5-5.8 3.2-7.2 1.4-1.1 3.1-.9 4.4.2" />
      <circle cx="17.4" cy="8" r="1.9" fill="currentColor" stroke="none" />
      <path d="M4.2 20h15.6" opacity=".35" />
    </svg>
  );
}

/** A little bound ledger for the history tab. */
export function LedgerIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M6.2 4.5h10.3a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6.2z" />
      <path d="M6.2 4.5v15" opacity=".55" />
      <path d="M9.6 9h5.4M9.6 12.2h5.4M9.6 15.4h3.2" />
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
