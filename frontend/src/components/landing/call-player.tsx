'use client';

import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { CALL, MOMENTS, STATUS_LABEL, clock, type CallTurn } from '@/lib/landing-call';
import { Wave } from './call-player-wave';
import './call-player.css';

// The resting frame: frozen right after the line that breaks a rule.
const CONFIRMED = Math.max(0, MOMENTS.findIndex(moment => moment.status === 'confirmed'));
const REST = MOMENTS[CONFIRMED].foundAt;

// React only needs to hear about the moments where something on screen changes.
const CHANGES = [...new Set([
  0, CALL.duration, ...Array.from({ length: Math.floor(CALL.duration) + 1 }, (_, second) => second),
  ...CALL.turns.flatMap(turn => [turn.start, ...turn.words.flatMap(word => [word.start, word.end])]),
  ...MOMENTS.flatMap(moment => [moment.end, moment.foundAt]),
])].sort((a, b) => a - b);
const lastChange = (time: number) => CHANGES.findLast(change => change <= time) ?? 0;

const MARKS = Array.from({ length: Math.floor(CALL.duration / 5) + 1 }, (_, i) => i * 5);
const share = (seconds: number) => `${(seconds / CALL.duration) * 100}%`;
const valueText = (time: number) => `${clock(time)} of ${clock(CALL.duration)}`;
const SPEAKER = { agent: 'Agent', caller: 'Caller' } as const;
const FAILED = 'Your browser couldn’t play the recording. The whole call is written out below.';

type Mode = 'rest' | 'playing' | 'paused' | 'ended';

function Line({ turn, index, at }: { turn: CallTurn; index: number; at: number }) {
  const moment = MOMENTS.find(item => item.turn === index && item.quote && at >= item.end);
  const from = moment?.quote ? turn.text.indexOf(moment.quote) : -1;
  const words = turn.words.map((word, i) => ({
    ...word,
    offset: turn.words.slice(0, i).reduce((sum, before) => sum + before.text.length + 1, 0),
  }));
  const inQuote = (offset: number) => from >= 0 && offset >= from && offset < from + moment!.quote!.length;
  const spoken = (list: typeof words) => list.map((word, i) => <span key={word.offset}>
    {i > 0 && ' '}<span className="cp-word" data-said={at >= word.start || undefined}>{word.text}</span>
  </span>);
  const before = words.filter(word => from < 0 || word.offset < from);
  const quoted = words.filter(word => inQuote(word.offset));
  const after = words.filter(word => from >= 0 && word.offset >= from && !inQuote(word.offset));

  return <p className="cp-line">
    {spoken(before)}
    {quoted.length > 0 && <>{before.length > 0 && ' '}<mark className="lp-mark" data-status={moment!.status}>{spoken(quoted)}</mark></>}
    {after.length > 0 && <> {spoken(after)}</>}
  </p>;
}

export function CallPlayer() {
  const audio = useRef<HTMLAudioElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const range = useRef<HTMLInputElement>(null);
  const time = useRef(REST);
  const [at, setAt] = useState(REST);
  const [mode, setMode] = useState<Mode>('rest');
  const [picked, setPicked] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [size, setSize] = useState({ width: 1440, height: 196 });

  /** Moves the playhead. Per frame this only writes to the DOM. */
  const paint = useCallback((next: number) => {
    time.current = next;
    track.current?.style.setProperty('--p', String(next / CALL.duration));
    if (range.current) {
      range.current.value = String(next);
      range.current.setAttribute('aria-valuetext', valueText(next));
    }
    setAt(lastChange(next));
  }, []);

  const fail = useCallback(() => {
    audio.current?.pause();
    setMode('rest');
    setPicked(null);
    setFailed(true);
    paint(REST);
  }, [paint]);

  const seek = (next: number) => {
    const clamped = Math.min(CALL.duration, Math.max(0, next));
    // Before the file has loaded this sets where playback will start.
    if (audio.current) audio.current.currentTime = clamped;
    paint(clamped);
  };

  const play = () => {
    const element = audio.current;
    if (!element) return;
    setFailed(false);
    if (element.error) element.load();
    element.currentTime = time.current;
    setMode('playing');
    // A pause pressed while the file is still loading rejects with AbortError; that is not a failure.
    element.play().catch((error: unknown) => { if ((error as Error).name !== 'AbortError') fail(); });
  };

  const toggle = () => {
    if (mode === 'playing') {
      audio.current?.pause();
      setMode('paused');
      return;
    }
    if (mode === 'rest' || mode === 'ended' || time.current > CALL.duration - 0.1) {
      setPicked(null);
      seek(0);
    }
    play();
  };

  const scrub = (next: number) => {
    setPicked(null);
    setMode(current => current === 'playing' ? current : 'paused');
    seek(next);
  };

  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -5, PageUp: 5 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    scrub(time.current + step);
  };

  useEffect(() => {
    if (mode !== 'playing') return;
    let frame = 0;
    const tick = () => {
      const element = audio.current;
      if (element && element.readyState > 0 && !element.seeking && !element.paused) paint(element.currentTime);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [mode, paint]);

  useEffect(() => {
    const element = track.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      const wave = element.querySelector<HTMLElement>('.cp-wave');
      if (wave) setSize({ width: Math.round(wave.clientWidth), height: Math.round(wave.clientHeight) });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const resting = mode === 'rest';
  const found = MOMENTS.map(moment => resting || at >= moment.foundAt);
  // The last finding reached stays open, unless the visitor picked one and nothing newer has arrived.
  const latest = MOMENTS.reduce((best, moment, i) => at >= moment.foundAt && (best < 0 || moment.foundAt > MOMENTS[best].foundAt) ? i : best, -1);
  const active = resting ? CONFIRMED
    : picked !== null && !(latest >= 0 && MOMENTS[latest].foundAt > MOMENTS[picked].foundAt) ? picked : latest;
  const turn = Math.max(0, CALL.turns.findLastIndex(item => item.start <= at));
  const label = mode === 'playing' ? 1 : mode === 'ended' ? 2 : 0;

  return <section className="cp" aria-label="The sample call" data-live={!resting || undefined}>
    <audio
      ref={audio} preload="none" src={CALL.audio}
      onError={fail}
      onPlay={() => setMode('playing')}
      onPause={() => { if (!audio.current?.ended) setMode(current => current === 'playing' ? 'paused' : current); }}
      onLoadedMetadata={() => { const element = audio.current!; if (Math.abs(element.currentTime - time.current) > 0.05) element.currentTime = time.current; }}
      onTimeUpdate={() => { const element = audio.current!; if (!element.paused && !element.seeking) paint(element.currentTime); }}
      onEnded={() => { paint(CALL.duration); setMode('ended'); }}
    />

    <div className="cp-track" ref={track} style={{ '--p': REST / CALL.duration } as CSSProperties}>
      {MOMENTS.map((moment, i) => <div key={moment.id} className="cp-block" data-status={moment.status} data-on={found[i] || undefined}
        style={{ left: share(moment.start), width: share(moment.end - moment.start) }} />)}
      <Wave width={size.width} height={size.height} shown={found.map(Number).join('')} />
      <div className="cp-head" aria-hidden="true" />
      {MOMENTS.map((moment, i) => <div key={moment.id} className="cp-flag" aria-hidden="true" data-status={moment.status} data-on={found[i] || undefined}
        style={{ left: `max(12px, ${share(moment.start)})` }}><span className="lp-time">{clock(moment.start)}</span> {moment.label}</div>)}
      <div className="cp-marks" aria-hidden="true">
        {MARKS.map(second => <span key={second} className="lp-time" style={{ left: share(second) }}>{clock(second)}</span>)}
      </div>
      <input
        ref={range} className="cp-range" type="range" min={0} max={CALL.duration} step="any" defaultValue={REST}
        aria-label="Position in the call" aria-valuetext={valueText(REST)}
        onChange={event => scrub(Number(event.target.value))} onKeyDown={onKey}
      />
    </div>

    <div className="lp-wrap">
      <div className="cp-bar">
        <button type="button" className="lp-btn cp-play" onClick={toggle}>
          <span className="cp-icon" data-icon={mode === 'playing' ? 'pause' : 'play'} aria-hidden="true" />
          <span className="cp-stack">
            {['Play the call', 'Pause', 'Play it again'].map((text, i) => <span key={text} data-off={i !== label || undefined} aria-hidden={i !== label || undefined}>{text}</span>)}
          </span>
        </button>
        <span className="lp-time cp-clock">{clock(at)} / {clock(CALL.duration)}</span>
        <div className="cp-note">
          <span data-off={failed || undefined} aria-hidden={failed || undefined}>Both voices are computer-generated.</span>
          <span data-off aria-hidden="true">{FAILED}</span>
          <span role="status" className="cp-error">{failed ? FAILED : ''}</span>
        </div>
      </div>

      <div className="cp-columns">
        <div className="cp-caption">
          {CALL.turns.map((item, i) => <div key={item.start} data-off={i !== turn || undefined} aria-hidden={i !== turn || undefined}>
            <span className="cp-who">{SPEAKER[item.speaker]}, {clock(item.start)}</span>
            <Line turn={item} index={i} at={i === turn ? at : 0} />
          </div>)}
        </div>

        <div>
          <ul className="cp-rules">
            {MOMENTS.map((moment, i) => <li key={moment.id} data-active={active === i || undefined}>
              <button
                type="button" className="cp-row"
                aria-label={`Hear it at ${clock(moment.start)}: ${found[i] ? moment.label : moment.rule}`}
                aria-describedby={`cp-state-${moment.id}`} aria-current={active === i || undefined}
                onClick={() => { setPicked(i); seek(moment.start - 0.4); play(); }}
              >
                <span className="lp-time">{clock(moment.start)}</span>
                <span className="cp-stack cp-name">
                  <span data-off={found[i] || undefined}>{moment.rule}</span>
                  <span data-off={!found[i] || undefined} className="cp-in">{moment.label}</span>
                </span>
                <span className="cp-stack cp-state" id={`cp-state-${moment.id}`}>
                  <span data-off={found[i] || undefined} className="cp-listening">Listening</span>
                  <span data-off={!found[i] || undefined} className="lp-chip cp-in" data-status={moment.status}>{STATUS_LABEL[moment.status]}</span>
                </span>
              </button>
            </li>)}
          </ul>
          <div className="cp-reason">
            {MOMENTS.map((moment, i) => <p key={moment.id} data-off={active !== i || undefined} aria-hidden={active !== i || undefined}>
              <span data-off={!found[i] || undefined}>{moment.rule} </span>{moment.why}
            </p>)}
          </div>
        </div>
      </div>
    </div>
  </section>;
}
