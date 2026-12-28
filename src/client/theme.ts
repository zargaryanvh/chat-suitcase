// Plus Jakarta Sans, primary #5290FF, 12 px corners,
// 40 px buttons and fields, no ripple.
import { createTheme } from '@mui/material/styles';

export function getTheme(mode: 'light' | 'dark') {
  const dark = mode === 'dark';
  return createTheme({
    palette: {
      mode,
      primary: { main: '#5290FF' },
      background: dark ? { default: '#0f1115', paper: '#171a21' } : { default: '#f5f7fb', paper: '#ffffff' },
      divider: dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)',
    },
    shape: { borderRadius: 12 },
    typography: {
      fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif',
      button: { textTransform: 'none', fontWeight: 600 },
      h5: { fontWeight: 700 },
      h6: { fontWeight: 700 },
    },
    components: {
      MuiButtonBase: { defaultProps: { disableRipple: true } },
      MuiButton: {
        styleOverrides: {
          root: { borderRadius: 10, boxShadow: 'none', '&:hover': { boxShadow: 'none' } },
          sizeMedium: { height: 40, paddingInline: 18 },
        },
      },
      MuiTextField: { defaultProps: { size: 'small' } },
      MuiOutlinedInput: {
        styleOverrides: { root: { borderRadius: 10 }, inputSizeSmall: { paddingTop: 10.5, paddingBottom: 10.5 } },
      },
      MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
      MuiTooltip: { defaultProps: { arrow: true } },
      MuiChip: { styleOverrides: { root: { fontWeight: 600 } } },
    },
  });
}
