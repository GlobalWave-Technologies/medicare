import type { Sex } from '../../api/report-registers'

// Ghana keeps Greenwich Mean Time all year, so report dates and times are shown in Ghana time (GMT)
// on every device, matching the PDF and CSV downloads. Formatters are made once.
const zone = 'Africa/Accra'
const date = new Intl.DateTimeFormat('en-GB', { timeZone: zone, day: 'numeric', month: 'short', year: 'numeric' })
const time = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const birth = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' })
export const reportDate = (value: string) => date.format(new Date(value))
export const reportDateTime = (value: string) => `${date.format(new Date(value))}, ${time.format(new Date(value))}`
export const birthDate = (value: string | null) => value ? birth.format(new Date(`${value}T00:00:00Z`)) : 'Not recorded'
export const sexText = (value: Sex) => value === 'MALE' ? 'Male' : value === 'FEMALE' ? 'Female' : 'Not recorded'
export const patientStatusText = { ADMITTED: 'At infirmary', NOT_ADMITTED: 'Not currently at infirmary', ARCHIVED: 'Archived' } as const
export const sexOptions: [string, string][] = [['', 'All'], ['MALE', 'Male'], ['FEMALE', 'Female'], ['NOT_RECORDED', 'Not recorded']]
