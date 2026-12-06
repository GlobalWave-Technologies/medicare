// The client's logo (Kwame Nkrumah Hall Infirmary), cut out of its white background so it sits on
// light and dark surfaces alike. Served from client/public and kept in the offline shell.
export const LOGO_SRC = '/logo.png'

// One brand everywhere the product names itself: sign-in, navigation, the mobile header and recovery screens.
export function Brand({ size = 'regular', inverse = false, tagline = 'Infirmary Records' }: { size?: 'regular' | 'small'; inverse?: boolean; tagline?: string | null }) {
  return <div className={['brand', size === 'small' && 'brand-small', inverse && 'brand-inverse'].filter(Boolean).join(' ')}>
    <img className="brand-logo" src={LOGO_SRC} alt="Kwame Nkrumah Hall Infirmary" width={437} height={324} decoding="async" />
    <div className="brand-copy"><strong>OsagyefoCare</strong>{tagline && <span>{tagline}</span>}</div>
  </div>
}
