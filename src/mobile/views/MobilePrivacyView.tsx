import type { MobileTranslateFn } from './time-format'

const permissions = [
  ['INTERNET', 'internet'],
  ['ACCESS_NETWORK_STATE', 'networkState'],
  ['FOREGROUND_SERVICE', 'foreground'],
  ['FOREGROUND_SERVICE_MEDIA_PLAYBACK', 'media'],
  ['POST_NOTIFICATIONS', 'notifications'],
  ['RECEIVE_BOOT_COMPLETED', 'boot'],
  ['ACCESS_LOCAL_NETWORK', 'lan'],
] as const

const networkUses = ['public', 'byok', 'webdav', 'support'] as const

export function MobilePrivacyView({ t }: { t: MobileTranslateFn }) {
  return (
    <article className="min-w-0 space-y-4 text-[var(--ink)]" data-testid="mobile-privacy-view">
      <section aria-labelledby="mobile-privacy-local" className="gn-mobile-card space-y-2 p-4">
        <h2 id="mobile-privacy-local" className="text-base font-semibold">{t('mobile.a5.info.localHeading')}</h2>
        <p className="text-sm leading-relaxed">{t('mobile.a5.info.localDescription')}</p>
      </section>
      <section aria-labelledby="mobile-privacy-network" className="gn-mobile-card space-y-3 p-4">
        <h2 id="mobile-privacy-network" className="text-base font-semibold">{t('mobile.a5.info.networkHeading')}</h2>
        <dl className="divide-y divide-[var(--rule)]">
          {networkUses.map(key => (
            <div key={key} className="space-y-1 py-3 first:pt-0 last:pb-0" data-testid={'mobile-privacy-network-' + key}>
              <dt className="text-sm font-medium">{t(`mobile.a5.info.network.${key}.title`)}</dt>
              <dd className="text-sm leading-relaxed text-[var(--muted)]">{t(`mobile.a5.info.network.${key}.detail`)}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section aria-labelledby="mobile-privacy-permissions" className="gn-mobile-card space-y-2 p-4">
        <h2 id="mobile-privacy-permissions" className="text-base font-semibold">{t('mobile.a5.info.permissionHeading', { count: permissions.length })}</h2>
        <p className="text-xs leading-relaxed text-[var(--muted)]">{t('mobile.a5.info.permissionIntro')}</p>
        <ul className="divide-y divide-[var(--rule)]" data-testid="mobile-privacy-permissions">
          {permissions.map(([permission, key]) => (
            <li key={permission} data-permission={permission} className="min-w-0 space-y-1 py-3 last:pb-0">
              <h3 className="text-sm font-medium">{t(`mobile.a5.info.permission.${key}.title`)}</h3>
              <code className="block break-all text-sm text-[var(--muted)]">{permission}</code>
              <p className="text-sm leading-relaxed">{t(`mobile.a5.info.permission.${key}.detail`)}</p>
            </li>
          ))}
        </ul>
      </section>
    </article>
  )
}
