// Small always-visible link to the credits and licences page (Twemoji's CC-BY attribution etc.).
export function CreditsLink() {
  return (
    <a href={`${import.meta.env.BASE_URL ?? './'}licenses/THIRD-PARTY.md`} target="_blank" rel="noreferrer"
      style={{ position: 'fixed', right: 8, bottom: 4, fontSize: 11, opacity: 0.7, zIndex: 1, background: 'var(--bg, transparent)' }}>
      Credits &amp; licences
    </a>
  )
}
