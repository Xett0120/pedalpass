import { useState } from 'react';
import { Moon, Sun } from 'lucide-react';

const STORAGE_KEY = 'pedalpass-theme';

export function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark');
  const nextThemeLabel = dark ? 'Switch to light mode' : 'Switch to dark mode';

  function toggleTheme() {
    const theme = dark ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme;
    setDark(!dark);
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // The current page can still switch themes when storage is disabled.
    }
  }

  return (
    <button type="button" className="theme-toggle" onClick={toggleTheme}
      aria-label="Dark mode" aria-pressed={dark} title={nextThemeLabel}>
      <span className="theme-toggle__icons" aria-hidden="true">
        <Moon size={19} className="theme-toggle__moon" />
        <Sun size={19} className="theme-toggle__sun" />
      </span>
    </button>
  );
}
