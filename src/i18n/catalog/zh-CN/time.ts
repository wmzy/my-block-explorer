import type { TimeMessages } from '../en/time';

export const time: { [K in keyof TimeMessages]: string } = {
  'time.duration.seconds': '{seconds} 秒',
  'time.duration.minutesSeconds': '{minutes} 分 {seconds} 秒',
  'time.duration.hoursMinutes': '{hours} 小时 {minutes} 分',
  'time.duration.daysHours': '{days} 天 {hours} 小时',
  'time.duration.minutesOnly': '{minutes} 分',
  'time.duration.hoursOnly': '{hours} 小时',
  'time.duration.daysOnly': '{days} 天',

  'time.relative.in': '{duration}后',
  'time.relative.justNow': '刚刚',
  'time.relative.minutesAgo': '{minutes} 分钟前',
  'time.relative.hoursAgo': '{hours} 小时前',
  'time.relative.daysAgo': '{days} 天前',

  'time.usd.tooltip': '价格来自 DefiLlama · 更新于 {age}',
  'time.usd.secondsAgo': '{seconds} 秒前',
  'time.usd.minutesAgo': '{minutes} 分钟前',
  'time.usd.hoursAgo': '{hours} 小时前',
};
