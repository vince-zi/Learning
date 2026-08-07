import { describe, expect, it } from 'vitest'
import { buildAssessmentProfile } from '../lib/learning/assessment-profile'
import { diagnoseEnglishResponse } from '../engine/diagnosis/english-error-classifier'

describe('placement assessment profile', () => {
  it('aggregates placement answers into a conservative profile and next decision', () => {
    const result = buildAssessmentProfile([
      'My name is Alex and I live in Shanghai.',
      'I usually work from home, but I go to the office on Fridays.',
      'I think learning English is useful because I want to travel more.',
      'Yesterday I go to a museum with my friend.',
      'In my opinion, social media can connect people when they use it carefully.',
    ])

    expect(result.sampleCount).toBe(5)
    expect(result.cefrLevel).toMatch(/^(A1|A2|B1|B2|C1|C2)$/)
    expect(result.knownVocabularySize).toBeGreaterThan(0)
    expect(result.knownVocabularySize).toBeLessThan(result.totalWordsObserved)
    expect(result.vocabularyMetric).toBe('observed_unique_words_v1')
    expect(result.errorPatterns.some(pattern => pattern.type === 'grammar-tense')).toBe(true)
    expect(result.nextDecision.nextAction).toBe('comprehensible_input')
    expect(result.nextDecision.inputOutputRatio.input).toBeGreaterThan(
      result.nextDecision.inputOutputRatio.output,
    )
    expect(result.nextDecision.preferredModality).toBe('speaking')
  })

  it('preserves qualitative evidence without preserving a legacy inflated word estimate', () => {
    const result = buildAssessmentProfile(
      ['I very like playing basketball.', 'I have a cat.'],
      {
        cefr_level: 'A2',
        known_vocabulary_size: 1200,
        strengths: ['fluency'],
        weaknesses: ['grammar'],
        error_patterns: [{
          type: 'grammar-article',
          frequency: 2,
          examples: ['I am student.'],
          description: 'existing evidence',
        }],
      },
    )

    expect(result.cefrLevel).toMatch(/^(A1|A2|B1|B2|C1|C2)$/)
    expect(result.knownVocabularySize).toBe(8)
    expect(result.strengths).toContain('fluency')
    expect(result.weaknesses).toContain('grammar')
    expect(result.errorPatterns.find(pattern => pattern.type === 'grammar-article')?.frequency).toBe(2)
    expect(result.errorPatterns.find(pattern => pattern.type === 'expression-chinglish')?.frequency).toBe(1)
  })

  it('returns a safe default for an empty assessment', () => {
    const result = buildAssessmentProfile([])

    expect(result.cefrLevel).toBe('A1')
    expect(result.sampleCount).toBe(0)
    expect(result.knownVocabularySize).toBe(0)
    expect(result.levelConfidence).toBe('insufficient')
    expect(result.nextDecision.nextAction).toBe('comprehensible_input')
  })

  it('does not promote a learner from one memorised advanced connector', () => {
    const result = buildAssessmentProfile([
      'I am Lee.',
      'I like tea.',
      'Nevertheless, I am tired.',
    ])

    expect(result.cefrLevel).toBe('A1')
    expect(result.levelConfidence).toBe('insufficient')
  })

  it('calculates error density as one error in ten words equals ninety percent accuracy', () => {
    const diagnosis = diagnoseEnglishResponse(
      'Yesterday I go to the museum with my best friend.',
      [],
    )

    expect(diagnosis.errorsInResponse.some(error => error.errorType === 'grammar-tense')).toBe(true)
    expect(diagnosis.accuracyScore).toBe(0.9)
  })
})
