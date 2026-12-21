import { useLayoutEffect, useRef, type RefObject } from 'react'
import type { DossierEvidencePacket } from '@/contracts/dossier'

type FocusIntent = 'created' | 'deleted' | 'canceled'
type Phase = 'loading' | 'ready' | 'error'
type FocusNodes = {
  headingRef: RefObject<HTMLHeadingElement | null>
  detailsRetryRef: RefObject<HTMLButtonElement | null>
  railCreateRef: RefObject<HTMLButtonElement | null>
  mainCreateRef: RefObject<HTMLButtonElement | null>
  selectedButtonRef: RefObject<HTMLButtonElement | null>
  createOrigin: RefObject<HTMLButtonElement | null>
}

function targetAfterDossierAction(intent: FocusIntent, nodes: FocusNodes, collapsed: boolean, detailsPhase: Phase, listPhase: Phase): HTMLElement | null {
  if (intent === 'canceled') {
    const opener = nodes.createOrigin.current
    if (opener?.isConnected && !opener.closest('[inert]')) return opener
    return collapsed ? nodes.mainCreateRef.current : nodes.railCreateRef.current
  }
  if (intent === 'created') {
    return nodes.headingRef.current ?? (detailsPhase === 'error' ? nodes.detailsRetryRef.current : null)
  }
  if (listPhase === 'loading') return null
  return collapsed
    ? nodes.headingRef.current ?? nodes.mainCreateRef.current
    : nodes.selectedButtonRef.current ?? nodes.railCreateRef.current
}

export function useDossierWorkspaceFocus(
  creating: boolean, collapsed: boolean, selectedId: string, packet: DossierEvidencePacket | undefined,
  detailsPhase: Phase, listPhase: Phase,
) {
  const headingRef = useRef<HTMLHeadingElement>(null)
  const detailsRetryRef = useRef<HTMLButtonElement>(null)
  const railCreateRef = useRef<HTMLButtonElement>(null)
  const mainCreateRef = useRef<HTMLButtonElement>(null)
  const selectedButtonRef = useRef<HTMLButtonElement>(null)
  const createOrigin = useRef<HTMLButtonElement>(null)
  const createInputRef = useRef<HTMLInputElement>(null)
  const focusAfter = useRef<FocusIntent | null>(null)

  useLayoutEffect(() => {
    if (creating) createInputRef.current?.focus()
  }, [creating, collapsed])
  useLayoutEffect(() => {
    if (!focusAfter.current) return
    const target = targetAfterDossierAction(focusAfter.current, {
      headingRef, detailsRetryRef, railCreateRef, mainCreateRef, selectedButtonRef, createOrigin,
    }, collapsed, detailsPhase, listPhase)
    if (!target) return
    focusAfter.current = null
    target.focus()
  }, [creating, collapsed, selectedId, packet, detailsPhase, listPhase])

  return { headingRef, detailsRetryRef, railCreateRef, mainCreateRef, selectedButtonRef, createOrigin, createInputRef, focusAfter }
}
