import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import type {
  Kinematics1DSliderState,
  LoadedSimulationContext,
  SimulationParams,
} from '../types/mechsim.ts';

const MAX_TIME_S = 10.0;
const DEFAULT_X0 = 0;
const DEFAULT_V0 = 4.0;
const DEFAULT_ACCEL = -1.5;

function buildInitialKinematicsState(
  qp: SimulationParams | null
): Kinematics1DSliderState {
  return {
    x0: typeof qp?.x0 === 'number' ? Number(qp.x0.toFixed(1)) : DEFAULT_X0,
    v0: typeof qp?.v0 === 'number' ? Number(qp.v0.toFixed(1)) : DEFAULT_V0,
    accel: typeof qp?.accel === 'number' ? Number(qp.accel.toFixed(2)) : DEFAULT_ACCEL,
  };
}

interface Kinematics1DSimProps {
  simContext: LoadedSimulationContext | null;
  savedDraft?: Kinematics1DSliderState;
  onSaveDraft?: (sourceKey: string, state: Kinematics1DSliderState) => void;
}

export function Kinematics1DSim({
  simContext,
  savedDraft,
  onSaveDraft,
}: Kinematics1DSimProps) {
  const sourceKey = simContext?.sourceKey ?? 'manual';
  const questionParams = simContext?.questionParams ?? null;
  const baseQuestionState = useMemo(
    () => buildInitialKinematicsState(questionParams),
    [questionParams]
  );

  const initialSeed = savedDraft ?? baseQuestionState;

  const [x0, setX0] = useState<number>(initialSeed.x0);
  const [v0, setV0] = useState<number>(initialSeed.v0);
  const [accel, setAccel] = useState<number>(initialSeed.accel);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  const timeRef = useRef(0);
  const lastLoadedSourceKeyRef = useRef<string>(sourceKey);

  const resetSimulation = useCallback(() => {
    timeRef.current = 0;
    setElapsedSec(0);
    setIsPlaying(false);
  }, []);

  useEffect(() => {
    if (lastLoadedSourceKeyRef.current === sourceKey) return;
    lastLoadedSourceKeyRef.current = sourceKey;

    const targetState = savedDraft ?? buildInitialKinematicsState(questionParams);
    setX0(targetState.x0);
    setV0(targetState.v0);
    setAccel(targetState.accel);
    resetSimulation();
  }, [sourceKey, questionParams, savedDraft, resetSimulation]);

  const persistManualChange = useCallback(
    (patch: Partial<Kinematics1DSliderState>) => {
      if (!onSaveDraft) return;
      onSaveDraft(sourceKey, {
        x0,
        v0,
        accel,
        ...patch,
      });
    },
    [onSaveDraft, sourceKey, x0, v0, accel]
  );

  const handleRestoreQuestionValues = () => {
    const restored = buildInitialKinematicsState(questionParams);
    setX0(restored.x0);
    setV0(restored.v0);
    setAccel(restored.accel);
    resetSimulation();
    onSaveDraft?.(sourceKey, restored);
  };

  useEffect(() => {
    if (!isPlaying) return;

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;

      const nextT = Math.min(MAX_TIME_S, timeRef.current + dt);
      timeRef.current = nextT;
      setElapsedSec(nextT);

      if (nextT >= MAX_TIME_S) {
        setIsPlaying(false);
        return;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying]);

  const handlePlayItOut = () => {
    if (elapsedSec >= MAX_TIME_S - 0.01) {
      timeRef.current = 0;
      setElapsedSec(0);
    }
    setIsPlaying(true);
  };

  const currentX = x0 + v0 * elapsedSec + 0.5 * accel * elapsedSec * elapsedSec;
  const currentV = v0 + accel * elapsedSec;
  const displacement = currentX - x0;

  // Determine track bounds across [0, MAX_TIME_S] so the cart stays comfortably inside
  const { minTrackX, maxTrackX, xCurvePoints, vCurvePoints, minGraphV, maxGraphV } =
    useMemo(() => {
      const xs: number[] = [];
      const vs: number[] = [];
      const steps = 40;
      for (let i = 0; i <= steps; i += 1) {
        const t = (i / steps) * MAX_TIME_S;
        xs.push(x0 + v0 * t + 0.5 * accel * t * t);
        vs.push(v0 + accel * t);
      }
      const rawMinX = Math.min(-10, ...xs);
      const rawMaxX = Math.max(10, ...xs);
      const padX = Math.max(4, (rawMaxX - rawMinX) * 0.1);
      const minTX = Math.floor(rawMinX - padX);
      const maxTX = Math.ceil(rawMaxX + padX);

      const rawMinV = Math.min(-5, ...vs);
      const rawMaxV = Math.max(5, ...vs);
      const padV = Math.max(2, (rawMaxV - rawMinV) * 0.12);
      const minGV = rawMinV - padV;
      const maxGV = rawMaxV + padV;

      const xPts = xs
        .map((val, i) => {
          const px = 42 + (i / steps) * 206;
          const py = 280 - ((val - minTX) / (maxTX - minTX || 1)) * 90;
          return `${px.toFixed(1)},${py.toFixed(1)}`;
        })
        .join(' ');

      const vPts = vs
        .map((val, i) => {
          const px = 304 + (i / steps) * 214;
          const py = 280 - ((val - minGV) / (maxGV - minGV || 1)) * 90;
          return `${px.toFixed(1)},${py.toFixed(1)}`;
        })
        .join(' ');

      return {
        minTrackX: minTX,
        maxTrackX: maxTX,
        xCurvePoints: xPts,
        vCurvePoints: vPts,
        minGraphV: minGV,
        maxGraphV: maxGV,
      };
    }, [x0, v0, accel]);

  const mapTrackX = (xVal: number) =>
    44 + ((xVal - minTrackX) / (maxTrackX - minTrackX || 1)) * 472;

  const cartPx = mapTrackX(currentX);
  const originPx = mapTrackX(0);

  const velArrowPx = Math.sign(currentV) * Math.min(68, Math.abs(currentV) * 4.5);
  const accArrowPx = Math.sign(accel) * Math.min(58, Math.abs(accel) * 8);

  const curGraphXPx = 42 + (elapsedSec / MAX_TIME_S) * 206;
  const curGraphXPy = 280 - ((currentX - minTrackX) / (maxTrackX - minTrackX || 1)) * 90;

  const curGraphVPx = 304 + (elapsedSec / MAX_TIME_S) * 214;
  const curGraphVPy = 280 - ((currentV - minGraphV) / (maxGraphV - minGraphV || 1)) * 90;

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-xl bg-[#090E18] border border-slate-800/90 overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800/80 bg-[#0D1424] text-xs">
          <span className="font-medium text-slate-100">
            1D Constant-Acceleration Kinematics
          </span>
          <span className="font-mono text-slate-400 tabular-nums">
            t = {elapsedSec.toFixed(2)} / {MAX_TIME_S.toFixed(0)} s
          </span>
        </div>

        <svg
          viewBox="0 0 560 320"
          className="w-full h-auto block select-none"
          role="img"
          aria-label="One-dimensional constant acceleration motion track and position/velocity graphs"
        >
          <defs>
            <pattern id="kinGrid" width="24" height="24" patternUnits="userSpaceOnUse">
              <path
                d="M 24 0 L 0 0 0 24"
                fill="none"
                stroke="rgba(148, 163, 184, 0.07)"
                strokeWidth="1"
              />
            </pattern>
            <marker id="kVelArrow" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
              <path d="M 0 1 L 7 4 L 0 7 z" fill="#38BDF8" />
            </marker>
            <marker id="kAccArrow" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
              <path d="M 0 1 L 7 4 L 0 7 z" fill="#A78BFA" />
            </marker>
          </defs>

          <rect width="560" height="320" fill="url(#kinGrid)" />

          {/* 1D Track */}
          <line x1="44" y1="108" x2="516" y2="108" stroke="#475569" strokeWidth="2" />
          {/* Origin tick */}
          <line x1={originPx} y1="100" x2={originPx} y2="122" stroke="#64748B" strokeWidth="1.5" />
          <text
            x={originPx}
            y="136"
            textAnchor="middle"
            fill="#94A3B8"
            fontSize="10"
            fontFamily="IBM Plex Mono, monospace"
          >
            x=0
          </text>

          <text
            x="44"
            y="136"
            fill="#64748B"
            fontSize="10"
            fontFamily="IBM Plex Mono, monospace"
          >
            {minTrackX} m
          </text>
          <text
            x="516"
            y="136"
            textAnchor="end"
            fill="#64748B"
            fontSize="10"
            fontFamily="IBM Plex Mono, monospace"
          >
            {maxTrackX} m
          </text>

          {/* Moving Cart */}
          <rect
            x={cartPx - 18}
            y="82"
            width="36"
            height="24"
            rx="4"
            fill="#1E3A8A"
            stroke="#60A5FA"
            strokeWidth="2"
          />
          <circle cx={cartPx - 10} cy="108" r="3" fill="#94A3B8" />
          <circle cx={cartPx + 10} cy="108" r="3" fill="#94A3B8" />

          {/* Velocity arrow */}
          {Math.abs(velArrowPx) > 4 && (
            <>
              <line
                x1={cartPx}
                y1="66"
                x2={cartPx + velArrowPx}
                y2="66"
                stroke="#38BDF8"
                strokeWidth="2.5"
                markerEnd="url(#kVelArrow)"
              />
              <text
                x={cartPx + velArrowPx / 2}
                y="58"
                textAnchor="middle"
                fill="#7DD3FC"
                fontSize="10"
                fontFamily="IBM Plex Mono, monospace"
              >
                v={currentV.toFixed(1)}
              </text>
            </>
          )}

          {/* Acceleration arrow */}
          {Math.abs(accArrowPx) > 4 && (
            <>
              <line
                x1={cartPx}
                y1="42"
                x2={cartPx + accArrowPx}
                y2="42"
                stroke="#A78BFA"
                strokeWidth="2.5"
                markerEnd="url(#kAccArrow)"
              />
              <text
                x={cartPx + accArrowPx / 2}
                y="34"
                textAnchor="middle"
                fill="#C4B5FD"
                fontSize="10"
                fontFamily="IBM Plex Mono, monospace"
              >
                a={accel.toFixed(1)}
              </text>
            </>
          )}

          {/* Left Mini Graph: x(t) */}
          <rect
            x="42"
            y="188"
            width="206"
            height="94"
            fill="rgba(15, 23, 42, 0.75)"
            stroke="#1E293B"
          />
          <text
            x="48"
            y="179"
            fill="#93C5FD"
            fontSize="11"
            fontWeight="600"
            fontFamily="IBM Plex Mono, monospace"
          >
            Position x(t) [m]
          </text>
          <polyline fill="none" stroke="#3B82F6" strokeWidth="2" points={xCurvePoints} />
          <circle cx={curGraphXPx} cy={curGraphXPy} r="4" fill="#F8FAFC" stroke="#3B82F6" strokeWidth="2" />

          {/* Right Mini Graph: v(t) */}
          <rect
            x="304"
            y="188"
            width="214"
            height="94"
            fill="rgba(15, 23, 42, 0.75)"
            stroke="#1E293B"
          />
          <text
            x="310"
            y="179"
            fill="#C4B5FD"
            fontSize="11"
            fontWeight="600"
            fontFamily="IBM Plex Mono, monospace"
          >
            Velocity v(t) [m/s]
          </text>
          <polyline fill="none" stroke="#8B5CF6" strokeWidth="2" points={vCurvePoints} />
          <circle cx={curGraphVPx} cy={curGraphVPy} r="4" fill="#F8FAFC" stroke="#8B5CF6" strokeWidth="2" />
        </svg>
      </div>

      {/* Playback Controls */}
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
              if (elapsedSec < MAX_TIME_S) setIsPlaying(true);
            }}
            disabled={elapsedSec >= MAX_TIME_S}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-100 border border-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
          >
            <Play className="w-4 h-4" />
            Play
          </button>
        )}

        <button
          type="button"
          onClick={resetSimulation}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
          Reset
        </button>
      </div>

      {/* Telemetry Readout */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="rounded-lg bg-[#0D1424] border border-slate-800/90 px-3 py-2.5">
          <div className="text-[11px] text-slate-400">Position x(t)</div>
          <div className="font-mono text-base font-semibold text-blue-300 tabular-nums mt-0.5">
            {currentX.toFixed(2)} m
          </div>
        </div>
        <div className="rounded-lg bg-[#0D1424] border border-slate-800/90 px-3 py-2.5">
          <div className="text-[11px] text-slate-400">Velocity v(t)</div>
          <div className="font-mono text-base font-semibold text-purple-300 tabular-nums mt-0.5">
            {currentV.toFixed(2)} m/s
          </div>
        </div>
        <div className="rounded-lg bg-[#0D1424] border border-slate-800/90 px-3 py-2.5">
          <div className="text-[11px] text-slate-400">Displacement Δx</div>
          <div className="font-mono text-base font-semibold text-slate-100 tabular-nums mt-0.5">
            {displacement.toFixed(2)} m
          </div>
        </div>
      </div>

      {/* Parameter Sliders */}
      <div className="rounded-xl bg-[#0D1424] border border-slate-800/90 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800/80 text-xs">
          <span className="text-slate-300">
            {questionParams
              ? 'Loaded from question · Missing parameters use example defaults'
              : 'Example defaults · Adjust sliders to explore'}
          </span>
          {(Math.abs(x0 - baseQuestionState.x0) > 1e-4 ||
            Math.abs(v0 - baseQuestionState.v0) > 1e-4 ||
            Math.abs(accel - baseQuestionState.accel) > 1e-4) && (
            <button
              type="button"
              onClick={handleRestoreQuestionValues}
              className="text-xs font-medium text-blue-300 hover:text-blue-200 underline underline-offset-2 cursor-pointer"
            >
              {questionParams ? 'Restore question values' : 'Restore defaults'}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label className="block space-y-1.5">
            <div className="flex items-center justify-between text-xs gap-1">
              <span className="text-slate-300 font-medium">
                Initial x₀{' '}
                <span
                  className={
                    Math.abs(x0 - baseQuestionState.x0) > 1e-4
                      ? 'text-purple-300 font-normal'
                      : typeof questionParams?.x0 === 'number'
                        ? 'text-blue-300 font-normal'
                        : 'text-slate-400 font-normal'
                  }
                >
                  ·{' '}
                  {Math.abs(x0 - baseQuestionState.x0) > 1e-4
                    ? 'adjusted'
                    : typeof questionParams?.x0 === 'number'
                      ? 'question'
                      : 'default'}
                </span>
              </span>
              <span className="font-mono text-blue-300 tabular-nums shrink-0">
                {x0.toFixed(1)} m
              </span>
            </div>
            <input
              type="range"
              min={Math.min(-10, Math.floor(baseQuestionState.x0 / 5) * 5)}
              max={Math.max(10, Math.ceil(baseQuestionState.x0 / 5) * 5)}
              step={0.5}
              value={x0}
              onChange={(e) => {
                const nextX0 = Number(e.target.value);
                setX0(nextX0);
                persistManualChange({ x0: nextX0 });
                resetSimulation();
              }}
              className="mech-slider"
            />
          </label>

          <label className="block space-y-1.5">
            <div className="flex items-center justify-between text-xs gap-1">
              <span className="text-slate-300 font-medium">
                Initial v₀{' '}
                <span
                  className={
                    Math.abs(v0 - baseQuestionState.v0) > 1e-4
                      ? 'text-purple-300 font-normal'
                      : typeof questionParams?.v0 === 'number'
                        ? 'text-blue-300 font-normal'
                        : 'text-slate-400 font-normal'
                  }
                >
                  ·{' '}
                  {Math.abs(v0 - baseQuestionState.v0) > 1e-4
                    ? 'adjusted'
                    : typeof questionParams?.v0 === 'number'
                      ? 'question'
                      : 'default'}
                </span>
              </span>
              <span className="font-mono text-blue-300 tabular-nums shrink-0">
                {v0.toFixed(1)} m/s
              </span>
            </div>
            <input
              type="range"
              min={Math.min(-10, Math.floor(baseQuestionState.v0 / 5) * 5)}
              max={Math.max(10, Math.ceil(baseQuestionState.v0 / 5) * 5)}
              step={0.5}
              value={v0}
              onChange={(e) => {
                const nextV0 = Number(e.target.value);
                setV0(nextV0);
                persistManualChange({ v0: nextV0 });
                resetSimulation();
              }}
              className="mech-slider"
            />
          </label>

          <label className="block space-y-1.5">
            <div className="flex items-center justify-between text-xs gap-1">
              <span className="text-slate-300 font-medium">
                Acceleration a{' '}
                <span
                  className={
                    Math.abs(accel - baseQuestionState.accel) > 1e-4
                      ? 'text-purple-300 font-normal'
                      : typeof questionParams?.accel === 'number'
                        ? 'text-blue-300 font-normal'
                        : 'text-slate-400 font-normal'
                  }
                >
                  ·{' '}
                  {Math.abs(accel - baseQuestionState.accel) > 1e-4
                    ? 'adjusted'
                    : typeof questionParams?.accel === 'number'
                      ? 'question'
                      : 'default'}
                </span>
              </span>
              <span className="font-mono text-purple-300 tabular-nums shrink-0">
                {accel.toFixed(2)} m/s²
              </span>
            </div>
            <input
              type="range"
              min={Math.min(-5, Math.floor(baseQuestionState.accel))}
              max={Math.max(5, Math.ceil(baseQuestionState.accel))}
              step={0.25}
              value={accel}
              onChange={(e) => {
                const nextAccel = Number(e.target.value);
                setAccel(nextAccel);
                persistManualChange({ accel: nextAccel });
                resetSimulation();
              }}
              className="mech-slider"
            />
          </label>
        </div>

        <div className="pt-2 border-t border-slate-800/80 text-xs font-mono text-slate-400 flex flex-wrap gap-x-5 gap-y-1">
          <span>x(t) = x₀ + v₀t + ½at²</span>
          <span>v(t) = v₀ + at</span>
          <span>v² = v₀² + 2aΔx</span>
        </div>
      </div>
    </div>
  );
}
