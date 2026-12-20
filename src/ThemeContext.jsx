import { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { supabase } from './supabaseClient';
import { COLORS as STATIC_COLORS } from './theme';

// Live theme state shared across the whole app. Starts with the static fallback
// colors from theme.js, then gets overwritten with whatever's saved in
// theme_settings once a team is selected. refreshTheme() re-fetches on demand
// so the Save button in ThemeSettingsScreen can push live updates everywhere
// without needing a full page reload.

const ThemeContext = createContext({
  colors: STATIC_COLORS,
  logo: null,
  homeLogo: null,
  homeLogoSize: 96,
  homeBg: null,
  teamName: 'Briarwood Lions',
  abbr: 'BCS',
  court: '#c8922a',
  lane: '#a06414',
  refreshTheme: () => {},
});

export function useTheme() {
  return useContext(ThemeContext);
}

function mergeColors(saved) {
  if (!saved) return STATIC_COLORS;
  return {
    ...STATIC_COLORS,
    navy: saved.navy || STATIC_COLORS.navy,
    navyDark: saved.navyDark || STATIC_COLORS.navyDark,
    navyMid: saved.navyMid || STATIC_COLORS.navyMid,
    border: saved.border || STATIC_COLORS.border,
    gold: saved.gold || STATIC_COLORS.gold,
    text: saved.text || STATIC_COLORS.text,
    muted: saved.muted || STATIC_COLORS.muted,
    green: saved.green || STATIC_COLORS.green,
    red: saved.red || STATIC_COLORS.red,
    goldLight: saved.goldLight || STATIC_COLORS.goldLight,
    statPosBg: saved.statPosBg || STATIC_COLORS.statPosBg,
    statPosBorder: saved.statPosBorder || STATIC_COLORS.statPosBorder,
    statPosText: saved.statPosText || STATIC_COLORS.statPosText,
    statNegBg: saved.statNegBg || STATIC_COLORS.statNegBg,
    statNegBorder: saved.statNegBorder || STATIC_COLORS.statNegBorder,
    statNegText: saved.statNegText || STATIC_COLORS.statNegText,
    playerBtnBg: saved.playerBtnBg || STATIC_COLORS.playerBtnBg,
    playerBtnText: saved.playerBtnText || STATIC_COLORS.playerBtnText,
    redBg: STATIC_COLORS.redBg,
    greenBg: STATIC_COLORS.greenBg,
    textDark: STATIC_COLORS.textDark,
  };
}

// ---------------------------------------------------------------------------
// Modern "skin": one global stylesheet built from the live theme colors, so every
// screen gets softer glass surfaces, hairline borders, rounder corners, glossy
// primary buttons and smoother taps, and it all follows whatever colors are
// chosen in Theme settings. Matching is done on the colors the screens already
// use, so no screen has to be touched.
// ---------------------------------------------------------------------------
const toRgb = (hex) => {
  if (typeof hex !== 'string') return null;
  const m = hex.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
};
const rgbStr = (a) => `rgb(${a[0]}, ${a[1]}, ${a[2]})`;
const rgba = (a, o) => `rgba(${a[0]}, ${a[1]}, ${a[2]}, ${o})`;

export function buildSkinCss(c) {
  const gold = toRgb(c.gold), navy = toRgb(c.navy), dark = toRgb(c.navyDark), mid = toRgb(c.navyMid), bord = toRgb(c.border);
  if (!gold || !navy || !dark || !mid || !bord) return '';
  const G = rgbStr(gold), N = rgbStr(navy), D = rgbStr(dark), M = rgbStr(mid), B = rgbStr(bord);
  const bg = (col) => `[style*="background: ${col}"], [style*="background-color: ${col}"]`;
  return `
html { -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; text-rendering: optimizeLegibility; }
body, button, input, select, textarea { font-family: Inter, -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'SF Pro Text', system-ui, 'Segoe UI', Roboto, sans-serif !important; }
table, td, th { font-variant-numeric: tabular-nums; }
[style*="font-family: sans-serif"] { font-family: Inter, -apple-system, BlinkMacSystemFont, 'SF Pro Display', system-ui, 'Segoe UI', Roboto, sans-serif !important; }

/* page backdrop: soft color glows instead of a flat fill */
div[style*="min-height: 100vh"] {
  background-image:
    radial-gradient(900px 520px at 12% -8%, ${rgba(gold, 0.13)}, transparent 62%),
    radial-gradient(800px 480px at 100% 4%, ${rgba(navy, 0.55)}, transparent 60%),
    radial-gradient(700px 420px at 50% 112%, ${rgba(navy, 0.45)}, transparent 62%) !important;
  background-attachment: fixed !important;
}

/* top bar: frosted glass with a hairline instead of a thick gold rule */
[style*="border-bottom: 3px solid ${G}"] {
  background-image: linear-gradient(180deg, ${rgba([255,255,255], 0.07)}, ${rgba([255,255,255], 0.01)}) !important;
  border-bottom: 1px solid ${rgba(gold, 0.32)} !important;
  box-shadow: 0 10px 30px -14px rgba(0,0,0,0.7) !important;
}

/* hairline borders */
[style*="1px solid ${B}"] { border-color: rgba(255,255,255,0.10) !important; }
[style*="1px solid ${G}"] { border-color: ${rgba(gold, 0.42)} !important; }
[style*="1px dashed ${G}"] { border-color: ${rgba(gold, 0.45)} !important; }

/* glass cards */
${bg(M)} {
  background-image: linear-gradient(160deg, ${rgba([255,255,255], 0.075)}, ${rgba([255,255,255], 0.02)}) !important;
  box-shadow: inset 0 1px 0 ${rgba([255,255,255], 0.07)}, 0 10px 28px -16px rgba(0,0,0,0.75);
}
${bg(D)} { background-image: linear-gradient(180deg, ${rgba([255,255,255], 0.035)}, ${rgba([255,255,255], 0.015)}) !important; }

/* rounder corners */
div[style*="border-radius: 6px"], div[style*="border-radius: 7px"], div[style*="border-radius: 8px"] { border-radius: 14px !important; }
div[style*="border-radius: 10px"], div[style*="border-radius: 12px"] { border-radius: 18px !important; }
button, input, select, textarea { border-radius: 12px !important; }
button[style*="border-radius: 50%"], button[style*="border-radius: 999px"] { border-radius: 999px !important; }

/* buttons: smooth, tactile */
button { transition: transform .12s ease, filter .18s ease, background-color .2s ease, border-color .2s ease, box-shadow .2s ease; -webkit-tap-highlight-color: transparent; }
button:not(:disabled):active { transform: scale(0.965); filter: brightness(1.18); }
button:disabled { cursor: not-allowed; }
button:not([style*="box-shadow"]):not([style*="background: none"]) { box-shadow: inset 0 1px 0 ${rgba([255,255,255], 0.07)}, 0 6px 16px -10px rgba(0,0,0,0.8); }

/* primary (accent-filled) buttons get a glossy lift */
button${bg(G).split(',').map(s => s.trim()).join(', button')} {
  background-image: linear-gradient(180deg, ${rgba([255,255,255], 0.30)}, ${rgba([255,255,255], 0)} 58%) !important;
  border-color: transparent !important;
  box-shadow: inset 0 1px 0 ${rgba([255,255,255], 0.45)}, 0 8px 22px -8px ${rgba(gold, 0.7)} !important;
}

/* inputs */
input, select, textarea { background-image: linear-gradient(180deg, ${rgba([255,255,255], 0.04)}, ${rgba([255,255,255], 0.01)}); transition: border-color .2s ease, box-shadow .2s ease; }
input:focus, select:focus, textarea:focus { outline: none; border-color: ${rgba(gold, 0.8)} !important; box-shadow: 0 0 0 3px ${rgba(gold, 0.18)}; }
button:focus-visible { outline: 2px solid ${rgba(gold, 0.75)}; outline-offset: 2px; }

/* second pass: soften the heavy parts */
[style*="background: rgb(0, 0, 0)"], [style*="background-color: rgb(0, 0, 0)"] { background-color: rgba(6, 10, 22, 0.55) !important; }
[style*="2px solid ${G}"] { border-width: 1px !important; border-color: ${rgba(gold, 0.45)} !important; }
[style*="2px solid"]:not([style*="2px solid ${G}"]):not([style*="border-bottom"]):not([style*="border-top"]):not([style*="border-left"]):not([style*="border-right"]) { border-width: 1.5px !important; }
[style*="letter-spacing"] { letter-spacing: 0.07em !important; }
table tr + tr td, table tr + tr th { border-top-color: rgba(255,255,255,0.07) !important; }
td, th { border-color: rgba(255,255,255,0.07) !important; }

/* tables read cleaner */
table { border-collapse: collapse; }

/* thin, quiet scrollbars */
* { scrollbar-width: thin; scrollbar-color: ${rgba([255,255,255], 0.22)} transparent; }
::-webkit-scrollbar { width: 6px; height: 6px; }
::-webkit-scrollbar-thumb { background: ${rgba([255,255,255], 0.22)}; border-radius: 6px; }

/* gentle entrance for pop-up windows */
@keyframes xovrPop { from { opacity: 0; transform: translateY(8px) scale(0.985); } to { opacity: 1; transform: none; } }
div[style*="position: fixed"] > div { animation: xovrPop .18s ease-out; }
`;
}

export function ThemeProvider({ teamId, children }) {
  const [state, setState] = useState({
    colors: STATIC_COLORS,
    logo: null,
    homeLogo: null,
    homeLogoSize: 96,
    homeBg: null,
    teamName: 'Briarwood Lions',
    abbr: 'BCS',
    court: '#c8922a',
    lane: '#a06414',
  });

  const refreshTheme = useCallback(async () => {
    if (!teamId) return;
    const { data: teamRow } = await supabase.from('teams').select('organization_id').eq('id', teamId).single();
    if (!teamRow?.organization_id) return;
    const { data: themeRow } = await supabase.from('theme_settings').select('theme').eq('organization_id', teamRow.organization_id).maybeSingle();
    const saved = themeRow?.theme;
    if (!saved) return;
    setState({
      colors: mergeColors(saved),
      logo: saved.logo || null,
      homeLogo: saved.homeLogo || null,
      homeLogoSize: saved.homeLogoSize || 96,
      homeBg: saved.homeBg || null,
      teamName: saved.teamName || 'Briarwood Lions',
      abbr: saved.abbr || 'BCS',
      court: saved.court || '#c8922a',
      lane: saved.lane || '#a06414',
    });
  }, [teamId]);

  useEffect(() => { refreshTheme(); }, [refreshTheme]);

  return (
    <ThemeContext.Provider value={{ ...state, refreshTheme }}>
      <style id="xovr-skin">{buildSkinCss(state.colors)}</style>
      {children}
    </ThemeContext.Provider>
  );
}