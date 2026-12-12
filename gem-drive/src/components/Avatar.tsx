import type { User } from '@/lib/data/types';

export default function Avatar({ user, size = 32 }: { user: User; size?: number }) {
  const initials = user.name.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();
  return (
    <span className="avatar" style={{ width: size, height: size, background: user.color, fontSize: size * 0.4 }} aria-hidden>
      {initials}
    </span>
  );
}
