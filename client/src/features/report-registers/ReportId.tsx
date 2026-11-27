import { Fragment } from 'react'

// Long numbers ("PT-444D15C4-3A4A-…", "MR-…") may wrap only after a hyphen, so each part stays whole
// and readable on a narrow screen. Line-breaking rules give no break between a hyphen and a digit, so
// the break points are added explicitly; copying the number copies it unchanged.
export function ReportId({ value }: { value: string }) {
  const parts = value.split('-')
  return <>{parts.map((part, index) => <Fragment key={index}>{part}{index < parts.length - 1 && <>-<wbr /></>}</Fragment>)}</>
}
