import type { ReactNode } from "react";

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg className="icon-svg" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

export const Plus = () => <Icon><path d="M10 4v12M4 10h12" /></Icon>;
export const Close = () => <Icon><path d="m5 5 10 10M15 5 5 15" /></Icon>;
export const Menu = () => <Icon><path d="M3 6h14M3 10h14M3 14h14" /></Icon>;
export const Trash = () => <Icon><path d="M4 6h12M8 6V4h4v2M6 6l.7 10h6.6L14 6" /></Icon>;
export const Clip = () => <Icon><path d="M15.7 9.6 10 15.3a3.7 3.7 0 0 1-5.2-5.2l6.3-6.3a2.5 2.5 0 0 1 3.5 3.5l-6.2 6.2a1.25 1.25 0 0 1-1.75-1.75l5.6-5.6" /></Icon>;
export const Up = () => <Icon><path d="M10 16V4.5M4.8 9.7 10 4.5l5.2 5.2" /></Icon>;
export const Back = () => <Icon><path d="m11 5-5 5 5 5M6 10h9" /></Icon>;
export const Folder = () => <Icon><path d="M3 6.5V15h14V7.5H9.8L8.2 5H3z" /></Icon>;
export const File = () => <Icon><path d="M5 3h6l4 4v10H5zM11 3v4h4" /></Icon>;
export const Terminal = () => <Icon><path d="m4 6 4 4-4 4M10 14h6" /></Icon>;
export const Globe = () => <Icon><circle cx="10" cy="10" r="7" /><path d="M3 10h14M10 3c2.4 2.2 3.4 4.5 3.4 7S12.4 14.8 10 17c-2.4-2.2-3.4-4.5-3.4-7S7.6 5.2 10 3z" /></Icon>;
export const Screen = () => <Icon><path d="M3 4.5h14v9H3zM7.5 16.5h5M10 13.5v3" /></Icon>;
export const Phone = () => <Icon><path d="M6.5 2.5h7v15h-7zM9 15h2" /></Icon>;
export const Keyboard = () => <Icon><path d="M2.5 5.5h15v9h-15zM5.5 8.4h.01M8.5 8.4h.01M11.5 8.4h.01M14.5 8.4h.01M6.5 11.6h7" /></Icon>;
export const Bigger = () => <Icon><path d="M11.5 3.5h5v5M8.5 16.5h-5v-5M16 4l-5 5M4 16l5-5" /></Icon>;
export const Reload = () => <Icon><path d="M15.6 7.2A6.2 6.2 0 1 0 16.2 10M16 3.6v3.8h-3.8" /></Icon>;
export const Slash = () => <Icon><path d="M12.5 4 7.5 16" /></Icon>;
export const Book = () => <Icon><path d="M4 4.5h4.5A1.5 1.5 0 0 1 10 6v10a1.5 1.5 0 0 0-1.5-1.5H4zM16 4.5h-4.5A1.5 1.5 0 0 0 10 6v10a1.5 1.5 0 0 1 1.5-1.5H16z" /></Icon>;
export const Link = () => <Icon><path d="M8.5 11.5a3 3 0 0 0 4.2 0l2.5-2.5A3 3 0 0 0 11 4.8l-.8.8M11.5 8.5a3 3 0 0 0-4.2 0L4.8 11A3 3 0 0 0 9 15.2l.8-.8" /></Icon>;
export const Dot = () => <Icon><circle cx="10" cy="10" r="2.5" /></Icon>;
export const Layers = () => <Icon><path d="M10 3.2 3 6.8l7 3.6 7-3.6zM3.4 10.4 10 13.8l6.6-3.4M3.4 13.6 10 17l6.6-3.4" /></Icon>;
export const Star = () => <Icon><path d="m10 3 2.1 4.4 4.9.7-3.5 3.4.8 4.8L10 14l-4.3 2.3.8-4.8L3 8.1l4.9-.7z" /></Icon>;
export const Sun = () => <Icon><circle cx="10" cy="10" r="3.2" /><path d="M10 2.5v1.7M10 15.8v1.7M2.5 10h1.7M15.8 10h1.7M4.7 4.7l1.2 1.2M14.1 14.1l1.2 1.2M4.7 15.3l1.2-1.2M14.1 5.9l1.2-1.2" /></Icon>;

export const Chevron = () => (
  <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m2.5 4.5 3.5 3.5 3.5-3.5" />
  </svg>
);
