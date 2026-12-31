import { Component, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from './supabaseClient';
import { useTheme } from './ThemeContext';

export const FT_POSITION = { x: 50, y: 81 };
export const SHOT_KEYS = ["3PM", "3PA", "2PM", "2PA"];

export const STAT_DEFS = [
  { key: "3PM", label: "3PT Make", abbr: "3PM", value: 4,  group: "Scoring" },
  { key: "3PA", label: "3PT Miss", abbr: "3PA", value: -2, group: "Scoring" },
  { key: "2PM", label: "2PT Make", abbr: "2PM", value: 3,  group: "Scoring" },
  { key: "2PA", label: "2PT Miss", abbr: "2PA", value: -2, group: "Scoring" },
  { key: "FTM", label: "FT Make",  abbr: "FTM", value: 1,  group: "Scoring" },
  { key: "FTA", label: "FT Miss",  abbr: "FTA", value: -2, group: "Scoring" },
  { key: "O",   label: "OFF Reb",  abbr: "OFF", value: 3,  group: "Rebounds" },
  { key: "D",   label: "DEF Reb",  abbr: "DEF", value: 2,  group: "Rebounds" },
  { key: "TO",  label: "Turnover", abbr: "TO",  value: -3, group: "Minus" },
  { key: "CHG_comm", label: "CHG Comm",   abbr: "CHG", value: -2, group: "Minus" },
  { key: "AP",  label: "Allow Pen",abbr: "AP",  value: -2, group: "Minus" },
  { key: "PF",  label: "Player Foul", abbr: "PF", value: -1, group: "Minus" },
  { key: "STL", label: "Steal",    abbr: "STL", value: 3,  group: "Recoveries" },
  { key: "DF",  label: "Deflection",abbr: "DFL", value: 1, group: "Recoveries" },
  { key: "FE",  label: "Forced Err",abbr: "FE",  value: 1, group: "Recoveries" },
  { key: "AST", label: "Assist",   abbr: "AST", value: 2,  group: "Plus" },
  { key: "ACG", label: "Att. CHG", abbr: "ACG", value: 1,  group: "Plus" },
  { key: "CHG_taken", label: "CHG Taken", abbr: "CHG+", value: 4, group: "Plus" },
  { key: "BS",  label: "Block",    abbr: "BLK", value: 1,  group: "Plus" },
  { key: "HP",  label: "Hustle",   abbr: "HP",  value: 1,  group: "Plus" },
  { key: "pass_pos", label: "Good Pass", abbr: "PASS+", value: 1,  group: "Special", pairId: "pass" },
  { key: "pass_neg", label: "Bad Pass",  abbr: "PASS-", value: -1, group: "Special", pairId: "pass" },
  { key: "close_pos", label: "Good Close", abbr: "CLS+", value: 1,  group: "Special", pairId: "close" },
  { key: "close_neg", label: "Bad Close",  abbr: "CLS-", value: -1, group: "Special", pairId: "close" },
  { key: "help_pos", label: "Good Help", abbr: "HLP+", value: 1,  group: "Special", pairId: "help" },
  { key: "help_neg", label: "Bad Help",  abbr: "HLP-", value: -1, group: "Special", pairId: "help" },
];
export const GROUPS = ["Scoring", "Rebounds", "Minus", "Recoveries", "Plus", "Special"];

const BUILT_IN_STAT_DEFS = STAT_DEFS.map(d => ({ ...d }));

export function applyStatDefs(savedDefs) {
  if (!savedDefs || savedDefs.length === 0) {
    STAT_DEFS.length = 0;
    STAT_DEFS.push(...BUILT_IN_STAT_DEFS.map(d => ({ ...d })));
    return;
  }
  const overridesByKey = {};
  const customDefs = [];
  savedDefs.forEach(d => {
    const isBuiltIn = BUILT_IN_STAT_DEFS.some(base => base.key === d.key);
    if (isBuiltIn) overridesByKey[d.key] = d;
    else customDefs.push(d);
  });
  const merged = BUILT_IN_STAT_DEFS.map(base => overridesByKey[base.key] ? { ...base, ...overridesByKey[base.key] } : { ...base });
  STAT_DEFS.length = 0;
  STAT_DEFS.push(...merged, ...customDefs);
}

export const GAME_FORMAT_PRESETS = [
  { key: "hs_q8",  label: "HS — 4x8min Qtrs", periods: 4, periodLabel: "Quarter", minutes: 8, otMinutes: 4 },
  { key: "q10",    label: "Summer — 4x10min Qtrs", periods: 4, periodLabel: "Quarter", minutes: 10, otMinutes: 4 },
  { key: "half16", label: "Off — 2x16min Halves", periods: 2, periodLabel: "Half", minutes: 16, otMinutes: 4 },
  { key: "half18", label: "Off — 2x18min Halves", periods: 2, periodLabel: "Half", minutes: 18, otMinutes: 4 },
  { key: "half20", label: "Off — 2x20min Halves", periods: 2, periodLabel: "Half", minutes: 20, otMinutes: 4 }
];

export function emptyPlayerStats() {
  const s = {};
  STAT_DEFS.forEach(d => { s[d.key] = 0; });
  return s;
}

export function calcPts(stats) {
  return (stats["3PM"] || 0) * 3 + (stats["2PM"] || 0) * 2 + (stats["FTM"] || 0);
}
export function calcEff(stats) {
  return STAT_DEFS.reduce((sum, d) => sum + (stats[d.key] || 0) * d.value, 0);
}
export function pct(made, att) {
  return att === 0 ? '—' : Math.round((made / att) * 100) + '%';
}

export function CourtSVG({ shots, onTap, interactive, courtColor, laneColor }) {
  const getCoords = (e) => {
    const svg = e.currentTarget;
    const rect = svg.getBoundingClientRect();
    const clientX = (e.touches && e.touches.length > 0) ? e.touches[0].clientX : e.clientX;
    const clientY = (e.touches && e.touches.length > 0) ? e.touches[0].clientY : e.clientY;
    return { x: ((clientX - rect.left) / rect.width) * 100, y: ((clientY - rect.top) / rect.height) * 100 };
  };
  const handleClick = (e) => { if (!interactive) return; const c = getCoords(e); onTap(c.x, c.y); };
  const handleTouch = (e) => { if (!interactive) return; e.preventDefault(); const c = getCoords(e); onTap(c.x, c.y); };

  return (
    <svg viewBox="0 0 500 470" onClick={handleClick} onTouchStart={handleTouch}
      style={{ width: '100%', background: courtColor || '#c8922a', borderRadius: 10, cursor: interactive ? 'crosshair' : 'default', touchAction: 'none', display: 'block', userSelect: 'none' }}>
      <rect x="10" y="10" width="480" height="450" fill={courtColor || '#c8922a'} stroke="#fff" strokeWidth="3" rx="4" />
      <rect x="170" y="10" width="160" height="190" fill={laneColor || '#a06414'} stroke="#fff" strokeWidth="2.5" />
      <line x1="170" y1="200" x2="330" y2="200" stroke="#fff" strokeWidth="2.5" />
      <path d="M170 200 A80 80 0 0 0 330 200" fill="none" stroke="#fff" strokeWidth="2.5" strokeDasharray="8 5" />
      <path d="M170 200 A80 80 0 0 1 330 200" fill="none" stroke="#fff" strokeWidth="2.5" />
      <line x1="210" y1="42" x2="290" y2="42" stroke="#fff" strokeWidth="4" />
      <circle cx="250" cy="58" r="16" fill="none" stroke="#fff" strokeWidth="2.5" />
      <circle cx="250" cy="58" r="3" fill="#fff" />
      <path d="M216 58 A34 34 0 0 0 284 58" fill="none" stroke="#fff" strokeWidth="2" />
      <line x1="30" y1="10" x2="30" y2="200" stroke="#fff" strokeWidth="2.5" />
      <line x1="470" y1="10" x2="470" y2="200" stroke="#fff" strokeWidth="2.5" />
      <path d="M30 200 A237 237 0 0 0 470 200" fill="none" stroke="#fff" strokeWidth="2.5" />
      <line x1="10" y1="455" x2="490" y2="455" stroke="#fff" strokeWidth="2.5" />
      <path d="M195 455 A55 55 0 0 1 305 455" fill="none" stroke="#fff" strokeWidth="2" strokeDasharray="6 4" />
      {(shots || []).map((s, i) => {
        const dx = s.x * 5, dy = s.y * 4.7;
        return (
          <g key={i}>
            <circle cx={dx} cy={dy} r="12" fill={s.make ? 'rgba(74,222,128,0.88)' : 'rgba(239,68,68,0.88)'} stroke={s.make ? '#16a34a' : '#dc2626'} strokeWidth="2.5" />
            {s.make
              ? <text x={dx} y={dy + 4} textAnchor="middle" fontSize="12" fill="#fff" fontWeight="900">{'\u2713'}</text>
              : (<>
                  <line x1={dx - 6} y1={dy - 6} x2={dx + 6} y2={dy + 6} stroke="#fff" strokeWidth="2.5" />
                  <line x1={dx + 6} y1={dy - 6} x2={dx - 6} y2={dy + 6} stroke="#fff" strokeWidth="2.5" />
                </>)
            }
          </g>
        );
      })}
    </svg>
  );
}

function MiniCourtSVG({ courtColor, laneColor }) {
  return (
    <svg viewBox="0 0 300 260" style={{ width: '100%', display: 'block', background: courtColor || '#c8922a', borderRadius: 8 }}>
      <rect x="5" y="5" width="290" height="250" fill={courtColor || '#c8922a'} stroke="#fff" strokeWidth="2" rx="3" />
      <rect x="100" y="5" width="100" height="115" fill={laneColor || '#a06414'} stroke="#fff" strokeWidth="1.5" />
      <line x1="100" y1="120" x2="200" y2="120" stroke="#fff" strokeWidth="1.5" />
      <path d="M100 120 A50 50 0 0 1 200 120" fill="none" stroke="#fff" strokeWidth="1.5" />
      <path d="M100 120 A50 50 0 0 0 200 120" fill="none" stroke="#fff" strokeWidth="1.5" strokeDasharray="5 3" />
      <line x1="125" y1="20" x2="175" y2="20" stroke="#fff" strokeWidth="2.5" />
      <circle cx="150" cy="32" r="10" fill="none" stroke="#fff" strokeWidth="1.5" />
      <circle cx="150" cy="32" r="2" fill="#fff" />
      <path d="M129 32 A21 21 0 0 0 171 32" fill="none" stroke="#fff" strokeWidth="1.5" />
      <line x1="18" y1="5" x2="18" y2="120" stroke="#fff" strokeWidth="1.5" />
      <line x1="282" y1="5" x2="282" y2="120" stroke="#fff" strokeWidth="1.5" />
      <path d="M18 120 A145 145 0 0 0 282 120" fill="none" stroke="#fff" strokeWidth="1.5" />
      <line x1="5" y1="252" x2="295" y2="252" stroke="#fff" strokeWidth="1.5" />
      <path d="M115 252 A35 35 0 0 1 185 252" fill="none" stroke="#fff" strokeWidth="1.5" strokeDasharray="4 3" />
    </svg>
  );
}

export function ShotChartView({ players, shotLog, opponent, court, lane, onClose }) {
  const [chartMode, setChartMode] = useState('team');
  const [chartPlayer, setChartPlayer] = useState(players[0]?.id || null);
  const [chartPeriod, setChartPeriod] = useState('all');

  const periodsWithShots = [...new Set(shotLog.map(s => s.period).filter(p => p != null))].sort((a, b) => a - b);
  const periodLabel = (p) => `Q${p}`;

  const byMode = chartMode === 'team' ? shotLog.filter(s => s.playerId !== 'OPP')
    : chartMode === 'opp' ? shotLog.filter(s => s.playerId === 'OPP')
    : shotLog.filter(s => s.playerId === chartPlayer);
  const shots = chartPeriod !== 'all' ? byMode.filter(s => s.period === chartPeriod) : byMode;
  const makes = shots.filter(s => s.make).length;
  const att = shots.length;
  const threes = shots.filter(s => s.statKey === '3PM' || s.statKey === '3PA');
  const threeMakes = threes.filter(s => s.make).length;

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', zIndex: 300, display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', background: '#0d1b2e', borderBottom: '1px solid #243d6b', flexShrink: 0 }}>
        <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: '#e8edf5', fontSize: 14, fontWeight: 700, cursor: 'pointer', padding: 6 }}>✕ Close</button>
        <div style={{ color: '#e8edf5', fontWeight: 700, fontSize: 13 }}>Shot Chart</div>
      </div>
      <div style={{ flex: 1, overflow: 'auto', padding: 14 }}>
        <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          {[['player', 'Player'], ['team', 'Team'], ['opp', opponent?.name || 'Opponent']].map(([key, label]) => (
            <button key={key} onClick={() => setChartMode(key)}
              style={{ flex: 1, padding: '8px 6px', borderRadius: 8, border: chartMode === key ? '1px solid #c8a84b' : '1px solid #243d6b', background: chartMode === key ? 'rgba(200,168,75,0.15)' : 'rgba(255,255,255,0.05)', color: chartMode === key ? '#c8a84b' : '#e8edf5', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
              {label}
            </button>
          ))}
        </div>

        {chartMode === 'player' && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
            {players.map(p => (
              <button key={p.id} onClick={() => setChartPlayer(p.id)}
                style={{ padding: '6px 12px', borderRadius: 8, border: p.id === chartPlayer ? '1px solid #c8a84b' : '1px solid #243d6b', background: p.id === chartPlayer ? 'rgba(200,168,75,0.15)' : 'rgba(255,255,255,0.05)', color: p.id === chartPlayer ? '#c8a84b' : '#e8edf5', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
                {p.name}
              </button>
            ))}
          </div>
        )}

        {periodsWithShots.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
            <button onClick={() => setChartPeriod('all')}
              style={{ padding: '6px 12px', borderRadius: 8, border: chartPeriod === 'all' ? '1px solid #c8a84b' : '1px solid #243d6b', background: chartPeriod === 'all' ? 'rgba(200,168,75,0.15)' : 'rgba(255,255,255,0.05)', color: chartPeriod === 'all' ? '#c8a84b' : '#e8edf5', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
              Full Game
            </button>
            {periodsWithShots.map(p => (
              <button key={p} onClick={() => setChartPeriod(p)}
                style={{ padding: '6px 12px', borderRadius: 8, border: chartPeriod === p ? '1px solid #c8a84b' : '1px solid #243d6b', background: chartPeriod === p ? 'rgba(200,168,75,0.15)' : 'rgba(255,255,255,0.05)', color: chartPeriod === p ? '#c8a84b' : '#e8edf5', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
                {periodLabel(p)}
              </button>
            ))}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 6, marginBottom: 12 }}>
          {[
            { l: 'SHOTS', v: att },
            { l: 'MAKES', v: makes },
            { l: 'FG%', v: att === 0 ? '—' : Math.round((makes / att) * 100) + '%' },
            { l: '3P%', v: threes.length === 0 ? '—' : Math.round((threeMakes / threes.length) * 100) + '%' },
          ].map(i => (
            <div key={i.l} style={{ background: '#162d50', borderRadius: 9, padding: '8px 4px', textAlign: 'center', border: '1px solid #243d6b' }}>
              <div style={{ fontSize: 10, color: '#8a99b8', fontWeight: 700 }}>{i.l}</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: '#e8edf5' }}>{i.v}</div>
            </div>
          ))}
        </div>

        <CourtSVG shots={shots} interactive={false} courtColor={court} laneColor={lane} />

        <div style={{ display: 'flex', gap: 14, justifyContent: 'center', marginTop: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, color: '#8a99b8' }}>
            <div style={{ width: 13, height: 13, borderRadius: '50%', background: 'rgba(74,222,128,0.85)', border: '2px solid #22c55e' }} />Make
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, color: '#8a99b8' }}>
            <div style={{ width: 13, height: 13, borderRadius: '50%', background: 'rgba(239,68,68,0.85)', border: '2px solid #dc2626' }} />Miss
          </div>
        </div>
      </div>
    </div>
  );
}

// Catches any error inside the box score so it shows a message instead of kicking the coach out of the game
class BoxScoreBoundary extends Component {
  constructor(props) { super(props); this.state = { err: null }; }
  static getDerivedStateFromError(err) { return { err }; }
  render() {
    if (this.state.err) {
      return (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div style={{ background: '#fff', color: '#1a1a1a', borderRadius: 12, padding: 20, maxWidth: 360, width: '100%' }}>
            <div style={{ fontWeight: 800, fontSize: 16, marginBottom: 8 }}>Box score could not load</div>
            <div style={{ fontSize: 12, color: '#555', marginBottom: 14, wordBreak: 'break-word' }}>{String(this.state.err && this.state.err.message ? this.state.err.message : this.state.err)}</div>
            <button onClick={this.props.onClose} style={{ width: '100%', padding: 12, background: '#c8a84b', border: 'none', borderRadius: 8, fontWeight: 800, cursor: 'pointer' }}>Back to game</button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function BoxScoreReport(props) {
  return (
    <BoxScoreBoundary onClose={props.onClose}>
      <BoxScoreReportInner {...props} />
    </BoxScoreBoundary>
  );
}

// Print from a hidden frame inside the app so the person never leaves it
function openPrintFrame() {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;border:0;opacity:0';
  document.body.appendChild(frame);
  const d = frame.contentDocument;
  d.open();
  setTimeout(() => { try { document.body.removeChild(frame); } catch (e) { /* ignore */ } }, 120000);
  return { document: d, focus() {}, print() { try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch (e) { /* ignore */ } } };
}

function BoxScoreReportInner({ team, teamName, logo, opponent, players, stats, minutesLog, checkInClock, onCourt, clockTotalSeconds, shotLog, court, lane, onClose, onPossessions, actionLog }) {
  // Print from a separate window so the live game page is never touched
  const handlePrint = () => {
    const el = document.getElementById('box-score-printable');
    if (!el) return;
    const win = openPrintFrame();
    if (!win) { window.print(); return; }
    win.document.write(`<!DOCTYPE html><html><head><title>Box Score</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box;}body{font-family:Inter,sans-serif;color:#1a1a1a;margin:0;padding:16px;}table{width:100%;border-collapse:collapse;}@page{size:landscape;margin:8mm;}</style></head><body>${el.outerHTML}</body></html>`);
    win.document.close();
    win.focus();
    setTimeout(() => { win.print(); }, 500);
  };
  const liveMinutesFor = (pid) => {
    const banked = minutesLog[pid] || 0;
    const startSec = checkInClock[pid];
    if (onCourt && onCourt.includes(pid) && startSec != null) {
      return banked + Math.max(0, startSec - clockTotalSeconds);
    }
    return banked;
  };
  const fmtMin = (totalSeconds) => {
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return m + ':' + String(s).padStart(2, '0');
  };
  const statsFor = (id) => stats[id] || emptyPlayerStats();

  // A player with no minutes, no stats and not on the floor did not play (DNP)
  const isDNP = (pid) => liveMinutesFor(pid) === 0 && !(onCourt || []).includes(pid) && Object.values(statsFor(pid) || {}).every(v => !v);
  const sorted = [...players].sort((a, b) => {
    const da = isDNP(a.id) ? 1 : 0, db = isDNP(b.id) ? 1 : 0;
    if (da !== db) return da - db;
    return calcEff(statsFor(b.id)) - calcEff(statsFor(a.id));
  });
  const teamPts = sorted.reduce((s, p) => s + calcPts(statsFor(p.id)), 0);
  const teamEff = sorted.reduce((s, p) => s + calcEff(statsFor(p.id)), 0);
  const sumOurs = (key) => sorted.reduce((s, p) => s + (statsFor(p.id)[key] || 0), 0);
  const teamFgm = sumOurs('2PM') + sumOurs('3PM');
  const teamFga = teamFgm + sumOurs('2PA') + sumOurs('3PA');
  const team3pm = sumOurs('3PM');
  const team3pa = team3pm + sumOurs('3PA');
  const teamFtm = sumOurs('FTM');
  const teamFta = teamFtm + sumOurs('FTA');
  // team rebounds (ball out of bounds, no individual credited) are kept under the id TEAM
  const teamRebO = statsFor('TEAM')['O'] || 0;
  const teamRebD = statsFor('TEAM')['D'] || 0;
  const teamOreb = sumOurs('O') + teamRebO;
  const teamDreb = sumOurs('D') + teamRebD;
  const teamAst = sumOurs('AST');
  const teamStl = sumOurs('STL');
  const teamBlk = sumOurs('BS');
  const teamDefl = sumOurs('DF');
  const teamChgt = sumOurs('CHG_taken');
  const teamHp = sumOurs('HP');
  const teamFe = sumOurs('FE');
  const teamTo = sumOurs('TO');
  const oppSt = statsFor('OPP');
  const oppEff = calcEff(oppSt);
  const oppPts = calcPts(oppSt);
  const oppFgm = (oppSt['2PM'] || 0) + (oppSt['3PM'] || 0);
  const oppFga = oppFgm + (oppSt['2PA'] || 0) + (oppSt['3PA'] || 0);
  const oppName = opponent?.name || 'Opponent';

  const th = { padding: '7px 5px', fontWeight: 700, fontSize: 10, letterSpacing: 0.5, textTransform: 'uppercase', textAlign: 'center', background: '#1a3a6b', color: '#fff' };
  const td = { padding: '7px 5px', textAlign: 'center', borderBottom: '1px solid #dde3ef', fontSize: 12 };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', zIndex: 300, display: 'flex', flexDirection: 'column' }}>
      <style>{`
        @media print {
          body * { visibility: hidden; }
          #box-score-printable, #box-score-printable * { visibility: visible; }
          #box-score-printable { position: absolute; left: 0; top: 0; width: 100%; padding: 20px; }
          #box-score-no-print { display: none !important; }
        }
      `}</style>
      <div id="box-score-no-print" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', background: '#0d1b2e', borderBottom: '1px solid #243d6b', flexShrink: 0 }}>
        <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: '#e8edf5', fontSize: 14, fontWeight: 700, cursor: 'pointer', padding: 6 }}>✕ Close</button>
        {onPossessions && <button onClick={onPossessions} style={{ background: 'transparent', border: '1px solid #c8a84b', color: '#c8a84b', fontWeight: 800, fontSize: 13, padding: '8px 12px', borderRadius: 8, cursor: 'pointer' }}>📈 Possessions</button>}
        <button onClick={handlePrint} style={{ background: '#c8a84b', border: 'none', color: '#0d1b2e', fontWeight: 800, fontSize: 13, padding: '8px 16px', borderRadius: 8, cursor: 'pointer' }}>🖨 Print / Save as PDF</button>
      </div>
      <div style={{ flex: 1, overflow: 'auto', background: '#fff', padding: '24px 16px' }}>
        <div id="box-score-printable" style={{ maxWidth: 900, margin: '0 auto', fontFamily: 'Inter, sans-serif', color: '#1a1a1a' }}>
          <div style={{ background: '#1a3a6b', color: '#fff', padding: '16px 18px', borderRadius: '10px 10px 0 0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center' }}>
              {logo && <img src={logo} style={{ height: 36, width: 'auto', borderRadius: 6, marginRight: 12 }} />}
              <div>
                <div style={{ fontSize: 11, color: '#aab8d4', letterSpacing: 1, textTransform: 'uppercase' }}>{teamName} Basketball</div>
                <div style={{ fontSize: 19, fontWeight: 800 }}>vs. {oppName}</div>
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 10, color: '#aab8d4', letterSpacing: 1 }}>SCORE</div>
              <div style={{ fontSize: 26, fontWeight: 900, color: '#c8a84b' }}>{teamPts} – {oppPts}</div>
            </div>
          </div>
          <div style={{ height: 4, background: '#c8a84b' }} />
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 14, fontSize: 12 }}>
              <thead><tr>
                <th style={th}>#</th>
                <th style={{ ...th, textAlign: 'left' }}>Player</th>
                <th style={th}>MIN</th>
                <th style={th}>PTS</th>
                <th style={th}>FGM/A</th>
                <th style={th}>FG%</th>
                <th style={th}>3PM/A</th>
                <th style={th}>3P%</th>
                <th style={th}>FTM/A</th>
                <th style={th}>OREB</th>
                <th style={th}>DREB</th>
                <th style={th}>AST</th>
                <th style={th}>STL</th>
                <th style={th}>BLK</th>
                <th style={th}>DEFL</th>
                <th style={th}>CHGT</th>
                <th style={th}>HP</th>
                <th style={th}>FE</th>
                <th style={th}>TO</th>
                <th style={th}>EFF</th>
                <th style={th}>PER</th>
              </tr></thead>
              <tbody>
                {sorted.map((p, i) => {
                  const st = statsFor(p.id);
                  const eff = calcEff(st);
                  const pts = calcPts(st);
                  const fgm = (st['2PM'] || 0) + (st['3PM'] || 0);
                  const fga = fgm + (st['2PA'] || 0) + (st['3PA'] || 0);
                  const minSec = liveMinutesFor(p.id);
                  const minDecimal = minSec / 60;
                  const per = minDecimal > 0 ? (eff / minDecimal).toFixed(1) : '—';
                  if (isDNP(p.id)) {
                    return (
                      <tr key={p.id} style={{ background: i % 2 === 1 ? '#f0f4fa' : 'transparent', color: '#8a94a6' }}>
                        <td style={td}>{p.number || '—'}</td>
                        <td style={{ ...td, textAlign: 'left', fontWeight: 600 }}>{p.name}</td>
                        <td style={{ ...td, textAlign: 'left', fontStyle: 'italic', letterSpacing: 1 }} colSpan={19}>DNP</td>
                      </tr>
                    );
                  }
                  return (
                    <tr key={p.id} style={{ background: i % 2 === 1 ? '#f0f4fa' : 'transparent' }}>
                      <td style={td}>{p.number || '—'}</td>
                      <td style={{ ...td, textAlign: 'left', fontWeight: 600 }}>{p.name}</td>
                      <td style={td}>{fmtMin(minSec)}</td>
                      <td style={td}>{pts}</td>
                      <td style={td}>{fgm}/{fga}</td>
                      <td style={td}>{pct(fgm, fga)}</td>
                      <td style={td}>{st['3PM'] || 0}/{(st['3PM'] || 0) + (st['3PA'] || 0)}</td>
                      <td style={td}>{pct(st['3PM'] || 0, (st['3PM'] || 0) + (st['3PA'] || 0))}</td>
                      <td style={td}>{st['FTM'] || 0}/{(st['FTM'] || 0) + (st['FTA'] || 0)}</td>
                      <td style={td}>{st['O'] || 0}</td>
                      <td style={td}>{st['D'] || 0}</td>
                      <td style={td}>{st['AST'] || 0}</td>
                      <td style={td}>{st['STL'] || 0}</td>
                      <td style={td}>{st['BS'] || 0}</td>
                      <td style={td}>{st['DF'] || 0}</td>
                      <td style={td}>{st['CHG_taken'] || 0}</td>
                      <td style={td}>{st['HP'] || 0}</td>
                      <td style={td}>{st['FE'] || 0}</td>
                      <td style={td}>{st['TO'] || 0}</td>
                      <td style={{ ...td, fontWeight: 800, color: eff >= 0 ? '#16a34a' : '#dc2626' }}>{eff >= 0 ? '+' : ''}{eff}</td>
                      <td style={{ ...td, fontWeight: 800, color: '#4169e1' }}>{per}</td>
                    </tr>
                  );
                })}
                {(teamRebO + teamRebD) > 0 && (
                  <tr style={{ color: '#555', fontStyle: 'italic' }}>
                    <td style={td}></td>
                    <td style={{ ...td, textAlign: 'left', fontWeight: 600 }}>Team</td>
                    <td style={td} colSpan={7}></td>
                    <td style={td}>{teamRebO}</td>
                    <td style={td}>{teamRebD}</td>
                    <td style={td} colSpan={10}></td>
                  </tr>
                )}
                <tr style={{ background: '#1a3a6b', color: '#fff', fontWeight: 700 }}>
                  <td style={{ ...td, color: '#fff' }} colSpan={3}>{(teamName || 'TEAM').toUpperCase()}</td>
                  <td style={{ ...td, color: '#fff' }}>{teamPts}</td>
                  <td style={{ ...td, color: '#fff' }}>{teamFgm}/{teamFga}</td>
                  <td style={{ ...td, color: '#fff' }}>{pct(teamFgm, teamFga)}</td>
                  <td style={{ ...td, color: '#fff' }}>{team3pm}/{team3pa}</td>
                  <td style={{ ...td, color: '#fff' }}>{pct(team3pm, team3pa)}</td>
                  <td style={{ ...td, color: '#fff' }}>{teamFtm}/{teamFta}</td>
                  <td style={{ ...td, color: '#fff' }}>{teamOreb}</td>
                  <td style={{ ...td, color: '#fff' }}>{teamDreb}</td>
                  <td style={{ ...td, color: '#fff' }}>{teamAst}</td>
                  <td style={{ ...td, color: '#fff' }}>{teamStl}</td>
                  <td style={{ ...td, color: '#fff' }}>{teamBlk}</td>
                  <td style={{ ...td, color: '#fff' }}>{teamDefl}</td>
                  <td style={{ ...td, color: '#fff' }}>{teamChgt}</td>
                  <td style={{ ...td, color: '#fff' }}>{teamHp}</td>
                  <td style={{ ...td, color: '#fff' }}>{teamFe}</td>
                  <td style={{ ...td, color: '#fff' }}>{teamTo}</td>
                  <td style={{ ...td, color: '#fff', fontWeight: 800 }}>{teamEff >= 0 ? '+' : ''}{teamEff}</td>
                  <td style={td}></td>
                </tr>
                <tr><td colSpan={21} style={{ padding: 4, background: '#eee' }}></td></tr>
                <tr style={{ background: '#fff5f5' }}>
                  <td style={td}>—</td>
                  <td style={{ ...td, textAlign: 'left', color: '#dc2626', fontWeight: 700 }}>{oppName} (Team)</td>
                  <td style={td}>—</td>
                  <td style={td}>{oppPts}</td>
                  <td style={td}>{oppFgm}/{oppFga}</td>
                  <td style={td}>{pct(oppFgm, oppFga)}</td>
                  <td style={td}>{oppSt['3PM'] || 0}/{(oppSt['3PM'] || 0) + (oppSt['3PA'] || 0)}</td>
                  <td style={td}>{pct(oppSt['3PM'] || 0, (oppSt['3PM'] || 0) + (oppSt['3PA'] || 0))}</td>
                  <td style={td}>{oppSt['FTM'] || 0}/{(oppSt['FTM'] || 0) + (oppSt['FTA'] || 0)}</td>
                  <td style={td}>{oppSt['O'] || 0}</td>
                  <td style={td}>{oppSt['D'] || 0}</td>
                  <td style={td}>{oppSt['AST'] || 0}</td>
                  <td style={td}>{oppSt['STL'] || 0}</td>
                  <td style={td}>{oppSt['BS'] || 0}</td>
                  <td style={td}>{oppSt['DF'] || 0}</td>
                  <td style={td}>{oppSt['CHG_taken'] || 0}</td>
                  <td style={td}>{oppSt['HP'] || 0}</td>
                  <td style={td}>{oppSt['FE'] || 0}</td>
                  <td style={td}>{oppSt['TO'] || 0}</td>
                  <td style={{ ...td, fontWeight: 800, color: oppEff >= 0 ? '#16a34a' : '#dc2626' }}>{oppEff >= 0 ? '+' : ''}{oppEff}</td>
                  <td style={td}></td>
                </tr>
              </tbody>
            </table>
          </div>
          {/* Team stat box for this game (same numbers as the Home Screen team stats) */}
          {(() => {
            const keys = ['2PM', '2PA', '3PM', '3PA', 'FTM', 'FTA', 'O', 'D', 'AST', 'STL', 'TO', 'BS', 'PF'];
            const us = {}, op = {};
            keys.forEach(k => { us[k] = 0; op[k] = 0; });
            Object.entries(stats || {}).forEach(([pid, st]) => {
              const tgt = pid === 'OPP' ? op : us;
              keys.forEach(k => { tgt[k] += (st && st[k]) || 0; });
            });
            const log = Array.isArray(actionLog) ? actionLog : [];
            const hasLog = log.length > 0;
            const adj = hasLog ? inferMissingRebounds(log) : { actions: [], added: { usO: 0, usD: 0, oppO: 0, oppD: 0 } };
            const ad = adj.added;
            const addedN = ad.usO + ad.usD + ad.oppO + ad.oppD;
            const pts = (t) => t['2PM'] * 2 + t['3PM'] * 3 + t['FTM'];
            const pc = (m, a) => (a > 0 ? Math.round((m / a) * 100) + '%' : '—');
            const fg = (t) => pc(t['2PM'] + t['3PM'], t['2PM'] + t['3PM'] + t['2PA'] + t['3PA']);
            const tp = (t) => pc(t['3PM'], t['3PM'] + t['3PA']);
            const ft = (t) => pc(t['FTM'], t['FTM'] + t['FTA']);
            const rows = [
              ['Points', pts(us), pts(op)],
              ['FG%', fg(us), fg(op)],
              ['3P%', tp(us), tp(op)],
              ['FT%', ft(us), ft(op)],
              ['Rebounds', us['O'] + us['D'] + ad.usO + ad.usD, op['O'] + op['D'] + ad.oppO + ad.oppD],
              ['Off. Rebounds', us['O'] + ad.usO, op['O'] + ad.oppO],
              ['Def. Rebounds', us['D'] + ad.usD, op['D'] + ad.oppD],
              ['Assists', us['AST'], op['AST']],
              ['Steals', us['STL'], op['STL']],
              ['Blocks', us['BS'], op['BS']],
              ['Turnovers', us['TO'], op['TO']],
            ];
            if (hasLog) {
              const recs = computePossessions(log);
              const sc = secondChancePoints(adj.actions);
              rows.push(['Pts off turnovers', pointsOffTurnovers(recs, 'us').pts, pointsOffTurnovers(recs, 'opp').pts]);
              rows.push(['2nd-chance pts', sc.us, sc.opp]);
            }
            rows.push(['Fouls', us['PF'], op['PF']]);
            const oppLabel = (opponent?.name || 'OPP').slice(0, 4).toUpperCase();
            const thS = { padding: '6px 8px', fontSize: 10, fontWeight: 800, letterSpacing: 1, textTransform: 'uppercase', textAlign: 'center', background: '#1a3a6b', color: '#fff' };
            const tdS = { padding: '6px 8px', fontSize: 13, fontWeight: 700, textAlign: 'center', borderTop: '1px solid #e2e8f0' };
            return (
              <div style={{ marginTop: 16 }}>
                <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1, color: '#1a3a6b', marginBottom: 6 }}>Team Stats</div>
                <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #cbd5e1' }}>
                  <thead><tr>
                    <th style={{ ...thS, textAlign: 'left' }}></th>
                    <th style={thS}>BWD</th>
                    <th style={thS}>{oppLabel}</th>
                  </tr></thead>
                  <tbody>
                    {rows.map(([label, a, b], ri) => (
                      <tr key={label} style={{ background: ri % 2 === 1 ? '#f0f4fa' : 'transparent' }}>
                        <td style={{ ...tdS, textAlign: 'left', fontWeight: 600 }}>{label}</td>
                        <td style={{ ...tdS, color: '#1a3a6b', fontWeight: 800 }}>{a}</td>
                        <td style={tdS}>{b}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {addedN > 0 && <div style={{ marginTop: 4, fontSize: 10, color: '#666' }}>Rebounds include {addedN} untagged team rebound(s) found in the play log.</div>}
              </div>
            );
          })()}
          {shotLog && shotLog.length > 0 && (
            <div style={{ display: 'flex', gap: 14, marginTop: 20 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1, color: '#1a3a6b', marginBottom: 6, textAlign: 'center' }}>{(teamName || 'Team').toUpperCase()} Shots</div>
                <CourtSVG shots={shotLog.filter(s => s.playerId !== 'OPP')} interactive={false} courtColor={court} laneColor={lane} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1, color: '#dc2626', marginBottom: 6, textAlign: 'center' }}>{oppName.toUpperCase()} Shots</div>
                <CourtSVG shots={shotLog.filter(s => s.playerId === 'OPP')} interactive={false} courtColor={court} laneColor={lane} />
              </div>
            </div>
          )}
          <div style={{ marginTop: 20, padding: 14, background: '#f0f4fa', borderRadius: 8, borderLeft: '4px solid #c8a84b' }}>
            <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1, color: '#1a3a6b', marginBottom: 8 }}>Efficiency Point Values</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 6, fontSize: 11 }}>
              {STAT_DEFS.map(d => <div key={d.key}><span style={{ fontWeight: 800, color: '#1a3a6b' }}>{d.value >= 0 ? '+' : ''}{d.value}</span> {d.label}</div>)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// Builds a list of finished possessions from the play log (no extra tagging needed).
// A possession ends on: a made shot, a missed shot that is not rebounded by the shooting team,
// a turnover (or steal), or a free-throw trip. Offensive rebounds keep the possession alive.
export function computePossessions(actions) {
  const side = (a) => (a.playerId === 'OPP' ? 'opp' : 'us');
  const other = (x) => (x === 'us' ? 'opp' : 'us');
  const isFT = (k) => k === 'FTM' || k === 'FTA';
  const isReb = (k) => k === 'O' || k === 'D';
  const recs = [];
  const carry = { us: 0, opp: 0 };
  const push = (sd, result, pts, a, idx) => { recs.push({ side: sd, result, pts: pts + carry[sd], period: a.period || 1, idx }); carry[sd] = 0; };
  let i = 0;
  while (i < actions.length) {
    const a = actions[i];
    const k = a.key;
    const sd = side(a);
    if (k === '2PM' || k === '3PM') { push(sd, 'score', k === '3PM' ? 3 : 2, a, i); i++; continue; }
    if (k === '2PA' || k === '3PA') {
      // missed shot with a shooting foul: the free-throw trip ends the possession
      let j = i + 1;
      while (j < actions.length && actions[j].key === 'PF' && side(actions[j]) === other(sd)) j++;
      const afterFoul = actions[j];
      if (afterFoul && isFT(afterFoul.key) && side(afterFoul) === sd) { i++; continue; }
      // offensive rebound: possession continues
      const rb = actions[i + 1];
      if (rb && isReb(rb.key) && side(rb) === sd) { i++; continue; }
      push(sd, 'miss', 0, a, i); i++; continue;
    }
    if (k === 'TO') { push(sd, 'turnover', 0, a, i); i++; continue; }
    if (k === 'STL') {
      // a steal ends the other team's possession, unless their turnover is already tagged next to it
      const o = other(sd);
      const prev = actions[i - 1];
      const next = actions[i + 1];
      const adjacent = (prev && prev.key === 'TO' && side(prev) === o) || (next && next.key === 'TO' && side(next) === o);
      if (!adjacent) push(o, 'turnover', 0, a, i);
      i++; continue;
    }
    if (isFT(k)) {
      let e = i;
      while (e + 1 < actions.length && isFT(actions[e + 1].key) && side(actions[e + 1]) === sd) e++;
      let made = 0;
      for (let m = i; m <= e; m++) if (actions[m].key === 'FTM') made++;
      const last = actions[e];
      // and-one: free throw right after a made shot by the same team adds to that possession
      const lr = recs[recs.length - 1];
      let andOne = !!(lr && lr.side === sd && lr.result === 'score');
      if (andOne) { for (let m = lr.idx + 1; m < i; m++) { if (actions[m].key !== 'PF') { andOne = false; break; } } }
      if (andOne) { lr.pts += made; i = e + 1; continue; }
      // missed last free throw that is rebounded by the shooting team: possession continues
      const nxt = actions[e + 1];
      if (last.key === 'FTA' && nxt && isReb(nxt.key) && side(nxt) === sd) { carry[sd] += made; i = e + 1; continue; }
      push(sd, 'foul', made, last, e);
      i = e + 1; continue;
    }
    i++;
  }
  return recs;
}

// Points off turnovers: points a team scores on the possession right after the other team's turnover
export function pointsOffTurnovers(recs, sd, inView) {
  const other = sd === 'us' ? 'opp' : 'us';
  let tos = 0, pts = 0;
  recs.forEach((r, j) => {
    if (r.side !== other || r.result !== 'turnover') return;
    if (inView && !inView(r.period)) return;
    tos += 1;
    const nx = recs[j + 1];
    if (nx && nx.side === sd && nx.period === r.period) pts += nx.pts;
  });
  return { tos, pts };
}

// Rebounds that were never tagged: a missed shot followed by another shot with no rebound, turnover,
// steal or free throw in between. Same team shoots again -> offensive team rebound; other team shoots
// -> defensive team rebound. Returns the play log with those rebounds inserted, plus the counts.
export function inferMissingRebounds(actions) {
  const sideOf = (a) => (a.playerId === 'OPP' ? 'opp' : 'us');
  const isShot = (k) => k === '2PA' || k === '3PA' || k === '2PM' || k === '3PM';
  const stops = new Set(['O', 'D', 'TO', 'STL', 'FTM', 'FTA']);
  const added = { usO: 0, usD: 0, oppO: 0, oppD: 0 };
  const out = [];
  for (let i = 0; i < actions.length; i++) {
    const a = actions[i];
    out.push(a);
    if (a.key !== '2PA' && a.key !== '3PA') continue;
    const sd = sideOf(a);
    for (let j = i + 1; j < actions.length; j++) {
      const b = actions[j];
      if ((b.period || 1) !== (a.period || 1)) break;
      if (isShot(b.key)) {
        const kind = sideOf(b) === sd ? 'O' : 'D';
        const rebSide = kind === 'O' ? sd : (sd === 'opp' ? 'us' : 'opp');
        added[rebSide + kind] += 1;
        out.push({ playerId: rebSide === 'opp' ? 'OPP' : 'TEAM', key: kind, period: a.period, min: a.min, sec: a.sec, inferred: true });
        break;
      }
      if (stops.has(b.key)) break;
      if (b.key === 'PF' && sideOf(b) === sd) break;
    }
  }
  return { actions: out, added };
}

// Second-chance points: points a team scores after its own offensive rebound, until that possession ends.
export function secondChancePoints(actions) {
  const sideOf = (a) => (a.playerId === 'OPP' ? 'opp' : 'us');
  const pts = { us: 0, opp: 0 };
  let flag = null;       // team currently on a second-chance possession
  let andOne = null;     // team that just made a basket (free throw right after still counts)
  actions.forEach(a => {
    const sd = sideOf(a);
    const k = a.key;
    if (k === 'O') { flag = sd; andOne = null; return; }
    if (k === 'D') { flag = null; andOne = null; return; }
    if (k === 'PF' || k === 'AST' || k === 'BS' || k === 'DF' || k === 'CHG_taken' || k === 'AP') return;
    if (k === 'FTM') {
      if (flag === sd || andOne === sd) pts[sd] += 1;
      return;
    }
    if (k === 'FTA') return;
    if (k === '2PM' || k === '3PM') {
      if (flag === sd) pts[sd] += k === '3PM' ? 3 : 2;
      andOne = sd;
      flag = null;
      return;
    }
    if (k === '2PA' || k === '3PA') {
      andOne = null;
      if (flag && flag !== sd) flag = null;
      return;
    }
    if (k === 'TO' || k === 'STL') { flag = null; andOne = null; return; }
  });
  return pts;
}

// A "stop" is a possession by offSide that ends with no points. Three stops in a row (the other
// team's possessions in between do not matter) is a "kill". Returns one entry per possession.
function computeStops(recs, offSide) {
  let run = 0;
  return recs.filter(r => r.side === offSide).map(r => {
    const stop = r.pts === 0;
    run = stop ? run + 1 : 0;
    return { period: r.period, stop, kill: stop && run > 0 && run % 3 === 0, lineup: r.lineup || null };
  });
}


// ---------- Possessions report (also used for finished games) ----------
export function PossessionsReport({ game, players, opponent, teamName, onClose }) {
  const { colors: COLORS } = useTheme();
  const meta = game.meta || {};
  const actionHistory = meta.actionHistory || [];
  const timeline = meta.timeline || [];
  const lineupBook = meta.lineupBook || [];
  const onCourt = meta.onCourt || null;
  const gameFormat = { ...(game.game_format || {}), periods: (game.game_format && game.game_format.periods) || 4 };
  const maxLogged = actionHistory.reduce((m, a) => Math.max(m, a.period || 1), 1);
  const currentPeriod = Math.max(Number(meta.currentPeriod) || 1, maxLogged);
  const ourScore = Number(meta.ourScore) || 0;
  const oppScore = Number(meta.theirScore) || 0;
  const oppDisplayName = opponent?.name || meta.opponentName || 'Opponent';
  const ourAbbr = 'BWD';
  const oppAbbr = opponent?.abbr || oppDisplayName.slice(0, 4).toUpperCase();
  const [possView, setPossView] = useState('game');

  const periodInView = (p, view) => {
    if (view === 'game') return true;
    if (view === 'h1') return p <= gameFormat.periods / 2;
    if (view === 'h2') return p > gameFormat.periods / 2;
    return p === Number(view.slice(1));
  };
  const periodWord = (p) => p > gameFormat.periods ? (p - gameFormat.periods > 1 ? 'OT' + (p - gameFormat.periods) : 'OT') : (gameFormat.periodLabel || 'Q').slice(0, 1).toUpperCase() + p;
  const boxViewOptions = [];
  const evenPeriods = gameFormat.periods % 2 === 0;
  for (let p = 1; p <= gameFormat.periods; p++) {
    boxViewOptions.push({ key: 'p' + p, label: periodWord(p) });
    if (evenPeriods && p === gameFormat.periods / 2) boxViewOptions.push({ key: 'h1', label: '1st Half' });
    if (evenPeriods && p === gameFormat.periods) boxViewOptions.push({ key: 'h2', label: '2nd Half' });
  }
  for (let p = gameFormat.periods + 1; p <= currentPeriod; p++) boxViewOptions.push({ key: 'p' + p, label: periodWord(p) });
  boxViewOptions.push({ key: 'game', label: 'Final' });

  const lineupAt = (i) => {
    const a = actionHistory[i];
    if (a && a.lu != null && lineupBook[a.lu]) return lineupBook[a.lu];
    if (timeline.length > 0) {
      const ev = timeline.find(t => t.at > i);
      if (ev && ev.onCourt) return ev.onCourt;
      return onCourt || null;
    }
    return null;
  };
  const possRecs = computePossessions(actionHistory).map(r => ({ ...r, lineup: lineupAt(r.idx) }));
  const viewStats = (view) => {
    const s = {};
    actionHistory.forEach(a => {
      if (!periodInView(a.period || 1, view)) return;
      s[a.playerId] = s[a.playerId] || {};
      s[a.playerId][a.key] = (s[a.playerId][a.key] || 0) + 1;
    });
    return s;
  };
  const lineupKey = (ids) => [...ids].sort().join('|');
  const lineupRows = (view) => {
    const map = {};
    const get = (ids) => { const k = lineupKey(ids); if (!map[k]) map[k] = { ids: [...ids].sort(), offPoss: 0, offPts: 0, defPoss: 0, defPts: 0, killsFor: 0, killsAgainst: 0 }; return map[k]; };
    possRecs.forEach(r => {
      if (!r.lineup || !periodInView(r.period, view)) return;
      const m = get(r.lineup);
      if (r.side === 'us') { m.offPoss += 1; m.offPts += r.pts; } else { m.defPoss += 1; m.defPts += r.pts; }
    });
    // a kill is credited to the five on the floor when the third stop happens
    computeStops(possRecs, 'opp').forEach(x => { if (x.kill && x.lineup && periodInView(x.period, view)) get(x.lineup).killsFor += 1; });
    computeStops(possRecs, 'us').forEach(x => { if (x.kill && x.lineup && periodInView(x.period, view)) get(x.lineup).killsAgainst += 1; });
    return Object.values(map).sort((a, b) => (b.offPoss + b.defPoss) - (a.offPoss + a.defPoss));
  };
  const noLineupCount = possRecs.filter(r => !r.lineup && periodInView(r.period, possView)).length;
  const possAgg = (view, sd) => {
    const r = possRecs.filter(x => x.side === sd && periodInView(x.period, view));
    const o = { poss: r.length, pts: 0, score: 0, miss: 0, foul: 0, turnover: 0 };
    r.forEach(x => { o.pts += x.pts; o[x.result] += 1; });
    return o;
  };
  // Stops and kills against offSide's possessions (the defense is the other team)
  const stopAgg = (view, offSide) => {
    const all = computeStops(possRecs, offSide);
    const inView = all.filter(x => periodInView(x.period, view));
    let run = 0, best = 0;
    inView.forEach(x => { run = x.stop ? run + 1 : 0; if (run > best) best = run; });
    return { poss: inView.length, stops: inView.filter(x => x.stop).length, kills: inView.filter(x => x.kill).length, best, current: run };
  };
  const possPpp = (o) => (o.poss > 0 ? (o.pts / o.poss).toFixed(2) : '—');
  const possCell = (n, total) => (total > 0 ? `${n} (${Math.round((n / total) * 100)}%)` : '0');
  // Formula estimate as a cross-check: FGA + 0.44 x FTA + TO - OREB
  const possEstimate = (view, sd) => {
    const vs = viewStats(view);
    let fga = 0, fta = 0, to = 0, oreb = 0;
    Object.entries(vs).forEach(([id, st]) => {
      if ((id === 'OPP') !== (sd === 'opp')) return;
      fga += (st['2PM'] || 0) + (st['2PA'] || 0) + (st['3PM'] || 0) + (st['3PA'] || 0);
      fta += (st.FTM || 0) + (st.FTA || 0);
      to += st.TO || 0;
      oreb += st.O || 0;
    });
    return Math.round((fga + 0.44 * fta + to - oreb) * 10) / 10;
  };
  const printPoss = () => {
    const el = document.getElementById('poss-printable');
    if (!el) return;
    const win = openPrintFrame();
    if (!win) return;
    win.document.write(`<!DOCTYPE html><html><head><title>Possessions</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box;}body{font-family:Inter,sans-serif;color:#1a1a1a;margin:0;padding:16px;}table{width:100%;border-collapse:collapse;}@page{margin:10mm;}</style></head><body>${el.outerHTML}</body></html>`);
    win.document.close();
    win.focus();
    setTimeout(() => { win.print(); }, 500);
  };

        const th = { padding: '7px 5px', fontWeight: 700, fontSize: 10, letterSpacing: 0.5, textTransform: 'uppercase', textAlign: 'center', background: '#1a3a6b', color: '#fff' };
        const td = { padding: '8px 5px', textAlign: 'center', borderBottom: '1px solid #dde3ef', fontSize: 12 };
        const us = possAgg(possView, 'us');
        const op = possAgg(possView, 'opp');
        const viewLabel = (boxViewOptions.find(o => o.key === possView) || {}).label || 'Final';
        const net = (us.poss > 0 && op.poss > 0) ? (us.pts / us.poss - op.pts / op.poss) : null;
        const mismatch = possView === 'game' && (us.pts !== ourScore || op.pts !== oppScore);
        const row = (label, o, bold) => (
          <tr style={{ background: bold ? '#f0f4fa' : 'transparent' }}>
            <td style={{ ...td, textAlign: 'left', fontWeight: 700 }}>{label}</td>
            <td style={td}>{o.poss}</td>
            <td style={td}>{o.pts}</td>
            <td style={{ ...td, fontWeight: 900, color: '#1a3a6b', fontSize: 14 }}>{possPpp(o)}</td>
            <td style={td}>{possCell(o.score, o.poss)}</td>
            <td style={td}>{possCell(o.miss, o.poss)}</td>
            <td style={td}>{possCell(o.foul, o.poss)}</td>
            <td style={td}>{possCell(o.turnover, o.poss)}</td>
          </tr>
        );
        return (
          <>
            <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', zIndex: 300, display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', background: '#0d1b2e', borderBottom: '1px solid #243d6b', flexShrink: 0 }}>
                <button onClick={() => onClose()} style={{ background: 'transparent', border: 'none', color: '#e8edf5', fontSize: 14, fontWeight: 700, cursor: 'pointer', padding: 6 }}>✕ Close</button>
                <button onClick={printPoss} style={{ background: '#c8a84b', border: 'none', color: '#0d1b2e', fontWeight: 800, fontSize: 13, padding: '8px 16px', borderRadius: 8, cursor: 'pointer' }}>🖨 Print</button>
              </div>
              <div style={{ flex: 1, overflow: 'auto', background: '#fff', padding: '20px 12px 90px' }}>
                <div id="poss-printable" style={{ maxWidth: 760, margin: '0 auto', fontFamily: 'Inter, sans-serif', color: '#1a1a1a' }}>
                  <div style={{ background: '#1a3a6b', color: '#fff', padding: '14px 16px', borderRadius: '10px 10px 0 0' }}>
                    <div style={{ fontSize: 11, color: '#aab8d4', letterSpacing: 1, textTransform: 'uppercase' }}>Possessions · {viewLabel}</div>
                    <div style={{ fontSize: 18, fontWeight: 800 }}>{ourAbbr} vs. {oppDisplayName}</div>
                  </div>
                  <div style={{ height: 4, background: '#c8a84b' }} />
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 12 }}>
                      <thead><tr>
                        <th style={{ ...th, textAlign: 'left' }}>Team</th>
                        <th style={th}>Poss</th>
                        <th style={th}>Pts</th>
                        <th style={th}>PPP</th>
                        <th style={th}>Score</th>
                        <th style={th}>Miss</th>
                        <th style={th}>Foul</th>
                        <th style={th}>TO</th>
                      </tr></thead>
                      <tbody>
                        {row(`${ourAbbr.slice(0,4)} offense`, us, false)}
                        {row(`${oppAbbr.slice(0,4)} offense`, op, true)}
                      </tbody>
                    </table>
                  </div>
                  <div style={{ marginTop: 10, fontSize: 12, color: '#444' }}>
                    {net != null && <div style={{ fontWeight: 800, color: net >= 0 ? '#16a34a' : '#dc2626', marginBottom: 4 }}>Net: {net >= 0 ? '+' : ''}{net.toFixed(2)} points per possession</div>}
                    <div>Formula estimate (FGA + 0.44 × FTA + TO − OREB): {ourAbbr.slice(0,4)} {possEstimate(possView, 'us')} · {oppAbbr.slice(0,4)} {possEstimate(possView, 'opp')}</div>
                    {mismatch && <div style={{ color: '#b45309', marginTop: 4 }}>Note: possession points ({us.pts}-{op.pts}) differ from the score ({ourScore}-{oppScore}). Some tags may be missing or an unusual sequence was counted differently.</div>}
                  </div>

                  <div style={{ marginTop: 18, fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1, color: '#1a3a6b', marginBottom: 6 }}>Stops &amp; kills</div>
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                      <thead><tr>
                        <th style={{ ...th, textAlign: 'left' }}>Defense</th>
                        <th style={th}>Stops</th>
                        <th style={th}>Stop %</th>
                        <th style={th}>Kills</th>
                        <th style={th}>Best streak</th>
                      </tr></thead>
                      <tbody>
                        {[[`${ourAbbr.slice(0,4)} defense`, stopAgg(possView, 'opp'), false], [`${oppAbbr.slice(0,4)} defense`, stopAgg(possView, 'us'), true]].map(([label, g, shade]) => (
                          <tr key={label} style={{ background: shade ? '#f0f4fa' : 'transparent' }}>
                            <td style={{ ...td, textAlign: 'left', fontWeight: 700 }}>{label}</td>
                            <td style={td}>{g.stops} of {g.poss}</td>
                            <td style={{ ...td, fontWeight: 900, color: '#1a3a6b' }}>{g.poss > 0 ? Math.round((g.stops / g.poss) * 100) + '%' : '—'}</td>
                            <td style={{ ...td, fontWeight: 900, color: g.kills > 0 ? '#16a34a' : '#1a1a1a' }}>{g.kills}</td>
                            <td style={td}>{g.best}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {possView === 'game' && (() => { const cur = stopAgg('game', 'opp').current; return cur > 0 ? <div style={{ marginTop: 6, fontSize: 12, fontWeight: 800, color: cur >= 3 ? '#16a34a' : '#1a3a6b' }}>Current streak: {cur} stop{cur === 1 ? '' : 's'} in a row{cur >= 3 ? ' 🔥' : ''}</div> : null; })()}

                  <div style={{ marginTop: 18, fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1, color: '#1a3a6b', marginBottom: 6 }}>Points off turnovers</div>
                  {(() => {
                    const inV = (p) => periodInView(p, possView);
                    const mine = pointsOffTurnovers(possRecs, 'us', inV);
                    const theirs = pointsOffTurnovers(possRecs, 'opp', inV);
                    const ppt = (o) => (o.tos > 0 ? (o.pts / o.tos).toFixed(2) : '—');
                    const rowsPT = [
                      [`${ourAbbr} (off ${oppAbbr.slice(0,4)} turnovers)`, mine],
                      [`${oppAbbr.slice(0,4)} (off ${ourAbbr} turnovers)`, theirs],
                    ];
                    return (
                      <>
                        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                          <thead><tr>
                            <th style={{ ...th, textAlign: 'left' }}>Team</th>
                            <th style={th}>Turnovers forced</th>
                            <th style={th}>Points off TOs</th>
                            <th style={th}>Pts per TO</th>
                          </tr></thead>
                          <tbody>
                            {rowsPT.map(([label, o], ri) => (
                              <tr key={label} style={{ background: ri % 2 === 1 ? '#f0f4fa' : 'transparent' }}>
                                <td style={{ ...td, textAlign: 'left', fontWeight: 700 }}>{label}</td>
                                <td style={td}>{o.tos}</td>
                                <td style={{ ...td, fontWeight: 900, color: '#1a3a6b' }}>{o.pts}</td>
                                <td style={td}>{ppt(o)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        <div style={{ marginTop: 6, fontSize: 11, color: '#666' }}>Points scored on the possession immediately after the other team's turnover (including steals), counting any free throws on that possession.</div>
                      </>
                    );
                  })()}

                  <div style={{ marginTop: 18, fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1, color: '#1a3a6b', marginBottom: 6 }}>Lineups</div>
                  {(() => {
                    const rows = lineupRows(possView);
                    if (rows.length === 0) return <div style={{ fontSize: 12, color: '#666' }}>No lineup data yet. Lineups are recorded as tags are entered (tags made before this update do not have one).</div>;
                    const numOf = (id) => { const pl = players.find(x => x.id === id); return pl ? (pl.number || '—') : '?'; };
                    const nameOf = (id) => { const pl = players.find(x => x.id === id); return pl ? (pl.name || '').split(' ')[0] : '?'; };
                    return (
                      <>
                        <div style={{ overflowX: 'auto' }}>
                          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                            <thead><tr>
                              <th style={{ ...th, textAlign: 'left' }}>Lineup</th>
                              <th style={th}>Off Poss</th>
                              <th style={th}>Off PPP</th>
                              <th style={th}>Def Poss</th>
                              <th style={th}>Opp PPP</th>
                              <th style={th}>Net</th>
                              <th style={th}>Kills For</th>
                              <th style={th}>Kills Against</th>
                            </tr></thead>
                            <tbody>
                              {rows.map((m, ri) => {
                                const offP = m.offPoss > 0 ? m.offPts / m.offPoss : null;
                                const defP = m.defPoss > 0 ? m.defPts / m.defPoss : null;
                                const net = (offP != null && defP != null) ? offP - defP : null;
                                const nums = [...m.ids].sort((a, b) => (parseInt(numOf(a), 10) || 0) - (parseInt(numOf(b), 10) || 0));
                                return (
                                  <tr key={ri} style={{ background: ri % 2 === 1 ? '#f0f4fa' : 'transparent' }}>
                                    <td style={{ ...td, textAlign: 'left', minWidth: 130 }}>
                                      <div style={{ fontWeight: 800 }}>{nums.map(numOf).join(' · ')}</div>
                                      <div style={{ fontSize: 10, color: '#666' }}>{nums.map(nameOf).join(', ')}</div>
                                    </td>
                                    <td style={td}>{m.offPoss}</td>
                                    <td style={{ ...td, fontWeight: 800, color: '#1a3a6b' }}>{offP != null ? offP.toFixed(2) : '—'}</td>
                                    <td style={td}>{m.defPoss}</td>
                                    <td style={{ ...td, fontWeight: 800, color: '#1a3a6b' }}>{defP != null ? defP.toFixed(2) : '—'}</td>
                                    <td style={{ ...td, fontWeight: 900, color: net == null ? '#1a1a1a' : (net >= 0 ? '#16a34a' : '#dc2626') }}>{net == null ? '—' : (net >= 0 ? '+' : '') + net.toFixed(2)}</td>
                                    <td style={{ ...td, fontWeight: 800, color: m.killsFor > 0 ? '#16a34a' : '#1a1a1a' }}>{m.killsFor}</td>
                                    <td style={{ ...td, fontWeight: 800, color: m.killsAgainst > 0 ? '#dc2626' : '#1a1a1a' }}>{m.killsAgainst}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                        <div style={{ marginTop: 6, fontSize: 11, color: '#666' }}>
                          Off = our possessions with that five on the floor. Def = the opponent's possessions. Net = Off PPP minus Opp PPP. Kills are credited to the five on the floor for the third stop. Small samples swing a lot.
                          {noLineupCount > 0 && <span style={{ color: '#b45309' }}> {noLineupCount} possession{noLineupCount === 1 ? '' : 's'} had no lineup recorded.</span>}
                        </div>
                      </>
                    );
                  })()}

                  <div style={{ marginTop: 18, fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1, color: '#1a3a6b', marginBottom: 6 }}>By period</div>
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                      <thead><tr>
                        <th style={{ ...th, textAlign: 'left' }}></th>
                        <th style={th}>{ourAbbr.slice(0,4)} Poss</th>
                        <th style={th}>Pts</th>
                        <th style={th}>PPP</th>
                        <th style={th}>{oppAbbr.slice(0,4)} Poss</th>
                        <th style={th}>Pts</th>
                        <th style={th}>PPP</th>
                        <th style={th}>Our Stops</th>
                        <th style={th}>Our Kills</th>
                        <th style={th}>{oppAbbr.slice(0,4)} Stops</th>
                        <th style={th}>{oppAbbr.slice(0,4)} Kills</th>
                      </tr></thead>
                      <tbody>
                        {boxViewOptions.map(o => {
                          const a = possAgg(o.key, 'us');
                          const b = possAgg(o.key, 'opp');
                          const sg = stopAgg(o.key, 'opp');
                          const sg2 = stopAgg(o.key, 'us');
                          const isSum = o.key === 'h1' || o.key === 'h2' || o.key === 'game';
                          return (
                            <tr key={o.key} style={{ background: isSum ? '#f0f4fa' : 'transparent', fontWeight: isSum ? 800 : 500 }}>
                              <td style={{ ...td, textAlign: 'left', fontWeight: 700 }}>{o.label}</td>
                              <td style={td}>{a.poss}</td>
                              <td style={td}>{a.pts}</td>
                              <td style={{ ...td, fontWeight: 800, color: '#1a3a6b' }}>{possPpp(a)}</td>
                              <td style={td}>{b.poss}</td>
                              <td style={td}>{b.pts}</td>
                              <td style={{ ...td, fontWeight: 800, color: '#1a3a6b' }}>{possPpp(b)}</td>
                              <td style={td}>{sg.stops}/{sg.poss}</td>
                              <td style={{ ...td, fontWeight: 800, color: sg.kills > 0 ? '#16a34a' : '#1a1a1a' }}>{sg.kills}</td>
                              <td style={td}>{sg2.stops}/{sg2.poss}</td>
                              <td style={{ ...td, fontWeight: 800, color: sg2.kills > 0 ? '#dc2626' : '#1a1a1a' }}>{sg2.kills}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div style={{ marginTop: 16, padding: 12, background: '#f0f4fa', borderRadius: 8, borderLeft: '4px solid #c8a84b', fontSize: 11, lineHeight: 1.5 }}>
                    <div style={{ fontWeight: 800, color: '#1a3a6b', marginBottom: 4 }}>How possessions are counted</div>
                    A possession ends on a made shot (Score), a miss that the shooting team does not rebound (Miss), a free-throw trip (Foul), or a turnover or steal (TO). Offensive rebounds keep the same possession alive. Counts come from your tags, so tag rebounds and turnovers for the best accuracy. PPP = points per possession. A stop is an opponent possession that ends with no points (miss, turnover, or a foul trip where they miss every free throw). Three stops in a row is a kill, even if we score or miss in between; a kill is credited to the quarter where the third stop happened.
                  </div>
                </div>
              </div>
            </div>
            <div style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 400, background: 'rgba(10,20,40,0.97)', borderTop: `2px solid ${COLORS.gold}`, padding: '8px 8px calc(8px + env(safe-area-inset-bottom))', display: 'flex', gap: 6, overflowX: 'auto' }}>
              {boxViewOptions.map(o => {
                const sel = possView === o.key;
                return (
                  <button key={o.key} onClick={() => setPossView(o.key)} style={{ flexShrink: 0, padding: '10px 14px', borderRadius: 8, fontWeight: 800, fontSize: 13, cursor: 'pointer', background: sel ? COLORS.gold : COLORS.navyDark, color: sel ? COLORS.textDark : '#ffffff', border: `2px solid ${sel ? COLORS.gold : COLORS.border}` }}>{o.label}</button>
                );
              })}
            </div>
          </>
        );
}

export function FinishedGameView({ team, game, onBack }) {
  const { colors: COLORS, teamName, logo, court, lane } = useTheme();
  const [players, setPlayers] = useState([]);
  const [opponent, setOpponent] = useState(null);
  const [view, setView] = useState('box');
  const [showPoss, setShowPoss] = useState(false);

  useEffect(() => {
    supabase.from('players').select('*').eq('team_id', team.id).order('created_at')
      .then(({ data, error }) => { if (!error) setPlayers(data); });
  }, [team.id]);

  useEffect(() => {
    if (!game.opponent_id) return;
    supabase.from('opponents').select('*').eq('id', game.opponent_id).single()
      .then(({ data, error }) => { if (!error) setOpponent(data); });
  }, [game.opponent_id]);

  const stats = game.player_stats || {};
  const shotLog = game.shot_log || [];
  const minutesLog = game.meta?.minutesLog || {};
  const checkInClock = {};
  const onCourt = game.meta?.onCourt || players.map(p => p.id);
  const clockTotalSeconds = 0;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <button onClick={onBack} style={{ background: 'none', border: `1px solid ${COLORS.border}`, color: COLORS.text, borderRadius: 7, padding: '8px 14px', cursor: 'pointer' }}>← Back</button>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={() => setView('box')}
            style={{ padding: '8px 14px', borderRadius: 7, border: `1px solid ${view === 'box' ? COLORS.gold : COLORS.border}`, background: view === 'box' ? COLORS.gold : 'none', color: view === 'box' ? COLORS.textDark : COLORS.text, fontWeight: 700, cursor: 'pointer' }}>
            📊 Box Score
          </button>
          <button onClick={() => setView('shots')}
            style={{ padding: '8px 14px', borderRadius: 7, border: `1px solid ${view === 'shots' ? COLORS.gold : COLORS.border}`, background: view === 'shots' ? COLORS.gold : 'none', color: view === 'shots' ? COLORS.textDark : COLORS.text, fontWeight: 700, cursor: 'pointer' }}>
            🎯 Shots
          </button>
          <button onClick={() => setShowPoss(true)}
            style={{ padding: '8px 14px', borderRadius: 7, border: `1px solid ${COLORS.gold}`, background: 'none', color: COLORS.gold, fontWeight: 800, cursor: 'pointer' }}>
            📈 Possessions
          </button>
        </div>
      </div>

      {view === 'box' && (
        <BoxScoreReport
          team={team}
          teamName={teamName}
          logo={logo}
          opponent={opponent || { name: game.meta?.opponentName }}
          players={players}
          stats={stats}
          minutesLog={minutesLog}
          checkInClock={checkInClock}
          onCourt={onCourt}
          clockTotalSeconds={clockTotalSeconds}
          shotLog={shotLog}
          court={court}
          lane={lane}
          onClose={onBack}
          onPossessions={() => setShowPoss(true)}
          actionLog={game.meta?.actionHistory || []}
        />
      )}
      {showPoss && (
        <PossessionsReport game={game} players={players} opponent={opponent} teamName={teamName} onClose={() => setShowPoss(false)} />
      )}
      {view === 'shots' && (
        <ShotChartView
          players={players}
          shotLog={shotLog}
          opponent={opponent || { name: game.meta?.opponentName }}
          court={court}
          lane={lane}
          onClose={onBack}
        />
      )}
    </div>
  );
}

export function ScrimmageTagger({ team, practice, players, onSave, onClose }) {
  const { colors: COLORS } = useTheme();
  const scrimmage = practice.plan?.scrimmage;

  const [navyColor, setNavyColor] = useState(scrimmage?.navyColor || '#1a3a6b');
  const [whiteColor, setWhiteColor] = useState(scrimmage?.whiteColor || '#e8edf5');
  const [teamAssign, setTeamAssign] = useState(scrimmage?.teamAssign || {});
  const [stats, setStats] = useState(scrimmage?.stats || {});
  const [shotLog, setShotLog] = useState(scrimmage?.shotLog || []);
  const [started, setStarted] = useState(!!scrimmage?.started);
  const [selectedPlayer, setSelectedPlayer] = useState(null);
  const [pendingShot, setPendingShot] = useState(null);
  const [lastAction, setLastAction] = useState(null);
  const [quickMode, setQuickMode] = useState(true);
  const [specialPicker, setSpecialPicker] = useState(null);
  const [saving, setSaving] = useState(false);
  const [statDefsReady, setStatDefsReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data } = await supabase.from('team_stat_defs').select('stat_defs').eq('team_id', team.id).maybeSingle();
      if (cancelled) return;
      if (data?.stat_defs && data.stat_defs.length > 0) applyStatDefs(data.stat_defs);
      else applyStatDefs(null);
      setStatDefsReady(true);
    })();
    return () => { cancelled = true; };
  }, [team.id]);

  const teamOf = (pid) => teamAssign[pid] || 'navy';
  const toggleTeam = (pid) => setTeamAssign(prev => ({ ...prev, [pid]: teamOf(pid) === 'navy' ? 'white' : 'navy' }));
  const navyRoster = players.filter(p => teamOf(p.id) === 'navy');
  const whiteRoster = players.filter(p => teamOf(p.id) === 'white');
  const statsFor = (id) => stats[id] || emptyPlayerStats();

  const persist = async (next) => {
    setSaving(true);
    const nextPlan = { ...practice.plan, scrimmage: next };
    const { error } = await supabase.from('practices').update({ plan: nextPlan, updated_at: new Date().toISOString() }).eq('id', practice.id);
    setSaving(false);
    if (error) alert('Error saving: ' + error.message);
    if (onSave) onSave(nextPlan);
  };

  const saveNow = () => {
    persist({ navyColor, whiteColor, teamAssign, stats, shotLog, started: true });
  };

  const startScrimmage = () => {
    const fresh = {};
    players.forEach(p => { fresh[p.id] = emptyPlayerStats(); });
    setStats(fresh);
    setShotLog([]);
    setLastAction(null);
    setStarted(true);
  };

  const commitStat = (pid, key, shotPos) => {
    setStats(prev => {
      const cur = prev[pid] || emptyPlayerStats();
      return { ...prev, [pid]: { ...cur, [key]: (cur[key] || 0) + 1 } };
    });
    if (shotPos) {
      setShotLog(prev => [...prev, { playerId: pid, statKey: key, x: shotPos.x, y: shotPos.y, make: key === 'FTM' || key === '3PM' || key === '2PM' }]);
    }
    setLastAction({ playerId: pid, statKey: key });
    setSelectedPlayer(null);
  };

  const tagStat = (pid, key) => {
    if (!pid) return;
    if (key === 'FTM' || key === 'FTA') { commitStat(pid, key, FT_POSITION); return; }
    if (SHOT_KEYS.includes(key)) { setPendingShot({ pid, key }); return; }
    commitStat(pid, key, null);
  };

  const handleCourtTap = (x, y) => {
    if (!pendingShot) return;
    commitStat(pendingShot.pid, pendingShot.key, { x, y });
    setPendingShot(null);
  };

  const undoLast = () => {
    if (!lastAction) return;
    const { playerId, statKey } = lastAction;
    setStats(prev => ({ ...prev, [playerId]: { ...(prev[playerId] || {}), [statKey]: Math.max(0, (prev[playerId]?.[statKey] || 1) - 1) } }));
    setShotLog(prev => {
      const idx = [...prev].map((s, i) => i).reverse().find(i => prev[i].playerId === playerId && prev[i].statKey === statKey);
      return idx == null ? prev : prev.filter((_, i) => i !== idx);
    });
    setLastAction(null);
  };

  const navyPts = navyRoster.reduce((s, p) => s + calcPts(statsFor(p.id)), 0);
  const whitePts = whiteRoster.reduce((s, p) => s + calcPts(statsFor(p.id)), 0);
  const navyEff = navyRoster.reduce((s, p) => s + calcEff(statsFor(p.id)), 0);
  const whiteEff = whiteRoster.reduce((s, p) => s + calcEff(statsFor(p.id)), 0);

  if (!statDefsReady) {
    return <p style={{ color: COLORS.muted }}>Loading...</p>;
  }

  if (!started) {
    return (
      <div>
        <button onClick={onClose} style={{ marginBottom: 16, background: 'none', border: `1px solid ${COLORS.border}`, color: COLORS.text, borderRadius: 7, padding: '8px 14px', cursor: 'pointer' }}>← Back</button>
        <div style={{ background: COLORS.navyMid, border: `1px solid ${COLORS.border}`, borderRadius: 10, padding: 16 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: COLORS.gold, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 12 }}>Scrimmage Setup</div>
          <div style={{ display: 'flex', gap: 10, marginBottom: 16 }}>
            <label style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8, background: COLORS.navyDark, border: `1px solid ${COLORS.border}`, borderRadius: 8, padding: '8px 10px' }}>
              <input type="color" value={navyColor} onChange={e => setNavyColor(e.target.value)} style={{ width: 30, height: 28, border: 'none', borderRadius: 6, cursor: 'pointer', padding: 0 }} />
              <span style={{ fontSize: 12, fontWeight: 700, color: COLORS.text }}>Navy Team</span>
            </label>
            <label style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8, background: COLORS.navyDark, border: `1px solid ${COLORS.border}`, borderRadius: 8, padding: '8px 10px' }}>
              <input type="color" value={whiteColor} onChange={e => setWhiteColor(e.target.value)} style={{ width: 30, height: 28, border: 'none', borderRadius: 6, cursor: 'pointer', padding: 0 }} />
              <span style={{ fontSize: 12, fontWeight: 700, color: COLORS.text }}>White Team</span>
            </label>
          </div>
          <div style={{ fontSize: 11, color: COLORS.muted, fontWeight: 600, marginBottom: 8 }}>Tap a player to switch their team</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 16 }}>
            {players.map(p => {
              const t = teamOf(p.id);
              const color = t === 'navy' ? navyColor : whiteColor;
              const isLight = t === 'white';
              return (
                <button key={p.id} onClick={() => toggleTeam(p.id)}
                  style={{ padding: '7px 12px', borderRadius: 9, border: `2px solid ${color}`, background: color, color: isLight ? COLORS.textDark : '#fff', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
                  #{p.number || '—'} {(p.name || '').split(' ')[0]}
                </button>
              );
            })}
          </div>
          <button onClick={startScrimmage} style={{ width: '100%', padding: 11, background: COLORS.gold, border: 'none', borderRadius: 10, color: COLORS.textDark, fontWeight: 800, fontSize: 14, cursor: 'pointer' }}>
            Start Scrimmage →
          </button>
        </div>
      </div>
    );
  }

  const rosterColumn = (roster, color, side) => (
    <div style={{ width: 78, display: 'flex', flexDirection: 'column', gap: 3, overflowY: 'auto', maxHeight: 320, background: `${color}22`, borderRadius: 8, padding: 4 }}>
      {roster.map(p => {
        const sel = selectedPlayer === p.id;
        const eff = calcEff(statsFor(p.id));
        const isLight = side === 'white';
        return (
          <div key={p.id}>
            <button onClick={() => { if (pendingShot) return; setSelectedPlayer(sel ? null : p.id); }}
              style={{ width: '100%', background: sel ? color : `${color}30`, border: sel ? `2px solid ${color}` : `1px solid ${COLORS.border}`, borderRadius: '7px 7px 0 0', padding: '5px 3px', cursor: 'pointer', textAlign: 'center' }}>
              <div style={{ fontSize: 13, fontWeight: 900, lineHeight: 1, color: sel ? (isLight ? COLORS.textDark : '#fff') : color }}>{p.number || '—'}</div>
              <div style={{ fontSize: 9, fontWeight: 700, lineHeight: 1.2, marginTop: 1, color: sel ? (isLight ? COLORS.textDark : '#fff') : COLORS.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{(p.name || '').split(' ')[0]}</div>
              <div style={{ fontSize: 9, marginTop: 1, fontWeight: 700, color: sel ? (isLight ? 'rgba(13,27,46,0.7)' : 'rgba(255,255,255,0.7)') : COLORS.muted }}>{eff >= 0 ? '+' : ''}{eff}</div>
            </button>
            <button onClick={() => toggleTeam(p.id)}
              style={{ width: '100%', background: 'rgba(0,0,0,0.35)', border: `1px solid ${COLORS.border}`, borderTop: 'none', borderRadius: '0 0 7px 7px', color: '#fff', fontSize: 8, fontWeight: 800, cursor: 'pointer', padding: '3px 0' }}>
              ⇄ {side === 'navy' ? 'White' : 'Navy'}
            </button>
          </div>
        );
      })}
    </div>
  );

  const btnStyle = (isGreen) => ({
    padding: '7px 2px', borderRadius: 7, cursor: 'pointer', textAlign: 'center',
    background: isGreen ? COLORS.statPosBg : COLORS.statNegBg,
    border: `2px solid ${isGreen ? COLORS.statPosBorder : COLORS.statNegBorder}`,
    color: isGreen ? COLORS.statPosText : COLORS.statNegText, fontWeight: 700,
  });
  const GREEN_KEYS = ["3PM", "2PM", "FTM", "O", "D", "AST", "STL"];
  const RED_KEYS = ["3PA", "2PA", "FTA", "TO", "AP", "PF"];
  const LIVE_KEYS = new Set([...GREEN_KEYS, ...RED_KEYS]);
  const greenDefs = GREEN_KEYS.map(k => STAT_DEFS.find(d => d.key === k)).filter(Boolean);
  const redDefs = RED_KEYS.map(k => STAT_DEFS.find(d => d.key === k)).filter(Boolean);
  const specialPosDefs = STAT_DEFS.filter(d => !LIVE_KEYS.has(d.key) && d.value >= 0);
  const specialNegDefs = STAT_DEFS.filter(d => !LIVE_KEYS.has(d.key) && d.value < 0);
  const renderQuickBtn = (def) => (
    <button key={def.key} onClick={() => tagStat(selectedPlayer, def.key)} disabled={!selectedPlayer}
      style={{ ...btnStyle(def.value >= 0), opacity: selectedPlayer ? 1 : 0.5 }}>
      <div style={{ fontSize: 10 }}>{def.abbr}</div>
      <div style={{ fontSize: 13, fontWeight: 900 }}>{statsFor(selectedPlayer || '')[def.key] || 0}</div>
    </button>
  );
  const renderSpBtn = (mode) => {
    const isGreen = mode === 'pos';
    const opts = isGreen ? specialPosDefs : specialNegDefs;
    const isOpen = specialPicker === mode;
    return (
      <button key={`sp-${mode}`} disabled={opts.length === 0 || !selectedPlayer} onClick={() => setSpecialPicker(isOpen ? null : mode)}
        style={{ ...btnStyle(isGreen), opacity: (selectedPlayer && opts.length > 0) ? 1 : 0.5, position: 'relative' }}>
        <div style={{ fontSize: 9, fontWeight: 700 }}>SPECIAL</div>
        <div style={{ fontSize: 13, fontWeight: 900 }}>SP{isOpen ? ' \u25B2' : ''}</div>
      </button>
    );
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <button onClick={onClose} style={{ background: 'none', border: `1px solid ${COLORS.border}`, color: COLORS.text, borderRadius: 7, padding: '6px 12px', cursor: 'pointer', fontSize: 12 }}>← Back</button>
        <div style={{ fontSize: 11, color: COLORS.muted }}>{saving ? 'Saving…' : 'Saved'}</div>
        <button onClick={saveNow} style={{ background: COLORS.gold, border: 'none', color: COLORS.textDark, fontWeight: 800, fontSize: 12, padding: '6px 14px', borderRadius: 7, cursor: 'pointer' }}>💾 Save</button>
      </div>

      <div style={{ background: '#060f1a', border: `1px solid ${COLORS.border}`, borderRadius: 9, padding: '8px 12px', marginBottom: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ textAlign: 'center', flex: 1 }}>
            <div style={{ fontSize: 9, fontWeight: 700, letterSpacing: 2, color: navyColor, textTransform: 'uppercase' }}>Navy</div>
            <div style={{ fontSize: 28, fontWeight: 900, color: navyColor, lineHeight: 1 }}>{navyPts}</div>
            <div style={{ fontSize: 10, color: COLORS.muted }}>EFF <span style={{ color: navyEff >= 0 ? COLORS.green : COLORS.red, fontWeight: 800 }}>{navyEff >= 0 ? '+' : ''}{navyEff}</span></div>
          </div>
          <div style={{ textAlign: 'center', flex: 1 }}>
            <div style={{ fontSize: 9, color: COLORS.muted, fontWeight: 600 }}>{practice.date}</div>
            {lastAction && <button onClick={undoLast} style={{ fontSize: 9, color: COLORS.gold, background: 'none', border: `1px solid ${COLORS.gold}`, borderRadius: 5, padding: '2px 7px', cursor: 'pointer', fontWeight: 700, marginTop: 2 }}>↩ Undo</button>}
          </div>
          <div style={{ textAlign: 'center', flex: 1 }}>
            <div style={{ fontSize: 9, fontWeight: 700, letterSpacing: 2, color: whiteColor, textTransform: 'uppercase' }}>White</div>
            <div style={{ fontSize: 28, fontWeight: 900, color: whiteColor, lineHeight: 1 }}>{whitePts}</div>
            <div style={{ fontSize: 10, color: COLORS.muted }}>EFF <span style={{ color: whiteEff >= 0 ? COLORS.green : COLORS.red, fontWeight: 800 }}>{whiteEff >= 0 ? '+' : ''}{whiteEff}</span></div>
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
        {rosterColumn(navyRoster, navyColor, 'navy')}
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <svg viewBox="0 0 300 260" style={{ width: '100%', display: 'block', background: '#c8922a', borderRadius: 8 }}>
            <rect x="5" y="5" width="290" height="250" fill="#c8922a" stroke="#fff" strokeWidth="2" rx="3" />
            <rect x="100" y="5" width="100" height="115" fill="#a06414" stroke="#fff" strokeWidth="1.5" />
            <line x1="100" y1="120" x2="200" y2="120" stroke="#fff" strokeWidth="1.5" />
            <path d="M100 120 A50 50 0 0 1 200 120" fill="none" stroke="#fff" strokeWidth="1.5" />
            <path d="M100 120 A50 50 0 0 0 200 120" fill="none" stroke="#fff" strokeWidth="1.5" strokeDasharray="5 3" />
            <line x1="125" y1="20" x2="175" y2="20" stroke="#fff" strokeWidth="2.5" />
            <circle cx="150" cy="32" r="10" fill="none" stroke="#fff" strokeWidth="1.5" />
            <circle cx="150" cy="32" r="2" fill="#fff" />
            <path d="M129 32 A21 21 0 0 0 171 32" fill="none" stroke="#fff" strokeWidth="1.5" />
            <line x1="18" y1="5" x2="18" y2="120" stroke="#fff" strokeWidth="1.5" />
            <line x1="282" y1="5" x2="282" y2="120" stroke="#fff" strokeWidth="1.5" />
            <path d="M18 120 A145 145 0 0 0 282 120" fill="none" stroke="#fff" strokeWidth="1.5" />
            <line x1="5" y1="252" x2="295" y2="252" stroke="#fff" strokeWidth="1.5" />
            <path d="M115 252 A35 35 0 0 1 185 252" fill="none" stroke="#fff" strokeWidth="1.5" strokeDasharray="4 3" />
            <text x="150" y="195" textAnchor="middle" fontSize="11" fill="rgba(255,255,255,0.7)" fontWeight="700">
              {pendingShot ? 'tap court to record shot' : selectedPlayer ? 'tap stat' : 'tap player first'}
            </text>
          </svg>
        </div>
        {rosterColumn(whiteRoster, whiteColor, 'white')}
      </div>

      {pendingShot && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', zIndex: 150, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div style={{ width: '100%', maxWidth: 420 }}>
            <div style={{ textAlign: 'center', marginBottom: 10, color: COLORS.text, fontWeight: 700 }}>Tap the court where the shot was taken</div>
            <CourtSVG shots={shotLog.filter(s => s.playerId === pendingShot.pid)} onTap={handleCourtTap} interactive={true} />
            <button onClick={() => setPendingShot(null)} style={{ marginTop: 10, width: '100%', padding: 12, background: 'none', border: '1px solid #ccc', color: COLORS.text, borderRadius: 8, cursor: 'pointer' }}>Cancel Shot</button>
          </div>
        </div>
      )}

      <div style={{ position: 'relative' }}>
        <div style={{ display: 'flex', gap: 8 }}>
          <div style={{ flex: 1, display: 'grid', gridTemplateColumns: 'repeat(2,1fr)', gap: 5 }}>
            {greenDefs.map(renderQuickBtn)}
            {renderSpBtn('pos')}
          </div>
          <div style={{ width: 1, background: COLORS.border, alignSelf: 'stretch' }} />
          <div style={{ flex: 1, display: 'grid', gridTemplateColumns: 'repeat(2,1fr)', gap: 5 }}>
            {redDefs.map(renderQuickBtn)}
            {renderSpBtn('neg')}
          </div>
        </div>
        {specialPicker && (() => {
          const opts = specialPicker === 'pos' ? specialPosDefs : specialNegDefs;
          const isGreen = specialPicker === 'pos';
          return (
            <div style={{ position: 'absolute', bottom: '100%', [isGreen ? 'left' : 'right']: 0, marginBottom: 6, background: COLORS.navyMid, border: `2px solid ${isGreen ? COLORS.green : COLORS.red}`, borderRadius: 10, padding: 8, zIndex: 50, minWidth: 170, boxShadow: '0 -6px 24px rgba(0,0,0,0.5)' }}>
              <div style={{ fontSize: 10, fontWeight: 700, color: COLORS.muted, marginBottom: 6, textAlign: 'center' }}>{isGreen ? 'Special (+)' : 'Special (-)'}</div>
              {opts.map(def => (
                <button key={def.key} onClick={() => { setSpecialPicker(null); tagStat(selectedPlayer, def.key); }} disabled={!selectedPlayer}
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', padding: '8px 10px', background: 'rgba(255,255,255,0.06)', border: 'none', borderRadius: 7, color: COLORS.text, fontSize: 12, fontWeight: 700, cursor: 'pointer', marginBottom: 4, opacity: selectedPlayer ? 1 : 0.5 }}>
                  <span>{def.label}</span>
                  <span style={{ color: isGreen ? COLORS.green : COLORS.red, fontWeight: 900 }}>{def.value >= 0 ? '+' : ''}{def.value}</span>
                </button>
              ))}
            </div>
          );
        })()}
      </div>
    </div>
  );
}

export function FormatPicker({ value, onChange }) {
  const { colors: COLORS } = useTheme();
  const isCustomActive = !GAME_FORMAT_PRESETS.some(f => f.key === value.key);

  const selectPreset = (preset) => onChange(preset);
  const setCustomPeriods = (n) => onChange({ ...value, key: 'custom', periodLabel: 'Period', periods: Math.max(1, n), otMinutes: value.otMinutes || 4 });
  const setCustomMinutes = (n) => onChange({ ...value, key: 'custom', periodLabel: value.periodLabel || 'Period', minutes: Math.max(1, n), otMinutes: value.otMinutes || 4 });

  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,1fr)', gap: 6, marginBottom: 10 }}>
        {GAME_FORMAT_PRESETS.map(f => (
          <button key={f.key} onClick={() => selectPreset(f)}
            style={{ padding: '9px 8px', borderRadius: 8, border: value.key === f.key ? `2px solid ${COLORS.gold}` : `1px solid ${COLORS.border}`, background: value.key === f.key ? 'rgba(200,168,75,0.15)' : COLORS.navyDark, color: value.key === f.key ? COLORS.gold : COLORS.text, fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
            {f.label}
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ fontSize: 11, color: COLORS.muted }}>Custom:</div>
        <input type="number" value={isCustomActive ? value.periods : ''} placeholder={String(value.periods)} onChange={e => setCustomPeriods(parseInt(e.target.value, 10) || 1)}
          style={{ width: 50, background: COLORS.navyDark, border: `1px solid ${COLORS.border}`, borderRadius: 7, padding: '6px 6px', color: COLORS.text, fontSize: 13, textAlign: 'center' }} />
        <div style={{ fontSize: 11, color: COLORS.muted }}>periods of</div>
        <input type="number" value={isCustomActive ? value.minutes : ''} placeholder={String(value.minutes)} onChange={e => setCustomMinutes(parseInt(e.target.value, 10) || 1)}
          style={{ width: 50, background: COLORS.navyDark, border: `1px solid ${COLORS.border}`, borderRadius: 7, padding: '6px 6px', color: COLORS.text, fontSize: 13, textAlign: 'center' }} />
        <div style={{ fontSize: 11, color: COLORS.muted }}>min</div>
      </div>
    </div>
  );
}


// ============================================================================
// Game report: Report / Box score / Insights / Stats for one finished game.
// Everything is computed from the game's saved stats, shot log and play log.
// ============================================================================

const gk = (st, k) => (st && st[k]) || 0;
const KEYS = ['2PM', '2PA', '3PM', '3PA', 'FTM', 'FTA', 'O', 'D', 'AST', 'STL', 'TO', 'BS', 'PF'];
const pctN = (a, b) => (b > 0 ? (a / b) * 100 : 0);
const pctS = (a, b) => (b > 0 ? Math.round((a / b) * 100) + '%' : '–');
const fmtMin = (sec) => { const s = Math.round(sec || 0); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const initials = (name) => (name || '?').split(' ').filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase();
const shortName = (name) => { const p = (name || '').split(' ').filter(Boolean); return p.length < 2 ? (name || '?') : p[0][0] + '. ' + p.slice(1).join(' '); };

function teamTotals(stats, add) {
  const t = {};
  KEYS.forEach(k => { t[k] = gk(stats, k); });
  const a = add || {};
  const fgm = t['2PM'] + t['3PM'];
  const fga = fgm + t['2PA'] + t['3PA'];
  const tpa = t['3PM'] + t['3PA'];
  const fta = t['FTM'] + t['FTA'];
  const oreb = t['O'] + (a.O || 0), dreb = t['D'] + (a.D || 0);
  return {
    pts: t['2PM'] * 2 + t['3PM'] * 3 + t['FTM'], fgm, fga, tpm: t['3PM'], tpa, twoM: t['2PM'], twoA: t['2PM'] + t['2PA'],
    ftm: t['FTM'], fta, oreb, dreb, reb: oreb + dreb, ast: t['AST'], stl: t['STL'], to: t['TO'], blk: t['BS'], pf: t['PF'],
    misses: (t['2PA'] + t['3PA']),
  };
}

function zoneOf(s) {
  const dx = s.x * 5, dy = s.y * 4.7;
  const three = typeof s.statKey === 'string' && s.statKey.startsWith('3');
  if (three) return dy <= 200 ? 'Corner three' : 'Above the break';
  if (dx >= 170 && dx <= 330 && dy <= 200) return 'Paint';
  return 'Mid range';
}
const ZONES = ['Paint', 'Mid range', 'Corner three', 'Above the break'];

function ratingFor(v, cuts) {
  // cuts = [super, good, okay]; higher is better
  if (v >= cuts[0]) return 'Super';
  if (v >= cuts[1]) return 'Good';
  if (v >= cuts[2]) return 'Okay';
  return 'Needs work';
}

export function buildReport(game, players, opponent, oppFallbackName) {
  const ps = game.player_stats || {};
  const raw = Array.isArray(game.meta?.actionHistory) ? game.meta.actionHistory : [];
  const hasLog = raw.length > 0;
  const inf = hasLog ? inferMissingRebounds(raw) : { actions: raw, added: { usO: 0, usD: 0, oppO: 0, oppD: 0 } };
  const actions = inf.actions;

  const usStats = {}, opStats = {};
  KEYS.forEach(k => { usStats[k] = 0; opStats[k] = 0; });
  Object.entries(ps).forEach(([pid, st]) => {
    const tgt = pid === 'OPP' ? opStats : usStats;
    KEYS.forEach(k => { tgt[k] += gk(st, k); });
  });
  const us = teamTotals(usStats, { O: inf.added.usO, D: inf.added.usD });
  const op = teamTotals(opStats, { O: inf.added.oppO, D: inf.added.oppD });

  const ourScore = game.meta?.ourScore != null ? Number(game.meta.ourScore) : us.pts;
  const theirScore = game.meta?.theirScore != null ? Number(game.meta.theirScore) : op.pts;

  const nameOf = {};
  players.forEach(p => { nameOf[p.id] = p; });

  // scoring by period + best runs
  const qs = {};
  const runs = {};
  let runSide = null, runPts = 0, runPeriod = null;
  const closeRun = () => {
    if (runSide && runPeriod != null) {
      runs[runPeriod] = runs[runPeriod] || { us: 0, opp: 0 };
      if (runPts > runs[runPeriod][runSide]) runs[runPeriod][runSide] = runPts;
    }
  };
  raw.forEach(a => {
    const v = a.key === '2PM' ? 2 : a.key === '3PM' ? 3 : a.key === 'FTM' ? 1 : 0;
    if (!v) return;
    const p = a.period || 1;
    const side = a.playerId === 'OPP' ? 'opp' : 'us';
    qs[p] = qs[p] || { us: 0, opp: 0 };
    qs[p][side] += v;
    if (side === runSide && p === runPeriod) { runPts += v; } else { closeRun(); runSide = side; runPts = v; runPeriod = p; }
  });
  closeRun();
  const fmtPeriods = game.game_format?.periods || 4;
  const periodsList = Object.keys(qs).map(Number).sort((a, b) => a - b);
  for (let q = 1; q <= fmtPeriods; q++) if (hasLog && !periodsList.includes(q)) { qs[q] = { us: 0, opp: 0 }; periodsList.push(q); }
  periodsList.sort((a, b) => a - b);
  const pLabel = (q) => (q > fmtPeriods ? (q - fmtPeriods === 1 ? 'OT' : 'OT' + (q - fmtPeriods)) : 'Q' + q);

  // per player lines
  const minutesLog = game.meta?.minutesLog || {};
  const lines = players.map(p => {
    const st = ps[p.id] || {};
    const t = teamTotals(st);
    const minSec = minutesLog[p.id] || 0;
    const dnp = minSec === 0 && Object.values(st).every(v => !v);
    return { p, t, minSec, dnp, pts: t.pts, eff: calcEff(st) };
  });

  // lineups
  const book = game.meta?.lineupBook || [];
  const lu = {};
  raw.forEach(a => {
    const v = a.key === '2PM' ? 2 : a.key === '3PM' ? 3 : a.key === 'FTM' ? 1 : 0;
    if (!v || a.lu == null || !book[a.lu]) return;
    const key = [...book[a.lu]].sort().join(',');
    lu[key] = lu[key] || { ids: [...book[a.lu]].sort(), f: 0, a: 0 };
    lu[key][a.playerId === 'OPP' ? 'a' : 'f'] += v;
  });
  const lineups = Object.values(lu).filter(l => l.f + l.a >= 4).map(l => ({ ...l, net: l.f - l.a })).sort((x, y) => y.net - x.net);

  // possessions
  const recs = hasLog ? computePossessions(actions) : [];
  const possUs = hasLog ? recs.filter(r => r.side === 'us').length : Math.round(us.fga - us.oreb + us.to + 0.44 * us.fta);
  const possOp = hasLog ? recs.filter(r => r.side === 'opp').length : Math.round(op.fga - op.oreb + op.to + 0.44 * op.fta);
  const pto = hasLog ? { us: pointsOffTurnovers(recs, 'us').pts, opp: pointsOffTurnovers(recs, 'opp').pts } : null;
  const sc = hasLog ? secondChancePoints(actions) : null;

  // shots by zone
  const shotLog = game.shot_log || [];
  const zoneStats = (isOpp) => {
    const z = {};
    ZONES.forEach(n => { z[n] = { m: 0, a: 0 }; });
    shotLog.filter(s => (s.playerId === 'OPP') === isOpp && typeof s.x === 'number').forEach(s => {
      const n = zoneOf(s); z[n].a += 1; if (s.make) z[n].m += 1;
    });
    return z;
  };

  // per-period event counts
  const perQ = (fn) => {
    const o = {};
    actions.forEach(a => { const q = a.period || 1; if (fn(a)) o[q] = (o[q] || 0) + 1; });
    return o;
  };
  const sideOf = (a) => (a.playerId === 'OPP' ? 'opp' : 'us');
  const ev = {
    oppMissByQ: perQ(a => sideOf(a) === 'opp' && (a.key === '2PA' || a.key === '3PA')),
    usDrebByQ: perQ(a => sideOf(a) === 'us' && a.key === 'D'),
    usMissByQ: perQ(a => sideOf(a) === 'us' && (a.key === '2PA' || a.key === '3PA')),
    oppDrebByQ: perQ(a => sideOf(a) === 'opp' && a.key === 'D'),
    usOrebByQ: perQ(a => sideOf(a) === 'us' && a.key === 'O'),
    oppToByQ: perQ(a => sideOf(a) === 'opp' && a.key === 'TO'),
    usToByQ: perQ(a => sideOf(a) === 'us' && a.key === 'TO'),
  };
  const pfByPlayerQ = {};
  raw.forEach(a => { if (a.key === 'PF' && a.playerId !== 'OPP') { const q = a.period || 1; pfByPlayerQ[a.playerId] = pfByPlayerQ[a.playerId] || {}; pfByPlayerQ[a.playerId][q] = (pfByPlayerQ[a.playerId][q] || 0) + 1; } });
  const stealEvents = raw.filter(a => a.key === 'STL' && a.playerId !== 'OPP');
  const blockEvents = raw.filter(a => a.key === 'BS' && a.playerId !== 'OPP');

  return {
    hasLog, actions, raw, us, op, ourScore, theirScore, qs, runs, periodsList, pLabel, lines, lineups, nameOf,
    possUs, possOp, pto, sc, shotLog, zoneStats, ev, pfByPlayerQ, stealEvents, blockEvents, added: inf.added,
    oppName: opponent?.name || game.meta?.opponentName || game.opponents?.name || oppFallbackName || 'Opponent',
  };
}

// ---------- written summaries ----------
function summaryText(R, abbr) {
  const { us, op, ourScore, theirScore, lines } = R;
  const margin = ourScore - theirScore;
  const won = margin > 0;
  const bits = [];
  bits.push(margin === 0 ? `We tied ${ourScore} to ${theirScore}.` : `We ${won ? 'won' : 'lost'} by ${Math.abs(margin)}, ${ourScore} to ${theirScore}.`);
  const toD = op.to - us.to;
  const rebD = us.reb - op.reb;
  const parts = [];
  if (toD !== 0) parts.push(`${Math.abs(toD)} ${toD > 0 ? 'fewer' : 'more'} turnover${Math.abs(toD) === 1 ? '' : 's'}`);
  if (rebD !== 0) parts.push(`${Math.abs(rebD)} ${rebD > 0 ? 'more' : 'fewer'} rebound${Math.abs(rebD) === 1 ? '' : 's'}`);
  if (parts.length) bits.push(`We had ${parts.join(' and ')}.`);
  if (us.fga && op.fga) bits.push(`We shot ${Math.round(pctN(us.fgm, us.fga))}% from the field to their ${Math.round(pctN(op.fgm, op.fga))}%.`);
  const top = [...lines].sort((a, b) => b.pts - a.pts).filter(l => l.pts > 0);
  if (top[0]) bits.push(`${top[0].p.name} led the scoring with ${top[0].pts} points${top[1] ? ` and ${top[1].p.name} added ${top[1].pts}` : ''}.`);
  return bits.join(' ');
}

function quarterNote(R, q) {
  const s = R.qs[q];
  const r = R.runs[q] || { us: 0, opp: 0 };
  const diff = s.us - s.opp;
  const name = R.pLabel(q);
  if (diff === 0 && s.us === 0) return 'No scoring tagged.';
  if (diff > 0) return r.us >= 6 ? `A ${r.us} to ${r.opp || 0} run put us in control.` : `We took the ${name === 'OT' ? 'overtime' : 'quarter'} ${s.us} to ${s.opp}.`;
  if (diff < 0) return r.opp >= 6 ? `A ${r.opp} to ${r.us || 0} run swung it their way.` : `They took the ${name === 'OT' ? 'overtime' : 'quarter'} ${s.opp} to ${s.us}.`;
  return 'Even quarter, nobody could separate.';
}

function buildInsights(R) {
  const { us, op } = R;
  const cards = [];
  const ast = us.ast, fgm = us.fgm;
  const astRate = pctN(Math.min(ast, fgm), fgm);
  cards.push({ title: 'Assist rate', rating: ratingFor(astRate, [58, 45, 35]), text: `${Math.min(ast, fgm)} of our ${fgm} baskets came straight from a pass, an assist rate of ${astRate.toFixed(1)}%.${op.ast > 0 ? ` ${R.oppName} assisted ${op.ast} of their ${op.fgm}.` : ''}` });
  const toDiff = op.to - us.to;
  cards.push({ title: 'Turnovers', rating: ratingFor(toDiff, [3, 0, -3]), text: `We gave it away ${us.to} times to their ${op.to}, with ${us.stl} steals of our own against ${op.stl} for them.${toDiff < 0 ? ' Taking care of the ball is the easiest fix on the board.' : ''}` });
  const pps = us.fga ? us.pts / us.fga : 0;
  const oppPps = op.fga ? op.pts / op.fga : 0;
  cards.push({ title: 'Points per shot', rating: ratingFor(pps, [1.1, 0.95, 0.8]), text: `Every shot was worth ${pps.toFixed(2)} points to us against ${oppPps.toFixed(2)} for ${R.oppName}. We made ${us.fgm} of ${us.fga} from the field and ${us.ftm} of ${us.fta} at the line.` });
  const efg = us.fga ? ((us.fgm + 0.5 * us.tpm) / us.fga) * 100 : 0;
  cards.push({ title: 'Shot mix', rating: ratingFor(efg, [54, 47, 40]), text: `${us.twoA} of our ${us.fga} shots came inside the arc. We made ${us.twoM} of those twos and ${us.tpm} of ${us.tpa} threes, an effective FG% of ${efg.toFixed(1)}%.` });
  const rebDiff = us.reb - op.reb;
  cards.push({ title: 'Rebounds', rating: ratingFor(rebDiff, [6, 0, -6]), text: `We ${rebDiff >= 0 ? 'won' : 'lost'} the glass ${us.reb} to ${op.reb}. ${us.oreb} of our ${us.misses} misses came back to us, so second chances ${us.oreb >= op.oreb ? 'were a weapon' : 'were hard to come by'}.` });
  const impact = us.stl + us.blk, oppImpact = op.stl + op.blk;
  cards.push({ title: 'Defensive impact', rating: ratingFor(impact - oppImpact, [5, 0, -4]), text: `${impact} stops in all, ${us.stl} steals and ${us.blk} blocks, against ${op.stl} and ${op.blk} for ${R.oppName}.` });
  const ftPct = pctN(us.ftm, us.fta);
  if (us.fta > 0) cards.push({ title: 'Free throws', rating: ratingFor(ftPct, [78, 65, 55]), text: `${us.ftm} of ${us.fta} at the line, ${Math.round(ftPct)}%.${us.fta - us.ftm >= 3 ? ` That left ${us.fta - us.ftm} points on the floor.` : ''}` });

  // coaching notes
  const notes = [];
  if (R.hasLog && R.periodsList.length) {
    const worst = [...R.periodsList].sort((a, b) => (R.qs[a].us - R.qs[a].opp) - (R.qs[b].us - R.qs[b].opp))[0];
    const d = R.qs[worst].us - R.qs[worst].opp;
    if (d < 0) notes.push({ title: `We lost ${R.pLabel(worst) === 'OT' ? 'overtime' : 'the ' + ['', 'first', 'second', 'third', 'fourth'][worst] + ' quarter'}`, text: `${R.oppName} won it ${R.qs[worst].opp} to ${R.qs[worst].us}. Holding a lead or staying close through that stretch is the next step.` });
  }
  if (us.fta - us.ftm >= 3) notes.push({ title: `Free throws left ${us.fta - us.ftm} points on the floor`, text: `${us.ftm} of ${us.fta} at the line, ${Math.round(ftPct)}%. Spend a few minutes at the line in practice.` });
  R.lines.filter(l => l.t.pf >= 3).sort((a, b) => b.t.pf - a.t.pf).slice(0, 2).forEach(l => {
    notes.push({ title: `Keep ${l.p.name} out of foul trouble`, text: `${l.p.name} finished with ${l.t.pf} fouls, ${l.pts} points and ${l.t.reb} rebounds. Give them a rest earlier to keep them fresh and available late.` });
  });
  if (us.to - op.to >= 3) notes.push({ title: 'Clean up the turnovers', text: `We committed ${us.to} to their ${op.to}.${R.pto ? ` They scored ${R.pto.opp} points off our turnovers.` : ''}` });
  const best = [...R.lines].filter(l => !l.dnp).sort((a, b) => b.t.ast - a.t.ast)[0];
  if (best && best.t.ast >= 3) notes.push({ title: `Run the offence through ${best.p.name}`, text: `${best.p.name} finished with ${best.t.ast} assists and ${best.t.to} turnovers. When we need a basket, the ball should be in their hands.` });
  return { cards, notes: notes.slice(0, 5), efg };
}

// ============================================================================
// UI
// ============================================================================
// ---------- player report (one player, one game) ----------
function playerReport(R, game, pid) {
  const l = R.lines.find(x => x.p.id === pid);
  if (!l) return null;
  const t = l.t;
  const name = l.p.name;
  const book = game.meta?.lineupBook || [];
  let pm = null;
  if (R.hasLog && book.length) {
    let f = 0, a = 0, any = false;
    R.raw.forEach(x => {
      const v = x.key === '2PM' ? 2 : x.key === '3PM' ? 3 : x.key === 'FTM' ? 1 : 0;
      if (!v || x.lu == null || !book[x.lu] || !book[x.lu].includes(pid)) return;
      any = true;
      if (x.playerId === 'OPP') a += v; else f += v;
    });
    if (any) pm = { f, a, net: f - a };
  }
  const byQ = {};
  R.raw.filter(x => x.playerId === pid).forEach(x => {
    const v = x.key === '2PM' ? 2 : x.key === '3PM' ? 3 : x.key === 'FTM' ? 1 : 0;
    if (v) byQ[x.period || 1] = (byQ[x.period || 1] || 0) + v;
  });
  const zones = {};
  ZONES.forEach(n => { zones[n] = { m: 0, a: 0 }; });
  const shots = R.shotLog.filter(s => s.playerId === pid && typeof s.x === 'number');
  shots.forEach(s => { const n = zoneOf(s); zones[n].a += 1; if (s.make) zones[n].m += 1; });
  const share = R.us.pts > 0 ? Math.round((t.pts / R.us.pts) * 100) : 0;
  const tsDen = 2 * (t.fga + 0.44 * t.fta);
  const ts = tsDen > 0 ? (t.pts / tsDen) * 100 : 0;
  const eff = calcEff(game.player_stats?.[pid] || {});
  const dnp = l.dnp;
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  const cards = [];
  if (!dnp) {
    if (t.fga + t.fta >= 2) cards.push({ title: 'Scoring efficiency', rating: ratingFor(ts, [58, 48, 38]), text: `${t.pts} points on ${t.fga} shots and ${t.fta} free throw attempts, a true shooting percentage of ${ts.toFixed(1)}%.` });
    cards.push({ title: 'Rebounding', rating: ratingFor(t.reb, [8, 5, 3]), text: `${plural(t.reb, 'rebound')}, ${t.oreb} offensive and ${t.dreb} defensive.` });
    if (t.ast + t.to > 0) cards.push({ title: 'Playmaking', rating: ratingFor(t.ast - t.to, [3, 1, -1]), text: `${plural(t.ast, 'assist')} against ${plural(t.to, 'turnover')}.` });
    cards.push({ title: 'Defensive impact', rating: ratingFor(t.stl + t.blk, [4, 2, 0]), text: `${plural(t.stl, 'steal')} and ${plural(t.blk, 'block')}.` });
    cards.push({ title: 'Ball security', rating: ratingFor(-t.to, [-1, -2, -3]), text: t.to === 0 ? 'No turnovers.' : `${plural(t.to, 'turnover')} in ${fmtMin(l.minSec)} of play.` });
    if (t.fta >= 2) cards.push({ title: 'Free throws', rating: ratingFor(pctN(t.ftm, t.fta), [78, 65, 55]), text: `${t.ftm} of ${t.fta} at the line, ${Math.round(pctN(t.ftm, t.fta))}%.` });
  }
  const notes = [];
  if (!dnp && t.pf >= 3) notes.push({ title: 'Foul trouble', text: `${name} finished with ${t.pf} fouls. Watching the early fouls keeps them on the floor late.` });
  if (!dnp && t.to > t.ast + 2) notes.push({ title: 'Take care of the ball', text: `${plural(t.to, 'turnover')} to ${plural(t.ast, 'assist')}. Simple reads and strong passes will clean that up.` });
  if (!dnp && t.fta - t.ftm >= 3) notes.push({ title: 'Free throws', text: `Missed ${t.fta - t.ftm} free throws. A few minutes at the line in practice.` });

  let summary;
  if (dnp) {
    summary = `${name} did not play in this game.`;
  } else {
    const s = [];
    s.push(`${name} scored ${plural(t.pts, 'point')}${t.fga ? ` on ${t.fgm}-of-${t.fga} shooting` : ''}${t.tpm ? `, including ${plural(t.tpm, 'three')}` : ''}.`);
    const extra = [];
    if (t.reb) extra.push(plural(t.reb, 'rebound'));
    if (t.ast) extra.push(plural(t.ast, 'assist'));
    if (t.stl) extra.push(plural(t.stl, 'steal'));
    if (t.blk) extra.push(plural(t.blk, 'block'));
    const joined = extra.length > 1 ? extra.slice(0, -1).join(', ') + ' and ' + extra[extra.length - 1] : extra[0];
    if (extra.length) s.push(`Also added ${joined} in ${fmtMin(l.minSec)}.`);
    else if (l.minSec) s.push(`Played ${fmtMin(l.minSec)}.`);
    if (t.to > 0) s.push(`Committed ${plural(t.to, 'turnover')}.`);
    if (t.pts > 0 && share > 0) s.push(`Accounted for ${share}% of our points.`);
    const bq = Object.keys(byQ).map(Number).sort((a, b) => byQ[b] - byQ[a])[0];
    if (bq != null && byQ[bq] > 0 && R.periodsList.length > 1) s.push(`Best scoring stretch: ${R.pLabel(bq)} with ${byQ[bq]}.`);
    if (pm) s.push(`We were ${pm.net > 0 ? '+' : ''}${pm.net} while on the floor.`);
    summary = s.join(' ');
  }
  return { l, t, name, pm, byQ, zones, shots, share, ts, eff, dnp, cards, notes, summary };
}

// ---------- share image (drawn directly on a canvas) ----------
const IMG_FONT = '-apple-system, "SF Pro Display", Helvetica, Arial, sans-serif';
function imgRR(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function imgTxt(ctx, s, x, y, o) {
  const op = o || {};
  ctx.font = `${op.weight || 600} ${op.size || 28}px ${IMG_FONT}`;
  ctx.fillStyle = op.color || '#ffffff';
  ctx.textAlign = op.align || 'left';
  ctx.textBaseline = 'alphabetic';
  if ('letterSpacing' in ctx) ctx.letterSpacing = (op.ls || 0) + 'px';
  ctx.fillText(String(s), x, y);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
}
function imgWrap(ctx, text, maxW, size, weight) {
  ctx.font = `${weight || 500} ${size}px ${IMG_FONT}`;
  const words = String(text).split(' ');
  const out = []; let line = '';
  words.forEach(w => {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width > maxW && line) { out.push(line); line = w; } else line = test;
  });
  if (line) out.push(line);
  return out;
}
function imgCanvas(C, W, H) {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, C.navyDark || '#0d1b2e'); g.addColorStop(1, C.navy || '#1a3a6b');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const rg = ctx.createRadialGradient(W * 0.85, 0, 0, W * 0.85, 0, W * 0.9);
  rg.addColorStop(0, 'rgba(255,255,255,0.10)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
  return { cv, ctx };
}
const toPng = (cv) => new Promise((res, rej) => cv.toBlob(b => (b ? res(b) : rej(new Error('png'))), 'image/png'));

async function drawTeamCard(C, R, info) {
  const W = 1080, H = 1350, P = 64;
  const { cv, ctx } = imgCanvas(C, W, H);
  const gold = C.gold || '#c8a84b', muted = C.muted || '#9db3d4';
  const won = R.ourScore > R.theirScore;
  imgTxt(ctx, (info.teamTitle || '').toUpperCase(), P, 92, { size: 26, weight: 800, color: gold, ls: 3 });
  imgTxt(ctx, 'vs ' + R.oppName, P, 168, { size: 62, weight: 800 });
  imgTxt(ctx, (R.ourScore === R.theirScore ? 'Tie' : won ? 'Win' : 'Loss'), P, 216, { size: 32, weight: 800, color: won ? '#4ade80' : '#f87171' });
  if (info.dateStr) imgTxt(ctx, info.dateStr, P + (R.ourScore === R.theirScore ? 70 : won ? 84 : 92), 216, { size: 32, weight: 500, color: muted });
  imgTxt(ctx, `${R.ourScore} – ${R.theirScore}`, W / 2, 420, { size: 210, weight: 800, align: 'center', ls: -6 });
  // quarters
  const qs = R.periodsList;
  if (R.hasLog && qs.length) {
    const gap = 16, bw = (W - P * 2 - gap * (qs.length - 1)) / qs.length;
    qs.forEach((q, i) => {
      const x = P + i * (bw + gap), y = 456;
      ctx.fillStyle = 'rgba(255,255,255,0.07)'; imgRR(ctx, x, y, bw, 112, 22); ctx.fill();
      imgTxt(ctx, R.pLabel(q), x + bw / 2, y + 36, { size: 22, weight: 700, color: muted, align: 'center' });
      imgTxt(ctx, `${R.qs[q].us}–${R.qs[q].opp}`, x + bw / 2, y + 84, { size: 38, weight: 800, align: 'center', color: R.qs[q].us >= R.qs[q].opp ? '#ffffff' : muted });
    });
  }
  // head to head
  const rows = [
    ['Turnovers', R.us.to, R.op.to, true], ['Offensive rebounds', R.us.oreb, R.op.oreb, false], ['Assists', R.us.ast, R.op.ast, false],
    ['Field goal %', Math.round(pctN(R.us.fgm, R.us.fga)), Math.round(pctN(R.op.fgm, R.op.fga)), false, '%'],
    ['Steals', R.us.stl, R.op.stl, false], ['Rebounds', R.us.reb, R.op.reb, false],
  ];
  let y = 630;
  imgTxt(ctx, 'HEAD TO HEAD', P, y, { size: 22, weight: 800, color: gold, ls: 3 });
  imgTxt(ctx, 'BWD', P, y + 36, { size: 22, weight: 700, color: muted });
  imgTxt(ctx, (R.oppName || '').toUpperCase().slice(0, 14), W - P, y + 36, { size: 22, weight: 700, color: muted, align: 'right' });
  y += 70;
  rows.forEach(([label, a, b, low, suf]) => {
    const mx = Math.max(a, b, 1);
    const aBetter = low ? a < b : a > b, bBetter = low ? b < a : b > a;
    imgTxt(ctx, label, W / 2, y, { size: 22, weight: 600, color: muted, align: 'center' });
    imgTxt(ctx, a + (suf || ''), P, y + 40, { size: 36, weight: 800, color: aBetter ? '#ffffff' : muted });
    imgTxt(ctx, b + (suf || ''), W - P, y + 40, { size: 36, weight: 800, color: bBetter ? '#ffffff' : muted, align: 'right' });
    const bx = P + 120, bwid = (W - P * 2 - 240) / 2 - 6;
    ctx.fillStyle = 'rgba(255,255,255,0.08)'; imgRR(ctx, bx, y + 18, bwid, 14, 7); ctx.fill(); imgRR(ctx, bx + bwid + 12, y + 18, bwid, 14, 7); ctx.fill();
    ctx.fillStyle = aBetter ? gold : '#6b7280'; const aw = Math.max((a / mx) * bwid, 6); imgRR(ctx, bx + bwid - aw, y + 18, aw, 14, 7); ctx.fill();
    ctx.fillStyle = bBetter ? '#4f7cd9' : '#6b7280'; const bw2 = Math.max((b / mx) * bwid, 6); imgRR(ctx, bx + bwid + 12, y + 18, bw2, 14, 7); ctx.fill();
    y += 64;
  });
  // top performers
  y += 30;
  imgTxt(ctx, 'TOP PERFORMERS', P, y, { size: 22, weight: 800, color: gold, ls: 3 });
  y += 14;
  [...R.lines].filter(l => l.pts > 0).sort((a, b) => b.pts - a.pts).slice(0, 3).forEach(l => {
    y += 48;
    imgTxt(ctx, l.p.name, P, y, { size: 32, weight: 700 });
    imgTxt(ctx, `${l.pts} pts · ${l.t.reb} reb · ${l.t.ast} ast`, W - P, y, { size: 28, weight: 600, color: muted, align: 'right' });
  });
  imgTxt(ctx, 'XOVR', W / 2, H - 22, { size: 20, weight: 800, color: 'rgba(255,255,255,0.35)', align: 'center', ls: 6 });
  return toPng(cv);
}

async function drawPlayerCard(C, R, PR, info) {
  const W = 1080, H = 1350, P = 64;
  const { cv, ctx } = imgCanvas(C, W, H);
  const gold = C.gold || '#c8a84b', muted = C.muted || '#9db3d4';
  const won = R.ourScore > R.theirScore;
  imgTxt(ctx, (info.teamTitle || '').toUpperCase(), P, 92, { size: 26, weight: 800, color: gold, ls: 3 });
  imgTxt(ctx, PR.name, P, 172, { size: 64, weight: 800 });
  const sub = `#${PR.l.p.number || '–'}  ·  vs ${R.oppName}  ·  ${R.ourScore === R.theirScore ? 'Tie' : won ? 'Win' : 'Loss'} ${R.ourScore}–${R.theirScore}`;
  imgTxt(ctx, sub, P, 222, { size: 30, weight: 500, color: muted });
  if (PR.dnp) {
    imgTxt(ctx, 'DNP', W / 2, 620, { size: 200, weight: 800, align: 'center', color: muted });
    imgTxt(ctx, 'Did not play', W / 2, 700, { size: 40, weight: 600, align: 'center', color: muted });
    imgTxt(ctx, 'XOVR', W / 2, H - 36, { size: 22, weight: 800, color: 'rgba(255,255,255,0.35)', align: 'center', ls: 6 });
    return toPng(cv);
  }
  imgTxt(ctx, String(PR.t.pts), W / 2, 470, { size: 280, weight: 800, align: 'center', ls: -8 });
  imgTxt(ctx, 'POINTS', W / 2, 520, { size: 30, weight: 800, align: 'center', color: gold, ls: 6 });
  const tiles = [
    ['REB', PR.t.reb], ['AST', PR.t.ast], ['STL', PR.t.stl], ['BLK', PR.t.blk],
    ['FG', `${PR.t.fgm}-${PR.t.fga}`], ['3PT', `${PR.t.tpm}-${PR.t.tpa}`], ['FT', `${PR.t.ftm}-${PR.t.fta}`], ['MIN', fmtMin(PR.l.minSec)],
    ['TO', PR.t.to], ['PF', PR.t.pf], ['EFF', PR.eff], ['+/-', PR.pm ? (PR.pm.net > 0 ? '+' : '') + PR.pm.net : '–'],
  ];
  const cols = 4, gap = 16, tw = (W - P * 2 - gap * (cols - 1)) / cols;
  tiles.forEach(([lab, val], i) => {
    const x = P + (i % cols) * (tw + gap), y = 580 + Math.floor(i / cols) * 132;
    ctx.fillStyle = 'rgba(255,255,255,0.07)'; imgRR(ctx, x, y, tw, 112, 22); ctx.fill();
    imgTxt(ctx, lab, x + tw / 2, y + 36, { size: 22, weight: 700, color: muted, align: 'center', ls: 1 });
    imgTxt(ctx, val, x + tw / 2, y + 88, { size: 44, weight: 800, align: 'center' });
  });
  const lines = imgWrap(ctx, PR.summary, W - P * 2, 32, 500).slice(0, 6);
  lines.forEach((ln, i) => imgTxt(ctx, ln, P, 1010 + i * 46, { size: 32, weight: 500, color: '#e6edf7' }));
  imgTxt(ctx, 'XOVR', W / 2, H - 36, { size: 22, weight: 800, color: 'rgba(255,255,255,0.35)', align: 'center', ls: 6 });
  return toPng(cv);
}

async function drawOppCard(C, R, info) {
  const W = 1080, H = 1350, P = 64;
  const { cv, ctx } = imgCanvas(C, W, H);
  const gold = C.gold || '#c8a84b', muted = C.muted || '#9db3d4';
  const them = R.op, us = R.us;
  const theirWon = R.theirScore > R.ourScore;
  const tie = R.theirScore === R.ourScore;
  imgTxt(ctx, 'POST-GAME REPORT', P, 92, { size: 26, weight: 800, color: gold, ls: 3 });
  imgTxt(ctx, R.oppName, P, 168, { size: 62, weight: 800 });
  imgTxt(ctx, tie ? 'Tie' : theirWon ? 'Win' : 'Loss', P, 216, { size: 32, weight: 800, color: tie ? muted : theirWon ? '#4ade80' : '#f87171' });
  imgTxt(ctx, `vs ${info.usName}${info.dateStr ? '  ·  ' + info.dateStr : ''}`, P + (tie ? 70 : theirWon ? 84 : 92), 216, { size: 32, weight: 500, color: muted });
  imgTxt(ctx, `${R.theirScore} – ${R.ourScore}`, W / 2, 420, { size: 210, weight: 800, align: 'center', ls: -6 });
  let y0 = 480;
  const qs = R.periodsList;
  if (R.hasLog && qs.length) {
    const gap = 16, bw = (W - P * 2 - gap * (qs.length - 1)) / qs.length;
    qs.forEach((q, i) => {
      const x = P + i * (bw + gap), y = 456;
      ctx.fillStyle = 'rgba(255,255,255,0.07)'; imgRR(ctx, x, y, bw, 112, 22); ctx.fill();
      imgTxt(ctx, R.pLabel(q), x + bw / 2, y + 36, { size: 22, weight: 700, color: muted, align: 'center' });
      imgTxt(ctx, `${R.qs[q].opp}–${R.qs[q].us}`, x + bw / 2, y + 88, { size: 40, weight: 800, align: 'center' });
    });
    y0 = 610;
  }
  let y = y0 + 20;
  imgTxt(ctx, 'TEAM COMPARISON', P, y, { size: 22, weight: 800, color: gold, ls: 3 });
  imgTxt(ctx, (R.oppName || '').split(' ')[0].slice(0, 12).toUpperCase(), W - P - 220, y, { size: 20, weight: 700, color: muted, align: 'right' });
  imgTxt(ctx, (info.usName || '').split(' ')[0].slice(0, 12).toUpperCase(), W - P, y, { size: 20, weight: 700, color: muted, align: 'right' });
  const pc = (m, a) => (a ? Math.round((m / a) * 100) + '%' : '–');
  const rows = [
    ['Field goal %', pc(them.fgm, them.fga), pc(us.fgm, us.fga)],
    ['3-point %', pc(them.tpm, them.tpa), pc(us.tpm, us.tpa)],
    ['Free throws', `${them.ftm}-${them.fta}`, `${us.ftm}-${us.fta}`],
    ['Rebounds', them.reb, us.reb],
    ['Assists', them.ast, us.ast],
    ['Steals', them.stl, us.stl],
    ['Turnovers', them.to, us.to],
  ];
  rows.forEach(([label, a, b]) => {
    y += 54;
    imgTxt(ctx, label, P, y, { size: 30, weight: 600 });
    imgTxt(ctx, String(a), W - P - 220, y, { size: 34, weight: 800, align: 'right' });
    imgTxt(ctx, String(b), W - P, y, { size: 34, weight: 800, align: 'right', color: muted });
    ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(P, y + 16, W - P * 2, 2);
  });
  y += 62;
  imgTxt(ctx, `WHERE ${(R.oppName || '').toUpperCase().slice(0, 18)} SHOT`, P, y, { size: 22, weight: 800, color: gold, ls: 3 });
  const zs = R.zoneStats(true);
  const gap = 14, tw = (W - P * 2 - gap) / 2;
  ZONES.forEach((z, i) => {
    const x = P + (i % 2) * (tw + gap), yy = y + 22 + Math.floor(i / 2) * 100;
    ctx.fillStyle = 'rgba(255,255,255,0.07)'; imgRR(ctx, x, yy, tw, 86, 20); ctx.fill();
    imgTxt(ctx, z, x + 22, yy + 36, { size: 24, weight: 600, color: muted });
    imgTxt(ctx, `${zs[z].m}/${zs[z].a}`, x + 22, yy + 72, { size: 32, weight: 800 });
    imgTxt(ctx, pc(zs[z].m, zs[z].a), x + tw - 22, yy + 72, { size: 32, weight: 800, align: 'right', color: gold });
  });
  imgTxt(ctx, 'XOVR', W / 2, H - 22, { size: 20, weight: 800, color: 'rgba(255,255,255,0.35)', align: 'center', ls: 6 });
  return toPng(cv);
}

async function drawOppMapPage(C, R, info) {
  const W = 1080, H = 1350, P = 64;
  const { cv, ctx } = imgCanvas(C, W, H);
  const gold = C.gold || '#c8a84b', muted = C.muted || '#9db3d4';
  imgTxt(ctx, 'POST-GAME REPORT', P, 92, { size: 26, weight: 800, color: gold, ls: 3 });
  imgTxt(ctx, 'Shooting by area', P, 168, { size: 62, weight: 800 });
  imgTxt(ctx, `${R.oppName}  ·  vs ${info.usName}`, P, 216, { size: 30, weight: 500, color: muted });
  const sc = (W - P * 2) / 1150, ox = P, oy = 400;
  const shots = R.shotLog.filter(s => s.playerId === 'OPP' && typeof s.x === 'number');
  const z = {};
  ZONE_DEFS.forEach(d => { z[d.k] = { m: 0, a: 0 }; });
  shots.forEach(s => { const k = zone14(s); z[k].a += 1; if (s.make) z[k].m += 1; });
  ZONE_DEFS.forEach(d => {
    const st = zoneStyle(z[d.k].m, z[d.k].a, d.e);
    ctx.save(); ctx.translate(ox, oy); ctx.scale(sc, sc);
    const p = new Path2D(d.d);
    ctx.fillStyle = st.bg; ctx.fill(p); ctx.strokeStyle = '#3a3a3a'; ctx.lineWidth = 2 / sc; ctx.stroke(p);
    ctx.restore();
    const a = z[d.k].a;
    imgTxt(ctx, a ? Math.round((z[d.k].m / a) * 100) + '%' : '–', ox + d.cx * sc, oy + (d.cy + 2) * sc + 10, { size: 36, weight: 800, color: st.fg, align: 'center' });
    imgTxt(ctx, `${z[d.k].m}-${a}`, ox + d.cx * sc, oy + (d.cy + 44) * sc + 10, { size: 26, weight: 500, color: st.sub, align: 'center' });
  });
  // basket
  ctx.fillStyle = '#fff'; imgRR(ctx, ox + 493 * sc, oy - 80 * sc, 164 * sc, 106 * sc, 16); ctx.fill();
  ctx.strokeStyle = '#9b9ba8'; ctx.lineWidth = 6; imgRR(ctx, ox + 503 * sc, oy - 70 * sc, 144 * sc, 86 * sc, 8); ctx.stroke();
  ctx.lineWidth = 5; imgRR(ctx, ox + 551 * sc, oy - 34 * sc, 48 * sc, 36 * sc, 3); ctx.stroke();
  ctx.strokeStyle = '#e8802f'; ctx.lineWidth = 7; ctx.beginPath(); ctx.ellipse(ox + 575 * sc, oy + 28 * sc, 26 * sc, 10 * sc, 0, 0, Math.PI * 2); ctx.stroke();
  const tot = shots.length, mk = shots.filter(s => s.make).length;
  imgTxt(ctx, tot ? `${mk} of ${tot} shots made  ·  ${Math.round((mk / tot) * 100)}%` : 'Shot locations were not tagged for this game.', W / 2, 1230, { size: 30, weight: 600, color: muted, align: 'center' });
  imgTxt(ctx, 'XOVR', W / 2, H - 22, { size: 20, weight: 800, color: 'rgba(255,255,255,0.35)', align: 'center', ls: 6 });
  return toPng(cv);
}

async function pngToJpegBytes(blob) {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const x = c.getContext('2d'); x.fillStyle = '#0d1b2e'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0);
  const jb = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92));
  return { bytes: new Uint8Array(await jb.arrayBuffer()), w: c.width, h: c.height };
}

function makePdfFromJpegs(imgs) {
  const enc = new TextEncoder(); const parts = []; let len = 0; const offs = [];
  const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const obj = (id, fn) => { offs[id] = len; push(`${id} 0 obj\n`); fn(); push('endobj\n'); };
  const n = imgs.length;
  push('%PDF-1.4\n');
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>\n'));
  obj(2, () => push(`<< /Type /Pages /Count ${n} /Kids [${imgs.map((_, i) => `${3 + 3 * i} 0 R`).join(' ')}] >>\n`));
  imgs.forEach((im, i) => {
    const pg = 3 + 3 * i, ct = 4 + 3 * i, ix = 5 + 3 * i;
    const c = 'q 540 0 0 675 0 0 cm /Im0 Do Q';
    obj(pg, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 540 675] /Resources << /XObject << /Im0 ${ix} 0 R >> >> /Contents ${ct} 0 R >>\n`));
    obj(ct, () => push(`<< /Length ${c.length} >>\nstream\n${c}\nendstream\n`));
    obj(ix, () => { push(`<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.bytes.length} >>\nstream\n`); push(im.bytes); push('\nendstream\n'); });
  });
  const total = 3 + 3 * n, xref = len;
  push(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let id = 1; id < total; id++) push(String(offs[id]).padStart(10, '0') + ' 00000 n \n');
  push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}

const PRINT_CSS = `
@page { size: letter; margin: 0.4in; }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; padding: 16px; background: #0d1b2e; color: #f1f5fb; font-family: -apple-system, "SF Pro Text", Helvetica, Arial, sans-serif; font-size: 13px; }
table { min-width: 0 !important; width: 100% !important; }
td, th { padding: 5px 4px !important; font-size: 10px !important; }
div[style*="overflow-x"] { overflow: visible !important; }
[style*="sticky"] { position: static !important; }
.sec { page-break-before: always; }
.sec:first-of-type { page-break-before: auto; }
h1 { font-size: 22px; margin: 0 0 4px; } .sub { color: #9db3d4; margin-bottom: 14px; }
`;

const RATING_COLOR = { Super: '#4ade80', Good: '#a3e635', Okay: '#fbbf24', 'Needs work': '#f87171' };

// ---- Heat zone shot map: 14 zones colored by FG%, plus a dot view ----
const ZONE_DEFS = [
  { k: 'cL', d: 'M0 0H183V402H0Z', cx: 91, cy: 201, e: 36 },
  { k: 'A', d: 'M183 0H390V252H183Z', cx: 286, cy: 126, e: 50 },
  { k: 'B', d: 'M390 0H575V252H390Z', cx: 482, cy: 126, e: 50 },
  { k: 'C', d: 'M575 0H759V252H575Z', cx: 667, cy: 126, e: 50 },
  { k: 'D', d: 'M759 0H967V252H759Z', cx: 863, cy: 126, e: 50 },
  { k: 'cR', d: 'M967 0H1150V402H967Z', cx: 1058, cy: 201, e: 36 },
  { k: 'H', d: 'M183 252H390V623A423 423 0 0 1 183 402Z', cx: 288, cy: 400, e: 50 },
  { k: 'E', d: 'M390 252H575V471H390Z', cx: 482, cy: 361, e: 50 },
  { k: 'F', d: 'M575 252H759V471H575Z', cx: 667, cy: 361, e: 50 },
  { k: 'I', d: 'M759 252H967V402A423 423 0 0 1 759 623Z', cx: 862, cy: 400, e: 50 },
  { k: 'G', d: 'M390 471H759V623A423 423 0 0 1 390 623Z', cx: 575, cy: 548, e: 50 },
  { k: 'w3L', d: 'M0 402H183A423 423 0 0 0 390 623V804H0Z', cx: 170, cy: 640, e: 36 },
  { k: 'c3', d: 'M390 623A423 423 0 0 0 759 623V804H390Z', cx: 575, cy: 740, e: 36 },
  { k: 'w3R', d: 'M967 402A423 423 0 0 1 759 623V804H1150V402Z', cx: 980, cy: 640, e: 36 },
];
function zone14(s) {
  const x = s.x * 5, y = s.y * 4.7;
  const three = typeof s.statKey === 'string' && s.statKey.startsWith('3');
  if (three) {
    if (y <= 175) return x < 250 ? 'cL' : 'cR';
    if (x < 170) return 'w3L';
    if (x > 330) return 'w3R';
    return 'c3';
  }
  if (x < 170) return y < 110 ? 'A' : 'H';
  if (x > 330) return y < 110 ? 'D' : 'I';
  if (y > 200) return 'G';
  if (x < 250) return y < 110 ? 'B' : 'E';
  return y < 110 ? 'C' : 'F';
}
function zoneStyle(m, a, e) {
  if (!a) return { bg: '#262626', fg: '#8b8b8b', sub: '#6f6f6f' };
  const d = (m / a) * 100 - e;
  if (d >= 5) return { bg: '#78e6bc', fg: '#0b1f17', sub: '#2c4a3d' };
  if (d >= -5) return { bg: '#2f5a48', fg: '#ffffff', sub: '#b9d3c7' };
  if (d >= -12) return { bg: '#f3b3b3', fg: '#1a1a1a', sub: '#5b4747' };
  if (d >= -25) return { bg: '#ed807c', fg: '#ffffff', sub: '#ffe0de' };
  return { bg: '#e84e48', fg: '#ffffff', sub: '#ffd6d3' };
}
export function ShotMap({ shots, title }) {
  const { colors: C, court, lane } = useTheme();
  const [mode, setMode] = useState('zones');
  const good = (shots || []).filter(s => typeof s.x === 'number' && typeof s.y === 'number');
  const z = {};
  ZONE_DEFS.forEach(d => { z[d.k] = { m: 0, a: 0 }; });
  good.forEach(s => { const k = zone14(s); z[k].a += 1; if (s.make) z[k].m += 1; });
  return (
    <div style={{ background: '#141414', borderRadius: 18, padding: '14px 12px 12px', border: '1px solid rgba(255,255,255,0.08)' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '0 4px 12px', gap: 8 }}>
        <div style={{ fontSize: 17, fontWeight: 800, color: '#fff', letterSpacing: -0.3 }}>{title || 'Shooting by area'}</div>
        <div style={{ display: 'flex', gap: 2, padding: 3, background: '#2b2b2b', borderRadius: 12 }}>
          {[['zones', 'Zones'], ['shots', 'Shots']].map(([k, l]) => (
            <button key={k} onClick={() => setMode(k)} style={{ padding: '6px 14px', border: 'none', borderRadius: 9, fontSize: 12, fontWeight: 600, background: mode === k ? '#111' : 'transparent', color: mode === k ? '#fff' : '#9a9a9a', cursor: 'pointer', boxShadow: 'none' }}>{l}</button>
          ))}
        </div>
      </div>
      {mode === 'zones' ? (
        <svg viewBox="-2 -96 1154 902" style={{ width: '100%', display: 'block' }}>
          {ZONE_DEFS.map(d => {
            const s = z[d.k], st = zoneStyle(s.m, s.a, d.e);
            return (
              <g key={d.k}>
                <path d={d.d} fill={st.bg} stroke="#3a3a3a" strokeWidth="2" />
                <text x={d.cx} y={d.cy + 2} textAnchor="middle" fontSize="40" fontWeight="800" fill={st.fg} style={{ fontFamily: 'inherit' }}>{s.a ? Math.round((s.m / s.a) * 100) + '%' : '–'}</text>
                <text x={d.cx} y={d.cy + 44} textAnchor="middle" fontSize="29" fill={st.sub} style={{ fontFamily: 'inherit' }}>{s.m}-{s.a}</text>
              </g>
            );
          })}
          <g>
            <rect x="493" y="-80" width="164" height="106" rx="18" fill="#fff" />
            <rect x="503" y="-70" width="144" height="86" rx="10" fill="none" stroke="#9b9ba8" strokeWidth="7" />
            <rect x="551" y="-34" width="48" height="36" rx="3" fill="none" stroke="#9b9ba8" strokeWidth="6" />
            <path d="M552 30L564 70H586L598 30Z" fill="#b7b9c4" stroke="#fff" strokeWidth="6" />
            <ellipse cx="575" cy="28" rx="26" ry="10" fill="none" stroke="#e8802f" strokeWidth="8" />
          </g>
        </svg>
      ) : (
        <CourtSVG shots={good} courtColor={court} laneColor={lane} />
      )}
      {mode === 'zones' && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'center', marginTop: 10, fontSize: 10, color: '#9a9a9a' }}>
          {[['#78e6bc', 'Above normal'], ['#2f5a48', 'Normal'], ['#f3b3b3', 'Below'], ['#e84e48', 'Cold']].map(([c, l]) => (
            <span key={l} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><i style={{ width: 10, height: 10, borderRadius: 3, background: c, display: 'inline-block' }} />{l}</span>
          ))}
        </div>
      )}
    </div>
  );
}


function ShotMapToggle({ us, opp, usName, oppName }) {
  const [side, setSide] = useState('us');
  const { colors: C } = useTheme();
  return (
    <div>
      <div style={{ display: 'flex', gap: 2, padding: 3, background: 'rgba(255,255,255,0.06)', borderRadius: 12, marginBottom: 10 }}>
        {[['us', usName], ['opp', oppName]].map(([k, l]) => (
          <button key={k} onClick={() => setSide(k)} style={{ flex: 1, padding: '8px 4px', border: 'none', borderRadius: 9, fontSize: 12, fontWeight: side === k ? 700 : 500, background: side === k ? 'rgba(255,255,255,0.14)' : 'transparent', color: side === k ? C.gold : C.muted, cursor: 'pointer', boxShadow: 'none', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{l}</button>
        ))}
      </div>
      <ShotMap shots={side === 'us' ? us : opp} />
    </div>
  );
}

// ---- PDF made inside the app (no new tab), shared through the phone's share sheet ----
async function reportHtmlToPdf(inner) {
  const W = 800, PH = 1000, S = 2, BG = '#0d1b2e';
  const css = PRINT_CSS.replace('body {', '.pb {').replace('@page { size: letter; margin: 0.4in; }', '');
  const frame = document.createElement('iframe');
  frame.style.cssText = `position:fixed;left:-99999px;top:0;width:${W}px;height:1200px;border:0`;
  document.body.appendChild(frame);
  try {
    const d = frame.contentDocument;
    d.open();
    d.write(`<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0}${css}</style></head><body><div class="pb">${inner}</div></body></html>`);
    d.close();
    await new Promise(r => setTimeout(r, 500));
    const pb = d.querySelector('.pb');
    const H = Math.ceil(pb.scrollHeight);
    const secs = [...d.querySelectorAll('.sec')].map(e => Math.round(e.getBoundingClientRect().top)).filter(t => t > 160 && t < H - 4);
    const breaks = [0, ...secs, H];
    const xml = new XMLSerializer().serializeToString(pb);
    const markup = `<div xmlns="http://www.w3.org/1999/xhtml"><style>${css}</style>${xml}</div>`;
    const jpgs = []; let preview = null;
    for (let bi = 0; bi < breaks.length - 1; bi++) {
      for (let y = breaks[bi]; y < breaks[bi + 1]; y += PH) {
        const segH = Math.min(PH, breaks[bi + 1] - y);
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${PH}" viewBox="0 ${y} ${W} ${PH}"><foreignObject x="0" y="0" width="${W}" height="${H}">${markup}</foreignObject></svg>`;
        const img = new Image();
        await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('render')); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); });
        const c = document.createElement('canvas'); c.width = W * S; c.height = PH * S;
        const x = c.getContext('2d'); x.fillStyle = BG; x.fillRect(0, 0, c.width, c.height);
        x.drawImage(img, 0, 0, W * S, PH * S);
        if (segH < PH) { x.fillStyle = BG; x.fillRect(0, segH * S, c.width, c.height - segH * S); }
        const jb = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9));
        if (!jb) throw new Error('canvas');
        if (!preview) preview = await new Promise(r => c.toBlob(r, 'image/png'));
        jpgs.push({ bytes: new Uint8Array(await jb.arrayBuffer()), w: c.width, h: c.height });
      }
    }
    if (!jpgs.length) throw new Error('empty');
    return { blob: makePdfFromJpegs(jpgs), preview, pages: jpgs.length };
  } finally {
    document.body.removeChild(frame);
  }
}

function printInPage(inner, title) {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;border:0;opacity:0';
  document.body.appendChild(frame);
  const d = frame.contentDocument;
  d.open();
  d.write(`<!doctype html><html><head><meta charset="utf-8"><title>${String(title || '').replace(/[<>&]/g, '')}</title><style>${PRINT_CSS}</style></head><body>${inner}</body></html>`);
  d.close();
  setTimeout(() => { try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch (e) { /* ignore */ } }, 500);
  setTimeout(() => { try { document.body.removeChild(frame); } catch (e) { /* ignore */ } }, 120000);
}

function PdfModal({ file, busy, onClose }) {
  const { colors: C } = useTheme();
  if (busy) return <div style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontWeight: 700 }}>Making PDF…</div>;
  if (!file) return null;
  const share = async () => {
    try {
      const f = new File([file.blob], file.name, { type: 'application/pdf' });
      if (navigator.canShare && navigator.canShare({ files: [f] })) await navigator.share({ files: [f], title: file.name });
      else { const a = document.createElement('a'); a.href = file.url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove(); }
    } catch (e) { /* cancelled */ }
  };
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,0,0,0.82)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 16, gap: 12 }}>
      <img src={file.preview} alt="PDF page 1" style={{ maxWidth: '100%', maxHeight: '68vh', borderRadius: 14, boxShadow: '0 20px 60px rgba(0,0,0,0.6)' }} />
      <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.7)' }}>PDF, {file.pages} page{file.pages === 1 ? '' : 's'}</div>
      <div style={{ display: 'flex', gap: 10 }}>
        <button onClick={share} style={{ padding: '11px 22px', borderRadius: 999, border: 'none', background: C.gold, color: C.textDark || '#111', fontWeight: 800, fontSize: 14, cursor: 'pointer' }}>Share PDF</button>
        <button onClick={onClose} style={{ padding: '11px 22px', borderRadius: 999, border: 'none', background: 'rgba(255,255,255,0.12)', color: '#fff', fontWeight: 700, fontSize: 14, cursor: 'pointer' }}>Close</button>
      </div>
    </div>
  );
}

export function GameReportScreen({ team, game, onBack, onSeason }) {
  const { colors: C, teamName, logo, court, lane } = useTheme();
  const [players, setPlayers] = useState([]);
  const [opponent, setOpponent] = useState(null);
  const [tab, setTab] = useState('report');
  const [playerSel, setPlayerSel] = useState(null);
  const [imgModal, setImgModal] = useState(null);
  const [pdfJob, setPdfJob] = useState(null);
  const printRef = useRef(null);
  const [oppMenu, setOppMenu] = useState(false);
  const [pdfFile, setPdfFile] = useState(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const BWD = 'BWD';

  useEffect(() => {
    supabase.from('players').select('*').eq('team_id', team.id).order('created_at')
      .then(({ data, error }) => { if (!error) setPlayers(data || []); });
  }, [team.id]);
  useEffect(() => {
    if (!game.opponent_id) return;
    supabase.from('opponents').select('*').eq('id', game.opponent_id).single()
      .then(({ data, error }) => { if (!error) setOpponent(data); });
  }, [game.opponent_id]);

  const R = useMemo(() => buildReport(game, players, opponent), [game, players, opponent]);
  const INS = useMemo(() => buildInsights(R), [R]);

  const surface = 'rgba(255,255,255,0.045)';
  const hair = 'rgba(255,255,255,0.08)';
  const muted = C.muted;
  const green = '#4ade80', red = '#f87171';

  const Label = ({ children, style }) => <div style={{ fontSize: 11, color: muted, fontWeight: 600, letterSpacing: 0.3, ...style }}>{children}</div>;
  const Title = ({ children, right, style }) => (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '26px 0 10px', ...style }}>
      <div style={{ fontSize: 15, fontWeight: 800, color: C.text }}>{children}</div>
      {right}
    </div>
  );
  const Card = ({ children, style }) => <div style={{ background: surface, border: `1px solid ${hair}`, borderRadius: 16, padding: 14, ...style }}>{children}</div>;
  const Seg = ({ value, onChange, options, small }) => (
    <div style={{ display: 'flex', gap: 2, padding: 3, background: 'rgba(255,255,255,0.06)', borderRadius: 12 }}>
      {options.map(([k, l]) => (
        <button key={k} onClick={() => onChange(k)} style={{ flex: 1, padding: small ? '5px 10px' : '8px 4px', border: 'none', borderRadius: 9, fontSize: small ? 11 : 12, fontWeight: value === k ? 700 : 500, background: value === k ? 'rgba(255,255,255,0.14)' : 'transparent', color: value === k ? C.gold : muted, cursor: 'pointer', boxShadow: 'none', whiteSpace: 'nowrap' }}>{l}</button>
      ))}
    </div>
  );
  const Avatar = ({ name, size = 26 }) => (
    <div style={{ width: size, height: size, borderRadius: '50%', background: 'rgba(255,255,255,0.09)', color: muted, fontSize: size * 0.38, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{initials(name)}</div>
  );
  const Bar = ({ value, max, color }) => (
    <div style={{ flex: 1, height: 8, borderRadius: 4, background: 'rgba(255,255,255,0.07)', overflow: 'hidden' }}>
      <div style={{ width: `${max ? Math.min(100, (value / max) * 100) : 0}%`, height: '100%', background: color || C.gold, borderRadius: 4 }} />
    </div>
  );
  const Dots = ({ filled, total, color }) => {
    const n = Math.min(total, 16);
    const f = total > 16 ? Math.round((filled / total) * 16) : filled;
    return (
      <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
        {Array.from({ length: n }).map((_, i) => <div key={i} style={{ width: 10, height: 10, borderRadius: '50%', background: i < f ? (color || '#4f7cd9') : 'rgba(255,255,255,0.12)' }} />)}
      </div>
    );
  };
  const NeedsLog = ({ what }) => <Card><div style={{ color: muted, fontSize: 13 }}>{what} needs the play log, and this game does not have one saved.</div></Card>;

  // ----- header scoreboard -----
  const won = R.ourScore > R.theirScore;
  const dateStr = game.meta?.date ? new Date(game.meta.date + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : '';
  const header = (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 14 }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 17, fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>vs {R.oppName}</div>
        <div style={{ fontSize: 12, marginTop: 2 }}><span style={{ color: won ? green : red, fontWeight: 700 }}>{R.ourScore === R.theirScore ? 'Tie' : won ? 'Win' : 'Loss'}</span><span style={{ color: muted }}>{dateStr ? '  ' + dateStr : ''}</span></div>
      </div>
      <div style={{ fontSize: 34, fontWeight: 800, letterSpacing: -1, lineHeight: 1 }}>{R.ourScore}<span style={{ color: muted, fontWeight: 500 }}> – </span>{R.theirScore}</div>
    </div>
  );

  // ===================== REPORT =====================
  const compRows = [
    ['Turnovers', R.us.to, R.op.to, true],
    ['Offensive rebounds', R.us.oreb, R.op.oreb, false],
    ['Assists', R.us.ast, R.op.ast, false],
    ['Field goal %', Math.round(pctN(R.us.fgm, R.us.fga)), Math.round(pctN(R.op.fgm, R.op.fga)), false, '%'],
    ['Steals', R.us.stl, R.op.stl, false],
    ['Rebounds', R.us.reb, R.op.reb, false],
  ];
  const topPerf = [...R.lines].filter(l => l.pts > 0).sort((a, b) => b.pts - a.pts).slice(0, 5);
  const madeBar = (t) => {
    const total = t.fga + t.fta + t.to || 1;
    const segs = [
      ['Made shot', t.fgm, '#4f7cd9'], ['Made free throw', t.ftm, '#9db8f2'],
      ['Missed shot', (t.fga - t.fgm) + (t.fta - t.ftm), '#6b7280'], ['Turned it over', t.to, '#9ca3af'],
    ];
    return (
      <div>
        <div style={{ display: 'flex', height: 26, borderRadius: 6, overflow: 'hidden', gap: 2 }}>
          {segs.map(([n, v, col]) => v > 0 && <div key={n} style={{ width: `${(v / total) * 100}%`, background: col, color: '#fff', fontSize: 10, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{v}</div>)}
        </div>
      </div>
    );
  };

  const reportTab = (
    <div>
      <div style={{ fontSize: 15, lineHeight: 1.55, color: C.text, marginBottom: 6 }}>{summaryText(R, BWD)}</div>

      <Title>Head to head</Title>
      <Card style={{ padding: '6px 14px 14px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 10 }}><Label>{BWD}</Label><Label>{R.oppName}</Label></div>
        {compRows.map(([label, a, b, lowGood, suf]) => {
          const mx = Math.max(a, b, 1);
          const aBetter = lowGood ? a < b : a > b, bBetter = lowGood ? b < a : b > a;
          return (
            <div key={label} style={{ marginTop: 12 }}>
              <div style={{ textAlign: 'center', fontSize: 12, color: muted, marginBottom: 4 }}>{label}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ width: 34, textAlign: 'right', fontSize: 17, fontWeight: 800, color: aBetter ? C.text : muted }}>{a}{suf || ''}</div>
                <div style={{ flex: 1, display: 'flex', gap: 3 }}>
                  <div style={{ flex: 1, height: 8, borderRadius: 4, background: 'rgba(255,255,255,0.07)', display: 'flex', justifyContent: 'flex-end', overflow: 'hidden' }}><div style={{ width: `${(a / mx) * 100}%`, background: aBetter ? C.gold : '#6b7280', borderRadius: 4 }} /></div>
                  <div style={{ flex: 1, height: 8, borderRadius: 4, background: 'rgba(255,255,255,0.07)', overflow: 'hidden' }}><div style={{ width: `${(b / mx) * 100}%`, background: bBetter ? '#4f7cd9' : '#6b7280', borderRadius: 4 }} /></div>
                </div>
                <div style={{ width: 34, fontSize: 17, fontWeight: 800, color: bBetter ? C.text : muted }}>{b}{suf || ''}</div>
              </div>
            </div>
          );
        })}
      </Card>

      <Title>Quarter by quarter</Title>
      {!R.hasLog ? <NeedsLog what="Quarter scoring" /> : (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          {R.periodsList.map(q => {
            const s = R.qs[q];
            const tot = Math.max(s.us + s.opp, 1);
            return (
              <Card key={q}>
                <Label>{R.pLabel(q)}</Label>
                <div style={{ fontSize: 22, fontWeight: 800, margin: '4px 0 8px' }}>{s.us}<span style={{ color: muted, fontWeight: 500 }}> – </span>{s.opp}</div>
                <div style={{ display: 'flex', height: 5, borderRadius: 3, overflow: 'hidden', background: 'rgba(255,255,255,0.08)' }}>
                  <div style={{ width: `${(s.us / tot) * 100}%`, background: s.us >= s.opp ? C.gold : '#6b7280' }} />
                </div>
                <div style={{ fontSize: 11, color: muted, marginTop: 8, lineHeight: 1.4 }}>{quarterNote(R, q)}</div>
              </Card>
            );
          })}
        </div>
      )}

      <Title>Top performers</Title>
      <Card style={{ padding: '4px 14px' }}>
        {topPerf.length === 0 && <div style={{ color: muted, fontSize: 13, padding: '10px 0' }}>No scoring tagged.</div>}
        {topPerf.map((l, i) => (
          <div key={l.p.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderTop: i ? `1px solid ${hair}` : 'none' }}>
            <div style={{ width: 16, color: muted, fontSize: 12, fontWeight: 700 }}>{i + 1}</div>
            <Avatar name={l.p.name} />
            <div style={{ flex: 1, fontWeight: 600 }}>{l.p.name}</div>
            <div style={{ fontSize: 12, color: muted }}>{l.t.reb} reb · {l.t.ast} ast</div>
            <div style={{ fontWeight: 800, width: 46, textAlign: 'right' }}>{l.pts}<span style={{ color: muted, fontSize: 11, fontWeight: 500 }}> pts</span></div>
          </div>
        ))}
      </Card>

      <Title right={<Label>by plus/minus</Label>}>Best lineups</Title>
      {!R.hasLog || R.lineups.length === 0 ? <Card><div style={{ color: muted, fontSize: 13 }}>Lineups show up once a game has substitutions tagged in the play log.</div></Card> : (
        <Card style={{ padding: '4px 14px' }}>
          {R.lineups.slice(0, 4).map((l, i) => (
            <div key={i} style={{ padding: '10px 0', borderTop: i ? `1px solid ${hair}` : 'none' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ display: 'flex', gap: 4 }}>{l.ids.map(id => <Avatar key={id} name={R.nameOf[id]?.name} size={24} />)}</div>
                <div style={{ fontWeight: 800, color: l.net > 0 ? green : l.net < 0 ? red : muted }}>{l.net > 0 ? '+' : ''}{l.net}</div>
              </div>
              <div style={{ fontSize: 11, color: muted, marginTop: 6 }}>{l.ids.map(id => shortName(R.nameOf[id]?.name)).join(', ')} · scored {l.f}, allowed {l.a}</div>
            </div>
          ))}
        </Card>
      )}

      <div style={{ marginTop: 26 }}><ShotMapToggle usName={teamName || BWD} oppName={R.oppName} us={R.shotLog.filter(s => s.playerId !== 'OPP' && typeof s.x === 'number')} opp={R.shotLog.filter(s => s.playerId === 'OPP' && typeof s.x === 'number')} /></div>

      <Title right={<div style={{ display: 'flex', gap: 10, fontSize: 10, color: muted }}><span>● Made</span><span>● Missed</span><span>● TO</span></div>}>Made, missed and turned over</Title>
      <Card>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}><div style={{ width: 50, fontSize: 12, fontWeight: 700 }}>{BWD}</div><div style={{ flex: 1 }}>{madeBar(R.us)}</div><div style={{ width: 54, textAlign: 'right', fontWeight: 800 }}>{R.us.pts}<span style={{ color: muted, fontSize: 10, fontWeight: 500 }}> pts</span></div></div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><div style={{ width: 50, fontSize: 12, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{R.oppName.split(' ')[0]}</div><div style={{ flex: 1 }}>{madeBar(R.op)}</div><div style={{ width: 54, textAlign: 'right', fontWeight: 800 }}>{R.op.pts}<span style={{ color: muted, fontSize: 10, fontWeight: 500 }}> pts</span></div></div>
      </Card>
    </div>
  );

  // ===================== BOX SCORE =====================
  const [boxSide, setBoxSide] = useState('us');
  const COLS = [
    ['MIN', (l) => fmtMin(l.minSec), null, false],
    ['PTS', (l) => l.pts, (l) => l.pts, true],
    ['FG', (l) => `${l.t.fgm}-${l.t.fga}`, null, false],
    ['FG%', (l) => pctS(l.t.fgm, l.t.fga), null, false],
    ['3PT', (l) => `${l.t.tpm}-${l.t.tpa}`, null, false],
    ['3P%', (l) => pctS(l.t.tpm, l.t.tpa), null, false],
    ['FT', (l) => `${l.t.ftm}-${l.t.fta}`, null, false],
    ['FT%', (l) => pctS(l.t.ftm, l.t.fta), null, false],
    ['OREB', (l) => l.t.oreb, (l) => l.t.oreb, true],
    ['DREB', (l) => l.t.dreb, (l) => l.t.dreb, true],
    ['REB', (l) => l.t.reb, (l) => l.t.reb, true],
    ['AST', (l) => l.t.ast, (l) => l.t.ast, true],
    ['STL', (l) => l.t.stl, (l) => l.t.stl, true],
    ['BLK', (l) => l.t.blk, (l) => l.t.blk, true],
    ['TO', (l) => l.t.to, null, false],
    ['PF', (l) => l.t.pf, null, false],
    ['EFF', (l) => (l.eff >= 0 ? '+' : '') + l.eff, (l) => l.eff, true],
    ['PER', (l) => (l.minSec > 0 ? (l.eff / (l.minSec / 60)).toFixed(1) : '—'), null, false],
  ];
  const played = R.lines.filter(l => !l.dnp).sort((a, b) => b.pts - a.pts || b.minSec - a.minSec);
  const dnps = R.lines.filter(l => l.dnp);
  const teamLine = (t, minSec) => ({ t, pts: t.pts, minSec, eff: R.lines.reduce((a, x) => a + (x.eff || 0), 0) });
  const th = { padding: '8px 10px', fontSize: 10, color: muted, fontWeight: 600, textAlign: 'center', whiteSpace: 'nowrap', letterSpacing: 0.4 };
  const td = { padding: '10px 10px', fontSize: 13, textAlign: 'center', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' };
  const stickyCell = { position: 'sticky', left: 0, background: '#14172a', zIndex: 1 };
  const boxTab = (
    <div>
      <Seg value={boxSide} onChange={setBoxSide} options={[['us', teamName || BWD], ['opp', R.oppName]]} />
      <div style={{ fontSize: 11, color: muted, margin: '8px 2px' }}>Swipe sideways for more columns.</div>
      {boxSide === 'us' ? (
        <div style={{ overflowX: 'auto', border: `1px solid ${hair}`, borderRadius: 16, background: surface }}>
          <table style={{ borderCollapse: 'collapse', minWidth: 760, width: '100%' }}>
            <thead>
              <tr>
                <th style={{ ...th, ...stickyCell, textAlign: 'left', paddingLeft: 14, minWidth: 130 }}>PLAYER</th>
                <th style={th}>#</th>
                {COLS.map(c => <th key={c[0]} style={th}>{c[0]}</th>)}
              </tr>
            </thead>
            <tbody>
              {played.map(l => (
                <tr key={l.p.id} style={{ borderTop: `1px solid ${hair}` }}>
                  <td style={{ ...td, ...stickyCell, textAlign: 'left', paddingLeft: 14, fontWeight: 600 }}>{shortName(l.p.name)}</td>
                  <td style={{ ...td, color: muted }}>{l.p.number || '–'}</td>
                  {COLS.map(c => {
                    const best = c[3] && c[2] ? Math.max(...played.map(c[2])) : null;
                    const lead = best != null && best > 0 && c[2](l) === best;
                    return <td key={c[0]} style={{ ...td, background: lead ? 'rgba(74,222,128,0.16)' : 'transparent', color: lead ? green : C.text, fontWeight: lead ? 800 : 500 }}>{c[1](l)}</td>;
                  })}
                </tr>
              ))}
              <tr style={{ borderTop: `1px solid ${hair}`, background: 'rgba(255,255,255,0.04)' }}>
                <td style={{ ...td, ...stickyCell, textAlign: 'left', paddingLeft: 14, fontWeight: 800, background: '#1a1d31' }}>TEAM</td>
                <td style={td}></td>
                {COLS.map(c => <td key={c[0]} style={{ ...td, fontWeight: 800 }}>{c[0] === 'MIN' || c[0] === 'PER' ? '' : c[1](teamLine(R.us))}</td>)}
              </tr>
              {dnps.map(l => (
                <tr key={l.p.id} style={{ borderTop: `1px solid ${hair}` }}>
                  <td style={{ ...td, ...stickyCell, textAlign: 'left', paddingLeft: 14, color: muted }}>{shortName(l.p.name)}</td>
                  <td style={{ ...td, color: muted }}>{l.p.number || '–'}</td>
                  <td colSpan={COLS.length} style={{ ...td, textAlign: 'left', color: muted, fontSize: 11 }}>DNP</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Card>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 14 }}>
            {[
              ['PTS', R.op.pts], ['FG', `${R.op.fgm}-${R.op.fga}`], ['FG%', pctS(R.op.fgm, R.op.fga)],
              ['3PT', `${R.op.tpm}-${R.op.tpa}`], ['3P%', pctS(R.op.tpm, R.op.tpa)], ['FT', `${R.op.ftm}-${R.op.fta}`],
              ['OREB', R.op.oreb], ['DREB', R.op.dreb], ['REB', R.op.reb],
              ['AST', R.op.ast], ['STL', R.op.stl], ['BLK', R.op.blk], ['TO', R.op.to], ['PF', R.op.pf],
            ].map(([l, v]) => <div key={l}><Label>{l}</Label><div style={{ fontSize: 22, fontWeight: 800, marginTop: 2 }}>{v}</div></div>)}
          </div>
          <div style={{ fontSize: 11, color: muted, marginTop: 14 }}>Opponent stats are tagged as one team, so there is no player breakdown.</div>
        </Card>
      )}
    </div>
  );

  // ===================== INSIGHTS =====================
  const per100 = (pts, poss) => (poss > 0 ? ((pts / poss) * 100).toFixed(1) : '–');
  const ff = (t, o) => ({
    efg: t.fga ? (((t.fgm + 0.5 * t.tpm) / t.fga) * 100).toFixed(1) + '%' : '–',
    to: (t.fga + 0.44 * t.fta + t.to) > 0 ? ((t.to / (t.fga + 0.44 * t.fta + t.to)) * 100).toFixed(1) + '%' : '–',
    orb: (t.oreb + o.dreb) > 0 ? ((t.oreb / (t.oreb + o.dreb)) * 100).toFixed(1) + '%' : '–',
    ftr: t.fga ? ((t.ftm / t.fga) * 100).toFixed(1) + '%' : '–',
  });
  const ffUs = ff(R.us, R.op), ffOp = ff(R.op, R.us);
  const zUs = R.zoneStats(false);
  const zOp = R.zoneStats(true);
  const hasZones = R.shotLog.some(s => typeof s.x === 'number');
  const Row2 = ({ label, a, b, sub }) => (
    <div style={{ display: 'flex', alignItems: 'center', padding: '9px 0', borderTop: `1px solid ${hair}` }}>
      <div style={{ flex: 1, fontSize: 13 }}>{label}{sub && <span style={{ color: muted, fontSize: 11 }}>  {sub}</span>}</div>
      <div style={{ width: 62, textAlign: 'right', fontWeight: 700 }}>{a}</div>
      <div style={{ width: 62, textAlign: 'right', color: muted }}>{b == null ? '' : b}</div>
    </div>
  );
  const HeadRow = ({ title, a, b }) => (
    <div style={{ display: 'flex', alignItems: 'center', marginBottom: 2 }}>
      <div style={{ flex: 1, fontSize: 14, fontWeight: 800 }}>{title}</div>
      <div style={{ width: 62, textAlign: 'right', fontSize: 10, color: muted, fontWeight: 600 }}>{a}</div>
      <div style={{ width: 62, textAlign: 'right', fontSize: 10, color: muted, fontWeight: 600 }}>{b}</div>
    </div>
  );
  const insightsTab = (
    <div>
      <Card>
        <div style={{ fontSize: 15, lineHeight: 1.55 }}>{summaryText(R, BWD)}</div>
        <Label style={{ marginTop: 10 }}>Summarised from {R.hasLog ? R.raw.length + ' recorded events' : 'the box score'}</Label>
      </Card>

      <Title>Efficiency per 100 possessions</Title>
      <Card>
        <Row2 label="Offensive rating" a={per100(R.ourScore, R.possUs)} b={null} />
        <Row2 label="Defensive rating" a={per100(R.theirScore, R.possOp)} b={null} />
        <Row2 label="Pace" a={`${Math.round((R.possUs + R.possOp) / 2)} poss`} b={null} />
      </Card>

      <Title>Four factors</Title>
      <Card>
        <HeadRow title="" a={BWD} b="OPP" />
        <Row2 label="Effective FG%" a={ffUs.efg} b={ffOp.efg} />
        <Row2 label="Turnover rate" a={ffUs.to} b={ffOp.to} />
        <Row2 label="Off. rebound rate" a={ffUs.orb} b={ffOp.orb} />
        <Row2 label="Free throw rate" a={ffUs.ftr} b={ffOp.ftr} />
      </Card>

      <Title>Shot diet, points per shot</Title>
      {!hasZones ? <Card><div style={{ color: muted, fontSize: 13 }}>Shot locations were not tagged for this game.</div></Card> : (
        <Card>
          <HeadRow title="" a="PPS" b="MADE" />
          {ZONES.map(n => {
            const z = zUs[n];
            const pts = z.m * (n === 'Corner three' || n === 'Above the break' ? 3 : 2);
            return <Row2 key={n} label={n} sub={`${z.a} shots`} a={z.a ? (pts / z.a).toFixed(2) : '–'} b={`${z.m}/${z.a}`} />;
          })}
        </Card>
      )}

      <Title>Swing stats</Title>
      <Card>
        <HeadRow title="" a={BWD} b="OPP" />
        <Row2 label="Points off turnovers" a={R.pto ? R.pto.us : '–'} b={R.pto ? R.pto.opp : '–'} />
        <Row2 label="Second chance points" a={R.sc ? R.sc.us : '–'} b={R.sc ? R.sc.opp : '–'} />
      </Card>

      <Title>What stood out</Title>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {INS.cards.map(c => (
          <div key={c.title} style={{ paddingBottom: 14, borderBottom: `1px solid ${hair}` }}>
            <div style={{ fontSize: 14, fontWeight: 800 }}>{c.title} <span style={{ color: RATING_COLOR[c.rating], fontWeight: 700, fontSize: 13, marginLeft: 6 }}>{c.rating}</span></div>
            <div style={{ fontSize: 13, color: muted, lineHeight: 1.55, marginTop: 4 }}>{c.text}</div>
          </div>
        ))}
      </div>

      {INS.notes.length > 0 && <Title>Coaching points</Title>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {INS.notes.map(n => (
          <div key={n.title}>
            <div style={{ fontSize: 14, fontWeight: 800 }}>{n.title}</div>
            <div style={{ fontSize: 13, color: muted, lineHeight: 1.55, marginTop: 4 }}>{n.text}</div>
          </div>
        ))}
      </div>
    </div>
  );

  // ===================== STATS =====================
  const [sSide, setSSide] = useState('team');
  const [sCat, setSCat] = useState('offense');
  const [shotSide, setShotSide] = useState('us');
  const [pickPlayer, setPickPlayer] = useState(null);
  const selPlayer = pickPlayer || (played[0] && played[0].p.id) || (players[0] && players[0].id);
  const barRows = (rows, fmt) => {
    const mx = Math.max(...rows.map(r => r.v), 1);
    return rows.filter(r => r.v > 0).map(r => (
      <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 0' }}>
        <Avatar name={r.name} />
        <div style={{ width: 96, fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{shortName(r.name)}</div>
        <Bar value={r.v} max={mx} />
        <div style={{ width: 40, textAlign: 'right', fontWeight: 800 }}>{fmt ? fmt(r.v) : r.v}</div>
      </div>
    ));
  };
  const rowsFor = (fn) => R.lines.map(l => ({ id: l.p.id, name: l.p.name, v: fn(l) })).sort((a, b) => b.v - a.v);
  const Big = ({ label, value, sub, flex }) => (
    <div style={{ flex: flex || 1, minWidth: 130 }}>
      <Label>{label}</Label>
      <div style={{ fontSize: 28, fontWeight: 800, marginTop: 2, letterSpacing: -0.5 }}>{value}</div>
      {sub && <div style={{ fontSize: 11, color: muted, marginTop: 1 }}>{sub}</div>}
    </div>
  );
  const quarterDots = (title, subtitle, filledMap, totalMap, color) => (
    <>
      <Title right={<Label>{subtitle}</Label>}>{title}</Title>
      <Card>
        {R.periodsList.map((q, i) => {
          const f = filledMap[q] || 0, t = totalMap[q] || 0;
          return (
            <div key={q} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 0', borderTop: i ? `1px solid ${hair}` : 'none' }}>
              <div style={{ width: 28, fontSize: 12, color: muted, fontWeight: 600 }}>{R.pLabel(q)}</div>
              <div style={{ flex: 1 }}><Dots filled={f} total={t} color={color} /></div>
              <div style={{ fontSize: 12, textAlign: 'right', minWidth: 74 }}><b style={{ fontSize: 15 }}>{f}</b><span style={{ color: muted }}> of {t}</span></div>
            </div>
          );
        })}
      </Card>
    </>
  );
  const chips = (events, q) => events.filter(a => (a.period || 1) === q).map((a, i) => (
    <div key={i} style={{ padding: '3px 7px', borderRadius: 11, background: 'rgba(79,124,217,0.28)', fontSize: 10, fontWeight: 700 }}>{initials(R.nameOf[a.playerId]?.name)}</div>
  ));
  const shotChart = (isOpp) => (
    <div>
      <ShotMap shots={R.shotLog.filter(s => (s.playerId === 'OPP') === isOpp && typeof s.x === 'number')} />
      <Card style={{ marginTop: 10, padding: '4px 14px' }}>
        {ZONES.map((n, i) => {
          const z = (isOpp ? zOp : zUs)[n];
          const mx = Math.max(...ZONES.map(k => (isOpp ? zOp : zUs)[k].a), 1);
          return (
            <div key={n} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderTop: i ? `1px solid ${hair}` : 'none' }}>
              <div style={{ width: 106, fontSize: 13 }}>{n}</div>
              <Bar value={z.a} max={mx} color={isOpp ? '#4f7cd9' : C.gold} />
              <div style={{ width: 70, textAlign: 'right', fontSize: 12 }}><b>{z.m}/{z.a}</b> <span style={{ color: muted }}>{pctS(z.m, z.a)}</span></div>
            </div>
          );
        })}
      </Card>
    </div>
  );

  let statsBody = null;
  if (sSide === 'team' && sCat === 'offense') {
    statsBody = (
      <div>
        <Title style={{ marginTop: 18 }}>Points</Title>
        <Card>{barRows(rowsFor(l => l.pts), v => v + '')}</Card>
        <Title>Offensive rebounds</Title>
        <Card>
          <div style={{ fontSize: 24, fontWeight: 800 }}>{R.us.oreb} of {R.us.misses}<span style={{ fontSize: 12, color: muted, fontWeight: 500 }}>  of our misses won back</span></div>
          {[[BWD, R.us.oreb, R.us.misses, C.gold], [R.oppName, R.op.oreb, R.op.misses, '#4f7cd9']].map(([n, f, t, col]) => (
            <div key={n} style={{ marginTop: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 5 }}><b>{n}</b><span>{f} of {t} <span style={{ color: muted }}>{pctS(f, t)}</span></span></div>
              <Dots filled={f} total={t} color={col} />
            </div>
          ))}
        </Card>
        <Title>Assists</Title>
        <Card>{barRows(rowsFor(l => l.t.ast))}</Card>
        <Title>Shooting</Title>
        <Card><div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
          <Big label="Field goals" value={`${R.us.fgm}-${R.us.fga}`} sub={pctS(R.us.fgm, R.us.fga)} />
          <Big label="Threes" value={`${R.us.tpm}-${R.us.tpa}`} sub={pctS(R.us.tpm, R.us.tpa)} />
          <Big label="Free throws" value={`${R.us.ftm}-${R.us.fta}`} sub={pctS(R.us.ftm, R.us.fta)} />
        </div></Card>
        <Title right={<div style={{ width: 150 }}><Seg small value={shotSide} onChange={setShotSide} options={[['us', BWD], ['opp', R.oppName.split(' ')[0]]]} /></div>}>Where they shot</Title>
        {shotChart(shotSide === 'opp')}
      </div>
    );
  } else if (sSide === 'team' && sCat === 'defense') {
    statsBody = (
      <div>
        <Card style={{ marginTop: 18 }}><div style={{ display: 'flex', flexWrap: 'wrap', gap: 18 }}>
          <Big label="Points allowed" value={R.theirScore} />
          <Big label="Opponent field goal %" value={pctS(R.op.fgm, R.op.fga)} sub={`${R.op.fgm} of ${R.op.fga}`} />
          <Big label="Defensive rebounds" value={R.us.dreb} sub={`of ${R.op.misses}`} />
          <Big label="Steals" value={R.us.stl} sub={`SL ${R.op.stl}`} />
          <Big label="Blocks" value={R.us.blk} sub={`SL ${R.op.blk}`} />
        </div></Card>
        {R.hasLog ? quarterDots('Defensive rebounds by quarter', `${R.us.dreb} of ${R.op.misses} misses, ${Math.round(pctN(R.us.dreb, R.op.misses))}%`, R.ev.usDrebByQ, R.ev.oppMissByQ) : <><Title>Defensive rebounds by quarter</Title><NeedsLog what="This" /></>}
        <Title>Steals and blocks</Title>
        {!R.hasLog ? <NeedsLog what="This" /> : (
          <Card>
            {[['Steals', R.stealEvents], ['Blocks', R.blockEvents]].map(([label, evs], k) => (
              <div key={label} style={{ paddingTop: k ? 12 : 0, marginTop: k ? 12 : 0, borderTop: k ? `1px solid ${hair}` : 'none' }}>
                <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>{label} <span style={{ color: muted, fontWeight: 500 }}>{evs.length}</span></div>
                <div style={{ display: 'flex', gap: 10 }}>
                  {R.periodsList.map(q => <div key={q} style={{ flex: 1 }}><div style={{ fontSize: 10, color: muted, marginBottom: 4 }}>{R.pLabel(q)}</div><div style={{ display: 'flex', flexWrap: 'wrap', gap: 3 }}>{chips(evs, q)}</div></div>)}
                </div>
              </div>
            ))}
          </Card>
        )}
        <Title>Defensive rebounds</Title>
        <Card>{barRows(rowsFor(l => l.t.dreb))}</Card>
        <Title>Steals</Title>
        <Card>{barRows(rowsFor(l => l.t.stl))}</Card>
        <Title>Blocks</Title>
        <Card>{barRows(rowsFor(l => l.t.blk))}</Card>
      </div>
    );
  } else if (sSide === 'team' && sCat === 'turnovers') {
    const grid = R.lines.filter(l => !l.dnp);
    statsBody = (
      <div>
        <Card style={{ marginTop: 18 }}><div style={{ display: 'flex', flexWrap: 'wrap', gap: 18 }}>
          <Big label="Turnovers" value={R.us.to} sub={`SL ${R.op.to}`} />
          <Big label="Steals" value={R.us.stl} sub={`SL ${R.op.stl}`} />
          <Big label="Fouls" value={R.us.pf} sub={`SL ${R.op.pf}`} />
          <Big label="Free throws" value={`${R.us.ftm} of ${R.us.fta}`} sub={pctS(R.us.ftm, R.us.fta)} />
        </div></Card>
        <Title>Turnovers by player</Title>
        <Card>{barRows(rowsFor(l => l.t.to), null)}</Card>
        {R.hasLog && (<>
          <Title right={<Label>turnovers by quarter</Label>}>When the ball changed hands</Title>
          <Card>
            {R.periodsList.map((q, i) => (
              <div key={q} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 0', borderTop: i ? `1px solid ${hair}` : 'none' }}>
                <div style={{ width: 28, fontSize: 12, color: muted, fontWeight: 600 }}>{R.pLabel(q)}</div>
                <div style={{ flex: 1, fontSize: 12 }}><b>{R.ev.usToByQ[q] || 0}</b> <span style={{ color: muted }}>ours</span>  ·  <b>{R.ev.oppToByQ[q] || 0}</b> <span style={{ color: muted }}>theirs</span></div>
                <div style={{ width: 90, display: 'flex', gap: 3 }}><Bar value={R.ev.usToByQ[q] || 0} max={Math.max(...R.periodsList.map(x => Math.max(R.ev.usToByQ[x] || 0, R.ev.oppToByQ[x] || 0)), 1)} color={red} /></div>
              </div>
            ))}
          </Card>
          <Title>Foul trouble</Title>
          <Card style={{ padding: '6px 14px' }}>
            <div style={{ display: 'flex', alignItems: 'center', padding: '6px 0' }}>
              <div style={{ flex: 1 }} />
              {R.periodsList.map(q => <div key={q} style={{ width: 38, textAlign: 'center', fontSize: 10, color: muted }}>{R.pLabel(q)}</div>)}
              <div style={{ width: 28 }} />
            </div>
            {grid.sort((a, b) => b.t.pf - a.t.pf).map(l => (
              <div key={l.p.id} style={{ display: 'flex', alignItems: 'center', padding: '7px 0', borderTop: `1px solid ${hair}` }}>
                <div style={{ flex: 1, fontSize: 13, fontWeight: 600 }}>{shortName(l.p.name)}</div>
                {R.periodsList.map(q => {
                  const n = (R.pfByPlayerQ[l.p.id] || {})[q] || 0;
                  return <div key={q} style={{ width: 38, display: 'flex', justifyContent: 'center', gap: 2 }}>{n === 0 ? <div style={{ width: 20, height: 12, borderRadius: 4, background: 'rgba(255,255,255,0.06)' }} /> : Array.from({ length: n }).map((_, i) => <div key={i} style={{ width: 9, height: 9, borderRadius: '50%', background: n >= 2 ? red : C.text }} />)}</div>;
                })}
                <div style={{ width: 28, textAlign: 'right', fontWeight: 800 }}>{l.t.pf}</div>
              </div>
            ))}
          </Card>
        </>)}
      </div>
    );
  } else if (sSide === 'player') {
    const l = R.lines.find(x => x.p.id === selPlayer);
    const pShots = R.shotLog.filter(s => s.playerId === selPlayer && typeof s.x === 'number');
    const ptsByQ = {};
    R.raw.filter(a => a.playerId === selPlayer).forEach(a => { const v = a.key === '2PM' ? 2 : a.key === '3PM' ? 3 : a.key === 'FTM' ? 1 : 0; if (v) ptsByQ[a.period || 1] = (ptsByQ[a.period || 1] || 0) + v; });
    statsBody = (
      <div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '16px 0 4px' }}>
          {R.lines.filter(x => !x.dnp).map(x => (
            <button key={x.p.id} onClick={() => setPickPlayer(x.p.id)} style={{ padding: '6px 11px', borderRadius: 999, border: 'none', fontSize: 12, fontWeight: x.p.id === selPlayer ? 700 : 500, background: x.p.id === selPlayer ? 'rgba(255,255,255,0.15)' : 'rgba(255,255,255,0.06)', color: x.p.id === selPlayer ? C.gold : muted, cursor: 'pointer', boxShadow: 'none' }}>{shortName(x.p.name)}</button>
          ))}
        </div>
        {l && (<>
          <Card style={{ marginTop: 12 }}><div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
            {[['PTS', l.pts], ['MIN', fmtMin(l.minSec)], ['EFF-FG', `${l.t.fgm}-${l.t.fga}`], ['3PT', `${l.t.tpm}-${l.t.tpa}`], ['FT', `${l.t.ftm}-${l.t.fta}`], ['REB', l.t.reb],
              ['AST', l.t.ast], ['STL', l.t.stl], ['BLK', l.t.blk], ['TO', l.t.to], ['PF', l.t.pf], ['FG%', pctS(l.t.fgm, l.t.fga)]].map(([a, b]) => <div key={a}><Label>{a === 'EFF-FG' ? 'FG' : a}</Label><div style={{ fontSize: 22, fontWeight: 800, marginTop: 2 }}>{b}</div></div>)}
          </div></Card>
          {R.hasLog && (<><Title>Points by quarter</Title><Card><div style={{ display: 'flex', gap: 10 }}>{R.periodsList.map(q => <div key={q} style={{ flex: 1, textAlign: 'center' }}><Label>{R.pLabel(q)}</Label><div style={{ fontSize: 22, fontWeight: 800 }}>{ptsByQ[q] || 0}</div></div>)}</div></Card></>)}
          <Title>Shot chart</Title>
          <ShotMap shots={pShots} />
        </>)}
      </div>
    );
  } else {
    statsBody = (
      <div>
        <Card style={{ marginTop: 18 }}><div style={{ display: 'flex', flexWrap: 'wrap', gap: 18 }}>
          <Big label="Points" value={R.theirScore} />
          <Big label="Field goal %" value={pctS(R.op.fgm, R.op.fga)} sub={`${R.op.fgm} of ${R.op.fga}`} />
          <Big label="Threes" value={`${R.op.tpm}-${R.op.tpa}`} sub={pctS(R.op.tpm, R.op.tpa)} />
          <Big label="Rebounds" value={R.op.reb} sub={`${R.op.oreb} off`} />
          <Big label="Turnovers" value={R.op.to} />
          <Big label="Fouls" value={R.op.pf} />
        </div></Card>
        {R.hasLog && (<><Title>Scoring by quarter</Title><Card><div style={{ display: 'flex', gap: 10 }}>{R.periodsList.map(q => <div key={q} style={{ flex: 1, textAlign: 'center' }}><Label>{R.pLabel(q)}</Label><div style={{ fontSize: 22, fontWeight: 800 }}>{R.qs[q].opp}</div></div>)}</div></Card></>)}
        <Title>Where they shot</Title>
        {shotChart(true)}
      </div>
    );
  }

  const statsTab = (
    <div>
      <div style={{ display: 'flex', gap: 8 }}>
        <select value={sSide} onChange={e => setSSide(e.target.value)} style={{ flex: 1, padding: '9px 10px', background: 'rgba(255,255,255,0.07)', border: 'none', color: C.text, fontSize: 13, fontWeight: 600 }}>
          <option value="team">Team</option><option value="player">Player</option><option value="opp">Opposition</option>
        </select>
        {sSide === 'team' && (
          <select value={sCat} onChange={e => setSCat(e.target.value)} style={{ flex: 1, padding: '9px 10px', background: 'rgba(255,255,255,0.07)', border: 'none', color: C.text, fontSize: 13, fontWeight: 600 }}>
            <option value="offense">Offense</option><option value="defense">Defense</option><option value="turnovers">Turnovers & fouls</option>
          </select>
        )}
      </div>
      {statsBody}
    </div>
  );

  // ===================== PLAYER REPORT =====================
  const selPl = playerSel || (played[0] && played[0].p.id) || (players[0] && players[0].id);
  const PR = selPl ? playerReport(R, game, selPl) : null;
  const playerTab = (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '4px 0 12px' }}>
        {[...played.map(x => x), ...dnps].map(x => (
          <button key={x.p.id} onClick={() => setPlayerSel(x.p.id)} style={{ padding: '6px 11px', borderRadius: 999, border: 'none', fontSize: 12, fontWeight: x.p.id === selPl ? 700 : 500, background: x.p.id === selPl ? 'rgba(255,255,255,0.15)' : 'rgba(255,255,255,0.06)', color: x.p.id === selPl ? C.gold : (x.dnp ? 'rgba(255,255,255,0.35)' : muted), cursor: 'pointer', boxShadow: 'none' }}>{shortName(x.p.name)}</button>
        ))}
      </div>
      {PR && (
        <div>
          <Card>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <Avatar name={PR.name} size={44} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 18, fontWeight: 800 }}>{PR.name}</div>
                <div style={{ fontSize: 12, color: muted, marginTop: 2 }}>#{PR.l.p.number || '–'}{PR.dnp ? ' · Did not play' : ` · ${fmtMin(PR.l.minSec)} min`}</div>
              </div>
              {!PR.dnp && <div style={{ textAlign: 'right' }}><div style={{ fontSize: 38, fontWeight: 800, lineHeight: 1, letterSpacing: -1 }}>{PR.t.pts}</div><div style={{ fontSize: 10, color: muted, marginTop: 2 }}>POINTS</div></div>}
            </div>
          </Card>
          <div style={{ fontSize: 15, lineHeight: 1.55, margin: '14px 0 0' }}>{PR.summary}</div>
          {!PR.dnp && (<>
            <Title>Game line</Title>
            <Card><div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16 }}>
              {[['PTS', PR.t.pts], ['MIN', fmtMin(PR.l.minSec)], ['FG', `${PR.t.fgm}-${PR.t.fga}`], ['FG%', pctS(PR.t.fgm, PR.t.fga)],
                ['3PT', `${PR.t.tpm}-${PR.t.tpa}`], ['3P%', pctS(PR.t.tpm, PR.t.tpa)], ['FT', `${PR.t.ftm}-${PR.t.fta}`], ['FT%', pctS(PR.t.ftm, PR.t.fta)],
                ['REB', PR.t.reb], ['AST', PR.t.ast], ['STL', PR.t.stl], ['BLK', PR.t.blk],
                ['TO', PR.t.to], ['PF', PR.t.pf], ['EFF', PR.eff], ['+/-', PR.pm ? (PR.pm.net > 0 ? '+' : '') + PR.pm.net : '–']].map(([a, b]) => (
                <div key={a}><Label>{a}</Label><div style={{ fontSize: 20, fontWeight: 800, marginTop: 2 }}>{b}</div></div>
              ))}
            </div></Card>
            {R.hasLog && R.periodsList.length > 0 && (<>
              <Title>Points by quarter</Title>
              <Card><div style={{ display: 'flex', gap: 10 }}>{R.periodsList.map(q => <div key={q} style={{ flex: 1, textAlign: 'center' }}><Label>{R.pLabel(q)}</Label><div style={{ fontSize: 22, fontWeight: 800 }}>{PR.byQ[q] || 0}</div></div>)}</div></Card>
            </>)}
            {PR.shots.length > 0 && (<>
              <Title>Shot chart</Title>
              <ShotMap shots={PR.shots} />
              <Card style={{ marginTop: 10, padding: '4px 14px' }}>
                {ZONES.map((n, i) => {
                  const z = PR.zones[n];
                  const mx = Math.max(...ZONES.map(k => PR.zones[k].a), 1);
                  return (
                    <div key={n} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderTop: i ? `1px solid ${hair}` : 'none' }}>
                      <div style={{ width: 106, fontSize: 13 }}>{n}</div>
                      <Bar value={z.a} max={mx} color={C.gold} />
                      <div style={{ width: 70, textAlign: 'right', fontSize: 12 }}><b>{z.m}/{z.a}</b> <span style={{ color: muted }}>{pctS(z.m, z.a)}</span></div>
                    </div>
                  );
                })}
              </Card>
            </>)}
            <Title>What stood out</Title>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {PR.cards.map(c => (
                <div key={c.title} style={{ paddingBottom: 14, borderBottom: `1px solid ${hair}` }}>
                  <div style={{ fontSize: 14, fontWeight: 800 }}>{c.title} <span style={{ color: RATING_COLOR[c.rating], fontWeight: 700, fontSize: 13, marginLeft: 6 }}>{c.rating}</span></div>
                  <div style={{ fontSize: 13, color: muted, lineHeight: 1.55, marginTop: 4 }}>{c.text}</div>
                </div>
              ))}
            </div>
            {PR.notes.length > 0 && <Title>Coaching points</Title>}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {PR.notes.map(n => (
                <div key={n.title}><div style={{ fontSize: 14, fontWeight: 800 }}>{n.title}</div><div style={{ fontSize: 13, color: muted, lineHeight: 1.55, marginTop: 4 }}>{n.text}</div></div>
              ))}
            </div>
          </>)}
        </div>
      )}
    </div>
  );

  // ===================== EXPORT: IMAGE + PDF =====================
  const infoForExport = () => ({
    teamTitle: `${teamName || BWD}${team?.name ? ' · ' + team.name : ''}`,
    dateStr,
  });
  const makeImage = async () => {
    try {
      let blob, name;
      if (tab === 'player' && PR) {
        blob = await drawPlayerCard(C, R, PR, infoForExport());
        name = `${PR.name.replace(/[^A-Za-z0-9 ]/g, '')} vs ${R.oppName.replace(/[^A-Za-z0-9 ]/g, '')}.png`;
      } else {
        blob = await drawTeamCard(C, R, infoForExport());
        name = `BWD vs ${R.oppName.replace(/[^A-Za-z0-9 ]/g, '')} report.png`;
      }
      setImgModal({ url: URL.createObjectURL(blob), blob, name });
    } catch (e) {
      alert('Could not make the image. Try again.');
    }
  };
  const shareImage = async () => {
    if (!imgModal) return;
    try {
      const file = new File([imgModal.blob], imgModal.name, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: imgModal.name });
      } else {
        const a = document.createElement('a'); a.href = imgModal.url; a.download = imgModal.name; document.body.appendChild(a); a.click(); a.remove();
      }
    } catch (e) { /* cancelled */ }
  };
  const makeOppImage = async () => {
    setOppMenu(false);
    try {
      const blob = await drawOppCard(C, R, { usName: teamName || BWD, dateStr });
      setImgModal({ url: URL.createObjectURL(blob), blob, name: `${R.oppName.replace(/[^A-Za-z0-9 ]/g, '')} post-game report.png` });
    } catch (e) { alert('Could not make the image. Try again.'); }
  };
  const exportOppPdf = async () => {
    setOppMenu(false); setPdfBusy(true);
    try {
      const info = { usName: teamName || BWD, dateStr };
      const p1 = await drawOppCard(C, R, info);
      const p2 = await drawOppMapPage(C, R, info);
      const j1 = await pngToJpegBytes(p1), j2 = await pngToJpegBytes(p2);
      const blob = makePdfFromJpegs([j1, j2]);
      setPdfFile({ blob, pages: 2, url: URL.createObjectURL(blob), preview: URL.createObjectURL(p1), name: `${R.oppName.replace(/[^A-Za-z0-9 ]/g, '')} post-game report.pdf` });
    } catch (e) { alert('Could not make the PDF. Try again.'); }
    setPdfBusy(false);
  };
  const exportPdf = () => {
    setPdfJob(tab === 'player' ? 'player' : 'team');
  };
  useEffect(() => {
    if (!pdfJob) return undefined;
    const id = setTimeout(async () => {
      const node = printRef.current;
      if (!node) { setPdfJob(null); return; }
      const title = (pdfJob === 'player' && PR ? PR.name + ' ' : '') + 'vs ' + R.oppName;
      const inner = node.innerHTML;
      setPdfBusy(true);
      try {
        const r = await reportHtmlToPdf(inner);
        setPdfFile({ blob: r.blob, url: URL.createObjectURL(r.blob), preview: URL.createObjectURL(r.preview), pages: r.pages, name: `${title.replace(/[^A-Za-z0-9 ]/g, '')}.pdf` });
      } catch (e) { printInPage(inner, title); }
      setPdfBusy(false); setPdfJob(null);
    }, 250);
    return () => clearTimeout(id);
  }, [pdfJob]);

  return (
    <div style={{ paddingBottom: 40 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <button onClick={onBack} style={{ background: 'rgba(255,255,255,0.07)', border: 'none', color: C.text, borderRadius: 999, padding: '8px 14px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>← Back</button>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {onSeason && <button onClick={onSeason} style={{ background: 'rgba(255,255,255,0.07)', border: 'none', color: C.text, borderRadius: 999, padding: '8px 14px', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Season</button>}
          <button onClick={makeImage} style={{ background: 'rgba(255,255,255,0.07)', border: 'none', color: C.gold, borderRadius: 999, padding: '8px 14px', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Image</button>
          <button onClick={exportPdf} style={{ background: 'rgba(255,255,255,0.07)', border: 'none', color: C.gold, borderRadius: 999, padding: '8px 14px', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>PDF</button>
          {logo && <img src={logo} alt="" style={{ width: 28, height: 28, borderRadius: 7, objectFit: 'cover' }} />}
        </div>
      </div>
      <button onClick={() => setOppMenu(true)} style={{ width: '100%', margin: '0 0 12px', padding: '11px 14px', borderRadius: 14, border: `1px solid ${hair}`, background: surface, color: C.text, fontSize: 13, fontWeight: 700, cursor: 'pointer', textAlign: 'center' }}>Send {R.oppName} their report →</button>
      {header}
      <Seg value={tab} onChange={setTab} options={[['report', 'Report'], ['box', 'Box score'], ['insights', 'Insights'], ['stats', 'Stats'], ['player', 'Player']]} />
      <div style={{ marginTop: 14 }}>
        {tab === 'report' && reportTab}
        {tab === 'box' && boxTab}
        {tab === 'insights' && insightsTab}
        {tab === 'stats' && statsTab}
        {tab === 'player' && playerTab}
      </div>

      {pdfJob && (
        <div style={{ position: 'absolute', left: -99999, top: 0, width: 760 }}>
          <div ref={printRef}>
            {pdfJob === 'opp' ? (() => {
              const th2 = R.theirScore > R.ourScore;
              const pc = (m, a) => (a ? Math.round((m / a) * 100) + '%' : '–');
              const cmp = [['Field goal %', pc(R.op.fgm, R.op.fga), pc(R.us.fgm, R.us.fga)], ['3-point %', pc(R.op.tpm, R.op.tpa), pc(R.us.tpm, R.us.tpa)], ['Free throws', `${R.op.ftm}-${R.op.fta}`, `${R.us.ftm}-${R.us.fta}`], ['Rebounds', R.op.reb, R.us.reb], ['Offensive rebounds', R.op.oreb, R.us.oreb], ['Assists', R.op.ast, R.us.ast], ['Steals', R.op.stl, R.us.stl], ['Blocks', R.op.blk, R.us.blk], ['Turnovers', R.op.to, R.us.to], ['Fouls', R.op.pf, R.us.pf]];
              const zo = R.zoneStats(true);
              return (<div>
                <h1>{R.oppName} · post-game report</h1>
                <div className="sub">vs {teamName || BWD}{dateStr ? ' · ' + dateStr : ''}</div>
                <div style={{ fontSize: 44, fontWeight: 800, margin: '10px 0 4px' }}>{R.theirScore} – {R.ourScore} <span style={{ fontSize: 18, color: R.theirScore === R.ourScore ? muted : th2 ? green : red }}>{R.theirScore === R.ourScore ? 'Tie' : th2 ? 'Win' : 'Loss'}</span></div>
                {R.hasLog && R.periodsList.length > 0 && (<div style={{ display: 'flex', gap: 10, margin: '10px 0 6px' }}>{R.periodsList.map(q => <div key={q} style={{ flex: 1, textAlign: 'center', background: surface, borderRadius: 12, padding: 8 }}><Label>{R.pLabel(q)}</Label><div style={{ fontSize: 20, fontWeight: 800 }}>{R.qs[q].opp}–{R.qs[q].us}</div></div>)}</div>)}
                <Title>Team comparison</Title>
                <Card style={{ padding: '4px 14px' }}>
                  <div style={{ display: 'flex', padding: '8px 0' }}><div style={{ flex: 1 }} /><div style={{ width: 90, textAlign: 'right', fontSize: 11, color: muted, fontWeight: 700 }}>{R.oppName}</div><div style={{ width: 90, textAlign: 'right', fontSize: 11, color: muted, fontWeight: 700 }}>{teamName || BWD}</div></div>
                  {cmp.map(([l, a, b]) => (<div key={l} style={{ display: 'flex', padding: '8px 0', borderTop: `1px solid ${hair}` }}><div style={{ flex: 1, fontSize: 13 }}>{l}</div><div style={{ width: 90, textAlign: 'right', fontWeight: 800 }}>{a}</div><div style={{ width: 90, textAlign: 'right', color: muted }}>{b}</div></div>))}
                </Card>
                <Title>Where {R.oppName} shot</Title>
                <ShotMap shots={R.shotLog.filter(s => s.playerId === 'OPP' && typeof s.x === 'number')} title="Shooting by area" />
                <Card style={{ marginTop: 10, padding: '4px 14px' }}>
                  {ZONES.map((z, i) => (<div key={z} style={{ display: 'flex', padding: '8px 0', borderTop: i ? `1px solid ${hair}` : 'none' }}><div style={{ flex: 1, fontSize: 13 }}>{z}</div><div style={{ fontWeight: 800 }}>{zo[z].m}/{zo[z].a} <span style={{ color: muted, fontWeight: 500 }}>{pctS(zo[z].m, zo[z].a)}</span></div></div>))}
                </Card>
              </div>);
            })() : (<>
            <h1>{pdfJob === 'player' && PR ? PR.name : `${teamName || BWD} vs ${R.oppName}`}</h1>
            <div className="sub">{pdfJob === 'player' ? `vs ${R.oppName} · ${R.ourScore}–${R.theirScore}` : `${R.ourScore}–${R.theirScore}`}{dateStr ? ' · ' + dateStr : ''}</div>
            {pdfJob === 'player' ? playerTab : (<>
              <div className="sec">{reportTab}</div>
              <div className="sec">{insightsTab}</div>
              <div className="sec">{boxTab}</div>
            </>)}
            </>)}
          </div>
        </div>
      )}

      <PdfModal file={pdfFile} busy={pdfBusy} onClose={() => { if (pdfFile) { URL.revokeObjectURL(pdfFile.url); URL.revokeObjectURL(pdfFile.preview); } setPdfFile(null); }} />

      {oppMenu && (
        <div onClick={() => setOppMenu(false)} style={{ position: 'fixed', inset: 0, zIndex: 9998, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', padding: 16 }}>
          <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 420, background: '#1a1d31', border: `1px solid ${hair}`, borderRadius: 20, padding: 18 }}>
            <div style={{ fontSize: 16, fontWeight: 800 }}>Report for {R.oppName}</div>
            <div style={{ fontSize: 12, color: muted, margin: '6px 0 14px', lineHeight: 1.5 }}>Their side of the game: score, quarters, team stats compared to ours, and where they shot. It has none of your player stats, lineups or coaching notes.</div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button onClick={makeOppImage} style={{ flex: 1, padding: '12px 0', borderRadius: 12, border: 'none', background: C.gold, color: C.textDark || '#111', fontWeight: 800, fontSize: 14, cursor: 'pointer' }}>Image</button>
              <button onClick={exportOppPdf} style={{ flex: 1, padding: '12px 0', borderRadius: 12, border: 'none', background: 'rgba(255,255,255,0.12)', color: '#fff', fontWeight: 700, fontSize: 14, cursor: 'pointer' }}>PDF</button>
            </div>
            <button onClick={() => setOppMenu(false)} style={{ width: '100%', marginTop: 10, padding: '10px 0', border: 'none', background: 'transparent', color: muted, fontSize: 13, cursor: 'pointer' }}>Cancel</button>
          </div>
        </div>
      )}

      {imgModal && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,0,0,0.82)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 16, gap: 12 }}>
          <img src={imgModal.url} alt="Report" style={{ maxWidth: '100%', maxHeight: '72vh', borderRadius: 14, boxShadow: '0 20px 60px rgba(0,0,0,0.6)' }} />
          <div style={{ display: 'flex', gap: 10 }}>
            <button onClick={shareImage} style={{ padding: '11px 22px', borderRadius: 999, border: 'none', background: C.gold, color: C.textDark || '#111', fontWeight: 800, fontSize: 14, cursor: 'pointer' }}>Share / Save</button>
            <button onClick={() => { URL.revokeObjectURL(imgModal.url); setImgModal(null); }} style={{ padding: '11px 22px', borderRadius: 999, border: 'none', background: 'rgba(255,255,255,0.12)', color: '#fff', fontWeight: 700, fontSize: 14, cursor: 'pointer' }}>Close</button>
          </div>
          <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.6)' }}>You can also press and hold the image to save it.</div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// Season report: a team report and a player report across all finished games.
// ============================================================================
const r1 = (x) => Math.round(x * 10) / 10;
const f1 = (x) => r1(x).toFixed(1);
const NUM_KEYS = ['pts', 'fgm', 'fga', 'tpm', 'tpa', 'twoM', 'twoA', 'ftm', 'fta', 'oreb', 'dreb', 'reb', 'ast', 'stl', 'to', 'blk', 'pf', 'misses'];

function seasonTeamAgg(RS) {
  const n = RS.length;
  const us = {}, op = {};
  NUM_KEYS.forEach(k => { us[k] = 0; op[k] = 0; });
  RS.forEach(R => NUM_KEYS.forEach(k => { us[k] += R.us[k]; op[k] += R.op[k]; }));
  const logged = RS.filter(R => R.hasLog);
  let ptoUs = 0, ptoOp = 0, scUs = 0, scOp = 0, possUs = 0, possOp = 0, ourPts = 0, theirPts = 0;
  logged.forEach(R => { ptoUs += R.pto.us; ptoOp += R.pto.opp; scUs += R.sc.us; scOp += R.sc.opp; });
  RS.forEach(R => { possUs += R.possUs; possOp += R.possOp; ourPts += R.ourScore; theirPts += R.theirScore; });
  const wins = RS.filter(R => R.ourScore > R.theirScore).length;
  const losses = RS.filter(R => R.ourScore < R.theirScore).length;
  const zUs = {}, zOp = {};
  ZONES.forEach(z => { zUs[z] = { m: 0, a: 0 }; zOp[z] = { m: 0, a: 0 }; });
  RS.forEach(R => { const a = R.zoneStats(false), b = R.zoneStats(true); ZONES.forEach(z => { zUs[z].m += a[z].m; zUs[z].a += a[z].a; zOp[z].m += b[z].m; zOp[z].a += b[z].a; }); });
  const qmap = {};
  logged.forEach(R => R.periodsList.forEach(p => {
    const key = R.pLabel(p);
    qmap[key] = qmap[key] || { label: key, num: p, us: 0, opp: 0, g: 0 };
    qmap[key].us += R.qs[p].us; qmap[key].opp += R.qs[p].opp; qmap[key].g += 1;
  }));
  const quarters = Object.values(qmap).sort((a, b) => a.num - b.num);
  const lum = {};
  logged.forEach(R => R.lineups.forEach(l => {
    const key = l.ids.join(',');
    lum[key] = lum[key] || { ids: l.ids, f: 0, a: 0 };
    lum[key].f += l.f; lum[key].a += l.a;
  }));
  const lineups = Object.values(lum).map(l => ({ ...l, net: l.f - l.a })).sort((x, y) => y.net - x.net);
  const best = [...RS].sort((a, b) => (b.ourScore - b.theirScore) - (a.ourScore - a.theirScore))[0];
  const worst = [...RS].sort((a, b) => (a.ourScore - a.theirScore) - (b.ourScore - b.theirScore))[0];
  const last5 = RS.slice(-5).map(R => (R.ourScore > R.theirScore ? 'W' : R.ourScore < R.theirScore ? 'L' : 'T'));
  return { n, us, op, wins, losses, ourPts, theirPts, ptoUs, ptoOp, scUs, scOp, loggedN: logged.length, possUs, possOp, zUs, zOp, quarters, lineups, best, worst, last5 };
}

function seasonPlayerAgg(RS, pid) {
  const log = [];
  const t = { eff: 0, pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, reb: 0, oreb: 0, dreb: 0, ast: 0, stl: 0, blk: 0, to: 0, pf: 0, min: 0 };
  const zones = {};
  ZONES.forEach(z => { zones[z] = { m: 0, a: 0 }; });
  const shots = [];
  RS.forEach((R, gi) => {
    const l = R.lines.find(x => x.p.id === pid);
    if (!l) return;
    R.shotLog.filter(s => s.playerId === pid && typeof s.x === 'number').forEach(s => { shots.push(s); const z = zoneOf(s); zones[z].a += 1; if (s.make) zones[z].m += 1; });
    if (l.dnp) return;
    Object.keys(t).forEach(k => { if (k !== 'min' && k !== 'pts' && k !== 'eff') t[k] += l.t[k] || 0; });
    t.eff += l.eff || 0;
    t.pts += l.t.pts; t.min += l.minSec;
    log.push({ gi, R, l });
  });
  const gp = log.length;
  const best = [...log].sort((a, b) => b.l.t.pts - a.l.t.pts)[0];
  const dd = log.filter(x => x.l.t.pts >= 10).length;
  const lastN = log.slice(-3);
  const lastAvg = lastN.length ? lastN.reduce((s, x) => s + x.l.t.pts, 0) / lastN.length : 0;
  const tsDen = 2 * (t.fga + 0.44 * t.fta);
  const ts = tsDen > 0 ? (t.pts / tsDen) * 100 : 0;
  return { gp, t, log, zones, shots, best, dd, lastAvg, ts };
}

function seasonPlayerCards(name, S) {
  const g = S.gp || 1;
  const a = (k) => S.t[k] / g;
  const plural = (n, w) => `${f1(n)} ${w}${r1(n) === 1 ? '' : 's'}`;
  const cards = [];
  if (S.t.fga + S.t.fta >= 4) cards.push({ title: 'Scoring efficiency', rating: ratingFor(S.ts, [58, 48, 38]), text: `${f1(a('pts'))} points a game on ${f1(a('fga'))} shots, a true shooting percentage of ${S.ts.toFixed(1)}%.` });
  cards.push({ title: 'Rebounding', rating: ratingFor(a('reb'), [8, 5, 3]), text: `${plural(a('reb'), 'rebound')} a game, ${f1(a('oreb'))} offensive.` });
  if (S.t.ast + S.t.to > 0) cards.push({ title: 'Playmaking', rating: ratingFor(a('ast') - a('to'), [3, 1, -1]), text: `${f1(a('ast'))} assists to ${f1(a('to'))} turnovers a game.` });
  cards.push({ title: 'Defensive impact', rating: ratingFor(a('stl') + a('blk'), [4, 2, 0]), text: `${f1(a('stl'))} steals and ${f1(a('blk'))} blocks a game.` });
  cards.push({ title: 'Ball security', rating: ratingFor(-a('to'), [-1, -2, -3]), text: `${f1(a('to'))} turnovers a game.` });
  if (S.t.fta >= 4) cards.push({ title: 'Free throws', rating: ratingFor(pctN(S.t.ftm, S.t.fta), [78, 65, 55]), text: `${S.t.ftm} of ${S.t.fta} on the season, ${Math.round(pctN(S.t.ftm, S.t.fta))}%.` });
  return cards;
}

function seasonPlayerSummary(name, S) {
  if (!S.gp) return `${name} has not played in a finished game yet.`;
  const g = S.gp, a = (k) => f1(S.t[k] / g);
  const s = [];
  s.push(`${name} averages ${a('pts')} points, ${a('reb')} rebounds and ${a('ast')} assists over ${g} game${g === 1 ? '' : 's'}, shooting ${pctS(S.t.fgm, S.t.fga)} from the field.`);
  if (S.best) s.push(`Best game: ${S.best.l.t.pts} points against ${S.best.R.oppName}.`);
  if (S.dd > 0) s.push(`Scored in double figures in ${S.dd} of ${g}.`);
  if (g >= 5) {
    const diff = S.lastAvg - S.t.pts / g;
    if (diff >= 2) s.push(`Trending up, ${f1(S.lastAvg)} points over the last three.`);
    else if (diff <= -2) s.push(`Cooling off, ${f1(S.lastAvg)} points over the last three.`);
  }
  return s.join(' ');
}

async function drawSeasonTeamCard(C, A, tops, info) {
  const W = 1080, H = 1350, P = 64;
  const { cv, ctx } = imgCanvas(C, W, H);
  const gold = C.gold || '#c8a84b', muted = C.muted || '#9db3d4';
  const n = A.n || 1;
  imgTxt(ctx, (info.teamTitle || '').toUpperCase(), P, 92, { size: 26, weight: 800, color: gold, ls: 3 });
  imgTxt(ctx, 'Season report', P, 168, { size: 62, weight: 800 });
  imgTxt(ctx, `${A.n} game${A.n === 1 ? '' : 's'}`, P, 216, { size: 30, weight: 500, color: muted });
  imgTxt(ctx, `${A.wins}-${A.losses}`, W / 2, 440, { size: 230, weight: 800, align: 'center', ls: -6 });
  const margin = (A.ourPts - A.theirPts) / n;
  imgTxt(ctx, `${margin > 0 ? '+' : ''}${f1(margin)} AVG MARGIN`, W / 2, 500, { size: 30, weight: 800, align: 'center', color: margin >= 0 ? '#4ade80' : '#f87171', ls: 4 });
  const rows = [
    ['Points per game', f1(A.ourPts / n), f1(A.theirPts / n), false],
    ['Field goal %', Math.round(pctN(A.us.fgm, A.us.fga)) + '%', Math.round(pctN(A.op.fgm, A.op.fga)) + '%', false],
    ['Rebounds', f1(A.us.reb / n), f1(A.op.reb / n), false],
    ['Assists', f1(A.us.ast / n), f1(A.op.ast / n), false],
    ['Steals', f1(A.us.stl / n), f1(A.op.stl / n), false],
    ['Turnovers', f1(A.us.to / n), f1(A.op.to / n), true],
  ];
  let y = 590;
  imgTxt(ctx, 'US VS OPPONENTS', P, y, { size: 22, weight: 800, color: gold, ls: 3 });
  imgTxt(ctx, 'BWD', W - P - 220, y, { size: 22, weight: 700, color: muted, align: 'right' });
  imgTxt(ctx, 'OPP', W - P, y, { size: 22, weight: 700, color: muted, align: 'right' });
  y += 30;
  rows.forEach(([label, a, b]) => {
    y += 62;
    imgTxt(ctx, label, P, y, { size: 32, weight: 600 });
    imgTxt(ctx, a, W - P - 220, y, { size: 36, weight: 800, align: 'right' });
    imgTxt(ctx, b, W - P, y, { size: 36, weight: 800, align: 'right', color: muted });
    ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(P, y + 18, W - P * 2, 2);
  });
  y += 80;
  imgTxt(ctx, 'TOP SCORERS', P, y, { size: 22, weight: 800, color: gold, ls: 3 });
  tops.slice(0, 3).forEach(x => {
    y += 52;
    imgTxt(ctx, x.p.name, P, y, { size: 32, weight: 700 });
    imgTxt(ctx, `${f1(x.S.t.pts / x.S.gp)} ppg · ${f1(x.S.t.reb / x.S.gp)} rpg · ${f1(x.S.t.ast / x.S.gp)} apg`, W - P, y, { size: 28, weight: 600, color: muted, align: 'right' });
  });
  imgTxt(ctx, 'XOVR', W / 2, H - 22, { size: 20, weight: 800, color: 'rgba(255,255,255,0.35)', align: 'center', ls: 6 });
  return toPng(cv);
}

async function drawSeasonPlayerCard(C, name, num, S, summary, info) {
  const W = 1080, H = 1350, P = 64;
  const { cv, ctx } = imgCanvas(C, W, H);
  const gold = C.gold || '#c8a84b', muted = C.muted || '#9db3d4';
  const g = S.gp || 1;
  imgTxt(ctx, (info.teamTitle || '').toUpperCase(), P, 92, { size: 26, weight: 800, color: gold, ls: 3 });
  imgTxt(ctx, name, P, 172, { size: 64, weight: 800 });
  imgTxt(ctx, `#${num || '–'}  ·  Season  ·  ${S.gp} game${S.gp === 1 ? '' : 's'}`, P, 222, { size: 30, weight: 500, color: muted });
  imgTxt(ctx, f1(S.t.pts / g), W / 2, 450, { size: 250, weight: 800, align: 'center', ls: -8 });
  imgTxt(ctx, 'POINTS PER GAME', W / 2, 500, { size: 28, weight: 800, align: 'center', color: gold, ls: 5 });
  const tiles = [
    ['RPG', f1(S.t.reb / g)], ['APG', f1(S.t.ast / g)], ['SPG', f1(S.t.stl / g)], ['BPG', f1(S.t.blk / g)],
    ['FG%', pctS(S.t.fgm, S.t.fga)], ['3P%', pctS(S.t.tpm, S.t.tpa)], ['FT%', pctS(S.t.ftm, S.t.fta)], ['MPG', fmtMin(S.t.min / g)],
  ];
  const cols = 4, gap = 16, tw = (W - P * 2 - gap * (cols - 1)) / cols;
  tiles.forEach(([lab, val], i) => {
    const x = P + (i % cols) * (tw + gap), y = 550 + Math.floor(i / cols) * 128;
    ctx.fillStyle = 'rgba(255,255,255,0.07)'; imgRR(ctx, x, y, tw, 108, 22); ctx.fill();
    imgTxt(ctx, lab, x + tw / 2, y + 34, { size: 22, weight: 700, color: muted, align: 'center', ls: 1 });
    imgTxt(ctx, val, x + tw / 2, y + 84, { size: 42, weight: 800, align: 'center' });
  });
  // points by game
  const lg = S.log.slice(-12);
  if (lg.length) {
    const top = 850, hmax = 150, mx = Math.max(...lg.map(x => x.l.t.pts), 1);
    imgTxt(ctx, 'POINTS BY GAME', P, top, { size: 22, weight: 800, color: gold, ls: 3 });
    const bw = (W - P * 2) / lg.length;
    lg.forEach((x, i) => {
      const h = Math.max((x.l.t.pts / mx) * hmax, 4);
      ctx.fillStyle = x.R.ourScore > x.R.theirScore ? '#4ade80' : gold;
      imgRR(ctx, P + i * bw + bw * 0.18, top + 30 + (hmax - h), bw * 0.64, h, 6); ctx.fill();
      imgTxt(ctx, x.l.t.pts, P + i * bw + bw / 2, top + 30 + hmax - h - 8, { size: 20, weight: 700, align: 'center' });
    });
  }
  const lines = imgWrap(ctx, summary, W - P * 2, 30, 500).slice(0, 5);
  lines.forEach((ln, i) => imgTxt(ctx, ln, P, 1100 + i * 44, { size: 30, weight: 500, color: '#e6edf7' }));
  imgTxt(ctx, 'XOVR', W / 2, H - 22, { size: 20, weight: 800, color: 'rgba(255,255,255,0.35)', align: 'center', ls: 6 });
  return toPng(cv);
}

export function SeasonReportScreen({ team, games, players, onBack, onOpenGame }) {
  const { colors: C, teamName, logo, court, lane } = useTheme();
  const [tab, setTab] = useState('report');
  const [metric, setMetric] = useState('margin');
  const [boxMode, setBoxMode] = useState('avg');
  const [sSide, setSSide] = useState('team');
  const [sCat, setSCat] = useState('offense');
  const [shotSide, setShotSide] = useState('us');
  const [playerSel, setPlayerSel] = useState(null);
  const [imgModal, setImgModal] = useState(null);
  const [pdfJob, setPdfJob] = useState(null);
  const printRef = useRef(null);
  const [pdfFile, setPdfFile] = useState(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const BWD = 'BWD';

  const fin = useMemo(() => (games || []).filter(g => g.is_final && g.player_stats)
    .sort((a, b) => String(a.meta?.date || a.created_at || '').localeCompare(String(b.meta?.date || b.created_at || ''))), [games]);
  const RS = useMemo(() => fin.map(g => buildReport(g, players, null, g.opponents?.name)), [fin, players]);
  const n = RS.length;
  const A = useMemo(() => (n ? seasonTeamAgg(RS) : null), [RS]);
  const pl = useMemo(() => players.map(p => ({ p, S: seasonPlayerAgg(RS, p.id) })).filter(x => x.S.gp > 0)
    .sort((a, b) => b.S.t.pts / b.S.gp - a.S.t.pts / a.S.gp), [RS, players]);

  const surface = 'rgba(255,255,255,0.045)', hair = 'rgba(255,255,255,0.08)', muted = C.muted;
  const green = '#4ade80', red = '#f87171';
  const Label = ({ children, style }) => <div style={{ fontSize: 11, color: muted, fontWeight: 600, letterSpacing: 0.3, ...style }}>{children}</div>;
  const Card = ({ children, style }) => <div style={{ background: surface, border: `1px solid ${hair}`, borderRadius: 16, padding: 14, ...style }}>{children}</div>;
  const Title = ({ children, right, style }) => (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '26px 0 10px', ...style }}>
      <div style={{ fontSize: 15, fontWeight: 800, color: C.text }}>{children}</div>{right}
    </div>
  );
  const Seg = ({ value, onChange, options, small }) => (
    <div style={{ display: 'flex', gap: 2, padding: 3, background: 'rgba(255,255,255,0.06)', borderRadius: 12 }}>
      {options.map(([k, l]) => (
        <button key={k} onClick={() => onChange(k)} style={{ flex: 1, padding: small ? '5px 10px' : '8px 4px', border: 'none', borderRadius: 9, fontSize: small ? 11 : 12, fontWeight: value === k ? 700 : 500, background: value === k ? 'rgba(255,255,255,0.14)' : 'transparent', color: value === k ? C.gold : muted, cursor: 'pointer', boxShadow: 'none', whiteSpace: 'nowrap' }}>{l}</button>
      ))}
    </div>
  );
  const Avatar = ({ name, size = 26 }) => (
    <div style={{ width: size, height: size, borderRadius: '50%', background: 'rgba(255,255,255,0.09)', color: muted, fontSize: size * 0.38, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{initials(name)}</div>
  );
  const Bar = ({ value, max, color }) => (
    <div style={{ flex: 1, height: 8, borderRadius: 4, background: 'rgba(255,255,255,0.07)', overflow: 'hidden' }}>
      <div style={{ width: `${max ? Math.min(100, (value / max) * 100) : 0}%`, height: '100%', background: color || C.gold, borderRadius: 4 }} />
    </div>
  );
  const Big = ({ label, value, sub }) => (
    <div style={{ flex: 1, minWidth: 120 }}>
      <Label>{label}</Label>
      <div style={{ fontSize: 28, fontWeight: 800, marginTop: 2, letterSpacing: -0.5 }}>{value}</div>
      {sub && <div style={{ fontSize: 11, color: muted, marginTop: 1 }}>{sub}</div>}
    </div>
  );
  const Empty = () => <Card><div style={{ color: muted, fontSize: 13 }}>No finished games with stats yet.</div></Card>;

  const header = n ? (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '4px 0 14px' }}>
      <div>
        <div style={{ fontSize: 17, fontWeight: 800 }}>Season report</div>
        <div style={{ fontSize: 12, color: muted, marginTop: 2 }}>{n} game{n === 1 ? '' : 's'} · <span style={{ color: C.text, fontWeight: 700 }}>{A.wins}-{A.losses}</span></div>
      </div>
      <div style={{ textAlign: 'right' }}>
        <div style={{ fontSize: 26, fontWeight: 800, color: A.ourPts >= A.theirPts ? green : red, letterSpacing: -0.5 }}>{(A.ourPts - A.theirPts) / n > 0 ? '+' : ''}{f1((A.ourPts - A.theirPts) / n)}</div>
        <div style={{ fontSize: 10, color: muted }}>avg margin</div>
      </div>
    </div>
  ) : null;

  // ============ TEAM REPORT TAB ============
  const avgMargin = n ? (A.ourPts - A.theirPts) / n : 0;
  const pg = (v) => (n ? v / n : 0);
  const summary = n ? [
    `We are ${A.wins}-${A.losses} and ${avgMargin >= 0 ? 'outscore opponents' : 'have been outscored'} by ${Math.abs(avgMargin).toFixed(1)} points a game on average.`,
    `We score ${f1(pg(A.ourPts))} and allow ${f1(pg(A.theirPts))}, shooting ${Math.round(pctN(A.us.fgm, A.us.fga))}% to their ${Math.round(pctN(A.op.fgm, A.op.fga))}%.`,
    A.last5.length >= 3 ? `Last ${A.last5.length}: ${A.last5.join(' ')}.` : '',
    A.best && A.best.ourScore > A.best.theirScore ? `Best result: a ${A.best.ourScore - A.best.theirScore} point win over ${A.best.oppName}.` : '',
  ].filter(Boolean).join(' ') : '';

  const compRows = n ? [
    ['Points', f1(pg(A.ourPts)), f1(pg(A.theirPts)), pg(A.ourPts), pg(A.theirPts), false],
    ['Field goal %', Math.round(pctN(A.us.fgm, A.us.fga)) + '%', Math.round(pctN(A.op.fgm, A.op.fga)) + '%', pctN(A.us.fgm, A.us.fga), pctN(A.op.fgm, A.op.fga), false],
    ['Rebounds', f1(pg(A.us.reb)), f1(pg(A.op.reb)), A.us.reb, A.op.reb, false],
    ['Offensive rebounds', f1(pg(A.us.oreb)), f1(pg(A.op.oreb)), A.us.oreb, A.op.oreb, false],
    ['Assists', f1(pg(A.us.ast)), f1(pg(A.op.ast)), A.us.ast, A.op.ast, false],
    ['Steals', f1(pg(A.us.stl)), f1(pg(A.op.stl)), A.us.stl, A.op.stl, false],
    ['Turnovers', f1(pg(A.us.to)), f1(pg(A.op.to)), A.us.to, A.op.to, true],
  ] : [];

  const metricVal = (R) => {
    if (metric === 'margin') return R.ourScore - R.theirScore;
    if (metric === 'points') return R.ourScore;
    if (metric === 'fg') return Math.round(pctN(R.us.fgm, R.us.fga));
    return R.us.to;
  };
  const vals = RS.map(metricVal);
  const maxAbs = Math.max(...vals.map(v => Math.abs(v)), 1);
  const barColor = (v) => (metric === 'margin' ? (v >= 0 ? green : red) : metric === 'turnovers' ? red : C.gold);
  const chartH = 120;
  const results = (
    <div style={{ overflowX: 'auto', paddingBottom: 4 }}>
      <div style={{ display: 'flex', gap: 10, minWidth: Math.max(RS.length * 62, 280), alignItems: 'stretch' }}>
        {RS.map((R, i) => {
          const v = vals[i];
          const h = (Math.abs(v) / maxAbs) * (chartH / 2 - 14);
          const signed = metric === 'margin';
          const hh = Math.max((Math.abs(v) / maxAbs) * (chartH - 30), 3);
          return (
            <div key={i} style={{ flex: 1, minWidth: 52, textAlign: 'center' }}>
              <div style={{ height: chartH, position: 'relative' }}>
                {signed ? (<>
                  <div style={{ position: 'absolute', left: 0, right: 0, top: chartH / 2, height: 1, background: hair }} />
                  <div style={{ position: 'absolute', left: '22%', right: '22%', borderRadius: 4, background: barColor(v), height: Math.max(h, 3), ...(v >= 0 ? { bottom: chartH / 2 } : { top: chartH / 2 }) }} />
                  <div style={{ position: 'absolute', left: 0, right: 0, fontSize: 10, fontWeight: 700, color: barColor(v), ...(v >= 0 ? { bottom: chartH / 2 + h + 4 } : { top: chartH / 2 + h + 4 }) }}>{v > 0 ? '+' : ''}{v}</div>
                </>) : (<>
                  <div style={{ position: 'absolute', left: '22%', right: '22%', bottom: 14, borderRadius: 4, background: barColor(v), height: hh }} />
                  <div style={{ position: 'absolute', left: 0, right: 0, bottom: 14 + hh + 3, fontSize: 10, fontWeight: 700, color: C.text }}>{v}{metric === 'fg' ? '%' : ''}</div>
                </>)}
              </div>
              <div style={{ fontSize: 10, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{(R.oppName || '').split(' ')[0]}</div>
              <div style={{ fontSize: 9, color: muted }}>{R.ourScore}–{R.theirScore}</div>
            </div>
          );
        })}
      </div>
    </div>
  );

  const qNote = (q) => {
    const d = (q.us - q.opp) / q.g;
    if (Math.abs(d) < 0.5) return 'Dead even on average.';
    return d > 0 ? `We win this one by ${f1(d)} on average.` : `We lose this one by ${f1(-d)} on average.`;
  };
  const nameOfId = {}; players.forEach(p => { nameOfId[p.id] = p; });

  const reportTab = !n ? <Empty /> : (
    <div>
      <div style={{ fontSize: 15, lineHeight: 1.55, marginBottom: 6 }}>{summary}</div>
      <Title>Us and opponents, per game</Title>
      <Card style={{ padding: '6px 14px 14px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 10 }}><Label>{BWD}</Label><Label>OPPONENTS</Label></div>
        {compRows.map(([label, a, b, av, bv, low]) => {
          const mx = Math.max(av, bv, 1);
          const aBetter = low ? av < bv : av > bv, bBetter = low ? bv < av : bv > av;
          return (
            <div key={label} style={{ marginTop: 12 }}>
              <div style={{ textAlign: 'center', fontSize: 12, color: muted, marginBottom: 4 }}>{label}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ width: 44, textAlign: 'right', fontSize: 17, fontWeight: 800, color: aBetter ? C.text : muted }}>{a}</div>
                <div style={{ flex: 1, display: 'flex', gap: 3 }}>
                  <div style={{ flex: 1, height: 8, borderRadius: 4, background: 'rgba(255,255,255,0.07)', display: 'flex', justifyContent: 'flex-end', overflow: 'hidden' }}><div style={{ width: `${(av / mx) * 100}%`, background: aBetter ? C.gold : '#6b7280', borderRadius: 4 }} /></div>
                  <div style={{ flex: 1, height: 8, borderRadius: 4, background: 'rgba(255,255,255,0.07)', overflow: 'hidden' }}><div style={{ width: `${(bv / mx) * 100}%`, background: bBetter ? '#4f7cd9' : '#6b7280', borderRadius: 4 }} /></div>
                </div>
                <div style={{ width: 44, fontSize: 17, fontWeight: 800, color: bBetter ? C.text : muted }}>{b}</div>
              </div>
            </div>
          );
        })}
      </Card>

      <Title right={<div style={{ width: 230 }}><Seg small value={metric} onChange={setMetric} options={[['margin', 'Margin'], ['points', 'Points'], ['fg', 'FG %'], ['turnovers', 'TO']]} /></div>}>Results</Title>
      <Card>{results}</Card>

      <Title>Quarter by quarter, average</Title>
      {A.quarters.length === 0 ? <Card><div style={{ color: muted, fontSize: 13 }}>Quarter scoring needs saved play logs.</div></Card> : (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          {A.quarters.map(q => {
            const us = q.us / q.g, op = q.opp / q.g, tot = Math.max(us + op, 1);
            return (
              <Card key={q.label}>
                <Label>{q.label}</Label>
                <div style={{ fontSize: 22, fontWeight: 800, margin: '4px 0 8px' }}>{f1(us)}<span style={{ color: muted, fontWeight: 500 }}> – </span>{f1(op)}</div>
                <div style={{ display: 'flex', height: 5, borderRadius: 3, overflow: 'hidden', background: 'rgba(255,255,255,0.08)' }}><div style={{ width: `${(us / tot) * 100}%`, background: us >= op ? C.gold : '#6b7280' }} /></div>
                <div style={{ fontSize: 11, color: muted, marginTop: 8, lineHeight: 1.4 }}>{qNote(q)}</div>
              </Card>
            );
          })}
        </div>
      )}

      <Title>Top performers</Title>
      <Card style={{ padding: '4px 14px' }}>
        {pl.slice(0, 5).map((x, i) => (
          <div key={x.p.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderTop: i ? `1px solid ${hair}` : 'none' }}>
            <div style={{ width: 16, color: muted, fontSize: 12, fontWeight: 700 }}>{i + 1}</div>
            <Avatar name={x.p.name} />
            <div style={{ flex: 1, fontWeight: 600 }}>{x.p.name}</div>
            <div style={{ fontSize: 12, color: muted }}>{f1(x.S.t.reb / x.S.gp)} reb · {f1(x.S.t.ast / x.S.gp)} ast</div>
            <div style={{ fontWeight: 800, width: 54, textAlign: 'right' }}>{f1(x.S.t.pts / x.S.gp)}<span style={{ color: muted, fontSize: 11, fontWeight: 500 }}> ppg</span></div>
          </div>
        ))}
      </Card>

      {A.lineups.length > 0 && (<>
        <Title right={<Label>by plus/minus</Label>}>Best lineups</Title>
        <Card style={{ padding: '4px 14px' }}>
          {A.lineups.slice(0, 4).map((l, i) => (
            <div key={i} style={{ padding: '10px 0', borderTop: i ? `1px solid ${hair}` : 'none' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ display: 'flex', gap: 4 }}>{l.ids.map(id => <Avatar key={id} name={nameOfId[id]?.name} size={24} />)}</div>
                <div style={{ fontWeight: 800, color: l.net > 0 ? green : l.net < 0 ? red : muted }}>{l.net > 0 ? '+' : ''}{l.net}</div>
              </div>
              <div style={{ fontSize: 11, color: muted, marginTop: 6 }}>{l.ids.map(id => shortName(nameOfId[id]?.name)).join(', ')} · scored {l.f}, allowed {l.a}</div>
            </div>
          ))}
        </Card>
      </>)}

      <div style={{ marginTop: 26 }}><ShotMapToggle usName={BWD} oppName="Opponents" us={RS.flatMap(R => R.shotLog.filter(s => s.playerId !== 'OPP' && typeof s.x === 'number'))} opp={RS.flatMap(R => R.shotLog.filter(s => s.playerId === 'OPP' && typeof s.x === 'number'))} /></div>

      <Title>Games</Title>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {[...RS].reverse().map((R, i) => {
          const g = fin[fin.length - 1 - i];
          const won = R.ourScore > R.theirScore;
          const d = g.meta?.date ? new Date(g.meta.date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
          return (
            <button key={g.id} onClick={() => onOpenGame && onOpenGame(g)} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', background: surface, border: `1px solid ${hair}`, borderRadius: 16, color: C.text, cursor: 'pointer', textAlign: 'left', boxShadow: 'none' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 11, color: muted }}>{d}</div>
                <div style={{ fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>vs {R.oppName}</div>
              </div>
              <div style={{ fontSize: 11, fontWeight: 800, color: won ? green : red }}>{R.ourScore === R.theirScore ? 'T' : won ? 'W' : 'L'}</div>
              <div style={{ fontSize: 18, fontWeight: 800, minWidth: 64, textAlign: 'right' }}>{R.ourScore}<span style={{ color: muted, fontWeight: 500 }}>–</span>{R.theirScore}</div>
            </button>
          );
        })}
      </div>
    </div>
  );

  // ============ BOX SCORE TAB ============
  const th = { padding: '8px 10px', fontSize: 10, color: muted, fontWeight: 600, textAlign: 'center', whiteSpace: 'nowrap', letterSpacing: 0.4 };
  const td = { padding: '10px 10px', fontSize: 13, textAlign: 'center', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' };
  const stickyCell = { position: 'sticky', left: 0, background: '#14172a', zIndex: 1 };
  const avg = boxMode === 'avg';
  const val = (S, k) => (avg ? f1(S.t[k] / S.gp) : S.t[k]);
  const BCOLS = [
    ['GP', (S) => S.gp, null],
    ['MIN', (S) => (avg ? fmtMin(S.t.min / S.gp) : fmtMin(S.t.min)), null],
    ['PTS', (S) => val(S, 'pts'), (S) => S.t.pts / S.gp],
    ['FG', (S) => (avg ? `${f1(S.t.fgm / S.gp)}-${f1(S.t.fga / S.gp)}` : `${S.t.fgm}-${S.t.fga}`), null],
    ['FG%', (S) => pctS(S.t.fgm, S.t.fga), null],
    ['3P%', (S) => pctS(S.t.tpm, S.t.tpa), null],
    ['FT%', (S) => pctS(S.t.ftm, S.t.fta), null],
    ['REB', (S) => val(S, 'reb'), (S) => S.t.reb / S.gp],
    ['AST', (S) => val(S, 'ast'), (S) => S.t.ast / S.gp],
    ['STL', (S) => val(S, 'stl'), (S) => S.t.stl / S.gp],
    ['BLK', (S) => val(S, 'blk'), (S) => S.t.blk / S.gp],
    ['TO', (S) => val(S, 'to'), null],
    ['PF', (S) => val(S, 'pf'), null],
    ['EFF', (S) => (avg ? f1(S.t.eff / S.gp) : S.t.eff), (S) => S.t.eff / S.gp],
    ['PER', (S) => (S.t.min > 0 ? (S.t.eff / (S.t.min / 60)).toFixed(1) : '—'), null],
  ];
  const teamS = n ? { gp: n, t: { pts: A.ourPts, fgm: A.us.fgm, fga: A.us.fga, tpm: A.us.tpm, tpa: A.us.tpa, ftm: A.us.ftm, fta: A.us.fta, reb: A.us.reb, ast: A.us.ast, stl: A.us.stl, blk: A.us.blk, to: A.us.to, pf: A.us.pf, min: 0, eff: pl.reduce((a, x) => a + x.S.t.eff, 0) } } : null;
  const oppS = n ? { gp: n, t: { pts: A.theirPts, fgm: A.op.fgm, fga: A.op.fga, tpm: A.op.tpm, tpa: A.op.tpa, ftm: A.op.ftm, fta: A.op.fta, reb: A.op.reb, ast: A.op.ast, stl: A.op.stl, blk: A.op.blk, to: A.op.to, pf: A.op.pf, min: 0, eff: 0 } } : null;
  const boxTab = !n ? <Empty /> : (
    <div>
      <Seg value={boxMode} onChange={setBoxMode} options={[['avg', 'Per game'], ['tot', 'Season totals']]} />
      <div style={{ fontSize: 11, color: muted, margin: '8px 2px' }}>Swipe sideways for more columns.</div>
      <div style={{ overflowX: 'auto', border: `1px solid ${hair}`, borderRadius: 16, background: surface }}>
        <table style={{ borderCollapse: 'collapse', minWidth: 800, width: '100%' }}>
          <thead><tr>
            <th style={{ ...th, ...stickyCell, textAlign: 'left', paddingLeft: 14, minWidth: 130 }}>PLAYER</th>
            {BCOLS.map(c => <th key={c[0]} style={th}>{c[0]}</th>)}
          </tr></thead>
          <tbody>
            {pl.map(x => (
              <tr key={x.p.id} style={{ borderTop: `1px solid ${hair}` }}>
                <td style={{ ...td, ...stickyCell, textAlign: 'left', paddingLeft: 14, fontWeight: 600 }}>{shortName(x.p.name)}</td>
                {BCOLS.map(c => {
                  const best = c[2] ? Math.max(...pl.map(y => c[2](y.S))) : null;
                  const lead = best != null && best > 0 && c[2](x.S) === best;
                  return <td key={c[0]} style={{ ...td, background: lead ? 'rgba(74,222,128,0.16)' : 'transparent', color: lead ? green : C.text, fontWeight: lead ? 800 : 500 }}>{c[1](x.S)}</td>;
                })}
              </tr>
            ))}
            {[['TEAM', teamS], ['OPP', oppS]].map(([lab, S]) => (
              <tr key={lab} style={{ borderTop: `1px solid ${hair}`, background: 'rgba(255,255,255,0.04)' }}>
                <td style={{ ...td, ...stickyCell, textAlign: 'left', paddingLeft: 14, fontWeight: 800, background: '#1a1d31' }}>{lab}</td>
                {BCOLS.map(c => <td key={c[0]} style={{ ...td, fontWeight: 800 }}>{c[0] === 'MIN' || c[0] === 'PER' || (lab === 'OPP' && c[0] === 'EFF') ? '' : c[1](S)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );

  // ============ INSIGHTS TAB ============
  const per100 = (pts, poss) => (poss > 0 ? ((pts / poss) * 100).toFixed(1) : '–');
  const ffx = (t, o) => ({
    efg: t.fga ? (((t.fgm + 0.5 * t.tpm) / t.fga) * 100).toFixed(1) + '%' : '–',
    to: (t.fga + 0.44 * t.fta + t.to) > 0 ? ((t.to / (t.fga + 0.44 * t.fta + t.to)) * 100).toFixed(1) + '%' : '–',
    orb: (t.oreb + o.dreb) > 0 ? ((t.oreb / (t.oreb + o.dreb)) * 100).toFixed(1) + '%' : '–',
    ftr: t.fga ? ((t.ftm / t.fga) * 100).toFixed(1) + '%' : '–',
  });
  const Row2 = ({ label, a, b, sub }) => (
    <div style={{ display: 'flex', alignItems: 'center', padding: '9px 0', borderTop: `1px solid ${hair}` }}>
      <div style={{ flex: 1, fontSize: 13 }}>{label}{sub && <span style={{ color: muted, fontSize: 11 }}>  {sub}</span>}</div>
      <div style={{ width: 62, textAlign: 'right', fontWeight: 700 }}>{a}</div>
      <div style={{ width: 62, textAlign: 'right', color: muted }}>{b == null ? '' : b}</div>
    </div>
  );
  const HeadRow = ({ a, b }) => (
    <div style={{ display: 'flex', marginBottom: 2 }}>
      <div style={{ flex: 1 }} />
      <div style={{ width: 62, textAlign: 'right', fontSize: 10, color: muted, fontWeight: 600 }}>{a}</div>
      <div style={{ width: 62, textAlign: 'right', fontSize: 10, color: muted, fontWeight: 600 }}>{b}</div>
    </div>
  );
  const avgSide = (side) => {
    const o = {};
    NUM_KEYS.forEach(k => { o[k] = r1((A[side][k]) / n); });
    return o;
  };
  const INS = n ? buildInsights({ us: avgSide('us'), op: avgSide('op'), oppName: 'opponents', hasLog: false, periodsList: [], qs: {}, lines: [], pto: null, pLabel: (q) => 'Q' + q }) : { cards: [] };
  const seasonNotes = [];
  if (n) {
    const wq = [...A.quarters].sort((a, b) => (a.us - a.opp) / a.g - (b.us - b.opp) / b.g)[0];
    if (wq && (wq.us - wq.opp) / wq.g < -1) seasonNotes.push({ title: `${wq.label} is our weakest quarter`, text: `We are outscored by ${f1((wq.opp - wq.us) / wq.g)} on average in ${wq.label}. That is the stretch to work on in practice and with substitution patterns.` });
    if ((A.us.fta - A.us.ftm) / n >= 3) seasonNotes.push({ title: 'Free throws are costing points', text: `We miss ${f1((A.us.fta - A.us.ftm) / n)} free throws a game, shooting ${Math.round(pctN(A.us.ftm, A.us.fta))}% at the line.` });
    if ((A.us.to - A.op.to) / n >= 3) seasonNotes.push({ title: 'Turnovers are the biggest swing', text: `We commit ${f1(A.us.to / n)} a game to their ${f1(A.op.to / n)}.${A.loggedN ? ` They score ${f1(A.ptoOp / A.loggedN)} points a game off our turnovers.` : ''}` });
    pl.filter(x => x.S.t.pf / x.S.gp >= 3).slice(0, 2).forEach(x => seasonNotes.push({ title: `Foul trouble: ${x.p.name}`, text: `Averaging ${f1(x.S.t.pf / x.S.gp)} fouls a game. Limiting early fouls keeps them available late.` }));
    if (pl[0] && A.ourPts > 0 && (pl[0].S.t.pts / A.ourPts) >= 0.35) seasonNotes.push({ title: `Scoring leans on ${pl[0].p.name}`, text: `${Math.round((pl[0].S.t.pts / A.ourPts) * 100)}% of our points come from one player. Finding a second option takes pressure off.` });
  }
  const insightsTab = !n ? <Empty /> : (
    <div>
      <Card>
        <div style={{ fontSize: 15, lineHeight: 1.55 }}>{summary}</div>
        <Label style={{ marginTop: 10 }}>Summarised from {n} games, shown as per-game averages</Label>
      </Card>
      <Title>Efficiency per 100 possessions</Title>
      <Card>
        <Row2 label="Offensive rating" a={per100(A.ourPts, A.possUs)} />
        <Row2 label="Defensive rating" a={per100(A.theirPts, A.possOp)} />
        <Row2 label="Pace" a={`${Math.round((A.possUs + A.possOp) / 2 / n)} poss`} />
      </Card>
      <Title>Four factors</Title>
      <Card>
        <HeadRow a={BWD} b="OPP" />
        <Row2 label="Effective FG%" a={ffx(A.us, A.op).efg} b={ffx(A.op, A.us).efg} />
        <Row2 label="Turnover rate" a={ffx(A.us, A.op).to} b={ffx(A.op, A.us).to} />
        <Row2 label="Off. rebound rate" a={ffx(A.us, A.op).orb} b={ffx(A.op, A.us).orb} />
        <Row2 label="Free throw rate" a={ffx(A.us, A.op).ftr} b={ffx(A.op, A.us).ftr} />
      </Card>
      <Title>Shot diet, points per shot</Title>
      {ZONES.every(z => A.zUs[z].a === 0) ? <Card><div style={{ color: muted, fontSize: 13 }}>Shot locations were not tagged.</div></Card> : (
        <Card>
          <HeadRow a="PPS" b="MADE" />
          {ZONES.map(z => {
            const s = A.zUs[z]; const pts = s.m * (z === 'Corner three' || z === 'Above the break' ? 3 : 2);
            return <Row2 key={z} label={z} sub={`${s.a} shots`} a={s.a ? (pts / s.a).toFixed(2) : '–'} b={`${s.m}/${s.a}`} />;
          })}
        </Card>
      )}
      {A.loggedN > 0 && (<>
        <Title>Swing stats, per game</Title>
        <Card>
          <HeadRow a={BWD} b="OPP" />
          <Row2 label="Points off turnovers" a={f1(A.ptoUs / A.loggedN)} b={f1(A.ptoOp / A.loggedN)} />
          <Row2 label="Second chance points" a={f1(A.scUs / A.loggedN)} b={f1(A.scOp / A.loggedN)} />
        </Card>
      </>)}
      <Title>What stood out</Title>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {INS.cards.map(c => (
          <div key={c.title} style={{ paddingBottom: 14, borderBottom: `1px solid ${hair}` }}>
            <div style={{ fontSize: 14, fontWeight: 800 }}>{c.title} <span style={{ color: RATING_COLOR[c.rating], fontWeight: 700, fontSize: 13, marginLeft: 6 }}>{c.rating}</span></div>
            <div style={{ fontSize: 13, color: muted, lineHeight: 1.55, marginTop: 4 }}>{c.text}</div>
          </div>
        ))}
      </div>
      {seasonNotes.length > 0 && <Title>Coaching points</Title>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {seasonNotes.slice(0, 5).map(x => <div key={x.title}><div style={{ fontSize: 14, fontWeight: 800 }}>{x.title}</div><div style={{ fontSize: 13, color: muted, lineHeight: 1.55, marginTop: 4 }}>{x.text}</div></div>)}
      </div>
    </div>
  );

  // ============ STATS TAB ============
  const rowsBy = (fn) => pl.map(x => ({ id: x.p.id, name: x.p.name, v: fn(x.S) })).sort((a, b) => b.v - a.v);
  const barRows = (rows, fmt) => {
    const mx = Math.max(...rows.map(r => r.v), 0.01);
    return rows.filter(r => r.v > 0).map(r => (
      <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 0' }}>
        <Avatar name={r.name} />
        <div style={{ width: 96, fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{shortName(r.name)}</div>
        <Bar value={r.v} max={mx} />
        <div style={{ width: 44, textAlign: 'right', fontWeight: 800 }}>{fmt ? fmt(r.v) : f1(r.v)}</div>
      </div>
    ));
  };
  const allShots = (isOpp) => RS.flatMap(R => R.shotLog.filter(s => (s.playerId === 'OPP') === isOpp && typeof s.x === 'number'));
  const zoneCard = (zs, isOpp) => (
    <Card style={{ marginTop: 10, padding: '4px 14px' }}>
      {ZONES.map((z, i) => {
        const s = zs[z]; const mx = Math.max(...ZONES.map(k => zs[k].a), 1);
        return (
          <div key={z} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderTop: i ? `1px solid ${hair}` : 'none' }}>
            <div style={{ width: 106, fontSize: 13 }}>{z}</div>
            <Bar value={s.a} max={mx} color={isOpp ? '#4f7cd9' : C.gold} />
            <div style={{ width: 76, textAlign: 'right', fontSize: 12 }}><b>{s.m}/{s.a}</b> <span style={{ color: muted }}>{pctS(s.m, s.a)}</span></div>
          </div>
        );
      })}
    </Card>
  );
  let statsBody = null;
  if (n) {
    if (sSide === 'team' && sCat === 'offense') {
      statsBody = (<div>
        <Title style={{ marginTop: 18 }}>Points per game</Title><Card>{barRows(rowsBy(S => S.t.pts / S.gp))}</Card>
        <Title>Assists per game</Title><Card>{barRows(rowsBy(S => S.t.ast / S.gp))}</Card>
        <Title>Shooting</Title>
        <Card><div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
          <Big label="Field goals" value={pctS(A.us.fgm, A.us.fga)} sub={`${f1(A.us.fgm / n)} of ${f1(A.us.fga / n)} a game`} />
          <Big label="Threes" value={pctS(A.us.tpm, A.us.tpa)} sub={`${f1(A.us.tpm / n)} of ${f1(A.us.tpa / n)}`} />
          <Big label="Free throws" value={pctS(A.us.ftm, A.us.fta)} sub={`${f1(A.us.ftm / n)} of ${f1(A.us.fta / n)}`} />
        </div></Card>
        <Title right={<div style={{ width: 150 }}><Seg small value={shotSide} onChange={setShotSide} options={[['us', BWD], ['opp', 'Opponents']]} /></div>}>Where they shot</Title>
        <ShotMap shots={allShots(shotSide === 'opp')} />
        {zoneCard(shotSide === 'opp' ? A.zOp : A.zUs, shotSide === 'opp')}
      </div>);
    } else if (sSide === 'team' && sCat === 'defense') {
      statsBody = (<div>
        <Card style={{ marginTop: 18 }}><div style={{ display: 'flex', flexWrap: 'wrap', gap: 18 }}>
          <Big label="Points allowed" value={f1(A.theirPts / n)} />
          <Big label="Opponent FG%" value={pctS(A.op.fgm, A.op.fga)} />
          <Big label="Def. rebounds" value={f1(A.us.dreb / n)} sub={`of ${f1(A.op.misses / n)} misses`} />
          <Big label="Steals" value={f1(A.us.stl / n)} sub={`OPP ${f1(A.op.stl / n)}`} />
          <Big label="Blocks" value={f1(A.us.blk / n)} sub={`OPP ${f1(A.op.blk / n)}`} />
        </div></Card>
        <Title>Defensive rebounds per game</Title><Card>{barRows(rowsBy(S => S.t.dreb / S.gp))}</Card>
        <Title>Steals per game</Title><Card>{barRows(rowsBy(S => S.t.stl / S.gp))}</Card>
        <Title>Blocks per game</Title><Card>{barRows(rowsBy(S => S.t.blk / S.gp))}</Card>
      </div>);
    } else if (sSide === 'team') {
      statsBody = (<div>
        <Card style={{ marginTop: 18 }}><div style={{ display: 'flex', flexWrap: 'wrap', gap: 18 }}>
          <Big label="Turnovers" value={f1(A.us.to / n)} sub={`OPP ${f1(A.op.to / n)}`} />
          <Big label="Fouls" value={f1(A.us.pf / n)} sub={`OPP ${f1(A.op.pf / n)}`} />
          <Big label="Free throws" value={pctS(A.us.ftm, A.us.fta)} sub={`${f1(A.us.ftm / n)} of ${f1(A.us.fta / n)}`} />
        </div></Card>
        <Title>Turnovers per game</Title><Card>{barRows(rowsBy(S => S.t.to / S.gp))}</Card>
        <Title>Fouls per game</Title><Card>{barRows(rowsBy(S => S.t.pf / S.gp))}</Card>
      </div>);
    } else {
      statsBody = (<div>
        <Card style={{ marginTop: 18 }}><div style={{ display: 'flex', flexWrap: 'wrap', gap: 18 }}>
          <Big label="Points" value={f1(A.theirPts / n)} />
          <Big label="Field goal %" value={pctS(A.op.fgm, A.op.fga)} />
          <Big label="Threes" value={pctS(A.op.tpm, A.op.tpa)} />
          <Big label="Rebounds" value={f1(A.op.reb / n)} />
          <Big label="Turnovers" value={f1(A.op.to / n)} />
          <Big label="Fouls" value={f1(A.op.pf / n)} />
        </div></Card>
        <Title>Where they shot</Title>
        <ShotMap shots={allShots(true)} />
        {zoneCard(A.zOp, true)}
      </div>);
    }
  }
  const statsTab = !n ? <Empty /> : (
    <div>
      <div style={{ display: 'flex', gap: 8 }}>
        <select value={sSide} onChange={e => setSSide(e.target.value)} style={{ flex: 1, padding: '9px 10px', background: 'rgba(255,255,255,0.07)', border: 'none', color: C.text, fontSize: 13, fontWeight: 600 }}>
          <option value="team">Team</option><option value="opp">Opposition</option>
        </select>
        {sSide === 'team' && (
          <select value={sCat} onChange={e => setSCat(e.target.value)} style={{ flex: 1, padding: '9px 10px', background: 'rgba(255,255,255,0.07)', border: 'none', color: C.text, fontSize: 13, fontWeight: 600 }}>
            <option value="offense">Offense</option><option value="defense">Defense</option><option value="turnovers">Turnovers & fouls</option>
          </select>
        )}
      </div>
      {statsBody}
    </div>
  );

  // ============ PLAYER TAB ============
  const selPl = playerSel || (pl[0] && pl[0].p.id);
  const PX = pl.find(x => x.p.id === selPl) || null;
  const PCARDS = PX ? seasonPlayerCards(PX.p.name, PX.S) : [];
  const PSUM = PX ? seasonPlayerSummary(PX.p.name, PX.S) : '';
  const playerTab = !n ? <Empty /> : (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '4px 0 12px' }}>
        {pl.map(x => (
          <button key={x.p.id} onClick={() => setPlayerSel(x.p.id)} style={{ padding: '6px 11px', borderRadius: 999, border: 'none', fontSize: 12, fontWeight: x.p.id === selPl ? 700 : 500, background: x.p.id === selPl ? 'rgba(255,255,255,0.15)' : 'rgba(255,255,255,0.06)', color: x.p.id === selPl ? C.gold : muted, cursor: 'pointer', boxShadow: 'none' }}>{shortName(x.p.name)}</button>
        ))}
      </div>
      {PX && (() => {
        const S = PX.S, g = S.gp;
        const mx = Math.max(...S.log.map(x => x.l.t.pts), 1);
        return (
          <div>
            <Card>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <Avatar name={PX.p.name} size={44} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 18, fontWeight: 800 }}>{PX.p.name}</div>
                  <div style={{ fontSize: 12, color: muted, marginTop: 2 }}>#{PX.p.number || '–'} · {g} game{g === 1 ? '' : 's'} · {fmtMin(S.t.min / g)} per game</div>
                </div>
                <div style={{ textAlign: 'right' }}><div style={{ fontSize: 38, fontWeight: 800, lineHeight: 1, letterSpacing: -1 }}>{f1(S.t.pts / g)}</div><div style={{ fontSize: 10, color: muted, marginTop: 2 }}>PPG</div></div>
              </div>
            </Card>
            <div style={{ fontSize: 15, lineHeight: 1.55, margin: '14px 0 0' }}>{PSUM}</div>
            <Title>Season line</Title>
            <Card><div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16 }}>
              {[['PPG', f1(S.t.pts / g)], ['RPG', f1(S.t.reb / g)], ['APG', f1(S.t.ast / g)], ['SPG', f1(S.t.stl / g)],
                ['BPG', f1(S.t.blk / g)], ['TO', f1(S.t.to / g)], ['PF', f1(S.t.pf / g)], ['MPG', fmtMin(S.t.min / g)],
                ['FG%', pctS(S.t.fgm, S.t.fga)], ['3P%', pctS(S.t.tpm, S.t.tpa)], ['FT%', pctS(S.t.ftm, S.t.fta)], ['TS%', S.ts ? S.ts.toFixed(0) + '%' : '–']].map(([a, b]) => (
                <div key={a}><Label>{a}</Label><div style={{ fontSize: 20, fontWeight: 800, marginTop: 2 }}>{b}</div></div>
              ))}
            </div></Card>
            <Title>Points by game</Title>
            <Card><div style={{ overflowX: 'auto' }}><div style={{ display: 'flex', gap: 8, minWidth: Math.max(S.log.length * 48, 260), alignItems: 'flex-end', height: 130 }}>
              {S.log.map((x, i) => {
                const h = Math.max((x.l.t.pts / mx) * 80, 3);
                return (
                  <div key={i} style={{ flex: 1, minWidth: 40, textAlign: 'center' }}>
                    <div style={{ fontSize: 10, fontWeight: 700, marginBottom: 2 }}>{x.l.t.pts}</div>
                    <div style={{ height: h, margin: '0 22%', borderRadius: 4, background: x.R.ourScore > x.R.theirScore ? green : C.gold }} />
                    <div style={{ fontSize: 9, color: muted, marginTop: 4, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{(x.R.oppName || '').split(' ')[0]}</div>
                  </div>
                );
              })}
            </div></div></Card>
            <Title>Game log</Title>
            <div style={{ overflowX: 'auto', border: `1px solid ${hair}`, borderRadius: 16, background: surface }}>
              <table style={{ borderCollapse: 'collapse', minWidth: 560, width: '100%' }}>
                <thead><tr>
                  <th style={{ ...th, ...stickyCell, textAlign: 'left', paddingLeft: 14, minWidth: 110 }}>OPPONENT</th>
                  {['', 'MIN', 'PTS', 'FG', 'REB', 'AST', 'STL', 'TO'].map((h, i) => <th key={i} style={th}>{h}</th>)}
                </tr></thead>
                <tbody>
                  {[...S.log].reverse().map((x, i) => {
                    const won = x.R.ourScore > x.R.theirScore;
                    return (
                      <tr key={i} style={{ borderTop: `1px solid ${hair}` }}>
                        <td style={{ ...td, ...stickyCell, textAlign: 'left', paddingLeft: 14, fontWeight: 600 }}>{(x.R.oppName || '').slice(0, 14)}</td>
                        <td style={{ ...td, color: won ? green : red, fontWeight: 800 }}>{won ? 'W' : 'L'}</td>
                        <td style={td}>{fmtMin(x.l.minSec)}</td>
                        <td style={{ ...td, fontWeight: 800 }}>{x.l.t.pts}</td>
                        <td style={td}>{x.l.t.fgm}-{x.l.t.fga}</td>
                        <td style={td}>{x.l.t.reb}</td>
                        <td style={td}>{x.l.t.ast}</td>
                        <td style={td}>{x.l.t.stl}</td>
                        <td style={td}>{x.l.t.to}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {S.shots.length > 0 && (<>
              <Title>Season shot chart</Title>
              <ShotMap shots={S.shots} />
              {zoneCard(S.zones, false)}
            </>)}
            <Title>What stood out</Title>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {PCARDS.map(c => (
                <div key={c.title} style={{ paddingBottom: 14, borderBottom: `1px solid ${hair}` }}>
                  <div style={{ fontSize: 14, fontWeight: 800 }}>{c.title} <span style={{ color: RATING_COLOR[c.rating], fontWeight: 700, fontSize: 13, marginLeft: 6 }}>{c.rating}</span></div>
                  <div style={{ fontSize: 13, color: muted, lineHeight: 1.55, marginTop: 4 }}>{c.text}</div>
                </div>
              ))}
            </div>
          </div>
        );
      })()}
    </div>
  );

  // ============ EXPORT ============
  const infoForExport = () => ({ teamTitle: `${teamName || BWD}${team?.name ? ' · ' + team.name : ''}` });
  const makeImage = async () => {
    if (!n) return;
    try {
      let blob, name;
      if (tab === 'player' && PX) {
        blob = await drawSeasonPlayerCard(C, PX.p.name, PX.p.number, PX.S, PSUM, infoForExport());
        name = `${PX.p.name.replace(/[^A-Za-z0-9 ]/g, '')} season.png`;
      } else {
        blob = await drawSeasonTeamCard(C, A, pl, infoForExport());
        name = 'BWD season report.png';
      }
      setImgModal({ url: URL.createObjectURL(blob), blob, name });
    } catch (e) { alert('Could not make the image. Try again.'); }
  };
  const shareImage = async () => {
    if (!imgModal) return;
    try {
      const file = new File([imgModal.blob], imgModal.name, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: imgModal.name });
      else { const a = document.createElement('a'); a.href = imgModal.url; a.download = imgModal.name; document.body.appendChild(a); a.click(); a.remove(); }
    } catch (e) { /* cancelled */ }
  };
  const exportPdf = () => {
    if (!n) return;
    setPdfJob(tab === 'player' ? 'player' : 'team');
  };
  useEffect(() => {
    if (!pdfJob) return undefined;
    const id = setTimeout(async () => {
      const node = printRef.current;
      if (!node) { setPdfJob(null); return; }
      const title = pdfJob === 'player' && PX ? PX.p.name + ' season' : 'Season report';
      const inner = node.innerHTML;
      setPdfBusy(true);
      try {
        const r = await reportHtmlToPdf(inner);
        setPdfFile({ blob: r.blob, url: URL.createObjectURL(r.blob), preview: URL.createObjectURL(r.preview), pages: r.pages, name: `${title.replace(/[^A-Za-z0-9 ]/g, '')}.pdf` });
      } catch (e) { printInPage(inner, title); }
      setPdfBusy(false); setPdfJob(null);
    }, 250);
    return () => clearTimeout(id);
  }, [pdfJob]);

  const pill = { background: 'rgba(255,255,255,0.07)', border: 'none', color: C.gold, borderRadius: 999, padding: '8px 14px', fontSize: 12, fontWeight: 700, cursor: 'pointer' };
  return (
    <div style={{ paddingBottom: 40 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <button onClick={onBack} style={{ ...pill, color: C.text, fontWeight: 600 }}>← Back</button>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button onClick={makeImage} style={pill}>Image</button>
          <button onClick={exportPdf} style={pill}>PDF</button>
          {logo && <img src={logo} alt="" style={{ width: 28, height: 28, borderRadius: 7, objectFit: 'cover' }} />}
        </div>
      </div>
      {header}
      <Seg value={tab} onChange={setTab} options={[['report', 'Report'], ['box', 'Box score'], ['insights', 'Insights'], ['stats', 'Stats'], ['player', 'Player']]} />
      <div style={{ marginTop: 14 }}>
        {tab === 'report' && reportTab}
        {tab === 'box' && boxTab}
        {tab === 'insights' && insightsTab}
        {tab === 'stats' && statsTab}
        {tab === 'player' && playerTab}
      </div>

      {pdfJob && n > 0 && (
        <div style={{ position: 'absolute', left: -99999, top: 0, width: 760 }}>
          <div ref={printRef}>
            <h1>{pdfJob === 'player' && PX ? PX.p.name + ' · season' : `${teamName || BWD} season report`}</h1>
            <div className="sub">{n} games · {A.wins}-{A.losses}</div>
            {pdfJob === 'player' ? playerTab : (<>
              <div className="sec">{reportTab}</div>
              <div className="sec">{insightsTab}</div>
              <div className="sec">{boxTab}</div>
            </>)}
          </div>
        </div>
      )}

      <PdfModal file={pdfFile} busy={pdfBusy} onClose={() => { if (pdfFile) { URL.revokeObjectURL(pdfFile.url); URL.revokeObjectURL(pdfFile.preview); } setPdfFile(null); }} />

      {imgModal && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,0,0,0.82)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 16, gap: 12 }}>
          <img src={imgModal.url} alt="Report" style={{ maxWidth: '100%', maxHeight: '72vh', borderRadius: 14, boxShadow: '0 20px 60px rgba(0,0,0,0.6)' }} />
          <div style={{ display: 'flex', gap: 10 }}>
            <button onClick={shareImage} style={{ padding: '11px 22px', borderRadius: 999, border: 'none', background: C.gold, color: C.textDark || '#111', fontWeight: 800, fontSize: 14, cursor: 'pointer' }}>Share / Save</button>
            <button onClick={() => { URL.revokeObjectURL(imgModal.url); setImgModal(null); }} style={{ padding: '11px 22px', borderRadius: 999, border: 'none', background: 'rgba(255,255,255,0.12)', color: '#fff', fontWeight: 700, fontSize: 14, cursor: 'pointer' }}>Close</button>
          </div>
          <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.6)' }}>You can also press and hold the image to save it.</div>
        </div>
      )}
    </div>
  );
}
