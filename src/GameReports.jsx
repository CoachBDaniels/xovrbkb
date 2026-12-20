import { useEffect, useMemo, useState } from 'react';
import { supabase } from './supabaseClient';
import { useTheme } from './ThemeContext';
import { CourtSVG, computePossessions, pointsOffTurnovers, inferMissingRebounds, secondChancePoints } from './GameReports';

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
    return { p, t, minSec, dnp, pts: t.pts };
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
const RATING_COLOR = { Super: '#4ade80', Good: '#a3e635', Okay: '#fbbf24', 'Needs work': '#f87171' };

export default function GameReportScreen({ team, game, onBack }) {
  const { colors: C, teamName, logo, court, lane } = useTheme();
  const [players, setPlayers] = useState([]);
  const [opponent, setOpponent] = useState(null);
  const [tab, setTab] = useState('report');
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
  ];
  const played = R.lines.filter(l => !l.dnp).sort((a, b) => b.pts - a.pts || b.minSec - a.minSec);
  const dnps = R.lines.filter(l => l.dnp);
  const teamLine = (t, minSec) => ({ t, pts: t.pts, minSec });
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
                {COLS.map(c => <td key={c[0]} style={{ ...td, fontWeight: 800 }}>{c[0] === 'MIN' ? '' : c[1](teamLine(R.us))}</td>)}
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
      <CourtSVG shots={R.shotLog.filter(s => (s.playerId === 'OPP') === isOpp && typeof s.x === 'number')} courtColor={court} laneColor={lane} />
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
          <CourtSVG shots={pShots} courtColor={court} laneColor={lane} />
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

  return (
    <div style={{ paddingBottom: 40 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <button onClick={onBack} style={{ background: 'rgba(255,255,255,0.07)', border: 'none', color: C.text, borderRadius: 999, padding: '8px 14px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>← Back</button>
        {logo && <img src={logo} alt="" style={{ width: 28, height: 28, borderRadius: 7, objectFit: 'cover' }} />}
      </div>
      {header}
      <Seg value={tab} onChange={setTab} options={[['report', 'Report'], ['box', 'Box score'], ['insights', 'Insights'], ['stats', 'Stats']]} />
      <div style={{ marginTop: 14 }}>
        {tab === 'report' && reportTab}
        {tab === 'box' && boxTab}
        {tab === 'insights' && insightsTab}
        {tab === 'stats' && statsTab}
      </div>
    </div>
  );
}
