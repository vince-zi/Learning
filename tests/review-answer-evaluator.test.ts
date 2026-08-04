import { describe, expect, it } from 'vitest'
import { evaluateReviewAnswer } from '../lib/review/answer-evaluator'

describe('local review answer evaluator', () => {
  it('accepts harmless contractions and phrase aliases', () => {
    expect(evaluateReviewAnswer(
      "I don't like learning English",
      ["I do not like to learn English"],
    ).passed).toBe(true)

    expect(evaluateReviewAnswer(
      'Please switch on the light for me',
      ['Please turn on the light for me'],
    ).passed).toBe(true)
  })

  it('accepts a supported synonym without requiring the exact wording', () => {
    expect(evaluateReviewAnswer(
      'This is a wonderful movie',
      ['This is a great film'],
    ).passed).toBe(true)
  })

  it('does not let a likely spelling error pass as a paraphrase', () => {
    expect(evaluateReviewAnswer(
      'I do not like lern English',
      ['I do not like learning English'],
    ).passed).toBe(false)
  })
})
