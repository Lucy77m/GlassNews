import type { ComponentPropsWithRef } from 'react'
import { cn } from '@/lib/utils'

/** Keep the native button as the virtual row's direct child for sizing and focus. */
export function ListRow({ className, ...props }: ComponentPropsWithRef<'button'>) {
  return <button type="button" {...props} className={cn('gn-feed-row', className)} />
}
