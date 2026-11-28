import React from 'react';
import { cn } from '@/lib/utils';

export function Surface({
  className,
  variant = 'solid',
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & {
  variant?: 'solid' | 'elevated' | 'glass' | 'editorial';
}) {
  const styles: Record<string, string> = {
    solid:
      'bg-white border border-[#D3DCE8] shadow-[0_6px_20px_rgba(14,23,38,0.05)]',
    elevated:
      'bg-white border border-[#D3DCE8] shadow-[0_12px_32px_rgba(14,23,38,0.08)]',
    glass:
      'bg-[#F7FAFD] border border-[#CBD5E1] shadow-[0_10px_28px_rgba(14,23,38,0.07)]',
    editorial: 'bg-[#E2EAF3] border border-[#CBD5E1]',
  };
  return (
    <div
      className={cn(
        'rounded-2xl transition-all duration-200',
        styles[variant],
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

// Preserve Card aliases so existing imports remain seamless
export function Card({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <Surface variant="solid" className={className} {...props}>
      {children}
    </Surface>
  );
}

export function CardHeader({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('px-5 pt-5 pb-3', className)} {...props}>
      {children}
    </div>
  );
}

export function CardTitle({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3
      className={cn(
        'font-[var(--font-display)] text-lg font-bold tracking-tight text-[#0E1726]',
        className
      )}
      {...props}
    >
      {children}
    </h3>
  );
}

export function CardContent({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('px-5 pb-5', className)} {...props}>
      {children}
    </div>
  );
}

export function Badge({
  className,
  variant = 'default',
  children,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & {
  variant?: 'default' | 'mint' | 'cyan' | 'violet' | 'outline' | 'warning' | 'danger';
}) {
  const variants: Record<string, string> = {
    default: 'bg-[#E2EAF3] text-[#334155] border-[#CBD5E1]',
    mint: 'bg-[#DCFCE7] text-[#065F46] border-[#10B981]/40',
    cyan: 'bg-[#E0F2FE] text-[#075985] border-[#0EA5E9]/40',
    violet: 'bg-[#FFEDD5] text-[#9A3412] border-[#F97316]/45',
    outline: 'bg-white text-[#334155] border-[#CBD5E1]',
    warning: 'bg-[#FEF3C7] text-[#92400E] border-[#F59E0B]/45',
    danger: 'bg-[#FFE4E6] text-[#9F1239] border-[#F43F5E]/45',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.06em]',
        variants[variant],
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
}

export function Button({
  className,
  variant = 'primary',
  size = 'md',
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
}) {
  const variants: Record<string, string> = {
    primary:
      'bg-[#1D4ED8] text-white border border-[#1D4ED8] font-semibold hover:bg-[#0284C7] hover:border-[#0284C7] hover:-translate-y-0.5 shadow-[0_6px_16px_rgba(29,78,216,0.2)] active:scale-[0.97] active:translate-y-0 disabled:opacity-45 disabled:hover:translate-y-0',
    secondary:
      'bg-white text-[#0E1726] border border-[#CBD5E1] font-semibold hover:bg-[#F7FAFD] hover:border-[#0284C7] hover:-translate-y-0.5 shadow-[0_2px_8px_rgba(14,23,38,0.04)] active:scale-[0.97] active:translate-y-0 disabled:opacity-45 disabled:hover:translate-y-0',
    ghost:
      'bg-transparent text-[#334155] border border-transparent font-medium hover:bg-[#E2EAF3] hover:text-[#0E1726] active:scale-[0.97] disabled:opacity-45',
    danger:
      'bg-[#FFE4E6] text-[#9F1239] border border-[#F43F5E]/45 font-semibold hover:bg-[#FECDD3] hover:-translate-y-0.5 active:scale-[0.97] active:translate-y-0 disabled:opacity-45',
  };
  const sizes: Record<string, string> = {
    sm: 'h-8 px-3 text-xs rounded-xl',
    md: 'h-10 px-4 text-sm rounded-xl',
    lg: 'h-11 px-5 text-sm rounded-xl',
  };
  return (
    <button
      className={cn(
        'inline-flex items-center justify-center gap-2 transition-all duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] focus-visible:ring-offset-2 focus-visible:ring-offset-white disabled:cursor-not-allowed',
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export function Input({
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'w-full rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm text-[#0E1726] placeholder:text-[#64748B] transition focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20',
        className
      )}
      {...props}
    />
  );
}

export function Select({
  className,
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        'w-full rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm text-[#0E1726] transition focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20',
        className
      )}
      {...props}
    >
      {children}
    </select>
  );
}
