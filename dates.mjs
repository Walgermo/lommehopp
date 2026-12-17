const oslo = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Oslo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

// Start from the local calendar date. Never subtract 24 h from an Oslo instant
// since daylight saving changes the length of a day.
export function dates(now) {
  const day = oslo.format(now)
  const monday = new Date(day + 'T00:00:00Z')
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7))
  return { day, week: monday.toISOString().slice(0, 10), all: '' }
}
