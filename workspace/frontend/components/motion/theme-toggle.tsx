'use client';

import { Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useCallback, type ComponentPropsWithoutRef } from 'react';
import { cn } from '@/lib/utils';

export function useThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const toggleTheme = useCallback(() => {
    setTheme((theme) => {
      const currentTheme = theme === 'system' ? resolvedTheme : theme;
      return currentTheme === 'light' ? 'dark' : 'light';
    });
  }, [resolvedTheme, setTheme]);

  return { resolvedTheme, toggleTheme };
}

interface ThemeToggleProps extends Omit<ComponentPropsWithoutRef<'button'>, 'children'> {
  iconClassName?: string;
}

export function ThemeToggle({ className, iconClassName, onClick, ...props }: ThemeToggleProps) {
  const { toggleTheme } = useThemeToggle();

  return (
    <button
      {...props}
      type="button"
      aria-label="Toggle light / dark theme"
      className={cn('flex items-center justify-center', className)}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) toggleTheme();
      }}
    >
      <Moon aria-hidden="true" className={cn('dark:hidden', iconClassName)} />
      <Sun aria-hidden="true" className={cn('hidden dark:block', iconClassName)} />
    </button>
  );
}
