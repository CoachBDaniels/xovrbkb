import { useEffect, useRef, useState } from 'react';
import { supabase } from './supabaseClient';
import { useTheme } from './ThemeContext';
import { STAT_DEFS, GAME_FORMAT_PRESETS, emptyPlayerStats, calcPts, calcEff, CourtSVG, ShotChartView, BoxScoreReport, FormatPicker, applyStatDefs } from './GameReports';

const SHOT_KEYS = ['2PM', '2PA', '3PM', '3PA'];
const FOUL_OUT = 5;

function foulBadgeColors(pf) {
  if (pf >= FOUL_OUT) return { bg: '#dc2626', fg: '#ffffff' };
  if (pf === FOUL_OUT - 1) return { bg: '#f97316', fg: '#ffffff' };
  if (pf === FOUL_OUT - 2) return { bg: '#eab308', fg: '#1a1a1a' };
  return { bg: 'rgba(255,255,255,0.25)', fg: '#ffffff' };
}

function isInsideArc(x, y) {
  const svgX = x * 3;
  const svgY = y * 2.6;
  const dist = Math.sqrt((svgX - 150) ** 2 + (svgY - 32) ** 2);
  if (svgX <= 18 || svgX >= 282) return false;
  return dist < 145;
}

// Builds a list of finished possessions from the play log (no extra tagging needed).
// A possession ends on: a made shot, a missed shot that is not rebounded by the shooting team,
// a turnover (or steal), or a free-throw trip. Offensive rebounds keep the possession alive.
function computePossessions(actions) {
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
function pointsOffTurnovers(recs, sd, inView) {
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

// Minutes + seconds dropdowns (minutes count down from the period length)
function ClockSelect({ minutes, seconds, periodMinutes, onChange, COLORS }) {
  const maxMin = Math.max(periodMinutes || 0, minutes || 0);
  const mins = Array.from({ length: maxMin + 1 }, (_, i) => maxMin - i);
  const secs = Array.from({ length: 60 }, (_, i) => 59 - i);
  const selStyle = { flex: 1, padding: '10px 4px', fontSize: 20, fontWeight: 800, textAlign: 'center', background: COLORS.navyDark, color: COLORS.text, border: `1px solid ${COLORS.border}`, borderRadius: 7 };
  const atMax = minutes >= (periodMinutes || 0) && (periodMinutes || 0) > 0;
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
      <select value={minutes} onChange={e => { const m = Number(e.target.value); onChange(m, (periodMinutes && m >= periodMinutes) ? 0 : seconds); }} style={selStyle}>
        {mins.map(m => <option key={m} value={m}>{m}</option>)}
      </select>
      <span style={{ fontSize: 22, fontWeight: 800, color: COLORS.text }}>:</span>
      <select value={atMax ? 0 : seconds} disabled={atMax} onChange={e => onChange(minutes, Number(e.target.value))} style={{ ...selStyle, opacity: atMax ? 0.5 : 1 }}>
        {secs.map(s => <option key={s} value={s}>{String(s).padStart(2, '0')}</option>)}
      </select>
    </div>
  );
}

function WorldCupScoreboard({ ourScore, oppScore, ourAbbr, oppAbbr, ourPrimary, oppPrimary, oppSecondary, logo, oppLogo, periodLabel, currentPeriod, gameFormat, clockMinutes, clockSeconds, onClockClick, isFinal, useFullName }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', borderRadius: 10, overflow: 'hidden', marginBottom: 8, height: useFullName ? 56 : 52, boxShadow: '0 2px 12px rgba(0,0,0,0.5)' }}>
      {/* Our side */}
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', padding: '0 8px', background: `linear-gradient(90deg, ${ourPrimary} 0%, ${ourPrimary} 40%, rgba(0,0,0,0.95) 100%)`, height: '100%', minWidth: 0, gap: 6 }}>
        {logo
          ? <img src={logo} alt="" style={{ width: 30, height: 30, borderRadius: 5, objectFit: 'cover', flexShrink: 0 }} />
          : <div style={{ width: 30, height: 30, borderRadius: 5, background: 'rgba(255,255,255,0.15)', flexShrink: 0 }} />}
        <span style={{ fontSize: useFullName ? 10 : 14, fontWeight: 900, color: '#e7b977', letterSpacing: useFullName ? 0.3 : 1, textTransform: 'uppercase', flexShrink: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {useFullName ? ourAbbr : ourAbbr.slice(0,4)}
        </span>
        <span style={{ fontSize: 26, fontWeight: 900, color: '#fff', lineHeight: 1, marginLeft: 'auto', flexShrink: 0 }}>{ourScore}</span>
      </div>
      {/* Center */}
      <div style={{ width: 76, flexShrink: 0, background: '#000', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, borderLeft: '1px solid #222', borderRight: '1px solid #222' }}>
        {isFinal ? (
          <div style={{ fontSize: 10, fontWeight: 800, color: '#ff3b30', letterSpacing: 1.5 }}>FINAL</div>
        ) : (
          <>
            <div style={{ fontSize: 9, color: '#888', fontWeight: 700, letterSpacing: 0.5 }}>{periodLabel.slice(0,1).toUpperCase()}{currentPeriod}{currentPeriod > gameFormat.periods ? ' OT' : ''}</div>
            <button onClick={onClockClick} style={{ fontSize: 19, fontWeight: 700, color: '#ff3b30', background: 'none', border: 'none', cursor: 'pointer', fontFamily: "'Courier New', monospace", letterSpacing: 2, padding: 0, lineHeight: 1.1, textShadow: '0 0 6px rgba(255,59,48,0.85)' }}>
              {clockMinutes}:{String(clockSeconds).padStart(2,'0')}
            </button>
          </>
        )}
      </div>
      {/* Opp side */}
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', padding: '0 8px', background: `linear-gradient(270deg, ${oppPrimary} 0%, ${oppPrimary} 40%, rgba(0,0,0,0.95) 100%)`, height: '100%', minWidth: 0, gap: 6 }}>
        <span style={{ fontSize: 26, fontWeight: 900, color: '#fff', lineHeight: 1, flexShrink: 0 }}>{oppScore}</span>
        <span style={{ fontSize: useFullName ? 10 : 14, fontWeight: 900, color: oppSecondary, letterSpacing: useFullName ? 0.3 : 1, textTransform: 'uppercase', flexShrink: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginLeft: 'auto' }}>
          {useFullName ? oppAbbr : oppAbbr.slice(0,4)}
        </span>
        {oppLogo
          ? <img src={oppLogo} alt="" style={{ width: 30, height: 30, borderRadius: 5, objectFit: 'cover', flexShrink: 0 }} />
          : <div style={{ width: 30, height: 30, borderRadius: 5, background: oppPrimary, border: `1px solid ${oppSecondary}`, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 900, color: oppSecondary }}>{oppAbbr.slice(0,1)}</div>}
      </div>
    </div>
  );
}

function MiniGameScoreboard({ game, opponentRecord, COLORS, logo, teamName, teamAbbr }) {
  const oppName = game.opponents?.name || game.meta?.opponentName || 'Opponent';
  const oppPrimary = opponentRecord?.primary_color || '#333';
  const oppSecondary = opponentRecord?.secondary_color || '#888';
  const ourScore = game.meta?.ourScore ?? 0;
  const theirScore = game.meta?.theirScore ?? 0;
  const isFinal = !!game.is_final;
  return (
    <WorldCupScoreboard
      ourScore={ourScore} oppScore={theirScore}
      ourAbbr={teamName || teamAbbr || 'TM'}
      oppAbbr={oppName}
      ourPrimary={COLORS.navy} oppPrimary={oppPrimary} oppSecondary={oppSecondary}
      logo={logo} oppLogo={opponentRecord?.logo_url}
      periodLabel="Q" currentPeriod={1} gameFormat={{ periods: 4 }}
      clockMinutes={0} clockSeconds={0} onClockClick={() => {}}
      isFinal={isFinal}
      useFullName={true}
    />
  );
}

function MiniCourtTappable({ courtColor, laneColor, onTap, pendingShot, onConfirmShot, onCancelShot, COLORS }) {
  const svgRef = useRef(null);
  const getCoords = (e) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    const clientX = (e.touches && e.touches.length > 0) ? e.touches[0].clientX : e.clientX;
    const clientY = (e.touches && e.touches.length > 0) ? e.touches[0].clientY : e.clientY;
    // The court is drawn centered inside the box at its natural proportions
    const scale = Math.min(rect.width / 300, rect.height / 260);
    const drawW = 300 * scale, drawH = 260 * scale;
    const offX = (rect.width - drawW) / 2, offY = (rect.height - drawH) / 2;
    const px = clientX - rect.left, py = clientY - rect.top;
    const x = ((px - offX) / drawW) * 100, y = ((py - offY) / drawH) * 100;
    if (x < 0 || x > 100 || y < 0 || y > 100) return null;
    return { x, y, px, py, rectW: rect.width, rectH: rect.height };
  };
  const handleClick = (e) => { if (pendingShot) return; const c = getCoords(e); if (!c) return; onTap(c.x, c.y, c.px, c.py, c.rectW, c.rectH); };
  const handleTouch = (e) => { e.preventDefault(); if (pendingShot) return; const c = getCoords(e); if (!c) return; onTap(c.x, c.y, c.px, c.py, c.rectW, c.rectH); };
  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <svg ref={svgRef} viewBox="0 0 300 260" onClick={handleClick} onTouchStart={handleTouch}
        style={{ width: '100%', height: '100%', display: 'block', background: courtColor || '#c8922a', borderRadius: 8, cursor: 'crosshair', touchAction: 'none', userSelect: 'none' }}>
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
      {pendingShot && (
        <div style={{ position: 'absolute', left: Math.min(Math.max(pendingShot.px - 70, 0), pendingShot.rectW - 150), top: Math.min(Math.max(pendingShot.py - 60, 0), pendingShot.rectH - 80), width: 150, background: 'rgba(10,20,40,0.97)', border: `2px solid ${COLORS.gold}`, borderRadius: 12, padding: '8px 6px', zIndex: 50, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ fontSize: 10, color: COLORS.muted, textAlign: 'center', fontWeight: 700, marginBottom: 2 }}>{pendingShot.is2pt ? '2PT' : '3PT'} — Make or Miss?</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
            <button onClick={() => onConfirmShot(true)} style={{ padding: '10px 4px', background: '#14532d', border: '1px solid #22c55e', borderRadius: 8, color: '#4ade80', fontWeight: 900, fontSize: 18, cursor: 'pointer' }}>{pendingShot.is2pt ? '2✅' : '3✅'}</button>
            <button onClick={() => onConfirmShot(false)} style={{ padding: '10px 4px', background: '#450a0a', border: '1px solid #ef4444', borderRadius: 8, color: '#f87171', fontWeight: 900, fontSize: 18, cursor: 'pointer' }}>{pendingShot.is2pt ? '2❌' : '3❌'}</button>
          </div>
          <button onClick={onCancelShot} style={{ padding: '5px', background: 'none', border: `1px solid ${COLORS.border}`, borderRadius: 7, color: COLORS.muted, fontSize: 11, cursor: 'pointer' }}>Cancel</button>
        </div>
      )}
    </div>
  );
}

function StarterPicker({ players, onConfirm }) {
  const { colors: COLORS } = useTheme();
  const [picked, setPicked] = useState([]);
  const toggle = (id) => setPicked(prev => prev.includes(id) ? prev.filter(x => x !== id) : (prev.length < 5 ? [...prev, id] : prev));
  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 16 }}>
        {players.map(p => {
          const sel = picked.includes(p.id);
          return <button key={p.id} onClick={() => toggle(p.id)} style={{ padding: '10px 14px', borderRadius: 8, border: sel ? '2px solid #c8a84b' : '1px solid #ccc', background: sel ? COLORS.goldLight : COLORS.navyMid, color: sel ? COLORS.textDark : COLORS.text, cursor: 'pointer', fontWeight: sel ? 700 : 500 }}>#{p.number || '—'} {p.name}</button>;
        })}
      </div>
      <div style={{ marginBottom: 12, fontSize: 13, color: COLORS.muted }}>{picked.length} of 5 selected</div>
      <button onClick={() => onConfirm(picked)} disabled={picked.length !== 5} style={{ padding: '12px 24px', fontWeight: 'bold', background: picked.length === 5 ? COLORS.gold : COLORS.navyMid, color: picked.length === 5 ? COLORS.textDark : COLORS.muted, border: 'none', borderRadius: 8, cursor: picked.length === 5 ? 'pointer' : 'default' }}>Start Game →</button>
    </div>
  );
}

function HudlCompareModal({ game, team, onClose, onSaved }) {
  const { colors: COLORS } = useTheme();
  const [step, setStep] = useState('upload');
  const [error, setError] = useState(null);
  const [players, setPlayers] = useState([]);
  const [matchedStats, setMatchedStats] = useState([]);
  const [saving, setSaving] = useState(false);
  const [comparisons, setComparisons] = useState([]);
  const [showFull, setShowFull] = useState({});

  useEffect(() => {
    supabase.from('players').select('*').eq('team_id', team.id).order('created_at')
      .then(({ data }) => { if (data) setPlayers(data); });
  }, [team.id]);

  const handlePdfUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStep('parsing'); setError(null);
    try {
      const base64Data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result.split(',')[1]); r.onerror = () => rej(new Error('Read failed')); r.readAsDataURL(file); });
      const prompt = `You are parsing a Hudl basketball box score PDF. Extract player stats for OUR team only (the first team listed).
Return ONLY valid JSON, no markdown:
{"players":[{"number":"<digits>","name":"<name>","pts":<n>,"fgm":<n>,"fga":<n>,"fg3m":<n>,"fg3a":<n>,"ftm":<n>,"fta":<n>,"oreb":<n>,"dreb":<n>,"ast":<n>,"defl":<n>,"stl":<n>,"blk":<n>,"to":<n>,"pf":<n>,"chg":<n>}]}
Rules: only non-zero stats players, jersey number digits only, fgm/fga = TOTAL including 3s, missing = 0`;
      const response = await fetch('/api/parse-hudl', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'claude-sonnet-4-6', max_tokens: 4000, messages: [{ role: 'user', content: [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64Data } }, { type: 'text', text: prompt }] }] }) });
      const data = await response.json();
      if (!data.content?.length) throw new Error('No content: ' + JSON.stringify(data));
      const parsed = JSON.parse(data.content.map(i => i.text || '').join('').trim().replace(/```json|```/g, '').trim());
      const matched = (parsed.players || []).map(hp => {
        const rp = players.find(p => String(p.number || '').replace('#', '').trim() === String(hp.number || '').replace('#', '').trim());
        return { hudlName: hp.name, hudlNumber: hp.number, rosterPlayerId: rp?.id || null, hudlStats: hp };
      });
      setMatchedStats(matched);
      setStep('compare');
    } catch (err) { setError('Failed to parse PDF: ' + err.message); setStep('upload'); }
  };

  const setRosterMatch = (idx, playerId) => setMatchedStats(prev => prev.map((m, i) => i === idx ? { ...m, rosterPlayerId: playerId || null } : m));
  const hudlToXovr = (s) => ({ '2PM': Math.max(0,(s.fgm||0)-(s.fg3m||0)), '2PA': Math.max(0,(s.fga||0)-(s.fg3a||0)), '3PM': s.fg3m||0, '3PA': s.fg3a||0, 'FTM': s.ftm||0, 'FTA': s.fta||0, 'O': s.oreb||0, 'D': s.dreb||0, 'AST': s.ast||0, 'DF': s.defl||0, 'STL': s.stl||0, 'BS': s.blk||0, 'TO': s.to||0, 'PF': s.pf||0, 'CHG_taken': s.chg||0 });
  const COMPARE_STATS = [{ key:'2PM',label:'2PM'},{ key:'2PA',label:'2PA'},{ key:'3PM',label:'3PM'},{ key:'3PA',label:'3PA'},{ key:'FTM',label:'FTM'},{ key:'FTA',label:'FTA'},{ key:'O',label:'OREB'},{ key:'D',label:'DREB'},{ key:'AST',label:'AST'},{ key:'DF',label:'DEFL'},{ key:'STL',label:'STL'},{ key:'BS',label:'BLK'},{ key:'TO',label:'TO'},{ key:'PF',label:'PF'},{ key:'CHG_taken',label:'CHG'}];
  const buildComparison = () => matchedStats.filter(m => m.rosterPlayerId).map(m => {
    const xovrStats = game.player_stats?.[m.rosterPlayerId] || {};
    const hudlXovr = hudlToXovr(m.hudlStats);
    const diffs = COMPARE_STATS.filter(s => (xovrStats[s.key]||0) !== (hudlXovr[s.key]||0));
    return { rosterPlayerId: m.rosterPlayerId, player: players.find(p => p.id === m.rosterPlayerId), hudlName: m.hudlName, hudlNumber: m.hudlNumber, xovrStats, hudlXovr, diffs, accepted: { ...xovrStats } };
  });
  useEffect(() => { if (step === 'compare' && matchedStats.length > 0 && players.length > 0) setComparisons(buildComparison()); }, [step, matchedStats, players]);
  const acceptHudl = (pi, k) => setComparisons(prev => prev.map((c,i) => i!==pi ? c : { ...c, accepted: { ...c.accepted, [k]: c.hudlXovr[k] } }));
  const acceptXovr = (pi, k) => setComparisons(prev => prev.map((c,i) => i!==pi ? c : { ...c, accepted: { ...c.accepted, [k]: c.xovrStats[k]||0 } }));
  const acceptAllHudl = (pi) => setComparisons(prev => prev.map((c,i) => { if(i!==pi) return c; const a={...c.accepted}; c.diffs.forEach(s=>{a[s.key]=c.hudlXovr[s.key];}); return {...c,accepted:a}; }));
  const acceptAllXovr = (pi) => setComparisons(prev => prev.map((c,i) => { if(i!==pi) return c; const a={...c.accepted}; c.diffs.forEach(s=>{a[s.key]=c.xovrStats[s.key]||0;}); return {...c,accepted:a}; }));
  const handleSave = async () => {
    setSaving(true);
    try {
      const updatedStats = { ...game.player_stats };
      comparisons.forEach(c => { updatedStats[c.rosterPlayerId] = { ...(updatedStats[c.rosterPlayerId]||{}), ...c.accepted }; });
      const { error } = await supabase.from('games').update({ player_stats: updatedStats, updated_at: new Date().toISOString() }).eq('id', game.id);
      if (error) throw new Error(error.message);
      onSaved(); onClose();
    } catch (err) { setError('Save failed: ' + err.message); } finally { setSaving(false); }
  };
  const totalDiscrepancies = comparisons.reduce((n,c) => n+c.diffs.length, 0);

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.92)', zIndex: 200, display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', background: COLORS.navyMid, borderBottom: `1px solid ${COLORS.border}`, flexShrink: 0 }}>
        <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: COLORS.text, fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>✕ Cancel</button>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 800, fontSize: 13, color: COLORS.gold }}><span style={{ color: '#ff6a00', fontWeight: 900, fontSize: 18 }}>H</span> Hudl Compare</div>
        {step === 'compare' && comparisons.length > 0 ? <button onClick={handleSave} disabled={saving} style={{ padding: '6px 14px', background: COLORS.gold, border: 'none', borderRadius: 8, color: COLORS.textDark, fontWeight: 800, fontSize: 13, cursor: 'pointer' }}>{saving ? 'Saving…' : 'Save'}</button> : <div style={{ width: 60 }} />}
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: 16 }}>
        {step === 'upload' && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16, paddingTop: 32 }}>
            <div style={{ fontSize: 64, fontWeight: 900, color: '#ff6a00', lineHeight: 1 }}>H</div>
            <div style={{ color: COLORS.text, fontWeight: 700, fontSize: 16, textAlign: 'center' }}>Upload Hudl Box Score</div>
            {error && <div style={{ color: COLORS.red, fontSize: 13, background: COLORS.redBg, border: `1px solid ${COLORS.red}`, borderRadius: 8, padding: '8px 14px' }}>{error}</div>}
            <label style={{ padding: '14px 28px', background: COLORS.gold, borderRadius: 10, color: COLORS.textDark, fontWeight: 800, fontSize: 15, cursor: 'pointer' }}>Choose PDF<input type="file" accept="application/pdf" style={{ display: 'none' }} onChange={handlePdfUpload} /></label>
          </div>
        )}
        {step === 'parsing' && <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16, paddingTop: 48 }}><div style={{ fontSize: 64, fontWeight: 900, color: '#ff6a00' }}>H</div><div style={{ color: COLORS.text, fontWeight: 700, fontSize: 16 }}>Reading box score…</div></div>}
        {step === 'compare' && matchedStats.some(m => !m.rosterPlayerId) && (
          <div style={{ background: COLORS.navyMid, border: `1px solid ${COLORS.gold}`, borderRadius: 10, padding: 12, marginBottom: 16 }}>
            <div style={{ fontSize: 12, color: COLORS.gold, fontWeight: 700, marginBottom: 8 }}>Map players to your roster:</div>
            {matchedStats.map((m,i) => (
              <div key={i} style={{ marginBottom: 8 }}>
                <div style={{ fontSize: 11, color: COLORS.muted, marginBottom: 4 }}>#{m.hudlNumber} {m.hudlName}</div>
                <select value={m.rosterPlayerId||''} onChange={e => setRosterMatch(i, e.target.value)} style={{ width: '100%', padding: '7px 8px', background: COLORS.navyDark, border: `1px solid ${m.rosterPlayerId ? COLORS.gold : COLORS.border}`, borderRadius: 7, color: m.rosterPlayerId ? COLORS.gold : COLORS.muted, fontSize: 12, boxSizing: 'border-box' }}>
                  <option value="">— Skip —</option>
                  {players.map(p => <option key={p.id} value={p.id}>#{p.number||'—'} {p.name}</option>)}
                </select>
              </div>
            ))}
            <button onClick={() => setComparisons(buildComparison())} style={{ width: '100%', marginTop: 8, padding: 10, background: COLORS.gold, border: 'none', borderRadius: 8, color: COLORS.textDark, fontWeight: 800, fontSize: 13, cursor: 'pointer' }}>Run Comparison →</button>
          </div>
        )}
        {step === 'compare' && comparisons.length > 0 && (
          <div>
            <div style={{ background: totalDiscrepancies > 0 ? 'rgba(220,38,38,0.1)' : 'rgba(22,163,74,0.1)', border: `1px solid ${totalDiscrepancies > 0 ? COLORS.red : COLORS.green}`, borderRadius: 10, padding: '10px 14px', marginBottom: 16 }}>
              {totalDiscrepancies > 0 ? <div style={{ color: COLORS.text, fontSize: 13, fontWeight: 700 }}>⚠️ <span style={{ color: COLORS.red }}>{totalDiscrepancies} discrepanc{totalDiscrepancies===1?'y':'ies'}</span> found.</div> : <div style={{ color: COLORS.green, fontSize: 13, fontWeight: 700 }}>✅ All stats match!</div>}
            </div>
            {error && <div style={{ color: COLORS.red, fontSize: 13, background: COLORS.redBg, border: `1px solid ${COLORS.red}`, borderRadius: 8, padding: '8px 14px', marginBottom: 12 }}>{error}</div>}
            {comparisons.map((c, pi) => {
              const hasDiffs = c.diffs.length > 0;
              const isExpanded = showFull[pi];
              return (
                <div key={c.rosterPlayerId} style={{ background: COLORS.navyMid, border: `1px solid ${hasDiffs ? COLORS.red : COLORS.border}`, borderRadius: 10, padding: '10px 12px', marginBottom: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <div><div style={{ fontWeight: 900, color: COLORS.text, fontSize: 13 }}>#{c.player?.number||'—'} {c.player?.name}</div><div style={{ fontSize: 10, color: COLORS.muted }}>Hudl: #{c.hudlNumber} {c.hudlName}</div></div>
                    {hasDiffs ? <div style={{ display: 'flex', gap: 6 }}>
                      <button onClick={() => acceptAllHudl(pi)} style={{ fontSize: 10, fontWeight: 700, padding: '4px 8px', borderRadius: 6, cursor: 'pointer', background: 'rgba(255,106,0,0.12)', border: '1px solid #ff6a00', color: '#ff6a00' }}>All H</button>
                      <button onClick={() => acceptAllXovr(pi)} style={{ fontSize: 10, fontWeight: 700, padding: '4px 8px', borderRadius: 6, cursor: 'pointer', background: COLORS.goldLight, border: `1px solid ${COLORS.gold}`, color: COLORS.gold }}>All XOVR</button>
                    </div> : <div style={{ fontSize: 11, color: COLORS.green, fontWeight: 700 }}>✅ Match</div>}
                  </div>
                  {hasDiffs && (
                    <div style={{ marginBottom: 8 }}>
                      {c.diffs.map(s => {
                        const xv=c.xovrStats[s.key]||0, hv=c.hudlXovr[s.key]||0, acc=c.accepted[s.key]??xv;
                        const cx=acc===xv, ch=acc===hv&&acc!==xv;
                        return (
                          <div key={s.key} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', borderBottom: `1px solid rgba(255,255,255,0.06)` }}>
                            <div style={{ width: 40, fontSize: 11, fontWeight: 700, color: COLORS.muted }}>{s.label}</div>
                            <button onClick={() => acceptXovr(pi,s.key)} style={{ flex: 1, padding: '6px 0', borderRadius: 7, fontWeight: 900, fontSize: 14, cursor: 'pointer', border: `2px solid ${cx?COLORS.gold:COLORS.border}`, background: cx?COLORS.goldLight:COLORS.navyDark, color: cx?COLORS.gold:COLORS.text }}>{xv}<div style={{ fontSize: 9, color: cx?COLORS.gold:COLORS.muted }}>XOVR</div></button>
                            <div style={{ color: COLORS.muted, fontSize: 12 }}>vs</div>
                            <button onClick={() => acceptHudl(pi,s.key)} style={{ flex: 1, padding: '6px 0', borderRadius: 7, fontWeight: 900, fontSize: 14, cursor: 'pointer', border: `2px solid ${ch?'#ff6a00':COLORS.border}`, background: ch?'rgba(255,106,0,0.12)':COLORS.navyDark, color: ch?'#ff6a00':COLORS.text }}>{hv}<div style={{ fontSize: 9, color: ch?'#ff6a00':COLORS.muted }}>Hudl</div></button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <button onClick={() => setShowFull(prev=>({...prev,[pi]:!prev[pi]}))} style={{ width: '100%', padding: '6px 0', background: 'none', border: `1px solid ${COLORS.border}`, borderRadius: 7, color: COLORS.muted, fontSize: 11, cursor: 'pointer' }}>{isExpanded ? '▲ Hide' : '▼ Show all stats'}</button>
                  {isExpanded && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 4, marginTop: 8 }}>
                      {COMPARE_STATS.map(s => { const xv=c.xovrStats[s.key]||0,hv=c.hudlXovr[s.key]||0,isDiff=xv!==hv,acc=c.accepted[s.key]??xv; return <div key={s.key} style={{ background: isDiff?'rgba(220,38,38,0.08)':'rgba(255,255,255,0.03)', borderRadius: 6, padding: '5px 6px', border: `1px solid ${isDiff?'rgba(220,38,38,0.3)':COLORS.border}` }}><div style={{ fontSize: 9, color: COLORS.muted, fontWeight: 700, marginBottom: 2 }}>{s.label}</div><div style={{ display: 'flex', gap: 4 }}><span style={{ fontSize: 12, fontWeight: 900, color: isDiff?COLORS.gold:COLORS.text }}>{acc}</span>{isDiff&&<span style={{ fontSize: 9, color: '#ff6a00' }}>H:{hv}</span>}</div></div>; })}
                    </div>
                  )}
                </div>
              );
            })}
            <button onClick={handleSave} disabled={saving} style={{ width: '100%', padding: 14, background: COLORS.gold, border: 'none', borderRadius: 10, color: COLORS.textDark, fontWeight: 800, fontSize: 15, cursor: 'pointer', marginTop: 8 }}>{saving ? 'Saving…' : 'Save Changes →'}</button>
          </div>
        )}
      </div>
    </div>
  );
}

export function ActiveGame({ team, game, onSaved, onBack, backLabel }) {
  const { colors: COLORS, logo, teamName, abbr: teamAbbr, court, lane } = useTheme();
  const [players, setPlayers] = useState([]);
  const [opponent, setOpponent] = useState(null);
  const [stats, setStats] = useState(game.player_stats && Object.keys(game.player_stats).length ? game.player_stats : {});
  const [selectedPlayer, setSelectedPlayer] = useState(null);
  const [gameFormat, setGameFormat] = useState(game.game_format || GAME_FORMAT_PRESETS[0]);
  const [currentPeriod, setCurrentPeriod] = useState(game.meta?.currentPeriod || 1);
  const [clockMinutes, setClockMinutes] = useState(game.meta?.clockMinutes != null ? game.meta.clockMinutes : (game.game_format?.minutes || GAME_FORMAT_PRESETS[0].minutes));
  const [clockSeconds, setClockSeconds] = useState(game.meta?.clockSeconds != null ? game.meta.clockSeconds : 0);
  const [editingClock, setEditingClock] = useState(false);
  const [editingFormat, setEditingFormat] = useState(false);
  const [draftFormat, setDraftFormat] = useState(null);
  const [editMin, setEditMin] = useState(clockMinutes);
  const [editSec, setEditSec] = useState(clockSeconds);
  const [onCourt, setOnCourt] = useState(game.meta?.onCourt || null);
  const [checkInClock, setCheckInClock] = useState(game.meta?.checkInClock || {});
  const [minutesLog, setMinutesLog] = useState(game.meta?.minutesLog || {});
  const [showSubs, setShowSubs] = useState(false);
  const [subOutIds, setSubOutIds] = useState([]);
  const [subInIds, setSubInIds] = useState([]);
  // Clock time the sub happens at (set in the Subs window before confirming)
  const [subMin, setSubMin] = useState(clockMinutes);
  const [subSec, setSubSec] = useState(clockSeconds);
  const [shotLog, setShotLog] = useState(game.shot_log || []);
  const [pendingShot, setPendingShot] = useState(null);
  const [confirmingEnd, setConfirmingEnd] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [showLiveBoxScore, setShowLiveBoxScore] = useState(false);
  const [boxView, setBoxView] = useState('game');
  const [showShotChart, setShowShotChart] = useState(false);
  const [specialPicker, setSpecialPicker] = useState(null);
  const [actionHistory, setActionHistory] = useState(game.meta?.actionHistory || []);
  const [statDefsReady, setStatDefsReady] = useState(false);
  // Timeouts
  const [timeoutLog, setTimeoutLog] = useState(game.meta?.timeoutLog || []);
  const [toAllot, setToAllot] = useState(game.meta?.toAllot || 5);
  // Snapshots taken before each sub / period change so UNDO can rewind them with the tags
  const [timeline, setTimeline] = useState(game.meta?.timeline || []);
  const [resetArmed, setResetArmed] = useState(false);
  // Each tag remembers which five were on the floor (stored as an index into this small book)
  const [lineupBook, setLineupBook] = useState(game.meta?.lineupBook || []);
  const lineupBookRef = useRef(game.meta?.lineupBook || []);
  const [showPoss, setShowPoss] = useState(false);
  const [possView, setPossView] = useState('game');
  // Team fouls: bonus (2 shots) starts on this foul number; reset by quarter/half/game
  const [foulBonusAt, setFoulBonusAt] = useState(game.meta?.foulBonusAt || 5);
  const [foulReset, setFoulReset] = useState(game.meta?.foulReset || 'quarter');
  // Foul pop-up
  const [foulToast, setFoulToast] = useState(null);
  // Play log editing
  const [logExpanded, setLogExpanded] = useState(false);
  const [editingIdx, setEditingIdx] = useState(null);
  const [editPlayerId, setEditPlayerId] = useState(null);
  const [editKey, setEditKey] = useState(null);
  // Quick prompts: after a make ask for the assist, after a miss ask for the rebound
  const [promptsOn, setPromptsOn] = useState(() => { try { return localStorage.getItem('xovr_prompts') !== 'off'; } catch (e) { return true; } });
  const [followUp, setFollowUp] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data } = await supabase.from('team_stat_defs').select('stat_defs').eq('team_id', team.id).maybeSingle();
      if (cancelled) return;
      if (data?.stat_defs?.length > 0) applyStatDefs(data.stat_defs);
      else applyStatDefs(null);
      setStatDefsReady(true);
    })();
    return () => { cancelled = true; };
  }, [team.id]);

  useEffect(() => {
    supabase.from('players').select('*').eq('team_id', team.id).order('created_at')
      .then(({ data, error }) => { if (!error) setPlayers(data); });
  }, [team.id]);

  useEffect(() => {
    if (!game.opponent_id) return;
    supabase.from('opponents').select('*').eq('id', game.opponent_id).single()
      .then(({ data, error }) => { if (!error) setOpponent(data); });
  }, [game.opponent_id]);

  // Hide the foul pop-up after 3 seconds
  useEffect(() => {
    if (!foulToast) return;
    const t = setTimeout(() => setFoulToast(null), 3000);
    return () => clearTimeout(t);
  }, [foulToast]);

  const statsFor = (id) => stats[id] || emptyPlayerStats();
  const foulsFor = (id) => (stats[id] && stats[id].PF) || 0;

  // Length of the current period in minutes (regulation vs overtime)
  const periodMinutes = currentPeriod > gameFormat.periods ? gameFormat.otMinutes : gameFormat.minutes;

  // Which foul-count group a period belongs to (depends on reset setting)
  const foulGroup = (p) => {
    if (foulReset === 'game') return 1;
    if (foulReset === 'half') {
      if (p > gameFormat.periods) return 100 + p; // each overtime is its own group
      return p <= gameFormat.periods / 2 ? 1 : 2;
    }
    return p; // quarter
  };
  // Team fouls in the current group for 'us' or 'opp', computed from the play log
  const teamFouls = (side) => actionHistory.filter(a => a.key === 'PF' && (a.playerId === 'OPP' ? 'opp' : 'us') === side && foulGroup(a.period || 1) === foulGroup(currentPeriod)).length;

  // Returns a new stats object with one stat for one player adjusted by delta
  const adjustStat = (statsObj, pid, key, delta) => {
    const cur = statsObj[pid] || emptyPlayerStats();
    return { ...statsObj, [pid]: { ...cur, [key]: Math.max(0, (cur[key] || 0) + delta) } };
  };

  // Box score views: 'game', 'h1', 'h2', or 'pN' for a single period
  const periodInView = (p, view) => {
    if (view === 'game') return true;
    if (view === 'h1') return p <= gameFormat.periods / 2;
    if (view === 'h2') return p > gameFormat.periods / 2;
    return p === Number(view.slice(1));
  };
  const viewStats = (view) => {
    if (view === 'game') return stats;
    let s = {};
    actionHistory.forEach(a => {
      if (periodInView(a.period || 1, view)) s = adjustStat(s, a.playerId, a.key, 1);
    });
    return s;
  };
  const viewShotLog = (view) => view === 'game' ? shotLog : shotLog.filter(sh => periodInView(sh.period || 1, view));

  const lineupIndex = (ids) => {
    const sorted = [...ids].sort();
    const k = sorted.join('|');
    let idx = lineupBookRef.current.findIndex(b => b.join('|') === k);
    if (idx < 0) {
      lineupBookRef.current = [...lineupBookRef.current, sorted];
      idx = lineupBookRef.current.length - 1;
      setLineupBook(lineupBookRef.current);
    }
    return idx;
  };

  const commitStatOnly = (playerId, key, loggedShot, sid) => {
    const lu = onCourt ? lineupIndex(onCourt) : null;
    setStats(prev => adjustStat(prev, playerId, key, 1));
    setActionHistory(prev => [...prev, { playerId, key, loggedShot: !!loggedShot, sid: sid || null, period: currentPeriod, min: clockMinutes, sec: clockSeconds, lu }]);
  };

  const tagStat = (playerId, key) => {
    if (!playerId) return;
    if (key === 'PF') {
      const side = playerId === 'OPP' ? 'opp' : 'us';
      setFoulToast({ pid: playerId, count: foulsFor(playerId) + 1, team: teamFouls(side) + 1, t: Date.now() });
    }
    commitStatOnly(playerId, key, false);
    setSelectedPlayer(null);
  };

  // Tag the assist or rebound picked in the follow-up window
  const pickFollowUp = (playerId, key) => {
    commitStatOnly(playerId, key, false);
    setFollowUp(null);
  };
  const togglePrompts = () => {
    const next = !promptsOn;
    setPromptsOn(next);
    try { localStorage.setItem('xovr_prompts', next ? 'on' : 'off'); } catch (e) { /* ignore */ }
    if (!next) setFollowUp(null);
  };

  const handleCourtTap = (x, y, px, py, rectW, rectH) => {
    if (!selectedPlayer) return;
    setPendingShot({ x, y, px, py, rectW, rectH, is2pt: isInsideArc(x, y) });
  };

  const confirmShot = (make) => {
    if (!pendingShot || !selectedPlayer) return;
    const { x, y, is2pt } = pendingShot;
    const shooter = selectedPlayer;
    const key = is2pt ? (make ? '2PM' : '2PA') : (make ? '3PM' : '3PA');
    const sid = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    commitStatOnly(shooter, key, true, sid);
    setShotLog(prev => [...prev, { sid, playerId: shooter, statKey: key, x, y, make, period: currentPeriod }]);
    setPendingShot(null);
    setSelectedPlayer(null);
    if (promptsOn) {
      if (make && shooter !== 'OPP') setFollowUp({ type: 'ast', shooter });
      else if (!make) setFollowUp({ type: 'reb', side: shooter === 'OPP' ? 'opp' : 'us' });
    }
  };

  // Find the shotLog index that belongs to an action (by id, or fall back to last match for older entries)
  const findShotIdx = (a) => {
    if (a.sid) return shotLog.findIndex(s => s.sid === a.sid);
    for (let i = shotLog.length - 1; i >= 0; i--) {
      if (shotLog[i].playerId === a.playerId && shotLog[i].statKey === a.key) return i;
    }
    return -1;
  };

  const deleteActionAt = (i, shift = true) => {
    const a = actionHistory[i];
    if (!a) return;
    setStats(prev => adjustStat(prev, a.playerId, a.key, -1));
    if (a.loggedShot) {
      const idx = findShotIdx(a);
      if (idx >= 0) setShotLog(prev => prev.filter((_, j) => j !== idx));
    }
    setActionHistory(prev => prev.filter((_, j) => j !== i));
    if (shift) {
      // a tag removed from the middle: later subs/timeouts now sit one tag earlier
      setTimeline(prev => prev.map(t => t.at > i ? { ...t, at: t.at - 1 } : t));
      setTimeoutLog(prev => prev.map(t => (t.at != null && t.at > i) ? { ...t, at: t.at - 1 } : t));
    }
  };

  // UNDO removes the last tag AND rewinds anything that happened after the tag before it:
  // subs, period changes, minutes played, timeouts and the clock.
  const undoLastAction = () => {
    if (actionHistory.length === 0) return;
    const newLen = actionHistory.length - 1;
    deleteActionAt(newLen, false);
    setTimeoutLog(prev => prev.filter(t => t.at == null || t.at <= newLen));
    const toRevert = timeline.filter(t => t.at > newLen);
    if (toRevert.length > 0) {
      const first = toRevert[0];
      setOnCourt(first.onCourt);
      setCheckInClock(first.checkInClock);
      setMinutesLog(first.minutesLog);
      setCurrentPeriod(first.period);
      setClockMinutes(first.min);
      setClockSeconds(first.sec);
      setTimeline(prev => prev.filter(t => t.at <= newLen));
    } else {
      const prevTag = actionHistory[newLen - 1];
      if (prevTag && prevTag.min != null && (prevTag.period || 1) === currentPeriod) {
        setClockMinutes(prevTag.min);
        setClockSeconds(prevTag.sec);
      }
    }
  };

  const openEdit = (i) => {
    const a = actionHistory[i];
    if (!a) return;
    setEditingIdx(i);
    setEditPlayerId(a.playerId);
    setEditKey(a.key);
  };
  const closeEdit = () => { setEditingIdx(null); setEditPlayerId(null); setEditKey(null); };

  const saveEdit = () => {
    const i = editingIdx;
    const a = actionHistory[i];
    if (!a || !editPlayerId || !editKey) { closeEdit(); return; }
    if (a.playerId === editPlayerId && a.key === editKey) { closeEdit(); return; }
    setStats(prev => adjustStat(adjustStat(prev, a.playerId, a.key, -1), editPlayerId, editKey, 1));
    if (a.loggedShot) {
      const idx = findShotIdx(a);
      if (idx >= 0) {
        setShotLog(prev => prev.map((s, j) => j === idx ? { ...s, playerId: editPlayerId, statKey: editKey, make: editKey.endsWith('M') } : s));
      }
    }
    setActionHistory(prev => prev.map((x, j) => j === i ? { ...x, playerId: editPlayerId, key: editKey } : x));
    closeEdit();
  };

  const deleteFromEdit = () => {
    deleteActionAt(editingIdx);
    closeEdit();
  };

  // Timeouts
  const toUsed = (side) => timeoutLog.filter(t => t.team === side).length;
  const callTimeout = (side) => {
    setTimeoutLog(prev => [...prev, { team: side, period: currentPeriod, min: clockMinutes, sec: clockSeconds, at: actionHistory.length }]);
  };
  const undoTimeout = () => setTimeoutLog(prev => prev.slice(0, -1));

  const ourScore = players.reduce((s,p) => s+calcPts(statsFor(p.id)), 0) + calcPts(statsFor('UNK'));
  const oppScore = calcPts(statsFor('OPP'));
  const playLogRef = useRef(null);
  const autoSaveTimer = useRef(null);
  const skipFirstAutoSave = useRef(true);

  useEffect(() => {
    if (skipFirstAutoSave.current) { skipFirstAutoSave.current = false; return; }
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    autoSaveTimer.current = setTimeout(() => {
      supabase.from('games').update({
        player_stats: stats, shot_log: shotLog,
        meta: { ...game.meta, ourScore: String(ourScore), theirScore: String(oppScore), currentPeriod, clockMinutes, clockSeconds, onCourt, checkInClock, minutesLog, actionHistory, timeline, lineupBook, timeoutLog, toAllot, foulBonusAt, foulReset },
        game_format: gameFormat, updated_at: new Date().toISOString(),
      }).eq('id', game.id).then(({ error }) => { if (error) console.error('Auto-save failed:', error.message); });
    }, 800);
    return () => { if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current); };
  }, [stats, shotLog, onCourt, checkInClock, minutesLog, currentPeriod, clockMinutes, clockSeconds, gameFormat, actionHistory, timeline, lineupBook, timeoutLog, toAllot, foulBonusAt, foulReset]);

  useEffect(() => { if (playLogRef.current) playLogRef.current.scrollTop = playLogRef.current.scrollHeight; }, [actionHistory, logExpanded]);

  const saveGame = async () => {
    const { error } = await supabase.from('games').update({
      player_stats: stats, shot_log: shotLog,
      meta: { ...game.meta, ourScore: String(ourScore), theirScore: String(oppScore), currentPeriod, clockMinutes, clockSeconds, onCourt, checkInClock, minutesLog, actionHistory, timeline, lineupBook, timeoutLog, toAllot, foulBonusAt, foulReset },
      game_format: gameFormat, updated_at: new Date().toISOString(),
    }).eq('id', game.id);
    if (!error) onSaved(); else alert('Error saving: ' + error.message);
  };

  const endGame = async () => {
    // Everyone still on the court is credited through 0:00 of the final period
    const finalLog = { ...minutesLog };
    (onCourt || []).forEach(pid => {
      const startSec = checkInClock[pid];
      if (startSec != null) finalLog[pid] = (finalLog[pid] || 0) + Math.max(0, startSec);
    });
    const { error } = await supabase.from('games').update({
      player_stats: stats, shot_log: shotLog,
      meta: { ...game.meta, ourScore: String(ourScore), theirScore: String(oppScore), currentPeriod, clockMinutes, clockSeconds, onCourt, checkInClock: {}, minutesLog: finalLog, actionHistory, timeline, lineupBook, timeoutLog, toAllot, foulBonusAt, foulReset },
      game_format: gameFormat, is_final: true, updated_at: new Date().toISOString(),
    }).eq('id', game.id);
    if (!error) { setMinutesLog(finalLog); setCheckInClock({}); setConfirmingEnd(false); setShowReport(true); } else alert('Error saving: ' + error.message);
  };

  const clockTotalSeconds = clockMinutes * 60 + clockSeconds;
  const checkInLineup = (ids, explicitSeconds) => {
    const ts = explicitSeconds != null ? explicitSeconds : clockTotalSeconds;
    setCheckInClock(prev => { const next = {...prev}; ids.forEach(pid => { next[pid] = ts; }); return next; });
  };
  const startWithLineup = (ids) => { setOnCourt(ids); checkInLineup(ids, clockMinutes*60+clockSeconds); };
  // Credit everyone on the court with the time since they checked in, up to atSeconds on the clock
  const bankMinutes = (atSeconds) => {
    setMinutesLog(prevLog => {
      const next = {...prevLog};
      (onCourt||[]).forEach(pid => { const startSec = checkInClock[pid]; if (startSec!=null) { const elapsed = Math.max(0, startSec-atSeconds); next[pid] = (next[pid]||0)+elapsed; } });
      return next;
    });
  };
  // Remember the state before a sub / period change so UNDO can rewind it
  const pushSnap = (extra) => setTimeline(prev => [...prev, { at: actionHistory.length, onCourt, checkInClock, minutesLog, period: currentPeriod, min: clockMinutes, sec: clockSeconds, ...(extra || {}) }]);
  // Wipe the clock, lineup, minutes and timeouts (tags are kept) and start over from the starters
  const resetTimeAndLineup = () => {
    setMinutesLog({}); setCheckInClock({}); setTimeline([]); setTimeoutLog([]);
    setCurrentPeriod(1); setClockMinutes(gameFormat.minutes); setClockSeconds(0);
    setSubOutIds([]); setSubInIds([]); setShowSubs(false);
    setResetArmed(false); setEditingClock(false);
    setOnCourt(null);
  };
  const openSubs = () => { setShowSubs(true); setSubOutIds([]); setSubInIds([]); setSubMin(clockMinutes); setSubSec(clockSeconds); };
  // Quick sub helper: jump straight to a lineup used earlier
  const goToLineup = (ids) => {
    setSubOutIds(onCourt.filter(id => !ids.includes(id)));
    setSubInIds(ids.filter(id => !onCourt.includes(id)));
  };
  const quickLineups = (() => {
    if (!onCourt) return [];
    const keyOf = (ids) => [...ids].sort().join('|');
    const cur = keyOf(onCourt);
    const seen = new Set([cur]);
    const out = [];
    const add = (ids, label) => {
      if (!ids || ids.length !== onCourt.length || !ids.every(id => players.some(p => p.id === id))) return;
      const k = keyOf(ids);
      if (seen.has(k)) return;
      seen.add(k); out.push({ ids, label });
    };
    if (timeline.length > 0) add(timeline[0].onCourt, 'Starters');
    for (let i = timeline.length - 1; i >= 0; i--) add(timeline[i].onCourt, null);
    for (let i = lineupBook.length - 1; i >= 0; i--) add(lineupBook[i], null);
    return out.slice(0, 6);
  })();
  // Bench tap: with a court player selected, that player goes out and the bench player comes in
  const benchTap = (benchId) => {
    const outId = (selectedPlayer && onCourt.includes(selectedPlayer)) ? selectedPlayer : null;
    setShowSubs(true);
    setSubOutIds(outId ? [outId] : []);
    setSubInIds([benchId]);
    setSubMin(clockMinutes); setSubSec(clockSeconds);
    setSelectedPlayer(null);
  };
  const toggleSubOut = (pid) => setSubOutIds(prev => prev.includes(pid) ? prev.filter(x=>x!==pid) : [...prev,pid]);
  const toggleSubIn = (pid) => setSubInIds(prev => prev.includes(pid) ? prev.filter(x=>x!==pid) : [...prev,pid]);
  const confirmSub = () => {
    if (subOutIds.length===0 || subOutIds.length!==subInIds.length) return;
    pushSnap({ kind: 'sub', outIds: [...subOutIds], inIds: [...subInIds], evMin: subMin, evSec: subSec });
    // The sub happens at the clock time picked in the Subs window
    const ts = subMin * 60 + subSec;
    setMinutesLog(prev => {
      const next = {...prev};
      subOutIds.forEach(pid => {
        const startSec = checkInClock[pid];
        const elapsed = startSec != null ? Math.max(0, startSec - ts) : 0;
        next[pid] = (next[pid]||0) + elapsed;
      });
      return next;
    });
    setCheckInClock(prev => { const next={...prev}; subOutIds.forEach(pid=>{delete next[pid];}); subInIds.forEach(pid=>{next[pid]=ts;}); return next; });
    setOnCourt(prev => [...prev.filter(pid=>!subOutIds.includes(pid)),...subInIds]);
    setClockMinutes(subMin); setClockSeconds(subSec);
    setSubOutIds([]); setSubInIds([]); setShowSubs(false);
  };
  const openClockEdit = () => { setResetArmed(false); setEditMin(clockMinutes); setEditSec(clockSeconds); setEditingClock(true); };
  const saveClockEdit = () => { setClockMinutes(editMin); setClockSeconds(editSec); setEditingClock(false); };
  const advancePeriod = () => {
    pushSnap({ kind: 'period', toPeriod: currentPeriod + 1 });
    bankMinutes(0); // the period ran to 0:00
    const isOT = currentPeriod >= gameFormat.periods;
    const newMinutes = isOT ? gameFormat.otMinutes : gameFormat.minutes;
    setCurrentPeriod(p=>p+1); setClockMinutes(newMinutes); setClockSeconds(0);
    checkInLineup(onCourt||[], newMinutes*60); setEditingClock(false);
  };
  // Jump directly to any period (including back to Q1)
  const goToPeriod = (n) => {
    if (n === currentPeriod) return;
    pushSnap({ kind: 'period', toPeriod: n });
    bankMinutes(n > currentPeriod ? 0 : clockTotalSeconds);
    const mins = n > gameFormat.periods ? gameFormat.otMinutes : gameFormat.minutes;
    setCurrentPeriod(n); setClockMinutes(mins); setClockSeconds(0);
    checkInLineup(onCourt||[], mins*60); setEditingClock(false);
  };
  const liveMinutesFor = (pid) => {
    const banked = minutesLog[pid]||0;
    const startSec = checkInClock[pid];
    if (onCourt && onCourt.includes(pid) && startSec!=null) return banked+Math.max(0,startSec-clockTotalSeconds);
    return banked;
  };
  const fmtMin = (totalSeconds) => { const m=Math.floor(totalSeconds/60); const s=totalSeconds%60; return m+':'+String(s).padStart(2,'0'); };

  if (!statDefsReady) return <p style={{ color: COLORS.muted }}>Loading...</p>;
  if (!onCourt) return (
    <div>
      <h3>Pick Your 5 Starters</h3>
      <p style={{ color: COLORS.muted, fontSize: 13 }}>Tap exactly 5 players to begin the game.</p>
      <StarterPicker players={players} onConfirm={startWithLineup} />
    </div>
  );

  const oppDisplayName = opponent?.name || game.meta?.opponentName || 'OPP';
  const ourAbbr = 'BWD';
  const oppAbbr = opponent?.abbr || oppDisplayName.slice(0,4).toUpperCase();
  const courtPlayers = players.filter(p => onCourt.includes(p.id));

  const labelForPlayer = (pid) => {
    if (pid === 'OPP') return oppAbbr;
    if (pid === 'UNK') return '❓ Unknown';
    if (pid === 'TEAM') return 'TEAM';
    const p = players.find(pl => pl.id === pid);
    return p ? `#${p.number||'—'} ${(p.name||'').split(' ')[0]}` : '#?';
  };

  const editingAction = editingIdx != null ? actionHistory[editingIdx] : null;
  // Matching side buttons: 5 players + Unknown on the left, 6 actions on the right
  const sideBtn = { flex: 1, minHeight: 0, borderRadius: 7, cursor: 'pointer', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '1px 2px', overflow: 'hidden' };
  const actBtn = { ...sideBtn, background: 'rgba(255,255,255,0.07)', border: `1px solid ${COLORS.border}`, color: COLORS.text, fontWeight: 700, fontSize: 11 };
  const unknownCount = actionHistory.filter(a => a.playerId === 'UNK').length;
  const lastTimeout = timeoutLog.length > 0 ? timeoutLog[timeoutLog.length - 1] : null;

  // Period jump buttons: all regulation periods, plus any overtimes reached
  const periodJumpOptions = [];
  for (let p = 1; p <= Math.max(currentPeriod, gameFormat.periods); p++) {
    periodJumpOptions.push({ n: p, label: p > gameFormat.periods ? (p - gameFormat.periods > 1 ? 'OT' + (p - gameFormat.periods) : 'OT') : (gameFormat.periodLabel || 'Q').slice(0,1).toUpperCase() + p });
  }

  // Box score view options, in the order coaches read them: Q1, Q2, 1st Half, Q3, Q4, 2nd Half, OT, Final
  const periodWord = (p) => p > gameFormat.periods ? (p - gameFormat.periods > 1 ? 'OT' + (p - gameFormat.periods) : 'OT') : (gameFormat.periodLabel || 'Q').slice(0,1).toUpperCase() + p;
  const boxViewOptions = [];
  const evenPeriods = gameFormat.periods % 2 === 0;
  for (let p = 1; p <= gameFormat.periods; p++) {
    boxViewOptions.push({ key: 'p' + p, label: periodWord(p) });
    if (evenPeriods && p === gameFormat.periods / 2) boxViewOptions.push({ key: 'h1', label: '1st Half' });
    if (evenPeriods && p === gameFormat.periods) boxViewOptions.push({ key: 'h2', label: '2nd Half' });
  }
  for (let p = gameFormat.periods + 1; p <= currentPeriod; p++) boxViewOptions.push({ key: 'p' + p, label: periodWord(p) });
  boxViewOptions.push({ key: 'game', label: 'Final' });
  const boxStats = viewStats(boxView);
  const boxHasUnknown = Object.values(boxStats.UNK || {}).some(v => v > 0);
  const boxPlayers = boxHasUnknown ? [...players, { id: 'UNK', number: '?', name: 'Unknown' }] : players;
  // did not play: no minutes, no stats, not on the floor
  const finalDNP = (pid) => liveMinutesFor(pid) === 0 && !(onCourt || []).includes(pid) && Object.values(stats[pid] || {}).every(v => !v);
  const finalHasUnknown = Object.values(stats.UNK || {}).some(v => v > 0);

  // Possessions (built from the play log)
  // Which five of ours were on the floor for the tag at index i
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
    const win = window.open('', '_blank');
    if (!win) return;
    win.document.write(`<!DOCTYPE html><html><head><title>Possessions</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box;}body{font-family:Inter,sans-serif;color:#1a1a1a;margin:0;padding:16px;}table{width:100%;border-collapse:collapse;}@page{margin:10mm;}</style></head><body>${el.outerHTML}</body></html>`);
    win.document.close();
    win.focus();
    setTimeout(() => { win.print(); }, 500);
  };

  // Small round foul-count badge (number only)
  const foulCircle = (pf) => {
    const fc = foulBadgeColors(pf);
    return (
      <span style={{ background: fc.bg, color: fc.fg, fontSize: 9, fontWeight: 900, lineHeight: 1, width: 14, height: 14, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', border: '1px solid rgba(0,0,0,0.4)', flexShrink: 0 }}>{pf}</span>
    );
  };

  const renderTimeoutBtn = (side, abbrLabel) => {
    const used = toUsed(side);
    const left = toAllot - used;
    const over = left < 0;
    const dotCount = Math.max(toAllot, used);
    return (
      <button onClick={() => callTimeout(side)} style={{ flex: 1, padding: '6px 4px', borderRadius: 8, cursor: 'pointer', textAlign: 'center', background: over ? COLORS.redBg : 'rgba(255,255,255,0.07)', border: `2px solid ${over ? COLORS.red : COLORS.gold}`, color: '#ffffff', fontWeight: 800 }}>
        <div style={{ fontSize: 11, letterSpacing: 0.5, lineHeight: 1.1 }}>⏱ {abbrLabel} TIMEOUT · {over ? 'OVER' : `${left} left`}</div>
        <div style={{ display: 'flex', justifyContent: 'center', gap: 4, marginTop: 4 }}>
          {Array.from({ length: dotCount }).map((_, i) => (
            <span key={i} style={{ width: 10, height: 10, borderRadius: '50%', background: i < left ? COLORS.gold : (i >= toAllot ? COLORS.red : 'rgba(255,255,255,0.18)'), border: '1px solid rgba(255,255,255,0.4)' }} />
          ))}
        </div>
      </button>
    );
  };

  // Team foul box: big number, dots, and bonus status
  const renderTeamFoulBox = (side, abbrLabel) => {
    const n = teamFouls(side);
    const inBonus = n >= foulBonusAt;
    const oneAway = n === foulBonusAt - 1;
    const color = inBonus ? '#dc2626' : oneAway ? '#f97316' : COLORS.gold;
    const dotCount = Math.max(foulBonusAt, n);
    return (
      <div style={{ flex: 1, padding: '5px 4px', borderRadius: 8, textAlign: 'center', background: inBonus ? COLORS.redBg : 'rgba(255,255,255,0.07)', border: `2px solid ${color}`, color: '#ffffff', fontWeight: 800 }}>
        <div style={{ fontSize: 11, letterSpacing: 0.5, lineHeight: 1.1 }}>{abbrLabel} FOULS · <span style={{ fontSize: 15, fontWeight: 900 }}>{n}</span></div>
        <div style={{ display: 'flex', justifyContent: 'center', gap: 3, marginTop: 4 }}>
          {Array.from({ length: dotCount }).map((_, i) => (
            <span key={i} style={{ width: 9, height: 9, borderRadius: '50%', background: i < n ? (i >= foulBonusAt - 1 ? '#dc2626' : (oneAway || inBonus ? '#f97316' : COLORS.gold)) : 'rgba(255,255,255,0.18)', border: '1px solid rgba(255,255,255,0.4)' }} />
          ))}
        </div>
        <div style={{ fontSize: 10, fontWeight: 900, marginTop: 3, minHeight: 12, color: inBonus ? '#f87171' : '#fb923c' }}>{inBonus ? 'BONUS · 2 SHOTS' : oneAway ? '1 TO BONUS' : ''}</div>
      </div>
    );
  };

  return (
    <div>
      {/* Foul pop-up */}
      {foulToast && (() => {
        const c = foulBadgeColors(foulToast.count);
        const isOpp = foulToast.pid === 'OPP';
        const isTeamish = isOpp || foulToast.pid === 'UNK';
        const out = !isTeamish && foulToast.count >= FOUL_OUT;
        const warn = !isTeamish && foulToast.count === FOUL_OUT - 1;
        const teamBonus = foulToast.team >= foulBonusAt;
        return (
          <div style={{ position: 'fixed', top: 12, left: 0, right: 0, display: 'flex', justifyContent: 'center', zIndex: 130, pointerEvents: 'none' }}>
            <div style={{ background: 'rgba(10,20,40,0.97)', border: `3px solid ${c.bg === 'rgba(255,255,255,0.25)' ? COLORS.gold : c.bg}`, borderRadius: 12, padding: '10px 18px', textAlign: 'center', boxShadow: '0 6px 24px rgba(0,0,0,0.6)' }}>
              <div style={{ fontSize: 14, fontWeight: 800, color: '#ffffff' }}>{labelForPlayer(foulToast.pid)} · PF {foulToast.count}</div>
              {(out || warn) && <div style={{ fontSize: 12, fontWeight: 900, color: out ? '#f87171' : '#fb923c', marginTop: 2 }}>{out ? 'FOULED OUT' : '1 more = out'}</div>}
              <div style={{ fontSize: 12, fontWeight: 800, color: teamBonus ? '#f87171' : '#cbd5e1', marginTop: 2 }}>Team fouls: {foulToast.team}{teamBonus ? ' · BONUS' : ''}</div>
            </div>
          </div>
        );
      })()}

      {/* Assist / rebound follow-up prompt */}
      {followUp && (() => {
        const isAst = followUp.type === 'ast';
        const accent = isAst ? COLORS.green : COLORS.gold;
        const pickBtn = { padding: '14px 6px', borderRadius: 9, fontWeight: 800, fontSize: 14, cursor: 'pointer', background: COLORS.navyDark, color: COLORS.text, border: `2px solid ${COLORS.border}`, textAlign: 'center' };
        return (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 125, padding: 12 }}>
            <div style={{ background: COLORS.navyMid, color: COLORS.text, border: `2px solid ${accent}`, borderRadius: 12, padding: 16, width: '100%', maxWidth: 340, maxHeight: '88vh', overflowY: 'auto' }}>
              <div style={{ fontWeight: 900, fontSize: 17, color: accent, marginBottom: 2 }}>{isAst ? 'Assist?' : 'Rebound?'}</div>
              <div style={{ fontSize: 12, color: COLORS.muted, marginBottom: 12 }}>
                {isAst ? `${labelForPlayer(followUp.shooter)} made it` : `${followUp.side === 'us' ? ourAbbr.slice(0,4) : oppAbbr.slice(0,4)} missed`}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 10 }}>
                {isAst && courtPlayers.filter(p => p.id !== followUp.shooter).map(p => (
                  <button key={p.id} onClick={() => pickFollowUp(p.id, 'AST')} style={pickBtn}>#{p.number||'—'} {(p.name||'').split(' ')[0]}</button>
                ))}
                {isAst && followUp.shooter !== 'UNK' && (
                  <button onClick={() => pickFollowUp('UNK', 'AST')} style={{ ...pickBtn, borderStyle: 'dashed', borderColor: '#f97316' }}>❓ Unknown</button>
                )}
                {!isAst && courtPlayers.map(p => (
                  <button key={p.id} onClick={() => pickFollowUp(p.id, followUp.side === 'us' ? 'O' : 'D')} style={pickBtn}>#{p.number||'—'} {(p.name||'').split(' ')[0]}<div style={{ fontSize: 10, color: COLORS.muted, fontWeight: 700 }}>{followUp.side === 'us' ? 'OFF REB' : 'DEF REB'}</div></button>
                ))}
                {!isAst && (
                  <button onClick={() => pickFollowUp('UNK', followUp.side === 'us' ? 'O' : 'D')} style={{ ...pickBtn, borderStyle: 'dashed', borderColor: '#f97316' }}>❓ Unknown<div style={{ fontSize: 10, color: COLORS.muted, fontWeight: 700 }}>{followUp.side === 'us' ? 'OFF REB' : 'DEF REB'}</div></button>
                )}
                {!isAst && (
                  <button onClick={() => pickFollowUp('TEAM', followUp.side === 'us' ? 'O' : 'D')} style={{ ...pickBtn, gridColumn: '1 / -1', borderColor: COLORS.gold, background: COLORS.navy }}>🏀 TEAM REBOUND<div style={{ fontSize: 10, color: COLORS.muted, fontWeight: 700 }}>{followUp.side === 'us' ? 'out of bounds · we keep the ball' : 'out of bounds · we get the ball'}</div></button>
                )}
                {!isAst && (
                  <button onClick={() => pickFollowUp('OPP', followUp.side === 'us' ? 'D' : 'O')} style={{ ...pickBtn, borderColor: COLORS.red }}>{oppAbbr}<div style={{ fontSize: 10, color: COLORS.muted, fontWeight: 700 }}>{followUp.side === 'us' ? 'DEF REB' : 'OFF REB'}</div></button>
                )}
              </div>
              <button onClick={() => setFollowUp(null)} style={{ width: '100%', padding: 14, background: accent, color: COLORS.textDark, border: 'none', borderRadius: 9, fontWeight: 900, fontSize: 15, cursor: 'pointer' }}>{isAst ? 'No Assist' : 'No Rebound'}</button>
            </div>
          </div>
        );
      })()}

      <WorldCupScoreboard
        ourScore={ourScore} oppScore={oppScore}
        ourAbbr={ourAbbr} oppAbbr={oppAbbr}
        ourPrimary={COLORS.navy}
        oppPrimary={opponent?.primary_color || '#333'}
        oppSecondary={opponent?.secondary_color || '#888'}
        logo={logo} oppLogo={opponent?.logo_url}
        periodLabel={gameFormat.periodLabel}
        currentPeriod={currentPeriod}
        gameFormat={gameFormat}
        clockMinutes={clockMinutes}
        clockSeconds={clockSeconds}
        onClockClick={openClockEdit}
        isFinal={false}
        useFullName={false}
      />

      {/* Timeouts */}
      <div style={{ marginBottom: 8 }}>
        <div style={{ display: 'flex', gap: 6, alignItems: 'stretch' }}>
          {renderTimeoutBtn('us', ourAbbr.slice(0,4))}
          <select value={toAllot} onChange={e => setToAllot(Number(e.target.value))} title="Timeouts per team" style={{ width: 44, padding: '0 2px', background: COLORS.navyDark, color: COLORS.text, border: `1px solid ${COLORS.border}`, borderRadius: 8, fontSize: 14, fontWeight: 800, textAlign: 'center' }}>
            {[1,2,3,4,5,6,7,8].map(n => <option key={n} value={n}>{n}</option>)}
          </select>
          {renderTimeoutBtn('opp', oppAbbr.slice(0,4))}
        </div>
        {lastTimeout && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4, fontSize: 11, color: COLORS.muted }}>
            <span>Last: <span style={{ color: COLORS.text, fontWeight: 700 }}>{lastTimeout.team==='us' ? ourAbbr.slice(0,4) : oppAbbr.slice(0,4)}</span> · {gameFormat.periodLabel}{lastTimeout.period} · {lastTimeout.min}:{String(lastTimeout.sec).padStart(2,'0')}</span>
            <button onClick={undoTimeout} style={{ padding: '2px 8px', background: 'none', border: `1px solid ${COLORS.border}`, borderRadius: 6, color: COLORS.gold, fontSize: 10, fontWeight: 700, cursor: 'pointer' }}>↩ Undo timeout</button>
          </div>
        )}
      </div>

      {/* Team fouls */}
      <div style={{ display: 'flex', gap: 6, alignItems: 'stretch', marginBottom: 8 }}>
        {renderTeamFoulBox('us', ourAbbr.slice(0,4))}
        <div style={{ width: 44, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <select value={foulBonusAt} onChange={e => setFoulBonusAt(Number(e.target.value))} title="Bonus (2 shots) starts on this team foul" style={{ flex: 1, width: '100%', padding: '0 2px', background: COLORS.navyDark, color: COLORS.text, border: `1px solid ${COLORS.border}`, borderRadius: 8, fontSize: 13, fontWeight: 800, textAlign: 'center' }}>
            {[3,4,5,6,7,8,9,10].map(n => <option key={n} value={n}>{n}</option>)}
          </select>
          <select value={foulReset} onChange={e => setFoulReset(e.target.value)} title="Team fouls reset: Quarter, Half, or Game" style={{ flex: 1, width: '100%', padding: '0 2px', background: COLORS.navyDark, color: COLORS.gold, border: `1px solid ${COLORS.border}`, borderRadius: 8, fontSize: 13, fontWeight: 800, textAlign: 'center' }}>
            <option value="quarter">Q</option>
            <option value="half">H</option>
            <option value="game">G</option>
          </select>
        </div>
        {renderTeamFoulBox('opp', oppAbbr.slice(0,4))}
      </div>

      {editingClock && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 16 }}>
          <div style={{ background: COLORS.navyMid, color: COLORS.text, border: `1px solid ${COLORS.border}`, borderRadius: 12, padding: 20, width: '100%', maxWidth: 320, maxHeight: '85vh', overflowY: 'auto' }}>
            <div style={{ fontWeight: 700, marginBottom: 10 }}>Set Clock - {gameFormat.periodLabel} {currentPeriod}</div>
            <div style={{ marginBottom: 14 }}>
              <ClockSelect minutes={editMin} seconds={editSec} periodMinutes={periodMinutes} onChange={(m, s) => { setEditMin(m); setEditSec(s); }} COLORS={COLORS} />
            </div>
            <button onClick={saveClockEdit} style={{ width: '100%', padding: 10, background: COLORS.gold, color: COLORS.textDark, border: 'none', borderRadius: 8, fontWeight: 700, marginBottom: 8, cursor: 'pointer' }}>Save Clock Time</button>
            <button onClick={advancePeriod} style={{ width: '100%', padding: 10, background: COLORS.greenBg, color: COLORS.green, border: `1px solid ${COLORS.green}`, borderRadius: 8, fontWeight: 700, marginBottom: 8, cursor: 'pointer' }}>End {gameFormat.periodLabel} {currentPeriod} → Start {currentPeriod >= gameFormat.periods ? 'OT' : gameFormat.periodLabel+' '+(currentPeriod+1)}</button>
            <div style={{ fontSize: 11, color: COLORS.muted, fontWeight: 700, marginBottom: 6, textTransform: 'uppercase' }}>Jump to period</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
              {periodJumpOptions.map(o => {
                const sel = o.n === currentPeriod;
                return (
                  <button key={o.n} onClick={() => goToPeriod(o.n)} style={{ flex: '1 1 40px', padding: '10px 4px', borderRadius: 8, fontWeight: 800, fontSize: 14, cursor: 'pointer', background: sel ? COLORS.gold : COLORS.navyDark, color: sel ? COLORS.textDark : COLORS.text, border: `2px solid ${sel ? COLORS.gold : COLORS.border}` }}>{o.label}</button>
                );
              })}
            </div>
            <button onClick={() => { setDraftFormat(gameFormat); setEditingFormat(true); }} style={{ width: '100%', padding: 10, background: 'none', border: `1px solid ${COLORS.gold}`, color: COLORS.gold, borderRadius: 8, fontWeight: 700, marginBottom: 8, cursor: 'pointer' }}>▼ Edit Game Format</button>
            <button onClick={() => (resetArmed ? resetTimeAndLineup() : setResetArmed(true))} style={{ width: '100%', padding: 10, background: resetArmed ? COLORS.red : COLORS.redBg, border: `1px solid ${COLORS.red}`, color: resetArmed ? '#ffffff' : COLORS.red, borderRadius: 8, fontWeight: 700, marginBottom: 8, cursor: 'pointer' }}>{resetArmed ? 'Tap again to reset everything' : '⚠ Reset clock, lineup & minutes'}</button>
            {resetArmed && <div style={{ fontSize: 11, color: COLORS.muted, marginBottom: 8 }}>Back to Q1 full clock, no minutes, no timeouts, and you pick starters again. Your tags are kept.</div>}
            <button onClick={() => setEditingClock(false)} style={{ width: '100%', padding: 10, background: 'none', border: `1px solid ${COLORS.border}`, color: COLORS.text, borderRadius: 8, cursor: 'pointer' }}>Cancel</button>
          </div>
        </div>
      )}

      {editingFormat && draftFormat && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 110, padding: 16 }}>
          <div style={{ background: COLORS.navyMid, color: COLORS.text, border: `1px solid ${COLORS.border}`, borderRadius: 12, padding: 20, width: '100%', maxWidth: 320, maxHeight: '85vh', overflowY: 'auto' }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>Edit Game Format</div>
            <FormatPicker value={draftFormat} onChange={setDraftFormat} />
            <button onClick={() => { setGameFormat(draftFormat); setEditingFormat(false); setDraftFormat(null); }} style={{ width: '100%', padding: 11, background: COLORS.gold, color: COLORS.textDark, border: 'none', borderRadius: 8, fontWeight: 800, fontSize: 14, cursor: 'pointer', marginTop: 14 }}>Apply</button>
            <button onClick={() => { setEditingFormat(false); setDraftFormat(null); }} style={{ width: '100%', padding: 10, background: 'none', border: `1px solid ${COLORS.border}`, color: COLORS.text, borderRadius: 8, cursor: 'pointer', marginTop: 8 }}>Cancel</button>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: 6, marginBottom: 8, height: 236, alignItems: 'stretch' }}>
        <div style={{ width: 72, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {courtPlayers.map(p => {
            const sel = selectedPlayer === p.id;
            const eff = calcEff(statsFor(p.id));
            const pf = foulsFor(p.id);
            return (
              <button key={p.id} onClick={() => setSelectedPlayer(sel ? null : p.id)} style={{ ...sideBtn, border: sel ? `2px solid ${COLORS.gold}` : '1px solid #ccc', background: sel ? COLORS.goldLight : COLORS.playerBtnBg, color: sel ? COLORS.textDark : COLORS.playerBtnText }}>
                <div style={{ fontSize: 11, fontWeight: 900, lineHeight: 1.2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>#{p.number||'—'} {(p.name||'').split(' ')[0]}</div>
                <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 4, marginTop: 1 }}>
                  {pf > 0 && foulCircle(pf)}
                  <span style={{ fontSize: 9, fontWeight: 700, color: sel ? COLORS.textDark : (eff>=0?COLORS.green:COLORS.red) }}>{eff>=0?'+':''}{eff}</span>
                  <span style={{ fontSize: 8, color: sel ? COLORS.textDark : COLORS.muted }}>{fmtMin(liveMinutesFor(p.id))}</span>
                </div>
              </button>
            );
          })}
          {(() => {
            const sel = selectedPlayer === 'UNK';
            const eff = calcEff(statsFor('UNK'));
            const pf = foulsFor('UNK');
            return (
              <button onClick={() => setSelectedPlayer(sel ? null : 'UNK')} style={{ ...sideBtn, border: sel ? `2px solid ${COLORS.gold}` : '1px solid #ccc', background: sel ? COLORS.goldLight : COLORS.playerBtnBg, color: sel ? COLORS.textDark : COLORS.playerBtnText }}>
                <div style={{ fontSize: 11, fontWeight: 900, lineHeight: 1.2, whiteSpace: 'nowrap' }}>❓ Unknown</div>
                <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 4, marginTop: 1 }}>
                  {pf > 0 && foulCircle(pf)}
                  <span style={{ fontSize: 9, fontWeight: 700, color: sel ? COLORS.textDark : (eff>=0?COLORS.green:COLORS.red) }}>{eff>=0?'+':''}{eff}</span>
                </div>
              </button>
            );
          })()}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <MiniCourtTappable courtColor={court} laneColor={lane} onTap={handleCourtTap} pendingShot={pendingShot} onConfirmShot={confirmShot} onCancelShot={() => setPendingShot(null)} COLORS={COLORS} />
        </div>
        <div style={{ width: 72, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <button onClick={() => setSelectedPlayer(selectedPlayer === 'OPP' ? null : 'OPP')} style={{ ...sideBtn, flexDirection: 'row', gap: 4, fontWeight: 900, fontSize: 12, border: selectedPlayer==='OPP' ? `2px solid ${COLORS.gold}` : '1px solid #ccc', background: selectedPlayer==='OPP' ? COLORS.gold : COLORS.navyMid, color: selectedPlayer==='OPP' ? COLORS.textDark : COLORS.text }}>
            <span>{oppAbbr}</span>
            {foulsFor('OPP') > 0 && foulCircle(foulsFor('OPP'))}
          </button>
          <button onClick={openSubs} style={actBtn}>🔄 Subs</button>
          <button onClick={() => { setBoxView('game'); setShowLiveBoxScore(true); }} style={actBtn}>📊 Box</button>
          <button onClick={() => setShowShotChart(true)} style={actBtn}>🎯 Shots</button>
          <button onClick={saveGame} style={{ ...actBtn, background: 'rgba(200,168,75,0.1)', border: `1px solid ${COLORS.gold}`, color: COLORS.gold }}>💾 Save</button>
          <button onClick={() => setConfirmingEnd(true)} style={{ ...actBtn, background: COLORS.redBg, border: `1px solid ${COLORS.red}`, color: COLORS.red }}>🏁 End</button>
        </div>
      </div>

      {/* Bench: tap a court player, then a bench player to sub */}
      {players.some(p => !onCourt.includes(p.id)) && (
        <div style={{ marginBottom: 8 }}>
          <div style={{ fontSize: 10, color: COLORS.muted, fontWeight: 700, marginBottom: 3 }}>
            BENCH · {selectedPlayer && onCourt.includes(selectedPlayer) ? `tap who comes in for ${labelForPlayer(selectedPlayer)}` : 'select a court player, then tap a bench player to sub'}
          </div>
          <div style={{ display: 'flex', gap: 5, overflowX: 'auto', paddingBottom: 2 }}>
            {players.filter(p => !onCourt.includes(p.id)).map(p => {
              const armed = !!(selectedPlayer && onCourt.includes(selectedPlayer));
              return (
                <button key={p.id} onClick={() => benchTap(p.id)} style={{ flexShrink: 0, padding: '7px 10px', borderRadius: 8, border: armed ? `2px solid ${COLORS.green}` : `1px solid ${COLORS.border}`, background: armed ? COLORS.greenBg : COLORS.navyDark, color: COLORS.text, fontWeight: 800, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                  #{p.number || '—'} {(p.name || '').split(' ')[0]}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
        {onBack && <button onClick={onBack} style={{ padding: '4px 10px', fontSize: 11, background: 'none', border: `1px solid ${COLORS.border}`, color: COLORS.muted, borderRadius: 6, cursor: 'pointer' }}>← {backLabel || 'Back'}</button>}
        <button onClick={() => { setPossView('game'); setShowPoss(true); }} style={{ marginLeft: 'auto', padding: '4px 10px', fontSize: 11, fontWeight: 800, background: 'none', border: `1px solid ${COLORS.gold}`, color: COLORS.gold, borderRadius: 6, cursor: 'pointer' }}>📈 Possessions</button>
        <button onClick={togglePrompts} title="Ask for the assist after a make and the rebound after a miss" style={{ padding: '4px 10px', fontSize: 11, fontWeight: 800, background: promptsOn ? COLORS.goldLight : 'none', border: `1px solid ${promptsOn ? COLORS.gold : COLORS.border}`, color: promptsOn ? COLORS.gold : COLORS.muted, borderRadius: 6, cursor: 'pointer' }}>⚡ Ast/Reb prompts: {promptsOn ? 'ON' : 'OFF'}</button>
      </div>

      {/* Play log — tap any entry to edit or delete it */}
      {actionHistory.length > 0 && (
        <div style={{ marginBottom: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 3 }}>
            <span style={{ fontSize: 10, color: COLORS.muted, fontWeight: 700 }}>PLAY LOG · {actionHistory.length} tags · score shown as {ourAbbr.slice(0,4)}–{oppAbbr.slice(0,4)} · tap one to edit{unknownCount > 0 && <span style={{ color: '#fb923c', marginLeft: 6 }}>· ❓ {unknownCount} to assign</span>}</span>
            <button onClick={() => setLogExpanded(v => !v)} style={{ padding: '2px 8px', background: 'none', border: `1px solid ${COLORS.border}`, borderRadius: 6, color: COLORS.gold, fontSize: 10, fontWeight: 700, cursor: 'pointer' }}>{logExpanded ? '▼ Collapse' : '▲ Expand'}</button>
          </div>
          <div ref={playLogRef} style={{ height: logExpanded ? 240 : 52, overflowY: 'auto', borderRadius: 6, background: 'rgba(255,255,255,0.04)', border: `1px solid ${COLORS.border}`, padding: '2px 4px' }}>
            {(() => {
              // running score after every tag, so every row can show where the game stood
              const scoreVal = { '2PM': 2, '3PM': 3, FTM: 1 };
              let us = 0, them = 0;
              const scoreAfter = actionHistory.map(a => {
                const v = scoreVal[a.key] || 0;
                if (a.playerId === 'OPP') them += v; else us += v;
                return [us, them];
              });
              const scoreBefore = (at) => (at > 0 && scoreAfter[at - 1]) ? scoreAfter[at - 1] : [0, 0];
              const nm = (ids) => ids.map(labelForPlayer).join(', ');
              const clk = (per, m, sc) => `${periodWord(per || 1)} ${m}:${String(sc || 0).padStart(2, '0')}`;
              // sub / period / timeout moments, placed between the tags they happened between
              const events = [];
              timeline.forEach((t, k) => {
                const after = k + 1 < timeline.length ? timeline[k + 1].onCourt : onCourt;
                const nextPeriod = k + 1 < timeline.length ? timeline[k + 1].period : currentPeriod;
                let kind = t.kind;
                if (!kind) kind = (nextPeriod !== t.period) ? 'period' : 'sub';
                if (kind === 'sub') {
                  const before = t.onCourt || [];
                  const aft = after || [];
                  const outIds = t.outIds || before.filter(id => !aft.includes(id));
                  const inIds = t.inIds || aft.filter(id => !before.includes(id));
                  if (outIds.length === 0 && inIds.length === 0) return;
                  const m = t.evMin != null ? t.evMin : t.min;
                  const sc = t.evSec != null ? t.evSec : t.sec;
                  events.push({ at: t.at, ord: 0, text: `🔄 SUB · ${clk(t.period, m, sc)}`, detail: `IN ${nm(inIds)}  ·  OUT ${nm(outIds)}`, lineup: aft.length ? `On floor: ${nm(aft)}` : '' });
                } else {
                  events.push({ at: t.at, ord: 0, text: `⏱ ${t.toPeriod ? periodWord(t.toPeriod) + ' starts' : 'Period change'}`, detail: `after ${clk(t.period, t.min, t.sec)}`, lineup: '' });
                }
              });
              timeoutLog.forEach(t => {
                if (t.at == null) return;
                events.push({ at: t.at, ord: 1, text: `⏱ TIMEOUT · ${t.team === 'opp' ? oppAbbr : ourAbbr.slice(0, 4)} · ${clk(t.period, t.min, t.sec)}`, detail: '', lineup: '' });
              });
              const rows = [];
              const pushEvents = (at) => events.filter(e => e.at === at).sort((a, b) => a.ord - b.ord).forEach((e, n) => {
                const sc = scoreBefore(at);
                rows.push(
                  <div key={`ev-${at}-${e.ord}-${n}`} style={{ padding: logExpanded ? '6px 8px' : '2px 6px', margin: '2px 0', borderRadius: 5, background: 'rgba(200,168,75,0.14)', border: `1px solid ${COLORS.gold}`, color: COLORS.gold, fontSize: logExpanded ? 11 : 10, fontWeight: 700 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>{e.text}</span><span>{sc[0]}–{sc[1]}</span></div>
                    {logExpanded && e.detail && <div style={{ fontWeight: 600, marginTop: 2, color: COLORS.text }}>{e.detail}</div>}
                    {logExpanded && e.lineup && <div style={{ fontWeight: 500, fontSize: 10, marginTop: 1, color: COLORS.muted }}>{e.lineup}</div>}
                  </div>
                );
              });
              actionHistory.forEach((a, i) => {
                pushEvents(i);
                const def = STAT_DEFS.find(d => d.key===a.key);
                const label = labelForPlayer(a.playerId);
                const isGreen = def ? def.value>=0 : true;
                const isLast = i===actionHistory.length-1;
                const madeScore = !!scoreVal[a.key];
                rows.push(
                  <div key={`${a.sid||a.playerId}-${a.key}-${i}`} onClick={() => openEdit(i)}
                    style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: logExpanded ? '7px 6px' : '2px 4px', marginBottom: logExpanded ? 2 : 0, borderRadius: 5, cursor: 'pointer', fontSize: logExpanded ? 12 : 11, fontWeight: isLast?800:600, color: isGreen?COLORS.statPosText:COLORS.statNegText, background: isLast?(isGreen?COLORS.statPosBg:COLORS.statNegBg):'rgba(255,255,255,0.03)', outline: a.playerId === 'UNK' ? '2px dashed #f97316' : 'none' }}>
                    <span><span style={{ color: COLORS.muted, marginRight: 6 }}>{i+1}.</span>{label}</span>
                    <span>{def?def.label:a.key}{a.loggedShot ? ' 📍' : ''}{madeScore ? <span style={{ marginLeft: 6, color: COLORS.gold, fontWeight: 800 }}>{scoreAfter[i][0]}–{scoreAfter[i][1]}</span> : null} ✎</span>
                  </div>
                );
              });
              pushEvents(actionHistory.length);
              return rows;
            })()}
          </div>
        </div>
      )}

      {/* Edit tag window */}
      {editingAction && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 120, padding: 12 }}>
          <div style={{ background: COLORS.navyMid, color: COLORS.text, border: `2px solid ${COLORS.gold}`, borderRadius: 12, padding: 16, width: '100%', maxWidth: 360, maxHeight: '88vh', overflowY: 'auto' }}>
            <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 2, color: COLORS.gold }}>Edit Tag #{editingIdx+1}</div>
            <div style={{ fontSize: 12, color: COLORS.muted, marginBottom: 12 }}>
              Currently: {labelForPlayer(editingAction.playerId)} — {(STAT_DEFS.find(d=>d.key===editingAction.key)||{}).label || editingAction.key}
              {editingAction.loggedShot ? ' (shot location stays the same)' : ''}
            </div>

            <div style={{ fontSize: 11, color: COLORS.muted, fontWeight: 700, marginBottom: 6, textTransform: 'uppercase' }}>Player</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
              {players.map(p => {
                const sel = editPlayerId === p.id;
                return <button key={p.id} onClick={() => setEditPlayerId(p.id)} style={{ padding: '8px 10px', borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: 'pointer', border: sel ? `2px solid ${COLORS.gold}` : `1px solid ${COLORS.border}`, background: sel ? COLORS.goldLight : COLORS.navyDark, color: sel ? COLORS.gold : COLORS.text }}>#{p.number||'—'} {(p.name||'').split(' ')[0]}</button>;
              })}
              <button onClick={() => setEditPlayerId('UNK')} style={{ padding: '8px 10px', borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: 'pointer', border: editPlayerId==='UNK' ? `2px solid ${COLORS.gold}` : '1px dashed #f97316', background: editPlayerId==='UNK' ? COLORS.goldLight : COLORS.navyDark, color: editPlayerId==='UNK' ? COLORS.gold : '#fb923c' }}>❓ Unknown</button>
              <button onClick={() => setEditPlayerId('OPP')} style={{ padding: '8px 10px', borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: 'pointer', border: editPlayerId==='OPP' ? `2px solid ${COLORS.gold}` : `1px solid ${COLORS.border}`, background: editPlayerId==='OPP' ? COLORS.goldLight : COLORS.navyDark, color: editPlayerId==='OPP' ? COLORS.gold : COLORS.text }}>{oppAbbr}</button>
            </div>

            <div style={{ fontSize: 11, color: COLORS.muted, fontWeight: 700, marginBottom: 6, textTransform: 'uppercase' }}>Stat</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 6, marginBottom: 16 }}>
              {STAT_DEFS.filter(d => editingAction.loggedShot ? SHOT_KEYS.includes(d.key) : !SHOT_KEYS.includes(d.key)).map(d => {
                const sel = editKey === d.key;
                const pos = d.value >= 0;
                return (
                  <button key={d.key} onClick={() => setEditKey(d.key)} style={{ padding: '8px 2px', borderRadius: 7, cursor: 'pointer', textAlign: 'center', fontWeight: 800, fontSize: 12, color: '#fff', background: pos ? COLORS.statPosBg : COLORS.statNegBg, border: sel ? `3px solid ${COLORS.gold}` : `2px solid ${pos ? COLORS.statPosBorder : COLORS.statNegBorder}`, opacity: sel ? 1 : 0.8 }}>
                    {d.abbr || d.label}
                  </button>
                );
              })}
            </div>

            <button onClick={saveEdit} style={{ width: '100%', padding: 12, background: COLORS.gold, color: COLORS.textDark, border: 'none', borderRadius: 8, fontWeight: 800, fontSize: 14, cursor: 'pointer', marginBottom: 8 }}>Save Change</button>
            <button onClick={deleteFromEdit} style={{ width: '100%', padding: 10, background: COLORS.redBg, color: COLORS.red, border: `1px solid ${COLORS.red}`, borderRadius: 8, fontWeight: 700, cursor: 'pointer', marginBottom: 8 }}>🗑 Delete This Tag</button>
            <button onClick={closeEdit} style={{ width: '100%', padding: 10, background: 'none', border: `1px solid ${COLORS.border}`, color: COLORS.text, borderRadius: 8, cursor: 'pointer' }}>Cancel</button>
          </div>
        </div>
      )}

      {(() => {
        const GREEN_KEYS = ["O","D","AST","STL","FTM"];
        const greenDefs = GREEN_KEYS.map(k => STAT_DEFS.find(d=>d.key===k)).filter(Boolean);
        const LIVE_KEYS = new Set([...GREEN_KEYS,"TO","AP","FTA","PF"]);
        const specialPosDefs = STAT_DEFS.filter(d => !LIVE_KEYS.has(d.key) && d.value>=0 && !['3PM','3PA','2PM','2PA'].includes(d.key));
        const specialNegDefs = STAT_DEFS.filter(d => !LIVE_KEYS.has(d.key) && d.value<0 && !['3PM','3PA','2PM','2PA'].includes(d.key));
        // High-contrast stat buttons: white text on the green/red backgrounds
        const btnStyle = (isGreen) => ({
          padding: '10px 2px',
          borderRadius: 7,
          cursor: 'pointer',
          textAlign: 'center',
          background: isGreen ? COLORS.statPosBg : COLORS.statNegBg,
          border: `2px solid ${isGreen ? COLORS.statPosBorder : COLORS.statNegBorder}`,
          color: '#ffffff',
          fontWeight: 800,
          textShadow: '0 1px 2px rgba(0,0,0,0.9)',
        });
        const labelStyle = { fontSize: 12, fontWeight: 800, color: '#ffffff', letterSpacing: 0.5, lineHeight: 1.1 };
        const countStyle = { fontSize: 22, fontWeight: 900, color: '#ffffff', lineHeight: 1.15 };
        const renderBtn = (def) => (
          <button key={def.key} onClick={() => tagStat(selectedPlayer, def.key)} disabled={!selectedPlayer} style={{ ...btnStyle(def.value>=0), opacity: selectedPlayer?1:0.85 }}>
            <div style={labelStyle}>{def.abbr}</div>
            <div style={countStyle}>{statsFor(selectedPlayer||'')[def.key]||0}</div>
          </button>
        );
        const toBtn = STAT_DEFS.find(d=>d.key==='TO');
        const pfBtn = STAT_DEFS.find(d=>d.key==='PF');
        const apBtn = STAT_DEFS.find(d=>d.key==='AP');
        const ftaBtn = STAT_DEFS.find(d=>d.key==='FTA');
        return (
          <div style={{ position: 'relative' }}>
            <div style={{ display: 'flex', gap: 10 }}>
              <div style={{ flex: 1, display: 'grid', gridTemplateColumns: 'repeat(2,1fr)', gap: 8, alignContent: 'start' }}>
                {greenDefs.map(renderBtn)}
                <button disabled={specialPosDefs.length===0||!selectedPlayer} onClick={() => setSpecialPicker(specialPicker==='pos'?null:'pos')} style={{ ...btnStyle(true), opacity:(selectedPlayer&&specialPosDefs.length>0)?1:0.85 }}>
                  <div style={{ ...labelStyle, fontSize: 11 }}>SPECIAL</div><div style={{ ...countStyle, fontSize: 20 }}>SP{specialPicker==='pos'?' ▲':''}</div>
                </button>
              </div>
              <div style={{ width: 1, background: COLORS.border, alignSelf: 'stretch' }} />
              <div style={{ flex: 1, display: 'grid', gridTemplateColumns: 'repeat(2,1fr)', gap: 8, alignContent: 'start' }}>
                {toBtn&&renderBtn(toBtn)}{pfBtn&&renderBtn(pfBtn)}{apBtn&&renderBtn(apBtn)}{ftaBtn&&renderBtn(ftaBtn)}
                <button disabled={specialNegDefs.length===0||!selectedPlayer} onClick={() => setSpecialPicker(specialPicker==='neg'?null:'neg')} style={{ ...btnStyle(false), opacity:(selectedPlayer&&specialNegDefs.length>0)?1:0.85 }}>
                  <div style={{ ...labelStyle, fontSize: 11 }}>SPECIAL</div><div style={{ ...countStyle, fontSize: 20 }}>SP{specialPicker==='neg'?' ▲':''}</div>
                </button>
                <button onClick={undoLastAction} disabled={actionHistory.length===0} style={{ padding: '10px 2px', borderRadius: 7, textAlign: 'center', fontWeight: 800, background: 'rgba(255,255,255,0.08)', border: `2px solid ${actionHistory.length===0?COLORS.border:COLORS.gold}`, color: '#ffffff', cursor: actionHistory.length===0?'default':'pointer', opacity: actionHistory.length===0?0.6:1, textShadow: '0 1px 2px rgba(0,0,0,0.9)' }}>
                  <div style={labelStyle}>UNDO</div><div style={countStyle}>↩</div>
                </button>
              </div>
            </div>
            {specialPicker==='pos' && (
              <div style={{ position: 'absolute', bottom: '100%', left: 0, marginBottom: 6, background: COLORS.navyMid, border: `2px solid ${COLORS.green}`, borderRadius: 10, padding: 8, zIndex: 50, minWidth: 170, maxHeight: '60vh', overflowY: 'auto', boxShadow: '0 -6px 24px rgba(0,0,0,0.5)' }}>
                <div style={{ fontSize: 10, fontWeight: 700, color: COLORS.muted, marginBottom: 6, textAlign: 'center' }}>Special (+)</div>
                {specialPosDefs.map(def => <button key={def.key} onClick={() => { setSpecialPicker(null); tagStat(selectedPlayer,def.key); }} disabled={!selectedPlayer} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', padding: '10px 10px', background: 'rgba(255,255,255,0.06)', border: 'none', borderRadius: 7, color: COLORS.text, fontSize: 12, fontWeight: 700, cursor: 'pointer', marginBottom: 6, opacity: selectedPlayer?1:0.5 }}><span>{def.label}</span><span style={{ color: COLORS.green, fontWeight: 900 }}>+{def.value}</span></button>)}
              </div>
            )}
            {specialPicker==='neg' && (
              <div style={{ position: 'absolute', bottom: '100%', right: 0, marginBottom: 6, background: COLORS.navyMid, border: `2px solid ${COLORS.red}`, borderRadius: 10, padding: 8, zIndex: 50, minWidth: 170, maxHeight: '60vh', overflowY: 'auto', boxShadow: '0 -6px 24px rgba(0,0,0,0.5)' }}>
                <div style={{ fontSize: 10, fontWeight: 700, color: COLORS.muted, marginBottom: 6, textAlign: 'center' }}>Special (-)</div>
                {specialNegDefs.map(def => <button key={def.key} onClick={() => { setSpecialPicker(null); tagStat(selectedPlayer,def.key); }} disabled={!selectedPlayer} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', padding: '10px 10px', background: 'rgba(255,255,255,0.06)', border: 'none', borderRadius: 7, color: COLORS.text, fontSize: 12, fontWeight: 700, cursor: 'pointer', marginBottom: 6, opacity: selectedPlayer?1:0.5 }}><span>{def.label}</span><span style={{ color: COLORS.red, fontWeight: 900 }}>{def.value}</span></button>)}
              </div>
            )}
          </div>
        );
      })()}

      {showSubs && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 12 }}>
          <div style={{ background: COLORS.navyMid, color: COLORS.text, border: `1px solid ${COLORS.border}`, borderRadius: 12, padding: 20, width: '100%', maxWidth: 340, maxHeight: '88vh', overflowY: 'auto' }}>
            <div style={{ fontWeight: 700, marginBottom: 10 }}>Substitutions</div>
            <div style={{ fontSize: 11, color: COLORS.gold, fontWeight: 800, marginBottom: 6, textTransform: 'uppercase' }}>Clock right now ({gameFormat.periodLabel} {currentPeriod})</div>
            <div style={{ marginBottom: 14 }}>
              <ClockSelect minutes={subMin} seconds={subSec} periodMinutes={periodMinutes} onChange={(m, s) => { setSubMin(m); setSubSec(s); }} COLORS={COLORS} />
            </div>
            {quickLineups.length > 0 && (
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 11, color: COLORS.gold, fontWeight: 800, marginBottom: 6, textTransform: 'uppercase' }}>One tap: switch to a lineup you used earlier</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {quickLineups.map((q, qi) => {
                    const nums = q.ids.map(id => { const pl = players.find(x => x.id === id); return pl ? (pl.number || '?') : '?'; });
                    return (
                      <button key={qi} onClick={() => goToLineup(q.ids)} style={{ padding: '8px 10px', borderRadius: 8, border: `1px solid ${COLORS.border}`, background: COLORS.navyDark, color: COLORS.text, fontWeight: 800, fontSize: 13, cursor: 'pointer', textAlign: 'left' }}>
                        {q.label ? q.label + ' · ' : ''}{nums.join(' · ')}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <div style={{ fontSize: 12, color: COLORS.muted, marginBottom: 6 }}>Sub OUT ({subOutIds.length} selected):</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
              {courtPlayers.map(p => <button key={p.id} onClick={() => toggleSubOut(p.id)} style={{ padding: '8px 10px', borderRadius: 8, border: subOutIds.includes(p.id)?`2px solid ${COLORS.red}`:`1px solid ${COLORS.border}`, background: subOutIds.includes(p.id)?COLORS.redBg:COLORS.navyDark, color: COLORS.text, cursor: 'pointer' }}>#{p.number||'—'} {p.name}{foulsFor(p.id) > 0 ? ` · PF ${foulsFor(p.id)}` : ''}</button>)}
            </div>
            <div style={{ fontSize: 12, color: COLORS.muted, marginBottom: 6 }}>Sub IN ({subInIds.length} selected):</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 16 }}>
              {players.filter(p=>!onCourt.includes(p.id)).map(p => <button key={p.id} onClick={() => toggleSubIn(p.id)} style={{ padding: '8px 10px', borderRadius: 8, border: subInIds.includes(p.id)?`2px solid ${COLORS.green}`:`1px solid ${COLORS.border}`, background: subInIds.includes(p.id)?COLORS.greenBg:COLORS.navyDark, color: COLORS.text, cursor: 'pointer' }}>#{p.number||'—'} {p.name}{foulsFor(p.id) > 0 ? ` · PF ${foulsFor(p.id)}` : ''}</button>)}
            </div>
            {subOutIds.length!==subInIds.length && (subOutIds.length>0||subInIds.length>0) && <div style={{ fontSize: 12, color: COLORS.gold, marginBottom: 10, textAlign: 'center' }}>Select the same number on each side</div>}
            <button onClick={confirmSub} disabled={subOutIds.length===0||subOutIds.length!==subInIds.length} style={{ width: '100%', padding: 10, background: (subOutIds.length>0&&subOutIds.length===subInIds.length)?COLORS.gold:COLORS.navyDark, color: (subOutIds.length>0&&subOutIds.length===subInIds.length)?COLORS.textDark:COLORS.muted, border: 'none', borderRadius: 8, fontWeight: 700, marginBottom: 8, cursor: 'pointer' }}>Confirm Sub at {subMin}:{String(subSec).padStart(2,'0')}</button>
            <button onClick={() => setShowSubs(false)} style={{ width: '100%', padding: 10, background: 'none', border: `1px solid ${COLORS.border}`, color: COLORS.text, borderRadius: 8, cursor: 'pointer' }}>Done</button>
          </div>
        </div>
      )}

      {confirmingEnd && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 }}>
          <div style={{ background: COLORS.navyMid, color: COLORS.text, border: `1px solid ${COLORS.border}`, borderRadius: 12, padding: 20, width: 300 }}>
            <div style={{ fontWeight: 700, marginBottom: 10 }}>End this game?</div>
            <div style={{ fontSize: 13, color: COLORS.muted, marginBottom: 16 }}>This marks the game as final. Players on the court are credited through 0:00.</div>
            {unknownCount > 0 && <div style={{ fontSize: 13, fontWeight: 800, color: '#fb923c', marginBottom: 14 }}>❓ {unknownCount} tag{unknownCount === 1 ? ' is' : 's are'} still Unknown. Assign them in the play log first so they count toward player stats.</div>}
            <button onClick={endGame} style={{ width: '100%', padding: 10, background: COLORS.red, color: COLORS.text, border: 'none', borderRadius: 8, fontWeight: 700, marginBottom: 8, cursor: 'pointer' }}>Yes, end game</button>
            <button onClick={() => setConfirmingEnd(false)} style={{ width: '100%', padding: 10, background: 'none', border: `1px solid ${COLORS.border}`, color: COLORS.text, borderRadius: 8, cursor: 'pointer' }}>Not yet</button>
          </div>
        </div>
      )}

      {showPoss && (() => {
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
                <button onClick={() => setShowPoss(false)} style={{ background: 'transparent', border: 'none', color: '#e8edf5', fontSize: 14, fontWeight: 700, cursor: 'pointer', padding: 6 }}>✕ Close</button>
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
      })()}

      {showLiveBoxScore && (
        <>
          <BoxScoreReport
            team={team} teamName={teamName} logo={logo}
            opponent={opponent||{name:game.meta?.opponentName}}
            players={boxPlayers}
            stats={boxStats}
            minutesLog={boxView === 'game' ? minutesLog : {}}
            checkInClock={boxView === 'game' ? checkInClock : {}}
            onCourt={boxView === 'game' ? onCourt : []}
            clockTotalSeconds={clockTotalSeconds}
            shotLog={viewShotLog(boxView)}
            actionLog={actionHistory.filter(a => periodInView(a.period || 1, boxView))}
            court={court} lane={lane}
            onClose={() => setShowLiveBoxScore(false)}
          />
          {/* View picker pinned to the bottom of the box score */}
          <div style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 400, background: 'rgba(10,20,40,0.97)', borderTop: `2px solid ${COLORS.gold}`, padding: '8px 8px calc(8px + env(safe-area-inset-bottom))', display: 'flex', gap: 6, overflowX: 'auto' }}>
            {boxViewOptions.map(o => {
              const sel = boxView === o.key;
              return (
                <button key={o.key} onClick={() => setBoxView(o.key)} style={{ flexShrink: 0, padding: '10px 14px', borderRadius: 8, fontWeight: 800, fontSize: 13, cursor: 'pointer', background: sel ? COLORS.gold : COLORS.navyDark, color: sel ? COLORS.textDark : '#ffffff', border: `2px solid ${sel ? COLORS.gold : COLORS.border}` }}>{o.label}</button>
              );
            })}
          </div>
        </>
      )}
      {showShotChart && <ShotChartView players={players} shotLog={shotLog} opponent={opponent||{name:game.meta?.opponentName}} court={court} lane={lane} onClose={() => setShowShotChart(false)} />}

      {showReport && (
        <div style={{ position: 'fixed', inset: 0, background: '#fff', color: COLORS.textDark, zIndex: 200, overflowY: 'auto', padding: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
            <button onClick={() => { setShowReport(false); onSaved(); }} style={{ padding: '8px 14px', border: '1px solid #ccc', borderRadius: 8, background: 'none', cursor: 'pointer' }}>Close</button>
            <button onClick={() => { setPossView('game'); setShowPoss(true); }} style={{ padding: '8px 14px', border: '1px solid #1a3a6b', color: '#1a3a6b', fontWeight: 800, borderRadius: 8, background: 'none', cursor: 'pointer' }}>📈 Possessions</button>
            <button onClick={() => { const content=document.getElementById('final-report-printable')?.innerHTML||''; const win=window.open('','_blank'); win.document.write(`<!DOCTYPE html><html><head><title>Game Report</title><style>*{margin:0;padding:0;box-sizing:border-box;}body{font-family:Inter,sans-serif;color:#1a1a1a;padding:20px;}table{width:100%;border-collapse:collapse;}th{background:#1a3a6b;color:#fff;padding:6px 4px;text-align:center;font-weight:700;font-size:9px;}td{padding:5px 4px;text-align:center;border-bottom:1px solid #dde3ef;font-size:10px;}tr:nth-child(even){background:#f0f4fa;}@page{size:landscape;margin:10mm;}</style></head><body>${content}</body></html>`); win.document.close(); win.focus(); setTimeout(()=>{win.print();win.close();},500); }} style={{ padding: '8px 14px', background: COLORS.gold, border: 'none', borderRadius: 8, fontWeight: 700, cursor: 'pointer' }}>🖨 Print / Save PDF</button>
          </div>
          <div id="final-report-printable">
            <h2 style={{ marginBottom: 4 }}>Final: {ourScore} - {oppScore}</h2>
            <div style={{ color: COLORS.muted, marginBottom: 6 }}>vs. {opponent?.name||game.meta?.opponentName||'—'} · {game.meta?.date||''}</div>
            <div style={{ color: COLORS.muted, marginBottom: 16, fontSize: 13 }}>Timeouts used: {ourAbbr.slice(0,4)} {toUsed('us')} · {oppAbbr.slice(0,4)} {toUsed('opp')}</div>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, marginBottom: 20 }}>
              <thead><tr style={{ background: COLORS.navy, color: COLORS.text }}><th style={{ padding: 6, textAlign: 'left' }}>Player</th><th style={{ padding: 6 }}>MIN</th><th style={{ padding: 6 }}>PTS</th><th style={{ padding: 6 }}>PF</th><th style={{ padding: 6 }}>EFF</th></tr></thead>
              <tbody>{[...players, ...(finalHasUnknown ? [{ id: 'UNK', number: '?', name: 'Unknown' }] : [])].filter(p => !finalDNP(p.id)).map(p => (<tr key={p.id} style={{ borderBottom: '1px solid #ddd' }}><td style={{ padding: 6 }}>#{p.number||'—'} {p.name}</td><td style={{ padding: 6, textAlign: 'center' }}>{fmtMin(liveMinutesFor(p.id))}</td><td style={{ padding: 6, textAlign: 'center' }}>{calcPts(statsFor(p.id))}</td><td style={{ padding: 6, textAlign: 'center' }}>{foulsFor(p.id)}</td><td style={{ padding: 6, textAlign: 'center', fontWeight: 700, color: calcEff(statsFor(p.id))>=0?COLORS.green:COLORS.red }}>{calcEff(statsFor(p.id))>=0?'+':''}{calcEff(statsFor(p.id))}</td></tr>))}{players.filter(p => finalDNP(p.id)).map(p => (<tr key={'dnp-'+p.id} style={{ borderBottom: '1px solid #ddd', color: '#8a94a6' }}><td style={{ padding: 6 }}>#{p.number||'—'} {p.name}</td><td colSpan={4} style={{ padding: 6, fontStyle: 'italic' }}>DNP</td></tr>))}</tbody>
            </table>
            <CourtSVG shots={shotLog.filter(s=>s.playerId!=='OPP')} interactive={false} courtColor={court} laneColor={lane} />
          </div>
        </div>
      )}
    </div>
  );
}

export default function GameScreen({ team, season, prefill, onPrefillConsumed }) {
  const { colors: COLORS, logo, teamName, abbr: teamAbbr } = useTheme();
  const [opponents, setOpponents] = useState([]);
  const [activeGame, setActiveGame] = useState(null);
  const [games, setGames] = useState([]);
  const [oppId, setOppId] = useState('');
  const [date, setDate] = useState('');
  const [formatKey, setFormatKey] = useState(GAME_FORMAT_PRESETS[0].key);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState(null);
  const [hudlCompareGame, setHudlCompareGame] = useState(null);

  const loadGames = () => {
    supabase.from('games').select('*, opponents(name)').eq('season_id', season.id).order('created_at', { ascending: false })
      .then(({ data, error }) => { if (!error) setGames(data); });
  };

  useEffect(() => {
    loadGames();
    supabase.from('opponents').select('*').eq('team_id', team.id).then(({ data, error }) => { if (!error) setOpponents(data); });
  }, [season.id, team.id]);

  useEffect(() => {
    if (prefill) { setOppId(prefill.opponentId||''); setDate(prefill.date||''); if (onPrefillConsumed) onPrefillConsumed(); }
  }, [prefill]);

  const deleteGame = async (gameId) => {
    const { error } = await supabase.from('games').delete().eq('id', gameId);
    if (!error) { setConfirmingDeleteId(null); loadGames(); } else alert('Error deleting: ' + error.message);
  };

  const startGame = async () => {
    if (!oppId) return;
    const opp = opponents.find(o => o.id===oppId);
    const format = GAME_FORMAT_PRESETS.find(f => f.key===formatKey) || GAME_FORMAT_PRESETS[0];
    const { data, error } = await supabase.from('games').insert({ season_id: season.id, opponent_id: oppId, meta: { opponentName: opp.name, date }, player_stats: {}, game_format: format }).select().single();
    if (!error) setActiveGame(data);
  };

  if (activeGame) return <ActiveGame team={team} game={activeGame} onSaved={() => { setActiveGame(null); loadGames(); }} onBack={() => { setActiveGame(null); loadGames(); }} backLabel="Back to Games" />;

  const inputStyle = { padding: '9px 10px', background: COLORS.navyDark, border: `1px solid ${COLORS.border}`, borderRadius: 7, color: COLORS.text, fontSize: 13 };

  return (
    <div>
      {hudlCompareGame && <HudlCompareModal game={hudlCompareGame} team={team} onClose={() => setHudlCompareGame(null)} onSaved={() => { loadGames(); }} />}
      <div style={{ border: `1px solid ${COLORS.border}`, background: COLORS.navyMid, padding: 16, marginBottom: 20, borderRadius: 10 }}>
        <h4 style={{ color: COLORS.gold, marginTop: 0, marginBottom: 12, fontSize: 13, textTransform: 'uppercase', letterSpacing: 1 }}>Start New Game</h4>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <select value={oppId} onChange={e => setOppId(e.target.value)} style={inputStyle}>
            <option value="">Select opponent…</option>
            {opponents.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
          <input type="date" value={date} onChange={e => setDate(e.target.value)} style={inputStyle} />
          <select value={formatKey} onChange={e => setFormatKey(e.target.value)} style={inputStyle}>
            {GAME_FORMAT_PRESETS.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}
          </select>
          <button onClick={startGame} style={{ padding: '9px 18px', background: COLORS.gold, border: 'none', borderRadius: 8, color: COLORS.textDark, fontWeight: 800, fontSize: 13, cursor: 'pointer' }}>Start Game →</button>
        </div>
      </div>
      <h4 style={{ color: COLORS.gold, marginBottom: 10, fontSize: 13, textTransform: 'uppercase', letterSpacing: 1 }}>Game Log</h4>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {games.map(g => {
          const opponentRecord = opponents.find(o => o.name===g.opponents?.name);
          return (
            <div key={g.id} style={{ border: `1px solid ${COLORS.border}`, borderRadius: 8, padding: 8, background: COLORS.navyMid }}>
              <MiniGameScoreboard game={g} opponentRecord={opponentRecord} COLORS={COLORS} logo={logo} teamName={teamName} teamAbbr={teamAbbr} />
              <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                {!g.is_final ? (
                  <button onClick={() => setActiveGame(g)} style={{ flex: 1, padding: 8, background: COLORS.gold, border: 'none', color: COLORS.textDark, borderRadius: 6, fontWeight: 800, fontSize: 12, cursor: 'pointer' }}>Continue Tagging</button>
                ) : (
                  <>
                    <button onClick={() => setActiveGame(g)} style={{ flex: 1, padding: 8, background: 'none', border: `1px solid ${COLORS.border}`, color: COLORS.text, borderRadius: 6, fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>View / Edit</button>
                    <button onClick={() => setHudlCompareGame(g)} style={{ padding: '8px 12px', background: 'rgba(255,106,0,0.12)', border: '1px solid #ff6a00', color: '#ff6a00', borderRadius: 6, fontWeight: 900, fontSize: 16, cursor: 'pointer' }}>H</button>
                  </>
                )}
                {confirmingDeleteId===g.id ? (
                  <>
                    <button onClick={() => deleteGame(g.id)} style={{ padding: '8px 10px', background: COLORS.red, color: COLORS.text, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>Confirm</button>
                    <button onClick={() => setConfirmingDeleteId(null)} style={{ padding: '8px 10px', background: 'none', border: `1px solid ${COLORS.border}`, color: COLORS.text, borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>Cancel</button>
                  </>
                ) : (
                  <button onClick={() => setConfirmingDeleteId(g.id)} style={{ padding: '8px 10px', background: 'none', border: `1px solid ${COLORS.border}`, color: COLORS.red, borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>Delete</button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {games.length === 0 && <p style={{ color: COLORS.muted }}>No games saved yet.</p>}
    </div>
  );
}
