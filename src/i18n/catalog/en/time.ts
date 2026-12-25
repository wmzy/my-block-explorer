// Dynamic time formatting domain (W6): durations, relative timestamps and price ages.
// English stays byte-identical to the pre-i18n rendering.

export const time = {
  'time.duration.seconds': '{seconds}s',
  'time.duration.minutesSeconds': '{minutes}m {seconds}s',
  'time.duration.hoursMinutes': '{hours}h {minutes}m',
  'time.duration.daysHours': '{days}d {hours}h',
  'time.duration.minutesOnly': '{minutes}m',
  'time.duration.hoursOnly': '{hours}h',
  'time.duration.daysOnly': '{days}d',

  'time.relative.in': 'in {duration}',
  'time.relative.justNow': 'just now',
  'time.relative.minutesAgo': '{minutes} min ago',
  'time.relative.hoursAgo': '{hours} hours ago',
  'time.relative.daysAgo': '{days} days ago',

  'time.usd.tooltip': 'Price via DefiLlama · updated {age}',
  'time.usd.secondsAgo': '{seconds}s ago',
  'time.usd.minutesAgo': '{minutes}min ago',
  'time.usd.hoursAgo': '{hours}h ago',
} as const;

export type TimeMessages = typeof time;
