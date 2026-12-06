import { useEffect, useRef, useState, type FormEvent } from 'react'
import type {
  PostCommentEvent,
  PostCommentPage,
  PublicPostEvent,
} from '../lib/devnet-events'

type DisplayPublicPost = PublicPostEvent & { sample?: boolean }

const SAMPLE_PUBLIC_POSTS: DisplayPublicPost[] = [
  {
    author: 'mira_lines',
    content: 'Finally got the devnet messaging flow running. Next up: making the feed feel at home.',
    transactionHash: 'sample-mira-lines',
    blockNumber: 0,
    transactionIndex: 0,
    sample: true,
  },
  {
    author: 'niko_builds',
    content: 'Small progress is still progress. Shipped a profile edit without extra transactions today.',
    transactionHash: 'sample-niko-builds',
    blockNumber: 0,
    transactionIndex: 1,
    sample: true,
  },
  {
    author: 'sol_stark',
    content: 'What are you building this week? Share a little win, even if it is just fixing one bug.',
    transactionHash: 'sample-sol-stark',
    blockNumber: 0,
    transactionIndex: 2,
    sample: true,
  },
]

type Props = {
  publicPosts: PublicPostEvent[]
  onLoadComments: (postHash: string, continuationToken?: string) => Promise<PostCommentPage>
  onSubmitComment: (postHash: string, content: string) => Promise<PostCommentEvent | null>
  onPostDetailChange: (isOpen: boolean) => void
  detailError: string
  detailNotice: string
  detailTransactionHash: string
  publicPostText: string
  onPublicPostTextChange: (value: string) => void
  onSubmitPublicPost: (event: FormEvent<HTMLFormElement>) => void
  onRefresh: () => void
  refreshing: boolean
  busy: boolean
  profileName: (address: string) => string
}

function SocialFeed({
  publicPosts,
  onLoadComments,
  onSubmitComment,
  onPostDetailChange,
  detailError,
  detailNotice,
  detailTransactionHash,
  publicPostText,
  onPublicPostTextChange,
  onSubmitPublicPost,
  onRefresh,
  refreshing,
  busy,
  profileName,
}: Props) {
  const [publicPostsCollapsed, setPublicPostsCollapsed] = useState(false)
  const [postsPerPage, setPostsPerPage] = useState(20)
  const [currentPage, setCurrentPage] = useState(1)
  const [selectedPost, setSelectedPost] = useState<DisplayPublicPost | null>(null)
  const [comments, setComments] = useState<PostCommentEvent[]>([])
  const [commentContinuationToken, setCommentContinuationToken] = useState<string>()
  const [commentText, setCommentText] = useState('')
  const [loadingComments, setLoadingComments] = useState(false)
  const [commentError, setCommentError] = useState('')
  const commentRequestIdRef = useRef(0)
  const feedScrollPositionRef = useRef(0)
  const displayedPublicPosts: DisplayPublicPost[] = publicPosts.length
    ? [...publicPosts].reverse()
    : SAMPLE_PUBLIC_POSTS
  const previousPostCountRef = useRef(displayedPublicPosts.length)
  const totalPages = Math.max(1, Math.ceil(displayedPublicPosts.length / postsPerPage))
  const paginatedPosts = displayedPublicPosts.slice(
    (currentPage - 1) * postsPerPage,
    currentPage * postsPerPage,
  )
  const sectionHeading = (title: string) => (
    <div className="feed-section-heading">
      <h2>{title}</h2>
      <button
        type="button"
        className="collapse-toggle"
        aria-label={`${publicPostsCollapsed ? 'Expand' : 'Collapse'} public posts`}
        aria-expanded={!publicPostsCollapsed}
        onClick={() => setPublicPostsCollapsed((collapsed) => !collapsed)}
      >
        <span
          className={publicPostsCollapsed ? 'collapse-chevron collapsed' : 'collapse-chevron'}
          aria-hidden="true"
        />
      </button>
    </div>
  )
  const loadComments = async (
    postHash: string,
    continuationToken?: string,
    append = false,
  ) => {
    const requestId = ++commentRequestIdRef.current
    setLoadingComments(true)
    setCommentError('')
    try {
      const page = await onLoadComments(postHash, continuationToken)
      if (requestId !== commentRequestIdRef.current) return
      setComments((current) => {
        const next = new Map(
          (append ? [...current, ...page.comments] : page.comments).map((comment) => [
            comment.transactionHash,
            comment,
          ]),
        )
        return [...next.values()]
      })
      setCommentContinuationToken(page.continuationToken)
    } catch (loadError) {
      if (requestId === commentRequestIdRef.current) {
        setCommentError(
          loadError instanceof Error ? loadError.message : 'Could not load comments.',
        )
      }
    } finally {
      if (requestId === commentRequestIdRef.current) setLoadingComments(false)
    }
  }
  const openPost = (post: DisplayPublicPost) => {
    feedScrollPositionRef.current = window.scrollY
    commentRequestIdRef.current += 1
    setSelectedPost(post)
    onPostDetailChange(true)
    setComments([])
    setCommentContinuationToken(undefined)
    setCommentText('')
    if (!post.sample) void loadComments(post.transactionHash)
    window.requestAnimationFrame(() => window.scrollTo(0, 0))
  }
  const returnToFeed = () => {
    commentRequestIdRef.current += 1
    setSelectedPost(null)
    onPostDetailChange(false)
    setLoadingComments(false)
    setCommentText('')
    setCommentError('')
    window.requestAnimationFrame(() => window.scrollTo(0, feedScrollPositionRef.current))
  }
  const submitComment = async (event: FormEvent<HTMLFormElement>, postHash: string) => {
    event.preventDefault()
    const content = commentText.trim()
    if (!content || new TextEncoder().encode(content).length > 280) {
      setCommentError('Comments must be between 1 and 280 UTF-8 bytes.')
      return
    }
    setCommentError('')
    const requestId = commentRequestIdRef.current
    try {
      const comment = await onSubmitComment(postHash, content)
      if (comment && requestId === commentRequestIdRef.current) {
        setComments((current) => [
          ...new Map(
            [...current, comment].map((item) => [item.transactionHash, item]),
          ).values(),
        ])
        setCommentText('')
      }
    } catch (submitError) {
      setCommentError(
        submitError instanceof Error ? submitError.message : 'Could not post the comment.',
      )
    }
  }

  useEffect(() => {
    setCurrentPage((page) => Math.min(page, totalPages))
  }, [totalPages])

  useEffect(() => {
    if (previousPostCountRef.current === displayedPublicPosts.length) return
    previousPostCountRef.current = displayedPublicPosts.length
    if (!selectedPost) setCurrentPage(1)
  }, [displayedPublicPosts.length, selectedPost])

  useEffect(() => {
    if (!commentError) return
    const timeoutId = window.setTimeout(() => setCommentError(''), 30_000)
    return () => window.clearTimeout(timeoutId)
  }, [commentError])

  if (selectedPost) {
    return (
      <section className="feed-column">
        <div className="feed-heading">
          <div>
            <button type="button" className="quiet-button" onClick={returnToFeed}>
              Back to feed
            </button>
            <span className="eyebrow post-detail-eyebrow">POST</span>
            <h1>Post and replies</h1>
          </div>
        </div>
        {detailError ? <p className="form-error" role="alert">{detailError}</p> : null}
        {detailNotice ? (
          <p className="form-success" role="status">
            {detailNotice}
            {detailTransactionHash ? <code>{detailTransactionHash}</code> : null}
          </p>
        ) : null}

        <article className="panel feed-item">
          <div className="feed-item-heading">
            <strong>
              @{selectedPost.sample ? selectedPost.author : profileName(selectedPost.author)}
            </strong>
            <span>{selectedPost.sample ? 'Sample · local preview' : 'Public'}</span>
          </div>
          <p>{selectedPost.content}</p>
          <code>
            {selectedPost.sample
              ? 'Local demo content · not on-chain'
              : selectedPost.transactionHash}
          </code>
        </article>

        {selectedPost.sample ? (
          <p className="subtle-copy">Replies are available on published posts only.</p>
        ) : (
          <section className="post-comments" aria-live="polite">
            <h2>Replies</h2>
            <form
              className="stack-form"
              onSubmit={(event) => void submitComment(event, selectedPost.transactionHash)}
            >
              <label htmlFor={`comment-${selectedPost.transactionHash}`}>Add a reply</label>
              <textarea
                id={`comment-${selectedPost.transactionHash}`}
                maxLength={280}
                rows={2}
                placeholder="Write a public reply…"
                value={commentText}
                onChange={(event) => setCommentText(event.target.value)}
              />
              <div className="form-footer">
                <span>
                  {new TextEncoder().encode(commentText).length}/280 bytes · public on-chain
                </span>
                <button type="submit" disabled={busy || !commentText.trim()}>
                  Post reply
                </button>
              </div>
            </form>
            {commentError ? (
              <p className="form-error" role="alert">{commentError}</p>
            ) : null}
            {loadingComments && !comments.length ? (
              <p className="subtle-copy">Loading replies…</p>
            ) : comments.length ? (
              <div className="comment-list">
                {comments.map((comment) => (
                  <article className="comment-item" key={comment.transactionHash}>
                    <div className="feed-item-heading">
                      <strong>@{profileName(comment.author)}</strong>
                      <span>Public</span>
                    </div>
                    <p>{comment.content}</p>
                  </article>
                ))}
              </div>
            ) : loadingComments || commentError ? null : (
              <p className="subtle-copy">No replies yet.</p>
            )}
            {commentContinuationToken ? (
              <button
                type="button"
                className="quiet-button"
                disabled={loadingComments}
                onClick={() =>
                  void loadComments(
                    selectedPost.transactionHash,
                    commentContinuationToken,
                    true,
                  )
                }
              >
                {loadingComments ? 'Loading…' : 'Load more replies'}
              </button>
            ) : null}
          </section>
        )}
      </section>
    )
  }

  return (
    <section className="feed-column">
      <div className="feed-heading">
        <div>
          <span className="eyebrow">SOCIAL FEED</span>
          <h1>Public posts</h1>
          <p className="feed-refresh-note">
            Checks for new public posts every 10 seconds while the feed is open.
          </p>
        </div>
        <button type="button" className="quiet-button" onClick={onRefresh} disabled={refreshing}>
          {refreshing ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      <section className="panel composer-panel">
        <h2>Public post</h2>
        <form className="stack-form" onSubmit={onSubmitPublicPost}>
          <textarea
            maxLength={280}
            rows={3}
            placeholder="Share an update publicly…"
            value={publicPostText}
            onChange={(event) => onPublicPostTextChange(event.target.value)}
          />
          <div className="form-footer">
            <span>{new TextEncoder().encode(publicPostText).length}/280 bytes · visible to everyone</span>
            <button type="submit" disabled={busy || !publicPostText.trim()}>
              Publish public post
            </button>
          </div>
        </form>
      </section>

      <section className="feed-list" aria-live="polite">
        <section className="feed-section">
          {sectionHeading('Public posts')}
          {!publicPostsCollapsed ? (
            <>
              {!publicPosts.length ? (
                <p className="subtle-copy demo-note">
                  Sample posts for preview only; these are not on-chain or posted by real users.
                </p>
              ) : null}
              <div className="post-pagination">
                <label>
                  Posts per page
                  <select
                    value={postsPerPage}
                    onChange={(event) => {
                      setPostsPerPage(Number(event.target.value))
                      setCurrentPage(1)
                    }}
                  >
                    <option value={10}>10</option>
                    <option value={20}>20</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                  </select>
                </label>
                <div className="button-row">
                  <button
                    type="button"
                    className="quiet-button"
                    onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
                    disabled={currentPage === 1}
                  >
                    Previous
                  </button>
                  <span className="page-indicator" aria-live="polite">
                    Page {currentPage} of {totalPages}
                  </span>
                  <button
                    type="button"
                    className="quiet-button"
                    onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
                    disabled={currentPage === totalPages}
                  >
                    Next
                  </button>
                </div>
              </div>
              {paginatedPosts.map((post) => (
                <article className="panel feed-item" key={post.transactionHash}>
                  <button
                    type="button"
                    className="post-card-button"
                    aria-label={`Open post by @${post.sample ? post.author : profileName(post.author)} and view replies`}
                    onClick={() => openPost(post)}
                  >
                    <span className="feed-item-heading">
                      <strong>@{post.sample ? post.author : profileName(post.author)}</strong>
                      <span>{post.sample ? 'Sample · local preview' : 'Public'}</span>
                    </span>
                    <span className="post-card-content">{post.content}</span>
                    <span className="post-card-hash">
                      {post.sample ? 'Local demo content · not on-chain' : post.transactionHash}
                    </span>
                    <span className="post-card-prompt">Open post to see replies</span>
                  </button>
                </article>
              ))}
            </>
          ) : null}
        </section>
      </section>
    </section>
  )
}

export default SocialFeed
