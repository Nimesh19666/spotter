import { createTheme } from '@mui/material/styles';

// Road-atlas palette: warm paper, ink, hairline rules. Risk colours stay the only saturated colours.
export const PAPER = '#f4f1ea';
export const PAPER_DEEP = '#ebe7dc';
export const FIELD = '#fbfaf6';
export const INK = '#1a2328';
export const INK_SOFT = '#55616b';
export const RULE = 'rgba(26, 35, 40, 0.18)';

export const FONT_DISPLAY = '"Barlow Condensed", "Arial Narrow", sans-serif';
export const FONT_BODY = '"IBM Plex Sans", system-ui, sans-serif';
export const FONT_MONO = '"IBM Plex Mono", ui-monospace, monospace';

const RADIUS = 2;

export const theme = createTheme({
  palette: {
    primary: { main: INK, contrastText: PAPER },
    success: { main: '#2e7d4f' },
    error: { main: '#b3261e' },
    text: { primary: INK, secondary: INK_SOFT },
    background: { default: PAPER, paper: PAPER },
    divider: RULE,
  },
  shape: { borderRadius: RADIUS },
  typography: {
    fontFamily: FONT_BODY,
    fontSize: 14,
    h6: { fontFamily: FONT_DISPLAY, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' },
    subtitle1: { fontFamily: FONT_DISPLAY, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' },
    subtitle2: { fontWeight: 600 },
    button: { textTransform: 'none' },
  },
  components: {
    MuiCssBaseline: { styleOverrides: { body: { backgroundColor: PAPER } } },
    MuiPaper: { defaultProps: { square: false }, styleOverrides: { root: { backgroundImage: 'none' } } },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: {
          fontFamily: FONT_DISPLAY,
          fontWeight: 700,
          fontSize: 17,
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          borderRadius: RADIUS,
        },
        contained: { '&:hover': { backgroundColor: '#2c3a42' } },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          backgroundColor: FIELD,
          borderRadius: RADIUS,
          '& .MuiOutlinedInput-notchedOutline': { borderColor: RULE },
          '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: INK_SOFT },
          '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: INK, borderWidth: 1.5 },
        },
      },
    },
    MuiInputLabel: { styleOverrides: { root: { fontSize: 14, '&.Mui-focused': { color: INK } } } },
    MuiFormHelperText: { styleOverrides: { root: { marginLeft: 0, fontSize: 12 } } },
    MuiToggleButtonGroup: { styleOverrides: { root: { backgroundColor: FIELD } } },
    MuiToggleButton: {
      styleOverrides: {
        root: {
          fontFamily: FONT_MONO,
          fontWeight: 500,
          fontSize: 13,
          borderRadius: RADIUS,
          borderColor: RULE,
          color: INK,
          '&.Mui-selected': { backgroundColor: INK, color: PAPER, '&:hover': { backgroundColor: '#2c3a42' } },
        },
      },
    },
    MuiAlert: {
      styleOverrides: {
        root: { borderRadius: RADIUS, alignItems: 'flex-start' },
        standard: { backgroundColor: PAPER_DEEP, color: INK },
      },
    },
    MuiSlider: {
      styleOverrides: {
        root: { height: 4, padding: '10px 0' },
        rail: { borderRadius: 0, opacity: 1, backgroundColor: 'rgba(26,35,40,0.2)' },
        track: { borderRadius: 0, border: 'none' },
        thumb: {
          width: 9,
          height: 20,
          borderRadius: 1,
          '&::before': { boxShadow: 'none' },
          '&:hover, &.Mui-focusVisible': { boxShadow: '0 0 0 6px rgba(26,35,40,0.12)' },
        },
        mark: { height: 10, width: 1, borderRadius: 0, backgroundColor: 'rgba(26,35,40,0.35)', marginTop: -3 },
        markLabel: { fontFamily: FONT_MONO, fontSize: 11, color: INK_SOFT, top: 28 },
      },
    },
    MuiSwitch: {
      styleOverrides: {
        switchBase: {
          color: PAPER,
          '&.Mui-checked': { color: PAPER },
          '&.Mui-checked + .MuiSwitch-track': { opacity: 1, backgroundColor: INK },
        },
        track: { borderRadius: 2, opacity: 1, backgroundColor: 'rgba(26,35,40,0.35)' },
        thumb: { borderRadius: 1, boxShadow: 'none', border: `1.5px solid ${INK}`, boxSizing: 'border-box' },
      },
    },
    MuiTooltip: { styleOverrides: { tooltip: { borderRadius: RADIUS, fontSize: 12, backgroundColor: INK } } },
    MuiMenu: { styleOverrides: { paper: { borderRadius: RADIUS, border: `1px solid ${RULE}` } } },
  },
});
