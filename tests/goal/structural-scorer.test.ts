// ============================================================
// Structural Scorer Tests — 本地结构验收
// ============================================================

import { describe, it, expect } from 'vitest'
import {
  countEnglishSentences,
  countEnglishWords,
  scoreStructural,
  qualityScoreFromDiagnosis,
  NODE_INFO_POINTS,
} from '@/engine/goal/structural-scorer'
import type { EnglishDiagnosisResult } from '@/core/models/learner'

describe('countEnglishSentences', () => {
  it('按 . ! ? 切分', () => {
    expect(countEnglishSentences('I like it. It is good! Really?')).toBe(3)
    expect(countEnglishSentences('Hello world')).toBe(1)
    expect(countEnglishSentences('')).toBe(0)
    expect(countEnglishSentences('   ')).toBe(0)
  })
})

describe('countEnglishWords', () => {
  it('只统计英文字母词，剥离中文（单字母词 I/a 不计入）', () => {
    expect(countEnglishWords('I like photography very much 我非常喜欢')).toBe(4) // I 被排除
    expect(countEnglishWords('a b c')).toBe(0) // 2 字母以下的词不算
    expect(countEnglishWords('')).toBe(0)
  })
})

describe('scoreStructural', () => {
  it('完整自我介绍（信息点全覆盖 + 6 句）→ 高分', () => {
    const text = 'My name is Vince. I am an engineer and I work at a tech company. I live in Shanghai with my family. I like photography and travel. I enjoy reading books in my free time. My friends say I am friendly.'
    const score = scoreStructural(text, 'self-intro')
    expect(score).toBeGreaterThan(0.9)
  })
  it('空文本 → 0', () => {
    expect(scoreStructural('', 'self-intro')).toBe(0)
  })
  it('单句短答 → 低分但不为零（保护性）', () => {
    const score = scoreStructural('I like it.', 'self-intro')
    expect(score).toBeGreaterThan(0)
    expect(score).toBeLessThan(0.5)
  })
  it('不同节点的信息点不同', () => {
    const storyText = 'Then I went to the park. After that we had lunch. First I was nervous, but finally it was fine.'
    const storyScore = scoreStructural(storyText, 'storytelling')
    const introScore = scoreStructural(storyText, 'self-intro')
    expect(storyScore).toBeGreaterThan(introScore)
  })
  it('无节点时用兜底信息点', () => {
    expect(scoreStructural('My name is Vince. I like coffee.', 'unknown-node')).toBeGreaterThan(0)
  })
  it('自介节点必答点存在', () => {
    expect(NODE_INFO_POINTS['self-intro'].length).toBeGreaterThan(3)
  })
})

describe('qualityScoreFromDiagnosis', () => {
  it('准确度 0.5 + 流利度 0.3 + 复杂度 0.2', () => {
    const diagnosis: Partial<EnglishDiagnosisResult> = {
      accuracyScore: 0.8,
      fluencyScore: 0.6,
      complexityScore: 0.5,
    }
    expect(qualityScoreFromDiagnosis(diagnosis as EnglishDiagnosisResult)).toBe(0.68)
  })
  it('满分诊断 → 1', () => {
    const diagnosis: Partial<EnglishDiagnosisResult> = {
      accuracyScore: 1,
      fluencyScore: 1,
      complexityScore: 1,
    }
    expect(qualityScoreFromDiagnosis(diagnosis as EnglishDiagnosisResult)).toBe(1)
  })
})
