'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS = [
  { href: '/', label: 'Feed', icon: '🏠' },
  { href: '/map', label: 'Map', icon: '🗺️' },
  { href: '/post', label: 'Post', icon: '+' },
  { href: '/search', label: 'Search', icon: '🔍' },
  { href: '/profile/u-me', label: 'You', icon: '👤' },
];

export default function Nav() {
  const path = usePathname();
  const on = (href: string) => (href === '/' ? path === '/' : path.startsWith(href));
  return (
    <>
      <nav className="topnav">
        <div className="inner">
          <Link href="/" className="brand"><span className="dot">💎</span>Gem Drive</Link>
          <div className="navlinks">
            {LINKS.map((l) => (
              <Link key={l.href} href={l.href} className={on(l.href) ? 'on' : ''}>{l.label}</Link>
            ))}
          </div>
          <span className="grow" />
          <Link href="/post" className="btn primary small">+ Post a drive</Link>
        </div>
      </nav>
      <nav className="tabbar">
        {LINKS.map((l) => (
          <Link key={l.href} href={l.href} className={`${on(l.href) ? 'on' : ''} ${l.href === '/post' ? 'post' : ''}`}>
            <span className="ic">{l.icon}</span>{l.label}
          </Link>
        ))}
      </nav>
    </>
  );
}
