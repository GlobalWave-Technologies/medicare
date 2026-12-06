import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Eye, EyeOff, KeyRound, LoaderCircle, ShieldCheck } from 'lucide-react'
import { unexpectedFailureReference } from '../../api/client'
import { SESSION_ENDED } from './auth-store'
import { AuthLayout } from './AuthLayout'
import { signInErrorMessage, signInProblems, type SignInProblems } from './sign-in-messages'

type LoginProps = {
  onLogin: (email: string, password: string) => Promise<void>
  notice?: string
}

// After this long without an answer, say so (the request carries on; nothing is sent twice).
const SLOW_AFTER_MS = 8000

export function Login({ onLogin, notice }: LoginProps) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [slow, setSlow] = useState(false)
  const [problems, setProblems] = useState<SignInProblems>({})
  const [error, setError] = useState<unknown>(null)
  const [attempt, setAttempt] = useState(0)
  const [helpOpen, setHelpOpen] = useState(false)
  const inFlight = useRef(false)
  const emailField = useRef<HTMLInputElement>(null), passwordField = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!submitting) return
    const timer = window.setTimeout(() => setSlow(true), SLOW_AFTER_MS)
    return () => window.clearTimeout(timer)
  }, [submitting])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (inFlight.current) return
    const typed = email.trim(), found = signInProblems(typed, password)
    setProblems(found)
    if (found.email || found.password) { (found.email ? emailField : passwordField).current?.focus(); return }

    inFlight.current = true
    setSubmitting(true)
    try {
      await onLogin(typed, password)
    } catch (caught) {
      // A new alert element is announced even when the message repeats.
      setError(caught); setAttempt((count) => count + 1)
      setPassword('')
      requestAnimationFrame(() => passwordField.current?.focus())
    } finally {
      setSubmitting(false)
      setSlow(false)
      inFlight.current = false
    }
  }

  const reference = unexpectedFailureReference(error)
  const describe = (field: keyof SignInProblems) => [problems[field] ? `login-${field}-error` : '', error !== null && !slow ? 'login-error' : ''].filter(Boolean).join(' ') || undefined
  return (
    <AuthLayout>
      <div className="login-form">
        <p className="eyebrow">Welcome back</p>
        <h1>Sign in to OsagyefoCare</h1>
        <p className="login-helper">Access your infirmary workspace using your assigned staff account.</p>

        {/* An ended session is information, not a success; a changed password is a confirmation. */}
        {notice && <p role="status" className={`notice login-notice${notice === SESSION_ENDED ? ' is-info' : ''}`}>{notice}</p>}

        <form onSubmit={handleSubmit} aria-busy={submitting} noValidate>
          <label htmlFor="login-email">
            Email address
            <input
              ref={emailField}
              type="email"
              id="login-email" name="email"
              placeholder="name@infirmary.org"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              disabled={submitting}
              required
              aria-invalid={problems.email ? true : undefined}
              aria-describedby={describe('email')}
            />
            {problems.email && <span id="login-email-error" className="field-error">{problems.email}</span>}
          </label>

          <label htmlFor="login-password">
            Password
            <div className="password-input">
              <input
                ref={passwordField}
                type={showPassword ? 'text' : 'password'}
                id="login-password" name="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                spellCheck={false}
                disabled={submitting}
                required
                aria-invalid={problems.password ? true : undefined}
                aria-describedby={describe('password')}
              />
              <button
                type="button"
                className="text-button"
                onClick={() => setShowPassword((current) => !current)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword} disabled={submitting}
              >
                {showPassword ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
              </button>
            </div>
            {problems.password && <span id="login-password-error" className="field-error">{problems.password}</span>}
          </label>

          {/* The previous answer stays in place (dimmed) during a retry, so nothing jumps under the
              pointer; once the response is slow, the "still trying" message replaces it. */}
          {error !== null && !slow && (
            <div role="alert" key={attempt} id="login-error" className={`auth-error${submitting ? ' is-stale' : ''}`}>
              {signInErrorMessage(error)}
              {reference && <p className="auth-reference">Support reference: {reference}</p>}
            </div>
          )}

          <button className="button button-primary login-button" type="submit" disabled={submitting}>
            {submitting && <LoaderCircle className="login-spinner" size={18} aria-hidden="true" />}
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
          {slow && <p role="status" className="login-slow">This is taking longer than usual. OsagyefoCare is still trying to sign you in.</p>}
        </form>

        {/* Guidance only: recovery is through an administrator. No request is sent and nothing
            reveals whether an account exists. */}
        <div className="login-forgot">
          <button type="button" className="button-link" aria-expanded={helpOpen} aria-controls="login-forgot-note"
            onClick={() => setHelpOpen((open) => !open)}>
            Need help signing in?
          </button>
          <p id="login-forgot-note" className="login-forgot-note" role="note" hidden={!helpOpen}>
            <KeyRound size={18} aria-hidden="true" />
            <span>Contact your system administrator if you have forgotten your password or cannot access your account.</span>
          </p>
        </div>

        <p className="login-security">
          <ShieldCheck size={16} aria-hidden="true" />
          <span><span className="login-security-staff">Authorized infirmary staff only. </span>Activity in OsagyefoCare is recorded for security and accountability.</span>
        </p>
      </div>
    </AuthLayout>
  )
}
