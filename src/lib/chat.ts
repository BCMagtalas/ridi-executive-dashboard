import type Anthropic from '@anthropic-ai/sdk'
import type { Step } from './assistant'

/** One question and what came back */
export interface Turn {
  question: string
  steps: Step[]
  status: 'running' | 'done' | 'stopped' | 'refusal' | 'error' | 'cut'
  error?: string
}

/** The assistant conversation: what is shown, and the messages sent with the next question */
export interface Chat {
  history: Anthropic.Beta.BetaMessageParam[]
  turns: Turn[]
}

export const EMPTY_CHAT: Chat = { history: [], turns: [] }
