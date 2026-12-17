import { useEffect, useRef, useState } from 'react'
import { after, share } from './browser'
import { Time } from './design'
import { t, useLang } from './i18n'
import { CheckIcon, LinkIcon, Swap } from './kit'

/** A room's code, shown, and a button that copies it and confirms in place. */
export function Invite({ code }: { code: string }) {
  const lang = useLang()
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => (copied ? after(Time.told, () => setCopied(false)) : undefined), [copied])
  useEffect(() => {
    if (!failed) return
    field.current?.focus()
    field.current?.select()
  }, [failed])
  if (failed)
    return (
      <div className="invite well" data-failed>
        <input ref={field} className="url" aria-label={t(lang, 'รหัสห้อง', 'Room code')} readOnly value={code} />
        <span className="act" aria-hidden>
          {t(lang, 'คัดลอกเอง', 'Copy it')}
        </span>
        <p className="unseen" role="status">
          {t(lang, 'คัดลอกรหัสไม่สำเร็จ กรุณาคัดลอกจากช่องนี้', 'Couldn’t copy the code. Copy it from the field.')}
        </p>
      </div>
    )
  return (
    <button
      type="button"
      className="invite well"
      data-copied={copied || undefined}
      aria-label={t(lang, `คัดลอกรหัสห้อง ${code}`, `Copy room code ${code}`)}
      onClick={() =>
        void share(code).then((how) => {
          if (how === 'copied') setCopied(true)
          if (how === 'failed') setFailed(true)
        })
      }
    >
      <span className="url" style={{ gap: '0.5em' }}>
        <span style={{ opacity: 0.65, fontSize: '0.85em', fontWeight: 500 }}>{t(lang, 'รหัส', 'Code')}</span>
        <span style={{ letterSpacing: '0.18em', fontWeight: 700 }}>{code}</span>
      </span>
      <span className="act" aria-live="polite">
        <Swap id={copied ? 'copied' : 'idle'}>
          {copied ? <CheckIcon /> : <LinkIcon />}
          {copied ? t(lang, 'คัดลอกแล้ว', 'Copied') : t(lang, 'คัดลอก', 'Copy')}
        </Swap>
      </span>
    </button>
  )
}
