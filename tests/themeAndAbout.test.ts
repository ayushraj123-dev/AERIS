import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  applyThemeToDocument,
  resolveInitialTheme,
  THEME_STORAGE_KEY,
} from '../src/context/ThemeContext';

const originalWindow = globalThis.window;
const originalDocument = globalThis.document;

function createMockDom(opts: {
  savedTheme?: string | null;
  systemDark?: boolean;
  throwStorage?: boolean;
}) {
  const store = new Map<string, string>();
  if (opts.savedTheme !== undefined && opts.savedTheme !== null) {
    store.set(THEME_STORAGE_KEY, opts.savedTheme);
  }
  const docEl = {
    dataset: {} as Record<string, string>,
    style: { colorScheme: '' },
  };
  (globalThis as unknown as { document: unknown }).document = {
    documentElement: docEl,
  };
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: {
      getItem: (k: string) => {
        if (opts.throwStorage) throw new Error('Storage blocked');
        return store.get(k) ?? null;
      },
      setItem: (k: string, v: string) => {
        if (opts.throwStorage) throw new Error('Storage blocked');
        store.set(k, v);
      },
    },
    matchMedia: (query: string) => ({
      matches: query.includes('dark') ? Boolean(opts.systemDark) : false,
    }),
  };
  return { docEl, store };
}

describe('AERIS Global Light/Dark Theme & About the Developer', () => {
  afterEach(() => {
    (globalThis as unknown as { window: unknown }).window = originalWindow;
    (globalThis as unknown as { document: unknown }).document = originalDocument;
  });

  it('resolves first visit from system preference when no saved preference exists', () => {
    createMockDom({ savedTheme: null, systemDark: false });
    expect(resolveInitialTheme()).toBe('light');

    createMockDom({ savedTheme: null, systemDark: true });
    expect(resolveInitialTheme()).toBe('dark');
  });

  it('gives saved aeris-theme preference priority over system setting', () => {
    createMockDom({ savedTheme: 'light', systemDark: true });
    expect(resolveInitialTheme()).toBe('light');

    createMockDom({ savedTheme: 'dark', systemDark: false });
    expect(resolveInitialTheme()).toBe('dark');
  });

  it('defaults gracefully to light mode when storage is unavailable', () => {
    createMockDom({ throwStorage: true, systemDark: false });
    expect(resolveInitialTheme()).toBe('light');
  });

  it('applies data-theme and colorScheme to document root', () => {
    const { docEl } = createMockDom({});
    applyThemeToDocument('dark');
    expect(docEl.dataset.theme).toBe('dark');
    expect(docEl.style.colorScheme).toBe('dark');

    applyThemeToDocument('light');
    expect(docEl.dataset.theme).toBe('light');
    expect(docEl.style.colorScheme).toBe('light');
  });

  it('initializes theme early in index.html before main bundle to prevent flash', () => {
    const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    const inlineIdx = html.indexOf("localStorage.getItem('aeris-theme')");
    const mainIdx = html.indexOf('/src/main.tsx');
    expect(inlineIdx).toBeGreaterThan(-1);
    expect(mainIdx).toBeGreaterThan(inlineIdx);
    expect(html).toContain('document.documentElement.dataset.theme');
    expect(html).toContain('document.documentElement.style.colorScheme');
  });

  it('renders ThemeToggle in LayoutShell, AuthScreens, LocationOnboarding, and standalone Contact', () => {
    const files = [
      'src/components/LayoutShell.tsx',
      'src/components/auth/AuthScreens.tsx',
      'src/components/LocationOnboarding.tsx',
      'src/App.tsx',
    ];
    for (const f of files) {
      const src = fs.readFileSync(path.resolve(process.cwd(), f), 'utf8');
      expect(src).toContain('<ThemeToggle');
    }
  });

  it('includes complete About the Developer section with safe external links below Contact Us', () => {
    const contactSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/modules/ContactModule.tsx'),
      'utf8'
    );
    const formIdx = contactSrc.indexOf('<form onSubmit={handleSubmit}');
    const aboutIdx = contactSrc.indexOf('ABOUT THE DEVELOPER');
    expect(formIdx).toBeGreaterThan(-1);
    expect(aboutIdx).toBeGreaterThan(formIdx);
    expect(contactSrc).toContain('Built with curiosity. Designed to make an impact.');
    expect(contactSrc).toContain('https://www.linkedin.com/in/ayush-raj-abc123/');
    expect(contactSrc).toContain('https://github.com/ayushraj123-dev');
    expect(contactSrc).toContain('target="_blank"');
    expect(contactSrc).toContain('rel="noopener noreferrer"');
  });
});
