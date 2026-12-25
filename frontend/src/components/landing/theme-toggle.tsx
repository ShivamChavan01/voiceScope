'use client';

import { Moon, Sun } from 'lucide-react';
import { useLayoutEffect } from 'react';

const storageKey = 'voicescope.landing.theme';

function toggleTheme() {
  const root = document.documentElement;
  const next = root.dataset.landingTheme === 'light' ? 'dark' : 'light';
  root.dataset.landingTheme = next;
  try {
    localStorage.setItem(storageKey, next);
  } catch {
    // The switch still works when the browser blocks storage.
  }
}

export function ThemeToggle() {
  useLayoutEffect(() => {
    try {
      if (localStorage.getItem(storageKey) === 'light') {
        document.documentElement.dataset.landingTheme = 'light';
      }
    } catch {
      // Keep the default theme.
    }
  }, []);

  return (
    <button type="button" className="lp-theme" onClick={toggleTheme}>
      <span className="lp-to-light"><Sun size={18} aria-hidden="true" /><span>Light mode</span></span>
      <span className="lp-to-dark"><Moon size={18} aria-hidden="true" /><span>Dark mode</span></span>
    </button>
  );
}
