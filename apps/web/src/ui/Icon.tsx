const PATHS = {
  menu: 'M4 7h16M4 12h16M4 17h16', back: 'M14.500 5.500L8 12l6.500 6.500', close: 'M6 6l12 12M18 6L6 18',
  sound: 'M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4.200 4.200 0 010 6M18 6.500a8 8 0 010 11', mute: 'M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5',
  camera: 'M3.500 8.500h3.700l1.600-2.500h6.400l1.600 2.500h3.700v10.500h-17zM12 16.500a3.300 3.300 0 100-6.600 3.300 3.300 0 000 6.600z', flip: 'M7 4v13.500M3.800 14.300L7 17.500l3.200-3.200M17 20V6.500M13.800 9.700L17 6.500l3.200 3.200',
  full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', unfull: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5', focus: 'M12 5C7 5 3.500 9.500 2.500 12c1 2.500 4.500 7 9.500 7s8.500-4.500 9.500-7C20.500 9.500 17 5 12 5zM12 15a3 3 0 100-6 3 3 0 000 6z',
  settings: 'M4 7.500h9M17.500 7.500H20M4 16.500h2.500M11 16.500h9M15.250 9.700a2.200 2.200 0 100-4.400 2.200 2.200 0 000 4.400zM8.750 18.700a2.200 2.200 0 100-4.400 2.200 2.200 0 000 4.400z',
  flag: 'M6 20.500V4M6 4.500c4-2 7 2 12 0v9c-5 2-8-2-12 0', draw: 'M4 9.500h16M4 14.500h16', undo: 'M8.500 5L4 9.500 8.500 14M4.500 9.500H14a5 5 0 010 10H9', reset: 'M19.500 12a7.500 7.500 0 11-2.400-5.500M19.500 4v4h-4',
  first: 'M17.500 6L11 12l6.500 6M7 6v12', prev: 'M14.500 6L8 12l6.500 6', next: 'M9.500 6L16 12l-6.500 6', last: 'M6.500 6L13 12l-6.500 6M17 6v12',
  copy: 'M9 9h10.500v10.500H9zM15 9V4.500H4.500V15H9', check: 'M5 12.500l4.500 4.500L19 7.500', share: 'M12 15V4M8 7.500L12 3.500l4 4M5.500 12v8h13v-8', list: 'M8.500 6.500H20M8.500 12H20M8.500 17.500H20M4 6.500h.5M4 12h.5M4 17.500h.5',
  panelHide: 'M4 5h16v14H4zM15 5v14M8 9.500l2.500 2.500L8 14.500', panelShow: 'M4 5h16v14H4zM15 5v14M11 9.500L8.500 12l2.500 2.500', download: 'M12 4v11M8 11.500l4 4 4-4M5 20h14', more: 'M6 12h.01M12 12h.01M18 12h.01',
} as const;
export type IconName = keyof typeof PATHS;
export const Icon = ({ name, size = 20 }: { name: IconName; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name === 'more' ? 2.6 : 1.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false"><path d={PATHS[name]} /></svg>
);
