import { cn } from '@/lib/utils';

const AVATAR_SWATCHES = [
  'bg-[#1D4ED8] text-white',
  'bg-[#0284C7] text-white',
  'bg-[#059669] text-white',
  'bg-[#0E1726] text-white',
  'bg-[#D97706] text-white',
];

function computeInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'AE';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function pickSwatch(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_SWATCHES[hash % AVATAR_SWATCHES.length];
}

export function UserAvatar({
  userId,
  displayName,
  avatarDataUrl,
  size = 'md',
  className,
}: {
  userId: string;
  displayName: string;
  avatarDataUrl?: string | null;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}) {
  const sizeClasses: Record<typeof size, string> = {
    sm: 'h-7 w-7 text-[11px]',
    md: 'h-9 w-9 text-xs',
    lg: 'h-12 w-12 text-sm',
    xl: 'h-16 w-16 text-lg',
  };

  if (avatarDataUrl) {
    return (
      <img
        src={avatarDataUrl}
        alt={`${displayName} avatar`}
        className={cn(
          'rounded-full object-cover border border-[#CBD5E1] shrink-0 bg-[#F7FAFD]',
          sizeClasses[size],
          className
        )}
      />
    );
  }

  return (
    <span
      aria-label={`${displayName} initials avatar`}
      className={cn(
        'inline-flex items-center justify-center rounded-full font-[var(--font-display)] font-bold tracking-tight shrink-0 border border-white shadow-[0_2px_8px_rgba(14,23,38,0.12)]',
        pickSwatch(userId || displayName),
        sizeClasses[size],
        className
      )}
    >
      {computeInitials(displayName)}
    </span>
  );
}
