export type KnowledgeNodeId =
  | 'self-intro'
  | 'daily-routine'
  | 'likes-dislikes'
  | 'everyday-situations'
  | 'question-asking'
  | 'opinion-expression'
  | 'comparing-discussing'
  | 'storytelling'
  | 'abstract-thinking'

export type NodeStatus = 'explored' | 'next' | 'locked'

export type KnowledgeNode = {
  id: KnowledgeNodeId
  label: string
  cx: number
  cy: number
  position: [number, number, number]
}

export type KnowledgeConnection = {
  from: KnowledgeNodeId
  to: KnowledgeNodeId
}

export const KNOWLEDGE_NODES: KnowledgeNode[] = [
  { id: 'self-intro', label: '自我介绍', cx: 400, cy: 420, position: [0, -1.8, 0] },
  { id: 'daily-routine', label: '日常起居', cx: 240, cy: 310, position: [-1.9, -0.8, -0.7] },
  { id: 'likes-dislikes', label: '兴趣情感', cx: 560, cy: 310, position: [1.9, -0.8, 0.6] },
  { id: 'everyday-situations', label: '日常口语', cx: 120, cy: 190, position: [-3.1, 0.5, -1.3] },
  { id: 'question-asking', label: '提问交流', cx: 340, cy: 190, position: [-0.8, 0.6, 1.2] },
  { id: 'opinion-expression', label: '观点表达', cx: 460, cy: 190, position: [0.8, 0.7, -1.1] },
  { id: 'comparing-discussing', label: '对比讨论', cx: 680, cy: 190, position: [3.0, 0.5, 1.0] },
  { id: 'storytelling', label: '故事叙事', cx: 220, cy: 80, position: [-2.2, 1.9, 0.3] },
  { id: 'abstract-thinking', label: '抽象思维', cx: 580, cy: 80, position: [2.0, 2.0, -0.2] },
]

export const NODE_CONNECTIONS: KnowledgeConnection[] = [
  { from: 'self-intro', to: 'daily-routine' },
  { from: 'self-intro', to: 'likes-dislikes' },
  { from: 'daily-routine', to: 'everyday-situations' },
  { from: 'daily-routine', to: 'question-asking' },
  { from: 'likes-dislikes', to: 'opinion-expression' },
  { from: 'likes-dislikes', to: 'comparing-discussing' },
  { from: 'everyday-situations', to: 'storytelling' },
  { from: 'opinion-expression', to: 'abstract-thinking' },
  { from: 'comparing-discussing', to: 'abstract-thinking' },
]

export const VALID_KNOWLEDGE_NODE_IDS = KNOWLEDGE_NODES.map(node => node.id)

export function getNodeColor(status: NodeStatus) {
  if (status === 'explored') return '#00FF9D'
  if (status === 'next') return '#00E5FF'
  return '#3f4650'
}

export function getNodeStatus(nodeId: string, discoveredNodeIds: Set<string>): NodeStatus {
  if (discoveredNodeIds.has(nodeId)) return 'explored'
  if (nodeId === 'self-intro') return 'next'

  const parentConnections = NODE_CONNECTIONS.filter(conn => conn.to === nodeId)
  const hasExploredParent = parentConnections.some(conn => conn.from === 'self-intro' || discoveredNodeIds.has(conn.from))
  return hasExploredParent ? 'next' : 'locked'
}

export function getNextKnowledgeNodeId(discoveredNodeIds: Set<string>) {
  return KNOWLEDGE_NODES.find(node => !discoveredNodeIds.has(node.id))?.id || 'abstract-thinking'
}
