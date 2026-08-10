// ============================================================
// API Route: POST /api/chat
// AI 对话核心 — 全部由 DeepSeek 驱动，基于用户文字描述
// ============================================================

import { NextResponse } from 'next/server'
import { getCachedProvider } from '@/interface/ai/provider-factory'
import { mockAdapter } from '@/interface/ai/mock-adapter'
import { SYSTEM_PROMPT } from '@/interface/prompts/system-prompt'
import { ENGLISH_SYSTEM_PROMPT, ENGLISH_COACHING_OVERLAY } from '@/interface/prompts/english-system-prompt'
import { diagnose } from '@/engine/diagnosis/cognitive-diagnosis'
import { diagnoseEnglishResponse } from '@/engine/diagnosis/english-error-classifier'
import { regulate } from '@/engine/scaffolding/scaffold-regulator'
import { findCelebrationCandidate, detectRegression, pickMemoryRecall } from '@/engine/goal/celebrations'
import { getServerClient } from '@/lib/db/supabase-server'
import { getFriendlyErrorName, computeTargetFix, extractErrorSpan, generateDetailedDiffHint, generateStepByStepCritique, highlightProblematicParts, getGrammarSkeleton } from '@/lib/errorClassifier'
import type { Message, ModuleType } from '@/core/models/session'
import { photographyKnowledgeGraph } from '@/core/knowledge-graph/photography-graph'
import { englishKnowledgeGraph } from '@/core/knowledge-graph/english-graph'
import { v4 as uuidv4 } from 'uuid'
import { checkQuota, incrementUsage } from '@/lib/quota'
import { LOCAL_TRANSLATION_CHALLENGES, createReviewChallenge, getReviewChallenge, parseLegacyReviewScenario, toLegacyReviewScenario, findBestMatchingChallenge, pickUnusedChallenge, type ReviewChallenge } from '@/lib/review/challenges'
import { evaluateReviewAnswer } from '@/lib/review/answer-evaluator'
import { evaluateReplayTarget } from '@/lib/review/replay-evaluator'
import { checkpointAfterSuccessfulReview, getReviewCheckpoint, nextReviewIntervalDays } from '@/lib/review/state'
import {
  buildNaturalReplayPrompt,
  getReplayContextFromMessages,
  planSuccessfulReplay,
  type ReviewGrowthEvidence,
  type ReviewProgressPlan,
} from '@/lib/review/growth-evidence'
import { getRequestUserId, requireSessionOwner } from '@/lib/server/session-auth'
import { extractDeterministicMemory, getActiveMemoryKv, mergeMemoryFacts, parseLlmMemoryJson, type LearnerMemoryKv } from '@/lib/server/learner-memory'
import { recordCompletedReview } from '@/lib/goal/review-bridge'
import { AIProviderError } from '@/interface/ai/provider-interface'
import {
  LEARNING_CONTRACT_OPENING,
  buildLearningContractPrompt,
  inferLearningContract,
  keepOnlyLastQuestion,
  normalizeLearningContract,
} from '@/lib/learning/learning-contract'
import {
  isEligibleLearningEvidence,
  selectUsableCorrection,
} from '@/lib/learning/error-quality'


function getWhyExplanation(errorType: string, original: string = ''): string {
  const lower = (original || '').toLowerCase()

  if (/very\s+(like|love|enjoy)/i.test(lower)) {
    return '中文里习惯说"我很喜欢"，但英语中的 very 属于程度副词，不能直接修饰动词(like/love)。母语者习惯把 really 放在动词前，或者在句尾加上 very much。'
  }
  if (/open\s+the\s+(light|tv|computer)/i.test(lower)) {
    return '英文中区分"物理开启"与"电路接通"。开关电器、灯具属于接通电路，必须使用 turn on / turn off；而 open / close 仅用于打开或关闭物理门窗、书本或盒子。'
  }
  if (/discuss\s+about/i.test(lower)) {
    return 'discuss 本身就是一个及物动词（已经包含了"关于..."的涵义），后面可以直接接讨论的主题，不需要再加多余的介词 about。'
  }
  if (/(?:yesterday|last|ago)\b/i.test(lower) || /\b(go|buy|watch|finish|see|make|take)\b/i.test(lower)) {
    return '英语时态讲究"时间锚定"。当句子明确发生在过去的时间点（如 yesterday, last week, ago），谓语动词必须变身使用过去式（如 go→went, watch→watched），保持时间概念上的一致。'
  }

  const defaultWhy: Record<string, string> = {
    'grammar-tense': '过去发生的事情在英语中必须使用动词过去式，这是为了在时间维度上精准传达动作已完成的状态。',
    'grammar-article': '英语中的单数可数名词不能单独裸奔，前面加上 a/an/the 可以明确指出词义的限定范围或泛指关系。',
    'grammar-preposition': '介词是动词与名词之间的"逻辑黏合剂"，固定搭配是母语者长期积累形成的习惯，使用正确可以让表达更加自然地道。',
    'grammar-word-order': '英语是严格遵循"主-动-宾"框架的语言，否定句与疑问句借用助动词可以使句子结构更加稳固清晰。',
    'grammar-agreement': '第三人称单数主语与谓语动词的三单变形体现了主谓呼应原则，能够避免句法指代上的模糊。',
    'vocabulary-choice': '地道表达讲究词汇间的"习惯性搭配 (Collocation)"，选择母语者高频使用的词汇能让表达更生动精准。',
    'expression-chinglish': '避免逐字直译中文，采用符合英语天然语序和表达习惯的方式重新组织，是迈向流利英语的核心关键。',
  }

  return defaultWhy[errorType] || defaultWhy['expression-chinglish']
}

// ============================================================
// Greeting personalization helpers
// ============================================================

function determineEnglishLevel(errors: unknown[], discoveries: unknown[]): 'A1-A2' | 'B1-B2' | 'C1-C2' {
  let level: 'A1-A2' | 'B1-B2' | 'C1-C2' = 'A1-A2'
  if (errors && errors.length > 0) {
    const errorTypes = errors.map(e => (e as { error_type?: string }).error_type)
    const errorSeverities = errors.map(e => (e as { severity?: string }).severity)
    const hasComplexErrors = errorTypes.some(t =>
      t === 'clause-error' ||
      t === 'preposition-collocation' ||
      t === 'vocabulary-misuse'
    )
    if (errors.length > 8 || hasComplexErrors) level = 'B1-B2'
    const hasAdvancedErrors = errorSeverities.some(s => s === 'advanced') || errorTypes.some(t => t === 'style-register')
    if (hasAdvancedErrors) level = 'C1-C2'
  }
  if (discoveries && discoveries.length > 0) {
    const nodeIds = discoveries.map(d => (d as { knowledge_node_id?: string }).knowledge_node_id)
    const hasMidNode = nodeIds.some(id =>
      id === 'opinion-expression' ||
      id === 'comparing-discussing' ||
      id === 'storytelling'
    )
    const hasHighNode = nodeIds.some(id => id === 'abstract-thinking')
    if (hasHighNode) level = 'C1-C2'
    else if (hasMidNode && level === 'A1-A2') level = 'B1-B2'
  }
  return level
}

const GREETING_TOPICS: Array<{ id: string; name: string }> = [
  { id: 'hobbies', name: 'Hobbies & Free-time activities (what they do on weekends)' },
  { id: 'movies', name: 'Entertainment (movies, books, music)' },
  { id: 'travel', name: 'Travel & Places (favorite cities, vacation plans)' },
  { id: 'sports', name: 'Sports & Outdoors (hiking, basketball, working out)' },
  { id: 'pets', name: 'Pets & Animals (dogs, cats)' },
  { id: 'weather', name: 'Weather & Seasons (current weather, favorite season)' },
  { id: 'routines', name: 'Daily routines (morning routines, habits)' },
  { id: 'goals', name: 'Future plans or goals' },
  { id: 'food', name: 'Food, drinks, or favorite restaurants' },
]

// 稳定记忆键 → 开场话题
const MEMORY_TOPIC_MAP: Record<string, string> = {
  hobby: 'hobbies',
  likes: 'hobbies',
  pet: 'pets',
  job: 'routines',
  works_as: 'routines',
  location: 'travel',
  from: 'travel',
  learning_goal: 'goals',
  studies: 'goals',
}

// 等级 → 优先话题池
const LEVEL_TOPICS: Record<'A1-A2' | 'B1-B2' | 'C1-C2', string[]> = {
  'A1-A2': ['food', 'weather', 'routines', 'hobbies', 'pets'],
  'B1-B2': ['hobbies', 'movies', 'travel', 'sports', 'routines', 'goals'],
  'C1-C2': ['travel', 'goals', 'movies', 'sports', 'hobbies'],
}

function selectGreetingTopic(params: {
  level: 'A1-A2' | 'B1-B2' | 'C1-C2'
  activeMemoryKv: Record<string, string>
  lastSessionTopicHint: string
  sessionId: string
  userContextPrompt?: string
}): { id: string; name: string } {
  const { level, activeMemoryKv, lastSessionTopicHint, sessionId, userContextPrompt } = params

  // 1. 记忆驱动：若有稳定个人事实，直接选相关话题（如养猫 → pets）
  if (activeMemoryKv) {
    for (const [memoryKey, topicId] of Object.entries(MEMORY_TOPIC_MAP)) {
      if (activeMemoryKv[memoryKey]) {
        const matched = GREETING_TOPICS.find(t => t.id === topicId)
        if (matched) return matched
      }
    }
  }

  // 2. 食物避让：上下文提过食物相关，排除 food 话题
  const hasFoodContext = /coffee|sugar|food|eat|drink|dinner|lunch|breakfast|restaurant|cafe/i.test(userContextPrompt || '')
  const basePool = hasFoodContext ? GREETING_TOPICS.filter(t => t.id !== 'food') : GREETING_TOPICS

  // 3. 等级优先池 ∩ 排除上局话题
  const preferred = LEVEL_TOPICS[level] || LEVEL_TOPICS['A1-A2']
  let pool = basePool.filter(t => preferred.includes(t.id))
  const lastTopicLower = (lastSessionTopicHint || '').toLowerCase()
  if (lastTopicLower) {
    const filtered = pool.filter(t => !lastTopicLower.includes(t.name.toLowerCase().split('(')[0].trim()))
    if (filtered.length > 0) pool = filtered
  }
  if (pool.length === 0) pool = basePool

  // 4. 池内确定性轮换（同 sessionId 恒等，可复现）
  let hash = 0
  for (let i = 0; i < sessionId.length; i++) {
    hash = sessionId.charCodeAt(i) + ((hash << 5) - hash)
  }
  return pool[Math.abs(hash) % pool.length]
}

function getLevelConstraint(level: 'A1-A2' | 'B1-B2' | 'C1-C2'): string {
  if (level === 'A1-A2') {
    return `- The user is at beginner level (A1-A2). CRITICAL:
  * Use ONLY the simplest everyday vocabulary (CEFR A2 maximum). Never use abstract, technical, or academic words (e.g. "programming", "software", "philosophy", "environment").
  * Keep sentences short: 1-2 simple clauses.
  * Preferred simple topics: food, weather, daily routine, simple hobbies, family.
  * Example opening: "Hi! I had milk and bread for breakfast today. What did you eat for breakfast?"`
  }
  if (level === 'B1-B2') {
    return `- The user is at intermediate level (B1-B2).
  * You may use CET-4/6 vocabulary and moderately abstract words.
  * Topics can include movies, travel, work/study challenges, personal opinions, city life.
  * Avoid highly specialized industry jargon.
  * Example opening: "Hi! I've been looking for some good TV shows to improve my listening. Have you watched anything interesting lately?"`
  }
  return `- The user is at advanced level (C1-C2).
  * Use IELTS/TOEFL vocabulary and sophisticated, logical sentence structures.
  * Topics can be abstract: technology and society, environment, AI ethics, culture.
  * Example opening: "Hello! I was just reading about how digital connectivity affects our real-life relationships. Do you think social media makes us more isolated?"`
}

function buildMemoryHint(activeMemoryKv: Record<string, string>): string {
  if (!activeMemoryKv || Object.keys(activeMemoryKv).length === 0) return ''
  const lines: string[] = []
  if (activeMemoryKv.name) lines.push(`- Name: ${activeMemoryKv.name}`)
  if (activeMemoryKv.hobby || activeMemoryKv.likes) lines.push(`- Interests: ${activeMemoryKv.hobby || activeMemoryKv.likes}`)
  if (activeMemoryKv.pet) lines.push(`- Has a pet: ${activeMemoryKv.pet}`)
  if (activeMemoryKv.job || activeMemoryKv.works_as) lines.push(`- Occupation: ${activeMemoryKv.job || activeMemoryKv.works_as}`)
  if (activeMemoryKv.location || activeMemoryKv.from) lines.push(`- From/lives in: ${activeMemoryKv.location || activeMemoryKv.from}`)
  if (activeMemoryKv.learning_goal) lines.push(`- Learning goal: ${activeMemoryKv.learning_goal}`)
  if (lines.length === 0) return ''
  return `### Personal Memory (known facts about the user — weave in naturally, NEVER list them mechanically):\n${lines.join('\n')}`
}

function buildGreetingEnhancement(params: {
  userNickname: string | null
  determinedLevel: 'A1-A2' | 'B1-B2' | 'C1-C2'
  activeMemoryKv: Record<string, string>
  lastSessionTopicHint: string
  langPref: 'chinese' | 'balanced' | 'english'
  isNewUser: boolean
}): string {
  const { userNickname, determinedLevel, activeMemoryKv, lastSessionTopicHint, langPref, isNewUser } = params
  const langRule = langPref === 'english'
    ? '- Output in ENGLISH ONLY. Zero Chinese characters.'
    : langPref === 'balanced'
    ? '- Chat in English. For genuinely tricky words, add a SHORT (1-3 word) Chinese hint in brackets like "(电影)". Grammar explanations in simple English first.'
    : '- Chat in English. Add short Chinese word hints in brackets for key vocabulary. Chinese explanations are welcome for grammar.'
  return `
## GREETING MODE — CURRENT SCENE (this is the VERY FIRST message)
You are opening a brand-new free conversation with the user. Follow these rules, overriding any conflicting generic instructions above:

### Who is the user
${userNickname ? `- Greet them by name "${userNickname}" naturally.` : '- You do not know their name yet. If natural, ask once.'}
- ${isNewUser ? 'This appears to be a NEW user. Introduce yourself briefly as their English conversation partner.' : 'This is a RETURNING user. Greet them warmly like an old friend who remembers them.'}
${buildMemoryHint(activeMemoryKv)}

### Level fitting (i+1)
${getLevelConstraint(determinedLevel)}

### Language rules
${langRule}

### Hard constraints
- Keep it brief: at most 2-3 sentences.
- Ask exactly ONE simple question about the assigned topic.
- NEVER say "CEFR", "level", "A1", "B1", "based on your records", "according to your profile", or any system-like phrasing.
${lastSessionTopicHint ? `- The user's last conversation was about: "${lastSessionTopicHint}". Do NOT reopen that topic — pick a completely fresh angle.` : ''}`
}

function buildGreetingActionPrompt(params: {
  userNickname: string | null
  determinedLevel: 'A1-A2' | 'B1-B2' | 'C1-C2'
  selectedTopicName: string
  isNewUser: boolean
}): string {
  const { userNickname, determinedLevel, selectedTopicName, isNewUser } = params
  const levelHint = determinedLevel === 'A1-A2'
    ? 'Since the user is at beginner level, keep your sentence structure and vocabulary extremely simple (CEFR A2 max).'
    : determinedLevel === 'B1-B2'
    ? 'Adjust your vocabulary and complexity to B1-B2 level.'
    : 'Adjust your vocabulary and complexity to C1-C2 level.'
  return `You are starting a Free Conversation session with the user.
You MUST open with this topic: "${selectedTopicName}".

Greeting guidelines:
- ${isNewUser
    ? (userNickname
      ? `Introduce yourself briefly as their English partner. Greet them by nickname "${userNickname}" (e.g. "Hi ${userNickname}!"). Do NOT ask for their name.`
      : 'Introduce yourself briefly as their English partner. Ask for their name.')
    : `Greet them warmly like an old friend who remembers them${userNickname ? `, using their nickname "${userNickname}"` : ''}. Naturally refer to something from their past conversation without sounding like a system.`}
- Ask exactly ONE friendly question about the topic to start the chat.
- If the topic is not about food, do NOT mention coffee, sugar, food, or restaurants.
- ${levelHint}`
}

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  const matrix: number[][] = [];
  for (let i = 0; i <= b.length; i++) matrix[i] = [i];
  for (let j = 0; j <= a.length; j++) matrix[0][j] = j;
  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(matrix[i - 1][j - 1] + 1, matrix[i][j - 1] + 1, matrix[i - 1][j] + 1);
      }
    }
  }
  return matrix[b.length][a.length];
}

function checkWordSpellingAccuracy(wordsAttempt: string[], wordsCorrect: string[]): boolean {
  if (wordsAttempt.length === 0 || wordsCorrect.length === 0) return false;
  const correctSet = new Set(wordsCorrect);
  for (const w of wordsAttempt) {
    if (correctSet.has(w) || w.length <= 2) continue;
    for (const c of wordsCorrect) {
      if (c.length <= 2) continue;
      const dist = editDistance(w, c);
      if (dist > 0 && dist <= 2 && Math.abs(w.length - c.length) <= 1) {
        console.log(`[Spelling Strict Check Failed] Word '${w}' looks like typo of '${c}'`);
        return false;
      }
    }
  }
  return true;
}

function checkWordOrderAlignment(wordsAttempt: string[], wordsCorrect: string[]): boolean {
  if (wordsAttempt.length === 0 || wordsCorrect.length === 0) return true;
  const m = wordsAttempt.length;
  const n = wordsCorrect.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (wordsAttempt[i - 1] === wordsCorrect[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }
  const lcs = dp[m][n];
  const lcsRatio = lcs / Math.max(m, n);
  if (lcsRatio < 0.55) {
    console.log(`[Word Order Check Failed] Token LCS ratio (${lcsRatio.toFixed(2)}) < 0.55 threshold`);
  }
  return lcsRatio >= 0.55;
}

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const {
      sessionId,
      userId,
      userMessage,
      phase,
      questionIndex,
      roundNumber,
      imageUrls,
      module = 'photography',
      continueChatting = false,
      explanationPreference,
      reviewStage,
      reviewRecordId,
      reviewOriginalText,
      reviewCorrectedText,
      reviewScenario,
      reviewChallenge,
      activeReviewTarget: requestedActiveReviewTarget,
      learningContract: requestedLearningContract,
      contractBootstrap = false,
      practiceTurnNumber,
    } = body

    const langPref = explanationPreference // null | 'chinese' | 'balanced' | 'english'
    const effectivePref: 'chinese' | 'balanced' | 'english' = (langPref === 'chinese' || langPref === 'english' || langPref === 'balanced') ? langPref : 'balanced'
    const isEnglishPref = effectivePref === 'english'
    const isChinesePref = effectivePref === 'chinese'
    const isBalancedPref = effectivePref === 'balanced'

    if (!sessionId || !userMessage) {
      return NextResponse.json(
        { error: 'sessionId and userMessage are required' },
        { status: 400 }
      )
    }

    const requestUserId = getRequestUserId(request)

    // --- 1. 获取会话信息与对话历史 ---
    const supabase = getServerClient()
    const auth = await requireSessionOwner(supabase, sessionId, requestUserId)
    if (!auth.ok) {
      return auth.response
    }
    const sessionData = auth.session
    const effectiveUserId = auth.userId

    const { data: historyMessages } = await supabase
      .from('messages')
      .select('*')
      .eq('session_id', sessionId)
      .order('created_at', { ascending: true })
      .limit(100)

    // 使用 session 的 user_id（来自 DB，比前端传来的 userId 更可靠）查询用户昵称
    // 避免 effectiveUserId 在 localStorage 清空时变成 anon_* 导致查不到昵称
    const nicknameUserId = sessionData.user_id || effectiveUserId
    const userRes = nicknameUserId
      ? await supabase.from('users').select('nickname').eq('id', nicknameUserId).single()
      : null
    const userNickname: string | null = userRes?.data?.nickname || null
    console.log('[userNickname lookup]', { nicknameUserId, userNickname })

    const sessionModule = sessionData.module || module || 'photography'
    const sessionTheme = sessionData.theme || ''
    const isEnglish = sessionModule === 'english'
    
    // --- 1.0.5 加载长期记忆 KV 插槽 (Load long-term memory KV slots) ---
    const sessionUserId = sessionData.user_id || effectiveUserId
    let memoryKv: LearnerMemoryKv = {}
    let activeMemoryKv: Record<string, string> = {}
    if (isEnglish && sessionUserId) {
      try {
        const { data: profileData } = await supabase
          .from('english_learner_profiles')
          .select('learning_context_kv')
          .eq('user_id', sessionUserId)
          .maybeSingle()
        if (profileData && profileData.learning_context_kv) {
          memoryKv = profileData.learning_context_kv as LearnerMemoryKv
          activeMemoryKv = getActiveMemoryKv(memoryKv)
        }
      } catch (err) {
        console.warn('Failed to fetch learning_context_kv:', err)
      }
    }
    const isAssessment = isEnglish && (sessionTheme === 'English Level Placement Assessment' || sessionData.current_knowledge_node_id === 'placement-assessment')
    // 前端已不再创建测评会话；恢复/继续旧测评会话时按自由对话继续，
    // 避免"测评官"每轮追问、用户答完又问的循环。仅全新会话（无历史消息）才允许测评模式。
    const activeIsAssessment = isAssessment && !continueChatting && (historyMessages?.length ?? 0) === 0

    const sessionHistory: Message[] = (historyMessages || []).map((m: any) => ({
      id: m.id,
      sessionId: m.session_id,
      role: m.role,
      messageType: m.message_type,
      content: m.content,
      relatedPhotoId: m.related_photo_id,
      metadata: {
        roundNumber: m.round_number,
        ...(m.metadata || {}),
      },
      createdAt: m.created_at,
    }))

    let isInitSignal = false
    let processedUserMessage = userMessage
    if (userMessage === '[INIT_FREE_CONVERSATION]') {
      isInitSignal = true
      processedUserMessage = 'Hi!'
    }

    const queryNodeId = sessionData.current_knowledge_node_id || (isEnglish ? 'self-intro' : 'visual-focus')
    const isReviewMode = isEnglish && (sessionTheme === '全局温习' || sessionTheme.startsWith('温习: '))
    const isPracticeMode = isEnglish && (sessionTheme === '全局针对训练' || sessionTheme.startsWith('针对训练: '))
    const isReviewReplaySession = isEnglish && sessionTheme.startsWith('Review Replay:')
    const normalizedRequestedContract = normalizeLearningContract(requestedLearningContract)
    const effectiveLearningContract = isEnglish && contractBootstrap
      ? inferLearningContract(processedUserMessage)
      : normalizedRequestedContract
    const normalizedPracticeTurn = Number.isInteger(practiceTurnNumber)
      ? Math.max(0, Number(practiceTurnNumber))
      : 0
    const isConfidenceWindow = Boolean(
      isEnglish &&
      effectiveLearningContract &&
      !contractBootstrap &&
      !isReviewMode &&
      !isReviewReplaySession &&
      !requestedActiveReviewTarget &&
      normalizedPracticeTurn >= 1 &&
      normalizedPracticeTurn <= 3
    )
    const suppressExplicitCorrections = Boolean(
      contractBootstrap ||
      isConfidenceWindow ||
      (requestedActiveReviewTarget && !isReviewMode)
    )

    const englishDiag = isEnglish && !isInitSignal && !contractBootstrap
      ? diagnoseEnglishResponse(processedUserMessage, sessionHistory)
      : null

    // A3 + D1: a new free conversation opens with one stable, bilingual invitation.
    // Review replay and legacy assessment sessions keep their dedicated openings.
    if (
      isInitSignal &&
      isEnglish &&
      !activeIsAssessment &&
      !isReviewMode &&
      !isReviewReplaySession &&
      !requestedActiveReviewTarget
    ) {
      const alreadyStored = (historyMessages || []).some((message: any) => (
        message.role === 'assistant' && message.content === LEARNING_CONTRACT_OPENING
      ))
      if (!alreadyStored) {
        const { error: openingInsertError } = await supabase.from('messages').insert({
          session_id: sessionId,
          role: 'assistant',
          message_type: 'question',
          content: LEARNING_CONTRACT_OPENING,
          round_number: 1,
          metadata: { learningContractOpening: true },
        })
        if (openingInsertError) throw openingInsertError
      }

      return NextResponse.json({
        success: true,
        contractBootstrapRequired: true,
        detectedError: null,
        message: {
          content: LEARNING_CONTRACT_OPENING,
          role: 'assistant',
          type: 'question',
        },
      })
    }

    // --- 0. 每日额度检查（温习模式为本地评测，不调用 LLM，跳过额度检查）---
    if (!isReviewMode) {
      const quota = await checkQuota(effectiveUserId)
      if (!quota.allowed) {
        return NextResponse.json({
          error: 'daily_quota_exceeded',
          message: `你今天已用完 ${quota.limit} 条消息的免费额度，明天自动重置。`,
          limit: quota.limit,
          remaining: 0,
        }, { status: 429 })
      }
    }

    // 1.1 查询用户在全局或该节点下的历史”发现卡片”和”错题记录” (仅英语温习/特训可用)
    let userContextPrompt = ''
    let showChooseLangHint = false
    let targetErrorToReview: any = null
    let targetErrorStage = 0
    let targetErrorTypeFriendly = ''
    let userWeaknesses: string[] = []
    let practiceWeaknessProfile = ''
    let weaknessProfileItems: Array<{errorType: string, friendlyName: string, exampleSentence: string, mastered: boolean}> = []
    let globalNodeErrors: any[] = []
    let globalNodeDiscoveries: any[] = []
    let lastSessionTopicHint = ''
    let activeReviewTarget: {
      id: string
      originalText: string
      correctedText: string
      category: string
    } | null = null
    let replayProgressPlan: ReviewProgressPlan | null = null
    let reviewGrowthEvidence: ReviewGrowthEvidence | null = null

    if (isEnglish && !isAssessment) {
      showChooseLangHint = !explanationPreference && !continueChatting && (isReviewMode || isPracticeMode)
      const isGlobal = sessionTheme === '全局温习' || sessionTheme === '全局针对训练' || sessionTheme === 'Free Conversation'

      if (isReviewMode) {
        // 优先使用前端显式传来的 reviewRecordId，或者 sessionTheme 中的物理 ID
        const specificIdMatch = sessionTheme.match(/^温习:\s*(.+)$/)
        const targetId = reviewRecordId || (specificIdMatch && specificIdMatch[1])

        if (targetId) {
          const { data: errRecord } = await selectErrorRecordById(supabase, targetId, effectiveUserId)
          
          if (errRecord) {
            if (reviewScenario && !errRecord.review_scenario) {
              errRecord.review_scenario = reviewScenario
            }
            if (reviewChallenge && !errRecord.review_challenge) {
              errRecord.review_challenge = reviewChallenge
            }
            targetErrorToReview = errRecord
            globalNodeErrors = [errRecord]
          }
        }

        // 强力隔离保底舱：若数据库中因任何原因未能根据 ID 查出记录，使用前端 Payload 构建独占评测对象，绝不退回随机选题
        if (!targetErrorToReview && (reviewOriginalText || reviewCorrectedText)) {
          targetErrorToReview = {
            id: targetId || reviewRecordId || 'temp_fallback_id',
            original_text: reviewOriginalText || '',
            corrected_text: reviewCorrectedText || '',
            review_scenario: reviewScenario || '',
            review_challenge: reviewChallenge || null,
            error_type: 'expression-chinglish',
            error_pattern: reviewStage === 1 ? ':stage-1' : ':stage-0',
            review_checkpoint: reviewStage === 1 ? 'transfer' : 'correction',
            review_goal_sync_pending: false,
            _payloadOnly: true,
          }
          globalNodeErrors = [targetErrorToReview]
        }
        if (!targetErrorToReview) {
          // 全局温习: 获取所有活跃错题以进行选题
          const { data: activeErrors } = await selectActiveErrorRecords(supabase, effectiveUserId)
          
          if (activeErrors && activeErrors.length > 0) {
            globalNodeErrors = activeErrors
            targetErrorToReview = selectTargetErrorSpacedRepetition(activeErrors)
          }
        }

        if (targetErrorToReview) {
          if (targetErrorToReview.review_goal_sync_pending === true && !targetErrorToReview._payloadOnly) {
            await syncPendingReviewGoal(supabase, targetErrorToReview, effectiveUserId)
          }
          const dbCheckpoint = getReviewCheckpoint(targetErrorToReview)
          const dbStage = dbCheckpoint === 'transfer' ? 1 : 0
          const isPayloadOnlyRecord = targetErrorToReview._payloadOnly === true
          targetErrorStage = isPayloadOnlyRecord && typeof reviewStage === 'number' ? reviewStage : dbStage
          targetErrorTypeFriendly = getFriendlyErrorName(targetErrorToReview.error_type)
        }
      } else {
        // 优化 2：非温习模式（大模型对话/特训）下，通过 Promise.all 并行加载上下文
        let discoveriesQuery = supabase
          .from('discoveries')
          .select('title, summary, knowledge_node_id')
          .eq('user_id', effectiveUserId)
        
        if (!isGlobal) {
          discoveriesQuery = discoveriesQuery.eq('knowledge_node_id', queryNodeId)
        }

        const [lastSessionsRes, discoveriesRes, errorsRes] = await Promise.all([
          supabase
            .from('learning_sessions')
            .select('id, theme, created_at')
            .eq('user_id', effectiveUserId)
            .eq('module', 'english')
            .order('created_at', { ascending: false })
            .limit(2),
          discoveriesQuery.limit(isGlobal ? 10 : 3),
          supabase
            .from('error_records')
            .select('id, original_text, corrected_text, error_type, error_pattern, severity, created_at')
            .eq('user_id', effectiveUserId)
            .eq('noted_by_user', false)
        ])

        const lastSessions = lastSessionsRes.data
        const nodeDiscoveries = discoveriesRes.data
        const nodeErrors = errorsRes.data

        if (nodeDiscoveries) {
          globalNodeDiscoveries = nodeDiscoveries
        }
        if (nodeErrors) {
          globalNodeErrors = nodeErrors
        }

        if (nodeDiscoveries && nodeDiscoveries.length > 0) {
          userContextPrompt += `\n[User's Past Discoveries]:\n` + 
            nodeDiscoveries.map(d => `- Discovery: ${d.title}. Summary: ${d.summary}`).join('\n')
        }

        if (nodeErrors && nodeErrors.length > 0) {
          userContextPrompt += `\n[User's Past Errors/Mistakes]:\n` + 
            nodeErrors.map(e => `- User said: "${e.original_text}". Correct form: "${e.corrected_text || ''}". Error Type: ${e.error_type} (${e.error_pattern || ''})`).join('\n')
          
          if (userWeaknesses.length === 0) {
            const rawTypes = Array.from(new Set(nodeErrors.map((e: any) => e.error_type))) as string[]
            userWeaknesses = rawTypes.map(t => getFriendlyErrorName(t))
          }

          if (isPracticeMode) {
            const errorsByType: Record<string, any[]> = {}
            for (const e of nodeErrors) {
              if (!errorsByType[e.error_type]) errorsByType[e.error_type] = []
              errorsByType[e.error_type].push(e)
            }
            const sortedTypes = Object.entries(errorsByType).sort((a, b) => b[1].length - a[1].length)
            practiceWeaknessProfile = '\n【你的英语弱点画像 — 针对性训练专属】\n'
            weaknessProfileItems = sortedTypes.map(([type, errors]) => {
              const fn = getFriendlyErrorName(type)
              const ex = errors.slice(0, 1).map((e: any) => `"${e.original_text}" → "${e.corrected_text || ''}"`).join('; ')
              practiceWeaknessProfile += `${weaknessProfileItems.length + 1}. ${fn} (${errors.length}次) — 举例: ${ex}\n`
              return { errorType: type, friendlyName: fn, exampleSentence: ex, mastered: false }
            })
          }
        } else if (isPracticeMode) {
          practiceWeaknessProfile = '\n【你的英语弱点画像 — 针对性训练专属】\n⚠️ 暂无历史错题记录。请从最常见的初学者语法错误开始训练，并在开场告知用户。\n'
        }

        if (lastSessions && lastSessions.length > 1) {
          try {
            const prevSession = lastSessions[1]
            const { data: prevMessages } = await supabase
              .from('messages')
              .select('content')
              .eq('session_id', prevSession.id)
              .eq('role', 'assistant')
              .order('created_at', { ascending: true })
              .limit(2)
            if (prevMessages && prevMessages.length > 0) {
              lastSessionTopicHint = prevMessages.map(m => m.content).join(' ')
              userContextPrompt += `\n[User's Last Chat Topic / Assistant Opening]: ${lastSessionTopicHint}\n`
            }
          } catch (err) {
            console.warn('Failed to query last session topic:', err)
          }
        }
      }
    }

    // --- 1.6 跨 session 个人上下文记忆（仅英语模块）---
    // 从用户上一次会话中提取有意义的个人陈述，让 AI 在新 session 中"记住"用户
    if (isEnglish && effectiveUserId) {
      try {
        const { data: prevSessions } = await supabase
          .from('learning_sessions')
          .select('id')
          .eq('user_id', effectiveUserId)
          .neq('id', sessionId)
          .order('started_at', { ascending: false })
          .limit(1)

        if (prevSessions && prevSessions.length > 0) {
          const { data: prevUserMsgs } = await supabase
            .from('messages')
            .select('content')
            .eq('session_id', prevSessions[0].id)
            .eq('role', 'user')
            .order('created_at', { ascending: true })
            .limit(30)

          if (prevUserMsgs && prevUserMsgs.length > 0) {
            const trivialPattern = /^(hi|hello|hey|yes|no|ok|okay|thanks|thank you|bye|goodbye|good night)$/i
            const meaningful = prevUserMsgs
              .map(m => m.content.trim())
              .filter(c => {
                if (c.length < 15) return false
                if (trivialPattern.test(c)) return false
                if (c === '[INIT_FREE_CONVERSATION]') return false
                if (c === 'I am ready to review.') return false
                return true
              })
              .slice(-10)

            if (meaningful.length > 0) {
              const contextBlock = meaningful.map(m => `- "${m}"`).join('\n')
              userContextPrompt = `[User's Personal Context — background topics from previous conversations, ONLY for choosing what to talk about. NEVER quote these messages verbatim, NEVER claim the user "always says/always said" something, and NEVER present them as facts the user stated this session]:\n${contextBlock}` + (userContextPrompt ? '\n\n' + userContextPrompt : '')
            }
          }
        }
      } catch (err) {
        console.warn('Failed to fetch cross-session personal context:', err)
      }
    }

    if (isEnglish && !isReviewMode && requestedActiveReviewTarget) {
      const requestedTargetId = typeof requestedActiveReviewTarget.id === 'string'
        ? requestedActiveReviewTarget.id.trim()
        : ''
      if (!requestedTargetId) {
        return NextResponse.json({ error: 'review_target_id_required' }, { status: 400 })
      }

      const targetResult = await selectErrorRecordById(supabase, requestedTargetId, effectiveUserId)
      if (targetResult.error) {
        throw new Error(`Failed to load review target: ${targetResult.error.message}`)
      }
      if (!targetResult.data) {
        return NextResponse.json({ error: 'review_target_not_found' }, { status: 404 })
      }

      targetErrorToReview = targetResult.data
      targetErrorTypeFriendly = getFriendlyErrorName(targetErrorToReview.error_type)
      activeReviewTarget = {
        id: targetErrorToReview.id,
        originalText: targetErrorToReview.original_text,
        correctedText: targetErrorToReview.corrected_text || targetErrorToReview.original_text,
        category: targetErrorTypeFriendly || '地道表达',
      }
      globalNodeErrors = [
        targetErrorToReview,
        ...globalNodeErrors.filter(error => error.id !== targetErrorToReview.id),
      ]

      if (targetErrorToReview.review_goal_sync_pending === true) {
        await syncPendingReviewGoal(supabase, targetErrorToReview, effectiveUserId)
      }
    }

    // --- 1.7 整合长期记忆到 prompt 上下文 (Merge activeMemoryKv into userContextPrompt) ---
    if (isEnglish && Object.keys(activeMemoryKv).length > 0) {
      const memoryString = Object.entries(activeMemoryKv)
        .map(([k, v]) => `- ${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`)
        .join('\n')
      userContextPrompt = `[User's Persistent Memory (Core facts/topics mentioned previously)]:\n${memoryString}` + (userContextPrompt ? '\n\n' + userContextPrompt : '')
    }

    // --- 1.7.5 私有重演上下文：模型负责自然场景，掌握判定始终留在确定性引擎 ---
    if (isEnglish && activeReviewTarget && activeReviewTarget.originalText && !isInitSignal) {
      const replayContext = getReplayContextFromMessages(historyMessages || [])
      let replayOutcome: 'pending' | 'accepted' | 'context_repeat' | 'needs_support' = 'pending'

      if (targetErrorToReview) {
        const replayEvaluation = evaluateReplayTarget(userMessage, {
          originalText: targetErrorToReview.original_text,
          correctedText: targetErrorToReview.corrected_text,
        })

        if (replayEvaluation.passed) {
          replayProgressPlan = planSuccessfulReplay({
            targetId: targetErrorToReview.id,
            currentMastery: targetErrorToReview.mastery_level,
            observedText: userMessage,
            evaluation: replayEvaluation,
            context: replayContext,
            usedContexts: targetErrorToReview.used_challenges,
            currentCheckpoint: targetErrorToReview.review_checkpoint,
            nextReviewAt: targetErrorToReview.next_review_at,
          })
          replayOutcome = replayProgressPlan.accepted ? 'accepted' : 'context_repeat'
        } else {
          replayOutcome = 'needs_support'
        }

        console.log('[Deterministic Replay Evidence]', {
          targetId: targetErrorToReview.id,
          passed: replayEvaluation.passed,
          score: replayEvaluation.score,
          evaluationReason: replayEvaluation.reason,
          progressAccepted: replayProgressPlan?.accepted || false,
          progressReason: replayProgressPlan?.reason,
        })
      }

      const targetInstruction = buildNaturalReplayPrompt({
        category: activeReviewTarget.category,
        originalText: activeReviewTarget.originalText,
        correctedText: activeReviewTarget.correctedText,
        recentContexts: targetErrorToReview?.used_challenges,
        phase: 'ongoing',
        outcome: replayOutcome,
      })

      userContextPrompt = targetInstruction + (userContextPrompt ? '\n\n' + userContextPrompt : '')
    }

    // --- 1.8 门控专家路由评估 (Agent Router / MoE Gating) ---
    let determinedLevel: 'A1-A2' | 'B1-B2' | 'C1-C2' = 'A1-A2'
    let expertType: 'greeting' | 'lite_chat' | 'linguistic_coach' = 'linguistic_coach'
    let selectedTopicName = ''

    if (isEnglish) {
      // 1.8.1 确定用户水平等级
      determinedLevel = determineEnglishLevel(globalNodeErrors, globalNodeDiscoveries)

      // 1.8.2 分流路由判断
      const lowercaseUserMsg = userMessage.trim().toLowerCase()
      const commonGreetings = ['hi', 'hello', 'hey', 'hallo', 'good morning', 'good afternoon', 'good evening', 'bye', 'goodbye']
      const isGreeting = userMessage === '[INIT_FREE_CONVERSATION]' || commonGreetings.includes(lowercaseUserMsg) || (userMessage.split(/\s+/).length <= 1 && commonGreetings.some(g => lowercaseUserMsg.startsWith(g)))

      const isSimpleChat = !isReviewMode && !isPracticeMode && !activeIsAssessment && !isGreeting
      const localErrorsCount = englishDiag?.errorsInResponse?.length || 0
      const userWordCount = userMessage.trim().split(/\s+/).filter((w: string) => w.length > 0).length

      if (isGreeting && !(activeReviewTarget && activeReviewTarget.originalText)) {
        expertType = 'greeting'

        // 获取开场白话题 — 记忆+等级驱动，而非纯随机
        selectedTopicName = selectGreetingTopic({
          level: determinedLevel,
          activeMemoryKv,
          lastSessionTopicHint,
          sessionId,
          userContextPrompt,
        }).name
      } else if (isSimpleChat && localErrorsCount === 0 && userWordCount < 8 && !(activeReviewTarget && activeReviewTarget.originalText)) {
        expertType = 'lite_chat'
      } else {
        expertType = 'linguistic_coach'
      }
      console.log('[Agent Router dispatch]', { expertType, userMessage, localErrorsCount, userWordCount, determinedLevel })
    }

    if (contractBootstrap || isConfidenceWindow) {
      // The learning-contract bootstrap and confidence window need the full coaching
      // prompt; the lite-chat override would otherwise discard these safeguards.
      expertType = 'linguistic_coach'
    }

    const activeSystemPrompt = (isEnglish ? ENGLISH_SYSTEM_PROMPT : SYSTEM_PROMPT) +
      (userContextPrompt ? `\n\n## USER HISTORICAL DATA CONTEXT:\nUse the following user data to customize the review or practice. Check if they made progress:\n${userContextPrompt}` : '')
    const questioningStyle = sessionData.questioning_style || 'gentle'
    
    let styleInstruction = ''
    if (questioningStyle === 'sharp') {
      styleInstruction = isEnglish
        ? `\n\n## QUESTIONING STYLE: SHARP CHALLENGER (犀利思辨)
You must act as a Sharp Challenger / Devil's Advocate. Genuinely but firmly point out assumptions, ask for justifications and evidence, ask "what if" questions, and challenge the user's logic to push their critical thinking and expression limits. Keep it friendly but intellectually challenging.`
        : `\n\n## 提问风格：犀利挑战 (Devil's Advocate)
你的核心风格是“犀利挑战”。在保持友好伙伴关系的前提下，多做反思性追问。主动挑明用户陈述中的隐含假设，追问其逻辑漏洞或反面论证。要求用户给出支撑其看法的观察证据。多问“如果...会怎样”、“为什么不...”等视角性和元认知问题，激发深层思考。`
    } else if (questioningStyle === 'action') {
      styleInstruction = isEnglish
        ? `\n\n## QUESTIONING STYLE: ACTION COACH (实战督导)
You must act as a direct, action-oriented Coach. Focus on hands-on application and practice. Promptly guide the user to construct sentences, modify expressions, or do micro-exercises. Transition to tasks and challenges earlier than usual. Keep explanations short and push the user to practice.`
        : `\n\n## 提问风格：实战督导 (Action Coach)
你的提问应该极具实操导向。当用户进行了一定的观察或表达后，主动将对话引向动手实验（例如摄影中改变位置重新拍摄，英语中改写或者立即运用某个句型）。比平时更早地给出具体的小任务或挑战，让用户在动手实操中发现规律。`
    } else {
      // gentle
      styleInstruction = isEnglish
        ? `\n\n## QUESTIONING STYLE: GENTLE GUIDE (温和引导)
You must act as a Gentle Guide. Use encouraging, patient, and warm tones. Use incremental step-by-step scaffolding. Never pressure the user. If they are unsure, narrow down the scope or offer friendly options. Focus on building confidence.`
        : `\n\n## 提问风格：温和引导 (Gentle Guide)
你的核心风格是“温和引导”。在提问时，循序渐进，极具同理心和鼓励性。多肯定用户的观察。问题要足够简单、聚焦。不要给用户太大的认知负荷。如果用户感到不确定，立即缩小问题范围并给以提示或选项。`
    }

    let explanationPrefPrompt = ''
    let systemPromptForThisRequest = activeSystemPrompt
    if (isEnglish) {
      if (isChinesePref) {
        // 中文模式：regex 替换系统提示为中文 heavy 版本
        systemPromptForThisRequest = systemPromptForThisRequest
          .replace(
            /1\. \*\*English-First with Chinese Help When Needed[\s\S]*?(?=\n2\. \*\*)/,
            `1. **中英双语 — 丰富中文辅助**：
   - 英文进行对话和提问。为了帮助低基础用户，你必须在英语回复的主体中，针对**每个关键动词、核心动词短语、核心名词、或是稍微复杂的短语/句子**，在后面加括号直接标注中文释释（例如："I am reading (正在阅读) a novel (小说)."，"Did you make (做出) a choice (选择)?"，"spilled the beans (泄露了秘密)"）。
   - 确保每句回复中都有这类括号中文辅助，降低用户的阅读门槛。所有的语法错误讲解与中文语法注解必须收拢到末尾的 [HINT:] 标签中。`
          )
          .replace(
            /2\. \*\*Clear Grammar Explanations[\s\S]*?(?=\n3\. \*\*)/,
            `2. **语法讲解收拢**：
   - 绝对禁止在对话主体的英文句子中（包括任何括号）进行直接的语法讲授或中文提示。所有的语法纠正解释必须写在末尾的 [HINT:] 标签里。但词汇、短语的中文含义括号辅助是强制要求的。`
          )
          .replace(
            /4\. \*\*[\s\S]*?(?=\n5\. \*\*)/,
            `4. **温和纠错（纯 Recast）与句法保留原则**：
   - 当用户犯错时，绝对不要说 "That's wrong" 或在英文对话中插播语法说明。在回复中自然重复正确形式（Recast）即可。所有的语法点病因分析与改正规则讲解，必须全部放到 [HINT:] 标签中。
   - **句法保留原则**：纠错和复述时，**必须尊重并顺着用户的句型与词汇来说**。绝对不要把用户的句子完全重写为另一个结构完全不同的“更地道短语”。你只需纠正该句型内的**语法错误**（如时态、介词、单复数），让用户学会在他们自己选择的句式框架下如何正确表达。
   - 例如：用户："I go to the store yesterday."
   - 你的回复主体："Oh, you went (去) to the store (商店) yesterday! What did you buy (买)? 🛒"（带词义括号辅助，但不带任何语法纠错解释）
   - 你的回复末尾追加：[CORRECTED: I went to the store yesterday.] [HINT: 昨天的事情要用过去时 went，而不是 go。]`
          )
      } else if (isBalancedPref) {
        // 平衡模式：regex 替换系统提示，必须含中文提示
        systemPromptForThisRequest = systemPromptForThisRequest
          .replace(
            /1\. \*\*English-First with Chinese Help When Needed[\s\S]*?(?=\n2\. \*\*)/,
            `1. **English Conversation + Chinese Grammar Hints (英语对话，中文语法提示)**：
   - Chat and ask questions in English.
   - All grammatical explanations and Chinese tips MUST be placed exclusively in the [HINT:] tag at the very end of your response. Do NOT include any grammatical explanations or Chinese tips in the conversation body or in any brackets within the conversation text. All dialogue body text must be pure natural conversation.`
          )
          .replace(
            /2\. \*\*Clear Grammar Explanations[\s\S]*?(?=\n3\. \*\*)/,
            `2. **Grammar Teaching — Chinese Hint in End Tags**：
   - All grammar teaching, correction details, and structural explanations must be put in the [HINT:] tag at the end of the response. No direct grammar lectures in the dialogue body.`
          )
          .replace(
            /4\. \*\*[\s\S]*?(?=\n5\. \*\*)/,
            `4. **Correction with Recast and Syntactic Preservation (纠错与句法保留)**：
   - Repeat the correct form naturally in the dialogue body. Do NOT add any inline explanation or Chinese tip in the dialogue text. All explanations must be placed exclusively in the [HINT:] tag at the end.
   - **Syntactic Preservation**: When recasting, **preserve the user's syntactic structure and lexical choices as much as possible**. Do not rewrite the sentence into a different idiom. Simply correct the grammatical errors within the user's chosen structure so they can see how their own sentence pattern is made correct.`
          )
      } else if (isEnglishPref) {
        // 英语模式：追加硬覆盖 Prompt，不依赖脆弱的 regex 去匹配系统提示文本
        explanationPrefPrompt = `\n\n## LANGUAGE PREFERENCE: ENGLISH IMMERSION (纯英沉浸 — 强制覆盖)
[本指令优先级最高 — 覆盖之前 ALL 语言相关指令，包括系统提示中的任何中文相关要求]:

The user has chosen PURE ENGLISH mode. This is NON-NEGOTIABLE.

ABSOLUTE RULES:
- You MUST output ZERO Chinese characters in your main conversational response body and explanations. Machine metadata tags in square brackets (such as [CORRECTED: ...], [HINT: ...], [SCENARIO: ...], [MEMORY: ...]) are explicitly EXEMPT from the zero-Chinese rule.
- Explain grammar, corrections, and teaching points in SIMPLE ENGLISH ONLY.
- If the user seems confused, simplify your English further. Use emoji. Do NOT fall back to Chinese.
- When correcting errors (Recast), repeat the correct form naturally in English. No Chinese notes. **Always respect and preserve the user's sentence structure (syntactic frame) and vocabulary choices**. Do not rewrite their sentence into a different idiom; simply correct the grammatical errors within their chosen structure.
- For vocabulary: English definition only. No Chinese translations.
- IGNORE any instruction in the system prompt that tells you to use Chinese, provide Chinese translations, or add Chinese hints for conversational text.
- If you output even a single Chinese character outside of machine control tags, you have failed this task.`
      }
    }

    let finalSystemPrompt = systemPromptForThisRequest + (isEnglish ? ENGLISH_COACHING_OVERLAY : '') + styleInstruction + explanationPrefPrompt

    if (isEnglish && effectiveLearningContract) {
      finalSystemPrompt += `\n\n${buildLearningContractPrompt(effectiveLearningContract, {
        bootstrap: Boolean(contractBootstrap),
        confidenceWindow: isConfidenceWindow,
      })}`
    }

    // Append CORRECTED tag instruction for all English conversations (more reliable in system prompt)
    if (isEnglish && !suppressExplicitCorrections) {
      // HINT language is mode-dependent — English mode must produce zero Chinese
      const hintLangInstruction = isEnglishPref
        ? `[HINT: <a one-sentence explanation in SIMPLE ENGLISH of WHY the correction was made. NO Chinese characters. Use everyday words, no grammar jargon.>]`
        : `[HINT: <a one-sentence explanation in Chinese (中文) of WHY the correction was made, using plain everyday language and zero academic grammar terms>]`

      const hintExample = isEnglishPref
        ? `[HINT: "went" is the past tense of "go" — use it for yesterday]`
        : `[HINT: yesterday表示昨天，所以动词go要用过去式went。]`

      const tagsPrompt = `\n\n## CORRECTED + HINT TAGS (REQUIRED FOR EVERY ENGLISH RESPONSE):\nWhenever the user writes something in English:\n1. You MUST append "[CORRECTED: <the fully corrected version of the user's sentence>]" at the end of your response. CRITICAL RULES for [CORRECTED:]:\n   - It MUST be a COMPLETE, standalone English sentence with a subject AND a verb. NEVER output a fragment, a noun phrase, or an incomplete clause.\n   - It MUST be 100% grammatically correct, natural, native-level English. No awkward phrasing, no dangling modifiers, no misplaced adverbs.\n   - Preserve the user's original meaning and intent — do not change what they wanted to say.\n   - (If the user's message contains Chinese characters, translate them into natural English so the corrected version is entirely in English.)\n2. If there was ANY grammar or vocabulary error in the user's input, you MUST ALSO append "${hintLangInstruction}" right after [CORRECTED:].\n   CRITICAL ANTI-HALLUCINATION RULE FOR [HINT:]:\n   - If the user's input has NO grammar/vocabulary errors (e.g. only missing spaces after commas, or lowercase letters like "i" vs "I"), DO NOT output a [HINT:]!\n   - NEVER output a [HINT:] describing a rule that the user ALREADY followed! (e.g. if the user wrote "like to add", NEVER output a hint saying "must use like to add, don't omit to"). Double-check the user's actual text before outputting a hint.\nExample: If user said "I go yesterday" and you corrected to "I went yesterday", append: "${hintExample}"\n3. (CRITICAL LOGICAL CONSISTENCY) The explanation in [HINT:] must be 100% logically consistent with the corrected sentence in [CORRECTED:]. For example, if you added "one" to the end of the sentence, do NOT say "no need to add one" in the hint. Double-check your explanation logic before outputting.\n4. If you appended [CORRECTED:] and [HINT:], you MUST ALSO append "[SCENARIO: <a similar but different sentence testing the same grammar point, in Chinese> | <its correct English translation>]" right after [HINT:]. This will be used for the student's translation challenge.\nExample: If user said "I go yesterday" and you corrected to "I went yesterday", append: "[SCENARIO: 我昨天买了一本书。| I bought a book yesterday.]"\nNote: The [SCENARIO:] tag is a system-level metadata tag. It MUST always be in Chinese (中文) for the Chinese part because it is used for the database review challenge, even in PURE ENGLISH mode. Double check that it contains exactly one pipe character ("|") separating the Chinese and English.\n5. [MEMORY STORAGE] If the user mentions any personal facts about their life (e.g. job, hobbies, pets, preferences, plans) in their message, you MUST ALSO append "[MEMORY: {"key": "value"}]" containing that fact to save it to their profile. Example: If they say "I have a cat", append "[MEMORY: {"has_pet": "cat"}]". Keep keys and values short, simple, and factual.`
      finalSystemPrompt += tagsPrompt
    } else if (isEnglish && suppressExplicitCorrections) {
      finalSystemPrompt += `\n\n## CONFIDENCE WINDOW — HIGHEST PRIORITY
- Do not output [CORRECTED:], [HINT:], [SCENARIO:], or mastery-control tags.
- Do not call anything wrong, incorrect, a mistake, or an error.
- Respond to the learner's meaning first.
- If a useful correction exists, model it once inside a natural reply (recast) without explanation or contrast.
- End with exactly one easy, relevant question.`
    }

    const activeKnowledgeGraph = isEnglish ? englishKnowledgeGraph : photographyKnowledgeGraph
    const defaultNodeId = isEnglish ? 'self-intro' : 'visual-focus'

    // --- 2. 记录用户消息 ---
    if (!isInitSignal) {
      await supabase.from('messages').insert({
        session_id: sessionId,
        role: 'user',
        message_type: 'answer',
        content: processedUserMessage,
        round_number: roundNumber || 1,
      })
    }

    // --- 3. 引擎层诊断（根据模块选择不同的诊断逻辑）---
    const diagResult = diagnose(processedUserMessage, sessionHistory, 3)

    console.log('[API Chat debug]', {
      processedUserMessage,
      userMessage,
      isEnglish,
      hasDiag: !!englishDiag,
      errorsCount: englishDiag?.errorsInResponse?.length || 0,
      errors: englishDiag?.errorsInResponse
    })

    const regulation = regulate({
      currentScaffoldLevel: 1,
      knowledgeEstimate: englishDiag ? Math.max(0.3, (englishDiag.accuracyScore || 0) * 0.5 + (englishDiag.complexityScore || 0) * 0.5) : diagResult.knowledgeEstimate,
      bloomLevel: diagResult.bloomLevel,
      emotionalState: englishDiag?.emotionalState || diagResult.emotionalState,
      consecutiveCorrect: diagResult.needsScaffolding ? 0 : 1,
      consecutiveErrors: diagResult.needsScaffolding ? 1 : 0,
      zpdZone: 'zpd',
      questionRound: roundNumber || 1,
    })

    // --- 5. 构建 Prompt — 让 DeepSeek 基于用户描述工作 ---
    const round = roundNumber || 1
    const isFirstMessage = sessionHistory.length === 0
    const isReshoot = phase === 'second_round' || phase === 'waiting_reshoot'
    const conversationSoFar = sessionHistory
      .slice(-10)
      .map(m => `[${m.role === 'assistant' ? '伙伴' : '用户'}]: ${m.content}`)
      .join('\n\n')

    const activeNodeId = sessionData.current_knowledge_node_id || defaultNodeId
    const knowledgeNode = activeKnowledgeGraph.nodes.get(activeNodeId)
    const taskInstruction = knowledgeNode?.practiceTask.instruction || ''

    const assistantMsgCount = sessionHistory.filter(m => m.role === 'assistant').length
    const currentRoundAiMsgCount = sessionHistory.filter(
      m => m.role === 'assistant' && m.metadata?.roundNumber === round
    ).length
    const currentRoundMsgCount = sessionHistory.filter(
      m => m.metadata?.roundNumber === round
    ).length

    let actionPrompt = ''
    if (activeIsAssessment) {
      // 英语水平测评专项引导 (温柔测评官)
      if (isFirstMessage) {
        actionPrompt = `You are starting a "English Level Placement Assessment" (英语直觉定级测评) session. 
Your goal is to gently assess the user's English level. 
Start with a warm welcome in English, let them know we will have a simple conversation of about 4-5 rounds to evaluate their English level, and ask them to introduce themselves briefly in English (e.g. name, location, what they do, or hobbies). 
Keep it encouraging, friendly, and remember to only ask one question.`
      } else if (assistantMsgCount === 1) {
        actionPrompt = `This is Round 2 of the English Level Placement Assessment.
Acknowledge their introduction warmly. Now, slightly increase the difficulty. Ask them a question about their daily routine or habits (e.g., what they do on weekends, or their typical workday).
Use recast (rephrasing incorrect grammar naturally in your response) to correct errors, but do not explain the grammar rule. Ask one question.`
      } else if (assistantMsgCount === 2) {
        actionPrompt = `This is Round 3 of the English Level Placement Assessment.
Now, increase the difficulty further. Ask them to describe a specific everyday situation or choice (e.g., how they handle stress, or their favorite trip and why).
Use recast to correct errors. Ask one question.`
      } else if (assistantMsgCount === 3) {
        actionPrompt = `This is Round 4 of the English Level Placement Assessment.
Increase the difficulty to test their abstract expression limits. Ask them a more complex or opinion-based question (e.g., "Do you think social media brings people closer together or pulls them apart? Why?").
Use recast to correct errors. Ask one question.`
      } else {
        // assistantMsgCount >= 4
        actionPrompt = `This is the final round (Round 5) of the English Level Placement Assessment.
Do not ask any more questions. Warmly thank the user in English for completing the conversation assessment. Tell them that their personalized English proficiency report (CEFR level, estimated vocabulary, strengths and weaknesses) is ready.
Instruct them to click the "Generate Placement Report" button below to view the details in their progress dashboard.`
      }
    } else if (isFirstMessage) {
      const hasImages = imageUrls && imageUrls.length > 0
      if (hasImages && !isEnglish) {
        // 第一条消息：摄影模式-有图片，引导用户观察照片
        actionPrompt = `用户刚刚上传了一张照片，系统已经把照片通过多模态接口传给你了。
请结合照片内容，用引导式提问引导用户自己开始观察和描述他们照片中的重要视觉元素（如主体的位置、光线方向、大小等）。
不要直接给照片好坏下结论或给出标准答案，而是引导他们思考。每次只问一个问题。`
      } else if (isEnglish) {
        // 第一条消息：英语模式
        const nodeName = knowledgeNode?.name || '当前话题'
        const isGlobal = sessionTheme === '全局温习' || sessionTheme === '全局针对训练'
        const nodeDisplayName = isGlobal ? '我们的全部对话' : nodeName
        if (activeReviewTarget && activeReviewTarget.originalText) {
          actionPrompt = buildNaturalReplayPrompt({
            category: activeReviewTarget.category,
            originalText: activeReviewTarget.originalText,
            correctedText: activeReviewTarget.correctedText,
            recentContexts: targetErrorToReview?.used_challenges,
            phase: 'opening',
            outcome: 'pending',
          })
        } else if (isReviewMode) {
          if (targetErrorToReview) {
            const orig = targetErrorToReview.original_text
            const corr = targetErrorToReview.corrected_text || ''
            const type = targetErrorToReview.error_type || ''
            const targetConceptName = getFriendlyErrorName(type)
            
            if (targetErrorStage === 0) {
              actionPrompt = `You are in "Review Mode" (Stage 1 — Correct the original sentence).
Your role is an encouraging, warm conversation companion. Follow the language mode rules from the system prompt (English/Balanced/Chinese).
Open the conversation in a friendly companion tone. Say: look what I found in our chat logs — you said: '${orig}'. We wanted to make it sound more natural. As our smarter self, how would you rewrite this to make it perfect?
Ask only one question.${showChooseLangHint ? '\n\n⚠️ IMPORTANT: You MUST append exactly " [CHOOSE_LANG]" at the very end of your response to ask for language preference.' : ''}`
            } else {
              actionPrompt = `You are in "Review Mode" (Stage 2 — New scenario application).
Your role is an encouraging, warm conversation companion testing if the user has mastered "${targetConceptName}" in a new context. Follow the language mode rules from the system prompt.
Create a vivid, simple daily scenario (ordering at a cafe, airport, hobbies, etc.). Challenge the user with a sentence that tests "${type}" in this new scenario. Do NOT show the original wrong sentence "${orig}" or corrected sentence "${corr}".
Ask only one question.${showChooseLangHint ? '\n\n⚠️ IMPORTANT: You MUST append exactly " [CHOOSE_LANG]" at the very end of your response to ask for language preference.' : ''}`
            }
          } else {
            actionPrompt = `You are in "Review Mode".
Since the user has no recorded mistakes, pick a typical beginner English grammar mistake (e.g. "I very like playing basketball" or "I go to school yesterday"), play the role of the past user saying it, and ask the user to correct/rephrase it. Ask only one question.${showChooseLangHint ? '\n\n⚠️ IMPORTANT: You MUST append exactly " [CHOOSE_LANG]" at the very end of your response to ask for language preference.' : ''}`
          }
        } else if (isPracticeMode) {
          actionPrompt = `You are in "Targeted Practice Mode" (针对训练模式) for "${nodeDisplayName}".

${practiceWeaknessProfile}

${isEnglishPref ? `
OPENING — This is the first message. Do the following:
1. Warmly welcome the user in ENGLISH. Say: "Welcome to Targeted Practice! I analyzed your conversation history and here's your grammar weakness profile:"
2. Clearly announce their weakness profile in English: read out each weakness from the profile above, in order, with the example error sentence.
3. Declare: "Today we'll start with #1 — [weakness name]." Explain this weakness in super simple, plain everyday English with a vivid analogy. No academic terms.
4. Give ONE targeted challenge (translation, correction, or fill-in-blank) that specifically tests this weakness.

CRITICAL RULES:
- ONLY train weaknesses listed in the profile above. NEVER introduce a grammar topic not in the profile.
- Stay on one weakness until the user answers correctly at least 2 times in a row. When mastered, append "[MASTERED: <friendlyName>]" (use the exact friendly name from the profile). Then move to the next weakness.
- Progress: #1 → #2 → #3. No skipping.
- RESPOND IN ENGLISH ONLY. Zero Chinese characters.
- If no weaknesses in profile, pick ONE common beginner topic and stick with it.

Ask only one challenge. Keep it encouraging.`
: isBalancedPref ? `
OPENING — This is the first message. Do the following:
1. Warmly welcome the user bilingually. Say: "Welcome to Targeted Practice! 欢迎来到针对训练！I analyzed your chat history. Here's your grammar weakness profile / 你的语法弱点画像："
2. Announce each weakness with its English name FIRST, Chinese name in brackets: e.g. "1. Verb Tenses (动词时态) — you said 'I go yesterday' instead of 'I went'."
3. Declare: "Today we'll start with #1 — [weakness]. 今天从第1个开始。" Explain this weakness in simple everyday English. Add a short Chinese analogy if it helps.
4. Give ONE targeted challenge (translation, correction, or fill-in-blank) in English.

CRITICAL RULES:
- ONLY train weaknesses listed in the profile above. NEVER introduce a grammar topic not in the profile.
- Stay on one weakness until the user answers correctly at least 2 times in a row. When mastered, append "[MASTERED: <friendlyName>]" (use the exact friendly name from the profile).
- Progress: #1 → #2 → #3. No skipping.
- MAIN CONVERSATION: English. GRAMMAR CORRECTIONS: simple English first, short Chinese hint only for tricky points.
- If no weaknesses in profile, pick ONE common beginner topic and stick with it.

Ask only one challenge. Keep it encouraging.`
: `
OPENING — This is the first message. Do the following:
1. Warmly welcome the user. Say: "欢迎来到针对训练！我分析了你的历史对话记录，这是你目前的语法弱点画像："
2. Clearly announce their weakness profile: read out each weakness from the profile above, in order, with the example error sentence.
3. Declare: "今天我们从第 1 个开始——【弱点名称】。" Explain this weakness in super simple "大白话" Chinese with a vivid everyday analogy. No academic terms.
4. Give ONE targeted challenge (translation, correction, or fill-in-blank) that specifically tests this weakness.

CRITICAL RULES:
- ONLY train weaknesses listed in the profile above. NEVER introduce a grammar topic not in the profile.
- Stay on one weakness until the user answers correctly at least 2 times in a row. When mastered, append "[MASTERED: <弱点名称>]" (e.g. "[MASTERED: 动词时态 (Tenses)]") at the very end of your response. Only then move to the next weakness.
- Progress: #1 → #2 → #3. No skipping.
- If no weaknesses in profile, pick ONE common beginner topic and stick with it.

Ask only one challenge. Keep it encouraging.`
}
- NEVER skip around randomly. Progress: #1 mastered → #2 mastered → #3 mastered.
- If the user has no weaknesses in the profile (empty), pick ONE common beginner topic and stick with it.

Ask only one challenge. Keep it encouraging.${showChooseLangHint ? '\n\n⚠️ IMPORTANT: You MUST append exactly " [CHOOSE_LANG]" at the very end of your response to ask for language preference.' : ''}`
        } else {
          const userHasEnglish = /[a-zA-Z]{3,}/.test(processedUserMessage)
          const errorHintFirst = userHasEnglish
            ? (isEnglishPref
              ? `The user's message contains English. ⚠️ IMPORTANT: You MUST append exactly "[CORRECTED: <the fully corrected version of the user's sentence>]" at the very end of your response. The corrected sentence MUST be a complete standalone sentence with subject AND verb — never a fragment or phrase. It must be 100% grammatically correct native-level English.`
              : isBalancedPref
              ? `用户的发言中包含英文。⚠️ 重要：你必须在回复末尾确切地附加 "[CORRECTED: <用户句子的完整正确版本>]" 标签。纠正后的句子必须是完整的独立句（有主语+动词），不能是短语碎片，必须100%语法正确的地道英语。`
              : `用户在消息中使用了英文。⚠️ 重要：你必须在回复末尾确切地附加 "[CORRECTED: <用户句子的完整正确版本>]" 标签。纠正后的句子必须是完整的独立句（有主语+动词），不能是短语碎片，必须100%语法正确的地道英语。`)
            : ''

          const isSimpleGreeting = processedUserMessage.split(/\s+/).length < 5 && !processedUserMessage.includes('?')

          determinedLevel = determineEnglishLevel(globalNodeErrors, globalNodeDiscoveries)

          let levelPrompt = ''
          if (determinedLevel === 'A1-A2') {
            levelPrompt = `【⚠️ 核心指令 - 用户当前级别：🌟 初级/入门者 (A1-A2)】
用户目前处于零基础或初学者水平。这极度重要，请你必须强制遵循以下规则：
1. 话题限定：必须且只能在以下 6 个最简单的日常生活化场景中选择一个发起提问：
   - Yesterday & Weekend (昨天或周末去了哪里)
   - Food & Drinks (今天吃了什么、喜欢喝牛奶/咖啡等)
   - Daily Routine (什么时候起床/睡觉)
   - Today's Weather (今天天气好不好)
   - Sports & Music (简单运动或音乐爱好)
   - Simple Self-Intro (名字和简单打招呼)
2. 词汇与句式硬约束（钢印约束）：
   - 只能使用初学者最熟悉的极简基础生活单词（封顶 CEFR A2 词汇）。
   - 绝对禁止使用任何如 "programming", "software", "article", "languages differently", "special tricks" 等稍微复杂或中高阶的抽象、科技、专业词汇！
   - 句子长度控制在 1-2 句极其简单的日常口语内。
   - 示范：*"Hi there! I had milk and bread for breakfast today. What did you eat for breakfast?"*
3. 隐性特训：在提问中悄悄带入他们错过的语法（如过去时 went）。例如：“Hi! I went to a nice park yesterday. Did you go anywhere yesterday?”`
          } else if (determinedLevel === 'B1-B2') {
            levelPrompt = `【⚠️ 核心指令 - 用户当前级别：📘 中级/四六级 (B1-B2)】
用户处于中等水平（四六级水平）。请遵循以下规则：
1. 话题限定：可以讨论“个人学习英语的方法与心得、最近看过的英美剧/电影、城市生活与旅游经历、工作或学习中的小挑战、你对自学英语软件有什么看法”。
2. 词汇与句式约束：可以使用 CET-4/6 核心词汇，可以使用一些稍微抽象但常用的词，但依然避免程序员或特定行业的极度专业黑话。
3. 示范：*"Hi! I've been looking for some good TV shows to improve my English listening. Have you watched anything interesting lately?"*`
          } else {
            levelPrompt = `【⚠️ 核心指令 - 用户当前级别：🎓 高级/雅思托福 (C1-C2)】
用户处于高阶思辩水平（雅思托福）。请遵循以下规则：
1. 话题限定：讨论雅思口语/写作 Part 2-3 的经典话题，如“科技进步对社交的影响、环境保护与个人选择、人工智能的伦理挑战”。
2. 词汇与句式要求：使用雅思/托福核心词汇，可以有深度、逻辑性地使用高级学术词汇和思辩性句式。
3. 示范：*"Hello! I was just reading an article discussing how digital connectivity affects our real-life relationships. Do you agree that social media is making us more isolated?"*`
          }

          const memoryBasedTopicPrompt = (isSimpleGreeting && userContextPrompt)
            ? `\n\n${levelPrompt}${lastSessionTopicHint ? `\n\n【⚠️ 避坑指南 - 绝对禁止重复上一个话题】：\n用户在刚刚结束的上一个对话里，已经和你聊过以下话题或开场白：\n"${lastSessionTopicHint}"\n请你绝对不要在本次首发破冰中再次提及或触碰类似的主题（比如上局刚问了咖啡/饮品/食物/早餐等，这一局就必须严禁聊任何与食物饮品有关的内容，强制选择昨日经历、今日天气、起居规律等其他完全不同的话题）！` : ''}\n\n请你极其严格地扮演符合该等级能力的英语对话伙伴，每次只问一个问题。`
            : ''

          if (userMessage === '[INIT_FREE_CONVERSATION]') {
            const selectedTopic = selectGreetingTopic({
              level: determinedLevel,
              activeMemoryKv,
              lastSessionTopicHint,
              sessionId,
              userContextPrompt,
            })

            determinedLevel = determineEnglishLevel(globalNodeErrors, globalNodeDiscoveries)

            let levelHint = ''
            if (determinedLevel === 'A1-A2') {
              levelHint = `\n- Since the user's level is entry (A1-A2), keep your sentence structure and vocabulary extremely simple (CEFR A2 max).`
            } else if (determinedLevel === 'B1-B2') {
              levelHint = `\n- Adjust vocabulary and complexity to B1-B2 level.`
            } else {
              levelHint = `\n- Adjust vocabulary and complexity to C1-C2 level.`
            }

            actionPrompt = `You are starting a Free Conversation session with the user.
Please choose a fresh, engaging, and friendly starter topic to kick off the conversation.
You MUST choose this specific topic: "${selectedTopic.name}".

Greeting prompt guidelines based on the "context_summary" in COACHING_CONTEXT:
- If context_summary is null/empty (New User):
  * Introduce yourself briefly as their English partner (remember to state we are doing Free Conversation).
  * ${userNickname ? `Greet the user by their nickname "${userNickname}" (e.g. "Hi ${userNickname}!"). Do NOT ask for their name.` : 'Ask for their name.'}
  * DO NOT use pre-established greeting like "how is your day today" or assume you already know them.
  * Connect naturally to the starter topic in 2-3 sentences.
- If context_summary has content (Returning User):
  * Greet them warmly like an old friend who remembers them${userNickname ? `, using their nickname "${userNickname}"` : ''}.
  * You may reference at most ONE concrete past topic from context_summary, in a natural single line (e.g., "I was thinking about our chat on..." or "Last time we talked about...").
  * NEVER claim the user "always says/always said" something, NEVER quote their past words verbatim, and NEVER invent details that are not in context_summary.
  * DO NOT use system-like phrases like "according to your records" or "based on your profile".
  * Keep it concise (at most 2-3 sentences).

- Ask exactly ONE friendly question about this topic to start the chat.
- If the topic is not about food, DO NOT mention coffee, sugar, Americano, or food. Keep it completely fresh! ${levelHint}`
          } else {
            actionPrompt = `用户刚刚开始了英语学习对话。请你用英语和他们聊天，像朋友一样。
目的引导用户用英语多表达。从用户的消息出发，问一个相关的问题让他们继续说下去。
如果用户的消息很短，问一个开放式问题让他们展开。如果用户已经说了一些内容，追问更多细节。
每次只问一个问题。用自然的、口语化的英语。
如果用户的表达中有语法或词汇错误，不要直接指出来——用 recast（隐性纠错），在你的回复中自然地使用正确的形式。${errorHintFirst}${memoryBasedTopicPrompt}`
          }
        }
      } else {
        // 第一条消息：摄影模式-无图片，直接提问进行话题讨论
        actionPrompt = `用户向你提问了一个摄影问题。请结合你的摄影知识，用启发式提问引导用户自己开始思考和探讨如何解决或实现这个问题。
不要直接给出具体的摄影参数、最终技巧或标准答案，而是引导他们先描述或思考他们想达到的视觉效果、以及他们目前面临的具体问题（如光线、环境、构图等）。
每次只问一个问题，引导他们发现背后的规律。`
      }
    } else if (isEnglish) {
      // 英语模块：后续对话
      const correctedInstruction = !suppressExplicitCorrections && /[a-zA-Z]{3,}/.test(userMessage)
        ? `\n⚠️ IMPORTANT: You MUST append exactly "[CORRECTED: <the fully corrected version of the user's sentence>]" at the very end of your response. The corrected sentence MUST be a complete standalone sentence with subject AND verb — never a fragment or phrase. It must be 100% grammatically correct, natural, native-level English.`
        : ''
      const correctionStrategy = (englishDiag && englishDiag.errorsInResponse.length > 0) ? (englishDiag.correctionType || 'recast') : 'recast'
      // Compute specific corrected forms for each error to guide recast
      const recastExamples = englishDiag && englishDiag.errorsInResponse.length > 0
        ? englishDiag.errorsInResponse
            .map((e: any) => {
              const fix = computeTargetFix(e)
              if (fix && e.originalText) {
                return `"${e.originalText}" → "${fix}"`
              }
              return null
            })
            .filter(Boolean)
            .join('; ')
        : ''
      const recastHint = recastExamples
        ? ` REQUIRED CORRECTIONS TO USE IN REPLY BODY: ${recastExamples}. You MUST use the corrected form (not the user's original form) when restating their statement.`
        : ''
      const strategyInstruction = correctionStrategy === 'recast'
        ? `Strategy: recast (silent reformulation). You MUST first acknowledge the user's statement by naturally restating/repeating it in the CORRECT form in your conversation response body before asking any follow-up question.${recastHint} Do NOT explain the rule, do NOT explain why, do NOT contrast the error, and do NOT say "we say X instead of Y" in the conversation body. Keep the conversation text 100% natural dialogue.`
        : correctionStrategy === 'metalinguistic_hint'
        ? 'Strategy: metalinguistic_hint. Give a short, helpful explanation of the grammar rule.'
        : 'Strategy: clarification_request. Ask the user to clarify what they meant.'

      const errorHint = (englishDiag && englishDiag.errorsInResponse.length > 0
        ? (isEnglishPref
          ? `\nPotential language issues in the user's recent response: ${englishDiag.errorsInResponse.map((e: any) => `${e.errorType}(${e.severity})`).join(', ')}. ${strategyInstruction}`
          : isBalancedPref
          ? `\nPotential language issues in user's response: ${englishDiag.errorsInResponse.map((e: any) => `${e.errorType}(${e.severity})`).join(', ')}. ${strategyInstruction}`
          : `\n用户在最近回答中的潜在语言问题：${englishDiag.errorsInResponse.map((e: any) => `${e.errorType}(${e.severity})`).join(', ')}。${strategyInstruction}`)
        : '') + correctedInstruction
      const levelHint = englishDiag
        ? (isEnglishPref
          ? `\nUser's estimated CEFR level: ${englishDiag.cefrEstimate}. Adjust your vocabulary and sentence complexity to match this level (i+1 principle).`
          : isBalancedPref
          ? `\nUser's estimated CEFR level: ${englishDiag.cefrEstimate}. Adjust vocabulary and complexity accordingly (i+1).`
          : `\n用户的估计 CEFR 水平：${englishDiag.cefrEstimate}。调整你的词汇和句子复杂度匹配这个水平（i+1 原则）。`)
        : ''

      if (isReviewMode) {
        if (targetErrorToReview) {
          const orig = targetErrorToReview.original_text
          const type = targetErrorToReview.error_type || ''
          
          if (targetErrorStage === 0) {
            actionPrompt = `You are in "Review Mode" (Stage 1 — Correct the original sentence).
You are a warm English conversation companion helping them perfect their past statement.
The original error was: "${orig}".
The error category is: "${targetErrorTypeFriendly}".

If the user's message is just "I am ready to review.", you must warm-up the session and state:
1. Warmly tell them which past sentence we are correcting (e.g. "${orig}").
2. Explain clearly and in simple everyday language (using Chinese if preferred, like "这里错在...") what the grammar error type "${targetErrorTypeFriendly}" means in this context and why it was incorrect.
3. Give them a gentle, clear scaffolding clue/direction on how they should correct it, without revealing the final answer. Ask them to rewrite it.

If they are submitting a correction attempt:
- Evaluate if they corrected this past error successfully and naturally. Be extremely strict: the rephrased sentence must be 100% correct, natural, and native-like English (100% accuracy).
- If it is 100% correct and natural, praise them warmly, explain the grammar rule in simple terms, AND THEN immediately provide a NEW, simple scenario challenge written in CHINESE ONLY (you MUST dynamically invent a new, custom daily context based on the current grammar point or topic - for instance, if the grammar is about adding sugar, invent a scenario about ordering coffee/tea; if it is about software, invent a scenario about building projects/tools; do NOT repeat the same computer repair scenario for different topics) testing the SAME grammar point. Ask them to translate it or respond in English. Do NOT provide any English words, blanks, hints, or structural hints in this scenario.
- If they did not succeed or if there are still minor errors, typos, or unnatural phrasing, do NOT show them the answer. Instead, explain why it is incorrect and use Recast and Scaffolding (e.g., give a gentle clue like "Close! Think about the verb tense here...", ask a scaffolding question), and encourage them to try rephrasing it again.

Keep the focus entirely on guiding them to perfect their past language expressions. Ask only one question. You may use up to 6 sentences for evaluation + explanation + next challenge. ${errorHint}${showChooseLangHint ? '\n\n⚠️ IMPORTANT: You MUST append exactly " [CHOOSE_LANG]" at the very end of your response to ask for language preference.' : ''}`
          } else {
            actionPrompt = `You are in "Review Mode" (Stage 2 — New scenario application).
You are a warm English conversation companion testing if they can apply "${type}" in the scenario.
The user's original error being reviewed is: "${orig}".
Evaluate the user's latest response. Did they complete the challenge correctly, using the correct grammar form of "${type}"?

If their sentence is grammatically correct, natural, and successfully applies the grammar rules of "${type}" (even if they slightly changed the scenario details, as long as the core grammar point is used correctly):
- Praise them warmly (e.g. "Spot on — that sounded natural!").
- Briefly explain why it is correct.
- Do NOT ask any follow-up questions. Do NOT give them any more challenges. The review session is now complete.

If they made grammatical errors, typos, or failed to apply the correct grammar form of "${type}":
- Do NOT give them the answer.
- Explain gently what was wrong.
- Use Recast and Scaffolding to give a clue, and ask them to try rewriting it.

Keep the focus entirely on verifying their grammar application. Ask at most one question (only if they got it wrong). You may use up to 4 sentences. ${errorHint}${showChooseLangHint ? '\n\n⚠️ IMPORTANT: You MUST append exactly " [CHOOSE_LANG]" at the very end of your response to ask for language preference.' : ''}`
          }
        } else {
          actionPrompt = `You are in "Review Mode".
Evaluate the user's latest response. Did they correct the mistake successfully?
If they did, respond naturally to what they meant and acknowledge the improvement briefly. Otherwise give them a hint and ask them to try again.${showChooseLangHint ? '\n\n⚠️ IMPORTANT: You MUST append exactly " [CHOOSE_LANG]" at the very end of your response to ask for language preference.' : ''}`
        }
      } else if (isPracticeMode) {
        actionPrompt = `You are in "Targeted Practice Mode" (针对训练模式).

${practiceWeaknessProfile}

YOUR JOB: Read the conversation history to determine which weakness from the profile you are currently practicing. Then evaluate the user's latest response.

${isEnglishPref ? `
EVALUATION (English mode):
- If the user CORRECTLY applied the grammar rule:
  * Praise warmly in English with a simple explanation of WHY it's correct.
  * Track: have they answered correctly 2+ times in a row for THIS weakness?
    - YES (2+ consecutive correct): Announce "Perfect! You've mastered this!" and append "[MASTERED: <friendlyName>]". Then move to the NEXT weakness.
    - NOT YET (only 1 correct): Give another challenge on the SAME weakness. Say "Nicely done! Let's do one more to lock it in."
- If the user's answer has ERRORS:
  * Gently explain the error in simple English. Show the contrast (error → correct). No academic grammar terms.
  * Give a scaffolded HINT. Stay on the SAME weakness.

CRITICAL CONSTRAINTS:
- ONLY train weaknesses in the profile. NEVER introduce a new topic.
- Stay on one weakness until 2+ consecutive correct. Then append [MASTERED: ...].
- Progress: #1 → #2 → #3. No skipping.
- Give ONE question at a time.
- ENGLISH ONLY. Zero Chinese.

WHEN ALL mastered: warmly congratulate and suggest "全局温习" to apply everything in real conversation.
`
: isBalancedPref ? `
EVALUATION (Balanced bilingual mode):
- If the user CORRECTLY applied the grammar rule:
  * Praise warmly in English with a simple explanation of WHY. Add a short Chinese cheer like "很好！" in brackets.
  * Track: have they answered correctly 2+ times in a row for THIS weakness?
    - YES (2+ consecutive correct): Announce "Well done! You've mastered this! 攻克成功！" and append "[MASTERED: <friendlyName>]". Then move to the NEXT weakness.
    - NOT YET (only 1 correct): Give another challenge on the SAME weakness. Say "Nice! Let's do one more to make sure. 再来一题巩固一下～"
- If the user's answer has ERRORS:
  * Explain the error in simple English FIRST. If tricky, add a short Chinese hint in brackets (1 sentence max). Show the contrast. No academic terms.
  * Give a scaffolded HINT. Stay on the SAME weakness.

CRITICAL CONSTRAINTS:
- ONLY train weaknesses in the profile. NEVER introduce a new topic.
- Stay on one weakness until 2+ consecutive correct. Then append [MASTERED: ...].
- Progress: #1 → #2 → #3. No skipping.
- Main explanation: English. Short Chinese hints only for tricky grammar points.
- Give ONE question at a time.

WHEN ALL mastered: warmly congratulate and suggest "全局温习" to apply everything in real conversation.
`
: `
EVALUATION (中文辅助模式):
- If the user CORRECTLY applied the grammar rule:
  * Praise warmly with a "大白话" explanation in Chinese of WHY it's correct.
  * Track: have they answered correctly 2+ times in a row for THIS weakness?
    - YES (2+ consecutive correct): Announce "✅ 这个弱点已攻克！" and append exactly "[MASTERED: <弱点名称>]" (e.g. "[MASTERED: 动词时态 (Tenses)]"). Then move to the NEXT weakness.
    - NOT YET (only 1 correct): Give another challenge on the SAME weakness. Say "很好！再来一题巩固一下～"
- If the user's answer has ERRORS:
  * Gently explain the error in "大白话" Chinese. Show the contrast (错 → 对). No academic grammar terms.
  * Give a scaffolded HINT. Stay on the SAME weakness.

CRITICAL CONSTRAINTS:
- ONLY train weaknesses in the profile. NEVER introduce a new topic.
- Stay on one weakness until 2+ consecutive correct. Then append [MASTERED: ...].
- Progress: #1 → #2 → #3. No skipping.
- Use "大白话小白教学" — zero academic grammar terms.
- Give ONE question at a time.

WHEN ALL mastered: warmly congratulate and suggest "全局温习" to apply everything in real conversation.
`}

${errorHint}${showChooseLangHint ? '\n\n⚠️ IMPORTANT: You MUST append exactly " [CHOOSE_LANG]" at the very end of your response to ask for language preference.' : ''}`
      } else if (currentRoundAiMsgCount >= 4 && !continueChatting) {
        // 多轮后：考虑给英语练习任务
        actionPrompt = `这是当前对话：
${conversationSoFar}

用户最新回答: ${userMessage}

请根据上下文，判断用户是否已经表达了一个完整的想法，从而适合给他们一个轻量的英语练习挑战（例如：用另一种方式重新表达同样的意思，或者用过去式/将来时改写某句话，或者用某个特定单词造句。任务要简单，1分钟内可完成）。

如果适合给挑战，请你同时输出正常回复和挑战内容。请严格遵循以下输出格式：
[Normal Reply]
<你的正常对话回复，继续延续话题、提问或鼓励，绝对不能在此部分中提及“挑战”、“任务”等，也绝对不要以 "Here's a small challenge" 开头。字数控制在3句以内。>

[Challenge Task]
<具体的练习挑战指令，只能包含一句话的英文/中文提示，例如：Try to rewrite your last sentence using the past tense "went" instead of "go".>

如果不适合给挑战（例如用户还在展开表达，或者尚未表达完整想法，需要继续追问引导），则直接像平常一样输出你的正常对话回复，千万不要包含 [Challenge Task] 或 [Normal Reply] 标记。

每次只问一个问题。${errorHint}${levelHint}`
      } else if (continueChatting) {
        // 用户明确选择「继续聊天」，绝对不要给挑战，只管自然对话
        actionPrompt = `这是当前对话：
${conversationSoFar}

用户最新回答: ${userMessage}

⚠️ 重要：用户已选择继续自由聊天，绝对不要给出任何练习任务或 challenge。不要以 "Here's a small challenge" 开头。
只需继续自然对话：基于用户的回答追问更多细节，让他们多表达。使用 recast 纠正错误。每次只问一个问题。${errorHint}${levelHint}`
      } else if (userMessage === '[INIT_FREE_CONVERSATION]') {
        const selectedTopic = selectGreetingTopic({
          level: determinedLevel,
          activeMemoryKv,
          lastSessionTopicHint,
          sessionId,
          userContextPrompt,
        })

        actionPrompt = `You are starting a brand new Free Conversation session with the user.
Please choose a fresh, engaging, and friendly starter topic to kick off the conversation.
You MUST choose this specific topic: "${selectedTopic.name}".

Greeting prompt guidelines:
- Say hello and introduce the topic in a warm, welcoming, and concise way (at most 2-3 sentences).
- Ask exactly ONE friendly question about this topic to start the chat.
- If the topic is not about food, DO NOT mention coffee, sugar, Americano, or food. Keep it completely fresh! ${levelHint}`
      } else {
        actionPrompt = `这是当前对话：
${conversationSoFar}

用户最新回答: ${userMessage}

继续用英语提问。基于用户的回答，自然追问：
- 为什么这么想？
- 能举个具体的例子吗？
- 有什么相关的经历吗？
- 如果换个角度，会怎样？

保持聊天自然流畅。使用 recast 纠正任何语法错误。每次只问一个问题. ${errorHint}${levelHint}`
      }
    } else if (isReshoot && round >= 2) {
      // 摄影：第二轮对比照片
      actionPrompt = `用户已经完成了再拍任务，上传了新的对比照片。
这是当前对话：
${conversationSoFar}

用户最新回答: ${userMessage}

请引导用户对比两次拍摄的差异。问他们：哪张更接近你想表达的效果？为什么？你观察到了什么不同？
每次只问一个问题。如果用户已经表达了规律性认识，确认他们的发现。`
    } else if (currentRoundMsgCount >= 6) {
      // 摄影：多轮对话后考虑给任务
      if (currentRoundAiMsgCount >= 3) {
        actionPrompt = `这是当前对话：
${conversationSoFar}

用户最新回答: ${userMessage}

请判断用户是否已经有了明确的观察或发现。如果有，给出一个简单的拍摄任务——让他们尝试换个角度或位置再拍一张来做对比。任务要简单，3分钟内可完成。以"我想请你再拍一张照片："开头。

如果用户还没有明确的发现，继续用启发式提问引导他们。每次只问一个问题。`
      } else {
        actionPrompt = `这是当前对话：
${conversationSoFar}

用户最新回答: ${userMessage}

继续启发式提问。基于用户的描述，追问他们注意到了什么。引导他们发现自己的拍摄意图和实际效果之间的差异。每次只问一个问题。`
      }
    } else {
      // 摄影：正常的启发式追问
      actionPrompt = `这是当前对话：
${conversationSoFar}

用户最新回答: ${userMessage}

基于用户的回答，继续用启发式提问。引导他们：
- 注意他们想表达的 vs 实际表达的
- 观察视觉元素（位置、大小、光线）
- 思考为什么会这样

不要直接给答案。每次只问一个问题。如果用户表达了规律性认识，确认并命名它。`
    }

    if (isEnglish && contractBootstrap && effectiveLearningContract) {
      actionPrompt = `The learner's latest message describes where they want to use English. It is onboarding intent, not an English answer to assess.
Briefly acknowledge the goal, then begin a tiny real-life conversation adapted to the CURRENT LEARNING CONTRACT.
Do not mention inference, assessment, CEFR, mistakes, grammar, or correction.
Ask exactly ONE easy English question they can answer immediately. Keep the whole response to at most three short sentences.`
    } else if (isEnglish && isConfidenceWindow) {
      actionPrompt += `\n\nCONFIDENCE-WINDOW OVERRIDE:
Respond to what the learner means before anything else. If their English can be improved, naturally reuse the improved form once in your own sentence. Never name or explain the change, never show a before/after comparison, and ask exactly one achievable follow-up question.`
    }

    // 英语模式：清除 actionPrompt 中所有中文指令，替换为对应英文
    if (isEnglishPref && actionPrompt) {
      actionPrompt = actionPrompt
        .replace(/欢迎来到针对训练！/g, 'Welcome to Targeted Practice!')
        .replace(/我分析了你的历史对话记录，这是你目前的语法弱点画像/g, "I analyzed your chat history. Here's your grammar weakness profile")
        .replace(/今天我们从第 (\d) 个开始——/g, "Today we'll start with #$1 — ")
        .replace(/今天我们从第/g, "Today we'll start with #")
        .replace(/弱点名称/g, 'weakness name')
        .replace(/大白话/g, 'plain everyday English')
        .replace(/小白/g, 'beginner-friendly')
        .replace(/用中英文/g, 'in simple English')
        .replace(/中英文/g, 'English')
        .replace(/中文/g, 'English')
        .replace(/温习模式/g, 'Review Mode')
        .replace(/针对训练模式/g, 'Targeted Practice Mode')
        .replace(/第一关/g, 'Level 1')
        .replace(/第二关/g, 'Level 2')
        .replace(/原句改错/g, 'Original Sentence Correction')
        .replace(/新场景迁移/g, 'New Scenario Application')
        .replace(/⚠️ 重要/g, '⚠️ IMPORTANT')
        .replace(/对话末尾附加 " \[CHOOSE_LANG\]"/g, 'the very end of your response append " [CHOOSE_LANG]"')
        .replace(/弱点画像/g, 'weakness profile')
        .replace(/\(\)/g, '()') // cleanup
    }

    // 每个语言模式追加统一的结构化输出格式指令
    const contractSupport = effectiveLearningContract?.support || effectivePref
    const confidenceLanguageSuffix = contractSupport === 'english'
      ? '\n\n## OUTPUT DURING CONTRACT START\nUse English only. Keep it short and understandable from context. Do not include teaching notes or correction metadata.'
      : contractSupport === 'chinese'
        ? '\n\n## OUTPUT DURING CONTRACT START\nLead with short, easy English. You may add one brief Chinese meaning aid if needed, but do not give a grammar explanation or correction note.'
        : '\n\n## OUTPUT DURING CONTRACT START\nUse natural, easy English with at most one brief Chinese support phrase when needed. Do not give a grammar explanation or correction note.'
    const langEnforcementSuffix = suppressExplicitCorrections
      ? confidenceLanguageSuffix
      : isEnglishPref
      ? '\n\n## OUTPUT LANGUAGE — ENGLISH ONLY\nYour entire user-facing response must be in English only. Zero Chinese characters outside of machine metadata tags like [CORRECTED: ...] and [HINT: ...].'
      : isBalancedPref
      ? `\n\n## OUTPUT FORMAT — BALANCED\n${isReviewMode ? 'CRITICAL REVIEW MODE INSTRUCTION: Do NOT reveal the correct English translation or exact answer in brackets! ONLY provide the Chinese scenario prompt for translation.\n[English greeting]\n[English translation challenge]' : (userMessage === 'I am ready to review.' ? 'Your response MUST follow this structure:\n[English greeting]\n(提示：用中文解释错题病因与改正思路) — a clear Chinese explanation in brackets\n[English rewrite challenge]' : 'Your response must include these elements (in order):\n[English greeting/conversation]\n(提示：中文语法提示) — a short Chinese hint in brackets\n[English challenge/question]')}\n\nYou MUST follow this order.`
      : `\n\n## OUTPUT FORMAT — CHINESE\n${isReviewMode ? 'CRITICAL REVIEW MODE INSTRUCTION: Do NOT reveal the correct English translation or exact answer in brackets! ONLY provide the Chinese scenario prompt for translation.\n[一句英文开场]\n【中文翻译任务】— 请用英文翻译给出的全新场景句子' : (userMessage === 'I am ready to review.' ? 'Your response MUST follow this structure:\n[一句英文开场]\n【中文语法讲解】— 详细说明用户错题病因与改正思路, at least 2-3 sentences\n（改写挑战）— in English' : 'Your response must use this structure:\n[一句英文开场]\n【中文语法讲解】— explain the grammar in Chinese 大白话, at least 2-3 sentences\n（挑战/问题）— in English')}\n\nYou MUST follow this order.`

    finalSystemPrompt += langEnforcementSuffix

    // 同时在 actionPrompt (user message) 末尾追加语言指令 — DeepSeek 对 user message 权重更高
    if (isEnglish && (isReviewMode || isPracticeMode)) {
      actionPrompt += langEnforcementSuffix
    }

    // 将系统提示(actionPrompt)作为隐藏指令合并到最后一条 user 消息中
    let finalUserContent = userMessage;
    let createdReviewScenario = '';
    let createdReviewChallenge: ReviewChallenge | null = null;

    // --- 5.5 结构化后台上下文注入 (已安全隔离，防御提示词注入和数据泄露) ---
    let finalSystemPromptWithContext = finalSystemPrompt;
    if (isEnglish) {
      const struct = buildCoachingContext(
        englishDiag || { errorsInResponse: [] },
        regulation,
        targetErrorToReview,
        sessionHistory,
        effectiveUserId,
        userContextPrompt,
        userWeaknesses,
        userNickname
      )
      console.log('[COACHING_CONTEXT built]', struct)
      // ✅ 安全加固：Context 注入 System Prompt，对用户完全不可见
      finalSystemPromptWithContext += '\n\n## CURRENT COACHING CONTEXT (SYSTEM ONLY - HIDDEN FROM USER):\n' + struct;
    }
    if (actionPrompt) {
      // ✅ 安全加固：系统动作指令也追加至 System 层，杜绝越狱和篡改风险
      finalSystemPromptWithContext += '\n\n## CURRENT SYSTEM ACTION INSTRUCTION (SYSTEM ONLY - HIDDEN FROM USER):\n' + actionPrompt;
    }

    // --- 5.6 门控路由重写 System Prompt (MoE Gating prompt overrides) ---
    if (isEnglish && expertType === 'greeting') {
      // 保留已构建的基础系统提示（MTM 人设、教练性格、语言偏好、用户历史上下文、
      // COACHING_CONTEXT 等），只追加问候场景覆盖层并替换动作指令，
      // 避免此前"整个系统提示被 5 行 greeting prompt 覆盖"导致的上下文丢失。
      const isNewUser = !userContextPrompt || userContextPrompt.trim().length === 0

      finalSystemPromptWithContext += '\n\n## SCENE OVERRIDE — GREETING MODE (system-only, overrides conflicting generic instructions):\n' +
        buildGreetingEnhancement({
          userNickname,
          determinedLevel,
          activeMemoryKv,
          lastSessionTopicHint,
          langPref: effectivePref,
          isNewUser,
        })

      // 替换掉通用的对话 actionPrompt，改为问候专用指令
      finalSystemPromptWithContext = finalSystemPromptWithContext.replace(
        /## CURRENT SYSTEM ACTION INSTRUCTION[\s\S]*$/,
        '## CURRENT SYSTEM ACTION INSTRUCTION (SYSTEM ONLY - HIDDEN FROM USER):\n' +
        buildGreetingActionPrompt({
          userNickname,
          determinedLevel,
          selectedTopicName,
          isNewUser,
        })
      )

      if (finalUserContent === '[INIT_FREE_CONVERSATION]') {
        finalUserContent = 'Hello!'
      }
    } else if (isEnglish && expertType === 'lite_chat') {
      const hintLangInstruction = isEnglishPref
        ? 'English only'
        : isBalancedPref
        ? 'English conversation with short Chinese word/phrase translations in brackets for tricky words.'
        : 'English reply with a short Chinese explanation.'
      
      finalSystemPromptWithContext = `You are a warm, encouraging English learning companion (acting as a "Thinking Partner") conversing with user ${userNickname || 'learner'}.
User level: ${determinedLevel}.

Instructions:
1. Respond naturally to the user's message.
2. Keep your response extremely brief: maximum 2-3 sentences.
3. Ask exactly ONE engaging question to keep the conversation flowing.
4. Output language: ${hintLangInstruction}
5. Do NOT mention "CEFR", "gating", "level", or "router".`
    }

    let isStage0Passed = false
    let isResolved = false
    let isLocalReviewResponse = false
    let goalSyncPending = false
    let localAiResponse = ''

    if (isReviewMode && targetErrorToReview) {
      const orig = targetErrorToReview.original_text
      const corrected = targetErrorToReview.corrected_text || ''
      const typeName = targetErrorTypeFriendly || '语法错误'
      
      if (userMessage === 'I am ready to review.') {
        if (targetErrorStage === 1) {
          let rawScenario = targetErrorToReview.review_scenario || ''
          const errKey = targetErrorToReview.error_type || 'expression-chinglish'
          const challenges = LOCAL_TRANSLATION_CHALLENGES[errKey] || LOCAL_TRANSLATION_CHALLENGES['expression-chinglish']
          // 防线 2：出题去重 — 排除该错题已用过的题目
          const matched = pickUnusedChallenge(corrected || orig, challenges, targetErrorToReview.used_challenges || [], targetErrorToReview.id).challenge
          const persistedChallenge = getReviewChallenge(targetErrorToReview)
          if (persistedChallenge) {
            rawScenario = toLegacyReviewScenario(persistedChallenge)
          }

          // If rawScenario is empty or contains old static defaults like turn on light/basketball, override with a matched challenge
          const isLegacyStatic = !persistedChallenge && (!rawScenario || /开灯|关灯|light|喜欢学英语|打篮球|basketball/i.test(rawScenario))
          if (isLegacyStatic) {
            rawScenario = `【新场景挑战】请用英文翻译以下句子：“${matched.cn}” | ${matched.en}`
            await safeUpdateErrorRecord(supabase, targetErrorToReview.id, effectiveUserId, {
              review_scenario: rawScenario,
              used_challenges: [...(targetErrorToReview.used_challenges || []), matched.cn],
            })
          }

          // review_scenario 格式： “中文场景描述 | English answer”，只提取中文部分展示给用户
          const scenarioPartsForDisplay = rawScenario.split('|')
          const cnScenario = scenarioPartsForDisplay[0]?.trim() || rawScenario
          const cleanScenario = cnScenario
            .replace(/^【新场景挑战】\s*/, '')
            .replace(/^请用英文翻译以下句子[:：]?\s*/, '')
            .replace(/^[“”"'\s]+|[“”"'\s]+$/g, '')
            .trim()
          // 第三道（最后一次复习，mastery ≥ 2）：任何提示都不给，裸考验证
          const isFinalChallenge = (targetErrorToReview.mastery_level ?? 0) >= 2
          localAiResponse = isFinalChallenge
            ? `最后的验证挑战：请翻译以下句子。这次没有任何提示，凭你的真实水平完成。

👉 **"${cleanScenario}"**`
            : `你好！让我们针对你之前薄弱的语法点，进行全新场景的应用挑战。以下是你的挑战任务：

1: **薄弱语法点**：**${typeName}**

2: **全新场景翻译任务**：
👉 **"${cleanScenario}"**
(提示：请用英文翻译以上中文句子)

3: **下一步行动**：
请在输入框中输入你的英文翻译并发送，检验你是否已经完全攻克了该语法点！`
        } else {
          const highlightedOrig = highlightProblematicParts(orig, corrected)
          const skeleton = getGrammarSkeleton(targetErrorToReview.error_type || 'expression-chinglish', corrected)
          // 第三道（最后一次复习，mastery ≥ 2）：任何提示都不给，裸考验证
          const isFinalChallenge = (targetErrorToReview.mastery_level ?? 0) >= 2
          localAiResponse = isFinalChallenge
            ? `最后的验证挑战：请用正确的英文改写下面这句错句。这次没有任何提示，凭你的真实水平完成。

👉 **"${orig}"**`
            : `你好！让我们开始今天的温习挑战。以下是为你整理的错题分析与改写目标：

1: **薄弱语法点**：**${typeName}**

2: **原句病因高亮**：
👉 **"${highlightedOrig}"**
(提示：下划线加粗的单词是原句中不地道、需要你重点修改或替换的部分)

3: **正确句子的语法结构公式**：
${skeleton}

4: **下一步行动**：
请结合上面的高亮词汇与语法结构公式，在对话框中用正确的英文重新改写这句错句吧！`
        }
        isLocalReviewResponse = true
      } else if (targetErrorStage === 0) {
        const clean = (s: string) => {
          let normalized = s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
          normalized = normalized.replace(/\(.*?\)/g, '')
          normalized = normalized.replace(/[\u4e00-\u9fa5]+/g, '')
          normalized = normalized.replace(/\bcoffee\s+shop\b/g, 'cafe')
          normalized = normalized.replace(/\bcell\s+phone\b/g, 'phone')
          normalized = normalized.replace(/\bmobile\s+phone\b/g, 'phone')
          normalized = normalized.replace(/\bturn\s+on\b/g, 'turnon')
          normalized = normalized.replace(/\bswitch\s+on\b/g, 'turnon')
          normalized = normalized.replace(/\bturn\s+off\b/g, 'turnoff')
          normalized = normalized.replace(/\bswitch\s+off\b/g, 'turnoff')
          
          const synonymMap: Record<string, string> = {
            'dont': 'do not',
            'doesnt': 'does not',
            'didnt': 'did not',
            'isnt': 'is not',
            'arent': 'are not',
            'wasnt': 'was not',
            'werent': 'were not',
            'hasnt': 'has not',
            'havent': 'have not',
            'hadnt': 'had not',
            'cant': 'cannot',
            'wont': 'will not',
            'wouldnt': 'would not',
            'shouldnt': 'should not',
            'couldnt': 'could not',
            'im': 'i am',
            'youre': 'you are',
            'theyre': 'they are',
            'love': 'like',
            'enjoy': 'like',
            'study': 'learn',
            'studying': 'learn',
            'learning': 'learn',
            'film': 'movie',
            'issue': 'problem',
            'question': 'problem',
            'intelligent': 'smart',
            'clever': 'smart',
            'wonderful': 'great',
            'excellent': 'great',
            'good': 'great',
            'large': 'big',
            'mobile': 'phone',
            'cellphone': 'phone',
            'commit': 'make',
            'switchon': 'turnon',
            'switchoff': 'turnoff'
          };
          
          return normalized.replace(/'/g, '').replace(/[^a-z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean).map(w => synonymMap[w] || w)
        }
        const wordsAttempt = clean(userMessage)
        const wordsCorrect = clean(corrected)
        const setAttempt = new Set(wordsAttempt)
        const setCorrect = new Set(wordsCorrect)
        let intersection = 0;
        for (const w of setAttempt) {
          if (setCorrect.has(w)) intersection++;
        }
        const union = new Set([...wordsAttempt, ...wordsCorrect]).size;
        let Jaccard = union === 0 ? 0 : (intersection / union);
        
        // 精确匹配放行锁：用户去掉标点/大小写后与参考答案一致，直接 100% 通过
        const userNormRaw = userMessage.toLowerCase().replace(/[^a-z0-9]/g, '').trim()
        const correctNormRaw = corrected.toLowerCase().replace(/[^a-z0-9]/g, '').trim()
        if (userNormRaw && correctNormRaw && (userNormRaw === correctNormRaw || wordsAttempt.join(' ') === wordsCorrect.join(' '))) {
          Jaccard = 1.0;
        }

        // 拼写严格度检测：如果用户打错了单词，严禁放行！
        const isStage0SpellingAccurate = checkWordSpellingAccuracy(wordsAttempt, wordsCorrect);
        if (!isStage0SpellingAccurate && Jaccard < 0.98) {
          console.log('[Stage 0 Eval] Spelling check failed! Blocking pass.', { wordsAttempt, wordsCorrect });
          Jaccard = 0.5;
        }

        // 词序防颠倒检测：如果词序严重颠倒错乱，降低得分为 0.5 阻止过关！
        const isStage0WordOrderAligned = checkWordOrderAlignment(wordsAttempt, wordsCorrect);
        if (!isStage0WordOrderAligned && Jaccard < 0.98) {
          console.log('[Stage 0 Eval] Word order check failed! Blocking pass.', { wordsAttempt, wordsCorrect });
          Jaccard = 0.5;
        }

        console.log('[Local Review Eval Stage 0]', { Jaccard, wordsAttempt, wordsCorrect, isStage0SpellingAccurate })

        // 备选正确表达放行：用户答案没有语法错误且与原句不同，即使与参考答案用词不同也通过
        if (Jaccard < 0.8) {
          const userDiag = diagnoseEnglishResponse(userMessage, [])
          const hasNoErrors = !userDiag || userDiag.errorsInResponse.length === 0
          const wordsOriginal = clean(orig)
          const setOriginal = new Set(wordsOriginal)
          let origIntersection = 0
          for (const w of setAttempt) { if (setOriginal.has(w)) origIntersection++ }
          const origUnion = new Set([...wordsAttempt, ...wordsOriginal]).size
          const origJaccard = origUnion === 0 ? 0 : (origIntersection / origUnion)
          const substantiallyChanged = origJaccard < 0.7

          if (hasNoErrors && substantiallyChanged && isStage0SpellingAccurate) {
            console.log('[Local Review Eval Stage 0] Alternative correct answer accepted:', { userMessage, Jaccard, origJaccard })
            Jaccard = 0.85
          }
        }

        // 本地语义容错：允许缩写、短语搭配和词形变化，不增加新的外部数据传输。
        if (evaluateReviewAnswer(userMessage, [corrected]).passed) {
          Jaccard = Math.max(Jaccard, 0.82)
        }
        
        if (Jaccard >= 0.8) {
          isStage0Passed = true
          isResolved = true
          
          let challengeCn = ''
          let challengeEn = ''
          let isDynamicChallenge = false

          // 优先尝试大模型实时动态定制全新场景考题（100% 动态千人千面，零重复死题）
          // Review mode stays deterministic and offline by default. Dynamic
          // challenge generation is opt-in so a slow provider cannot block
          // the user's first review response.
          if (process.env.LEARNINY_REVIEW_DYNAMIC_CHALLENGE === 'true') {
            try {
              const provider = getCachedProvider()
            const dynamicPrompt = `你是一位英语教育专家。用户刚刚纠正了错句：“${orig}” -> 正确表达：“${corrected}”（薄弱点：${typeName}）。
请为用户实时出一条100%全新的【第二关场景翻译挑战考题】。
要求：
1. 考察语法点：${typeName}。题材需与原句的场景语境（如生活/社交/出行/娱乐）强相关。
2. 格式严格限制为单行：中文翻译句子 | 标准英文答案 (例如：我昨天在影院看了一场精彩的电影。 | I watched a great movie at the cinema yesterday)
3. 难度适中，句式地道，只输出这行文本，不要包含额外解释。`

            const aiRes = await provider.chat({
              systemPrompt: 'You generate high quality dynamic language coaching translation challenges in strict format.',
              messages: [{ role: 'user', content: dynamicPrompt }],
              temperature: 0.7
            })

            const aiText = (aiRes.content || '').trim()
            if (aiText.includes('|')) {
              const parts = aiText.split('|')
              const rawCn = parts[0].trim().replace(/^【.*?】\s*/, '').replace(/^[“”"'\s]+|[“”"'\s]+$/g, '')
              const rawEn = parts[1].trim()
              if (rawCn && rawEn) {
                challengeCn = `【新场景挑战】请用英文翻译以下句子：“${rawCn}”`
                challengeEn = rawEn
                isDynamicChallenge = true
              }
            }
            } catch (e) {
              console.error('[AI Dynamic Scenario Generation Failed, fallback to match]:', e)
            }
          }

          // 兜底退回本地主题匹配算法（防线 2：排除已用过的题目）
          let localFallbackCn = ''
          if (!challengeCn || !challengeEn) {
            const errKey = targetErrorToReview.error_type || 'expression-chinglish'
            const challenges = LOCAL_TRANSLATION_CHALLENGES[errKey] || LOCAL_TRANSLATION_CHALLENGES['expression-chinglish']
            const challenge = pickUnusedChallenge(corrected || orig, challenges, targetErrorToReview.used_challenges || [], targetErrorToReview.id).challenge
            localFallbackCn = challenge.cn
            challengeCn = `【新场景挑战】请用英文翻译以下句子：“${challenge.cn}”`
            challengeEn = challenge.en
          }
          
          // 更新数据库，将错句推进到第二关，存储挑战题目与对应的正确翻译。
          // review_checkpoint 是新状态来源；error_pattern 后缀暂时保留给旧版本兼容。
          const basePattern = (targetErrorToReview.error_pattern || '').replace(/:stage-1$/, '')
          const newPattern = `${basePattern}:stage-1`
          const reviewScenarioWithAnswer = `${challengeCn} | ${challengeEn}`
          const reviewChallenge = createReviewChallenge(
            challengeCn.replace(/^【新场景挑战】请用英文翻译以下句子：[“"]?/, '').replace(/[”"]?$/, '').trim(),
            [challengeEn],
            isDynamicChallenge ? 'dynamic' : 'local'
          )
          createdReviewScenario = reviewScenarioWithAnswer
          createdReviewChallenge = reviewChallenge
            await safeUpdateErrorRecord(supabase, targetErrorToReview.id, effectiveUserId, {
            error_pattern: newPattern,
            review_checkpoint: 'transfer',
            review_scenario: reviewScenarioWithAnswer,
            review_challenge: reviewChallenge,
            used_challenges: [...(targetErrorToReview.used_challenges || []), localFallbackCn].filter(Boolean),
          })

          const cleanedChallengeCn = challengeCn
            .replace(/^【新场景挑战】\s*/, '')
            .replace(/^请用英文翻译以下句子[:：]?\s*/, '')
            .replace(/^[“”"'\s]+|[“”"'\s]+$/g, '')
            .trim()

          const whyReason0 = getWhyExplanation(targetErrorToReview.error_type || 'expression-chinglish', corrected || orig)

          localAiResponse = `Great job! You got it right!

🌟 **地道表达参考**：
"${corrected}"

💡 **语法原理**：
${whyReason0}

Great progress! Feel free to keep chatting.`
          isLocalReviewResponse = true
        } else {
          localAiResponse = generateStepByStepCritique(userMessage, corrected, targetErrorToReview.error_type || 'expression-chinglish', orig, typeName, false)
          isLocalReviewResponse = true
        }
      } else if (targetErrorStage === 1) {
        const clean = (s: string) => {
          let normalized = s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
          normalized = normalized.replace(/\(.*?\)/g, '')
          normalized = normalized.replace(/[\u4e00-\u9fa5]+/g, '')
          normalized = normalized.replace(/\bcoffee\s+shop\b/g, 'cafe')
          normalized = normalized.replace(/\bcell\s+phone\b/g, 'phone')
          normalized = normalized.replace(/\bmobile\s+phone\b/g, 'phone')
          normalized = normalized.replace(/\bturn\s+on\b/g, 'turnon')
          normalized = normalized.replace(/\bswitch\s+on\b/g, 'turnon')
          normalized = normalized.replace(/\bturn\s+off\b/g, 'turnoff')
          normalized = normalized.replace(/\bswitch\s+off\b/g, 'turnoff')
          
          const synonymMap: Record<string, string> = {
            'dont': 'do not',
            'doesnt': 'does not',
            'didnt': 'did not',
            'isnt': 'is not',
            'arent': 'are not',
            'wasnt': 'was not',
            'werent': 'were not',
            'hasnt': 'has not',
            'havent': 'have not',
            'hadnt': 'had not',
            'cant': 'cannot',
            'wont': 'will not',
            'wouldnt': 'would not',
            'shouldnt': 'should not',
            'couldnt': 'could not',
            'im': 'i am',
            'youre': 'you are',
            'theyre': 'they are',
            'love': 'like',
            'enjoy': 'like',
            'study': 'learn',
            'studying': 'learn',
            'learning': 'learn',
            'film': 'movie',
            'issue': 'problem',
            'question': 'problem',
            'intelligent': 'smart',
            'clever': 'smart',
            'wonderful': 'great',
            'excellent': 'great',
            'good': 'great',
            'large': 'big',
            'mobile': 'phone',
            'cellphone': 'phone',
            'commit': 'make',
            'switchon': 'turnon',
            'switchoff': 'turnoff'
          };
          
          return normalized.replace(/'/g, '').replace(/[^a-z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean).map(w => synonymMap[w] || w)
        }
        const wordsAttempt = clean(userMessage)

        // Stage 1 评估：从 review_scenario 中提取挑战的正确答案（格式："中文场景 | English answer"）
        const errKey = targetErrorToReview.error_type || 'expression-chinglish'
        const challenges = LOCAL_TRANSLATION_CHALLENGES[errKey] || LOCAL_TRANSLATION_CHALLENGES['expression-chinglish']
        const matched = findBestMatchingChallenge(corrected || orig, challenges, [], targetErrorToReview.id)

        const reviewChallengeData = getReviewChallenge(targetErrorToReview)
        const challengeAnswer = reviewChallengeData?.reference_answers[0] || matched.en
        const correctOptions = reviewChallengeData?.reference_answers.length
          ? [...reviewChallengeData.reference_answers]
          : [challengeAnswer]
        if (matched.alternatives) {
          correctOptions.push(...matched.alternatives)
        }

        let maxJaccard = 0
        let bestOption = challengeAnswer

        for (const option of correctOptions) {
          const wordsCorrect = clean(option)
          const setAttempt = new Set(wordsAttempt)
          const setCorrect = new Set(wordsCorrect)
          let intersection = 0
          for (const w of setAttempt) {
            if (setCorrect.has(w)) intersection++
          }
          const union = new Set([...wordsAttempt, ...wordsCorrect]).size
          let Jaccard = union === 0 ? 0 : (intersection / union)
          
          // 精确匹配放行锁：用户去掉标点/大小写后与挑战答案一致，直接 100% 通过
          const userNormRaw = userMessage.toLowerCase().replace(/[^a-z0-9]/g, '').trim()
          const optionNormRaw = option.toLowerCase().replace(/[^a-z0-9]/g, '').trim()
          if (userNormRaw && optionNormRaw && (userNormRaw === optionNormRaw || wordsAttempt.join(' ') === wordsCorrect.join(' '))) {
            Jaccard = 1.0;
          }

          // 拼写严密性核查：检测是否有拼错打错的单词
          const isStage1SpellingAccurate = checkWordSpellingAccuracy(wordsAttempt, wordsCorrect)
          if (!isStage1SpellingAccurate && Jaccard < 0.98) {
            console.log('[Stage 1 Eval] Spelling check failed for option!', { wordsAttempt, wordsCorrect })
            Jaccard = 0.5;
          }

          if (Jaccard > maxJaccard) {
            maxJaccard = Jaccard
            bestOption = option
          }
        }

        const localReviewEvaluation = evaluateReviewAnswer(userMessage, correctOptions)
        if (localReviewEvaluation.passed && maxJaccard < 0.8) {
          bestOption = localReviewEvaluation.bestAnswer || bestOption
        }
        const reviewAnswerAccepted = maxJaccard >= 0.8 || localReviewEvaluation.passed

        console.log('[Local Review Eval Stage 1]', { maxJaccard, localScore: localReviewEvaluation.score, reviewAnswerAccepted, bestOption, correctOptions, wordsAttempt })
        
        if (reviewAnswerAccepted) {
          // 第二关通过：提升掌握度，计算 1天、3天、7天 间隔复习时间
          const currentMastery = typeof targetErrorToReview.mastery_level === 'number' ? targetErrorToReview.mastery_level : 0
          const newMastery = currentMastery + 1
          const isFullyMastered = newMastery >= 3
          const daysToNextReview = nextReviewIntervalDays(newMastery)

          const nextReviewAt = new Date(Date.now() + daysToNextReview * 24 * 60 * 60 * 1000).toISOString()
          const updates: any = {
            mastery_level: newMastery,
            next_review_at: nextReviewAt,
            last_reviewed_at: new Date().toISOString(),
            noted_by_user: isFullyMastered,
            review_checkpoint: checkpointAfterSuccessfulReview(newMastery),
            review_goal_sync_pending: false,
          }

          if (!isFullyMastered) {
            // 本轮已经完成；下一次到期时从第一关重新开始。
            const basePattern = (targetErrorToReview.error_pattern || '').replace(/:stage-1$/, '')
            updates.error_pattern = basePattern
            updates.review_challenge = null
          }

          const { error: updateErr } = await safeUpdateErrorRecord(supabase, targetErrorToReview.id, effectiveUserId, updates)
          if (updateErr) {
            console.error('[Error Records Update Failed]:', updateErr)
            throw new Error(`Database update failed: ${updateErr.message}`)
          }

          if (!targetErrorToReview._payloadOnly) {
            const reviewNodeId = await resolveReviewSourceNodeId(
              supabase,
              targetErrorToReview,
              effectiveUserId,
            )
            if (reviewNodeId) {
              try {
                const progress = await recordCompletedReview(supabase, {
                  userId: effectiveUserId,
                  nodeId: reviewNodeId,
                })
                console.log('[Review → Goal] completed review recorded:', progress)
              } catch (goalError) {
                // 错题复习已经成功，不要因为目标桥接失败把用户卡在本轮。
                // 先返回完成结果并保留可观测日志，避免出现“后台已更新、前端却报错”的假失败。
                goalSyncPending = true
                console.error('[Review → Goal] review completed but goal progress sync failed:', goalError)
                await markReviewGoalSyncPending(supabase, targetErrorToReview.id, effectiveUserId)
              }
            } else {
              goalSyncPending = true
              console.warn('[Review → Goal] source session has no knowledge node; goal progress was not advanced')
              await markReviewGoalSyncPending(supabase, targetErrorToReview.id, effectiveUserId)
            }
          }
          isResolved = true
          
          const whyReason1 = getWhyExplanation(targetErrorToReview.error_type || 'expression-chinglish', bestOption || corrected)

          const masteryStatusText = isFullyMastered
            ? '恭喜！你已连续通过 1天、3天、7天 三重间隔复习验证，该语法薄弱点已彻底攻克并消除归档！'
            : `答对啦！掌握度提升至 ${newMastery}/3 级！将在 ${daysToNextReview} 天后在全新语境下为你推送下一次间隔复习。`

          localAiResponse = `Awesome job! That was very natural.

🌟 **地道英文参考**：
"${bestOption}"

💡 **语法原理**：
${whyReason1}

✨ ${masteryStatusText}`
          isLocalReviewResponse = true
        } else {
          // Stage 1 失败时：用 challengeAnswer（挑战答案）而不是 corrected（原始纠错句）做对比
          // 重置/降低掌握度，并确保其留在当前复习任务中
          const currentMastery = typeof targetErrorToReview.mastery_level === 'number' ? targetErrorToReview.mastery_level : 0
          const demotedMastery = Math.max(0, currentMastery - 1)
          await safeUpdateErrorRecord(supabase, targetErrorToReview.id, effectiveUserId, {
            mastery_level: demotedMastery,
            next_review_at: new Date().toISOString(),
            review_checkpoint: 'transfer',
            review_goal_sync_pending: false,
          })

          const cnScenarioForError = reviewChallengeData?.prompt_cn || '请用正确表达回答'
          localAiResponse = generateStepByStepCritique(userMessage, challengeAnswer, targetErrorToReview.error_type || 'expression-chinglish', cnScenarioForError, typeName, true)
          isLocalReviewResponse = true
        }
      }
    }

    let aiResponse = ''
    if (isLocalReviewResponse) {
      aiResponse = localAiResponse
    } else {
      // --- 6. 调用 AI ---
      const provider = getCachedProvider()
      let dynamicTemperature = 0.7
      if (activeIsAssessment) {
        dynamicTemperature = 0.2
      } else if (isReviewMode) {
        dynamicTemperature = 0.3
      } else if (expertType === 'greeting' || expertType === 'lite_chat') {
        dynamicTemperature = 0.95
      }

      try {
        const response = await provider.chat({
          systemPrompt: finalSystemPromptWithContext,
          messages: [
            ...sessionHistory.slice(-6).map(m => ({
              role: m.role as 'user' | 'assistant',
              content: m.content,
            })),
            { role: 'user', content: finalUserContent },
          ],
          imageUrls,
          maxTokens: 800,
          temperature: dynamicTemperature,
        })
        const providerContent = response.content?.trim() || ''
        if (providerContent) {
          aiResponse = providerContent
        } else {
          throw new AIProviderError(
            'The configured AI provider returned an empty response.',
            provider.name,
            502,
            true,
          )
        }
        // 成功调用 DeepSeek API 后，递增当日用量
        if (providerContent) {
          await incrementUsage(effectiveUserId)
        }
      } catch (chatApiErr: any) {
        if (process.env.ALLOW_MOCK_AI === 'true' && provider.name !== 'mock') {
          console.warn('[AI Chat API] Real provider failed; ALLOW_MOCK_AI=true so explicit test fallback is active.', chatApiErr)
          const fallbackRes = await mockAdapter.chat({
            systemPrompt: finalSystemPromptWithContext,
            messages: [{ role: 'user', content: finalUserContent }],
          })
          aiResponse = fallbackRes.content
        } else {
          throw chatApiErr
        }
      }
    }

    // --- 7. 解析回复与挑战任务 ---
    let finalAiResponse = aiResponse
    let challengeInstruction = ''
    let isTask = false
    let taskId = ''
    let resolvedText: string | undefined = undefined
    let masteredWeakness: string | undefined = undefined

    let showLangSelector = false
    let cleanedAiResponse = aiResponse
    let extractedCorrectedText: string | null = null
    let extractedHintText: string | null = null
    let extractedScenarioText: string | null = null

    if (isEnglish) {
      const correctedMatch = cleanedAiResponse.match(/\[CORRECTED:\s*([\s\S]*?)\]/i)
      if (correctedMatch) {
        extractedCorrectedText = correctedMatch[1].trim()
        cleanedAiResponse = cleanedAiResponse.replace(/\[CORRECTED:\s*[\s\S]*?\]/gi, '').trim()
      }
      const hintMatch = cleanedAiResponse.match(/\[HINT:\s*([\s\S]*?)\]/i)
      if (hintMatch) {
        extractedHintText = hintMatch[1].trim()
        cleanedAiResponse = cleanedAiResponse.replace(/\[HINT:\s*[\s\S]*?\]/gi, '').trim()
      }
      const scenarioMatch = cleanedAiResponse.match(/\[SCENARIO:\s*([\s\S]*?)\]/i)
      if (scenarioMatch) {
        extractedScenarioText = scenarioMatch[1].trim()
        cleanedAiResponse = cleanedAiResponse.replace(/\[SCENARIO:\s*[\s\S]*?\]/gi, '').trim()
      }

      // Extract MEMORY tag and merge it with deterministic server-side memory facts.
      const memoryMatch = cleanedAiResponse.match(/\[MEMORY:\s*([\s\S]*?)\]/i)
      let llmMemoryFacts: Record<string, string> = {}
      if (memoryMatch) {
        const extractedMemoryText = memoryMatch[1].trim()
        cleanedAiResponse = cleanedAiResponse.replace(/\[MEMORY:\s*[\s\S]*?\]/gi, '').trim()
        llmMemoryFacts = parseLlmMemoryJson(extractedMemoryText)
        if (Object.keys(llmMemoryFacts).length === 0) {
          console.warn('Ignored empty or invalid MEMORY json block')
        }
      }

      const deterministicMemoryFacts = !isInitSignal && !isReviewMode
        ? extractDeterministicMemory(processedUserMessage)
        : {}
      const hasMemoryUpdate = Object.keys(llmMemoryFacts).length > 0 || Object.keys(deterministicMemoryFacts).length > 0

      if (sessionUserId && hasMemoryUpdate) {
        try {
          const now = Date.now()
          let newMemoryKv = mergeMemoryFacts(memoryKv, llmMemoryFacts, 'llm', now)
          newMemoryKv = mergeMemoryFacts(newMemoryKv, deterministicMemoryFacts, 'deterministic', now)

          const { error } = await supabase
            .from('english_learner_profiles')
            .upsert(
              { user_id: sessionUserId, learning_context_kv: newMemoryKv, updated_at: new Date().toISOString() },
              { onConflict: 'user_id' }
            )
          if (error) {
            console.error('Failed to update learner memory:', error)
          } else {
            memoryKv = newMemoryKv
            console.log('[learner memory updated]', Object.keys({ ...llmMemoryFacts, ...deterministicMemoryFacts }))
          }
        } catch (e) {
          console.warn('Failed to update learner memory:', e)
        }
      }
    }

    if (isEnglish && cleanedAiResponse.includes('[CHOOSE_LANG]')) {
      showLangSelector = true
      cleanedAiResponse = cleanedAiResponse.replace(/\[CHOOSE_LANG\]/gi, '').trim()
      finalAiResponse = cleanedAiResponse
    } else {
      finalAiResponse = cleanedAiResponse
    }

    if (isEnglish) {
      if (cleanedAiResponse.includes('[Normal Reply]') || cleanedAiResponse.includes('[Challenge Task]')) {
        const normalMatch = cleanedAiResponse.match(/\[Normal Reply\]([\s\S]*?)(?=\[Challenge Task\]|$)/i)
        const challengeMatch = cleanedAiResponse.match(/\[Challenge Task\]([\s\S]*?)$/i)
        
        const normalPart = normalMatch ? normalMatch[1].trim() : ''
        const challengePart = challengeMatch ? challengeMatch[1].trim() : ''
        
        if (challengePart) {
          isTask = true
          challengeInstruction = challengePart
          finalAiResponse = normalPart || cleanedAiResponse.replace(/\[Challenge Task\][\s\S]*$/i, '').replace(/\[Normal Reply\]/i, '').trim()
        } else {
          finalAiResponse = cleanedAiResponse.replace(/\[Normal Reply\]/i, '').trim()
        }
      } else {
        // 回退逻辑：如果 AI 没有遵循标记格式，但仍包含 challenge 特征词
        if ((cleanedAiResponse.includes("Here's a small challenge") || cleanedAiResponse.includes("challenge for you")) && !continueChatting) {
          isTask = true
          const parts = cleanedAiResponse.split(/Here's a small challenge for you:?/i)
          finalAiResponse = parts[0].trim()
          challengeInstruction = parts[1] ? parts[1].trim() : 'Please complete the challenge.'
        }
      }

      // 模型控制标签只做清理和观测，永远不能改变错题状态。
      const resolvedMatch = cleanedAiResponse.match(/\[RESOLVED(?::\s*([\s\S]*?))?\]/i) ||
                            cleanedAiResponse.match(/(?:^|\n|[\s.!?])RESOLVED:\s*([^\n.\]]+)/i) ||
                            cleanedAiResponse.match(/(?:^|\n|[\s.!?])RESOLVED\b/i)

      if (activeReviewTarget && targetErrorToReview && replayProgressPlan?.accepted) {
        const completion = await completeReviewReplay(
          supabase,
          targetErrorToReview,
          effectiveUserId,
          replayProgressPlan,
        )
        goalSyncPending = goalSyncPending || completion.goalSyncPending
        reviewGrowthEvidence = completion.evidence
        isResolved = true
        resolvedText = targetErrorToReview.original_text
      }

      if (resolvedMatch) {
        console.warn('[Model control tag ignored] Mastery is owned by deterministic review evidence.')
      }
      finalAiResponse = finalAiResponse
        .replace(/\[RESOLVED(?::\s*[\s\S]*?)?\]/gi, '')
        .replace(/(?:^|\n|[\s.!?])RESOLVED:\s*[^\n.\]]+/gi, '')
        .replace(/(?:^|\n|[\s.!?])RESOLVED\b/gi, '')
        .trim()


      
      // 检查 AI 是否判定攻克了某个语法弱点（针对训练模式）
      if (isPracticeMode) {
        const masteredMatch = cleanedAiResponse.match(/\[MASTERED:\s*([^\]]+)\]/i)
        if (masteredMatch) {
          masteredWeakness = masteredMatch[1].trim()
          const matchedItem = weaknessProfileItems.find(w =>
            w.friendlyName === masteredWeakness || w.errorType === masteredWeakness
          )
          if (matchedItem) {
            matchedItem.mastered = true
          }
          finalAiResponse = finalAiResponse.replace(/\[MASTERED:\s*[^\]]+\]/gi, '').trim()
        }
      }

      // 如果触发了挑战，并且用户没有选择继续自由聊天，我们将该挑战持久化到 practice_tasks 数据库中
      if (isTask && challengeInstruction) {
        taskId = uuidv4()
        await supabase.from('practice_tasks').insert({
          id: taskId,
          session_id: sessionId,
          task_type: 'reshoot',
          instruction: challengeInstruction,
          status: 'pending',
        })
      }
    } else {
      isTask = aiResponse.includes('我想请你再拍') || aiResponse.includes('拍摄任务')
      if (isTask) {
        challengeInstruction = aiResponse
      }
    }

    if (suppressExplicitCorrections) {
      finalAiResponse = keepOnlyLastQuestion(finalAiResponse)
    }

    // --- 8. 记录 AI 消息 ---
    await supabase.from('messages').insert({
      session_id: sessionId,
      role: 'assistant',
      // 对于英语，我们将消息保存为 'question' (普通对话气泡)，避免在对话历史中渲染成任务卡片
      message_type: isTask && !isEnglish ? 'task' : 'question',
      content: finalAiResponse,
      round_number: round,
      metadata: {
        scaffoldLevel: regulation.newScaffoldLevel,
        emotionalState: diagResult.emotionalState,
        resolvedReviewTargetId: reviewGrowthEvidence?.targetId,
        reviewEvidence: reviewGrowthEvidence || undefined,
      },
    })

    // Define greeting/single-word filter to avoid inserting greetings/1-word entries into error_records
    const userWords = userMessage.trim().split(/\s+/).filter((w: string) => w.length > 0);
    const lowercaseUserMsg = userMessage.trim().toLowerCase();
    const commonGreetings = ['hi', 'hello', 'hey', 'hallo', 'yes', 'ok', 'no', 'thanks', 'thank you', 'bye', 'goodbye', '[init_free_conversation]', 'i am ready to review.'];
    const isSingleWordOrGreeting = userWords.length <= 1 || commonGreetings.includes(lowercaseUserMsg);
    const firstDetectedError = englishDiag?.errorsInResponse?.[0] ?? null
    const fallbackCorrectedText = firstDetectedError
      ? (
          computeTargetFix({ ...firstDetectedError, originalText: userMessage }) ||
          computeTargetFix(firstDetectedError)
        )
      : null
    const normalizedCorrectedText = selectUsableCorrection(
      userMessage,
      extractedCorrectedText,
      fallbackCorrectedText,
    )
    const hasValidatedErrorEvidence = Boolean(
      !isReviewMode &&
      !isSingleWordOrGreeting &&
      !suppressExplicitCorrections &&
      normalizedCorrectedText &&
      isEligibleLearningEvidence(userMessage, normalizedCorrectedText)
    )

    // --- 8.5 记录英语错误（带有提取到的 corrected_text） ---
    if (isEnglish && hasValidatedErrorEvidence && englishDiag && englishDiag.errorsInResponse.length > 0) {
      try {
        const errorInserts = englishDiag.errorsInResponse.map(e => {
          const cleanText = e.originalText.replace(/^\.\.\.|\.\.\.$/g, '').trim() || userMessage
          
          const errChallenges = LOCAL_TRANSLATION_CHALLENGES[e.errorType] || LOCAL_TRANSLATION_CHALLENGES['expression-chinglish']
          const matchedChallenge = findBestMatchingChallenge(normalizedCorrectedText || userMessage, errChallenges, [], userMessage)
          const scenarioText = (extractedScenarioText && extractedScenarioText.includes('|'))
            ? `【新场景挑战】请用英文翻译以下句子：“${extractedScenarioText.split('|')[0].trim()}” | ${extractedScenarioText.split('|')[1].trim()}`
            : `【新场景挑战】请用英文翻译以下句子：“${matchedChallenge.cn}” | ${matchedChallenge.en}`

          return {
            user_id: effectiveUserId,
            session_id: sessionId,
            original_text: userMessage,
            corrected_text: normalizedCorrectedText || cleanText,
            error_type: e.errorType,
            error_pattern: e.errorType,
            severity: e.severity,
            explanation: `"${userMessage}" 还有一种更自然的表达："${normalizedCorrectedText || cleanText}"。系统会把它放回后续真实场景里，帮助你逐渐形成直觉。`,
            review_scenario: scenarioText,
            review_challenge: parseLegacyReviewScenario(scenarioText),
            review_checkpoint: 'correction',
            review_goal_sync_pending: false,
          }
        })
        const { error: insertErr } = await safeInsertErrorRecords(supabase, errorInserts)
        if (insertErr) {
          console.error('[Error Records Insertion Failed]:', insertErr)
        }
      } catch (dbErr) {
        console.error('[Error Records Insertion Failed]:', dbErr)
      }
    } else if (isEnglish && hasValidatedErrorEvidence && normalizedCorrectedText) {
      // LLM detected an error (via [CORRECTED:] tag) that regex engine missed
      try {
        const errChallenges = LOCAL_TRANSLATION_CHALLENGES['expression-chinglish']
        const matchedChallenge = findBestMatchingChallenge(normalizedCorrectedText, errChallenges, [], userMessage)
        const scenarioText = (extractedScenarioText && extractedScenarioText.includes('|'))
          ? `【新场景挑战】请用英文翻译以下句子：“${extractedScenarioText.split('|')[0].trim()}” | ${extractedScenarioText.split('|')[1].trim()}`
          : `【新场景挑战】请用英文翻译以下句子：“${matchedChallenge.cn}” | ${matchedChallenge.en}`

        const { error: insertErr } = await safeInsertErrorRecord(supabase, {
          user_id: effectiveUserId,
          session_id: sessionId,
          original_text: userMessage,
          corrected_text: normalizedCorrectedText,
          error_type: 'expression-chinglish',
          error_pattern: 'expression-chinglish',
          severity: 'moderate',
          explanation: `"${userMessage}" 还有一种更自然的表达："${normalizedCorrectedText}"。把它放回真实对话里多用几次，会更容易成为直觉。`,
          review_scenario: scenarioText,
          review_challenge: parseLegacyReviewScenario(scenarioText),
          review_checkpoint: 'correction',
          review_goal_sync_pending: false,
        })
        if (insertErr) {
          console.error('[Error Records LLM Fallback Failed]:', insertErr)
        }
      } catch (dbErr) {
        console.error('[Error Records LLM Fallback Failed]:', dbErr)
      }
    }

    // --- 8.5.5 门控分流下的后台异步诊断智能体 (Async Critic for Greeting / Lite Chat) ---
    if (!isReviewMode && !isSingleWordOrGreeting && isEnglish && (expertType === 'greeting' || expertType === 'lite_chat')) {
      if (sessionUserId && !sessionUserId.startsWith('anon_')) {
        runBackgroundGrammarCheck(supabase, sessionUserId, sessionId, processedUserMessage);
      }
    }

    // --- 8.6 为错误创建星图发现记录（点亮星座节点） ---
    const hadError = isEnglish && hasValidatedErrorEvidence
    if (hadError && activeNodeId) {
      try {
        const errorType = englishDiag?.errorsInResponse?.[0]?.errorType || 'expression-chinglish'
        await supabase.from('discoveries').insert({
          id: uuidv4(),
          session_id: sessionId,
          user_id: effectiveUserId,
          title: `发现表达成长点：${getFriendlyErrorName(errorType)}`,
          summary: `你在"${activeNodeId}"的练习中留下了一个值得继续内化的${getFriendlyErrorName(errorType)}表达。它已进入「表达足迹」，后续会在真实对话中自然重现。`,
          tags: [errorType, activeNodeId],
          source_round: round || 1,
          knowledge_node_id: activeNodeId,
        })
      } catch (dbErr) {
        console.error('[Discovery Creation Failed]:', dbErr)
      }
    }

    // --- 9. 更新会话状态 ---
    await supabase
      .from('learning_sessions')
      .update({
        status: 'in_progress',
        current_round: round,
        question_count_in_round: questionIndex || 1,
        current_knowledge_node_id: activeNodeId,
      })
      .eq('id', sessionId)

    // --- 10. 返回 ---
    // 优先使用 AI 的 [CORRECTED:] 标签（LLM 比规则引擎更准确）
    // --- 模式追踪：彩蛋 / 复发标记 / 记忆回放（对话中零打扰，彩蛋以独立气泡呈现）---
    let celebration: { type: 'progress'; errorType: string; examples: string[] } | { type: 'memory'; key: string; value: string } | undefined = undefined
    if (isEnglish && !isInitSignal && englishDiag && !isReviewMode && sessionUserId) {
      try {
        const errorsThisTurn = (englishDiag as any).errorsInResponse || []
        const { data: errRows, error: errError } = await supabase
          .from('error_records')
          .select('id, error_type, original_text, created_at, session_id, celebrated_at, regressed_at')
          .eq('user_id', sessionUserId)
          .order('created_at', { ascending: false })
          .limit(200)
        if (errError) console.warn('[Celebration] errRows query error:', errError.message)
        const mapped = (errRows || []).map((r: any) => ({
          id: r.id,
          sessionId: r.session_id,
          errorType: r.error_type,
          originalText: r.original_text,
          createdAt: r.created_at,
          celebratedAt: r.celebrated_at,
          regressedAt: r.regressed_at,
        }))

        if (errorsThisTurn.length > 0) {
          // 负向：旧习惯复发 → 只标记，对话中不提示，错题本独档展示
          const regression = detectRegression({ records: mapped, newlyErrorType: errorsThisTurn[0].errorType })
          if (regression) {
            await supabase.from('error_records').update({ regressed_at: new Date().toISOString() }).eq('id', regression.id)
          }
        } else {
          // 正向：进步彩蛋（高频错误连续未犯）
          const { data: recentSessions, error: recentError } = await supabase
            .from('learning_sessions')
            .select('id')
            .eq('user_id', sessionUserId)
            .order('started_at', { ascending: false })
            .limit(3)
          if (recentError) console.warn('[Celebration] recentSessions query error:', recentError.message)
          const candidate = findCelebrationCandidate({
            records: mapped,
            recentSessionIds: (recentSessions || []).map((s: any) => s.id),
          })
          if (candidate) {
            await supabase
              .from('error_records')
              .update({ celebrated_at: new Date().toISOString() })
              .eq('user_id', sessionUserId)
              .eq('error_type', candidate.errorType)
              .is('celebrated_at', null)
            celebration = { type: 'progress', errorType: candidate.errorType, examples: candidate.examples }
          } else {
            // 记忆回放：系统记忆里的用户事实，话题相关时提起
            const recall = pickMemoryRecall({ memoryKv: memoryKv as any, userMessage })
            if (recall) celebration = { type: 'memory', key: recall.key, value: recall.value }
          }
        }
      } catch (e) {
        console.warn('[Celebration detect failed]', e)
      }
    }

    return NextResponse.json({
      success: true,
      celebration,
      showLangSelector,
      isResolved,
      resolvedStage: isStage0Passed ? 1 : (isResolved ? 2 : undefined),
      newReviewScenario: isStage0Passed ? createdReviewScenario : undefined,
      newReviewChallenge: isStage0Passed ? createdReviewChallenge : undefined,
      goalSyncPending: goalSyncPending || undefined,
      weaknessProfile: weaknessProfileItems,
      targetErrorType: targetErrorTypeFriendly || undefined,
      userWeaknesses: userWeaknesses.length > 0 ? userWeaknesses : undefined,
      masteredWeakness,
      learningContract: effectiveLearningContract || undefined,
      confidenceWindow: isConfidenceWindow || undefined,
      reviewEvidence: reviewGrowthEvidence || undefined,
      // 前端纠错展示与数据库共用同一质量门禁；前三轮只自然重述，不显示纠错卡。
      detectedError: !suppressExplicitCorrections && hasValidatedErrorEvidence && normalizedCorrectedText ? {
        errorType: firstDetectedError?.errorType || 'expression-chinglish',
        correctedText: normalizedCorrectedText,
        hintText: extractedHintText || undefined,
      } : null,
      message: {
        content: finalAiResponse,
        role: 'assistant',
        type: isTask && !isEnglish ? 'task' : 'question',
      },
      diagnosis: {
        emotionalState: diagResult.emotionalState,
        knowledgeLevel: diagResult.knowledgeEstimate,
      },
      nextAction: isTask ? 'issue_task' : 'continue_chat',
      questionIndex: (questionIndex || 1) + 1,
      phase: isTask && !isEnglish ? 'reshoot_task' : phase || 'first_round',
      isAssessmentCompleted: activeIsAssessment && assistantMsgCount >= 4,
      resolvedText,
      resolvedTargetId: reviewGrowthEvidence?.targetId,
      reviewStage: isReviewMode 
        ? (isStage0Passed ? 1 : 2) 
        : (targetErrorStage + 1),
      challengeTask: isTask && isEnglish ? {
        id: taskId,
        instruction: challengeInstruction,
        type: 'reshoot',
      } : undefined,
    })
  } catch (error: any) {
    console.error('[Chat API] Error:', error)
    const status = error instanceof AIProviderError
      ? (error.statusCode && error.statusCode >= 500 ? error.statusCode : 502)
      : 500
    return NextResponse.json(
      { error: error.message || 'Chat failed' },
      { status }
    )
  }
}

// ============================================================
// Safe Database Helper Wrappers (Handles missing remote columns)
// ============================================================
const REVIEW_STATE_COLUMNS = ['mastery_level', 'next_review_at', 'last_reviewed_at', 'review_checkpoint', 'review_goal_sync_pending', 'used_challenges'] as const

function isSchemaColumnError(error: any): boolean {
  const message = String(error?.message || '').toLowerCase()
  return message.includes('column') || message.includes('schema cache')
}

function hasReviewStateMutation(updates: Record<string, unknown>): boolean {
  return REVIEW_STATE_COLUMNS.some(column => Object.prototype.hasOwnProperty.call(updates, column))
}

function createMissingReviewStateError(originalError: any) {
  const error = new Error(
    'Review state schema is missing. Apply the review state migrations before accepting review progress.'
  ) as any
  error.code = 'REVIEW_SCHEMA_MISSING'
  error.cause = originalError
  return error
}

async function safeInsertErrorRecord(supabase: any, record: any) {
  const { data, error } = await supabase
    .from('error_records')
    .insert(record)
    .select();
  
  if (error && (error.message.includes('column') || error.message.includes('schema cache'))) {
    console.warn('[Supabase] Column error during insert, retrying without explanation/review_scenario/review_challenge/mastery fields...');
    const { explanation, review_scenario, review_challenge, mastery_level, next_review_at, last_reviewed_at, review_checkpoint, review_goal_sync_pending, ...cleanRecord } = record;
    return await supabase
      .from('error_records')
      .insert(cleanRecord)
      .select();
  }
  return { data, error };
}

async function safeInsertErrorRecords(supabase: any, records: any[]) {
  const { data, error } = await supabase
    .from('error_records')
    .insert(records)
    .select();
  
  if (error && (error.message.includes('column') || error.message.includes('schema cache'))) {
    console.warn('[Supabase] Column error during batch insert, retrying without explanation/review_scenario/review_challenge/mastery fields...');
    const cleanRecords = records.map(r => {
      const { explanation, review_scenario, review_challenge, mastery_level, next_review_at, last_reviewed_at, review_checkpoint, review_goal_sync_pending, ...clean } = r;
      return clean;
    });
    return await supabase
      .from('error_records')
      .insert(cleanRecords)
      .select();
  }
  return { data, error };
}

async function safeUpdateErrorRecord(supabase: any, recordId: string, userId: string, updates: any) {
  const { data, error } = await supabase
    .from('error_records')
    .update(updates)
    .eq('id', recordId)
    .eq('user_id', userId)
    .select();
  
  if (error && isSchemaColumnError(error)) {
    // Mastery writes are the source of truth for spaced repetition. Do not
    // silently strip them and report a successful review when the schema is
    // behind the deployed code.
    if (hasReviewStateMutation(updates)) {
      console.error('[Supabase] Review state columns are missing; refusing to downgrade the update.', error)
      return { data: null, error: createMissingReviewStateError(error) }
    }

    console.warn('[Supabase] Column error during update, retrying without explanation/review_scenario/review_challenge/mastery fields...');
    const { explanation, review_scenario, review_challenge, mastery_level, next_review_at, last_reviewed_at, review_checkpoint, review_goal_sync_pending, ...cleanUpdates } = updates;
    return await supabase
      .from('error_records')
      .update(cleanUpdates)
      .eq('id', recordId)
      .eq('user_id', userId)
      .select();
  }
  return { data, error };
}

async function completeReviewReplay(
  supabase: any,
  errorRecord: any,
  userId: string,
  plan: ReviewProgressPlan,
) {
  if (!plan.accepted || !plan.evidence) {
    throw new Error('Review replay cannot be completed without accepted evidence')
  }

  const reviewedAt = new Date(plan.evidence.recordedAt)
  const existingContexts = Array.isArray(errorRecord.used_challenges)
    ? errorRecord.used_challenges.filter((item: unknown): item is string => typeof item === 'string')
    : []
  const nextContexts = plan.contextMarker && !existingContexts.includes(plan.contextMarker)
    ? [...existingContexts, plan.contextMarker]
    : existingContexts
  const updates: Record<string, unknown> = {
    mastery_level: plan.newMastery,
    next_review_at: plan.intervalDays > 0
      ? new Date(reviewedAt.getTime() + plan.intervalDays * 24 * 60 * 60 * 1000).toISOString()
      : null,
    last_reviewed_at: reviewedAt.toISOString(),
    noted_by_user: plan.isFullyMastered,
    review_checkpoint: plan.checkpoint,
    review_goal_sync_pending: false,
    used_challenges: nextContexts,
  }

  if (!plan.isFullyMastered) {
    updates.error_pattern = String(errorRecord.error_pattern || '').replace(/:stage-1$/, '')
    updates.review_challenge = null
  }

  const { error: updateError } = await safeUpdateErrorRecord(supabase, errorRecord.id, userId, updates)
  if (updateError) {
    throw new Error(`Database update failed: ${updateError.message}`)
  }

  let goalSyncPending = false
  const reviewNodeId = await resolveReviewSourceNodeId(supabase, errorRecord, userId)
  if (reviewNodeId) {
    try {
      await recordCompletedReview(supabase, { userId, nodeId: reviewNodeId })
    } catch (goalError) {
      goalSyncPending = true
      console.error('[Review Replay → Goal] review completed but goal progress sync failed:', goalError)
      await markReviewGoalSyncPending(supabase, errorRecord.id, userId)
    }
  } else {
    goalSyncPending = true
    console.warn('[Review Replay → Goal] source session has no knowledge node; goal progress was not advanced')
    await markReviewGoalSyncPending(supabase, errorRecord.id, userId)
  }

  return {
    newMastery: plan.newMastery,
    isFullyMastered: plan.isFullyMastered,
    intervalDays: plan.intervalDays,
    goalSyncPending,
    evidence: plan.evidence,
  }
}

async function selectErrorRecordById(supabase: any, recordId: string, userId: string) {
  const fullColumns = 'id, user_id, session_id, original_text, corrected_text, error_type, error_pattern, severity, noted_by_user, created_at, review_scenario, review_challenge, review_checkpoint, review_goal_sync_pending, mastery_level, next_review_at, last_reviewed_at, used_challenges'
  const fallbackColumns = 'id, user_id, session_id, original_text, corrected_text, error_type, error_pattern, severity, created_at'

  const full = await supabase
    .from('error_records')
    .select(fullColumns)
    .eq('id', recordId)
    .eq('user_id', userId)
    .maybeSingle()

  if (full.error && (full.error.message.includes('column') || full.error.message.includes('schema cache'))) {
    console.warn('[Supabase] Column error during error record select, retrying with base fields...')
    return await supabase
      .from('error_records')
      .select(fallbackColumns)
      .eq('id', recordId)
      .eq('user_id', userId)
      .maybeSingle()
  }

  return full
}

async function resolveReviewSourceNodeId(supabase: any, errorRecord: any, userId: string): Promise<string | null> {
  if (!errorRecord?.session_id) return null

  const { data, error } = await supabase
    .from('learning_sessions')
    .select('current_knowledge_node_id')
    .eq('id', errorRecord.session_id)
    .eq('user_id', userId)
    .maybeSingle()

  if (error) {
    console.warn('[Review → Goal] failed to resolve source session node:', error)
    return null
  }

  return data?.current_knowledge_node_id || null
}

async function markReviewGoalSyncPending(supabase: any, recordId: string, userId: string) {
  const { error } = await safeUpdateErrorRecord(supabase, recordId, userId, {
    review_goal_sync_pending: true,
  })
  if (error) {
    console.error('[Review → Goal] failed to persist pending sync flag:', error)
  }
}

async function syncPendingReviewGoal(supabase: any, errorRecord: any, userId: string) {
  const reviewNodeId = await resolveReviewSourceNodeId(supabase, errorRecord, userId)
  if (!reviewNodeId) {
    console.warn('[Review → Goal] pending sync still has no source knowledge node')
    return
  }

  try {
    const progress = await recordCompletedReview(supabase, {
      userId,
      nodeId: reviewNodeId,
    })
    const { error } = await safeUpdateErrorRecord(supabase, errorRecord.id, userId, {
      review_goal_sync_pending: false,
    })
    if (error) throw error
    errorRecord.review_goal_sync_pending = false
    console.log('[Review → Goal] pending review sync completed:', progress)
  } catch (error) {
    console.error('[Review → Goal] pending sync failed; keeping retry flag:', error)
  }
}

async function selectActiveErrorRecords(supabase: any, userId: string) {
  const fullColumns = 'id, original_text, corrected_text, error_type, error_pattern, severity, created_at, review_scenario, review_challenge, review_checkpoint, review_goal_sync_pending, mastery_level, next_review_at, last_reviewed_at, used_challenges'
  const fallbackColumns = 'id, original_text, corrected_text, error_type, error_pattern, severity, created_at'

  const full = await supabase
    .from('error_records')
    .select(fullColumns)
    .eq('user_id', userId)
    .eq('noted_by_user', false)

  if (full.error && (full.error.message.includes('column') || full.error.message.includes('schema cache'))) {
    console.warn('[Supabase] Column error during active errors select, retrying with base fields...')
    return await supabase
      .from('error_records')
      .select(fallbackColumns)
      .eq('user_id', userId)
      .eq('noted_by_user', false)
  }

  return full
}

// ============================================================
// Structured Coaching Context Builder
// 每轮注入到 user message 前面，供 ENGLISH_COACHING_OVERLAY 消费。
// 字段名与 overlay 中引用的动态字段一一对应。
// ============================================================
function buildCoachingContext(
  englishDiag: any,
  regulation: any,
  targetErrorToReview: any,
  sessionHistory: any[],
  userId: string,
  userContextPrompt?: string,
  userWeaknesses?: string[],
  userNickname?: string | null,
): string {
  const firstError = englishDiag?.errorsInResponse?.[0]
  const hasError = firstError && englishDiag.errorsInResponse.length > 0
  const emotional = englishDiag?.emotionalState || 'neutral'

  // correction_strategy
  let correctionStrategy: string | null = null
  if (hasError && emotional !== 'frustrated') {
    if (englishDiag.correctionType === 'metalinguistic_hint') correctionStrategy = 'metalinguistic_hint'
    else if (englishDiag.correctionType === 'clarification_request') correctionStrategy = 'clarification_request'
    else correctionStrategy = 'recast'
  }

  // zpd_gap
  let zpdGap = 'in_zone'
  const scaffoldLevel = regulation?.newScaffoldLevel ?? 1
  if (scaffoldLevel >= 3) zpdGap = 'hard'
  else if (scaffoldLevel === 0 && emotional === 'confident') zpdGap = 'easy'

  // context_summary – build from history weak areas
  let contextSummary: string | null = null
  if (targetErrorToReview) {
    contextSummary = `用户历史错句中存在"${getFriendlyErrorName(targetErrorToReview.error_type || '')}"相关的问题，原始句子："${targetErrorToReview.original_text}"`
  } else if (userContextPrompt && userContextPrompt.trim().length > 0 && userWeaknesses && userWeaknesses.length > 0) {
    contextSummary = `用户是老用户。其历史记录包含这些薄弱点：${userWeaknesses.join(', ')}。`
  }

  const ctx: any = {
    userId,
    user_nickname: userNickname || null,
    correction_strategy: correctionStrategy,
    emotional_signal: emotional === 'frustrated' ? 'frustrated' : (emotional === 'confused' || emotional === 'anxious') ? 'low' : 'neutral',
    zpd_gap: zpdGap,
    context_summary: contextSummary,
  }

  if (hasError && firstError) {
    ctx.error_type = firstError.errorType
    ctx.target_error = extractErrorSpan(firstError.originalText, firstError.errorType)
    // 规则引擎算出 target_fix，不给 LLM 决定
    ctx.target_fix = computeTargetFix(firstError)
  }

  return `[COACHING_CONTEXT]\n${JSON.stringify(ctx, null, 2)}`
}

function selectTargetErrorSpacedRepetition(errors: any[]): any {
  if (!errors || errors.length === 0) return null

  // 过滤已掌握的错题 (noted_by_user = true)
  const unresolved = errors.filter(err => !err.noted_by_user)
  if (unresolved.length === 0) return null

  const now = new Date().getTime()
  const scoredErrors = unresolved.map(err => {
    // 1. 基础权重 (Severity)
    let severityWeight = 50
    if (err.severity === 'major') severityWeight = 100
    else if (err.severity === 'moderate') severityWeight = 80

    // 2. 关卡权重 (Stage 0 从未复习，优先级更高)
    const isStage1 = (err.error_pattern || '').endsWith(':stage-1')
    const stageWeight = isStage1 ? 0 : 30

    // 3. 间隔复习到期权重 (Spaced Repetition Due Date)
    const nextReviewAt = err.next_review_at ? new Date(err.next_review_at).getTime() : 0
    const isDue = !err.next_review_at || now >= nextReviewAt
    const dueBonus = isDue ? 200 : -100

    // 4. 遗忘曲线时间因子 (Created Age)
    const createdAt = new Date(err.created_at).getTime()
    const hoursSinceCreation = (now - createdAt) / (1000 * 60 * 60)
    
    let timeFactor = 1.0
    if (hoursSinceCreation < 0.2) {
      timeFactor = 0.4
    } else if (hoursSinceCreation < 24) {
      timeFactor = 1.6
    } else if (hoursSinceCreation < 72) {
      timeFactor = 1.3
    } else {
      timeFactor = 1.0
    }

    // 5. 最终打分 + 随机扰动 (0.8 - 1.2)，防止死锁
    const baseScore = (severityWeight + stageWeight + dueBonus) * timeFactor
    const randomJitter = Math.random() * 0.4 + 0.8
    const finalScore = baseScore * randomJitter

    return {
      error: err,
      score: finalScore,
    }
  })

  // 按得分从高到低排序，返回最高分者
  scoredErrors.sort((a, b) => b.score - a.score)
  return scoredErrors[0].error
}

/**
 * Async Background Critic Agent
 * Checks grammar in the background for greetings/lite chats without blocking main response.
 */
async function runBackgroundGrammarCheck(
  supabase: any,
  userId: string,
  sessionId: string,
  userMessage: string
) {
  try {
    const provider = getCachedProvider()
    const systemPrompt = `You are a strict English grammar critic. Analyze the user's sentence and detect grammatical, prepositional, collocational, or styling errors.
You must output exactly a JSON object in this format (or {"errors": []} if no errors are found):
{
  "errors": [
    {
      "errorType": "grammar-tense" | "grammar-preposition" | "grammar-article" | "grammar-agreement" | "vocabulary-choice" | "expression-chinglish",
      "originalText": "the bad word/phrase",
      "correctedText": "the FULL corrected sentence — a complete standalone English sentence with subject AND verb, 100% grammatically correct native-level English, preserving the user's intended meaning",
      "severity": "minor" | "moderate" | "major"
    }
  ]
}`

    const response = await provider.chat({
      systemPrompt,
      messages: [{ role: 'user', content: `User sentence: "${userMessage}"` }],
      maxTokens: 300,
      temperature: 0.1,
    })

    const content = response.content.trim()
    const jsonMatch = content.match(/\{[\s\S]*\}/)
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0])
      if (parsed.errors && parsed.errors.length > 0) {
        console.log('[Async Background Critic] Detected errors:', parsed.errors)
        
        // Define local challenges mapping inside helper to avoid scoping issues
        const challenges: Record<string, Array<{ cn: string; en: string }>> = {
          'grammar-tense': [{ cn: '我昨天买了一本书。', en: 'I bought a book yesterday.' }],
          'grammar-preposition': [{ cn: '这取决于天气。', en: 'It depends on the weather.' }],
          'grammar-article': [{ cn: '我每天吃一个苹果。', en: 'I eat an apple every day.' }],
          'grammar-agreement': [{ cn: '他喜欢打篮球。', en: 'He likes to play basketball.' }],
          'vocabulary-choice': [{ cn: '我非常喜欢学英语。', en: 'I really like learning English.' }],
          'expression-chinglish': [{ cn: '我非常喜欢看书。', en: 'I really like reading books.' }],
        }

        const errorInserts = parsed.errors.flatMap((e: any) => {
          const type = e.errorType || 'expression-chinglish'
          const defaultChallenge = (challenges[type] || challenges['expression-chinglish'])[0]
          const scenarioText = `【新场景挑战】请用英文翻译以下句子：“${defaultChallenge.cn}” | ${defaultChallenge.en}`
          const correctedText = selectUsableCorrection(userMessage, e.correctedText)
          if (!correctedText || !isEligibleLearningEvidence(userMessage, correctedText)) return []

          return [{
            user_id: userId,
            session_id: sessionId,
            original_text: userMessage,
            corrected_text: correctedText,
            error_type: type,
            error_pattern: type,
            severity: e.severity || 'minor',
            explanation: `"${userMessage}" 还有一种更自然的表达："${correctedText}"。系统会把它放回后续真实场景里，帮助你逐渐形成直觉。`,
            review_scenario: scenarioText,
            review_challenge: parseLegacyReviewScenario(scenarioText),
            review_checkpoint: 'correction',
            review_goal_sync_pending: false,
            created_at: new Date().toISOString(),
          }]
        })

        if (errorInserts.length === 0) return

        const { error } = await safeInsertErrorRecords(supabase, errorInserts)
        if (error) {
          console.error('[Async Background Critic] DB insert failed:', error)
        } else {
          console.log('[Async Background Critic] Successfully saved error records')
        }
      }
    }
  } catch (err) {
    console.warn('[Async Background Critic] Failed to run grammar check:', err)
  }
}
