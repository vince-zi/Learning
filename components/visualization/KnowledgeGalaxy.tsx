'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { Html, Line, OrbitControls, Stars } from '@react-three/drei'
import { KNOWLEDGE_NODES, NODE_CONNECTIONS, getNodeColor, type KnowledgeNode, type NodeStatus } from '@/lib/learning/english-star-map'

type KnowledgeGalaxyProps = {
  statuses: Record<string, NodeStatus>
  selectedNodeId: string | null
  onSelectNode: (nodeId: string | null) => void
}

function GalaxyNode({
  node,
  status,
  selected,
  onSelect,
}: {
  node: KnowledgeNode
  status: NodeStatus
  selected: boolean
  onSelect: () => void
}) {
  const color = getNodeColor(status)
  const size = selected ? 0.18 : status === 'explored' ? 0.14 : 0.11

  return (
    <group position={node.position}>
      <mesh onClick={(event) => {
        event.stopPropagation()
        if (status !== 'locked') onSelect()
      }}>
        <sphereGeometry args={[size, 32, 32]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={status === 'locked' ? 0.08 : selected ? 1.4 : 0.7}
          roughness={0.35}
          metalness={0.1}
        />
      </mesh>
      {status !== 'locked' && (
        <mesh>
          <sphereGeometry args={[size * 1.75, 24, 24]} />
          <meshBasicMaterial color={color} transparent opacity={selected ? 0.16 : 0.08} />
        </mesh>
      )}
      <Html center distanceFactor={7} position={[0, status === 'locked' ? -0.34 : -0.42, 0]}>
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation()
            if (status !== 'locked') onSelect()
          }}
          disabled={status === 'locked'}
          className={`whitespace-nowrap rounded border px-2 py-1 text-[10px] font-mono tracking-wider backdrop-blur-md transition-colors ${
            selected
              ? 'border-brand-accent bg-brand-accent/15 text-brand-accent'
              : status === 'locked'
              ? 'border-divider/50 bg-surface-card/45 text-text-secondary/60'
              : 'border-divider bg-surface-card/70 text-text-primary hover:border-brand-accent/60'
          }`}
        >
          {node.label}
        </button>
      </Html>
    </group>
  )
}

function GalaxyScene({ statuses, selectedNodeId, onSelectNode }: KnowledgeGalaxyProps) {
  const nodeMap = useMemo(() => new Map(KNOWLEDGE_NODES.map(node => [node.id, node])), [])

  return (
    <>
      <color attach="background" args={['#03070b']} />
      <ambientLight intensity={0.35} />
      <pointLight position={[0, 2, 5]} intensity={2} color="#ffffff" />
      <pointLight position={[-4, -2, -3]} intensity={1.6} color="#00e5ff" />
      <Stars radius={18} depth={8} count={520} factor={2.4} saturation={0} fade speed={0.35} />

      <group onClick={() => onSelectNode(null)}>
        {NODE_CONNECTIONS.map(conn => {
          const from = nodeMap.get(conn.from)
          const to = nodeMap.get(conn.to)
          if (!from || !to) return null
          const status = statuses[conn.to] || 'locked'
          const color = status === 'explored' ? '#00FF9D' : status === 'next' ? '#00E5FF' : '#2d3440'

          return (
            <Line
              key={`${conn.from}-${conn.to}`}
              points={[from.position, to.position]}
              color={color}
              lineWidth={status === 'locked' ? 0.7 : 1.5}
              transparent
              opacity={status === 'locked' ? 0.24 : 0.62}
            />
          )
        })}

        {KNOWLEDGE_NODES.map(node => {
          const status = statuses[node.id] || 'locked'
          const selected = selectedNodeId === node.id
          return (
            <GalaxyNode
              key={node.id}
              node={node}
              status={status}
              selected={selected}
              onSelect={() => onSelectNode(selected ? null : node.id)}
            />
          )
        })}
      </group>

      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.08}
        enablePan={false}
        minDistance={3.4}
        maxDistance={8.5}
        rotateSpeed={0.55}
        zoomSpeed={0.75}
      />
    </>
  )
}

export function KnowledgeGalaxy(props: KnowledgeGalaxyProps) {
  const [reducedMotion, setReducedMotion] = useState(false)

  useEffect(() => {
    setReducedMotion(window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  }, [])

  return (
    <div className="absolute inset-0 overflow-hidden rounded-[8px] border border-divider bg-[#03070b]">
      <Canvas
        camera={{ position: [0, 1.2, 6.2], fov: 50 }}
        dpr={[1, 1.5]}
        frameloop={reducedMotion ? 'demand' : 'always'}
        gl={{ antialias: true, alpha: false, powerPreference: 'high-performance' }}
      >
        <GalaxyScene {...props} />
      </Canvas>
    </div>
  )
}
