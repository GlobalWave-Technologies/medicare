import { ApiError } from '../../api/client'

// Sign-in answers in plain words. The server never says which part was wrong, and nothing here
// repeats raw server text, codes or stack details; a support reference is shown separately, and
// only for an unexpected failure.
export const SIGN_IN_FAILED = 'OsagyefoCare could not sign you in. Try again. If the problem continues, contact your system administrator.'
export const SIGN_IN_UNREACHABLE = 'OsagyefoCare could not be reached. Check your connection and try again.'

export function signInErrorMessage(error: unknown) {
  if (!(error instanceof ApiError)) return SIGN_IN_UNREACHABLE
  if (error.code === 'INVALID_CREDENTIALS') return 'The email address or password is incorrect.'
  if (error.status === 429) {
    if (!error.retryAfter) return 'Too many sign-in attempts. Try again later.'
    const minutes = Math.max(1, Math.ceil(error.retryAfter / 60))
    return `Too many sign-in attempts. Try again in about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`
  }
  if (error.code === 'VALIDATION_ERROR') return 'Enter a valid email address and your password.'
  return SIGN_IN_FAILED
}

export type SignInProblems = { email?: string; password?: string }
// Checked before anything is sent, in the app's own style rather than browser bubbles.
export function signInProblems(email: string, password: string): SignInProblems {
  const problems: SignInProblems = {}
  if (!email) problems.email = 'Enter your email address.'
  else if (!/^[^\s@]+@[^\s@]+$/.test(email)) problems.email = 'Enter a valid email address, for example name@infirmary.org.'
  if (!password) problems.password = 'Enter your password.'
  return problems
}
