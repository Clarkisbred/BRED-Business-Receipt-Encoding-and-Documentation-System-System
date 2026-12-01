import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapLocationPicker } from './MapLocationPicker';

const { loadMapTile } = vi.hoisted(() => ({
  loadMapTile: vi.fn(),
}));

vi.mock('../api/modules', () => ({ loadMapTile }));

describe('MapLocationPicker', () => {
  beforeEach(() => {
    loadMapTile.mockReset().mockResolvedValue('data:image/png;base64,AA==');
  });

  afterEach(() => {
    cleanup();
  });

  it('zooms in and out around the wheel cursor', async () => {
    const onSelect = vi.fn();
    render(<MapLocationPicker latitude="" longitude="" onSelect={onSelect} />);

    const map = screen.getByRole('application', { name: /scroll to zoom around the cursor/i });
    vi.spyOn(map, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 50, 720, 320));
    const selectAtCursor = () => fireEvent.click(map, { clientX: 300, clientY: 130 });

    selectAtCursor();
    const initialSelection = onSelect.mock.calls[0];

    const zoomIn = new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      clientX: 300,
      clientY: 130,
      deltaY: -100,
    });
    map.dispatchEvent(zoomIn);
    expect(zoomIn.defaultPrevented).toBe(true);
    selectAtCursor();
    expect(onSelect.mock.calls[1]).toEqual(initialSelection);
    await waitFor(() => expect(loadMapTile).toHaveBeenCalledWith(6, expect.any(Number), expect.any(Number), expect.any(AbortSignal)));

    fireEvent.wheel(map, { clientX: 300, clientY: 130, deltaY: 100 });
    selectAtCursor();
    expect(onSelect.mock.calls[2]).toEqual(initialSelection);
    await waitFor(() => expect(loadMapTile).toHaveBeenCalledWith(5, expect.any(Number), expect.any(Number), expect.any(AbortSignal)));
  });

  it('accumulates small trackpad wheel deltas before zooming', async () => {
    render(<MapLocationPicker latitude="" longitude="" onSelect={vi.fn()} />);
    const map = screen.getByRole('application', { name: /scroll to zoom around the cursor/i });
    vi.spyOn(map, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 720, 320));
    await waitFor(() => expect(map.querySelectorAll('img').length).toBeGreaterThan(0));
    loadMapTile.mockClear();

    fireEvent.wheel(map, { clientX: 360, clientY: 160, deltaY: -40 });
    expect(loadMapTile).not.toHaveBeenCalled();

    fireEvent.wheel(map, { clientX: 360, clientY: 160, deltaY: -60 });
    await waitFor(() => expect(loadMapTile).toHaveBeenCalledWith(6, expect.any(Number), expect.any(Number), expect.any(AbortSignal)));
  });

  it('moves the rendered tiles during a drag and loads tiles only after release', async () => {
    render(<MapLocationPicker latitude="" longitude="" onSelect={vi.fn()} />);
    const map = screen.getByRole('application', { name: /map picker/i });
    vi.spyOn(map, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 720, 320));
    const mapLayer = map.querySelector('.map-location-picker-layer');
    await waitFor(() => expect(map.querySelectorAll('img').length).toBeGreaterThan(0));
    const firstTileLeft = map.querySelector('img')?.getAttribute('style');
    loadMapTile.mockClear();

    fireEvent.pointerDown(map, { button: 0, clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(map, { clientX: 120, clientY: 110, pointerId: 1 });
    expect(mapLayer).toHaveStyle({ transform: 'translate3d(20px, 10px, 0)' });
    fireEvent.pointerMove(map, { clientX: 130, clientY: 120, pointerId: 1 });
    expect(mapLayer).toHaveStyle({ transform: 'translate3d(30px, 20px, 0)' });
    expect(loadMapTile).not.toHaveBeenCalled();

    fireEvent.pointerUp(map, { clientX: 130, clientY: 120, pointerId: 1 });
    expect(mapLayer).toHaveStyle({ transform: 'none' });
    await waitFor(() => expect(map.querySelector('img')?.getAttribute('style')).not.toBe(firstTileLeft));
    expect(loadMapTile).not.toHaveBeenCalled();
  });
});
