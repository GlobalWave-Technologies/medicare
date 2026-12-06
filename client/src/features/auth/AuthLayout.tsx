import type { ReactNode } from 'react'
import { ShieldCheck } from 'lucide-react'
import { Brand } from '../../components/branding/BrandMarks'
import { ThemeControl } from '../../components/ui/ThemeControl'

// The frame shared by sign-in and the temporary-password screen: the OsagyefoCare panel (a banner
// landmark; on phones and tablets only the brand bar) and the task itself in the main landmark,
// with a quiet footer holding the theme choice and copyright. Wording stays factual: no claims
// beyond what the system does.
export function AuthLayout({ children }: { children: ReactNode }) {
  return <div className="login-page">
    <header className="login-visual">
      <div className="login-orbit orbit-one" aria-hidden="true" />
      <div className="login-orbit orbit-two" aria-hidden="true" />
      <div className="login-visual-inner">
        <Brand inverse tagline="Infirmary Records" />
        <div className="login-visual-copy">
          <p className="eyebrow">Staff workspace</p>
          <p className="login-headline">Secure records.<br /><em>Clearer care.</em></p>
          <p>A protected workspace for managing patient admissions, clinical records and infirmary operations.</p>
          <p className="login-trust"><ShieldCheck size={17} aria-hidden="true" /><span>Access for authorized infirmary staff</span></p>
        </div>
      </div>
    </header>
    <main className="login-form-wrap">
      {children}
      <footer className="login-meta">
        <ThemeControl compact />
        <p className="login-copyright">© 2026 OsagyefoCare Infirmary Records</p>
      </footer>
    </main>
  </div>
}
