import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Component, useEffect, useRef, type ReactNode } from 'react'
import { asCode } from '../lobby'
import { forget, forgetRoom, input, listen, load, recently } from './browser'
import { Card } from './card'
import { Spring, Time, tween } from './design'
import { stopAll } from './game'
import { getLang, t, useLang } from './i18n'
import { AgainIcon, CheckIcon, Fade, Option, Unbidden } from './kit'

export class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch() {
    stopAll()
    if (!recently('broke')) return
    forget('game')
    const playing = load('playing')
    const code = asCode(location.pathname.slice(1)) ?? (typeof playing === 'string' ? asCode(playing) : null)
    if (code) forgetRoom(code)
    else forget('playing')
  }

  render() {
    if (!this.state.failed) return this.props.children
    const lang = getLang()
    return (
      <main className="told alone">
        <Told
          show
          lead={<Card kind="exploding-kitten" className="thumb" />}
          title={t(lang, 'เกิดข้อผิดพลาด', 'Something broke')}
          sub={t(lang, 'ลองโหลดหน้าใหม่เพื่อเล่นต่อ', 'Reload to carry on.')}
        >
          <Option primary onClick={() => location.reload()}>
            <AgainIcon />
            {t(lang, 'โหลดใหม่', 'Reload')}
          </Option>
        </Told>
      </main>
    )
  }
}

export function NoGame({ show, onClose }: { show: boolean; onClose: () => void }) {
  const lang = useLang()
  useEffect(() => {
    if (!show) return
    return listen(
      window,
      'keydown',
      (e) => {
        if (e.key !== 'Escape') return
        e.stopImmediatePropagation()
        onClose()
      },
      true,
    )
  }, [show])
  return (
    <>
      <Fade show={show} className="scrim told" onClick={onClose} />
      <Told
        show={show}
        title={t(lang, 'ไม่พบห้องนี้', 'No game here')}
        sub={t(lang, 'เกมจบไปแล้ว หรือรหัสห้องไม่ถูกต้อง', 'It has ended, or the room code isn’t quite right.')}
      >
        <Option primary onClick={onClose}>
          <CheckIcon />
          {t(lang, 'เข้าใจแล้ว', 'Got it')}
        </Option>
      </Told>
    </>
  )
}

function Told({ show, lead, title, sub, children }: { show: boolean; lead?: ReactNode; title: string; sub: string; children: ReactNode }) {
  const reduce = useReducedMotion()
  const sheet = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = sheet.current
    if (show && el) (input() === 'key' ? el.querySelector<HTMLElement>('.primary') : el)?.focus({ preventScroll: true })
  }, [show])
  const away = reduce ? { opacity: 0 } : { y: '110%' }
  return (
    <AnimatePresence>
      {show && (
        <motion.section
          ref={sheet}
          className="sheet told"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="told-title"
          aria-describedby="told-sub"
          tabIndex={-1}
          initial={away}
          animate={{ y: 0, opacity: 1 }}
          exit={away}
          transition={reduce ? tween(Time.fade) : Spring.quick}
        >
          <div className="head">
            {lead}
            <div>
              <h2 id="told-title">{title}</h2>
              <p id="told-sub" className="sub">
                {sub}
              </p>
            </div>
          </div>
          <div className="row">
            <Unbidden value>{children}</Unbidden>
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  )
}
