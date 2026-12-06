// Dates, ages, file names and CSV cells for every report. The infirmary is in Ghana, which keeps
// Greenwich Mean Time all year (no daylight saving), so a Ghana calendar date is the UTC date: the
// stored UTC timestamps are unchanged and simply labelled "Ghana time (GMT)" for staff.
export const TIME_LABEL = 'Ghana time (GMT)'
const DAY_MS = 86400000
const zone = 'Africa/Accra'
// Formatters are made once: creating one per call is slow enough to matter for long reports.
const longDate = new Intl.DateTimeFormat('en-GB', { timeZone: zone, day: 'numeric', month: 'long', year: 'numeric' })
const mediumDate = new Intl.DateTimeFormat('en-GB', { timeZone: zone, day: 'numeric', month: 'short', year: 'numeric' })
const dayMonth = new Intl.DateTimeFormat('en-GB', { timeZone: zone, day: 'numeric', month: 'short' })
const monthYear = new Intl.DateTimeFormat('en-GB', { timeZone: zone, month: 'long', year: 'numeric' })
const clock = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const numbers = new Intl.NumberFormat('en-GB')

const toDate = (value: Date | string) => value instanceof Date ? value : new Date(value.length === 10 ? `${value}T00:00:00Z` : value)
export const formatLongDate = (value: Date | string) => longDate.format(toDate(value))
export const formatDate = (value: Date | string) => mediumDate.format(toDate(value))
export const formatDayMonth = (value: Date | string) => dayMonth.format(toDate(value))
export const formatMonth = (value: Date | string) => monthYear.format(toDate(value))
export const formatDateTime = (value: Date | string) => `${mediumDate.format(toDate(value))}, ${clock.format(toDate(value))}`
export const formatLongDateTime = (value: Date | string) => `${longDate.format(toDate(value))}, ${clock.format(toDate(value))} ${TIME_LABEL}`
export const formatCount = (value: number) => numbers.format(value)
// Spreadsheet-friendly values: ISO dates and 24-hour times that Excel recognises.
export const isoDate = (value: Date | string) => toDate(value).toISOString().slice(0, 10)
export const isoDateTime = (value: Date | string) => toDate(value).toISOString().slice(0, 16).replace('T', ' ')

// The inclusive calendar dates a half-open range covers.
export function periodDates(range: { from: Date | string; to: Date | string }) {
  return { first: isoDate(range.from), last: isoDate(new Date(toDate(range.to).getTime() - 1)) }
}
export function periodLabel(range: { from: Date | string; to: Date | string }) {
  const { first, last } = periodDates(range)
  return first === last ? formatLongDate(first) : `${formatLongDate(first)} – ${formatLongDate(last)}`
}
// A whole calendar month is named by the month (2026-11); any other period by its dates.
export function filePeriod(range: { from: Date | string; to: Date | string }) {
  const { first, last } = periodDates(range)
  if (first === last) return first
  const monthEnd = new Date(Date.UTC(Number(first.slice(0, 4)), Number(first.slice(5, 7)), 0)).toISOString().slice(0, 10)
  return first.endsWith('-01') && last === monthEnd ? first.slice(0, 7) : `${first}-to-${last}`
}
export type ReportFileKind = 'management-report' | 'patient-register' | 'patient-visits' | 'clinical-activity'
export const reportFileName = (kind: ReportFileKind, range: { from: Date | string; to: Date | string }, format: 'pdf' | 'csv') =>
  `osagyefocare-${kind}-${filePeriod(range)}.${format}`

// Age in completed years; under one year in completed months; under one month in days. Ages are
// worked out on calendar dates (a birthday counts from that day), never guessed.
export function formatAge(dateOfBirth: Date | string | null | undefined, at: Date) {
  if (!dateOfBirth) return 'Not recorded'
  const birth = isoDate(dateOfBirth), today = isoDate(at)
  if (birth > today) return 'Not recorded'
  const [by, bm, bd] = birth.split('-').map(Number) as [number, number, number]
  const [ty, tm, td] = today.split('-').map(Number) as [number, number, number]
  const months = (ty - by) * 12 + (tm - bm) - (td < bd ? 1 : 0)
  if (months >= 12) { const years = Math.floor(months / 12); return `${years} ${years === 1 ? 'year' : 'years'}` }
  if (months >= 1) return `${months} ${months === 1 ? 'month' : 'months'}`
  const days = Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(by, bm - 1, bd)) / DAY_MS)
  return `${days} ${days === 1 ? 'day' : 'days'}`
}

// Length of stay from admission to discharge (or to now while still admitted), exact to the minute:
// "45 min", "6 h 20 min", "3 days 4 h". Hours as a number for spreadsheets.
export function lengthOfStay(admittedAt: Date, until: Date) {
  const minutes = Math.max(0, Math.floor((until.getTime() - admittedAt.getTime()) / 60000))
  const days = Math.floor(minutes / 1440), hours = Math.floor((minutes % 1440) / 60), rest = minutes % 60
  const text = days ? `${days} ${days === 1 ? 'day' : 'days'}${hours ? ` ${hours} h` : ''}` : hours ? `${hours} h${rest ? ` ${rest} min` : ''}` : `${rest} min`
  return { minutes, hours: Math.round(minutes / 6) / 10, text }
}

export const SEX_LABELS = { MALE: 'Male', FEMALE: 'Female' } as const
export const sexLabel = (sex: 'MALE' | 'FEMALE' | null) => sex ? SEX_LABELS[sex] : 'Not recorded'
export const fullName = (person: { firstName: string; middleName?: string | null; lastName: string }) =>
  [person.firstName, person.middleName, person.lastName].filter(Boolean).join(' ')

// CSV for Excel and other spreadsheets: UTF-8 with a byte-order mark (accented names and Ghanaian
// letters display correctly), CRLF line ends, quoted fields where needed, and a leading apostrophe
// on any cell that a spreadsheet would otherwise run as a formula. Nothing is truncated.
export type Cell = string | number | null | undefined
const formula = /^[=+\-@\t\r]/
export function csvCell(value: Cell) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : ''
  const text = formula.test(value) ? `'${value}` : value
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}
export function csvFile(rows: Cell[][]) {
  return Buffer.from(`﻿${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`, 'utf8')
}
export const escapeLike = (value: string) => value.replace(/[\\%_]/g, '\\$&')
