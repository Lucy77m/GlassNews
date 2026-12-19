/** The public repository shared by desktop releases and browser-safe mobile consumers. */
export const GLASSNEWS_RELEASE_REPOSITORY = Object.freeze({ owner: 'Lucy77m', repo: 'GlassNews' })

const slug = `${GLASSNEWS_RELEASE_REPOSITORY.owner}/${GLASSNEWS_RELEASE_REPOSITORY.repo}`
export const GLASSNEWS_REPOSITORY_WEB_URL = `https://github.com/${slug}`
export const GLASSNEWS_RELEASES_WEB_URL = `${GLASSNEWS_REPOSITORY_WEB_URL}/releases`
export const GLASSNEWS_LATEST_RELEASE_API = `https://api.github.com/repos/${slug}/releases/latest`
