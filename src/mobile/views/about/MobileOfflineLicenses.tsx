import { useEffect, useId, useState } from 'react'
import { bundledNoticeFiles } from 'virtual:glassnews/mobile-license-files'
import {
  parseBundledWebLicenses, readBundledLicense, WEB_BUNDLE_LICENSE_FILE, type BundledWebGrant,
} from '@/mobile/engine/bundled-licenses'
type ReadResult =
  | { file: string; kind: 'text'; text: string }
  | { file: string; kind: 'web'; grants: BundledWebGrant[] }
  | { file: string; kind: 'error' }
type LicenseLabel = 'heading' | 'intro' | 'mit' | 'notices' | 'chooseDocument' | 'web' |
  'choosePackage' | 'loading' | 'failed' | 'retry'
type LicenseTranslate = (key: `mobile.a5.licenses.${LicenseLabel}`) => string

const fixedDocuments = bundledNoticeFiles.filter((name) => name !== 'LICENSE' && name !== 'THIRD_PARTY_NOTICES.md')
const controlClass = 'gn-mobile-touch rounded-lg border border-[var(--rule)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)]'

export function MobileOfflineLicenses({ t }: { t: LicenseTranslate }) {
  const labelId = useId()
  const [read, setRead] = useState<{ file: string } | null>(null)
  const [result, setResult] = useState<ReadResult | null>(null)
  const [packageIndex, setPackageIndex] = useState(0)
  const file = read?.file
  const current = result?.file === file ? result : null

  function open(file: string) {
    setResult(null)
    setPackageIndex(0)
    setRead({ file })
  }
  useEffect(() => {
    if (!read) return
    const controller = new AbortController()
    const file = read.file
    void readBundledLicense(file, bundledNoticeFiles, window.location.href, controller.signal)
      .then((text) => {
        if (controller.signal.aborted) return
        setResult(file === WEB_BUNDLE_LICENSE_FILE
          ? { file, kind: 'web', grants: parseBundledWebLicenses(text) }
          : { file, kind: 'text', text })
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ file, kind: 'error' })
      })
    return () => controller.abort()
  }, [read])
  const packageGrant = current?.kind === 'web' ? current.grants[packageIndex] : undefined
  const text = current?.kind === 'text' ? current.text : packageGrant?.text
  const textLabel = packageGrant ? `${packageGrant.name} · ${packageGrant.version} · ${packageGrant.identifier}`
    : file === 'LICENSE' ? t('mobile.a5.licenses.mit')
      : file === 'THIRD_PARTY_NOTICES.md' ? t('mobile.a5.licenses.notices')
        : file || t('mobile.a5.licenses.heading')

  const renderLicenseError = () => (
    current?.kind === 'error' && (
      <div className="space-y-2">
        <p role="alert" className="text-sm">{t('mobile.a5.licenses.failed')}</p>
        <button type="button" className={controlClass} onClick={() => open(current.file)}>
          {t('mobile.a5.licenses.retry')}
        </button>
      </div>
    )
  )

  const renderLicenseWebsite = () => (
    current?.kind === 'web' && (
      <label className="block min-w-0 space-y-1 text-sm">
        <span>{t('mobile.a5.licenses.choosePackage')}</span>
        <select className={`${controlClass} block w-full min-w-0`} data-testid="mobile-about-license-package"
          value={packageIndex} onChange={(event) => setPackageIndex(Number(event.target.value))}>
          {current.grants.map(({ name, version, identifier }, index) => (
            <option key={name + '@' + version} value={index}>{name} · {version} · {identifier}</option>
          ))}
        </select>
      </label>
    )
  )

  return (
    <section aria-labelledby={labelId} data-testid="mobile-about-licenses" className="min-w-0 space-y-3">
      <h3 id={labelId} className="text-sm font-semibold">{t('mobile.a5.licenses.heading')}</h3>
      <p className="text-sm text-[var(--muted)]">{t('mobile.a5.licenses.intro')}</p>
      <div className="flex flex-wrap gap-2">
        <button data-testid="mobile-about-license-mit" type="button" className={controlClass}
          aria-pressed={file === 'LICENSE'} onClick={() => open('LICENSE')}>
          {t('mobile.a5.licenses.mit')}
        </button>
        <button data-testid="mobile-about-license-notices" type="button" className={controlClass}
          aria-pressed={file === 'THIRD_PARTY_NOTICES.md'} onClick={() => open('THIRD_PARTY_NOTICES.md')}>
          {t('mobile.a5.licenses.notices')}
        </button>
        <button data-testid="mobile-about-license-web" type="button" className={controlClass}
          aria-pressed={file === WEB_BUNDLE_LICENSE_FILE} onClick={() => open(WEB_BUNDLE_LICENSE_FILE)}>
          {t('mobile.a5.licenses.web')}
        </button>
      </div>
      <label className="block min-w-0 space-y-1 text-sm">
        <span>{t('mobile.a5.licenses.chooseDocument')}</span>
        <select className={`${controlClass} block w-full min-w-0`} data-testid="mobile-about-license-document"
          value={file && fixedDocuments.includes(file) ? file : ''}
          onChange={(event) => { if (fixedDocuments.includes(event.target.value)) open(event.target.value) }}>
          <option value="" disabled>{t('mobile.a5.licenses.chooseDocument')}</option>
          {fixedDocuments.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>
      {file && !current && <p role="status" className="text-sm">{t('mobile.a5.licenses.loading')}</p>}
      {renderLicenseError()}
      {renderLicenseWebsite()}
      {text !== undefined && (
        <pre data-testid="mobile-about-license-text" tabIndex={0} role="region" aria-label={textLabel}
          className="max-h-[45vh] min-w-0 overflow-auto whitespace-pre-wrap rounded-lg border border-[var(--rule)] p-3 text-sm leading-relaxed [overflow-wrap:anywhere]">
          {text}
        </pre>
      )}
    </section>
  )
}
