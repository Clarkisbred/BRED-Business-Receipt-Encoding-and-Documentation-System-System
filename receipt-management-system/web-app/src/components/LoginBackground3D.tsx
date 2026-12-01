import { useEffect, useRef } from 'react';

type Point3D = [number, number, number];
type Face = [Point3D, Point3D, Point3D];

function createMeshes(): Face[][] {
  const phi = (1 + Math.sqrt(5)) / 2;
  const scale = 180 / Math.sqrt(1 + phi * phi);
  const b = scale * phi;
  const points: Point3D[] = [
    [-scale, b, 0], [scale, b, 0], [-scale, -b, 0], [scale, -b, 0],
    [0, -scale, b], [0, scale, b], [0, -scale, -b], [0, scale, -b],
    [b, 0, -scale], [b, 0, scale], [-b, 0, -scale], [-b, 0, scale],
  ];
  const indices: Array<[number, number, number]> = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];
  const solid: Face[] = indices.map(([a, c, d]) => {
    const first = points[a];
    const second = points[c];
    const third = points[d];
    if (!first || !second || !third) throw new Error('The sign-in background mesh is invalid.');
    return [first, second, third];
  });
  const rings: Face[][] = [];
  const ringSpecs: Array<[number, number, number, number]> = [
    [-260, -120, -100, 90],
    [280, 140, -120, 110],
  ];
  for (const [ox, oy, oz, radius] of ringSpecs) {
    for (let index = 0; index < 8; index += 1) {
      const next = (index + 1) % 8;
      const currentAngle = angleFor(index);
      const nextAngle = angleFor(next);
      const outerCurrent: Point3D = [
        ox + Math.cos(currentAngle) * radius,
        oy + Math.sin(currentAngle) * radius,
        oz - 20,
      ];
      const outerNext: Point3D = [
        ox + Math.cos(nextAngle) * radius,
        oy + Math.sin(nextAngle) * radius,
        oz - 20,
      ];
      const innerCurrent: Point3D = [
        ox + Math.cos(currentAngle) * radius * 0.7,
        oy + Math.sin(currentAngle) * radius * 0.7,
        oz + 20,
      ];
      const innerNext: Point3D = [
        ox + Math.cos(nextAngle) * radius * 0.7,
        oy + Math.sin(nextAngle) * radius * 0.7,
        oz + 20,
      ];
      rings.push([
        [outerCurrent, outerNext, innerNext],
        [outerCurrent, innerNext, innerCurrent],
      ]);
    }
  }
  return [solid, ...rings];
}

function angleFor(index: number): number {
  return (2 * Math.PI * index) / 8;
}

const meshes = createMeshes();

interface Ripple {
  x: number;
  y: number;
  radius: number;
  alpha: number;
}

export function LoginBackground3D() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    const layer = canvas?.parentElement;
    if (!canvas || !context || !layer) return;

    let frame = 0;
    let width = 0;
    let height = 0;
    let rotationX = 0.25;
    let rotationY = -0.35;
    let targetX = rotationX;
    let targetY = rotationY;
    let velocityX = 0;
    let velocityY = 0;
    let offsetX = 0;
    let offsetY = 0;
    let lastPointer: { x: number; y: number } | null = null;
    const ripples: Ripple[] = [];
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const resize = () => {
      const bounds = layer.getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      width = bounds.width;
      height = bounds.height;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };

    const pointerPosition = (event: PointerEvent) => {
      const bounds = layer.getBoundingClientRect();
      return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    };

    const onPointerDown = (event: PointerEvent) => {
      const position = pointerPosition(event);
      lastPointer = position;
      ripples.push({ ...position, radius: 0, alpha: 0.55 });
      layer.setPointerCapture(event.pointerId);
      if (reducedMotion) draw();
    };

    const onPointerMove = (event: PointerEvent) => {
      const position = pointerPosition(event);
      offsetX = width ? ((position.x - width / 2) / (width / 2)) * 0.15 : 0;
      offsetY = height ? ((position.y - height / 2) / (height / 2)) * 0.15 : 0;
      if (lastPointer) {
        const dx = position.x - lastPointer.x;
        const dy = position.y - lastPointer.y;
        velocityY = dx * 0.008;
        velocityX = -dy * 0.008;
        targetY += velocityY;
        targetX += velocityX;
        lastPointer = position;
      }
      if (reducedMotion) draw();
    };

    const stopDrag = () => { lastPointer = null; };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(layer);
    resize();
    layer.addEventListener('pointerdown', onPointerDown);
    layer.addEventListener('pointermove', onPointerMove);
    layer.addEventListener('pointerup', stopDrag);
    layer.addEventListener('pointercancel', stopDrag);

    const draw = () => {
      if (!width || !height) return;
      const style = getComputedStyle(document.documentElement);
      const accent = style.getPropertyValue('--accent').trim() || '#1f5fbf';
      const dark = document.documentElement.dataset.mode === 'dark';
      const parsedAccent = accent.match(/[a-f\d]{2}/gi)?.map((part) => parseInt(part, 16));
      const red = parsedAccent?.[0];
      const green = parsedAccent?.[1];
      const blue = parsedAccent?.[2];
      const rgb: [number, number, number] = red !== undefined && green !== undefined && blue !== undefined
        ? [red, green, blue]
        : [31, 95, 191];
      context.clearRect(0, 0, width, height);
      const gradient = context.createLinearGradient(0, 0, width, height);
      gradient.addColorStop(0, dark ? '#12141a' : '#f2f5fa');
      gradient.addColorStop(1, dark ? '#080a0e' : '#dce2ee');
      context.fillStyle = gradient;
      context.fillRect(0, 0, width, height);
      const glow = context.createRadialGradient(
        width / 2 + offsetX * 150, height / 2 + offsetY * 150, 0,
        width / 2 + offsetX * 150, height / 2 + offsetY * 150, Math.max(width, height) * 0.45,
      );
      glow.addColorStop(0, `rgba(${rgb.join(',')},${dark ? 0.16 : 0.1})`);
      glow.addColorStop(1, `rgba(${rgb.join(',')},0)`);
      context.fillStyle = glow;
      context.fillRect(0, 0, width, height);

      targetY += velocityY;
      targetX += velocityX;
      velocityX *= 0.94;
      velocityY *= 0.94;
      rotationX += (targetX + offsetY - rotationX) * 0.08;
      rotationY += (targetY + offsetX - rotationY) * 0.08;
      if (!reducedMotion) targetY += 0.002;

      const cosX = Math.cos(rotationX);
      const sinX = Math.sin(rotationX);
      const cosY = Math.cos(rotationY);
      const sinY = Math.sin(rotationY);
      const polygons: Array<{ path: Path2D; depth: number; light: number }> = [];
      for (const mesh of meshes) {
        for (const face of mesh) {
          const transform = ([x, y, z]: Point3D) => {
            const rotatedX = x * cosY + z * sinY;
            const rotatedZ = -x * sinY + z * cosY;
            return {
              x: rotatedX,
              y: y * cosX - rotatedZ * sinX,
              z: y * sinX + rotatedZ * cosX + 580,
            };
          };
          const transformed = [transform(face[0]), transform(face[1]), transform(face[2])] as const;
          if (transformed.some((point) => point.z <= 20)) continue;
          const a = transformed[0];
          const b = transformed[1];
          const c = transformed[2];
          const ax = b.x - a.x;
          const ay = b.y - a.y;
          const az = b.z - a.z;
          const bx = c.x - a.x;
          const by = c.y - a.y;
          const bz = c.z - a.z;
          let nx = ay * bz - az * by;
          let ny = az * bx - ax * bz;
          let nz = ax * by - ay * bx;
          const length = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
          nx /= length;
          ny /= length;
          nz /= length;
          if (nz >= 0) continue;
          const light = Math.max(0.1, -(nx * 0.577 + ny * -0.577 + nz * 0.577));
          const path = new Path2D();
          transformed.forEach((point, index) => {
            const px = (point.x * 650) / point.z + width / 2;
            const py = (point.y * 650) / point.z + height / 2;
            if (index === 0) path.moveTo(px, py);
            else path.lineTo(px, py);
          });
          path.closePath();
          polygons.push({ path, depth: (a.z + b.z + c.z) / 3, light });
        }
      }
      polygons.sort((first, second) => second.depth - first.depth);
      for (const polygon of polygons) {
        const brightness = Math.min(1, polygon.light * 1.25) * 0.4;
        const base: [number, number, number] = dark ? [40, 50, 70] : [210, 220, 240];
        const channels = [
          Math.min(255, Math.round(rgb[0] * brightness + base[0] * 0.6)),
          Math.min(255, Math.round(rgb[1] * brightness + base[1] * 0.6)),
          Math.min(255, Math.round(rgb[2] * brightness + base[2] * 0.6)),
        ];
        context.fillStyle = `rgba(${channels.join(',')},${dark ? 0.28 : 0.18})`;
        context.fill(polygon.path);
        context.strokeStyle = `rgba(255,255,255,${dark ? 0.12 : 0.2})`;
        context.lineWidth = 1;
        context.stroke(polygon.path);
      }

      for (let index = ripples.length - 1; index >= 0; index -= 1) {
        const ripple = ripples[index];
        if (!ripple) continue;
        context.beginPath();
        context.arc(ripple.x, ripple.y, ripple.radius, 0, Math.PI * 2);
        context.strokeStyle = `rgba(${rgb.join(',')},${ripple.alpha})`;
        context.lineWidth = 2;
        context.stroke();
        ripple.radius += 12;
        ripple.alpha *= 0.93;
        if (ripple.alpha <= 0.02 || ripple.radius >= 380) ripples.splice(index, 1);
      }
      if (!reducedMotion) frame = requestAnimationFrame(draw);
    };

    draw();
    return () => {
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      layer.removeEventListener('pointerdown', onPointerDown);
      layer.removeEventListener('pointermove', onPointerMove);
      layer.removeEventListener('pointerup', stopDrag);
      layer.removeEventListener('pointercancel', stopDrag);
    };
  }, []);

  return (
    <div className="login-background" aria-hidden="true">
      <canvas ref={canvasRef} />
    </div>
  );
}
