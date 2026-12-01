import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import { MapPin, Minus, Plus } from 'lucide-react';
import { loadMapTile } from '../api/modules';

const TILE_SIZE = 256;
const MAX_LATITUDE = 85.05112878;
const MIN_ZOOM = 2;
const MAX_ZOOM = 19;
const WHEEL_ZOOM_DELTA = 100;
const MAX_CACHED_TILES = 96;
const PHILIPPINES_CENTER = { latitude: 12.8797, longitude: 121.774 };

interface MapLocationPickerProps {
  latitude: string;
  longitude: string;
  onSelect: (latitude: string, longitude: string) => void;
}

interface MapView {
  latitude: number;
  longitude: number;
  zoom: number;
}

interface MapSize {
  width: number;
  height: number;
}

interface MapPoint {
  x: number;
  y: number;
}

interface MapTile {
  key: string;
  zoom: number;
  x: number;
  y: number;
  left: number;
  top: number;
}

interface DragState {
  active: boolean;
  moved: boolean;
  pointerX: number;
  pointerY: number;
  center: MapPoint;
  zoom: number;
}

function toWorldPoint(latitude: number, longitude: number, zoom: number): MapPoint {
  const scale = TILE_SIZE * 2 ** zoom;
  const clampedLatitude = Math.max(-MAX_LATITUDE, Math.min(MAX_LATITUDE, latitude));
  const sinLatitude = Math.sin((clampedLatitude * Math.PI) / 180);
  return {
    x: ((longitude + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + sinLatitude) / (1 - sinLatitude)) / (4 * Math.PI)) * scale,
  };
}

function fromWorldPoint(point: MapPoint, zoom: number): { latitude: number; longitude: number } {
  const scale = TILE_SIZE * 2 ** zoom;
  const longitude = (point.x / scale) * 360 - 180;
  const mercator = Math.PI * (1 - (2 * point.y) / scale);
  const latitude = (Math.atan(Math.sinh(mercator)) * 180) / Math.PI;
  return {
    latitude: Math.max(-MAX_LATITUDE, Math.min(MAX_LATITUDE, latitude)),
    longitude: ((longitude + 540) % 360) - 180,
  };
}

function validCoordinate(value: string, minimum: number, maximum: number): number | null {
  if (!value.trim()) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= minimum && number <= maximum ? number : null;
}

export function MapLocationPicker({ latitude, longitude, onSelect }: MapLocationPickerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapLayerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const wheelDeltaRef = useRef({ deltaY: 0, lastAt: 0 });
  const tileCacheRef = useRef<Record<string, string>>({});
  const selectedLatitude = validCoordinate(latitude, -90, 90);
  const selectedLongitude = validCoordinate(longitude, -180, 180);
  const initialCenter = selectedLatitude !== null && selectedLongitude !== null
    ? { latitude: selectedLatitude, longitude: selectedLongitude }
    : PHILIPPINES_CENTER;
  const [view, setView] = useState<MapView>({
    ...initialCenter,
    zoom: selectedLatitude !== null && selectedLongitude !== null ? 13 : 5,
  });
  const [size, setSize] = useState<MapSize>({ width: 720, height: 320 });
  const [tileData, setTileData] = useState<Record<string, string>>({});
  const [tileError, setTileError] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const updateSize = () => {
      const bounds = container.getBoundingClientRect();
      if (bounds.width > 0 && bounds.height > 0) {
        setSize({ width: bounds.width, height: bounds.height });
      }
    };

    updateSize();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateSize);
      return () => window.removeEventListener('resize', updateSize);
    }

    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => container.removeEventListener('wheel', handleWheel);
  }, []);

  const center = toWorldPoint(view.latitude, view.longitude, view.zoom);
  const topLeft = { x: center.x - size.width / 2, y: center.y - size.height / 2 };
  const tileCount = 2 ** view.zoom;
  const firstTileX = Math.floor(topLeft.x / TILE_SIZE);
  const lastTileX = Math.floor((topLeft.x + size.width) / TILE_SIZE);
  const firstTileY = Math.max(0, Math.floor(topLeft.y / TILE_SIZE));
  const lastTileY = Math.min(tileCount - 1, Math.floor((topLeft.y + size.height) / TILE_SIZE));
  const tiles = useMemo(() => {
    const visible: MapTile[] = [];
    for (let tileY = firstTileY; tileY <= lastTileY; tileY += 1) {
      for (let tileX = firstTileX; tileX <= lastTileX; tileX += 1) {
        const wrappedX = ((tileX % tileCount) + tileCount) % tileCount;
        visible.push({
          key: `${view.zoom}/${wrappedX}/${tileY}/${tileX}`,
          zoom: view.zoom,
          x: wrappedX,
          y: tileY,
          left: tileX * TILE_SIZE - topLeft.x,
          top: tileY * TILE_SIZE - topLeft.y,
        });
      }
    }
    return visible;
  }, [firstTileX, firstTileY, lastTileX, lastTileY, tileCount, topLeft.x, topLeft.y, view.zoom]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setTileError(false);
    const visibleTileKeys = new Set(tiles.map((tile) => tile.key));
    const missingTiles = tiles.filter((tile) => !tileCacheRef.current[tile.key]);

    void Promise.all(missingTiles.map(async (tile) => {
      try {
        const dataUrl = await loadMapTile(tile.zoom, tile.x, tile.y, controller.signal);
        if (active) {
          tileCacheRef.current[tile.key] = dataUrl;
          setTileData((current) => {
            const next = { ...current, [tile.key]: dataUrl };
            let remaining = Object.keys(next).length;
            for (const key of Object.keys(next)) {
              if (remaining <= MAX_CACHED_TILES) break;
              if (!visibleTileKeys.has(key)) {
                delete next[key];
                delete tileCacheRef.current[key];
                remaining -= 1;
              }
            }
            return next;
          });
        }
      } catch {
        if (active) setTileError(true);
      }
    }));

    return () => {
      active = false;
      controller.abort();
    };
  }, [tiles]);

  const selectedPoint = selectedLatitude !== null && selectedLongitude !== null
    ? toWorldPoint(selectedLatitude, selectedLongitude, view.zoom)
    : null;
  const selectedPosition = selectedPoint
    ? { left: selectedPoint.x - topLeft.x, top: selectedPoint.y - topLeft.y }
    : null;

  function chooseAt(clientX: number, clientY: number) {
    const bounds = containerRef.current?.getBoundingClientRect();
    if (!bounds) return;
    const selected = fromWorldPoint({
      x: topLeft.x + clientX - bounds.left,
      y: topLeft.y + clientY - bounds.top,
    }, view.zoom);
    onSelect(selected.latitude.toFixed(7), selected.longitude.toFixed(7));
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    dragRef.current = {
      active: true,
      moved: false,
      pointerX: event.clientX,
      pointerY: event.clientY,
      center: toWorldPoint(view.latitude, view.longitude, view.zoom),
      zoom: view.zoom,
    };
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag?.active) return;
    const deltaX = event.clientX - drag.pointerX;
    const deltaY = event.clientY - drag.pointerY;
    if (Math.abs(deltaX) > 4 || Math.abs(deltaY) > 4) drag.moved = true;
    if (!drag.moved) return;
    if (mapLayerRef.current) {
      mapLayerRef.current.style.transform = `translate3d(${deltaX}px, ${deltaY}px, 0)`;
    }
  }

  function handlePointerUp(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag?.active) return;
    drag.active = false;
    if (!drag.moved) return;

    const deltaX = event.clientX - drag.pointerX;
    const deltaY = event.clientY - drag.pointerY;
    if (mapLayerRef.current) mapLayerRef.current.style.transform = '';
    setView(() => ({
      ...fromWorldPoint({ x: drag.center.x - deltaX, y: drag.center.y - deltaY }, drag.zoom),
      zoom: drag.zoom,
    }));
  }

  function handlePointerCancel(event: PointerEvent<HTMLDivElement>) {
    handlePointerUp(event);
    dragRef.current = null;
  }

  function handleMapClick(event: MouseEvent<HTMLDivElement>) {
    if (dragRef.current?.moved) {
      dragRef.current = null;
      return;
    }
    chooseAt(event.clientX, event.clientY);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const pan = { x: 0, y: 0 };
    if (event.key === 'ArrowLeft') pan.x = -48;
    else if (event.key === 'ArrowRight') pan.x = 48;
    else if (event.key === 'ArrowUp') pan.y = -48;
    else if (event.key === 'ArrowDown') pan.y = 48;
    else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(view.latitude.toFixed(7), view.longitude.toFixed(7));
      return;
    } else return;

    event.preventDefault();
    const worldCenter = toWorldPoint(view.latitude, view.longitude, view.zoom);
    setView((current) => ({
      ...fromWorldPoint({ x: worldCenter.x + pan.x, y: worldCenter.y + pan.y }, current.zoom),
      zoom: current.zoom,
    }));
  }

  function changeZoom(amount: number) {
    setView((current) => ({ ...current, zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, current.zoom + amount)) }));
  }

  function handleWheel(event: WheelEvent) {
    event.preventDefault();
    const bounds = containerRef.current?.getBoundingClientRect();
    if (!bounds) return;

    const deltaScale = event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? bounds.height : 1;
    const deltaY = event.deltaY * deltaScale;
    const now = Date.now();
    const previous = wheelDeltaRef.current;
    const accumulated = now - previous.lastAt > 250 ? deltaY : previous.deltaY + deltaY;
    const steps = Math.floor(Math.abs(accumulated) / WHEEL_ZOOM_DELTA);
    const direction = Math.sign(accumulated);
    wheelDeltaRef.current = {
      deltaY: accumulated - direction * steps * WHEEL_ZOOM_DELTA,
      lastAt: now,
    };
    if (steps === 0) return;

    const amount = -direction * Math.min(steps, 3);
    const offsetX = event.clientX - bounds.left - bounds.width / 2;
    const offsetY = event.clientY - bounds.top - bounds.height / 2;
    setView((current) => {
      const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, current.zoom + amount));
      if (zoom === current.zoom) return current;

      const scale = 2 ** (zoom - current.zoom);
      const center = toWorldPoint(current.latitude, current.longitude, current.zoom);
      return {
        ...fromWorldPoint({
          x: center.x * scale + offsetX * (scale - 1),
          y: center.y * scale + offsetY * (scale - 1),
        }, zoom),
        zoom,
      };
    });
  }

  return (
    <section className="map-location-picker" aria-label="Choose a location on the map">
      <div
        ref={containerRef}
        className="map-location-picker-canvas"
        role="application"
        aria-label="Map picker. Click to place a marker, drag to move the map, scroll to zoom around the cursor, use arrow keys to pan, and press Enter to select the center."
        tabIndex={0}
        onClick={handleMapClick}
        onKeyDown={handleKeyDown}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
      >
        <div ref={mapLayerRef} className="map-location-picker-layer">
          {tiles.map((tile) => (
            tileData[tile.key] && (
              <img
                key={tile.key}
                className="map-location-picker-tile"
                src={tileData[tile.key]}
                alt=""
                draggable={false}
                style={{ left: tile.left, top: tile.top }}
              />
            )
          ))}
          {selectedPosition
            && selectedPosition.left >= 0 && selectedPosition.left <= size.width
            && selectedPosition.top >= 0 && selectedPosition.top <= size.height && (
            <MapPin
              className="map-location-picker-marker"
              aria-hidden="true"
              size={32}
              style={{ left: selectedPosition.left, top: selectedPosition.top }}
            />
          )}
        </div>
        {tileError && (
          <span className="map-location-picker-error" role="status">
            Map tiles are unavailable. Check your connection and try again.
          </span>
        )}
        <div className="map-location-picker-zoom" role="group" aria-label="Map zoom">
          <button
            type="button"
            aria-label="Zoom in"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              changeZoom(1);
            }}
          >
            <Plus aria-hidden="true" size={17} />
          </button>
          <button
            type="button"
            aria-label="Zoom out"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              changeZoom(-1);
            }}
          >
            <Minus aria-hidden="true" size={17} />
          </button>
        </div>
        <span className="map-location-picker-attribution">© OpenStreetMap contributors</span>
      </div>
      <p className="map-location-picker-coordinates" aria-live="polite">
        {selectedLatitude !== null && selectedLongitude !== null
          ? `Selected: ${selectedLatitude.toFixed(7)}, ${selectedLongitude.toFixed(7)}`
          : 'Click the map to place a marker. Drag to move the map.'}
      </p>
    </section>
  );
}
