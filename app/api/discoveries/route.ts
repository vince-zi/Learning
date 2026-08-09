// ============================================================
// API Route: /api/discoveries
// 英语结算报告：事实由本轮数据库记录构建，模型只负责受约束的叙述润色。
// ============================================================

import { NextResponse } from 'next/server'
import { getServerClient } from '@/lib/db/supabase-server'
import { v4 as uuidv4 } from 'uuid'
import { getCachedProvider } from '@/interface/ai/provider-factory'
import { getRequestUserId, requireSessionOwner } from '@/lib/server/session-auth'
import { VALID_KNOWLEDGE_NODE_IDS } from '@/lib/learning/english-star-map'
import { buildAssessmentProfile } from '@/lib/learning/assessment-profile'
import {
  parseReviewGrowthEvidence,
  type ReviewGrowthEvidence,
} from '@/lib/review/growth-evidence'
import {
  buildSessionReportFacts,
  createSessionReport,
  getFallbackNarrative,
  parseSessionReportNarrative,
  type SessionReportFacts,
  type SessionReport,
  type SessionReportNarrative,
} from '@/lib/learning/session-report'

const STRENGTHS_MAP: Record<string, string> = {
  'expression-chinglish': '成功攻克中式英语表达习惯，开始运用更地道的句式结构',
  'grammar-preposition': '掌握了常见英语介词的搭配规律，空间和抽象关系表达更精确',
  'grammar-article': '对名词单复数及冠词的泛指/特指建立了清晰的语感边界',
  'grammar-tense': '能够在过去时和现在时等时态语境中准确切换，叙事条理清晰',
  'vocabulary-collocation': '积累了多组地道的英语词汇固定搭配，表达更为流畅自然',
}

const WEAKNESSES_MAP: Record<string, string> = {
  'expression-chinglish': '有时受中文思维直译影响，需进一步打破固有字对字翻译习惯',
  'grammar-preposition': '部分介词（in/on/at/to）的抽象用法仍有混淆，需巩固固定搭配',
  'grammar-article': '偶尔遗漏定冠词/不定冠词，对单复数及特指的敏感度需提高',
  'grammar-tense': '在叙述过去发生的事时，时态动词的过去式变形规则偶尔会有遗忘',
  'vocabulary-collocation': '部分动宾搭配或词组组装还不够自然，需加强常用词块记忆',
}

function isSchemaColumnError(error: any): boolean {
  const message = String(error?.message || '').toLowerCase()
  return message.includes('column') || message.includes('schema cache')
}

function getFallbackDiscovery(knowledgeNodeId: string) {
  const nodeMap: Record<string, string> = {
    'self-intro': '自我介绍与个人信息',
    'daily-routine': '日常习惯叙述',
    'likes-dislikes': '喜好与感受表达',
    'everyday-situations': '日常场景对话应对',
    'question-asking': '有效提问与信息获取',
    'opinion-expression': '独立观点表达与阐述',
    'comparing-discussing': '多维比较与辩证讨论',
    'storytelling': '个人故事与时序叙述',
    'abstract-thinking': '抽象与假设性思维',
  }
  const nodeName = nodeMap[knowledgeNodeId] || '日常英语口语交流'
  return {
    title: `视觉构图探索：${nodeName}`,
    summary: `本轮围绕“${nodeName}”进行了练习，但当前报告没有足够的结构化纠错证据。`,
    tags: [nodeName],
    insight: '我会继续表达，积累更清晰的学习证据。',
    knowledge_node_id: knowledgeNodeId,
  }
}

function getSafeNarrative(facts: SessionReportFacts): SessionReportNarrative {
  return getFallbackNarrative(facts)
}

async function generateNarrative(facts: SessionReportFacts): Promise<SessionReportNarrative> {
  const fallback = getSafeNarrative(facts)
  if (!facts.coreIssue || facts.evidence.length === 0) return fallback

  try {
    const provider = getCachedProvider()
    const response = await provider.chat({
      systemPrompt: '你是英语学习结算报告的文字编辑。你只能根据输入的结构化事实写简短中文叙述，不能新增原句、修正句、次数、掌握结论或能力等级。若事实不足，必须明确说证据不足。只输出纯 JSON，不要 markdown。',
      messages: [{
        role: 'user',
        content: `根据以下结构化事实生成结算报告叙述。不要改变 facts 中的证据和状态，也不要编造“用户独立答对”或“已经掌握”等结论。

FACTS:
${JSON.stringify({
  stats: facts.stats,
  coreIssue: facts.coreIssue,
  evidence: facts.evidence,
  mastery: facts.mastery,
  nextAction: facts.nextAction,
  confidence: facts.confidence,
}, null, 2)}

输出 JSON：
{
  "title": "不超过 24 字的本轮重点标题",
  "summary": "2 句以内，只概括上面的事实",
  "insight": "第一人称的一句下一步认识，不要夸大掌握程度",
  "tags": ["不超过 3 个短标签"]
}`,
      }],
      maxTokens: 360,
      temperature: 0.2,
    })

    let jsonText = response.content.trim()
    if (jsonText.startsWith('```')) {
      jsonText = jsonText.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
    }
    return parseSessionReportNarrative(JSON.parse(jsonText)) || fallback
  } catch (error) {
    console.warn('[Discoveries] narrative generation failed; using evidence-only fallback:', error)
    return fallback
  }
}

function asReportData(value: unknown): SessionReport | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Partial<SessionReport>
  if (candidate.version !== 1 || !candidate.narrative || !candidate.stats) return null
  return value as SessionReport
}

export async function GET(request: Request) {
  try {
    const userId = getRequestUserId(request)
    if (!userId) {
      return NextResponse.json({ error: 'Identity required' }, { status: 401 })
    }

    const url = new URL(request.url)
    const limit = Math.min(Math.max(Number(url.searchParams.get('limit') || 60), 1), 100)
    const supabase = getServerClient()
    const columns = 'id,title,summary,tags,knowledge_node_id,created_at,report_data'
    let result: any = await supabase
      .from('discoveries')
      .select(columns)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit)

    if (result.error && isSchemaColumnError(result.error)) {
      console.warn('[Discoveries GET] report_data is not deployed; returning legacy discovery fields.')
      result = await supabase
        .from('discoveries')
        .select('id,title,summary,tags,knowledge_node_id,created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(limit)
    }

    if (result.error) {
      console.error('[Discoveries GET] Error:', result.error.message)
      return NextResponse.json({ error: 'Failed to load discoveries' }, { status: 500 })
    }

    const discoveries = (result.data || []).map((item: any) => {
      const reportData = asReportData(item.report_data)
      return {
        ...item,
        reportData,
        insight: reportData?.narrative.insight || null,
      }
    })

    return NextResponse.json({ discoveries })
  } catch (error: any) {
    console.error('[Discoveries GET] Error:', error)
    return NextResponse.json({ error: error.message || 'Failed to load discoveries' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const { sessionId, knowledgeNodeId, module = 'english' } = body

    if (!sessionId) {
      return NextResponse.json({ error: 'sessionId is required' }, { status: 400 })
    }

    const supabase = getServerClient()
    const auth = await requireSessionOwner(supabase, sessionId, getRequestUserId(request))
    if (!auth.ok) return auth.response

    const effectiveUserId = auth.userId
    const isEnglish = (auth.session.module || module) === 'english'
    const [messagesRes, photosRes, profileRes, allErrorsRes, sessionErrorsRes] = await Promise.all([
      supabase
        .from('messages')
        .select('id,role,content,created_at,metadata')
        .eq('session_id', sessionId)
        .order('created_at', { ascending: true }),
      supabase
        .from('photos')
        .select('image_url,upload_order')
        .eq('session_id', sessionId)
        .order('upload_order', { ascending: true }),
      (isEnglish && effectiveUserId !== 'anonymous')
        ? supabase.from('english_learner_profiles').select('*').eq('user_id', effectiveUserId).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      isEnglish
        ? supabase
            .from('error_records')
            .select('id,user_id,session_id,original_text,corrected_text,error_type,error_pattern,noted_by_user,created_at')
            .eq('user_id', effectiveUserId)
        : Promise.resolve({ data: [], error: null }),
      isEnglish
        ? supabase
            .from('error_records')
            .select('id,user_id,session_id,original_text,corrected_text,error_type,error_pattern,noted_by_user,created_at')
            .eq('user_id', effectiveUserId)
            .eq('session_id', sessionId)
            .order('created_at', { ascending: true })
        : Promise.resolve({ data: [], error: null }),
    ])

    if (messagesRes.error) throw new Error(`Failed to load session messages: ${messagesRes.error.message}`)
    if (isEnglish && sessionErrorsRes.error) {
      throw new Error(`Failed to load session evidence: ${sessionErrorsRes.error.message}`)
    }

    const messages = messagesRes.data || []
    const photos = photosRes.data || []
    const currentProfile = profileRes.data
    const allErrors = allErrorsRes.data || []
    const sessionErrors = sessionErrorsRes.data || []
    const replayEvidence = messages
      .map((message: any) => parseReviewGrowthEvidence(message.metadata?.reviewEvidence))
      .filter((value): value is ReviewGrowthEvidence => value !== null)
    const replayEvidenceByTargetId = new Map(replayEvidence.map(item => [item.targetId, item]))
    const completedReplayTargetIds = Array.from(new Set(
      [
        ...messages
          .map((message: any) => message.metadata?.resolvedReviewTargetId)
          .filter((value: unknown): value is string => typeof value === 'string' && value.length > 0),
        ...replayEvidence.map(item => item.targetId),
      ],
    ))
    let completedReplayErrors: any[] = []
    if (isEnglish && completedReplayTargetIds.length > 0) {
      const completedReplayRes = await supabase
        .from('error_records')
        .select('id,user_id,session_id,original_text,corrected_text,error_type,error_pattern,noted_by_user,created_at')
        .eq('user_id', effectiveUserId)
        .in('id', completedReplayTargetIds)
      if (completedReplayRes.error) {
        throw new Error(`Failed to load completed replay evidence: ${completedReplayRes.error.message}`)
      }
      completedReplayErrors = (completedReplayRes.data || []).map((error: any) => ({
        ...error,
        resolved_in_session: true,
        review_evidence: replayEvidenceByTargetId.get(error.id) || null,
      }))
    }

    const reportErrorMap = new Map<string, any>()
    sessionErrors.forEach((error: any) => reportErrorMap.set(error.id, error))
    completedReplayErrors.forEach((error: any) => reportErrorMap.set(error.id, error))
    const reportErrors = Array.from(reportErrorMap.values())
    const beforePhotoUrl = photos.find((photo: any) => photo.upload_order === 1)?.image_url || photos[0]?.image_url
    const afterPhotoUrl = photos.find((photo: any) => photo.upload_order === 2)?.image_url

    let cardData: any
    let report: SessionReport | null = null

    if (isEnglish) {
      const userMessages = messages.filter((message: any) => message.role === 'user' && message.content !== '[INIT_FREE_CONVERSATION]')
      const totalUserCharCount = userMessages.reduce((sum: number, message: any) => sum + String(message.content || '').length, 0)
      const facts = buildSessionReportFacts({ messages, errors: reportErrors })

      // A deterministically completed replay is valid learning evidence even when
      // the target itself is a short word (for example, "cat").
      if ((facts.stats.userTurns < 1 || totalUserCharCount < 8) && completedReplayErrors.length === 0) {
        return NextResponse.json({
          success: false,
          tooShort: true,
          error: '对话过短，未产生知识点积累',
        })
      }

      const narrative = await generateNarrative(facts)
      report = createSessionReport({ sessionId, facts, narrative })
      cardData = {
        title: report.narrative.title,
        summary: report.narrative.summary,
        insight: report.narrative.insight,
        tags: report.narrative.tags,
      }
    } else {
      cardData = getFallbackDiscovery(knowledgeNodeId || 'visual-focus')
    }

    const validNodes = isEnglish
      ? VALID_KNOWLEDGE_NODE_IDS
      : ['visual-focus', 'visual-balance', 'frame-boundary', 'light-direction', 'exposure-triangle', 'color-temperature', 'color-contrast', 'time-visualization', 'perspective-narrative']
    // 节点以服务端已授权会话为准；模型不能替换用户当前正在练习的节点。
    const sessionNodeId = auth.session.current_knowledge_node_id || knowledgeNodeId
    const finalNodeId = sessionNodeId && validNodes.includes(sessionNodeId)
      ? sessionNodeId
      : (cardData.knowledge_node_id && validNodes.includes(cardData.knowledge_node_id))
        ? cardData.knowledge_node_id
        : (isEnglish ? 'self-intro' : 'visual-focus')

    let profilePromise: PromiseLike<unknown> = Promise.resolve()
    if (isEnglish && effectiveUserId !== 'anonymous' && !allErrorsRes.error) {
      const profileResponses = messages
        .filter((message: any) => message.role === 'user' && message.content !== '[INIT_FREE_CONVERSATION]')
        .map((message: any) => String(message.content || ''))
      const evidenceProfile = buildAssessmentProfile(profileResponses, currentProfile)
      const currentLearningState = currentProfile?.learning_state && typeof currentProfile.learning_state === 'object'
        ? currentProfile.learning_state
        : {}
      const unsolvedErrors = allErrors.filter((error: any) => !error.noted_by_user)
      const solvedErrors = allErrors.filter((error: any) => error.noted_by_user)
      const strengthsSet = new Set<string>()
      solvedErrors.forEach((error: any) => {
        if (STRENGTHS_MAP[error.error_type]) strengthsSet.add(STRENGTHS_MAP[error.error_type])
      })
      const strengths = Array.from(strengthsSet).slice(0, 2)

      const weaknessesSet = new Set<string>()
      unsolvedErrors.forEach((error: any) => {
        if (WEAKNESSES_MAP[error.error_type]) weaknessesSet.add(WEAKNESSES_MAP[error.error_type])
      })
      const weaknesses = Array.from(weaknessesSet).slice(0, 2)

      const baseProfileUpdate = {
          user_id: effectiveUserId,
          cefr_level: evidenceProfile.cefrLevel,
          known_vocabulary_size: evidenceProfile.knownVocabularySize,
          strengths: strengths.length > 0 ? strengths : (currentProfile?.strengths || []),
          weaknesses: weaknesses.length > 0 ? weaknesses : (currentProfile?.weaknesses || []),
          error_patterns: evidenceProfile.errorPatterns,
          sentences_produced: (currentProfile?.sentences_produced || 0) + evidenceProfile.newSentencesProduced,
          sessions_completed: (currentProfile?.sessions_completed || 0) + 1,
          updated_at: new Date().toISOString(),
      }

      profilePromise = (async () => {
        const enrichedProfileUpdate = {
          ...baseProfileUpdate,
          profile_schema_version: 3,
          learning_state: {
            ...currentLearningState,
            evidenceSampleCount: evidenceProfile.sampleCount,
            evidenceTotalWords: evidenceProfile.totalWordsObserved,
            evidenceConfidence: evidenceProfile.levelConfidence,
            vocabularyMetric: evidenceProfile.vocabularyMetric,
            observedVocabularySize: evidenceProfile.knownVocabularySize,
            recentFluency: evidenceProfile.averageScores.fluency,
            recentAccuracy: evidenceProfile.averageScores.accuracy,
            recentComplexity: evidenceProfile.averageScores.complexity,
          },
        }
        let result = await supabase
          .from('english_learner_profiles')
          .upsert(enrichedProfileUpdate, { onConflict: 'user_id' })

        if (result.error && isSchemaColumnError(result.error)) {
          console.warn('[Discoveries POST] evidence profile columns are not deployed; saving legacy fields only.')
          result = await supabase
            .from('english_learner_profiles')
            .upsert(baseProfileUpdate, { onConflict: 'user_id' })
        }

        if (result.error) console.error('Failed to upsert english learner profile:', result.error.message)
      })()
    }

    const discoveryId = uuidv4()
    const discoveryPayload: Record<string, unknown> = {
      id: discoveryId,
      session_id: sessionId,
      user_id: effectiveUserId,
      title: cardData.title,
      summary: cardData.summary,
      photo_urls: [beforePhotoUrl, afterPhotoUrl].filter(Boolean),
      tags: cardData.tags,
      source_round: 2,
      knowledge_node_id: finalNodeId,
    }
    if (report) discoveryPayload.report_data = report

    let insertRes = await supabase.from('discoveries').insert(discoveryPayload)
    let reportPersistenceWarning: string | undefined
    if (insertRes.error && report && isSchemaColumnError(insertRes.error)) {
      console.warn('[Discoveries POST] report_data is not deployed; saving legacy discovery fields only.')
      const legacyPayload = { ...discoveryPayload }
      delete legacyPayload.report_data
      insertRes = await supabase.from('discoveries').insert(legacyPayload)
      reportPersistenceWarning = '报告已生成，但数据库尚未应用报告详情字段；本次报告在历史记录中暂不可展开。'
    }

    if (insertRes.error) {
      console.error('[Discoveries POST] Failed to save discovery:', insertRes.error.message)
      return NextResponse.json({
        success: false,
        error: '报告生成了，但保存失败，未确认写入历史记录。',
        report,
      }, { status: 500 })
    }

    const updateSessionPromise = supabase
      .from('learning_sessions')
      .update({ discovery_count: Number(auth.session.discovery_count || 0) + 1 })
      .eq('id', sessionId)
      .eq('user_id', effectiveUserId)

    const [updateRes] = await Promise.all([updateSessionPromise, profilePromise])
    if (updateRes.error) {
      console.error('[Discoveries POST] Failed to update session discovery count:', updateRes.error.message)
      reportPersistenceWarning = reportPersistenceWarning || '报告已保存，但会话统计更新未确认。'
    }

    const discovery = {
      id: discoveryId,
      ...cardData,
      knowledge_node_id: finalNodeId,
      beforePhotoUrl,
      afterPhotoUrl,
      report,
      reportData: report,
      persistenceWarning: reportPersistenceWarning,
    }

    return NextResponse.json({
      success: true,
      discovery,
      persistenceWarning: reportPersistenceWarning,
    })
  } catch (error: any) {
    console.error('[Discoveries API] Error:', error)
    return NextResponse.json({ error: error.message || 'Failed to settle learning report' }, { status: 500 })
  }
}
