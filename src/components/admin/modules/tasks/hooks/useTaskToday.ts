import { useEffect, useState } from 'react';

const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Johannesburg' });
export const taskDay = (time: number) => calendar.format(time);

// A polling response may be identical across midnight. Give the business day
// its own clock and resynchronise after a background tab or sleeping device.
export function useTaskToday() {
  const [today, setToday] = useState(() => taskDay(Date.now()));
  useEffect(() => {
    let timer: number;
    const tick = () => {
      window.clearTimeout(timer);
      const now = Date.now();
      const day = taskDay(now);
      setToday(day);
      const tomorrow = Date.parse(day + 'T00:00:00+02:00') + 86_400_000;
      timer = window.setTimeout(tick, tomorrow - now);
    };
    tick();
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  return today;
}
