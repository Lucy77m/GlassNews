import { useState } from 'react'
import type { DossierEvidencePacket, TopicDossier, UpdateDossierInput } from '@/contracts/dossier'
import { useI18n } from '@/i18n/useI18n'
import { expectDossierOk, expectDossierValue, requireDossierBridge, useDossierAction } from './use-dossier-action'
import type { useDossierRead } from './use-dossier-read'

type Details = ReturnType<typeof useDossierRead<DossierEvidencePacket>>
type WriteAction = ReturnType<typeof useDossierAction>
type DraftInput = { dossierId: string; value: string } | null
type PatchDossier = (patch: UpdateDossierInput, action?: WriteAction, committed?: () => void) => void

/** Only project the fields owned by this confirmed write; concurrent commits can arrive in either order. */
function confirmedDossierFields(dossier: TopicDossier, patch: UpdateDossierInput, confirmed: TopicDossier) {
  const next = { ...dossier }
  if (patch.status !== undefined) next.status = confirmed.status
  if (patch.targetPlatform !== undefined) next.targetPlatform = confirmed.targetPlatform
  if (patch.angleNote !== undefined) next.angleNote = confirmed.angleNote
  return next
}

export function useDossierRecordWrites(details: Details, selectedId: string, reloadList: () => void, onDeleted: () => void) {
  const { t } = useI18n()
  const update = useDossierAction(selectedId, t('dossier.changeFailed'))
  const packet = details.value
  function refreshCurrent() {
    reloadList()
    void details.reload()
  }
  function deleteSelected() {
    const id = packet?.dossier.id
    if (!id) return
    void update.run(async () => expectDossierOk(await requireDossierBridge().delete(id)), () => {
      onDeleted()
      reloadList()
    })
  }
  const patchDossier: PatchDossier = (patch, action = update, committed) => {
    const id = packet?.dossier.id
    if (!id) return
    void action.run(async () => expectDossierValue(await requireDossierBridge().update(id, patch)), (result) => {
      details.apply((before) => ({ ...before, dossier: confirmedDossierFields(before.dossier, patch, result) }))
      committed?.()
      refreshCurrent()
    })
  }
  function handleSavedDraft(saved: TopicDossier) {
    if (!details.active() || saved.id !== selectedId) return
    details.apply((before) => before.dossier.id === saved.id
      ? { ...before, dossier: { ...before.dossier, draftMarkdown: saved.draftMarkdown } }
      : before)
    refreshCurrent()
  }
  return { update, patchDossier, deleteSelected, handleSavedDraft, refreshCurrent }
}

function readDraft(draft: DraftInput, selectedId: string, fallback: string): string {
  return draft?.dossierId === selectedId ? draft.value : fallback
}
function discardSavedDraft(draft: DraftInput, dossierId: string, value: string) {
  return draft?.dossierId === dossierId && draft.value === value ? null : draft
}

export function useDossierMaterialEdits(
  details: Details, selectedId: string, record: ReturnType<typeof useDossierRecordWrites>,
) {
  const { t } = useI18n()
  const [angleDraft, setAngleDraft] = useState<DraftInput>(null)
  const [noteDraft, setNoteDraft] = useState<DraftInput>(null)
  const angleSave = useDossierAction(selectedId, t('dossier.changeFailed'))
  const packet = details.value
  const note = readDraft(noteDraft, selectedId, '')
  const angle = readDraft(angleDraft, selectedId, packet?.dossier.angleNote ?? '')
  function saveAngle() {
    if (!packet || angle.trim() === packet.dossier.angleNote) return
    const id = packet.dossier.id
    record.patchDossier({ angleNote: angle }, angleSave, () => setAngleDraft((old) => discardSavedDraft(old, id, angle)))
  }
  function addNote() {
    const content = note.trim()
    if (!packet || !content) return
    const id = packet.dossier.id
    // Repeating the same submitted action keeps its ID for database-level note identity.
    const input = { itemKind: 'note' as const, entityId: 'note-' + crypto.randomUUID(), title: content.slice(0, 40), excerpt: content, userNote: content }
    void record.update.run(async () => expectDossierValue(await requireDossierBridge().addItem(id, input)), () => {
      setNoteDraft((old) => discardSavedDraft(old, id, note))
      record.refreshCurrent()
    })
  }
  function removeItem(itemId: string) {
    if (!packet) return
    const id = packet.dossier.id
    void record.update.run(async () => expectDossierOk(await requireDossierBridge().removeItem(id, itemId)), record.refreshCurrent)
  }
  function moveItem(index: number, delta: -1 | 1) {
    if (!packet) return
    const id = packet.dossier.id
    const ids = packet.items.map((item) => item.id)
    const target = index + delta
    if (target < 0 || target >= ids.length) return
    const moved = ids[index]
    ids[index] = ids[target]
    ids[target] = moved
    void record.update.run(async () => expectDossierOk(await requireDossierBridge().reorderItems(id, ids)), () => { void details.reload() })
  }

  return {
    note, angle, angleSave, saveAngle, addNote, removeItem, moveItem,
    setAngle(value: string) { angleSave.clear(); setAngleDraft({ dossierId: selectedId, value }) },
    setNote(value: string) { record.update.clear(); setNoteDraft({ dossierId: selectedId, value }) },
  }
}
