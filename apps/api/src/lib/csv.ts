export type CsvValue = string | number | boolean | null | undefined

export function csvEscape(value: CsvValue): string {
  const text = value === null || value === undefined ? '' : String(value)
  // Neutralise the most common spreadsheet formula triggers without touching
  // legitimate values such as "+91..." phone numbers.
  const safe = /^[=@\t\r]/.test(text) ? `'${text}` : text
  return `"${safe.replaceAll('"', '""')}"`
}

export function toCsv(headers: string[], rows: CsvValue[][]): string {
  const lines = [
    headers.map(csvEscape).join(','),
    ...rows.map((row) => row.map(csvEscape).join(',')),
  ]
  return `${lines.join('\r\n')}\r\n`
}
