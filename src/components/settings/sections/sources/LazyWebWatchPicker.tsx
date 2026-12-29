import { lazy, Suspense, useState, type ComponentProps } from 'react'

const Picker = lazy(() => import('./WebWatchPickerModal').then((m) => ({ default: m.WebWatchPickerModal })))

/** Loads the picker on first open, then keeps it mounted so an unfinished setup survives closing. */
export function LazyWebWatchPicker(props: ComponentProps<typeof Picker>) {
  const [opened, setOpened] = useState(props.open)
  if (props.open && !opened) setOpened(true)
  return opened || props.open ? <Suspense fallback={null}><Picker {...props} /></Suspense> : null
}
