import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { v4 as uuidv4 } from 'uuid'
import { migrateUserStoreState } from '@/lib/learning/local-data'

export type MistakeStatus = 'chaos' | 'mastered'

export interface Mistake {
  id: string
  text: string
  status: MistakeStatus
}

interface UserState {
  isLoggedIn: boolean
  userId: string | null
  mistakes: Mistake[]
  loginAnonymous: () => void
  logout: () => void
  masterMistake: (id: string) => void // For future use
}

export const useUserStore = create<UserState>()(
  persist(
    (set) => ({
      isLoggedIn: false,
      userId: null,
      mistakes: [],
      
      loginAnonymous: () => set((state) => ({
        isLoggedIn: true,
        userId: state.userId || uuidv4(),
        mistakes: state.mistakes,
      })),
      
      logout: () => set({
        isLoggedIn: false,
        userId: null,
        mistakes: []
      }),

      masterMistake: (id) => set((state) => ({
        mistakes: state.mistakes.map(m => 
          m.id === id ? { ...m, status: 'mastered' } : m
        )
      }))
    }),
    {
      name: 'learniny-user-storage',
      version: 2,
      migrate: (persistedState) => migrateUserStoreState(persistedState) as unknown as UserState,
    }
  )
)
