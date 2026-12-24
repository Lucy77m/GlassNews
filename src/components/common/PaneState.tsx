import { ContentState, type ContentStateProps } from './ContentState'

/** A state that stands in for the whole pane. */
export function PaneState(props: ContentStateProps) {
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
