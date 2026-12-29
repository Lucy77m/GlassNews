import { EmptyArt, type Art } from './EmptyArt'
import { ContentState, type ContentStateProps } from './ContentState'

/** A state that stands in for the whole pane. */
export function PaneState({ art, ...props }: ContentStateProps & { art?: Art }) {
  if (art && props.kind === 'empty') return (
    <div className="gn-state-fill gn-empty-art gn-pill-actions">
      <div><EmptyArt art={art} /><ContentState {...props} /></div>
    </div>
  )
  return <div className="gn-state-fill"><ContentState {...props} /></div>
}

/** A state inside a list or a narrow column. */
export function ListState(props: ContentStateProps) {
  return <div className="gn-state-list"><ContentState {...props} /></div>
}

/** One slim line above content that is still on screen. */
export function StateLine(props: ContentStateProps) {
  return <div className="gn-state-line"><ContentState {...props} /></div>
}
