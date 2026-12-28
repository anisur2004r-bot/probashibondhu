import React, { useEffect, useRef } from 'react';
import { createBlobFieldCanvas } from '../utils/blobField';

export interface BlobShift {
  x: number;
  y: number;
}

interface InkMetaballCanvasProps {
  /** Frame layout scale & offset in CSS pixels */
  scale: number;
  offsetX: number;
  offsetY: number;
  /** Portrait mobile mode adjusts corner blob sizes cleanly */
  isPortrait: boolean;
  /** Ref holding animated offsets [topLeft, bottomLeft, bottomRight] in frame px */
  blobShiftsRef: React.MutableRefObject<[BlobShift, BlobShift, BlobShift]>;
  /** Reduced motion: render crisp static corner bays without cursor trail */
  reducedMotion: boolean;
  /** Called if WebGL2 cannot initialize so parent falls back cleanly */
  onFallback?: () => void;
}

interface TrailPoint {
  x: number;
  y: number;
  born: number;
  weight: number;
}

const FRAME_W = 1440;
const FRAME_H = 968;
const MAX_POINTS = 420;
const FBO_DIV = 6; // Smooth liquid low-res field + very fast GPU fillrate
const BASE_STAMP_CSS_R = 115;
const MIN_STEP_CSS_PX = 20;
const GROW_S = 0.18;
const HOLD_S = 5.2;
const SHRINK_S = 1.8;
const LIFE_S = HOLD_S + SHRINK_S;

function buildRevealCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = FRAME_W;
  c.height = FRAME_H;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  ctx.clearRect(0, 0, FRAME_W, FRAME_H);
  ctx.fillStyle = '#E8E5D9';
  ctx.textBaseline = 'top';

  // Positioned in the open sand band below the hero subtitle so cursor ink reveals it cleanly
  const x = 136;
  const y = 595;

  ctx.font = '500 13px "Fira Mono", ui-monospace, monospace';
  ctx.globalAlpha = 0.78;
  ctx.fillText('DIASPORA DISPATCH  ·  EST. GLOBAL', x, y);

  ctx.globalAlpha = 1;
  ctx.font = '500 36px "Rubik", system-ui, sans-serif';
  ctx.fillText('One Nation: Across 64+ Countries.', x, y + 26);

  ctx.globalAlpha = 0.4;
  ctx.fillRect(x, y + 76, 260, 1.5);

  ctx.globalAlpha = 0.92;
  ctx.font = '400 15px "Fira Mono", ui-monospace, monospace';
  ctx.fillText('From Dhaka and Sylhet to London, Toronto,', x, y + 92);
  ctx.fillText('Dubai, Kuala Lumpur & Sydney — verified', x, y + 116);
  ctx.fillText('Bangladeshis finding home without noisy feeds.', x, y + 140);

  return c;
}

const VERT_SRC = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2( 3.0, -1.0),
  vec2(-1.0,  3.0)
);
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const STAMP_VERT = `#version 300 es
precision mediump float;
in vec2 aPos;
in float aWeight;
uniform vec2 uViewport;
uniform float uRadius;
out float vWeight;
void main() {
  vec2 ndc = (aPos / uViewport) * 2.0 - 1.0;
  ndc.y = -ndc.y;
  gl_Position = vec4(ndc, 0.0, 1.0);
  gl_PointSize = uRadius * 2.0;
  vWeight = aWeight;
}`;

const STAMP_FRAG = `#version 300 es
precision mediump float;
in float vWeight;
out vec4 fragColor;
void main() {
  vec2 d = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(d, d);
  if (r2 > 1.0) discard;
  float falloff = exp(-r2 * 1.4) * (1.0 - r2 * 0.85);
  fragColor = vec4(falloff * vWeight, 0.0, 0.0, 1.0);
}`;

const COMP_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uBlobs;
uniform sampler2D uTrail;
uniform sampler2D uReveal;
uniform vec2 uViewport;
uniform float uScale;
uniform vec2 uOffset;
uniform vec2 uBlobShift0;
uniform vec2 uBlobShift1;
uniform vec2 uBlobShift2;
uniform float uTime;
uniform float uIsPortrait;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec2 screenPx = vec2(vUv.x * uViewport.x, (1.0 - vUv.y) * uViewport.y);
  vec2 frameSize = vec2(${FRAME_W}.0, ${FRAME_H}.0);
  vec2 framePx = (screenPx - uOffset) / uScale;

  // Scale corner bays slightly relative to viewport so they always hug every edge flush
  float blobScale = mix(
    max(uScale, max(uViewport.x / ${FRAME_W}.0, uViewport.y / ${FRAME_H}.0) * 0.92),
    max(0.56, min(0.85, uViewport.x / 520.0)),
    uIsPortrait
  );

  // Anchor each bay directly to its viewport corner -> ZERO vertical/horizontal gaps on ANY screen!
  vec2 tlOrigin = vec2(0.0, 0.0);
  vec2 blOrigin = vec2(0.0, uViewport.y - frameSize.y * blobScale);
  vec2 brOrigin = vec2(uViewport.x - frameSize.x * blobScale, uViewport.y - frameSize.y * blobScale);

  vec2 uv0 = clamp(((screenPx - tlOrigin) / blobScale - uBlobShift0) / frameSize, 0.0, 1.0);
  vec2 uv1 = clamp(((screenPx - blOrigin) / blobScale - uBlobShift1) / frameSize, 0.0, 1.0);
  vec2 uv2 = clamp(((screenPx - brOrigin) / blobScale - uBlobShift2) / frameSize, 0.0, 1.0);

  // Natural smooth fade-out beyond the opposing diagonal edge so bays never leave straight bands
  float b0 = texture(uBlobs, uv0).r * (1.0 - smoothstep(0.55, 0.95, uv0.x)) * (1.0 - smoothstep(0.45, 0.85, uv0.y));
  float b1 = texture(uBlobs, uv1).g * (1.0 - smoothstep(0.52, 0.9, uv1.x)) * smoothstep(0.35, 0.65, uv1.y);
  float b2 = texture(uBlobs, uv2).b * smoothstep(0.32, 0.62, uv2.x) * smoothstep(0.18, 0.5, uv2.y);

  // Smooth liquid cursor trail from low-res FBO
  float trail = texture(uTrail, vUv).r;

  // Seamless metaball union of corner bays + thick liquid cursor trail
  float field = max(max(b0, b1), b2) + trail * 1.28;
  float edge = fwidth(field) * 1.15 + 0.012;
  float alpha = smoothstep(0.5 - edge, 0.5 + edge, field);
  if (alpha <= 0.004) {
    fragColor = vec4(0.0);
    return;
  }

  vec3 inkCol = vec3(11.0 / 255.0, 34.0 / 255.0, 56.0 / 255.0);   // #0B2238
  vec3 sandCol = vec3(232.0 / 255.0, 229.0 / 255.0, 217.0 / 255.0); // #E8E5D9
  vec3 aquaCol = vec3(184.0 / 255.0, 224.0 / 255.0, 236.0 / 255.0); // #B8E0EC

  vec3 col = inkCol;

  // Lightweight starfield locked to screen-scaled cells
  vec2 starGrid = screenPx / max(18.0, 24.0 * uScale);
  vec2 cell = floor(starGrid);
  vec2 local = fract(starGrid) - 0.5;
  float h = hash21(cell);
  if (h > 0.74) {
    vec2 jitter = vec2(hash21(cell + 7.1), hash21(cell + 19.3)) * 0.54 - 0.27;
    float d = length(local - jitter);
    float rad = mix(0.045, 0.08, hash21(cell + 3.7));
    float twinkle = 0.76 + 0.24 * sin(uTime * 1.6 + h * 37.0);
    float star = (1.0 - smoothstep(rad * 0.35, rad + 0.028, d)) * twinkle;
    vec3 starTint = (h > 0.94) ? aquaCol : sandCol;
    col = mix(col, starTint, star * 0.8);
  }

  // Hidden reveal copy shows ONLY where the cursor ink trail actually paints over it
  if (uIsPortrait < 0.5 && trail > 0.14) {
    vec2 revUv = framePx / frameSize;
    if (revUv.x >= 0.0 && revUv.x <= 1.0 && revUv.y >= 0.0 && revUv.y <= 1.0) {
      vec4 rev = texture(uReveal, revUv);
      float trailMask = smoothstep(0.16, 0.48, trail);
      col = mix(col, rev.rgb, rev.a * trailMask * 0.95);
    }
  }

  // Subtle pale aqua edge highlight where ink meets paper
  float rim = smoothstep(0.5, 0.535, field) * (1.0 - smoothstep(0.535, 0.59, field));
  col = mix(col, aquaCol, rim * 0.15);

  fragColor = vec4(col * alpha, alpha);
}`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    console.warn('Ink shader compile error:', gl.getShaderInfoLog(s));
    gl.deleteShader(s);
    return null;
  }
  return s;
}

function createProgram(
  gl: WebGL2RenderingContext,
  vsSrc: string,
  fsSrc: string
): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) return null;
  const p = gl.createProgram();
  if (!p) return null;
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    console.warn('Ink program link error:', gl.getProgramInfoLog(p));
    gl.deleteProgram(p);
    return null;
  }
  return p;
}

export const InkMetaballCanvas: React.FC<InkMetaballCanvasProps> = ({
  scale,
  offsetX,
  offsetY,
  isPortrait,
  blobShiftsRef,
  reducedMotion,
  onFallback,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const layoutRef = useRef({ scale, offsetX, offsetY, isPortrait, reducedMotion });
  layoutRef.current = { scale, offsetX, offsetY, isPortrait, reducedMotion };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false, // shader already smoothsteps crisp edges; disabling MSAA saves huge GPU cost
      powerPreference: 'high-performance',
    });

    if (!gl) {
      onFallback?.();
      return;
    }

    const compProg = createProgram(gl, VERT_SRC, COMP_FRAG);
    const stampProg = createProgram(gl, STAMP_VERT, STAMP_FRAG);
    if (!compProg || !stampProg) {
      onFallback?.();
      return;
    }

    // Use RGBA8 by default for maximum speed & universal GPU support; additive trail blends smoothly to 1.0
    const useFloat = false;

    // Upload corner metaball mask
    const blobCanvas = createBlobFieldCanvas();
    const blobTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, blobTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, blobCanvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    // Upload hidden reveal typography canvas
    const revealTex = gl.createTexture()!;
    const uploadReveal = () => {
      const revealCanvas = buildRevealCanvas();
      gl.bindTexture(gl.TEXTURE_2D, revealTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, revealCanvas);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    };
    uploadReveal();
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(uploadReveal).catch(() => {});
    }

    // Low-res trail FBO for silky liquid feel & buttery 60fps performance
    const trailTex = gl.createTexture()!;
    const trailFbo = gl.createFramebuffer()!;
    let vw = window.innerWidth;
    let vh = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.25);
    let fboW = Math.max(1, Math.round(vw / FBO_DIV));
    let fboH = Math.max(1, Math.round(vh / FBO_DIV));

    const allocateTrailFbo = () => {
      vw = window.innerWidth;
      vh = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 1.25);
      canvas.width = Math.max(1, Math.round(vw * dpr));
      canvas.height = Math.max(1, Math.round(vh * dpr));
      fboW = Math.max(1, Math.round(vw / FBO_DIV));
      fboH = Math.max(1, Math.round(vh / FBO_DIV));

      gl.bindTexture(gl.TEXTURE_2D, trailTex);
      if (useFloat) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, fboW, fboH, 0, gl.RGBA, gl.HALF_FLOAT, null);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, fboW, fboH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      }
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      gl.bindFramebuffer(gl.FRAMEBUFFER, trailFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, trailTex, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    };
    allocateTrailFbo();

    // Dynamic point buffers for trail stamping
    const posData = new Float32Array(MAX_POINTS * 2);
    const weightData = new Float32Array(MAX_POINTS);
    const posBuf = gl.createBuffer()!;
    const weightBuf = gl.createBuffer()!;
    const stampVao = gl.createVertexArray()!;
    gl.bindVertexArray(stampVao);
    const aPosLoc = gl.getAttribLocation(stampProg, 'aPos');
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, posData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(aPosLoc);
    gl.vertexAttribPointer(aPosLoc, 2, gl.FLOAT, false, 0, 0);
    const aWeightLoc = gl.getAttribLocation(stampProg, 'aWeight');
    gl.bindBuffer(gl.ARRAY_BUFFER, weightBuf);
    gl.bufferData(gl.ARRAY_BUFFER, weightData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(aWeightLoc);
    gl.vertexAttribPointer(aWeightLoc, 1, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    const compVao = gl.createVertexArray()!;

    const uTrailViewport = gl.getUniformLocation(stampProg, 'uViewport');
    const uTrailRadius = gl.getUniformLocation(stampProg, 'uRadius');

    const uBlobs = gl.getUniformLocation(compProg, 'uBlobs');
    const uTrail = gl.getUniformLocation(compProg, 'uTrail');
    const uReveal = gl.getUniformLocation(compProg, 'uReveal');
    const uCompViewport = gl.getUniformLocation(compProg, 'uViewport');
    const uScale = gl.getUniformLocation(compProg, 'uScale');
    const uOffset = gl.getUniformLocation(compProg, 'uOffset');
    const uBlobShift0 = gl.getUniformLocation(compProg, 'uBlobShift0');
    const uBlobShift1 = gl.getUniformLocation(compProg, 'uBlobShift1');
    const uBlobShift2 = gl.getUniformLocation(compProg, 'uBlobShift2');
    const uTime = gl.getUniformLocation(compProg, 'uTime');
    const uIsPortrait = gl.getUniformLocation(compProg, 'uIsPortrait');

    // Spring-smoothed pointer head for flexible, zero-stutter ink flow
    const points: TrailPoint[] = [];
    let pointerActive = false;
    let targetX = 0;
    let targetY = 0;
    let smoothX = 0;
    let smoothY = 0;
    let lastStampX = 0;
    let lastStampY = 0;
    let trailCleared = true;

    const pushPoint = (x: number, y: number, nowS: number, weight: number) => {
      if (points.length >= MAX_POINTS) {
        points.shift();
      }
      points.push({ x, y, born: nowS, weight });
      trailCleared = false;
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (layoutRef.current.reducedMotion || e.pointerType === 'touch') return;
      const nowS = performance.now() / 1000;
      targetX = e.clientX;
      targetY = e.clientY;
      if (!pointerActive) {
        pointerActive = true;
        smoothX = targetX;
        smoothY = targetY;
        lastStampX = targetX;
        lastStampY = targetY;
        pushPoint(smoothX, smoothY, nowS, 1.0);
      }
    };

    const handlePointerLeave = () => {
      pointerActive = false;
    };

    const handleResize = () => {
      allocateTrailFbo();
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerleave', handlePointerLeave);
    window.addEventListener('resize', handleResize);

    let rafId = 0;
    const t0 = performance.now();

    const render = () => {
      const nowMs = performance.now();
      const nowS = nowMs / 1000;
      const elapsedS = (nowMs - t0) / 1000;
      const { scale: s, offsetX: ox, offsetY: oy, isPortrait: port, reducedMotion: rm } =
        layoutRef.current;

      // Advance smoothed brush head every frame for fluid, flexible strokes
      if (!rm && pointerActive) {
        smoothX += (targetX - smoothX) * 0.34;
        smoothY += (targetY - smoothY) * 0.34;
        const dx = smoothX - lastStampX;
        const dy = smoothY - lastStampY;
        const dist = Math.hypot(dx, dy);
        if (dist >= MIN_STEP_CSS_PX) {
          const steps = Math.min(6, Math.ceil(dist / MIN_STEP_CSS_PX));
          for (let i = 1; i <= steps; i++) {
            const t = i / steps;
            pushPoint(lastStampX + dx * t, lastStampY + dy * t, nowS, 0.78);
          }
          lastStampX = smoothX;
          lastStampY = smoothY;
        }
      }

      // Expire old points FIFO
      while (points.length > 0 && nowS - points[0].born > LIFE_S) {
        points.shift();
      }

      // 1. Update trail FBO (skip redundant work when completely empty)
      if (!rm && points.length > 0) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, trailFbo);
        gl.viewport(0, 0, fboW, fboH);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);

        const count = points.length;
        for (let i = 0; i < count; i++) {
          const pt = points[i];
          const age = nowS - pt.born;
          let amp = 1.0;
          if (age < GROW_S) {
            const t = age / GROW_S;
            amp = 1 - Math.pow(1 - t, 3);
          } else if (age > HOLD_S) {
            const t = Math.min(1, (age - HOLD_S) / SHRINK_S);
            amp = 1 - t * t * (3 - 2 * t);
          }
          posData[i * 2] = pt.x / FBO_DIV;
          posData[i * 2 + 1] = pt.y / FBO_DIV;
          weightData[i] = pt.weight * amp * 0.92;
        }

        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.useProgram(stampProg);
        gl.uniform2f(uTrailViewport, fboW, fboH);
        gl.uniform1f(uTrailRadius, Math.max(9, (BASE_STAMP_CSS_R * Math.min(1.15, Math.max(0.75, s))) / FBO_DIV));
        gl.bindVertexArray(stampVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, posData.subarray(0, count * 2));
        gl.bindBuffer(gl.ARRAY_BUFFER, weightBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, weightData.subarray(0, count));
        gl.drawArrays(gl.POINTS, 0, count);
        gl.bindVertexArray(null);
        gl.disable(gl.BLEND);
      } else if (!trailCleared) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, trailFbo);
        gl.viewport(0, 0, fboW, fboH);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        trailCleared = true;
      }

      // 2. Composite viewport-anchored corner bays + liquid trail + stars + reveal text
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      gl.useProgram(compProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, blobTex);
      gl.uniform1i(uBlobs, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, trailTex);
      gl.uniform1i(uTrail, 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, revealTex);
      gl.uniform1i(uReveal, 2);

      const shifts = blobShiftsRef.current;
      gl.uniform2f(uCompViewport, vw, vh);
      gl.uniform1f(uScale, s);
      gl.uniform2f(uOffset, ox, oy);
      gl.uniform2f(uBlobShift0, shifts[0].x, shifts[0].y);
      gl.uniform2f(uBlobShift1, shifts[1].x, shifts[1].y);
      gl.uniform2f(uBlobShift2, shifts[2].x, shifts[2].y);
      gl.uniform1f(uTime, rm ? 0 : elapsedS);
      gl.uniform1f(uIsPortrait, port ? 1.0 : 0.0);

      gl.bindVertexArray(compVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerleave', handlePointerLeave);
      window.removeEventListener('resize', handleResize);
      gl.deleteTexture(blobTex);
      gl.deleteTexture(revealTex);
      gl.deleteTexture(trailTex);
      gl.deleteFramebuffer(trailFbo);
      gl.deleteBuffer(posBuf);
      gl.deleteBuffer(weightBuf);
      gl.deleteVertexArray(stampVao);
      gl.deleteVertexArray(compVao);
      gl.deleteProgram(compProg);
      gl.deleteProgram(stampProg);
    };
  }, [blobShiftsRef, onFallback]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 w-full h-full pointer-events-none"
      style={{ zIndex: 10 }}
    />
  );
};
