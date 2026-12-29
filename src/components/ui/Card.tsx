import { HTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

export function Card({
  className,
  lift,
  ...props
}: HTMLAttributes<HTMLDivElement> & { /** Rise a little on hover: for number tiles and shortcuts, not for tables and forms. */ lift?: boolean }) {
  return (
    <div
      className={cn('glass-card rounded-xl2', lift && 'glass-lift', className)}
      {...props}
    />
  );
}

export function CardHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('flex items-center justify-between border-b border-slate-200/70 px-5 py-4', className)}
      {...props}
    />
  );
}

export function CardTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn('text-sm font-semibold text-slate-900', className)} {...props} />;
}

export function CardDescription({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('mt-0.5 text-xs text-slate-500', className)} {...props} />;
}

export function CardBody({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('px-5 py-4', className)} {...props} />;
}
