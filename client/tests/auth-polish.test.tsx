// @vitest-environment jsdom
// Phase 19G: the sign-in and temporary-password screens as a infirmary records system presents
// them: factual wording, administrator-assisted help, plain errors, a quiet theme choice, and the
// app's own validation, loading and slow-network states.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ApiError } from '../src/api/client'
import type { StaffUser } from '../src/api/auth'
import { Login } from '../src/features/auth/Login'
import { TemporaryPasswordScreen } from '../src/features/auth/TemporaryPasswordScreen'
import { SESSION_ENDED } from '../src/features/auth/auth-store'

let host: HTMLDivElement, root: Root
beforeEach(() => {
  vi.useFakeTimers(); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
})
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
const tick = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }) }
const field = (name: string) => host.querySelector<HTMLInputElement>(`input[name="${name}"]`)!
async function type(name: string, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(name), value)
    field(name).dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const submit = async () => { await act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) }) }
const button = (name: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((item) => item.textContent?.trim() === name || item.getAttribute('aria-label') === name)
const described = (element: Element) => (element.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join(' ')
const render = async (onLogin = vi.fn(), notice?: string) => { await act(async () => root.render(<Login onLogin={onLogin} notice={notice} />)); return onLogin }
async function signIn(onLogin = vi.fn()) { await render(onLogin); await type('email', 'staff@example.test'); await type('password', 'synthetic password 19G'); await submit(); return onLogin }

it('presents factual, operational wording in a banner and a main landmark, with one page heading', async () => {
  await render()
  const banner = host.querySelector('header.login-visual')!, main = host.querySelector('main.login-form-wrap')!
  expect(banner.querySelector('.login-headline')?.textContent).toBe('Secure records.Clearer care.')
  expect(banner.textContent).toContain('A protected workspace for managing patient admissions, clinical records and infirmary operations.')
  expect(banner.textContent).toContain('Access for authorized infirmary staff')
  expect(banner.querySelector('.brand-copy')?.textContent).toBe('OsagyefoCareInfirmary Records')
  expect(host.textContent).not.toMatch(/Clarity for every|moments that matter|GlobalWave|HIPAA|unhackable|military-grade|completely secure/i)
  expect(Array.from(host.querySelectorAll('h1')).map((h) => h.textContent)).toEqual(['Sign in to OsagyefoCare'])
  expect(main.querySelector('.eyebrow')?.textContent).toBe('Welcome back')
  expect(main.querySelector('.login-helper')?.textContent).toBe('Access your infirmary workspace using your assigned staff account.')
  expect(host.querySelectorAll('.login-orbit[aria-hidden="true"]')).toHaveLength(2)
})

it('starts with an empty email field and keeps sign-in autocomplete for password managers', async () => {
  await render()
  expect([field('email').value, field('email').placeholder, field('email').autocomplete, field('email').type]).toEqual(['', 'name@infirmary.org', 'username', 'email'])
  expect([field('password').value, field('password').type, field('password').autocomplete]).toEqual(['', 'password', 'current-password'])
  expect(host.textContent).not.toMatch(/ama\.mensah|@example\.com/)
  await act(async () => button('Show password')!.click()); expect(field('password').type).toBe('text')
  await act(async () => button('Hide password')!.click()); expect(field('password').type).toBe('password')
})

it('checks the fields itself, marks them and moves focus, without sending anything', async () => {
  const login = await render()
  expect(host.querySelector('form')!.noValidate).toBe(true)
  await submit()
  expect([field('email').getAttribute('aria-invalid'), field('password').getAttribute('aria-invalid')]).toEqual(['true', 'true'])
  expect(described(field('email'))).toBe('Enter your email address.'); expect(described(field('password'))).toBe('Enter your password.')
  expect(document.activeElement).toBe(field('email')); expect(login).not.toHaveBeenCalled()
  await type('email', 'not-an-address'); await type('password', 'x'); await submit()
  expect(described(field('email'))).toBe('Enter a valid email address, for example name@infirmary.org.'); expect(field('password').getAttribute('aria-invalid')).toBeNull()
  expect(login).not.toHaveBeenCalled()
})

it('shows a clear loading state, says when a response is slow, and never sends twice', async () => {
  const login = vi.fn(() => new Promise<void>(() => {}))
  await signIn(login); await submit()
  const action = host.querySelector<HTMLButtonElement>('button[type="submit"]')!
  expect(login).toHaveBeenCalledOnce(); expect(action.disabled).toBe(true); expect(action.textContent).toBe('Signing in…')
  expect(action.querySelector('svg.login-spinner')?.getAttribute('aria-hidden')).toBe('true')
  expect(host.querySelector('.login-slow')).toBeNull()
  await tick(8000)
  expect(host.querySelector('.login-slow[role="status"]')?.textContent).toBe('This is taking longer than usual. OsagyefoCare is still trying to sign you in.')
})

it('answers a wrong password plainly, clears it, returns focus to it and keeps the message in place during a retry', async () => {
  let reject!: (error: unknown) => void
  const login = vi.fn(() => new Promise<void>((_resolve, fail) => { reject = fail }))
  await signIn(login)
  await act(async () => reject(new ApiError(401, 'raw server text', 'INVALID_CREDENTIALS', 'req-wrong'))); await tick(20)
  const first = host.querySelector('#login-error')!
  expect(first.getAttribute('role')).toBe('alert'); expect(first.textContent).toBe('The email address or password is incorrect.')
  expect(host.textContent).not.toMatch(/raw server text|req-wrong/)
  expect(field('password').value).toBe(''); expect(document.activeElement).toBe(field('password'))
  expect(described(field('email'))).toContain('The email address or password is incorrect.')
  // Retrying: the earlier answer stays (dimmed) so the button does not move, then a new alert replaces it.
  await type('password', 'another synthetic password'); await submit()
  expect(host.querySelector('#login-error')).toBe(first); expect(first.className).toContain('is-stale')
  // A slow retry: "still trying" replaces the earlier answer instead of contradicting it.
  await tick(8000)
  expect(host.querySelector('#login-error')).toBeNull(); expect(host.querySelector('.login-slow')).not.toBeNull()
  expect(field('email').getAttribute('aria-describedby')).toBeNull()
  await act(async () => reject(new ApiError(401, 'raw', 'INVALID_CREDENTIALS'))); await tick(20)
  expect(host.querySelector('.login-slow')).toBeNull()
  expect(host.querySelector('#login-error')).not.toBe(first); expect(host.querySelector('#login-error')?.className).not.toContain('is-stale')
})

it.each([
  ['an unexpected server failure', new ApiError(500, 'stack trace detail', 'INTERNAL_ERROR', 'req-500'), 'OsagyefoCare could not sign you in. Try again. If the problem continues, contact your system administrator.Support reference: req-500'],
  ['an unreachable server', new TypeError('Failed to fetch'), 'OsagyefoCare could not be reached. Check your connection and try again.'],
  ['too many attempts', new ApiError(429, 'Too many', 'LOGIN_RATE_LIMITED', undefined, 900), 'Too many sign-in attempts. Try again in about 15 minutes.'],
  ['a refused request', new ApiError(403, 'Forbidden detail', 'CSRF_INVALID'), 'OsagyefoCare could not sign you in. Try again. If the problem continues, contact your system administrator.'],
])('explains %s without technical detail', async (_label, failure, message) => {
  await signIn(vi.fn().mockRejectedValue(failure)); await tick(20)
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(message)
  expect(host.textContent).not.toMatch(/stack trace|Failed to fetch|Forbidden detail|CSRF/)
})

it('shows an ended session as information and a changed password as a confirmation', async () => {
  await render(vi.fn(), SESSION_ENDED)
  const ended = host.querySelector('.login-notice[role="status"]')!
  expect([ended.textContent, ended.className.includes('is-info')]).toEqual(['Your session has ended. Sign in again to continue.', true])
  await render(vi.fn(), 'Password changed successfully. Sign in again with your new password.')
  expect(host.querySelector('.login-notice')?.className).not.toContain('is-info')
})

it('offers administrator-assisted help and a factual security note', async () => {
  await render()
  const toggle = button('Need help signing in?')!
  expect(toggle.getAttribute('aria-expanded')).toBe('false'); await act(async () => toggle.click())
  expect(host.querySelector('#login-forgot-note')?.textContent?.trim()).toBe('Contact your system administrator if you have forgotten your password or cannot access your account.')
  expect(host.querySelector('.login-security')?.textContent).toBe('Authorized infirmary staff only. Activity in OsagyefoCare is recorded for security and accountability.')
})

it('keeps a labelled, compact Light / Dark / System choice below the form', async () => {
  await render()
  const group = host.querySelector<HTMLElement>('footer.login-meta .theme-control.theme-control-compact[role="group"]')!
  expect(document.getElementById(group.getAttribute('aria-labelledby')!)?.textContent).toBe('Theme')
  const options = Array.from(group.querySelectorAll('button'))
  expect(options.map((item) => item.textContent)).toEqual(['Light', 'Dark', 'System'])
  await act(async () => options[1]!.click()); expect(options.map((item) => item.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false'])
  await act(async () => options[2]!.click()); expect(options[2]!.getAttribute('aria-pressed')).toBe('true')
  expect(host.querySelector('footer.login-meta .login-copyright')?.textContent).toBe('© 2026 OsagyefoCare Infirmary Records')
})

it('presents the temporary password change in the same frame, plainly, with no way to skip it', async () => {
  const user: StaffUser = { id: 'temp', firstName: 'Tara', lastName: 'Temp', email: 'tara@example.test', staffNumber: 'STF-TEMP', role: 'DOCTOR_IN_CHARGE', status: 'ACTIVE', mustChangePassword: true }
  await act(async () => root.render(<TemporaryPasswordScreen user={user} onChanged={vi.fn()} onSignOut={vi.fn()} />))
  expect(host.querySelector('header.login-visual .login-headline')?.textContent).toBe('Secure records.Clearer care.'); expect(host.querySelector('main.login-form-wrap')).not.toBeNull()
  expect([host.querySelector('.security-form .eyebrow')?.textContent, host.querySelector('h1')?.textContent]).toEqual(['Account security', 'Create your new password'])
  expect(host.querySelector('.login-helper')?.textContent).toBe('Your administrator issued a temporary password. Create a new password before continuing to OsagyefoCare.')
  expect(host.querySelector('.security-identity')?.textContent).toBe('Signed in as Tara Temp · tara@example.test')
  expect(field('currentPassword').closest('label')?.firstChild?.textContent).toBe('Temporary password')
  expect(host.textContent).not.toMatch(/First sign-in|Your account, your password/)
  expect(Array.from(host.querySelectorAll('button')).map((item) => item.textContent).filter((text) => /skip|later|not now/i.test(text ?? ''))).toEqual([])
  expect(document.activeElement).toBe(host.querySelector('h1'))
})

it('collapses to a slim brand bar on phones and tablets, with the form straight after it', () => {
  const css = readFileSync(resolve('src/styles/App.css'), 'utf8')
  const tablet = css.slice(css.indexOf('@media (max-width: 900px)'), css.indexOf('@media (max-width: 650px)'))
  expect(tablet).toContain('.login-page { grid-template-columns: 1fr; grid-template-rows: auto 1fr; }')
  expect(tablet).toContain('.login-visual-copy, .login-orbit { display: none; }'); expect(tablet).toContain('.login-security-staff { display: inline; }')
  // Phones start the form right under the bar; tablets keep it centred.
  expect(css).toContain('@media (max-width: 600px) { .login-form { margin-block: 0 auto; } }')
  expect(css).toContain('.theme-control-compact .theme-segments button { flex: none; min-height: 32px;')
  // The busy Sign in / Change password buttons keep a readable label (not the faded disabled look).
  expect(css).toContain('.login-button:disabled, .security-form .modal-footer .button-primary:disabled { opacity: 1; cursor: progress; }')
  expect(css).toContain('.login-visual-inner { position: relative; display: flex; flex-direction: column; gap: 48px; height: 100%; max-width: 34rem; margin-inline: auto; }')
  const login = css.slice(css.indexOf('/* Login is fully local'), css.indexOf('@media (max-width: 1100px)'))
  expect(login).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|!important/i)
})
