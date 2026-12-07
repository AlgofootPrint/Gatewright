// Where each half of Gatewright lives. The app is served from X Layer DeWEB; the waitlist needs a server
// to store sign-ups, so it lives on the web deployment. Override at build time with VITE_APP_URL / VITE_WAITLIST_URL.
export const APP_URL: string = (import.meta.env.VITE_APP_URL as string | undefined) || 'https://13-2-12.tapekit.org/'
export const WAITLIST_URL: string = (import.meta.env.VITE_WAITLIST_URL as string | undefined) || '/waitlist.html'
export const waitlistHref = (tier?: 'studio' | 'assurance') => WAITLIST_URL + (tier ? `?tier=${tier}` : '')
export const appHref = (hash = '') => APP_URL + hash
