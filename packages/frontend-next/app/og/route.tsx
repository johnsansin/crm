import { ImageResponse } from 'next/og'
import { getBlogPostBySlug } from '@/data/blogPosts'

export const runtime = 'nodejs'

const PALETTE: Record<string, [string, string]> = {
  'CRM Basics': ['#0ea5e9', '#2563eb'],
  'Buying Guide': ['#8b5cf6', '#9333ea'],
  Sales: ['#10b981', '#0d9488'],
  Automation: ['#f59e0b', '#ea580c'],
  Integrations: ['#06b6d4', '#0284c7'],
  Marketing: ['#ec4899', '#e11d48'],
  'AI & Technology': ['#6366f1', '#2563eb'],
  Enterprise: ['#64748b', '#334155'],
  Support: ['#d946ef', '#db2777'],
  Comparisons: ['#0ea5e9', '#7c3aed'],
  'Small Business': ['#f97316', '#db2777'],
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const slug = searchParams.get('slug') || ''

  const post = slug ? getBlogPostBySlug(slug) : undefined
  const title = post?.title || searchParams.get('title') || 'BizForce CRM'
  const category = post?.category || 'CRM'
  const readTime = post?.readTime || ''
  const [c1, c2] = PALETTE[category] || PALETTE['CRM Basics']

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '64px 72px',
          background: `linear-gradient(135deg, ${c1} 0%, ${c2} 100%)`,
          color: '#ffffff',
          fontFamily: 'sans-serif',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: 14,
              background: 'rgba(255,255,255,0.94)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: c2,
              fontSize: 30,
              fontWeight: 800,
            }}
          >
            B
          </div>
          <div style={{ marginLeft: 18, fontSize: 30, fontWeight: 700 }}>BizForce CRM</div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div
            style={{
              display: 'flex',
              alignSelf: 'flex-start',
              padding: '8px 18px',
              borderRadius: 999,
              background: 'rgba(255,255,255,0.22)',
              fontSize: 24,
              fontWeight: 700,
              letterSpacing: 1,
            }}
          >
            {category}
          </div>
          <div
            style={{
              marginTop: 26,
              fontSize: title.length > 68 ? 50 : 60,
              fontWeight: 800,
              lineHeight: 1.16,
              letterSpacing: -1,
              display: 'flex',
            }}
          >
            {title}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', fontSize: 26, opacity: 0.92 }}>
          {post ? (
            <>
              <div>{post.author}</div>
              <div style={{ margin: '0 14px' }}>|</div>
              <div>{post.date}</div>
              {readTime ? (
                <>
                  <div style={{ margin: '0 14px' }}>|</div>
                  <div>{readTime}</div>
                </>
              ) : null}
            </>
          ) : (
            <div>All-in-One CRM for Growing Businesses</div>
          )}
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: {
        'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
      },
    }
  )
}
