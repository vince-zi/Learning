import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { CelebrationBubble } from '@/components/chat/CelebrationBubble'
import { ReviewGrowthNotice } from '@/components/chat/ReviewGrowthNotice'
import type { ReviewGrowthEvidence } from '@/lib/review/growth-evidence'

const reviewEvidence: ReviewGrowthEvidence = {
  version: 1,
  targetId: 'review-target-1',
  kind: 'independent_use',
  stage: 'independent',
  previousMastery: 0,
  masteryLevel: 1,
  observedText: 'I could choose a cat.',
  referenceText: 'I could choose a cat.',
  score: 1,
  recordedAt: '2026-08-09T00:00:00.000Z',
  recommendedDelayDays: 1,
  nextReviewAt: '2026-08-10T00:00:00.000Z',
  title: '你已经自然用出了这个表达',
  detail: '这次没有提示，也没有现场纠错。',
  nextAction: '下一次会换一个场景继续验证。',
}

describe('conversation end actions', () => {
  it('adds continue and end choices to a progress celebration', () => {
    const html = renderToStaticMarkup(
      <CelebrationBubble
        data={{ id: 'celebration-1', type: 'progress', errorType: 'grammar-article', examples: ['cat'] }}
        onContinue={() => undefined}
        onEndSession={() => undefined}
      />,
    )

    expect(html).toContain('继续聊天')
    expect(html).toContain('结束本轮并查看成长')
  })

  it('keeps memory recall non-interruptive', () => {
    const html = renderToStaticMarkup(
      <CelebrationBubble
        data={{ id: 'memory-1', type: 'memory', key: 'pet', value: 'Milo' }}
        onContinue={() => undefined}
        onEndSession={() => undefined}
      />,
    )

    expect(html).not.toContain('结束本轮并查看成长')
  })

  it('makes the review success action explicitly end the session', () => {
    const html = renderToStaticMarkup(
      <ReviewGrowthNotice
        evidence={reviewEvidence}
        onContinue={() => undefined}
        onStartNextScene={() => undefined}
        onEndSession={() => undefined}
      />,
    )

    expect(html).toContain('进入第二场景')
    expect(html).toContain('已安排明天')
    expect(html).toContain('结束本轮并查看成长')
  })

  it('keeps the final retention check delayed instead of offering another immediate scene', () => {
    const html = renderToStaticMarkup(
      <ReviewGrowthNotice
        evidence={{
          ...reviewEvidence,
          kind: 'transfer_use',
          stage: 'consolidating',
          previousMastery: 2,
          masteryLevel: 3,
          recommendedDelayDays: 7,
          nextReviewAt: '2026-08-16T00:00:00.000Z',
        }}
        onContinue={() => undefined}
        onStartNextScene={() => undefined}
        onEndSession={() => undefined}
      />,
    )

    expect(html).toContain('已安排7 天后')
    expect(html).not.toContain('进入第二场景')
    expect(html).not.toContain('再换一个场景')
  })
})
