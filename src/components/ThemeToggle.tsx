import { Moon, Sun } from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import { cn } from '@/lib/utils';

export function ThemeToggle({ className }: { className?: string }) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';
  const nextLabel = isDark ? 'Switch to light mode' : 'Switch to dark mode';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={nextLabel}
      aria-pressed={isDark}
      title={nextLabel}
      className={cn(
        'inline-flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--aeris-border)] bg-[var(--aeris-surface-elevated)] text-[var(--aeris-text)] transition-colors duration-200 hover:border-[var(--aeris-sky)] hover:text-[var(--aeris-sky)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--aeris-focus-ring)] cursor-pointer',
        className
      )}
    >
      {isDark ? (
        <Sun className="h-4 w-4 text-[#FBBF24]" aria-hidden="true" />
      ) : (
        <Moon className="h-4 w-4 text-[#334155]" aria-hidden="true" />
      )}
    </button>
  );
}
