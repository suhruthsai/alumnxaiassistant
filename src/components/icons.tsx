/** Small inline icons, so the page loads no icon font or library. */
type Props = { size?: number };
const svg = (size: number, children: React.ReactNode) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

export const BackIcon = ({ size = 24 }: Props) => svg(size, <path d="M20 12H4m7-7-7 7 7 7" />);
export const CloseIcon = ({ size = 24 }: Props) => svg(size, <path d="M6 6l12 12M18 6 6 18" />);
export const NewChatIcon = ({ size = 22 }: Props) => svg(size, <path d="M21 11.5a8.4 8.4 0 0 1-12.2 7.5L3 21l2-5.6A8.5 8.5 0 1 1 21 11.500M12.500 8.500v6m-3-3h6" />);
export const TrashIcon = ({ size = 18 }: Props) => svg(size, <path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5" />);
export const InfoIcon = ({ size = 14 }: Props) => svg(size, <><circle cx="12" cy="12" r="9" /><path d="M12 11v5m0-8.500v.1" /></>);
export const ShieldIcon = ({ size = 14 }: Props) => svg(size, <path d="M12 3l7 3v5.500c0 4.300-2.900 7.700-7 9.500-4.100-1.800-7-5.200-7-9.500V6zm-3 9 2.200 2.200L15.500 10" />);
export const ClipIcon = ({ size = 23 }: Props) => svg(size, <path d="m20.500 11.500-8.700 8.700a5.700 5.700 0 0 1-8-8l9-9a3.800 3.800 0 0 1 5.400 5.400l-9 9a1.900 1.900 0 0 1-2.700-2.700l8.300-8.300" />);
export const FileIcon = ({ size = 26 }: Props) => svg(size, <path d="M14 3H6.500A1.500 1.500 0 0 0 5 4.500v15A1.500 1.500 0 0 0 6.500 21h11a1.500 1.500 0 0 0 1.500-1.500V8zm0 0v5h5M8.500 13h7m-7 3.500h5" />);
export const PersonIcon = ({ size = 22 }: Props) => svg(size, <><circle cx="12" cy="8" r="4" /><path d="M4.500 20.500c.8-4 3.800-6 7.500-6s6.700 2 7.500 6" /></>);
export const CapIcon = ({ size = 18 }: Props) => svg(size, <path d="m2.500 9.500 9.500-5 9.500 5-9.500 5zm4 2.300V17c1.500 1.300 3.300 2 5.500 2s4-.7 5.500-2v-5.200M21.500 9.500v6" />);
export const CalendarIcon = ({ size = 16 }: Props) => svg(size, <path d="M4 6h16v14H4zm0 4.500h16M8 3.500v4m8-4v4" />);
export const ChartIcon = ({ size = 22 }: Props) => svg(size, <path d="M4 4v16h16M8.500 16v-4m4 4V8m4 8v-6" />);
export const SendIcon = ({ size = 22 }: Props) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M2.500 20.500 22 12 2.500 3.500v6.600L15 12 2.500 13.900z" /></svg>
);
export const Ticks = ({ read }: { read: boolean }) => (
  <svg className={read ? "ticks read" : "ticks"} width="17" height="11" viewBox="0 0 17 11" fill="none" stroke="currentColor" strokeWidth="1.500" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={read ? "Read" : "Sent"}>
    <path d="M1 6l3.200 3.500L11 1.500" />{read && <path d="M7.200 8.700 8 9.500 15.500 1.500" />}
  </svg>
);
export const Logo = ({ size = 40 }: Props) => (
  <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
    <circle cx="20" cy="20" r="20" fill="#fff" />
    <path d="M20 8 9.500 31h5.200L20 18.600 25.300 31h5.200z" fill="#5b21b6" />
    <path d="M20 23.500 17 31h6z" fill="#f97316" />
  </svg>
);
