import { useLayoutEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import './side-nav.css';

export interface SideNavItem {
  href: string;
  label: ReactNode;
  tag?: string | number;
}
export interface SideNavGroup {
  title: string;
  items: SideNavItem[];
}

export function SideNav({
  groups,
  current,
  onNavigate,
  label = 'Sections',
}: {
  groups: SideNavGroup[];
  current: string;
  onNavigate?: (href: string, event: MouseEvent<HTMLAnchorElement>) => void;
  label?: string;
}) {
  const nav = useRef<HTMLElement>(null);
  const first = useRef(true);

  useLayoutEffect(() => {
    const element = nav.current;
    if (!element) return;
    const place = (animate: boolean) => {
      const chosen = element.querySelector<HTMLAnchorElement>('a[aria-current]');
      if (!chosen) return;
      element.toggleAttribute('data-still', !animate);
      element.style.setProperty('--dh-sidenav-top', chosen.offsetTop + 'px');
      element.setAttribute('data-ready', '');
    };
    place(!first.current);
    first.current = false;
    const watcher = new ResizeObserver(() => place(false));
    watcher.observe(element);
    return () => watcher.disconnect();
  }, [current]);

  return (
    <nav className="dh-sidenav" aria-label={label} ref={nav}>
      {groups.map((group) => (
        <div key={group.title} style={{ display: 'contents' }}>
          <p>{group.title}</p>
          {group.items.map((item) => (
            <a
              key={item.href}
              href={item.href}
              aria-current={item.href === current ? 'page' : undefined}
              onClick={(event) => onNavigate?.(item.href, event)}
            >
              {item.label}
              {item.tag !== undefined && item.tag !== '' && <b>{item.tag}</b>}
            </a>
          ))}
        </div>
      ))}
    </nav>
  );
}
