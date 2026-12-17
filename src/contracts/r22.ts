export interface FeedGroupMemberView {
  feedUrl: string
  feedTitle: string
}

export interface FeedGroupNode {
  id: string
  name: string
  parentId?: string
  /** 嵌套路径，以 " / " 连接各级文件夹名。 */
  path: string
  depth: number
  sortOrder: number
  memberCount: number
  members: FeedGroupMemberView[]
}

export interface FeedGroupsListResult {
  groups: FeedGroupNode[]
}

export interface FeedGroupAssignInput {
  feedUrl: string
  feedTitle?: string
  groupId?: string
  groupName?: string
  parentId?: string
}

export interface FeedGroupAssignResult {
  ok: boolean
  groupId?: string
  groupPath?: string
  error?: string
}

export interface R22Bridge {
  feedGroups: {
    list: () => Promise<FeedGroupsListResult>
    assign: (input: FeedGroupAssignInput) => Promise<FeedGroupAssignResult>
  }
}
