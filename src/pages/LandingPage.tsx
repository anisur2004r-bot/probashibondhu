import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import airplaneImg from '../assets/images/engraving_airplane.webp';
import globeImg from '../assets/images/engraving_globe.webp';
import landmarksImg from '../assets/images/engraving_landmarks.webp';
import passportImg from '../assets/images/engraving_passport.webp';
import suitcaseImg from '../assets/images/engraving_suitcase.webp';
import travelersImg from '../assets/images/engraving_travelers.webp';
import { BlobShift, InkMetaballCanvas } from '../components/InkMetaballCanvas';
import { useApp } from '../context/AppContext';

const FRAME_W = 1440;
const FRAME_H = 968;

// Build stacked 66-step extruded ink shadow for the Rubik 800 headline
function buildExtrudedShadow(): string {
  const parts: string[] = [
    '-2px -2px 0 #0B2238',
    '2px -2px 0 #0B2238',
    '-2px 2px 0 #0B2238',
    '2px 2px 0 #0B2238',
  ];
  for (let i = 1; i <= 22; i++) {
    const x = i * 0.55;
    const y = i * 0.65;
    parts.push(`${x.toFixed(1)}px ${y.toFixed(1)}px 0 #0B2238`);
  }
  return parts.join(', ');
}

const HEADLINE_SHADOW = buildExtrudedShadow();

// 49-keyframe exponential ease-out curve for crisp WAAPI landing motion
function buildExpoKeyframes(
  fromX: number,
  fromY: number,
  fromRot: number,
  fromScale = 1,
  arcLift = 0
): Keyframe[] {
  const frames: Keyframe[] = [];
  const steps = 48;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const ease = t === 1 ? 1 : 1 - Math.pow(2, -7.2 * t);
    const inv = 1 - ease;
    const x = fromX * inv;
    const y = fromY * inv - Math.sin(t * Math.PI) * arcLift * inv;
    const rot = fromRot * inv;
    const sc = fromScale + (1 - fromScale) * ease;
    frames.push({
      transform: `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${rot.toFixed(2)}deg) scale(${sc.toFixed(3)})`,
      opacity: i === 0 ? 0.01 : Math.min(1, t * 4.5),
    });
  }
  return frames;
}

interface LayoutMetrics {
  vw: number;
  vh: number;
  scale: number;
  offsetX: number;
  offsetY: number;
  isPortrait: boolean;
  ringSize: number;
}

function computeMetrics(): LayoutMetrics {
  const vw = typeof window === 'undefined' ? 1440 : window.innerWidth;
  const vh = typeof window === 'undefined' ? 968 : window.innerHeight;
  const isPortrait = vw < 820 || vh > vw * 1.05;
  if (isPortrait) {
    const scale = Math.min(vw / 760, Math.max(0.46, vh / 1180));
    const offsetX = (vw - FRAME_W * scale) / 2;
    const offsetY = vh - FRAME_H * scale + 28 * scale;
    return {
      vw,
      vh,
      scale,
      offsetX,
      offsetY,
      isPortrait: true,
      ringSize: Math.max(44, Math.round(64 * scale)),
    };
  }
  const scale = Math.max((vw / FRAME_W) * 0.88, vh / FRAME_H);
  const offsetX = (vw - FRAME_W * scale) / 2;
  const offsetY = Math.min(0, vh - FRAME_H * scale) * 0.3;
  return {
    vw,
    vh,
    scale,
    offsetX,
    offsetY,
    isPortrait: false,
    ringSize: Math.max(46, Math.round(70 * scale)),
  };
}

export const LandingPage: React.FC = () => {
  const { user, members, platformStats, isFirebaseMode } = useApp();
  const realTotalMembers = isFirebaseMode
    ? Math.max(platformStats?.totalMembers ?? 0, members.length)
    : members.length;
  const [metrics, setMetrics] = useState<LayoutMetrics>(computeMetrics);
  const [webglFallback, setWebglFallback] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [headlineVisible, setHeadlineVisible] = useState(false);

  // Refs for WAAPI entrance animations
  const airplaneRef = useRef<HTMLImageElement | null>(null);
  const globeRef = useRef<HTMLImageElement | null>(null);
  const passportRef = useRef<HTMLImageElement | null>(null);
  const suitcaseRef = useRef<HTMLImageElement | null>(null);
  const landmarksRef = useRef<HTMLImageElement | null>(null);
  const travelersRef = useRef<HTMLImageElement | null>(null);
  const ringRef = useRef<HTMLDivElement | null>(null);

  // Corner blob animated shifts synced with corner engravings during load intro
  const blobShiftsRef = useRef<[BlobShift, BlobShift, BlobShift]>([
    { x: 0, y: 0 },
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ]);

  const handleFallback = useCallback(() => setWebglFallback(true), []);

  // Track viewport size & reduced motion preference
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onMq = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', onMq);

    const onResize = () => setMetrics(computeMetrics());
    window.addEventListener('resize', onResize);
    onResize();

    return () => {
      mq.removeEventListener('change', onMq);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  // Entrance animations (WAAPI exponential motion, zero idle float)
  useEffect(() => {
    const timer = window.setTimeout(() => setHeadlineVisible(true), reducedMotion ? 0 : 280);
    // Safety failsafe so headline never stays invisible
    const failsafe = window.setTimeout(() => setHeadlineVisible(true), 1200);

    if (reducedMotion) {
      blobShiftsRef.current = [
        { x: 0, y: 0 },
        { x: 0, y: 0 },
        { x: 0, y: 0 },
      ];
      return () => {
        window.clearTimeout(timer);
        window.clearTimeout(failsafe);
      };
    }

    const anims: Animation[] = [];
    const runAnim = (
      el: HTMLElement | null,
      frames: Keyframe[],
      duration: number,
      delay = 150
    ) => {
      if (!el || typeof el.animate !== 'function') return;
      anims.push(
        el.animate(frames, {
          duration,
          delay,
          easing: 'linear',
          fill: 'backwards',
        })
      );
    };

    // Hero centerpiece airplane sweeps in on an arc over the headline
    runAnim(airplaneRef.current, buildExpoKeyframes(-520, -260, -14, 0.88, 170), 2600, 180);
    runAnim(globeRef.current, buildExpoKeyframes(120, -280, 9, 0.94, 0), 2300, 150);
    runAnim(passportRef.current, buildExpoKeyframes(220, -240, -12, 0.92, 0), 2100, 220);
    runAnim(suitcaseRef.current, buildExpoKeyframes(-150, 180, -8, 0.94, 0), 2150, 160);
    runAnim(landmarksRef.current, buildExpoKeyframes(60, 210, 0, 0.95, 0), 2400, 200);
    runAnim(travelersRef.current, buildExpoKeyframes(160, 190, 2, 0.95, 0), 2350, 240);

    // Sync the 3 corner ink bays with their neighboring engravings
    const start = performance.now();
    let raf = 0;
    const tickBlobs = () => {
      const elapsed = Math.max(0, performance.now() - start - 150);
      const t = Math.min(1, elapsed / 2200);
      const ease = t === 1 ? 1 : 1 - Math.pow(2, -7.2 * t);
      const inv = 1 - ease;
      blobShiftsRef.current = [
        { x: -110 * inv, y: -90 * inv },
        { x: -120 * inv, y: 120 * inv },
        { x: 140 * inv, y: 140 * inv },
      ];
      if (t < 1) {
        raf = requestAnimationFrame(tickBlobs);
      } else {
        blobShiftsRef.current = [
          { x: 0, y: 0 },
          { x: 0, y: 0 },
          { x: 0, y: 0 },
        ];
      }
    };
    raf = requestAnimationFrame(tickBlobs);

    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(failsafe);
      cancelAnimationFrame(raf);
      anims.forEach((a) => a.cancel());
    };
  }, [reducedMotion]);

  // Smooth thin outline cursor ring (keeps native arrow cursor visible!)
  useEffect(() => {
    if (reducedMotion) return;
    let targetX = -200;
    let targetY = -200;
    let curX = -200;
    let curY = -200;
    let visible = false;
    let raf = 0;

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      targetX = e.clientX;
      targetY = e.clientY;
      if (!visible) {
        curX = targetX;
        curY = targetY;
        visible = true;
      }
    };
    const onLeave = () => {
      visible = false;
    };

    const tick = () => {
      curX += (targetX - curX) * 0.28;
      curY += (targetY - curY) * 0.28;
      const el = ringRef.current;
      if (el) {
        el.style.transform = `translate3d(${curX.toFixed(1)}px, ${curY.toFixed(1)}px, 0)`;
        el.style.opacity = visible ? '0.9' : '0';
      }
      raf = requestAnimationFrame(tick);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerleave', onLeave);
    raf = requestAnimationFrame(tick);

    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerleave', onLeave);
      cancelAnimationFrame(raf);
    };
  }, [reducedMotion]);

  const frameStyle = useMemo<React.CSSProperties>(
    () => ({
      position: 'fixed',
      left: `${metrics.offsetX}px`,
      top: `${metrics.offsetY}px`,
      width: `${FRAME_W}px`,
      height: `${FRAME_H}px`,
      transform: `scale(${metrics.scale})`,
      transformOrigin: '0 0',
      pointerEvents: 'none',
    }),
    [metrics.offsetX, metrics.offsetY, metrics.scale]
  );

  return (
    <div
      className="hero-lock select-none"
      style={{ ['--ring' as string]: `${metrics.ringSize}px` }}
    >
      {/* Layer 1 (z-10): WebGL2 Viewport-Wide Ink Bays, Starfield & Fluid Cursor Trail */}
      {!webglFallback && (
        <InkMetaballCanvas
          scale={metrics.scale}
          offsetX={metrics.offsetX}
          offsetY={metrics.offsetY}
          isPortrait={metrics.isPortrait}
          blobShiftsRef={blobShiftsRef}
          reducedMotion={reducedMotion}
          onFallback={handleFallback}
        />
      )}

      {/* Layer 2 (z-25): Extruded Headline & Copy — ALWAYS sits cleanly ABOVE the ink trail! */}
      {!metrics.isPortrait ? (
        <div style={{ ...frameStyle, zIndex: 25 }}>
          <div
            className="absolute"
            style={{
              left: '126px',
              top: '188px',
              opacity: headlineVisible ? 1 : 0,
              transition: 'opacity 700ms ease-out',
            }}
          >
            <p className="font-mono text-[13px] tracking-[0.14em] uppercase text-[#0B2238]/80 mb-3">
              Connecting Bangladeshis Around the World
            </p>
            <h1
              className="font-display font-extrabold uppercase text-[#E8E5D9] leading-[0.9] tracking-[-0.025em]"
              style={{
                fontSize: '124px',
                WebkitTextStroke: '3px #0B2238',
                paintOrder: 'stroke fill',
                textShadow: HEADLINE_SHADOW,
              }}
            >
              <span className="block">Find Your</span>
              <span className="block mt-1">People</span>
            </h1>
            <p className="mt-8 font-mono text-[14px] text-[#0B2238]/85 max-w-[440px] leading-[1.65]">
              A calm global community exclusively for Bangladeshi expatriates — discover members by
              country, city, or home district and share real conversations.
            </p>
            <p className="mt-4 font-mono text-[11px] uppercase tracking-[0.16em] text-[#0B2238]/65 tabular-nums">
              {isFirebaseMode
                ? `${realTotalMembers.toLocaleString()} registered ${realTotalMembers === 1 ? 'member' : 'members'} · Global Diaspora Edition`
                : 'ProbashiBondhu · Global Diaspora Edition'}
            </p>
          </div>
        </div>
      ) : (
        /* Portrait / Mobile clean copy flow below the top-left corner bay */
        <div
          className="fixed inset-x-0 top-0 px-6 flex flex-col items-start"
          style={{
            zIndex: 25,
            paddingTop: '132px',
            opacity: headlineVisible ? 1 : 0,
            transition: 'opacity 700ms ease-out',
          }}
        >
          <p className="font-mono text-[11px] tracking-[0.12em] uppercase text-[#0B2238]/80 mb-2">
            Bangladeshis Worldwide
          </p>
          <h1
            className="font-display font-extrabold uppercase text-[#E8E5D9] leading-[0.92] tracking-[-0.025em]"
            style={{
              fontSize: 'clamp(48px, 14vw, 82px)',
              WebkitTextStroke: '2px #0B2238',
              paintOrder: 'stroke fill',
              textShadow:
                '1px 1px 0 #0B2238, 2px 2px 0 #0B2238, 3px 3px 0 #0B2238, 4px 4px 0 #0B2238, 5px 5px 0 #0B2238, 6px 6px 0 #0B2238, 7px 7px 0 #0B2238, 8px 8px 0 #0B2238',
            }}
          >
            <span className="block">Find Your</span>
            <span className="block">People</span>
          </h1>
          <p className="mt-4 font-mono text-[12px] text-[#0B2238]/85 max-w-[300px] leading-relaxed">
            Discover fellow Bangladeshis across countries and cities, without noisy feeds.
          </p>
          {isFirebaseMode && (
            <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#0B2238]/70 tabular-nums">
              {realTotalMembers.toLocaleString()} registered{' '}
              {realTotalMembers === 1 ? 'member' : 'members'}
            </p>
          )}
          <div className="mt-5 flex items-center gap-3 pointer-events-auto">
            <Link
              to="/members"
              className="font-nav text-[18px] tracking-[0.08em] px-4 py-1.5 bg-[#0B2238] text-[#E8E5D9] rounded-sm"
            >
              Explore Members
            </Link>
            <Link
              to={user ? '/dashboard' : '/register'}
              className="font-nav text-[18px] tracking-[0.08em] px-4 py-1.5 border border-[#0B2238] text-[#0B2238] rounded-sm bg-[#E8E5D9]/80"
            >
              {user ? 'Dashboard' : 'Join Free'}
            </Link>
          </div>
        </div>
      )}

      {/* Layer 3 (z-30): Vintage Copperplate Engraving Collage (fast GPU layers, no heavy drop-shadow repaints) */}
      <div style={{ ...frameStyle, zIndex: 30 }} aria-hidden="true">
        {/* Passport — upper-right drifting vintage document */}
        <img
          ref={passportRef}
          src={passportImg}
          alt=""
          className="absolute will-change-transform"
          style={{
            left: '965px',
            top: '56px',
            width: '320px',
            height: 'auto',
            transform: 'rotate(7deg)',
          }}
        />

        {/* Globe — iconic centerpiece on the right hemisphere */}
        <img
          ref={globeRef}
          src={globeImg}
          alt=""
          className="absolute will-change-transform"
          style={{
            left: '830px',
            top: '195px',
            width: '340px',
            height: 'auto',
          }}
        />

        {/* Bangladeshi Expatriate Travelers — poised on the right edge */}
        <img
          ref={travelersRef}
          src={travelersImg}
          alt=""
          className="absolute will-change-transform"
          style={{
            left: '1115px',
            top: '390px',
            width: '260px',
            height: 'auto',
          }}
        />

        {/* Vintage Twin-Prop Airliner — hero sweeping arc over the headline */}
        <img
          ref={airplaneRef}
          src={airplaneImg}
          alt=""
          className="absolute will-change-transform"
          style={{
            left: '510px',
            top: '122px',
            width: '490px',
            height: 'auto',
            transform: 'rotate(-4deg)',
          }}
        />

        {/* Landmarks Collage — Shaheed Minar + Parliament + Global Skyline */}
        <img
          ref={landmarksRef}
          src={landmarksImg}
          alt=""
          className="absolute will-change-transform"
          style={{
            left: '545px',
            top: '688px',
            width: '575px',
            height: 'auto',
          }}
        />

        {/* Vintage Expatriate Suitcase — anchored at bottom-left over the corner bay */}
        <img
          ref={suitcaseRef}
          src={suitcaseImg}
          alt=""
          className="absolute will-change-transform"
          style={{
            left: '64px',
            top: '710px',
            width: '310px',
            height: 'auto',
            transform: 'rotate(-5deg)',
          }}
        />
      </div>

      {/* Desktop Quiet Bottom-Left Actions (crisp contrast over ink/sand/artwork) */}
      {!metrics.isPortrait && (
        <div
          className="fixed bottom-6 left-6 sm:left-10 z-40 flex items-center gap-3 pointer-events-auto"
        >
          <Link
            to="/members"
            className="font-nav font-bold text-[19px] tracking-[0.09em] px-5 py-2 bg-[#E8E5D9] text-[#0B2238] border-2 border-[#0B2238] rounded-md hover:bg-[#B8E0EC] transition-colors shadow-sm"
          >
            Explore Members
          </Link>
          <Link
            to={user ? '/dashboard' : '/register'}
            className="font-nav font-bold text-[19px] tracking-[0.09em] px-5 py-2 bg-[#0B2238] text-[#E8E5D9] border-2 border-[#E8E5D9]/80 rounded-md hover:bg-[#1D3954] transition-colors shadow-sm"
          >
            {user ? 'Open Dashboard' : 'Join Community'}
          </Link>
        </div>
      )}

      {/* Subtle Desktop Ink Hint */}
      {!metrics.isPortrait && !webglFallback && !reducedMotion && (
        <p
          className="fixed bottom-7 right-10 z-40 font-mono text-[10px] uppercase tracking-[0.18em] text-[#E8E5D9]/90 pointer-events-none"
          style={{ textShadow: '0 1px 6px rgba(11,34,56,0.95)' }}
        >
          Glide cursor to pour ink
        </p>
      )}

      {/* Layer 4: Thin Outline Cursor Ring (native arrow stays visible!) */}
      {!reducedMotion && <div ref={ringRef} className="hero-cursor-ring" aria-hidden="true" />}

      {/* Accessible screen-reader summary of the hero */}
      <span className="sr-only">
        ProbashiBondhu — Connecting Bangladeshis Around the World. Use the navigation menu to browse
        verified members, open Random Chat, learn about the community, sign in, or create an
        account.
      </span>
    </div>
  );
};
