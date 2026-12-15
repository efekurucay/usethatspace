import {
  AppWindow,
  Network,
  FileText,
  Presentation,
  ChartNoAxesCombined,
  PenTool,
  Palette,
  Shapes,
  Table2,
  Braces,
  ListChecks,
  CalendarDays,
  type LucideIcon,
} from 'lucide-react';
import type { Kind } from '../src/model.js';

export const formats: Record<
  Kind,
  { label: string; icon: LucideIcon; color: string; tint: string; description: string }
> = {
  html: {
    label: 'Web app',
    icon: AppWindow,
    color: '#374edf',
    tint: '#dfe5ff',
    description: 'Run HTML, CSS and JavaScript in a sandbox.',
  },
  docs: {
    label: 'Document',
    icon: FileText,
    color: '#246a95',
    tint: '#deeffb',
    description: 'Write and preview a Markdown document.',
  },
  slides: {
    label: 'Slides',
    icon: Presentation,
    color: '#bf5b25',
    tint: '#ffe0c9',
    description: 'Build a presentation, one slide at a time.',
  },
  dashboard: {
    label: 'Dashboard',
    icon: ChartNoAxesCombined,
    color: '#147462',
    tint: '#cdefdf',
    description: 'Explore data with charts and filters.',
  },
  design: {
    label: 'Design',
    icon: PenTool,
    color: '#b44185',
    tint: '#ffdeef',
    description: 'Arrange elements on a visual canvas.',
  },
  'design-system': {
    label: 'Design system',
    icon: Palette,
    color: '#7046b9',
    tint: '#e8e1fc',
    description: 'Define and preview reusable brand tokens.',
  },
  whiteboard: {
    label: 'Whiteboard',
    icon: Shapes,
    color: '#946720',
    tint: '#fff1c3',
    description: 'Sketch ideas on an Excalidraw canvas.',
  },
  mindmap: {
    label: 'Mind map',
    icon: Network,
    color: '#9341af',
    tint: '#f3def8',
    description: 'Turn a structured outline into a map.',
  },
  sheets: {
    label: 'Spreadsheet',
    icon: Table2,
    color: '#388253',
    tint: '#dcf2d4',
    description: 'Organize numbers and calculate in a grid.',
  },
  poll: {
    label: 'Poll',
    icon: ListChecks,
    color: '#4a47bc',
    tint: '#e3e3ff',
    description: 'Ask a question with one or more choices.',
  },
  availability: {
    label: 'Availability',
    icon: CalendarDays,
    color: '#086a70',
    tint: '#c9efeb',
    description: 'Find a meeting time across time zones.',
  },
  data: {
    label: 'Data',
    icon: Braces,
    color: '#3e5f90',
    tint: '#d8e7f9',
    description: 'Inspect and edit structured files.',
  },
};

export function FormatIcon({ kind, size = 17 }: { kind: Kind; size?: number }) {
  const { icon: Icon, color } = formats[kind];
  return <Icon size={size} strokeWidth={1.8} color={color} aria-hidden />;
}

function Sketch({ kind }: { kind: Kind }) {
  const { color, tint } = formats[kind];
  switch (kind) {
    case 'html':
      return (
        <>
          <rect x="65" y="22" width="170" height="106" rx="10" fill="#fff" />
          <path d="M65 42h170" stroke={tint} strokeWidth="2" />
          {[0, 1, 2].map((i) => (
            <circle key={i} cx={79 + i * 9} cy="32" r="2.6" fill={i === 0 ? color : tint} />
          ))}
          <path
            fill="none"
            stroke={color}
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
            d="m124 71-17 14 17 14m52-28 17 14-17 14m-33 7 14-42"
          />
        </>
      );
    case 'docs':
      return (
        <>
          <rect x="98" y="13" width="104" height="128" rx="5" transform="rotate(10 150 75)" fill="#9ec9e6" />
          <g transform="rotate(-5 150 75)">
            <rect x="96" y="10" width="104" height="128" rx="5" fill="#fff" />
            <rect x="112" y="30" width="54" height="8" rx="1.5" fill={color} />
            <path d="M112 51h72m-72 10h64m-64 10h70m-70 30h71m-71 10h55" stroke="#afc4d3" strokeWidth="4" />
            <path d="M112 84h50" stroke="#ffda7a" strokeWidth="9" />
          </g>
        </>
      );
    case 'slides':
      return (
        <>
          <rect x="68" y="26" width="164" height="98" rx="6" fill="#eb8553" transform="rotate(9 150 75)" />
          <rect x="68" y="26" width="164" height="98" rx="6" fill="#fffaf5" />
          <path d="M85 56h49m-49 12h40" stroke="#81391d" strokeWidth="6" />
          <path d="M85 93h34" stroke="#ee956c" strokeWidth="4" />
          <circle cx="186" cy="75" r="30" fill="#f67948" />
          <path d="M186 45v30h30a30 30 0 0 0-30-30" fill="#ffd069" />
          <path d="m186 75-21 21a30 30 0 0 0 51-21" fill="#a73725" />
        </>
      );
    case 'dashboard':
      return (
        <>
          <rect x="54" y="26" width="192" height="98" rx="8" fill="white" />
          <path d="M70 44h50" stroke={color} strokeWidth="5" strokeLinecap="round" />
          {[26, 42, 32, 60, 51].map((h, i) => (
            <rect
              key={i}
              x={70 + i * 17}
              y={109 - h}
              width="11"
              height={h}
              rx="2"
              fill={i === 3 ? color : '#86cdbb'}
            />
          ))}
          <circle cx="199" cy="75" r="24" fill="none" stroke="#bfe7d9" strokeWidth="13" />
          <circle
            cx="199"
            cy="75"
            r="24"
            fill="none"
            stroke={color}
            strokeWidth="13"
            strokeDasharray="102 151"
            transform="rotate(-90 199 75)"
          />
        </>
      );
    case 'design':
      return (
        <>
          <rect x="80" y="37" width="75" height="75" rx="8" fill="#f26fa3" transform="rotate(-12 118 75)" />
          <circle cx="179" cy="75" r="39" fill="#913668" opacity=".85" />
          <rect x="68" y="25" width="161" height="100" fill="none" stroke="#344bd8" strokeWidth="2" />
          {[68, 229].flatMap((x) =>
            [25, 125].map((y) => (
              <rect
                key={x + '-' + y}
                x={x - 4}
                y={y - 4}
                width="8"
                height="8"
                stroke="#344bd8"
                fill="#fff"
                strokeWidth="2"
              />
            )),
          )}
          <path d="m204 99 12 35 6-13 14-5z" fill="#20202e" stroke="#fff" strokeWidth="2" />
        </>
      );
    case 'design-system':
      return (
        <>
          {['#613bbb', '#a997ec', '#faf9ff'].map((c, i) => (
            <g key={c} transform={`rotate(${i * 27 - 50} 163 116)`}>
              <rect x="127" y="18" width="76" height="106" rx="6" fill={c} stroke="#d1c5ee" />
              {i === 2 && (
                <>
                  <text
                    x="139"
                    y="67"
                    fontSize="42"
                    fontWeight="600"
                    fill="#37285b"
                    fontFamily="Georgia, serif"
                  >
                    Aa
                  </text>
                  {['#613bbb', '#aca1e8', '#ef94ba'].map((k, j) => (
                    <circle key={k} cx={145 + j * 19} cy="99" r="7" fill={k} />
                  ))}
                </>
              )}
            </g>
          ))}
        </>
      );
    case 'whiteboard':
      return (
        <>
          {['#fff', '#ffcf4b', '#fff'].map((c, i) => (
            <g
              key={i}
              transform={`translate(${75 + i * 50} ${i === 1 ? 23 : 66}) rotate(${i === 1 ? 5 : -7} 25 25)`}
            >
              <path d="M0 0h50v50H0Z" fill={c} stroke="#4e4122" strokeWidth="2" />
              <path d="M9 16h31M9 24h25M9 32h30" stroke="#897346" strokeWidth="2" />
            </g>
          ))}
          <path
            d="M91 52Q86 28 113 32m-6-5 7 5-7 6m78-5q26-6 25 20m-6-6 6 7 6-7"
            stroke="#514227"
            strokeWidth="2.5"
            fill="none"
            strokeLinecap="round"
          />
        </>
      );
    case 'mindmap':
      return (
        <>
          {[37, 75, 113].map((y, i) => (
            <g key={y}>
              <path d={`M121 75C170 75 142 ${y} 190 ${y}`} stroke={color} strokeWidth="2" fill="none" />
              <rect x="181" y={y - 12} width={i === 1 ? 63 : 55} height="24" rx="12" fill="#fff" />
              <path
                d={`M194 ${y}h${i === 1 ? 36 : 28}`}
                stroke="#c590d5"
                strokeWidth="4"
                strokeLinecap="round"
              />
            </g>
          ))}
          <rect x="56" y="57" width="71" height="36" rx="9" fill={color} />
          <path d="M72 75h39" stroke="white" strokeWidth="5" strokeLinecap="round" />
        </>
      );
    case 'sheets':
      return (
        <>
          <rect x="71" y="25" width="158" height="100" rx="5" fill="white" />
          <path d="M71 45V30q0-5 5-5h148q5 0 5 5v15" fill="#4e9062" />
          <path d="M71 65h158M71 85h158M71 105h158M121 25v100M175 25v100" stroke="#bbd5c0" />
          <path d="M122 66h52v38h-52Z" fill="#c4edbb" stroke={color} strokeWidth="2" />
          <rect x="171" y="101" width="6" height="6" fill={color} />
        </>
      );
    case 'poll':
      return (
        <>
          <rect x="70" y="18" width="160" height="114" rx="10" fill="white" />
          <path d="M87 36h73" stroke="#342f74" strokeWidth="6" strokeLinecap="round" />
          {[57, 86, 38].map((width, i) => (
            <g key={i} transform={`translate(91 ${59 + i * 24})`}>
              <circle r="6" stroke={color} strokeWidth="2" fill="white" />
              {i === 1 && <circle r="3" fill={color} />}
              <rect x="16" y="-5" width="105" height="10" rx="5" fill={tint} />
              <rect x="16" y="-5" width={width} height="10" rx="5" fill={i === 1 ? color : '#aaa8e7'} />
            </g>
          ))}
        </>
      );
    case 'availability':
      return (
        <>
          <rect x="76" y="21" width="148" height="111" rx="10" fill="white" />
          <path d="M76 45V31q0-10 10-10h128q10 0 10 10v14" fill={color} />
          <path d="M109 15v14m82-14v14" stroke="#16494d" strokeWidth="7" strokeLinecap="round" />
          {[0, 1, 2, 1, 0, 1, 2, 3, 2, 0, 0, 1, 3, 1, 1, 1, 0, 2, 1, 2].map((level, i) => (
            <rect
              key={i}
              x={88 + (i % 5) * 25}
              y={54 + Math.floor(i / 5) * 17}
              width="23"
              height="15"
              rx="3"
              fill={['#eef6f5', tint, '#5ec2b9', color][level]}
            />
          ))}
        </>
      );
    case 'data':
      return (
        <>
          <rect x="69" y="24" width="162" height="102" rx="8" fill="#212f4b" />
          <path
            d="M98 42q-8 0-8 8v16q0 9-8 9 8 0 8 9v16q0 8 8 8m103-66q8 0 8 8v16q0 9 8 9-8 0-8 9v16q0 8-8 8"
            stroke="#c1d7ff"
            strokeWidth="3"
            fill="none"
          />
          <path
            d="M113 49h33m-33 17h24m-24 17h36m-36 17h23"
            stroke="#77ddcc"
            strokeWidth="5"
            strokeLinecap="round"
          />
          <path
            d="M157 49h21m-29 17h36m-25 17h18m-32 17h27"
            stroke="#fec584"
            strokeWidth="5"
            strokeLinecap="round"
          />
        </>
      );
  }
}

export function Artwork({ kind }: { kind: Kind }) {
  return (
    <svg viewBox="0 0 300 150" aria-hidden className="artwork" style={{ background: formats[kind].tint }}>
      <Sketch kind={kind} />
    </svg>
  );
}
