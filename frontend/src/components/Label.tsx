import Typography, { type TypographyProps } from '@mui/material/Typography';
import { FONT_DISPLAY, INK_SOFT } from '../theme';

/** Small uppercase section / field label. */
export default function Label(props: TypographyProps) {
  return (
    <Typography
      {...props}
      sx={{
        fontFamily: FONT_DISPLAY,
        fontWeight: 600,
        fontSize: 13,
        letterSpacing: '0.1em',
        textTransform: 'uppercase',
        color: INK_SOFT,
        lineHeight: 1.2,
        ...props.sx,
      }}
    />
  );
}
