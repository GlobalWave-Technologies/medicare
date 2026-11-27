export class AppError extends Error {
  readonly status: number
  readonly code: string
  // Optional public numbers that help the screen explain the problem (for example how many rows a
  // report has and the most that can be exported). Never identifiers, names or caught messages.
  readonly details?: Readonly<Record<string, number>>

  // Only pass deliberately public messages, never caught error messages.
  constructor(status: number, code: string, message: string, details?: Record<string, number>) {
    super(message)
    this.name = 'AppError'
    this.status = status
    this.code = code
    if (details) this.details = details
  }
}
