import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Eye, CheckCircle2 } from 'lucide-react';
import type {
  InclinedPlaneSliderState,
  LoadedSimulationContext,
  SimulationParams,
} from '../types/mechsim.ts';

const GRAVITY = 9.81;
const RAMP_LENGTH_M = 20.0;
const RAMP_MIN_POS_M = 0.4;
const RAMP_MAX_POS_M = RAMP_LENGTH_M - 0.6;

function getStartPositionM(v0: number): number {
  return v0 < 0 ? RAMP_LENGTH_M - 1.4 : 0.8;
}

function solveBoundaryCrossingDt(
  posPrev: number,
  velPrev: number,
  accel: number,
  targetPos: number,
  maxDt: number
): number {
  const disp = targetPos - posPrev;
  if (Math.abs(accel) < 1e-8) {
    if (Math.abs(velPrev) < 1e-8) return maxDt;
    return Math.min(maxDt, Math.max(0, disp / velPrev));
  }
  const disc = Math.max(0, velPrev * velPrev + 2 * accel * disp);
  const sqrtDisc = Math.sqrt(disc);
  const t1 = (-velPrev + sqrtDisc) / accel;
  const t2 = (-velPrev - sqrtDisc) / accel;
  const candidates = [t1, t2].filter((t) => t >= -1e-7 && t <= maxDt + 1e-7);
  if (candidates.length === 0) return maxDt;
  return Math.min(maxDt, Math.max(0, Math.min(...candidates)));
}

interface PhysicsSnapshot {
  thetaRad: number;
  fg: number;
  fgParallel: number;
  fgPerp: number;
  normal: number;
  fsMax: number;
  fkMag: number;
  frictionSigned: number; // + down-slope, - up-slope
  netForceSigned: number; // + down-slope, - up-slope
  accelSigned: number; // + down-slope, - up-slope
  regime: 'static_equilibrium' | 'sliding_down' | 'sliding_up' | 'breakaway_down';
  regimeLabel: string;
}

function computePhysics(
  massKg: number,
  angleDeg: number,
  muK: number,
  muS: number,
  velocity: number
): PhysicsSnapshot {
  const thetaRad = (angleDeg * Math.PI) / 180;
  const fg = massKg * GRAVITY;
  const fgParallel = fg * Math.sin(thetaRad);
  const fgPerp = fg * Math.cos(thetaRad);
  const normal = fgPerp;
  const fsMax = muS * normal;
  const fkMag = muK * normal;

  const eps = 1e-4;

  if (Math.abs(velocity) < eps) {
    if (fgParallel <= fsMax + 1e-6) {
      return {
        thetaRad,
        fg,
        fgParallel,
        fgPerp,
        normal,
        fsMax,
        fkMag,
        frictionSigned: -fgParallel,
        netForceSigned: 0,
        accelSigned: 0,
        regime: 'static_equilibrium',
        regimeLabel: 'Static equilibrium — friction prevents motion',
      };
    }
    const net = fgParallel - fkMag;
    return {
      thetaRad,
      fg,
      fgParallel,
      fgPerp,
      normal,
      fsMax,
      fkMag,
      frictionSigned: -fkMag,
      netForceSigned: net,
      accelSigned: net / massKg,
      regime: 'breakaway_down',
      regimeLabel: 'Slides down slope (Fg∥ > fs,max)',
    };
  }

  if (velocity > 0) {
    // Moving down the slope (+x): kinetic friction opposes velocity (-x, up-slope)
    const net = fgParallel - fkMag;
    const accel = net / massKg;
    return {
      thetaRad,
      fg,
      fgParallel,
      fgPerp,
      normal,
      fsMax,
      fkMag,
      frictionSigned: -fkMag,
      netForceSigned: net,
      accelSigned: accel,
      regime: 'sliding_down',
      regimeLabel:
        accel > 0.01
          ? 'Sliding down slope (accelerating)'
          : accel < -0.01
            ? 'Sliding down slope (decelerating)'
            : 'Sliding down slope (constant speed)',
    };
  }

  // Moving up the slope (v < 0): kinetic friction opposes velocity (+x, down-slope)
  const net = fgParallel + fkMag;
  return {
    thetaRad,
    fg,
    fgParallel,
    fgPerp,
    normal,
    fsMax,
    fkMag,
    frictionSigned: +fkMag,
    netForceSigned: net,
    accelSigned: net / massKg,
    regime: 'sliding_up',
    regimeLabel: 'Moving up slope (gravity + friction pull down-slope)',
  };
}

const DEFAULT_MASS_KG = 10;
const DEFAULT_ANGLE_DEG = 30;
const DEFAULT_MU_K = 0.25;
const DEFAULT_V0 = 0;

function buildInitialInclinedState(
  qp: SimulationParams | null
): InclinedPlaneSliderState {
  const massKg =
    typeof qp?.massKg === 'number' ? Number(qp.massKg.toFixed(1)) : DEFAULT_MASS_KG;
  const angleDeg =
    typeof qp?.angleDeg === 'number' ? Math.round(qp.angleDeg) : DEFAULT_ANGLE_DEG;
  const muK =
    typeof qp?.muK === 'number' ? Number(qp.muK.toFixed(2)) : DEFAULT_MU_K;
  const hasCustomMuS = typeof qp?.muS === 'number' && qp.muS > muK;
  const linkStaticToKinetic = !hasCustomMuS;
  const customMuS = hasCustomMuS ? Number(qp!.muS!.toFixed(2)) : muK;
  const initialVelocity =
    typeof qp?.v0 === 'number' ? Number(qp.v0.toFixed(1)) : DEFAULT_V0;

  return {
    massKg,
    angleDeg,
    muK,
    linkStaticToKinetic,
    customMuS,
    initialVelocity,
  };
}

interface InclinedPlaneSimProps {
  simContext: LoadedSimulationContext | null;
  savedDraft?: InclinedPlaneSliderState;
  onSaveDraft?: (sourceKey: string, state: InclinedPlaneSliderState) => void;
}

export function InclinedPlaneSim({
  simContext,
  savedDraft,
  onSaveDraft,
}: InclinedPlaneSimProps) {
  const sourceKey = simContext?.sourceKey ?? 'manual';
  const questionParams = simContext?.questionParams ?? null;
  const baseQuestionState = useMemo(
    () => buildInitialInclinedState(questionParams),
    [questionParams]
  );

  const initialSeed = savedDraft ?? baseQuestionState;

  const [massKg, setMassKg] = useState<number>(initialSeed.massKg);
  const [angleDeg, setAngleDeg] = useState<number>(initialSeed.angleDeg);
  const [muK, setMuK] = useState<number>(initialSeed.muK);
  const [linkStaticToKinetic, setLinkStaticToKinetic] = useState<boolean>(
    initialSeed.linkStaticToKinetic
  );
  const [customMuS, setCustomMuS] = useState<number>(initialSeed.customMuS);
  const [initialVelocity, setInitialVelocity] = useState<number>(
    initialSeed.initialVelocity
  );
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(0.5);
  const [showComponents, setShowComponents] = useState<boolean>(true);

  const effectiveMuS = linkStaticToKinetic ? muK : Math.max(muK, customMuS);
  const initialStartPos = getStartPositionM(initialSeed.initialVelocity);

  const [startPosM, setStartPosM] = useState<number>(initialStartPos);
  const [positionM, setPositionM] = useState<number>(initialStartPos);
  const [velocityMs, setVelocityMs] = useState<number>(initialSeed.initialVelocity);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [reachedBoundary, setReachedBoundary] = useState<boolean>(false);

  const paramsRef = useRef({
    massKg,
    angleDeg,
    muK,
    effectiveMuS,
    initialVelocity,
    playbackSpeed,
  });
  paramsRef.current = {
    massKg,
    angleDeg,
    muK,
    effectiveMuS,
    initialVelocity,
    playbackSpeed,
  };

  const simStateRef = useRef({
    startPos: initialStartPos,
    pos: initialStartPos,
    vel: initialSeed.initialVelocity,
    time: 0,
    ended: false,
  });

  const resetSimulation = useCallback((v0Override?: number) => {
    const v0 = v0Override ?? paramsRef.current.initialVelocity;
    const startPos = getStartPositionM(v0);
    simStateRef.current = {
      startPos,
      pos: startPos,
      vel: v0,
      time: 0,
      ended: false,
    };
    setIsPlaying(false);
    setStartPosM(startPos);
    setPositionM(startPos);
    setVelocityMs(v0);
    setElapsedSec(0);
    setReachedBoundary(false);
  }, []);

  const lastLoadedSourceKeyRef = useRef<string>(sourceKey);

  // Initialize sliders and reset animation only when opening a different problem/context
  useEffect(() => {
    if (lastLoadedSourceKeyRef.current === sourceKey) return;
    lastLoadedSourceKeyRef.current = sourceKey;

    const targetState = savedDraft ?? buildInitialInclinedState(questionParams);
    setMassKg(targetState.massKg);
    setAngleDeg(targetState.angleDeg);
    setMuK(targetState.muK);
    setLinkStaticToKinetic(targetState.linkStaticToKinetic);
    setCustomMuS(targetState.customMuS);
    setInitialVelocity(targetState.initialVelocity);
    resetSimulation(targetState.initialVelocity);
  }, [sourceKey, questionParams, savedDraft, resetSimulation]);

  const persistManualChange = useCallback(
    (patch: Partial<InclinedPlaneSliderState>) => {
      if (!onSaveDraft) return;
      onSaveDraft(sourceKey, {
        massKg,
        angleDeg,
        muK,
        linkStaticToKinetic,
        customMuS,
        initialVelocity,
        ...patch,
      });
    },
    [
      onSaveDraft,
      sourceKey,
      massKg,
      angleDeg,
      muK,
      linkStaticToKinetic,
      customMuS,
      initialVelocity,
    ]
  );

  const handleRestoreQuestionValues = () => {
    const restored = buildInitialInclinedState(questionParams);
    setMassKg(restored.massKg);
    setAngleDeg(restored.angleDeg);
    setMuK(restored.muK);
    setLinkStaticToKinetic(restored.linkStaticToKinetic);
    setCustomMuS(restored.customMuS);
    setInitialVelocity(restored.initialVelocity);
    resetSimulation(restored.initialVelocity);
    onSaveDraft?.(sourceKey, restored);
  };

  // Physics animation loop driven by real elapsed frame time scaled only by playbackSpeed
  useEffect(() => {
    if (!isPlaying) return;

    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const rawDt = (now - lastTs) / 1000;
      lastTs = now;
      const realDt = Math.min(Math.max(rawDt, 0), 0.1);

      const {
        massKg: curMass,
        angleDeg: curAngle,
        muK: curMuK,
        effectiveMuS: curMuS,
        playbackSpeed: curSpeed,
      } = paramsRef.current;

      const simDt = realDt * curSpeed;
      const subSteps = 8;
      const h = simDt / subSteps;

      let { startPos, pos, vel, time, ended } = simStateRef.current;

      for (let i = 0; i < subSteps; i += 1) {
        if (ended) break;

        const snap = computePhysics(curMass, curAngle, curMuK, curMuS, vel);

        if (snap.regime === 'static_equilibrium') {
          vel = 0;
          time += h;
          continue;
        }

        const posPrev = pos;
        const velPrev = vel;
        const nextVel = vel + snap.accelSigned * h;

        // Detect velocity crossing zero (moving up-slope and stopping, or sliding down and stopping)
        if ((vel < 0 && nextVel >= 0) || (vel > 0 && nextVel <= 0)) {
          const dv = Math.abs(vel - nextVel);
          const frac = dv > 1e-9 ? Math.abs(vel) / dv : 1;
          const dtToZero = h * frac;
          const posAtZero = pos + vel * dtToZero + 0.5 * snap.accelSigned * dtToZero * dtToZero;

          if (posAtZero >= RAMP_MAX_POS_M || posAtZero <= RAMP_MIN_POS_M) {
            const target = posAtZero >= RAMP_MAX_POS_M ? RAMP_MAX_POS_M : RAMP_MIN_POS_M;
            const dtCross = solveBoundaryCrossingDt(
              posPrev,
              velPrev,
              snap.accelSigned,
              target,
              dtToZero
            );
            pos = target;
            vel = velPrev + snap.accelSigned * dtCross;
            time += dtCross;
            ended = true;
            break;
          }

          pos = posAtZero;
          vel = 0;
          time += dtToZero;

          const atZeroSnap = computePhysics(curMass, curAngle, curMuK, curMuS, 0);
          if (atZeroSnap.regime === 'static_equilibrium') {
            time += h - dtToZero;
            continue;
          } else {
            const rem = h - dtToZero;
            const remPos = pos + 0.5 * atZeroSnap.accelSigned * rem * rem;
            if (remPos >= RAMP_MAX_POS_M || remPos <= RAMP_MIN_POS_M) {
              const target = remPos >= RAMP_MAX_POS_M ? RAMP_MAX_POS_M : RAMP_MIN_POS_M;
              const dtCross = solveBoundaryCrossingDt(
                pos,
                0,
                atZeroSnap.accelSigned,
                target,
                rem
              );
              pos = target;
              vel = atZeroSnap.accelSigned * dtCross;
              time += dtCross;
              ended = true;
              break;
            }
            vel = atZeroSnap.accelSigned * rem;
            pos = remPos;
            time += rem;
          }
        } else {
          const nextPos = pos + vel * h + 0.5 * snap.accelSigned * h * h;
          if (nextPos >= RAMP_MAX_POS_M || nextPos <= RAMP_MIN_POS_M) {
            const target = nextPos >= RAMP_MAX_POS_M ? RAMP_MAX_POS_M : RAMP_MIN_POS_M;
            const dtCross = solveBoundaryCrossingDt(
              posPrev,
              velPrev,
              snap.accelSigned,
              target,
              h
            );
            pos = target;
            vel = velPrev + snap.accelSigned * dtCross;
            time += dtCross;
            ended = true;
            break;
          }
          pos = nextPos;
          vel = nextVel;
          time += h;
        }
      }

      simStateRef.current = { startPos, pos, vel, time, ended };
      setPositionM(pos);
      setVelocityMs(vel);
      setElapsedSec(time);

      if (ended) {
        setReachedBoundary(true);
        setIsPlaying(false);
        return;
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying]);

  const handlePlayItOut = () => {
    if (reachedBoundary) {
      const startPos = getStartPositionM(initialVelocity);
      simStateRef.current = {
        startPos,
        pos: startPos,
        vel: initialVelocity,
        time: 0,
        ended: false,
      };
      setStartPosM(startPos);
      setPositionM(startPos);
      setVelocityMs(initialVelocity);
      setElapsedSec(0);
      setReachedBoundary(false);
    }
    setIsPlaying(true);
  };

  // Keep paused/ended states consistently reset when parameters change
  const syncWhenNotPlaying = useCallback(
    (v0Override?: number) => {
      if (!isPlaying) {
        resetSimulation(v0Override);
      }
    },
    [isPlaying, resetSimulation]
  );

  const physics = useMemo(
    () => computePhysics(massKg, angleDeg, muK, effectiveMuS, velocityMs),
    [massKg, angleDeg, muK, effectiveMuS, velocityMs]
  );

  // SVG Geometry (viewBox 560 x 380) with constant physical ramp length so pixels-per-meter never changes with angle
  const svgWidth = 560;
  const svgHeight = 380;
  const baseY = 285;
  const rampHyp = 260;
  const centerRampX = 280;

  const rampRun = rampHyp * Math.cos(physics.thetaRad);
  const rampRise = rampHyp * Math.sin(physics.thetaRad);
  const apexX = centerRampX - rampRun / 2;
  const baseRightX = centerRampX + rampRun / 2;
  const apexY = baseY - rampRise;

  // Unit vector down the slope (+x) and outward normal (+y)
  const ux = Math.cos(physics.thetaRad);
  const uy = Math.sin(physics.thetaRad);
  const nx = uy;
  const ny = -ux;

  // Block placement along ramp using consistent physical scale
  const sFrac = Math.min(1, Math.max(0, positionM / RAMP_LENGTH_M));
  const blockW = 44;
  const blockH = 28;
  const contactDist = 24 + sFrac * (rampHyp - 48);
  const contactX = apexX + ux * contactDist;
  const contactY = apexY + uy * contactDist;
  const centerX = contactX + nx * (blockH / 2);
  const centerY = contactY + ny * (blockH / 2);

  // Proportional force arrow scaling: grows with mass while keeping Fg, N, and f proportional
  const pxPerNewton = 74 / (physics.fg * 0.65 + 60);
  const arrowLen = (forceMag: number) =>
    Math.min(98, Math.max(14, forceMag * pxPerNewton));

  const fgLen = arrowLen(physics.fg);
  const nLen = arrowLen(physics.normal);
  const fMag = Math.abs(physics.frictionSigned);
  const fLen = fMag > 0.05 ? arrowLen(fMag) : 0;
  const fDir = physics.frictionSigned >= 0 ? 1 : -1; // +1 down-slope, -1 up-slope

  const fgParLen = arrowLen(physics.fgParallel);
  const fgPerpLen = arrowLen(physics.fgPerp);

  const angleDegDisplay = angleDeg.toFixed(0);
  const displacementM = positionM - startPosM;

  return (
    <div className="flex flex-col gap-4">
      {/* Interactive SVG Stage */}
      <div className="relative rounded-xl bg-[#090E18] border border-slate-800/90 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-800/80 bg-[#0D1424]">
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <span className="font-medium text-slate-100">Inclined Plane Dynamics</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="text-slate-400">{RAMP_LENGTH_M.toFixed(0)} m ramp</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="text-slate-400">+x down slope</span>
          </div>
          <button
            type="button"
            onClick={() => setShowComponents((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5 text-blue-400" />
            {showComponents ? 'Hide Fg Components' : 'Show Fg Components'}
          </button>
        </div>

        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="w-full h-auto block select-none"
          role="img"
          aria-label={`Inclined plane simulation with ${massKg} kg block on a ${angleDeg} degree slope`}
        >
          <defs>
            <pattern id="engGrid" width="24" height="24" patternUnits="userSpaceOnUse">
              <path
                d="M 24 0 L 0 0 0 24"
                fill="none"
                stroke="rgba(148, 163, 184, 0.07)"
                strokeWidth="1"
              />
            </pattern>
            <marker id="arrowAmber" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
              <path d="M 0 1 L 7 4 L 0 7 z" fill="#F59E0B" />
            </marker>
            <marker id="arrowBlue" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
              <path d="M 0 1 L 7 4 L 0 7 z" fill="#38BDF8" />
            </marker>
            <marker id="arrowPurple" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
              <path d="M 0 1 L 7 4 L 0 7 z" fill="#A78BFA" />
            </marker>
            <marker id="arrowMuted" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto">
              <path d="M 0 1 L 6 3.5 L 0 6 z" fill="#64748B" />
            </marker>
          </defs>

          <rect width={svgWidth} height={svgHeight} fill="url(#engGrid)" />

          {/* Ground baseline */}
          <line
            x1={40}
            y1={baseY}
            x2={520}
            y2={baseY}
            stroke="#334155"
            strokeWidth="2"
          />

          {/* Ramp wedge */}
          <polygon
            points={`${apexX},${baseY} ${baseRightX},${baseY} ${apexX},${apexY}`}
            fill="rgba(30, 41, 59, 0.65)"
            stroke="#475569"
            strokeWidth="2"
          />

          {/* Right angle marker */}
          <polyline
            points={`${apexX},${baseY - 12} ${apexX + 12},${baseY - 12} ${apexX + 12},${baseY}`}
            fill="none"
            stroke="#475569"
            strokeWidth="1.25"
          />

          {/* Angle arc at bottom-right vertex */}
          <path
            d={`M ${baseRightX - 38} ${baseY} A 38 38 0 0 1 ${baseRightX - 38 * ux} ${baseY - 38 * uy}`}
            fill="none"
            stroke="#60A5FA"
            strokeWidth="1.5"
          />
          <text
            x={baseRightX + 12}
            y={baseY - 8}
            fill="#93C5FD"
            fontSize="12"
            fontFamily="IBM Plex Mono, monospace"
          >
            θ={angleDegDisplay}°
          </text>

          {/* Coordinate axis indicator in top-right */}
          <g transform="translate(475, 58)">
            <line
              x1={0}
              y1={0}
              x2={ux * 34}
              y2={uy * 34}
              stroke="#64748B"
              strokeWidth="1.5"
              markerEnd="url(#arrowMuted)"
            />
            <line
              x1={0}
              y1={0}
              x2={nx * 34}
              y2={ny * 34}
              stroke="#64748B"
              strokeWidth="1.5"
              markerEnd="url(#arrowMuted)"
            />
            <text
              x={ux * 40}
              y={uy * 40 + 4}
              fill="#94A3B8"
              fontSize="11"
              fontFamily="IBM Plex Mono, monospace"
            >
              +x
            </text>
            <text
              x={nx * 40 - 4}
              y={ny * 40 - 4}
              fill="#94A3B8"
              fontSize="11"
              fontFamily="IBM Plex Mono, monospace"
            >
              +y
            </text>
          </g>

          {/* Sliding Block */}
          <g transform={`translate(${centerX}, ${centerY}) rotate(${angleDeg})`}>
            <rect
              x={-blockW / 2}
              y={-blockH / 2}
              width={blockW}
              height={blockH}
              rx={4}
              fill="#1E3A8A"
              stroke="#60A5FA"
              strokeWidth="2"
            />
            <text
              x={0}
              y={4}
              textAnchor="middle"
              fill="#EFF6FF"
              fontSize="11"
              fontWeight="600"
              fontFamily="IBM Plex Mono, monospace"
            >
              {massKg}kg
            </text>
          </g>

          {/* Gravity component guides (dashed) */}
          {showComponents && (
            <g opacity="0.85">
              <line
                x1={centerX}
                y1={centerY}
                x2={centerX + ux * fgParLen}
                y2={centerY + uy * fgParLen}
                stroke="#FBBF24"
                strokeWidth="1.5"
                strokeDasharray="4 3"
              />
              <line
                x1={centerX}
                y1={centerY}
                x2={centerX - nx * fgPerpLen}
                y2={centerY - ny * fgPerpLen}
                stroke="#FBBF24"
                strokeWidth="1.5"
                strokeDasharray="4 3"
              />
              <text
                x={centerX + ux * fgParLen + 6}
                y={centerY + uy * fgParLen + 12}
                fill="#FCD34D"
                fontSize="10"
                fontFamily="IBM Plex Mono, monospace"
              >
                Fg∥
              </text>
              <text
                x={centerX - nx * fgPerpLen - 26}
                y={centerY - ny * fgPerpLen + 10}
                fill="#FCD34D"
                fontSize="10"
                fontFamily="IBM Plex Mono, monospace"
              >
                Fg⊥
              </text>
            </g>
          )}

          {/* Gravity Vector Fg (straight down) */}
          <line
            x1={centerX}
            y1={centerY}
            x2={centerX}
            y2={centerY + fgLen}
            stroke="#F59E0B"
            strokeWidth="2.5"
            markerEnd="url(#arrowAmber)"
          />
          <text
            x={centerX + 7}
            y={centerY + fgLen - 2}
            fill="#FBBF24"
            fontSize="11"
            fontWeight="600"
            fontFamily="IBM Plex Mono, monospace"
          >
            Fg ({physics.fg.toFixed(1)} N)
          </text>

          {/* Normal Force Vector N (+y perpendicular) */}
          <line
            x1={centerX}
            y1={centerY}
            x2={centerX + nx * nLen}
            y2={centerY + ny * nLen}
            stroke="#38BDF8"
            strokeWidth="2.5"
            markerEnd="url(#arrowBlue)"
          />
          <text
            x={centerX + nx * nLen + 8}
            y={centerY + ny * nLen - 4}
            fill="#7DD3FC"
            fontSize="11"
            fontWeight="600"
            fontFamily="IBM Plex Mono, monospace"
          >
            N ({physics.normal.toFixed(1)} N)
          </text>

          {/* Friction Force Vector f (opposite motion / impending motion) */}
          {fLen > 0 && (
            <>
              <line
                x1={centerX}
                y1={centerY}
                x2={centerX + ux * fDir * fLen}
                y2={centerY + uy * fDir * fLen}
                stroke="#A78BFA"
                strokeWidth="2.5"
                markerEnd="url(#arrowPurple)"
              />
              <text
                x={centerX + ux * fDir * fLen - (fDir < 0 ? 48 : -8)}
                y={centerY + uy * fDir * fLen - 8}
                fill="#C4B5FD"
                fontSize="11"
                fontWeight="600"
                fontFamily="IBM Plex Mono, monospace"
              >
                {physics.regime === 'static_equilibrium' ? 'fs' : 'fk'} ({fMag.toFixed(1)} N)
              </text>
            </>
          )}

          {/* Center dot */}
          <circle cx={centerX} cy={centerY} r="3.5" fill="#F8FAFC" />
        </svg>

        {/* Live State & Prominent Elapsed Time Banner */}
        <div className="px-4 py-3 border-t border-slate-800/80 bg-[#0D1424] flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            {reachedBoundary ? (
              <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Simulation Complete</span>
              </div>
            ) : (
              <div className="text-xs font-medium text-slate-200">{physics.regimeLabel}</div>
            )}
            <div className="font-mono text-xs text-slate-400 tabular-nums">
              Δx = {displacementM.toFixed(2)} m · v = {velocityMs.toFixed(2)} m/s
              {reachedBoundary && ' · Click Play it out to replay'}
            </div>
          </div>

          <div className="text-right">
            <div className="text-[11px] text-slate-400">Elapsed Time</div>
            <div className="font-mono text-xl font-semibold text-blue-300 tabular-nums leading-tight">
              {elapsedSec.toFixed(2)} s
            </div>
          </div>
        </div>
      </div>

      {/* Playback Controls & Playback Speed */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handlePlayItOut}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-blue-600 hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" />
            Play it out
          </button>

          {isPlaying ? (
            <button
              type="button"
              onClick={() => setIsPlaying(false)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Pause className="w-4 h-4" />
              Pause
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (!reachedBoundary) setIsPlaying(true);
              }}
              disabled={reachedBoundary}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-100 border border-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
            >
              <Play className="w-4 h-4" />
              Play
            </button>
          )}

          <button
            type="button"
            onClick={() => resetSimulation()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            Reset
          </button>
        </div>

        <label className="flex items-center gap-3 rounded-lg bg-[#0D1424] border border-slate-800/90 px-3 py-2 min-w-[210px]">
          <span className="text-xs font-medium text-slate-300 whitespace-nowrap">
            Playback Speed
          </span>
          <input
            type="range"
            min={0.25}
            max={2}
            step={0.25}
            value={playbackSpeed}
            onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
            aria-label="Playback Speed"
            className="mech-slider w-24"
          />
          <span className="font-mono text-xs font-semibold text-purple-300 tabular-nums w-11 text-right">
            {Number(playbackSpeed.toFixed(2))}×
          </span>
        </label>
      </div>

      {/* Live Physics Telemetry Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="rounded-lg bg-[#0D1424] border border-slate-800/90 px-3 py-2.5">
          <div className="text-[11px] text-slate-400">Acceleration (aₓ)</div>
          <div className="font-mono text-base font-semibold text-blue-300 tabular-nums mt-0.5">
            {physics.accelSigned.toFixed(2)} m/s²
          </div>
        </div>
        <div className="rounded-lg bg-[#0D1424] border border-slate-800/90 px-3 py-2.5">
          <div className="text-[11px] text-slate-400">Net Force (Fnet,x)</div>
          <div className="font-mono text-base font-semibold text-slate-100 tabular-nums mt-0.5">
            {physics.netForceSigned.toFixed(1)} N
          </div>
        </div>
        <div className="rounded-lg bg-[#0D1424] border border-slate-800/90 px-3 py-2.5">
          <div className="text-[11px] text-slate-400">Normal Force (N)</div>
          <div className="font-mono text-base font-semibold text-sky-300 tabular-nums mt-0.5">
            {physics.normal.toFixed(1)} N
          </div>
        </div>
        <div className="rounded-lg bg-[#0D1424] border border-slate-800/90 px-3 py-2.5">
          <div className="text-[11px] text-slate-400">
            {physics.regime === 'static_equilibrium' ? 'Static Friction (fs)' : 'Kinetic Friction (fk)'}
          </div>
          <div className="font-mono text-base font-semibold text-purple-300 tabular-nums mt-0.5">
            {physics.frictionSigned.toFixed(1)} N
          </div>
        </div>
      </div>

      {/* Parameter Sliders */}
      <div className="rounded-xl bg-[#0D1424] border border-slate-800/90 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800/80 text-xs">
          <span className="text-slate-300">
            {questionParams
              ? typeof questionParams.massKg === 'number' &&
                typeof questionParams.angleDeg === 'number' &&
                typeof questionParams.muK === 'number'
                ? 'Initialized from question · Unstated values use example defaults'
                : 'Loaded from question · Missing parameters use example defaults'
              : 'Example defaults · Adjust sliders to explore'}
          </span>
          {(Math.abs(massKg - baseQuestionState.massKg) > 1e-4 ||
            angleDeg !== baseQuestionState.angleDeg ||
            Math.abs(muK - baseQuestionState.muK) > 1e-4 ||
            Math.abs(initialVelocity - baseQuestionState.initialVelocity) > 1e-4 ||
            linkStaticToKinetic !== baseQuestionState.linkStaticToKinetic ||
            Math.abs(customMuS - baseQuestionState.customMuS) > 1e-4) && (
            <button
              type="button"
              onClick={handleRestoreQuestionValues}
              className="text-xs font-medium text-blue-300 hover:text-blue-200 underline underline-offset-2 cursor-pointer"
            >
              {questionParams ? 'Restore question values' : 'Restore defaults'}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block space-y-1.5">
            <div className="flex items-center justify-between text-xs gap-2">
              <span className="text-slate-300 font-medium">
                Mass (m){' '}
                <span
                  className={
                    Math.abs(massKg - baseQuestionState.massKg) > 1e-4
                      ? 'text-purple-300 font-normal'
                      : typeof questionParams?.massKg === 'number'
                        ? 'text-blue-300 font-normal'
                        : 'text-slate-400 font-normal'
                  }
                >
                  ·{' '}
                  {Math.abs(massKg - baseQuestionState.massKg) > 1e-4
                    ? 'adjusted'
                    : typeof questionParams?.massKg === 'number'
                      ? 'from question'
                      : 'example default'}
                </span>
              </span>
              <span className="font-mono text-blue-300 tabular-nums shrink-0">
                {massKg.toFixed(1)} kg
              </span>
            </div>
            <input
              type="range"
              min={Math.min(1, Math.floor(baseQuestionState.massKg))}
              max={Math.max(50, Math.ceil(baseQuestionState.massKg / 10) * 10)}
              step={0.5}
              value={massKg}
              onChange={(e) => {
                const nextMass = Number(e.target.value);
                setMassKg(nextMass);
                persistManualChange({ massKg: nextMass });
                syncWhenNotPlaying();
              }}
              className="mech-slider"
            />
          </label>

          <label className="block space-y-1.5">
            <div className="flex items-center justify-between text-xs gap-2">
              <span className="text-slate-300 font-medium">
                Incline Angle (θ){' '}
                <span
                  className={
                    angleDeg !== baseQuestionState.angleDeg
                      ? 'text-purple-300 font-normal'
                      : typeof questionParams?.angleDeg === 'number'
                        ? 'text-blue-300 font-normal'
                        : 'text-slate-400 font-normal'
                  }
                >
                  ·{' '}
                  {angleDeg !== baseQuestionState.angleDeg
                    ? 'adjusted'
                    : typeof questionParams?.angleDeg === 'number'
                      ? 'from question'
                      : 'example default'}
                </span>
              </span>
              <span className="font-mono text-blue-300 tabular-nums shrink-0">
                {angleDeg}°
              </span>
            </div>
            <input
              type="range"
              min={Math.min(5, Math.max(1, baseQuestionState.angleDeg))}
              max={Math.max(60, Math.min(85, baseQuestionState.angleDeg))}
              step={1}
              value={angleDeg}
              onChange={(e) => {
                const nextAngle = Number(e.target.value);
                setAngleDeg(nextAngle);
                persistManualChange({ angleDeg: nextAngle });
                syncWhenNotPlaying();
              }}
              className="mech-slider"
            />
          </label>

          <label className="block space-y-1.5">
            <div className="flex items-center justify-between text-xs gap-2">
              <span className="text-slate-300 font-medium">
                Kinetic Friction (μk){' '}
                <span
                  className={
                    Math.abs(muK - baseQuestionState.muK) > 1e-4
                      ? 'text-purple-300 font-normal'
                      : typeof questionParams?.muK === 'number'
                        ? 'text-blue-300 font-normal'
                        : 'text-slate-400 font-normal'
                  }
                >
                  ·{' '}
                  {Math.abs(muK - baseQuestionState.muK) > 1e-4
                    ? 'adjusted'
                    : typeof questionParams?.muK === 'number'
                      ? 'from question'
                      : 'example default'}
                </span>
              </span>
              <span className="font-mono text-purple-300 tabular-nums shrink-0">
                {muK.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={Math.max(0.8, Math.ceil(baseQuestionState.muK * 10) / 10)}
              step={0.01}
              value={muK}
              onChange={(e) => {
                const nextK = Number(e.target.value);
                const nextCustomS = customMuS < nextK ? nextK : customMuS;
                setMuK(nextK);
                if (customMuS < nextK) setCustomMuS(nextK);
                persistManualChange({ muK: nextK, customMuS: nextCustomS });
                syncWhenNotPlaying();
              }}
              className="mech-slider"
            />
          </label>

          <label className="block space-y-1.5">
            <div className="flex items-center justify-between text-xs gap-2">
              <span className="text-slate-300 font-medium">
                Initial Velocity (v₀){' '}
                <span
                  className={
                    Math.abs(initialVelocity - baseQuestionState.initialVelocity) > 1e-4
                      ? 'text-purple-300 font-normal'
                      : typeof questionParams?.v0 === 'number'
                        ? 'text-blue-300 font-normal'
                        : 'text-slate-400 font-normal'
                  }
                >
                  ·{' '}
                  {Math.abs(initialVelocity - baseQuestionState.initialVelocity) > 1e-4
                    ? 'adjusted'
                    : typeof questionParams?.v0 === 'number'
                      ? 'from question'
                      : 'example default'}
                </span>
              </span>
              <span className="font-mono text-slate-200 tabular-nums shrink-0">
                {initialVelocity > 0 ? `+${initialVelocity.toFixed(1)}` : initialVelocity.toFixed(1)}{' '}
                m/s
              </span>
            </div>
            <input
              type="range"
              min={Math.min(-8, Math.floor(baseQuestionState.initialVelocity))}
              max={Math.max(8, Math.ceil(baseQuestionState.initialVelocity))}
              step={0.5}
              value={initialVelocity}
              onChange={(e) => {
                const nextV = Number(e.target.value);
                setInitialVelocity(nextV);
                persistManualChange({ initialVelocity: nextV });
                resetSimulation(nextV);
              }}
              className="mech-slider"
            />
          </label>
        </div>

        {/* Static Friction Control */}
        <div className="pt-2 border-t border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={linkStaticToKinetic}
              onChange={(e) => {
                const checked = e.target.checked;
                const nextCustomS = !checked && customMuS < muK ? muK : customMuS;
                setLinkStaticToKinetic(checked);
                if (!checked && customMuS < muK) {
                  setCustomMuS(muK);
                }
                persistManualChange({
                  linkStaticToKinetic: checked,
                  customMuS: nextCustomS,
                });
                syncWhenNotPlaying();
              }}
              className="rounded border-slate-700 bg-slate-900 text-blue-500 focus:ring-blue-500"
            />
            <span>Use μs = μk ({muK.toFixed(2)}) for static breakaway threshold</span>
          </label>

          {!linkStaticToKinetic && (
            <label className="flex items-center gap-3 sm:w-56">
              <span className="text-xs text-slate-400 whitespace-nowrap">μs:</span>
              <input
                type="range"
                min={muK}
                max={1.0}
                step={0.01}
                value={effectiveMuS}
                onChange={(e) => {
                  const nextS = Number(e.target.value);
                  setCustomMuS(nextS);
                  persistManualChange({ customMuS: nextS });
                  syncWhenNotPlaying();
                }}
                className="mech-slider"
              />
              <span className="font-mono text-xs text-purple-300 tabular-nums w-9 text-right">
                {effectiveMuS.toFixed(2)}
              </span>
            </label>
          )}
        </div>

        {/* Governing Equation Summary */}
        <div className="pt-2 border-t border-slate-800/80 text-xs font-mono text-slate-400 flex flex-wrap gap-x-5 gap-y-1">
          <span>Fg∥ = mg sin θ = {physics.fgParallel.toFixed(1)} N</span>
          <span>fs,max = μs N = {physics.fsMax.toFixed(1)} N</span>
          <span>fk = μk N = {physics.fkMag.toFixed(1)} N</span>
        </div>
      </div>
    </div>
  );
}
