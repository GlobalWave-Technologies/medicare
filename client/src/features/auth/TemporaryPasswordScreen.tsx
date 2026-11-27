import { useEffect, useId, useRef, useState } from 'react'
import { ApiError, authErrorMessage } from '../../api/client'
import type { StaffUser } from '../../api/auth'
import { AuthLayout } from './AuthLayout'
import { PasswordChangeForm } from './PasswordChangeForm'
import '../../pwa/pwa.css'

// Shown instead of the workspace while the account holds a temporary password (a new account or
// an administrator's reset). The server refuses every application route meanwhile; there is
// deliberately no way to skip or postpone the change.
export function TemporaryPasswordScreen({ user, onChanged, onSignOut }: { user: StaffUser; onChanged: () => void; onSignOut: () => Promise<void> }) {
  const [signingOut, setSigningOut] = useState(false), [signOutError, setSignOutError] = useState<unknown>(), [busy, setBusy] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null), id = useId()
  useEffect(() => { heading.current?.focus() }, [])
  async function signOut() {
    setSigningOut(true); setSignOutError(undefined)
    try { await onSignOut() } catch (error) { setSignOutError(error); setSigningOut(false) }
  }
  return <AuthLayout>
    <div className="login-form security-form">
      <p className="eyebrow">Account security</p>
      <h1 ref={heading} tabIndex={-1}>Create your new password</h1>
      <p className="login-helper">Your administrator issued a temporary password. Create a new password before continuing to OsagyefoCare.</p>
      <p className="security-identity">Signed in as <strong>{user.firstName} {user.lastName}</strong> · {user.email}</p>
      <PasswordChangeForm introId={`${id}-intro`} onBusyChange={setBusy} currentLabel="Temporary password"
        intro="Enter the temporary password, then choose your own. You’ll then sign in again with the new password."
        onChanged={onChanged}
        secondary={(pending) => <button type="button" className="button button-ghost" disabled={pending || busy || signingOut} onClick={() => void signOut()}>{signingOut ? 'Signing out…' : 'Sign out'}</button>} />
      {signOutError !== undefined && <div role="alert" className="auth-error">Sign-out could not be confirmed. {authErrorMessage(signOutError)}
        {signOutError instanceof ApiError && signOutError.requestId && <p>Support reference: {signOutError.requestId}</p>}</div>}
    </div>
  </AuthLayout>
}
