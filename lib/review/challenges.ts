export type TranslationChallenge = {
  cn: string
  en: string
  alternatives?: string[]
}

export type ReviewChallenge = {
  prompt_cn: string
  reference_answers: string[]
  source: 'dynamic' | 'local' | 'legacy'
}

export const LOCAL_TRANSLATION_CHALLENGES: Record<string, TranslationChallenge[]> = {
  'grammar-tense': [
    { cn: '我昨天去了一家很棒的餐厅。', en: 'I went to a great restaurant yesterday', alternatives: ['I went to a wonderful restaurant yesterday', 'I visited a great restaurant yesterday'] },
    { cn: '他上周买了一部新手机。', en: 'He bought a new phone last week', alternatives: ['He bought a new mobile last week', 'He bought a new mobile phone last week'] },
    { cn: '我们三年前相遇。', en: 'We met three years ago', alternatives: ['We first met three years ago'] },
    { cn: '我昨天晚上看了一场很精彩的电影。', en: 'I watched a great movie last night', alternatives: ['I watched a film last night', 'I saw a great movie last night'] },
    { cn: '她上个月完成了一部书的阅读。', en: 'She finished reading a book last month', alternatives: ['She read a book last month'] },
    { cn: '他们昨天在公园里踢足球。', en: 'They played football in the park yesterday', alternatives: ['They played soccer in the park yesterday'] },
    { cn: '我昨晚很早就睡觉了。', en: 'I went to bed very early last night', alternatives: ['I went to sleep very early last night'] },
    { cn: '他昨天为你做了咖啡。', en: 'He made coffee for you yesterday', alternatives: ['He cooked coffee for you yesterday'] },
  ],
  'grammar-article': [
    { cn: '这是一本非常有趣的书。', en: 'This is a very interesting book', alternatives: ['This book is very interesting'] },
    { cn: '他在一家大公司当工程师。', en: 'He is an engineer in a large company', alternatives: ['He works as an engineer in a large company', 'He is an engineer in a big company'] },
    { cn: '我今天吃了一个苹果和一根香蕉。', en: 'I ate an apple and a banana today', alternatives: ['I had an apple and a banana today'] },
    { cn: '她想买一件漂亮的手提包。', en: 'She wants to buy a beautiful handbag', alternatives: ['She wants to buy a pretty handbag', 'She wants to buy a beautiful bag'] },
    { cn: '我需要买一台全新的电脑。', en: 'I need to buy a brand new computer', alternatives: ['I need a brand new computer'] },
    { cn: '他骑着一辆红色的自行车去学校。', en: 'He rides a red bicycle to school', alternatives: ['He rode a red bike to school', 'He rides a red bike to school'] },
  ],
  'grammar-preposition': [
    { cn: '我们讨论了这个问题。', en: 'We discussed this problem', alternatives: ['We discussed this issue', 'We discussed the problem'] },
    { cn: '别忘了听音乐。', en: "Don't forget to listen to music", alternatives: ['Do not forget to listen to music'] },
    { cn: '这完全取决于天气。', en: 'It completely depends on the weather', alternatives: ['It all depends on the weather', 'It depends entirely on the weather'] },
    { cn: '我喜欢在周末听音乐。', en: 'I like to listen to music on weekends', alternatives: ['I like listening to music on weekends'] },
    { cn: '我们昨天准时到达了机场。', en: 'We arrived at the airport on time yesterday', alternatives: ['We got to the airport on time yesterday'] },
    { cn: '他很擅长打网球。', en: 'He is very good at playing tennis', alternatives: ['He is good at tennis'] },
  ],
  'grammar-word-order': [
    { cn: '我不喜欢学英语。', en: "I don't like to learn English", alternatives: ["I don't like learning English", 'I do not like to learn English'] },
    { cn: '我不知道他在说什么。', en: "I don't know what he is saying", alternatives: ["I don't know what he is talking about", 'I do not know what he is saying'] },
    { cn: '你不应该这么做。', en: 'You should not do this', alternatives: ["You shouldn't do this", 'You should not do so'] },
    { cn: '我不明白你在意什么。', en: "I don't understand what you care about", alternatives: ['I do not understand what you care about'] },
    { cn: '你知道他住在哪里吗？', en: 'Do you know where he lives', alternatives: ['Do you know where he is living'] },
    { cn: '请告诉我你今天想吃什么。', en: 'Please tell me what you want to eat today', alternatives: ['Tell me what you want to eat today'] },
  ],
  'grammar-agreement': [
    { cn: '他每天都去图书馆学习。', en: 'He goes to the library to study every day', alternatives: ['He goes to the library for studying every day'] },
    { cn: '她有很多想做的事。', en: 'She has many things she wants to do', alternatives: ['She has a lot of things she wants to do'] },
    { cn: '每个人都喜欢听音乐。', en: 'Everyone likes to listen to music', alternatives: ['Everyone likes listening to music', 'Everybody likes to listen to music'] },
    { cn: '我哥哥在一家医院工作。', en: 'My brother works in a hospital', alternatives: ['My brother is working in a hospital'] },
    { cn: '我姐姐每天早起跑步。', en: 'My sister gets up early and runs every day', alternatives: ['My sister wakes up early to run every day'] },
  ],
  'vocabulary-choice': [
    { cn: '这是一部非常好看的电影。', en: 'This is a very good movie', alternatives: ['This is a very good film', 'This is a great movie'] },
    { cn: '我们遇到了一个重大问题。', en: 'We ran into a major problem', alternatives: ['We met a major problem', 'We encountered a major problem'] },
    { cn: '这是一个极好的机会。', en: 'This is an excellent opportunity', alternatives: ['This is a great opportunity', 'This is a wonderful opportunity'] },
    { cn: '他犯了一个严重的错误。', en: 'He made a serious mistake', alternatives: ['He made a grave mistake', 'He made a bad mistake'] },
    { cn: '这家书店的环境非常安静。', en: 'The environment in this bookstore is very quiet', alternatives: ['This bookstore is very quiet'] },
  ],
  'expression-chinglish': [
    { cn: '我非常喜欢在夏天去游泳。', en: 'I really like going swimming in summer', alternatives: ['I really like to go swimming in summer', 'I truly love swimming in summer'] },
    { cn: '你觉得这个提议怎么样？', en: 'What do you think of this proposal', alternatives: ['What do you think about this proposal'] },
    { cn: '我昨晚看了一场很棒的电影。', en: 'I watched a great movie last night', alternatives: ['I saw a great movie last night', 'I watched a wonderful film last night'] },
    { cn: '据我看来，这个方案是可行的。', en: 'From my perspective this plan is feasible', alternatives: ['In my opinion this plan is feasible'] },
    { cn: '请帮我开一下灯。', en: 'Please turn on the light for me', alternatives: ['Please turn on the lights for me', 'Please help me turn on the light'] },
    { cn: '别忘了关电视。', en: "Don't forget to turn off the TV", alternatives: ['Do not forget to turn off the TV', "Don't forget to switch off the TV"] },
    { cn: '我非常同意你的看法。', en: 'I completely agree with you', alternatives: ['I totally agree with you', 'I agree with you completely'] },
    { cn: '你觉得这个新想法怎么样？', en: 'What do you think of this new idea', alternatives: ['What do you think about this new idea'] },
    { cn: '我今天有很多工作要做。', en: 'I have a lot of work to do today', alternatives: ['I have much work to do today'] },
    { cn: '这对我来说非常重要。', en: 'This is very important to me', alternatives: ['This is highly important to me'] },
    { cn: '我打算今天下午和朋友见面。', en: 'I plan to meet my friends this afternoon', alternatives: ['I plan to meet with my friends this afternoon'] },
    { cn: '你怎么看待这件事？', en: 'What do you think about this matter', alternatives: ['What do you think of this matter'] },
  ],
  'expression-incomplete': [
    { cn: '对不起，我不知道。', en: "Sorry, I don't know", alternatives: ['Sorry, I do not know', "I'm sorry, I don't know"] },
    { cn: '是的，我很乐意。', en: 'Yes, I would love to', alternatives: ["Yes, I'd love to", 'Yes, I would like to'] },
    { cn: '不用谢，我的荣幸。', en: "You're welcome, my pleasure", alternatives: ['You are welcome, my pleasure'] },
    { cn: '没关系，别担心。', en: "It doesn't matter, don't worry", alternatives: ["It does not matter, don't worry"] },
  ],
}

export function createReviewChallenge(
  promptCn: string,
  referenceAnswers: string[],
  source: ReviewChallenge['source']
): ReviewChallenge | null {
  const cleanPrompt = promptCn.trim()
  const cleanAnswers = [...new Set(referenceAnswers.map(answer => answer.trim()).filter(Boolean))]

  if (!cleanPrompt || cleanAnswers.length === 0) return null

  return {
    prompt_cn: cleanPrompt,
    reference_answers: cleanAnswers,
    source,
  }
}

export function parseLegacyReviewScenario(scenario: string | null | undefined): ReviewChallenge | null {
  if (!scenario) return null
  const pipeIndex = scenario.lastIndexOf('|')
  if (pipeIndex === -1) return null

  const prompt = scenario.slice(0, pipeIndex)
    .replace(/^【新场景挑战】请用英文翻译以下句子：[“"]?/, '')
    .replace(/[”"]?$/, '')
    .trim()
  const answer = scenario.slice(pipeIndex + 1).trim()
  return createReviewChallenge(prompt, [answer], 'legacy')
}

export function getReviewChallenge(record: { review_challenge?: unknown; review_scenario?: string | null }): ReviewChallenge | null {
  const value = record.review_challenge
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const candidate = value as Partial<ReviewChallenge>
    if (typeof candidate.prompt_cn === 'string' && Array.isArray(candidate.reference_answers)) {
      const source = candidate.source === 'dynamic' || candidate.source === 'local' || candidate.source === 'legacy'
        ? candidate.source
        : 'legacy'
      return createReviewChallenge(candidate.prompt_cn, candidate.reference_answers.filter((answer): answer is string => typeof answer === 'string'), source)
    }
  }

  return parseLegacyReviewScenario(record.review_scenario)
}

export function toLegacyReviewScenario(challenge: ReviewChallenge): string {
  return `【新场景挑战】请用英文翻译以下句子：“${challenge.prompt_cn}” | ${challenge.reference_answers[0]}`
}

function getSyntacticFeatures(sentence: string): Set<string> {
  const features = new Set<string>()
  const lower = sentence.toLowerCase()

  if (sentence.includes('?')) features.add('question')
  else features.add('statement')

  const words = lower.split(/\s+/).filter(Boolean)
  if (words.length <= 4) features.add('length-short')
  else if (words.length <= 8) features.add('length-medium')
  else features.add('length-long')

  if (/\b(should|must|can|could|would|will|may|might|shouldn't|can't|cannot|won't|wouldn't)\b/.test(lower)) {
    features.add('has-modal')
  }
  if (/\b(don't|doesn't|didn't|isn't|aren't|wasn't|weren't|hasn't|haven't|hadn't|not)\b/.test(lower)) {
    features.add('has-negation')
  }
  if (/\b(because|so|if|when|although|though|but|and|or|since|as)\b/.test(lower)) {
    features.add('has-conjunction')
  }
  if (/\b(that|which|who|whom|whose|what|where|why|how)\b/.test(lower)) {
    features.add('has-relative')
  }
  if (/\bto\s+[a-z]+\b/.test(lower)) {
    features.add('has-infinitive')
  }
  if (/[a-z]ing\b/.test(lower)) {
    features.add('has-gerund')
  }
  if (/\b(of|to|for|with|on|at|in|from|by|about|into|during|through|over|between|out)\b/.test(lower)) {
    features.add('has-preposition')
  }
  if (/\b(a|an|the)\b/.test(lower)) {
    features.add('has-article')
  }

  return features
}

export function findBestMatchingChallenge(
  correctSentence: string,
  challenges: TranslationChallenge[],
  excludeCnSentences: string[] = [],
  seedKey?: string
): TranslationChallenge {
  const allGlobalChallenges = Object.values(LOCAL_TRANSLATION_CHALLENGES).flat()
  const pool = (challenges && challenges.length > 0) ? [...challenges, ...allGlobalChallenges] : allGlobalChallenges

  const lowerTarget = (correctSentence || '').toLowerCase()
  const targetFeatures = getSyntacticFeatures(correctSentence)
  const targetWords = new Set(
    lowerTarget.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length > 2)
  )

  const isMovieTopic = /movie|film|cinema|watch|screen|看|电影/.test(lowerTarget)
  const isPastTimeTopic = /ago|yesterday|last|year|month|week|前|昨天|过去/.test(lowerTarget)
  const isMusicTopic = /music|listen|song|play|听|音乐|歌/.test(lowerTarget)
  const isFoodTopic = /eat|food|restaurant|dinner|lunch|breakfast|coffee|吃|餐厅|饭/.test(lowerTarget)

  const candidates: Array<{ challenge: TranslationChallenge; score: number }> = []
  const seenCn = new Set<string>()

  for (const challenge of pool) {
    if (!challenge || !challenge.cn || seenCn.has(challenge.cn)) continue
    seenCn.add(challenge.cn)

    if (excludeCnSentences.length > 0 && excludeCnSentences.includes(challenge.cn)) {
      continue
    }

    const chalEnLower = challenge.en.toLowerCase()
    const chalCnLower = challenge.cn.toLowerCase()

    let topicBonus = 0
    if (isMovieTopic && (chalEnLower.includes('movie') || chalEnLower.includes('film') || chalCnLower.includes('电影'))) {
      topicBonus += 100
    }
    if (isPastTimeTopic && (chalEnLower.includes('ago') || chalEnLower.includes('yesterday') || chalEnLower.includes('last') || chalCnLower.includes('年') || chalCnLower.includes('前') || chalCnLower.includes('昨'))) {
      topicBonus += 80
    }
    if (isMusicTopic && (chalEnLower.includes('music') || chalEnLower.includes('listen') || chalCnLower.includes('音乐'))) {
      topicBonus += 100
    }
    if (isFoodTopic && (chalEnLower.includes('restaurant') || chalEnLower.includes('food') || chalEnLower.includes('coffee') || chalCnLower.includes('餐厅') || chalCnLower.includes('吃'))) {
      topicBonus += 100
    }

    const challengeFeatures = getSyntacticFeatures(challenge.en)
    let overlapCount = 0
    for (const f of targetFeatures) {
      if (challengeFeatures.has(f)) overlapCount++
    }

    const chalWords = chalEnLower.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length > 2)
    let wordMatchCount = 0
    for (const w of chalWords) {
      if (targetWords.has(w)) wordMatchCount++
    }

    const totalScore = topicBonus + overlapCount * 10 + wordMatchCount * 15
    candidates.push({ challenge, score: totalScore })
  }

  if (candidates.length === 0) {
    return { cn: '我昨晚看了一场很棒的电影。', en: 'I watched a great movie last night' }
  }

  candidates.sort((a, b) => b.score - a.score)
  const maxScore = candidates[0].score
  const topCandidates = candidates.filter(c => c.score >= Math.max(0, maxScore - 5)).map(c => c.challenge)

  if (topCandidates.length === 1) {
    return topCandidates[0]
  }

  const keyToHash = seedKey || correctSentence
  let hash = 0
  for (let i = 0; i < keyToHash.length; i++) {
    hash = keyToHash.charCodeAt(i) + ((hash << 5) - hash)
  }
  const index = Math.abs(hash) % topCandidates.length
  return topCandidates[index]
}

/**
 * 出题去重（防线 2）：排除该错题已用过的题目。
 * 题库（含全局）全部耗尽时，清空已用集合重出 — 允许循环，
 * 但每个错题的重复间隔已被拉长到"题库数量"的量级，背答案失效。
 */
export function pickUnusedChallenge(
  correctSentence: string,
  challenges: TranslationChallenge[],
  usedCnSentences: string[],
  seedKey?: string
): { challenge: TranslationChallenge; cn: string } {
  const used = Array.from(new Set((usedCnSentences || []).filter(Boolean)))
  let challenge = findBestMatchingChallenge(correctSentence, challenges, used, seedKey)
  // 仍落到已用题（当前类型题库 + 全局题库都耗尽）→ 清空已用集合重出
  if (used.includes(challenge.cn)) {
    challenge = findBestMatchingChallenge(correctSentence, challenges, [], seedKey)
  }
  return { challenge, cn: challenge.cn }
}
