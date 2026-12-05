import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BredThemeProvider, useBredTheme } from './BredTheme';
import type { BredTheme } from '../api/desktop';

const { desktopRequest, loadDesktopTheme } = vi.hoisted(() => ({
  desktopRequest: vi.fn(),
  loadDesktopTheme: vi.fn(),
}));

vi.mock('../api/desktop', () => ({ desktopRequest, loadDesktopTheme }));

const lightTheme: BredTheme = {
  appearance: 'DEFAULT',
  dark: false,
  accent: '#1F5FBF',
  accentDark: '#164687',
  accentSoft: '#E8F0FC',
  background: '#F5F6F8',
  sidebar: '#FFFFFF',
  header: '#FFFFFF',
  surface: '#FFFFFF',
  surfaceMuted: '#F5F6F8',
  text: '#202124',
  muted: '#747B87',
  border: '#E1E3E8',
  success: '#218838',
  warning: '#E6A700',
  danger: '#D62828',
  chart1: '#1F5FBF',
  chart2: '#218838',
  chart3: '#2474C7',
  chart4: '#E6A700',
  chart5: '#D62828',
};

function ThemeLabel() {
  const theme = useBredTheme();
  return <p>{theme.dark ? 'dark' : 'light'}</p>;
}

describe('BredThemeProvider', () => {
  afterEach(() => cleanup());

  beforeEach(() => {
    desktopRequest.mockReset();
    loadDesktopTheme.mockReset().mockResolvedValue(lightTheme);
  });

  it('loads the native theme once and applies pushed theme changes immediately', async () => {
    render(
      <BredThemeProvider>
        <ThemeLabel />
      </BredThemeProvider>,
    );

    await waitFor(() => expect(loadDesktopTheme).toHaveBeenCalledTimes(1));
    expect(desktopRequest).not.toHaveBeenCalled();

    const darkTheme = { ...lightTheme, dark: true, background: '#15171C' };
    act(() => {
      window.dispatchEvent(new CustomEvent('bred-theme-change', { detail: darkTheme }));
    });

    expect(screen.getByText('dark')).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute('data-mode', 'dark');
    expect(document.documentElement.style.getPropertyValue('--page-bg')).toBe('#15171C');
    expect(document.documentElement).toHaveClass('theme-transitioning');
  });
});
